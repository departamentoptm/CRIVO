/* ============================================================
   CARTÕES QUE AINDA CABEM (orçamento de cartões) E RUMO À META (atualização 54)
   Objetivo: os cartões não podem tomar o tempo das questões. Todo dia o CRIVO calcula, com o tempo que você
   realmente tem até a prova principal do plano, quantos cartões ainda cabem (contando o custo de revisá-los até
   a prova) e limita os cartões por questão.
   - calcularOrcamento(estado, hoje): cálculo puro (sem tela), com os números intermediários.
   - montarEstadoOrcamento(): junta os dados do progresso (medianas dos últimos 7 dias, voltando até juntar 20 eventos (máx. 30 dias); sem 20 eventos,
     valores iniciais marcados como estimativa).
   - Limite por questão (revisto na 56, seção 3): questão errada (ou Errei/Difícil) = kErro cartões na revisão
     (1 a 6, recalculado todo dia; com a meta impossível, 1), os mais esquecidos primeiro; questão acertada
     (1ª tentativa sem erro, ou 2 acertos seguidos depois de errar) = cartões guardados até você errar.
   - Cartão invertido (verso → frente) desligado: os invertidos ficam suspensos (voltam se ligar).
   - Revisão de cartões do dia limitada ao que cabe no orçamento do dia (cartões de erro primeiro).
   Tudo fica em progress.orcamento ({ cfg, ultimo, historico, excessos }), que vai para o Drive.
   ============================================================ */

/* ---------- valores iniciais (usados sem dados suficientes) ---------- */
/* 57: sem valores padrão — só parâmetros de janela: 7 dias, voltando até juntar 20 casos (máx. 30 dias); com menos de 20, "poucos dados" */
const ORC_PADRAO = { minEventos: 20, janelaDias: 7, janelaMaxDias: 30, minRespostaSeg: 30, pausaSessaoMin: 10, confiavelQuestoes: 100, confiavelDias: 14 };

/* ---------- datas ---------- */
const _orcDia = iso => new Date(iso + 'T12:00:00');
const _orcDow = iso => _orcDia(iso).getDay();
const _orcSomar = (iso, n) => { const d = _orcDia(iso); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const _orcDiasEntre = (a, b) => Math.round((_orcDia(b) - _orcDia(a)) / 86400000);
const _orcLim = (x, a, b) => Math.max(a, Math.min(b, x));

/* revisões de um cartão até a prova, pelo próprio algoritmo de revisão espaçada do CRIVO (respostas "Bom") */
function revisoesPeloAlgoritmo(estadoInicial, tIni, tFim, primeiraNota) {
    let s = estadoInicial ? { ...estadoInicial } : null, t = tIni, n = 0;
    if (!s) { s = fsrsRevisar(null, primeiraNota || 3, t); n = 1; }
    for (let i = 0; i < 200 && s.proxima <= tFim; i++) { t = s.proxima; s = fsrsRevisar({ ...s }, 3, t); n++; }
    return n;
}

/* ---------- 1. o cálculo (puro) — revisto na atualização 57: só dados do usuário ----------
   Tempos em minutos (tc em segundos); horas só na tela (minutos ÷ 60). Uma medida sem nenhum dado = null:
   a parte que depende dela não é calculada. Sem folga, sem provas inteiras, sem valores padrão.
   estado = {
     prova, horarioMin: [min por dia da semana 0..6], bloqueados, ef: [estudo efetivo por dia da semana 0..6] ou null,
     meta, feitas, feitas7, diasEstudo7, feitasHoje, m: { tq, tr, e, tc, x } (cada um { v, n }), f (taxa de esquecimento),
     Rbase (revisões de um cartão novo até a prova pela agenda do CRIVO), revisoesExist (revisões dos cartões na revisão),
     piso (fração do tempo do dia para cartões, ou null), descontoHojeMin, invertido,
     hist: { semanas, horario, estudo, descQ, descC, ausencia } (horas por semana, desde o primeiro dia) }
*/
function calcularOrcamento(estado, hoje) {
    const E = estado, out = { hoje, prova: E.prova };
    const d = Math.max(0, _orcDiasEntre(hoje, E.prova));
    out.diasAteAProva = d;
    const bloq = new Set(E.bloqueados || []), H = E.horarioMin || [], ef = w => (E.ef ? E.ef[w] : null);
    /* T1: tempo disponível = Σ h(d) × ef(dia da semana), dias até a prova, sem os bloqueados */
    let Td = 0, minHor = 0, diasEstudo = 0;
    for (let i = 0; i < d; i++) {
        const dia = _orcSomar(hoje, i), w = _orcDow(dia), m = H[w] || 0;
        if (!m || bloq.has(dia)) continue;
        diasEstudo++; minHor += m; Td += m * (ef(w) || 0);
    }
    out.diasEstudo = diasEstudo; out.horasHorarios = minHor / 60; out.Td = Td; out.Hdisp = Td / 60;
    const v = k => (E.m[k] && E.m[k].v != null ? E.m[k].v : null);
    const tq = v('tq'), tr = v('tr') || 0, e = v('e'), tc = v('tc'), x = v('x') || 0;
    out.faltam = ['tq', 'e', 'tc'].filter(k => v(k) == null).concat(E.ef ? [] : ['ef']);
    out.calculavel = !out.faltam.length;
    out.Qrest = Math.max(0, (E.meta || 0) - (E.feitas || 0));
    const semanas = Math.max(1 / 7, d / 7);
    /* ritmo e previsão pelo ritmo (questões novas nos últimos 7 dias ÷ dias com horário neles) */
    out.ritmoAtual = (E.feitas7 || 0) / Math.max(1, E.diasEstudo7 || 0);
    out.ritmoNecessario = diasEstudo ? out.Qrest / diasEstudo : out.Qrest;
    out.ritmoPct = out.ritmoNecessario ? Math.round(out.ritmoAtual / out.ritmoNecessario * 100) : 100;
    out.previsaoRitmo = Math.round((E.feitas || 0) + out.ritmoAtual * diasEstudo);
    out.previsao = null;
    if (!out.Qrest) out.previsao = hoje;
    else if (out.ritmoAtual > 0) {
        let falta = out.Qrest;
        for (let i = 0; i < 3650 && falta > 0; i++) {
            const dia = _orcSomar(hoje, i);
            if ((H[_orcDow(dia)] || 0) > 0 && !bloq.has(dia)) falta -= out.ritmoAtual;
            if (falta <= 0) out.previsao = dia;
        }
    }
    out.porNumero = E.invertido ? 2 : 1;
    out.descontoHojeMin = E.descontoHojeMin || 0;
    out.hist = E.hist || null;
    const hojeEstudo = (H[_orcDow(hoje)] || 0) > 0 && !bloq.has(hoje);
    out.minHoje = hojeEstudo ? (H[_orcDow(hoje)] || 0) * (ef(_orcDow(hoje)) || 0) : 0;   /* minutos reais esperados hoje */
    if (!out.calculavel) {
        out.limites = { erro: 1, bom: 0, facil: 0 }; out.impossivel = false; out.Cmax = 0; out.custoCartaoMin = 0;
        out.metaHoje = hojeEstudo ? Math.ceil(out.ritmoNecessario) : 0; out.revisoesHoje = null; out.tetoCartoesMin = null;
        out.R = null; out.Hexist = 0; out.Hq = 0; out.mudar = null;
        return out;
    }
    const custoQ = tq + e * tr;                                         /* minutos por questão nova, com a refação dos erros */
    /* C2/F6: revisões por cartão = agenda do CRIVO × (1 + taxa de esquecimento × revisões extras por esquecimento) */
    const fator = 1 + (E.f || 0) * x;
    out.R = (E.Rbase || 0) * fator;
    const Tc = (E.revisoesExist || 0) * fator * tc / 60;               /* T4: minutos dos cartões que estão na revisão */
    const Tq = out.Qrest * custoQ;                                      /* T3 */
    const S = Td - Tq - Tc;                                             /* T5 */
    out.Tq = Tq; out.Tc = Tc; out.S = S; out.Hq = Tq / 60; out.Hexist = Tc / 60; out.Hcartoes = S / 60;
    out.esperadoAbaixo = S <= 0; out.impossivel = S <= 0;          /* esperado: no ritmo atual a meta não fecha */
    out.custoCartaoMin = out.R * tc / 60;                               /* C3 (o tempo de criar já está em tq) */
    out.Cmax = S > 0 && out.custoCartaoMin > 0 ? S / out.custoCartaoMin : 0;
    /* 58: capacidade = todo o horário até a prova; o dever até a prova = questões da meta + cartões + refações atrasadas.
       Limite por questão errada = o dever (cabe se você cumprir o dever; acima disso, só marcação).
       limites.real (capacidade × a parte do dever que você cumpre) continua calculado, mas não aparece desde a 59 */
    const N = Tq + Tc + (E.revQ || 0) * tr;   /* 60: todas as refações pendentes */
    out.Cap = minHor; out.N = N; out.capacidadeOk = N <= minHor;
    const kDe = saldo => saldo <= 0 || !(out.custoCartaoMin > 0) ? 1 : !out.Qrest ? 99 : Math.max(1, Math.floor(saldo / out.custoCartaoMin / Math.max(1e-9, out.Qrest * e)));
    out.cumprimento = E.cumprimento != null ? E.cumprimento : (minHor > 0 && N > 0 && E.ef ? (E.efMedio || 0) * minHor / N : null);
    out.limites = { erro: kDe(minHor - N), real: kDe(minHor * Math.min(1, out.cumprimento != null ? out.cumprimento : 1) - N), bom: 0, facil: 0 };
    out.impossivel = !out.capacidadeOk;
    out.deficitSemanaH = S < 0 ? -S / 60 / semanas : 0;               /* T5 */
    out.EnSemanaH = (Tq + Tc) / 60 / semanas;                         /* T6/F7 */
    out.previstoSemanaH = Td / 60 / semanas;                          /* 60: estudo previsto no seu ritmo; falta = necessário − previsto */
    out.Qc = Math.max(0, Math.floor((Td - Tc) / custoQ));              /* T7 */
    out.alvoMin = out.Qrest ? (Td - Tc) / out.Qrest - e * tr : null;   /* T8 */
    out.minPorQuestaoQueCabe = out.alvoMin;
    out.previsaoTempo = (E.feitas || 0) + Math.min(out.Qrest, out.Qc); /* P2 */
    out.feitasHoje = E.feitasHoje || 0;
    /* 59: o dever de hoje — a parte de hoje do tempo das questões até a prova:
       tempo das questões hoje = horário de hoje − cartões que vencem hoje − refações de hoje (− excesso de ontem);
       tempo das questões até a prova = capacidade − cartões até a prova − refações pendentes;
       questões novas = ⌈faltam × hoje ÷ até a prova⌉, cada uma já com o tempo de refazer os erros (tq + e·tr).
       A refação de uma questão cujo tempo já foi guardado no dia em que ela foi feita não soma tempo de novo.
       Meta impossível: o máximo que cabe. Cartões que não couberem vão para amanhã; descanso = o que sobra. */
    const hHoje = hojeEstudo ? (H[_orcDow(hoje)] || 0) : 0;
    /* 62: o dever parte sempre do começo do dia: o que já foi feito hoje volta para a conta (questões novas, refações
       e cartões), e a lista do dia desconta o que foi feito. Assim, refazer a conta no meio do dia dá o mesmo dever.
       Os cartões do dia são fixos (E.cartoesDoDia): calculados uma vez por dia e nunca mudam. */
    const qrestDia = out.Qrest + (E.feitasHoje || 0);
    const revQDia = E.revQDia != null ? E.revQDia : (E.revQ || 0);
    const vencDia = E.cartoesVencidosDia != null ? E.cartoesVencidosDia : (E.cartoesVencidos || 0);
    /* 60: todas as refações pendentes (as de hoje e as atrasadas), até onde couberem no horário de hoje */
    const pRes = revQDia ? Math.min(1, (E.revQReservadas || 0) / revQDia) : 0;
    const custoRef = (1 - pRes) * tr;
    const refazer = !hHoje ? 0 : Math.min(revQDia, custoRef > 0 ? Math.floor(Math.max(0, hHoje - out.descontoHojeMin) / custoRef) : revQDia);
    const refazerMin = refazer * (1 - pRes) * tr;
    const fixos = E.cartoesDoDia != null ? E.cartoesDoDia : null;
    const cartHojeMin = Math.min(hHoje, (fixos != null ? fixos : vencDia) * tc / 60);
    const livreHoje = Math.max(0, hHoje - refazerMin - cartHojeMin - out.descontoHojeMin);
    const livreTotal = minHor - Tc - (E.revQ || 0) * (1 - pRes) * tr;
    out.livreHoje = livreHoje; out.livreTotal = livreTotal; out.custoQ = custoQ;
    const cabemNovas = Math.floor(Math.max(0, hHoje - refazerMin - out.descontoHojeMin - (fixos != null ? cartHojeMin : 0)) / custoQ);
    let novas = !hHoje ? 0 : out.capacidadeOk && livreTotal > 0 ? Math.ceil(qrestDia * livreHoje / livreTotal) : cabemNovas;
    novas = Math.max(0, Math.min(novas, cabemNovas, qrestDia));
    const cabemCart = Math.max(0, Math.floor((hHoje - novas * custoQ - refazerMin - out.descontoHojeMin) * 60 / tc));
    const cartoes = fixos != null ? fixos : (hHoje ? Math.min(vencDia, cabemCart) : 0);
    const minDever = novas * custoQ + refazerMin + cartoes * tc / 60;
    out.dever = { dia: hoje, novas, refazer, cartoes, min: Math.round(minDever), horario: hHoje, descanso: Math.max(0, Math.round(hHoje - minDever)),
                  minNovas: +(novas * custoQ).toFixed(1), minRefazer: +refazerMin.toFixed(1), minCartoes: +(cartoes * tc / 60).toFixed(1),
                  custoQ: +custoQ.toFixed(3), custoR: +((1 - pRes) * tr).toFixed(3), custoC: +(tc / 60).toFixed(4),
                  qrest: qrestDia, livreHoje: Math.round(livreHoje), livreTotal: Math.round(livreTotal), vencidos: vencDia,
                  reservadas: Math.round(refazer * pRes), capOk: !!out.capacidadeOk, desconto: Math.round(out.descontoHojeMin),
                  cabemCart, cartoesFixos: fixos != null,
                  maximo: Math.max(0, Math.floor((hHoje - refazerMin - cartoes * tc / 60) / custoQ)) };
    out.metaHoje = novas; out.novasCabemHoje = out.dever.maximo;
    out.revisoesHoje = hHoje ? cartoes : null;
    if (E.piso > 0 && hHoje) out.revisoesHoje = Math.max(out.revisoesHoje, Math.floor(hHoje * E.piso * 60 / tc));
    out.tetoCartoesMin = out.revisoesHoje != null ? out.revisoesHoje * tc / 60 : null;
    /* F8: o que mudar — só o primeiro que fecha a meta, na ordem: estudo, descanso, cartões, refações, meta */
    out.mudar = null;
    const h = E.hist;
    if (h && out.Qrest) {
        const falta = out.EnSemanaH - out.previstoSemanaH;            /* 60: a mesma "falta" do esperado */
        const cart = Tc / 60 / semanas, refa = out.Qrest * e * tr / 60 / semanas;
        if (falta <= 0) out.mudar = { tipo: 'ok' };
        else if (falta <= h.ausencia) out.mudar = { tipo: 'estudo', h: falta };
        else if (falta <= h.ausencia + h.descQ + h.descC) {
            const sobra = h.descQ + h.descC - (falta - h.ausencia), p = (h.descQ + h.descC) ? sobra / (h.descQ + h.descC) : 0;
            out.mudar = { tipo: 'descanso', estudo: h.ausencia, descQ: h.descQ * p, descC: h.descC * p };
        } else if (falta <= h.ausencia + h.descQ + h.descC + cart) out.mudar = { tipo: 'cartoes', estudo: h.ausencia, cartoesSemana: cart - (falta - h.ausencia - h.descQ - h.descC) };
        else if (falta <= h.ausencia + h.descQ + h.descC + cart + refa) out.mudar = { tipo: 'refacoes', estudo: h.ausencia };
        else out.mudar = { tipo: 'meta', meta: (E.feitas || 0) + Math.floor(minHor / tq) };
        out.mudar.falta = falta;
    }
    return out;
}

/* ---------- 2. os dados do progresso ---------- */
function _mediana(xs) { const a = xs.filter(x => Number.isFinite(x)).sort((p, q) => p - q); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
/* 56: os eventos dos últimos 7 dias; com menos de 20, volta mais dias até juntar 20 (no máximo 30 dias) */
function _ultimosDias(eventos, dias) {
    const P = ORC_PADRAO, agora = Date.now(), DIA = 86400000;
    const ord = eventos.filter(ev => ev.t && ev.t <= agora + DIA);
    let n = dias || P.janelaDias, sel = ord.filter(ev => agora - ev.t < n * DIA);
    while (sel.length < P.minEventos && n < P.janelaMaxDias) { n++; sel = ord.filter(ev => agora - ev.t < n * DIA); }
    return sel;
}
function cfgOrcamento() {
    const o = (progress && progress.orcamento && progress.orcamento.cfg) || {};
    return {
        meta: +o.meta > 0 ? Math.round(+o.meta) : null,
        bloqueados: Array.isArray(o.bloqueados) ? o.bloqueados.filter(x => /^\d{4}-\d\d-\d\d$/.test(x)).sort() : [],
        invertido: !!o.invertido, atualizado: o.atualizado || null,
        /* 56: "Desfazer" do aviso dos cartões reorganizados, o próprio aviso e o aviso de horários */
        isentosAte: o.isentosAte || null, reorg56: o.reorg56 || null, horariosOk: o.horariosOk || null,
        /* 57: piso diário para cartões (% do tempo real do dia; vazio = sem piso) e partes minimizadas
           (as provas inteiras e a meta de acerto delas saíram: um JSON antigo que as tenha só é ignorado) */
        pisoCartoes: +o.pisoCartoes > 0 ? Math.min(100, +o.pisoCartoes) : null,
        min: o.min && typeof o.min === 'object' ? o.min : {},
    };
}
const _CFG_NO_HISTORICO = { meta: 'Meta de questões', bloqueados: 'Dias bloqueados', invertido: 'Cartão invertido', pisoCartoes: 'Piso diário para cartões' };
function salvarCfgOrcamento(parcial) {
    progress.orcamento ||= {};
    const antes = cfgOrcamento();
    progress.orcamento.cfg = Object.assign({}, antes, parcial, { atualizado: new Date().toISOString() });
    /* 57: mudanças de meta, dias bloqueados, invertido e piso entram no histórico do plano */
    const mud = Object.keys(parcial).filter(k => _CFG_NO_HISTORICO[k] && JSON.stringify(antes[k]) !== JSON.stringify(progress.orcamento.cfg[k]));
    if (mud.length) registrarMudancaNoPlano('cfg', Object.fromEntries(mud.map(k => [k, antes[k]])), Object.fromEntries(mud.map(k => [k, progress.orcamento.cfg[k]])));
    _orcCache = null; setDirty(true); salvarBackup();
}
/* ---------- 57: histórico de mudanças do plano ---------- */
function registrarMudancaNoPlano(tipo, antes, depois) {
    if (!progress) return;
    progress.orcamento ||= {};
    const lista = (progress.orcamento.planoHist ||= []);
    lista.push({ data: new Date().toISOString(), tipo, antes: antes ? JSON.parse(JSON.stringify(antes)) : null, depois: depois ? JSON.parse(JSON.stringify(depois)) : null });
    progress.orcamento.planoHist = lista.slice(-300);
    progress.orcamento.atualizado = new Date().toISOString();
}
/* 1A: o plano que já existia entra como primeiro registro */
function garantirHistoricoDoPlano() {
    const pl = progress && progress.plano;
    if (!pl || ((progress.orcamento || {}).planoHist || []).length) return;
    progress.orcamento ||= {};
    progress.orcamento.planoHist = [{ data: pl.atualizado || new Date().toISOString(), tipo: 'inicio', antes: null, depois: JSON.parse(JSON.stringify(pl)) }];
    setDirty(true); salvarBackup();
}
const _hSem = disp => Math.round(ORDEM_DIAS.reduce((t, d) => t + minutosDoDia(disp || {}, d), 0) / 60 * 10) / 10;
function _textoHorarios(disp) {
    const grupos = new Map();
    ORDEM_DIAS.forEach(d => { const t = ((disp || {})[d] || []).map(x => `${x.ini}–${x.fim}`).join(', ') || 'sem estudo'; (grupos.get(t) || grupos.set(t, []).get(t)).push(DIAS_SEMANA[d].slice(0, 3).toLowerCase()); });
    return [...grupos.entries()].map(([t, ds]) => `${ds.join(', ')}: ${t}`).join(' · ') + ` · ${String(_hSem(disp)).replace('.', ',')} h/semana`;
}
const _valorCfg = (k, v) => k === 'meta' ? (v ? Number(v).toLocaleString('pt-BR') + ' questões' : 'sugerida') : k === 'bloqueados' ? (v && v.length ? v.map(_dataCurtaOrc).join(', ') : 'nenhum')
    : k === 'invertido' ? (v ? 'ligado' : 'desligado') : (v ? v + '%' : 'sem piso');
/* o que mudou, em uma linha (e o antes/depois em detalhe) */
function resumoDaMudanca(x) {
    if (x.tipo === 'inicio') return { titulo: 'Plano atual (início do histórico)', antes: null, depois: _textoPlano(x.depois) };
    if (x.tipo === 'restaurado') return { titulo: 'Plano antigo restaurado', antes: _textoPlano(x.antes), depois: _textoPlano(x.depois) };
    if (x.tipo === 'cfg') {
        const ks = Object.keys(x.depois || {});
        return { titulo: ks.map(k => `${_CFG_NO_HISTORICO[k]}: ${_valorCfg(k, (x.antes || {})[k])} → ${_valorCfg(k, x.depois[k])}`).join(' · '),
            antes: ks.map(k => `${_CFG_NO_HISTORICO[k]}: ${_valorCfg(k, (x.antes || {})[k])}`).join(' · '), depois: ks.map(k => `${_CFG_NO_HISTORICO[k]}: ${_valorCfg(k, x.depois[k])}`).join(' · ') };
    }
    const a = x.antes || {}, d = x.depois || {}, partes = [];
    if (JSON.stringify((a.provas || []).map(p => [p.banca, p.data])) !== JSON.stringify((d.provas || []).map(p => [p.banca, p.data]))) partes.push('Provas e datas');
    if (JSON.stringify(a.disponibilidade || {}) !== JSON.stringify(d.disponibilidade || {})) partes.push('Horários');
    if (JSON.stringify(a.ordem || []) !== JSON.stringify(d.ordem || [])) partes.push('Ordem do dia');
    if ((a.limiteDiario || null) !== (d.limiteDiario || null)) partes.push('Limite diário');
    if ((a.ordemQuestoes || 'prova') !== (d.ordemQuestoes || 'prova')) partes.push('Ordem das questões');
    return { titulo: partes.join(' · ') || 'Plano salvo sem mudanças', antes: _textoPlano(a), depois: _textoPlano(d),
        delta: a.disponibilidade && d.disponibilidade ? _hSem(d.disponibilidade) - _hSem(a.disponibilidade) : 0 };
}
function _textoPlano(p) {
    if (!p) return '';
    const provas = (p.provas || []).map(x => `${x.banca}${x.data ? ' ' + _dataCurtaOrc(x.data) : ''}`).join(', ');
    return `Provas: ${provas || '—'} · ${_textoHorarios(p.disponibilidade)}${p.limiteDiario ? ` · limite ${p.limiteDiario}/dia` : ''}`;
}
function restaurarPlano(i) {
    const x = ((progress.orcamento || {}).planoHist || [])[i];
    if (!x) return;
    if (x.tipo === 'cfg') { salvarCfgOrcamento(JSON.parse(JSON.stringify(x.antes || {}))); return; }
    const alvo = x.tipo === 'inicio' ? x.depois : x.antes;
    if (!alvo) return;
    const atual = progress.plano;
    progress.plano = Object.assign(JSON.parse(JSON.stringify(alvo)), { atualizado: new Date().toISOString() });
    registrarMudancaNoPlano('restaurado', atual, progress.plano);
    _orcCache = null; setDirty(true); salvarBackup();
}
function _primeirasRespostas() {
    const vistas = new Set(), primeiras = [], repeticoes = [];
    const confs = (progress.registro || []).filter(e => e && e.acao === 'confirmou').sort((a, b) => String(a.data).localeCompare(String(b.data)));
    for (const ev of confs) {
        const k = `${ev.prova}|${ev.ano}|${ev.questao}`;
        (vistas.has(k) ? repeticoes : primeiras).push(ev);
        vistas.add(k);
    }
    return { primeiras, repeticoes };
}
function _tempoDaResposta(ev) {
    const leit = +((progress.leituras || {})[ev.data]) || 0;                 /* 57: sem teto */
    return ev.tempoMs != null ? (+ev.tempoMs + leit) : null;
}
/* atualização 55: respostas com menos de 30 s (confirmar + ler a correção) são cliques rápidos ou testes: ficam fora das medidas */
function _respostaValida(ev) { const t = _tempoDaResposta(ev); return t != null && t >= ORC_PADRAO.minRespostaSeg * 1000; }
/* relógio de estudo por dia e por aparelho (o mesmo relógio que pausa com a aba escondida e com a inatividade) */
function _idAparelhoOrc() {
    try { let id = localStorage.getItem('crivoAparelho'); if (!id) { id = Math.random().toString(36).slice(2, 10); localStorage.setItem('crivoAparelho', id); } return id; } catch { return 'x'; }
}
function somarEstudoDoDia(ms) {
    if (!progress || !ms) return;
    const o = (progress.orcamento ||= {}), e = (o.estudo ||= {}), dia = isoDoDia(Date.now()), ap = _idAparelhoOrc();
    (e[dia] ||= {})[ap] = Math.max(0, Math.round((e[dia][ap] || 0) + ms));
}
function estudoGravado(dia) { const x = ((progress.orcamento || {}).estudo || {})[dia]; return x ? Object.values(x).reduce((t, v) => t + (+v || 0), 0) : 0; }
function estudoPorDiaOrc(revs) {
    const pausa = ORC_PADRAO.pausaSessaoMin * 60000, porDia = new Map();
    const add = (t, ms) => { if (!t) return; const k = isoDoDia(t); (porDia.get(k) || porDia.set(k, []).get(k)).push({ t, ms }); };
    for (const ev of progress.registro || []) if (ev && ev.data) add(+new Date(ev.data), ev.acao === 'confirmou' ? _tempoDaResposta(ev) : null);
    for (const r of revs) add(+new Date(r.data), r.tempoMs != null ? Math.min(60000, +r.tempoMs) : null);
    for (const g of progress.grifados || []) if (g && g.criadoEm) add(+new Date(g.criadoEm), null);
    const out = new Map();
    for (const [k, evs] of porDia) {
        evs.sort((a, b) => a.t - b.t);
        let ms = 0;
        evs.forEach((ev, i) => {
            const gap = i ? ev.t - evs[i - 1].t : Infinity;
            ms += gap < pausa ? gap : Math.min(pausa, ev.ms != null ? ev.ms : 60000);   /* início de sessão: o tempo da própria atividade */
        });
        out.set(k, Math.max(ms, estudoGravado(k)));
    }
    for (const k of Object.keys((progress.orcamento || {}).estudo || {})) if (!out.has(k)) out.set(k, estudoGravado(k));
    return out;
}
const _tickRelogioOrc = _tickRelogio;
_tickRelogio = function () { const antes = _relogioMs; _tickRelogioOrc.apply(this, arguments); if (_relogioMs > antes) somarEstudoDoDia(_relogioMs - antes); };
/* os 20 minutos parados que o relógio desconta na inatividade saem também do dia */
const _pausarPorInatividadeOrc = pausarPorInatividade;
pausarPorInatividade = function () { _tickRelogio(); const antes = _relogioMs; const r = _pausarPorInatividadeOrc.apply(this, arguments); if (_relogioMs < antes) somarEstudoDoDia(_relogioMs - antes); return r; };

/* 60: os tempos do usuário (os mesmos do dever e das previsões; usados também na aba Desempenho, mesmo sem plano):
   medianas dos últimos 7 dias (até 30 se houver menos de 20 casos), sem teto e sem descanso */
function medidasDeTempo(pr) {
    const P = ORC_PADRAO, { primeiras, repeticoes } = pr || _primeirasRespostas();
    /* 57: mediana do que houver na janela (1 caso já vale; com menos de 20, "poucos dados"; sem nenhum, null) */
    const med = (lista, f, conv) => {
        const ult = _ultimosDias(lista.map(x => ({ t: +new Date(x.data || x.t), x })).filter(x => x.t), P.janelaDias);
        const vals = ult.map(o => f(o.x)).filter(x => x != null && Number.isFinite(x));
        return vals.length ? { v: conv(_mediana(vals)), medido: vals.length >= P.minEventos, n: vals.length } : { v: null, medido: false, n: 0 };
    };
    const m = {};
    m.tq = med(primeiras, _tempoDaResposta, ms => ms / 60000);                 /* M1: todas as primeiras respostas, sem descanso */
    m.tr = med(repeticoes, _tempoDaResposta, ms => ms / 60000);                /* M2: todas as refações */
    const revs = [];
    for (const c of Object.values(progress.cartoes || {})) for (const r of (c && c.revisoes) || []) if (r && r.data) revs.push(r);
    m.tc = med(revs, r => (r.tempoMs != null && +r.tempoMs > 0 ? +r.tempoMs : null), ms => ms / 1000);   /* M4: tempo total, sem teto */
    m._revs = revs;
    return m;
}
function montarEstadoOrcamento() {
    const pl = planoAtivo();
    if (!pl || !pl.data) return null;
    const cfg = cfgOrcamento(), hoje = isoDoDia(Date.now()), P = ORC_PADRAO;
    const disp = disponibilidadeDoPlano(pl);
    const horarioMin = [0, 1, 2, 3, 4, 5, 6].map(d => minutosDoDia(disp, d));
    const { primeiras, repeticoes } = _primeirasRespostas();
    const m = medidasDeTempo({ primeiras, repeticoes });
    const ultP = _ultimosDias(primeiras.map(x => ({ t: +new Date(x.data), x })), P.janelaDias);
    m.e = ultP.length ? { v: ultP.filter(o => o.x.opcao !== o.x.correta).length / ultP.length, medido: ultP.length >= P.minEventos, n: ultP.length } : { v: null, medido: false, n: 0 };
    const revs = m._revs; delete m._revs;
    /* M6: revisões até voltar a acertar, em cada esquecimento (todo o histórico) */
    const extras = [];
    for (const c of Object.values(progress.cartoes || {})) {
        const rv = ((c && c.revisoes) || []).filter(r => r && r.data).slice().sort((a, b) => String(a.data).localeCompare(String(b.data)));
        rv.forEach((r, i) => {
            if (+r.nota !== 1 || (i && +rv[i - 1].nota === 1)) return;
            let j = i + 1; while (j < rv.length && +rv[j].nota < 3) j++;
            if (j < rv.length) extras.push(j - i);
        });
    }
    m.x = extras.length ? { v: extras.reduce((a, b) => a + b, 0) / extras.length, medido: extras.length >= P.minEventos, n: extras.length } : { v: null, medido: false, n: 0 };
    const revsJ = _ultimosDias(revs.map(r => ({ t: +new Date(r.data), r })), P.janelaDias);
    const f = revsJ.length ? revsJ.filter(o => +o.r.nota === 1).length / revsJ.length : 0;
    /* M7/F4: estudo efetivo por dia da semana, desde o primeiro dia com atividade; F1: horários = estudo + descanso + ausência */
    const estudoPorDia = estudoPorDiaOrc(revs);
    const descPorDia = _descansoPorDia();
    const dias0 = [...estudoPorDia.keys(), ...descPorDia.keys()].sort();
    const primeiroDia = dias0[0] || null;
    let ef = null, hist = null;
    if (primeiroDia && primeiroDia < hoje) {
        const somaE = Array(7).fill(0), somaH = Array(7).fill(0);
        /* 60: médias por dia da semana (cada dia da semana pesa uma vez), para a semana bater com o horário do plano */
        const Z = () => Array(7).fill(0), cnt = Z(), sHor = Z(), sEst = Z(), sDq = Z(), sDc = Z(), sAus = Z();
        let nDias = 0;
        for (let dd = primeiroDia; dd < hoje; dd = _orcSomar(dd, 1)) {
            nDias++;
            const w = _orcDow(dd), hm = cfg.bloqueados.includes(dd) ? 0 : horarioMin[w];
            const eMin = (estudoPorDia.get(dd) || 0) / 60000, ds = descPorDia.get(dd) || { q: 0, c: 0 };
            cnt[w]++; sHor[w] += hm; sEst[w] += eMin; sDq[w] += ds.q; sDc[w] += ds.c;
            if (hm > 0) { somaE[w] += eMin; somaH[w] += hm; sAus[w] += Math.max(0, hm - eMin - ds.q - ds.c); }
        }
        const totH = somaH.reduce((a, b) => a + b, 0), totE = somaE.reduce((a, b) => a + b, 0);
        if (totH > 0) ef = somaH.map((hm, w) => (hm > 0 ? somaE[w] / hm : totE / totH));
        /* dia da semana que ainda não aconteceu: o horário do plano, com o estudo e o descanso na proporção dos outros dias */
        const totDq = sDq.reduce((a, b) => a + b, 0), totDc = sDc.reduce((a, b) => a + b, 0), pE = totH ? totE / totH : 0, pQ = totH ? totDq / totH : 0, pC = totH ? totDc / totH : 0;
        let hor = 0, est = 0, dq = 0, dc = 0, aus = 0;
        for (let w = 0; w < 7; w++) {
            if (cnt[w]) { hor += sHor[w] / cnt[w]; est += sEst[w] / cnt[w]; dq += sDq[w] / cnt[w]; dc += sDc[w] / cnt[w]; aus += sAus[w] / cnt[w]; continue; }
            const hm = horarioMin[w] || 0;
            hor += hm; est += hm * pE; dq += hm * pQ; dc += hm * pC; aus += Math.max(0, hm * (1 - pE - pQ - pC));
        }
        hist = { dias: nDias, desde: primeiroDia, horario: hor / 60, estudo: est / 60, descQ: dq / 60, descC: dc / 60, ausencia: aus / 60 };
    }
    /* revisões: um cartão novo (agenda do CRIVO até a prova) e os cartões que estão na revisão */
    const tHoje = Date.now(), tProva = +_orcDia(pl.data);
    const Rbase = revisoesPeloAlgoritmo(null, tHoje, tProva, 3);
    let revisoesExist = 0, nCart = 0, cartoesVencidos = 0;
    const fimHoje = fimDeHoje(), iniHoje = +new Date(new Date().setHours(0, 0, 0, 0));
    /* 62: cartões do começo do dia = os que vencem agora ∪ os que já foram revisados hoje pelo dever */
    const feitosDev = cartoesFeitosHojeNoDever(), vencDiaIds = new Set(feitosDev);
    for (const x of listarCartoes()) {
        if (cartaoForaDaRevisao(x)) continue;
        nCart++;
        if ((!x.estado || x.estado.proxima <= fimHoje) && !cartaoApagado(x.c)) { cartoesVencidos++; vencDiaIds.add(x.id); }
        revisoesExist += x.estado ? revisoesPeloAlgoritmo(x.estado, Math.max(tHoje, x.estado.proxima), tProva) : Rbase;
    }
    /* 58: refações de questões (revisão espaçada): vencidas hoje e atrasadas */
    let revQ = 0, revQHoje = 0, refAtrasadas = 0, revQReservadas = 0;
    /* 62: refações do começo do dia = as que vencem agora ∪ as questões já refeitas hoje */
    const revQDiaIds = new Set(repeticoes.filter(ev => isoDoDia(+new Date(ev.data)) === hoje).map(ev => `${ev.prova}|${ev.ano}|${ev.questao}`));
    /* 59: a primeira refação de uma questão errada desde a 59 já teve o tempo guardado no dia em que foi feita */
    const ini59 = _inicioDaReserva(), refeitas = new Set(repeticoes.map(ev => `${ev.prova}|${ev.ano}|${ev.questao}`));
    const reservada = new Set(primeiras.filter(ev => ini59 && isoDoDia(+new Date(ev.data)) >= ini59 && ev.opcao !== ev.correta).map(ev => `${ev.prova}|${ev.ano}|${ev.questao}`));
    for (const [k, c] of cartoesRevisao()) {
        const [b, a, q] = k.split('|');
        if (!(c.proxima <= fimHoje && exams?.[b]?.[a]?.[q])) continue;
        revQ++; revQDiaIds.add(k); if (c.proxima < iniHoje) refAtrasadas++; else revQHoje++;
        if (reservada.has(k) && !refeitas.has(k)) revQReservadas++;
    }
    /* o que passou do limite ontem ("Criar mesmo assim", "Reativar") sai do tempo de cartões de hoje */
    const ontem = _orcSomar(hoje, -1);
    const descontoHojeMin = ((progress.orcamento || {}).excessos || []).filter(x => x && x.data && isoDoDia(+new Date(x.data)) === ontem).reduce((t, x) => t + (+x.min || 0), 0);
    const diaPrimeira = primeiras.map(ev => isoDoDia(+new Date(ev.data)));
    const ini7 = _orcSomar(hoje, -7);
    const feitas7 = diaPrimeira.filter(dd => dd >= ini7 && dd < hoje).length;
    let diasEstudo7 = 0;
    for (let i = 1; i <= 7; i++) { const dd = _orcSomar(hoje, -i); if (horarioMin[_orcDow(dd)] > 0 && !cfg.bloqueados.includes(dd)) diasEstudo7++; }
    /* meta: a sua; sem meta, a sugerida (as que faltam nas bancas do plano, com no mínimo 200 por semana) */
    let metaSugerida = null;
    {
        const bancas = new Set(provasDoPlano(pl).map(p => p.banca));
        let faltam = 0;
        for (const b of bancas) for (const a of Object.keys((exams || {})[b] || {})) faltam += Object.keys(exams[b][a] || {}).length;
        faltam = Math.max(0, faltam - primeiras.filter(ev => bancas.has(ev.prova)).length);
        metaSugerida = primeiras.length + Math.max(faltam, Math.ceil(200 * Math.max(0, _orcDiasEntre(hoje, pl.data)) / 7));
    }
    const diasAtividade = [...estudoPorDia.values()].filter(x => x > 0).length;
    return {
        prova: pl.data, banca: provasDoPlano(pl)[0].banca, horarioMin, bloqueados: cfg.bloqueados, ef, hist,
        meta: cfg.meta || metaSugerida, metaSugerida: !cfg.meta, feitas: primeiras.length, feitas7, diasEstudo7,
        feitasHoje: diaPrimeira.filter(dd => dd === hoje).length, m, f, Rbase, revisoesExist, cartoes: nCart, invertido: cfg.invertido,
        piso: cfg.pisoCartoes > 0 ? cfg.pisoCartoes / 100 : null, revQ, revQHoje, refAtrasadas, revQReservadas, cartoesVencidos,
        cartoesVencidosDia: vencDiaIds.size, revQDia: revQDiaIds.size, cartoesFeitosHoje: feitosDev.size, cartoesDoDia: _cartoesDoDiaFixos(hoje),
        efMedio: hist && hist.horario > 0 ? hist.estudo / hist.horario : null, acervoFalta: _questoesQueFaltamNoCrivo(pl), descontoHojeMin, estudoPorDia,
        diaPrimeira, confiavel: primeiras.length >= P.confiavelQuestoes && diasAtividade >= P.confiavelDias, diasAtividade,
        /* compatibilidade com quem lia o estudo efetivo único */
        efetivo: { razao: ef ? ef.reduce((a, b) => a + b, 0) / 7 : null, medido: !!ef },
    };
}
/* F3: descanso por dia, dividido entre questões e cartões (cada descanso com teto de 15 min além do planejado) */
function _descansoPorDia() {
    const out = new Map();
    for (const d of Array.isArray(progress && progress.descansos) ? progress.descansos : []) {
        if (!d || !d.inicio) continue;
        const ms = Math.min(+d.ms || 0, (+d.planejadoMs || 0) + 15 * 60000), a = +d.msCartoes || 0, b = +d.msQuestoes || 0;
        let q, c;
        if (a + b > 0) { c = ms * a / (a + b); q = ms * b / (a + b); }
        else if (+d.cartoes && !+d.questoes) { c = ms; q = 0; } else if (+d.questoes && !+d.cartoes) { q = ms; c = 0; } else { q = ms / 2; c = ms / 2; }
        const k = isoDoDia(+new Date(d.inicio)), x = out.get(k) || { q: 0, c: 0 };
        x.q += q / 60000; x.c += c / 60000; out.set(k, x);
    }
    return out;
}
function _questoesQueFaltamNoCrivo(pl) {
    const bancas = new Set(provasDoPlano(pl).map(p => p.banca));
    let total = 0, feitas = 0;
    for (const b of bancas) for (const a of Object.keys((exams || {})[b] || {})) {
        total += Object.keys(exams[b][a] || {}).length;
    }
    const vistos = new Set();
    for (const ev of progress.registro || []) if (ev && ev.acao === 'confirmou' && bancas.has(ev.prova)) vistos.add(`${ev.prova}|${ev.ano}|${ev.questao}`);
    feitas = vistos.size;
    return total ? Math.max(0, total - feitas) : null;
}

/* 59: o dia em que o dever passou a guardar o tempo de refazer os erros (fica no progresso, sincronizado) */
function _inicioDaReserva() {
    if (!progress) return null;
    const o = (progress.orcamento ||= {});
    if (!o.reserva59) o.reserva59 = isoDoDia(Date.now());
    return o.reserva59;
}
let _orcCache = null;
function orcamentoAtual(forcar) {
    if (!progress || !currentRA || window.__orcamentoLivreNosTestes) return null;   /* só os testes automáticos antigos ligam isto */
    if (!forcar && _orcCache && Date.now() - _orcCache.t < 60000) return _orcCache.v;
    let v = null;
    try {
        /* 61: o limite de cartões depende do orçamento e o orçamento depende dos cartões na revisão (que dependem do
           limite): a conta se repete até o limite parar de mudar (no máximo 4 vezes; se oscilar, vale o menor) */
        const cfg = cfgOrcamento(), div = cfg.invertido ? 2 : 1, u = (progress.orcamento || {}).ultimo;
        let k = u && u.limites ? Math.max(1, Math.floor((u.limites.erro || 1) / div)) : 99, vistos = [];
        for (let i = 0; i < 4; i++) {
            _kMontagem = k; _selCache = null;
            _montandoOrc = true;
            let est; try { est = montarEstadoOrcamento(); } finally { _montandoOrc = false; }
            if (!est) { v = null; break; }
            v = calcularOrcamento(est, isoDoDia(Date.now())); v.estado = est; v.kUsado = k;
            const kNovo = Math.max(1, Math.floor((v.limites.erro || 1) / div));
            if (kNovo === k) break;
            vistos.push(k);
            if (vistos.includes(kNovo)) { k = Math.min(k, kNovo); if (i === 3) break; continue; }
            k = kNovo;
        }
        _kMontagem = null; _selCache = null;
        if (v) { _fixarDeverDoDia(v); _guardarOrcamento(v); }
    } catch (e) { _kMontagem = null; console.warn('orçamento de cartões:', e); }
    _orcCache = { t: Date.now(), v };
    return v;
}
/* 58: o dever do dia fica fixo desde o primeiro acesso do dia (o mesmo em todos os aparelhos, pelo Drive);
   salvar o plano o recalcula. O que faltar no fim do dia volta para a conta e é dividido pelos próximos dias. */
/* 60: ordem do dever do mesmo dia entre aparelhos: o recalculado (plano salvo) mais recente; depois o feito com a conta nova (custoQ); depois o primeiro */
function _ordemDever(x, y) {
    return y.dia.localeCompare(x.dia) || ((y.v >= 62) - (x.v >= 62)) || String(y.recalc || '').localeCompare(String(x.recalc || '')) || ((y.custoQ != null) - (x.custoQ != null)) || String(x.criado).localeCompare(String(y.criado));
}
const _CAMPOS_DEVER = ['novas', 'refazer', 'cartoes', 'min', 'horario', 'descanso', 'minNovas', 'minRefazer', 'minCartoes', 'custoQ', 'custoR', 'custoC',
    'qrest', 'livreHoje', 'livreTotal', 'vencidos', 'reservadas', 'capOk', 'desconto', 'maximo', 'k', 'v', 'cabemCart', 'cartoesFixos'];
function _fixarDeverDoDia(o) {
    if (!o || !o.dever) return;
    progress.orcamento ||= {};
    const g = progress.orcamento.dever;
    /* 60: o plano foi salvo hoje depois deste dever (aqui ou em outro aparelho): o dever é refeito */
    const rc = (progress.orcamento.deverRecalc || '').split('|'), refazerPorPlano = g && rc[0] === o.hoje && rc[1] > String(g.recalc || g.criado || '');
    if (g && g.dia === o.hoje && g.custoQ != null && g.k != null && g.v >= 62 && !refazerPorPlano) {   /* 62: sem v = feito antes da 62 (sem o começo do dia): refeito uma vez */   /* 61: sem k = feito antes da 61 (limite de ontem): refeito uma vez */   /* 59: um dever de hoje feito antes da 59 é refeito com a conta nova */
        Object.assign(o.dever, _CAMPOS_DEVER.reduce((x, k) => (g[k] != null && (x[k] = g[k]), x), {}), { fixo: g.criado });
        o.metaHoje = g.novas; if (o.revisoesHoje != null) o.revisoesHoje = g.cartoes;
        o.tetoCartoesMin = o.revisoesHoje != null && o.estado.m.tc.v ? o.revisoesHoje * o.estado.m.tc.v / 60 : o.tetoCartoesMin;
        return;
    }
    if (!o.calculavel) return;
    o.dever.k = o.kUsado != null ? o.kUsado : null; o.dever.v = 62;
    /* 62: os cartões do dia ficam fixos a partir daqui (salvar o plano ou sincronizar não muda) */
    if (_cartoesDoDiaFixos(o.hoje) == null) progress.orcamento.cartoesDia = { dia: o.hoje, n: o.dever.cartoes, criado: new Date().toISOString(), v: 62 };
    const criado = new Date().toISOString(), recalc = progress.orcamento.deverRecalc && progress.orcamento.deverRecalc.split('|')[0] === o.hoje ? progress.orcamento.deverRecalc.split('|')[1] : undefined;
    progress.orcamento.dever = Object.assign(_CAMPOS_DEVER.reduce((x, k) => (o.dever[k] != null && (x[k] = o.dever[k]), x), {}), { dia: o.hoje, criado }, recalc ? { recalc } : {});
    o.dever.fixo = criado;
    /* 60: o registro de cada dia guarda também as partes (para o gráfico dever × estudo real) */
    const reg = { dia: o.hoje, min: o.dever.min, novas: o.dever.novas, refazer: o.dever.refazer, cartoes: o.dever.cartoes, horario: o.dever.horario, em: criado };
    progress.orcamento.deveres = (progress.orcamento.deveres || []).filter(x => x && x.dia !== o.hoje).concat([reg]).sort((a, b) => a.dia.localeCompare(b.dia)).slice(-400);
    progress.orcamento.atualizado = criado; setDirty(true); salvarBackup();
}
function recalcularDeverDeHoje() {
    if (!progress) return;
    const o = (progress.orcamento ||= {});
    delete o.dever; o.deverRecalc = isoDoDia(Date.now()) + '|' + new Date().toISOString();   /* dia local | quando */
    _orcCache = null;
}
/* guarda o resumo do dia (só quando muda) e, desde a 57, o registro diário da previsão */
function _guardarOrcamento(o) {
    const r2 = (x, n) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(n));
    const med = Object.fromEntries(Object.entries(o.estado.m).map(([k, x]) => [k, { v: r2(x.v, 3), n: x.n }]));
    const resumo = {
        data: o.hoje, Cmax: Math.round(o.Cmax || 0), limites: o.limites, impossivel: o.impossivel,
        ritmoNecessario: r2(o.ritmoNecessario, 2), ritmoAtual: r2(o.ritmoAtual, 2), Hdisp: Math.round(o.Hdisp || 0), Qrest: o.Qrest,
        medidas: med, efetivo: o.estado.ef ? o.estado.ef.map(x => r2(x, 3)) : null,
    };
    progress.orcamento ||= {};
    const ant = progress.orcamento.ultimo;
    let mudou = false;
    if (!ant || JSON.stringify(ant) !== JSON.stringify(resumo)) {
        progress.orcamento.ultimo = resumo;
        const h = (progress.orcamento.historico ||= []).filter(x => x && x.data !== o.hoje);
        h.push(resumo); progress.orcamento.historico = h.slice(-400);
        mudou = true;
    }
    /* F11: uma linha por dia (a de hoje vai sendo atualizada) */
    if (o.calculavel) {
        const lin = { dia: o.hoje, pt: o.previsaoTempo, pr: o.previsaoRitmo, tq: med.tq.v, tr: med.tr.v, e: med.e.v, tc: med.tc.v,
            ef: resumo.efetivo ? r2(resumo.efetivo.reduce((a, b) => a + b, 0) / 7, 3) : null, em: new Date().toISOString() };
        const reg = (progress.orcamento.registroPrev ||= []);
        const i = reg.findIndex(x => x && x.dia === o.hoje), velho = i >= 0 ? reg[i] : null;
        const igual = velho && ['pt', 'pr', 'tq', 'tr', 'e', 'tc', 'ef'].every(k => velho[k] === lin[k]);
        if (!igual) { if (i >= 0) reg[i] = lin; else reg.push(lin); progress.orcamento.registroPrev = reg.sort((a, b) => a.dia.localeCompare(b.dia)).slice(-400); mudou = true; }
    }
    if (!mudou) return;
    progress.orcamento.atualizado = new Date().toISOString();
    setDirty(true); salvarBackup();
}
/* relógio por dia e aparelho: fica o maior de cada aparelho; guarda os 120 últimos dias */
function _mesclarEstudo(a, b) {
    const out = {};
    for (const x of [a || {}, b || {}]) for (const [dia, aps] of Object.entries(x)) for (const [ap, ms] of Object.entries(aps || {})) {
        out[dia] ||= {}; out[dia][ap] = Math.max(out[dia][ap] || 0, +ms || 0);
    }
    return Object.fromEntries(Object.keys(out).sort().slice(-120).map(k => [k, out[k]]));
}
/* {id: data} de dois aparelhos: fica a data mais recente de cada id (com diasMax, descarta as antigas) */
function _mesclarDatas(a, b, diasMax) {
    const out = {}, lim = diasMax ? new Date(Date.now() - diasMax * 86400000).toISOString() : '';
    for (const x of [a || {}, b || {}]) for (const [id, d] of Object.entries(x)) if (d && String(d) > lim && String(d) > String(out[id] || '')) out[id] = d;
    return out;
}
/* listas de dois aparelhos: uma entrada por chave (fica a mais recente pelo campo "em" ou "data"), em ordem */
function _mesclarLista(a, b, chave, max) {
    const m = new Map();
    for (const x of [...(a || []), ...(b || [])]) {
        if (!x) continue;
        const k = chave(x), y = m.get(k);
        if (!y || String(x.em || x.data || '') >= String(y.em || y.data || '')) m.set(k, x);
    }
    return [...m.values()].sort((p, q) => String(chave(p)).localeCompare(String(chave(q)))).slice(-max);
}
/* junta dois blocos "orcamento" (dois aparelhos) */
function mesclarOrcamento(a, b) {
    if (!a) return b || null; if (!b) return a;
    const novo = (x, y) => (!x ? y : !y ? x : String(y.atualizado || '') > String(x.atualizado || '') ? y : x);
    const hist = new Map(); [...(a.historico || []), ...(b.historico || [])].forEach(x => { if (x && x.data) hist.set(x.data, x); });
    const exc = new Map(); [...(a.excessos || []), ...(b.excessos || [])].forEach(x => { if (x && x.data) exc.set(`${x.data}|${x.chave}|${x.numero}`, x); });
    return {
        cfg: novo(a.cfg, b.cfg), ultimo: novo(a, b).ultimo || a.ultimo || b.ultimo,
        historico: [...hist.values()].sort((x, y) => x.data.localeCompare(y.data)).slice(-400),
        excessos: [...exc.values()].sort((x, y) => x.data.localeCompare(y.data)),
        estudo: _mesclarEstudo(a.estudo, b.estudo),
        reativados: _mesclarDatas(a.reativados, b.reativados), revisarHoje: _mesclarDatas(a.revisarHoje, b.revisarHoje, 3),
        registroPrev: _mesclarLista(a.registroPrev, b.registroPrev, x => x.dia, 400),
        dever: [a.dever, b.dever].filter(Boolean).sort(_ordemDever)[0] || undefined,
        deverRecalc: [a.deverRecalc, b.deverRecalc].filter(Boolean).sort().pop() || undefined,
        /* 62: cartões do dia: o dia mais recente; no mesmo dia, o da 62 fixado primeiro */
        cartoesDia: [a.cartoesDia, b.cartoesDia].filter(x => x && x.dia).sort((x, y) => y.dia.localeCompare(x.dia) || ((y.v >= 62) - (x.v >= 62)) || String(x.criado).localeCompare(String(y.criado)))[0] || undefined,
        deveres: _mesclarLista(a.deveres, b.deveres, x => x.dia, 400),
        reserva59: [a.reserva59, b.reserva59].filter(Boolean).sort()[0] || undefined,
        planoHist: _mesclarLista(a.planoHist, b.planoHist, x => x.data + '|' + (x.tipo || ''), 300),
        atualizado: [a.atualizado, b.atualizado].filter(Boolean).sort().pop() || null,
    };
}

let _idxQ = null;
function _indiceDasQuestoes() {
    const reg = progress.registro || [], av = progress.avaliacoes || [];
    const chave = `${reg.length}|${av.length}`;
    if (_idxQ && _idxQ.chave === chave) return _idxQ.m;
    const m = new Map();
    const pega = k => m.get(k) || m.set(k, { conf: [], av: [] }).get(k);
    for (const e of reg) if (e && e.acao === 'confirmou') pega(`${e.prova}|${e.ano}|${e.questao}`).conf.push({ t: +new Date(e.data), certa: e.opcao === e.correta });
    for (const a of av) if (a && a.nota) pega(`${a.prova}|${a.ano}|${a.questao}`).av.push({ t: +new Date(a.data), nota: +a.nota });
    for (const x of m.values()) { x.conf.sort((p, q) => p.t - q.t); x.av.sort((p, q) => p.t - q.t); }
    _idxQ = { chave, m };
    return m;
}
/* 'erro' (errou, Errei ou Difícil), 'bom', 'facil' ou null (sem resposta) da resposta mais recente até o momento t */
function tipoDaQuestao(prova, ano, questao, t) {
    const x = _indiceDasQuestoes().get(`${prova}|${ano}|${questao}`);
    if (!x) return null;
    const u = [...x.conf].reverse().find(c => c.t <= t + 1000 && t - c.t < 18 * 3600000);
    if (!u) return null;
    if (!u.certa) return 'erro';
    const nota = [...x.av].reverse().find(a => a.t >= u.t - 1000 && a.t - u.t < 18 * 3600000);
    if (!nota) return 'bom';                                             /* acerto ainda sem escolha: conta como Bom */
    return nota.nota <= 2 ? 'erro' : nota.nota === 3 ? 'bom' : 'facil';
}
/* ---------- 3. (atualização 56) situação de cada questão e dos cartões dela ----------
   Questão guardada: acertou na 1ª tentativa e nunca errou, ou acertou 2 vezes seguidas depois do último erro
   (Errei/Difícil contam como erro). Os cartões dela ficam guardados (fora da revisão) até você errar a questão.
   Questão errada (ou ainda sem resposta): ficam na revisão até o limite do dia (recalculado todo dia), primeiro
   os números com mais esquecimentos (empate: o menor número); os outros ficam guardados ("excesso").
   Ficam sempre na revisão: os de "Criar mesmo assim", os reativados (até a questão mudar de situação) e,
   se você tocou em "Desfazer" no aviso da 56, os cartões que já existiam antes dele.
   O invertido (frente ← verso) segue suspenso enquanto estiver desligado no plano. */
function resultadosDaQuestao(prova, ano, questao) {
    const x = _indiceDasQuestoes().get(`${prova}|${ano}|${questao}`);
    if (!x) return [];
    return x.conf.map(c => {
        if (!c.certa) return { t: c.t, certo: false };
        const nota = x.av.find(a => a.t >= c.t - 1000 && a.t - c.t < 18 * 3600000);
        return { t: c.t, certo: !(nota && nota.nota <= 2), porNota: !!(nota && nota.nota <= 2) ? nota.nota : 0 };
    });
}
function estadoDaQuestao(prova, ano, questao, ate) {
    const rs = resultadosDaQuestao(prova, ano, questao).filter(r => ate == null || r.t <= ate);
    if (!rs.length) return { estado: 'sem', desde: 0 };
    let ult = -1;
    rs.forEach((r, i) => { if (!r.certo) ult = i; });
    if (ult < 0) return { estado: 'guardada', desde: rs[0].t, motivo: 'acertou' };
    const seguidos = rs.length - 1 - ult;
    if (seguidos >= 2) return { estado: 'guardada', desde: rs[ult + 2].t, motivo: '2 acertos seguidos' };
    return { estado: 'erro', desde: rs[ult].t, acertosDepois: seguidos, porNota: rs[ult].porNota || 0, ultimaCerta: rs[rs.length - 1].certo };
}
const _numeroDoCartao = (id, c) => String((c && c.numero) || String(id).split('|')[3] || '');
const _esquecimentos = c => ((c && c.revisoes) || []).filter(r => +r.nota === 1).length;
function numerosPorQuestao(o) { return o ? Math.max(1, Math.floor((o.limites.erro || 0) / (o.porNumero || 1))) : Infinity; }
let _selCache = null, _montandoOrc = false, _kMontagem = null;
function selecaoDosCartoes() {
    if (!progress) return { porId: new Map(), porQ: new Map() };
    const cfg = cfgOrcamento();
    let k;
    if (_montandoOrc && _kMontagem != null) k = _kMontagem;
    else if (_montandoOrc) { const u = (progress.orcamento || {}).ultimo; k = u && u.limites ? Math.max(1, Math.floor((u.limites.erro || 1) / (cfg.invertido ? 2 : 1))) : 99; }
    else k = numerosPorQuestao(orcamentoAtual());
    const orc = progress.orcamento || {};
    let nrev = 0; for (const c of Object.values(progress.cartoes || {})) nrev += (c && c.revisoes ? c.revisoes.length : 0);
    const chave = [isoDoDia(Date.now()), k, (progress.registro || []).length, (progress.avaliacoes || []).length, Object.keys(progress.cartoes || {}).length, nrev,
        (progress.grifados || []).length, JSON.stringify(orc.cfg || {}), JSON.stringify(orc.reativados || {})].join('|');
    if (_selCache && _selCache.chave === chave) return _selCache.v;
    const isentos = cfg.isentosAte || '', reat = orc.reativados || {};
    const forcados = new Set((progress.grifados || []).filter(g => g && g.forcado && g.numero).map(g => `${g.prova}|${g.ano}|${g.questao}|${g.numero}`));
    const grupos = new Map();
    for (const x of listarCartoes()) {
        if (x.c.dir === 'vf' && !cfg.invertido) continue;
        const kq = `${x.c.prova}|${x.c.ano}|${x.c.questao}`;
        (grupos.get(kq) || grupos.set(kq, []).get(kq)).push(x);
    }
    const porId = new Map(), porQ = new Map();
    for (const [kq, lista] of grupos) {
        const [prova, ano, questao] = kq.split('|');
        const est = estadoDaQuestao(prova, ano, questao);
        const nums = new Map();
        for (const x of lista) {
            const n = _numeroDoCartao(x.id, x.c);
            const it = nums.get(n) || nums.set(n, { ids: [], esq: 0, fixo: false, escolha: false }).get(n);
            it.ids.push(x.id); it.esq = Math.max(it.esq, _esquecimentos(x.c));
            if (isentos && String(x.c.criado || '') <= isentos) it.fixo = true;
            if (forcados.has(`${kq}|${n}`)) it.fixo = it.escolha = true;
            const r = reat[x.id];
            if (r && +new Date(r) >= (est.desde || 0)) it.fixo = it.escolha = true;
        }
        const livres = [...nums.entries()].filter(([, it]) => !it.fixo);
        const ficam = est.estado === 'guardada' ? new Set()
            : new Set(livres.slice().sort((a, b) => b[1].esq - a[1].esq || (+a[0]) - (+b[0]) || a[0].localeCompare(b[0])).slice(0, k).map(([n]) => n));
        const info = { est, k, ativos: new Set(), fixos: new Set(), guardados: new Set(), escolhas: 0 };
        for (const [n, it] of nums) {
            if (it.fixo) { info.fixos.add(n); if (it.escolha) info.escolhas++; continue; }
            if (ficam.has(n)) { info.ativos.add(n); continue; }
            info.guardados.add(n);
            it.ids.forEach(id => porId.set(id, est.estado === 'guardada' ? 'guardado' : 'excesso'));
        }
        porQ.set(kq, info);
    }
    const v = { porId, porQ };
    _selCache = { chave, v };
    return v;
}
/* situação de um cartão: 'invertido' (suspenso), 'guardado' (questão acertada), 'excesso' (além do limite), null = na revisão */
function situacaoNoOrcamento(id, c) {
    if (!c) return null;
    if (window.__orcamentoLivreNosTestes) return null;
    if (c.dir === 'vf' && !cfgOrcamento().invertido) return 'invertido';
    return selecaoDosCartoes().porId.get(id) || null;
}
function cartaoForaDaRevisao(x) { return !!situacaoNoOrcamento(x.id, x.c); }
/* cartões guardados que voltam porque você errou a questão hoje: entram a partir de amanhã */
function _voltouHoje(x, ini) {
    const est = estadoDaQuestao(x.c.prova, x.c.ano, x.c.questao);
    if (est.estado !== 'erro' || est.desde < ini || +new Date(x.c.criado || 0) >= est.desde) return false;
    return estadoDaQuestao(x.c.prova, x.c.ano, x.c.questao, est.desde - 1).estado === 'guardada';
}
/* reativar (lista de guardados, "Revisar hoje"): o que estava fora da revisão volta e conta como excesso do dia */
function reativarCartoes(ids) {
    if (!progress) return 0;
    const o = orcamentoAtual(), agora = new Date().toISOString();
    progress.orcamento ||= {};
    const reat = (progress.orcamento.reativados ||= {});
    let n = 0;
    for (const id of ids) {
        const c = (progress.cartoes || {})[id], s = situacaoNoOrcamento(id, c);
        if (!c || (s !== 'guardado' && s !== 'excesso')) continue;
        reat[id] = agora; n++;
        const tw = String(id).replace(/\|fv$/, '|vf');                    /* o invertido do mesmo número vai junto */
        if (tw !== id && progress.cartoes[tw]) reat[tw] = agora;
    }
    if (n && o) (progress.orcamento.excessos ||= []).push({ data: agora, chave: 'reativados', numero: String(n), min: Math.round(o.custoCartaoMin * n * 10) / 10 });
    if (n) { progress.orcamento.atualizado = agora; _selCache = null; _orcCache = null; setDirty(true); salvarBackup(); }
    return n;
}
function revisarHoje(ids) {
    if (!progress || !ids.length) return;
    reativarCartoes(ids);
    progress.orcamento ||= {};
    const rh = (progress.orcamento.revisarHoje ||= {}), agora = new Date().toISOString();
    ids.forEach(id => { rh[id] = agora; });
    progress.orcamento.atualizado = agora; setDirty(true); salvarBackup();
}

/* 62: os cartões revisados hoje que contam no dever (cada cartão uma vez; os de "Revisar hoje" pedidos hoje ficam fora) */
function cartoesFeitosHojeNoDever() {
    const ini = +new Date(new Date().setHours(0, 0, 0, 0)), hoje = isoDoDia(Date.now());
    const rh = ((progress && progress.orcamento) || {}).revisarHoje || {}, ids = new Set();
    for (const [id, c] of Object.entries((progress && progress.cartoes) || {})) {
        if (!c || (rh[id] && isoDoDia(+new Date(rh[id])) === hoje)) continue;
        if (((c.revisoes) || []).some(r => r && +new Date(r.data) >= ini)) ids.add(id);
    }
    return ids;
}
/* 62: os cartões do dever de hoje, fixados uma vez por dia (progress.orcamento.cartoesDia = { dia, n, criado, v }) */
function _cartoesDoDiaFixos(hoje) {
    const x = ((progress && progress.orcamento) || {}).cartoesDia;
    return x && x.dia === hoje && x.v >= 62 && Number.isFinite(+x.n) ? +x.n : null;
}
/* 62: o dever de hoje está cumprido? (questões novas, refações e cartões; o tempo não entra) */
function deverDeHojeCumprido(o) {
    o = o || orcamentoAtual();
    const d = o && o.dever;
    if (!d || !d.horario || typeof feitosDoDiaNoDever !== 'function') return false;
    const f = feitosDoDiaNoDever(o.hoje);
    return f.novas >= d.novas && f.refeitas >= d.refazer && cartoesFeitosHojeNoDever().size >= d.cartoes;
}
let _adiadosHoje = 0, _extrasLiberados = false;
const _cartoesDeHojeOrc = cartoesDeHoje;
cartoesDeHoje = function () {
    const base = _cartoesDeHojeOrc.apply(this, arguments);
    if (!currentRA) return base;
    const ini = +new Date(new Date().setHours(0, 0, 0, 0)), hoje = isoDoDia(Date.now());
    const livre = !!window.__orcamentoLivreNosTestes;
    let lista = base.filter(x => !situacaoNoOrcamento(x.id, x.c) && (livre || !_voltouHoje(x, ini)));
    /* o limite do dia: os cartões do dever menos os já revisados hoje pelo dever; cumprido o dever inteiro,
       62: os que ficaram de fora são liberados como extra (os mais esquecidos primeiro) e entram os de "Revisar hoje" */
    _adiadosHoje = 0; _extrasLiberados = false;
    const o = orcamentoAtual();
    const rh = (progress.orcamento || {}).revisarHoje || {}, extra = [];
    const cumprido = !!(o && o.revisoesHoje != null && deverDeHojeCumprido(o));
    if (cumprido || !o || o.revisoesHoje == null) {
        const ja = new Set(lista.map(x => x.id));
        for (const [id, quando] of Object.entries(rh)) {
            if (ja.has(id) || isoDoDia(+new Date(quando)) !== hoje) continue;
            const c = (progress.cartoes || {})[id];
            if (!c || cartaoApagado(c) || situacaoNoOrcamento(id, c) || (c.revisoes || []).some(r => String(r.data) > String(quando))) continue;
            extra.push({ id, c, orfao: false, estado: estadoCartao(c) });
        }
    }
    if (o && o.revisoesHoje != null) {
        const cabem = Math.max(0, o.revisoesHoje - cartoesFeitosHojeNoDever().size);
        const peso = x => estadoDaQuestao(x.c.prova, x.c.ano, x.c.questao).estado === 'guardada' ? 2 : 1;
        const ordenada = lista.map((x, i) => ({ x, i, e: peso(x) })).sort((a, b) => a.e - b.e || a.i - b.i).map(q => q.x);
        if (cumprido) {
            _extrasLiberados = lista.length > 0;
            lista = ordenada.slice().sort((a, b) => _esquecimentos(b.c) - _esquecimentos(a.c));
        } else if (lista.length > cabem) {
            _adiadosHoje = lista.length - cabem;
            lista = ordenada.slice(0, cabem);
        }
    }
    lista = extra.concat(lista.filter(x => !extra.some(e => e.id === x.id)));
    return lista;
};
/* 62: adiantar cartões de dias futuros só depois do dever de hoje cumprido */
function _adiantarBloqueado() {
    if (typeof cartDiaSel === 'undefined' || !cartDiaSel || cartDiaSel <= isoDoDia(Date.now())) return false;
    const o = orcamentoAtual();
    return !!(o && o.dever && o.dever.horario && !deverDeHojeCumprido(o));
}
for (const id of ['cartIniciarBtn', 'cartLista']) {
    const el = document.getElementById(id);
    if (el) for (const tipo of ['click', 'keydown']) el.addEventListener(tipo, e => {
        if (tipo === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
        if (!_adiantarBloqueado()) return;
        e.stopImmediatePropagation(); e.preventDefault();
        const r = document.getElementById('cartResumo');
        if (r) r.textContent = 'Adiantar cartões de outros dias fica liberado quando o dever de hoje for cumprido.';
    }, true);
}
/* aviso na lista de cartões de hoje */
const _renderListaCartoesOrc = renderListaCartoes;
renderListaCartoes = function () {
    const r = _renderListaCartoesOrc.apply(this, arguments);
    try {
        const area = document.getElementById('cartListaArea');
        area.querySelector('.orc-adiados')?.remove();
        const hojeL = isoDoDia(Date.now());
        if (cartDiaSel === hojeL && (_adiadosHoje > 0 || _extrasLiberados)) {
            const p = document.createElement('p');
            p.className = 'desemp-nota orc-adiados';
            p.textContent = _extrasLiberados ? 'Dever de hoje cumprido: os cartões vencidos que ficaram de fora estão liberados como extra (os mais esquecidos primeiro).'
                : `Dever de hoje: ${_plural(_adiadosHoje, 'cartão vencido fica', 'cartões vencidos ficam')} de fora. ${_adiadosHoje === 1 ? 'Ele é liberado' : 'Eles são liberados'} quando o dever de hoje (questões novas, refações e cartões) for cumprido; senão, ${_adiadosHoje === 1 ? 'fica' : 'ficam'} para amanhã.`;
            area.prepend(p);
        }
        /* 62: adiantar dias futuros só depois do dever cumprido */
        if (cartDiaSel > hojeL && !deverDeHojeCumprido()) {
            const o = orcamentoAtual();
            if (o && o.dever && o.dever.horario) {
                const p = document.createElement('p');
                p.className = 'desemp-nota orc-adiados';
                p.textContent = 'Adiantar cartões de outros dias fica liberado quando o dever de hoje for cumprido.';
                area.prepend(p);
            }
        }
    } catch {}
    return r;
};

/* ---------- 4. limite por questão: grifos além do limite ficam só como marcação ---------- */
const _paresDosGrifosOrc = paresDosGrifos;
paresDosGrifos = function () {
    const todos = progress.grifados || [];
    if (!todos.some(g => g && g.semCartao)) return _paresDosGrifosOrc.apply(this, arguments);
    progress.grifados = todos.filter(g => !g || !g.semCartao);
    try { return _paresDosGrifosOrc.apply(this, arguments); } finally { progress.grifados = todos; }
};
/* a situação da questão e o limite dela (56: o limite vale para os cartões da questão que ficam na revisão) */
function limiteDaQuestao(prova, ano, questao) {
    const o = orcamentoAtual();
    if (!o) return null;
    const est = estadoDaQuestao(prova, ano, questao), k = numerosPorQuestao(o);
    const tipo = est.estado === 'guardada' ? 'guardada' : 'erro';
    const motivo = est.estado === 'sem' ? 'antes de responder: limite de questão errada'
        : est.estado === 'guardada' ? (est.motivo === 'acertou' ? 'acertou' : 'acertou 2 vezes seguidas')
        /* 62: o motivo de ela ainda contar como questão errada */
        : est.porNota && est.acertosDepois === 0 ? `acertou, mas classificou como ${est.porNota === 1 ? '"Errei"' : '"Difícil"'}: conta como erro`
        : est.acertosDepois === 1 ? 'errou antes · falta 1 acerto seguido para guardar'
        : est.porNota ? `classificou como ${est.porNota === 1 ? '"Errei"' : '"Difícil"'} · faltam 2 acertos seguidos para guardar`
        : 'errou na última resposta · faltam 2 acertos seguidos para guardar';
    return { tipo, limite: k * o.porNumero, numeros: k, motivo, porNumero: o.porNumero, o, est };
}
/* números da questão que ocupam o limite: os grifos numerados (menos os só-marcação), sem os guardados e sem os fixos */
function numerosUsados(prova, ano, questao, _desde, excetoId) {
    const s = new Set(), info = selecaoDosCartoes().porQ.get(`${prova}|${ano}|${questao}`);
    for (const g of progress.grifados || []) {
        if (!g || g.id === excetoId || g.semCartao || !g.numero || !g.lado) continue;
        if (String(g.prova) !== String(prova) || String(g.ano) !== String(ano) || String(g.questao) !== String(questao)) continue;
        const n = String(g.numero);
        if (info && (info.guardados.has(n) || info.fixos.has(n))) continue;
        s.add(n);
    }
    return s;
}
function contagemDaQuestao(prova, ano, questao) {
    const L = limiteDaQuestao(prova, ano, questao);
    if (!L) return null;
    const info = selecaoDosCartoes().porQ.get(`${prova}|${ano}|${questao}`);
    const usados = numerosUsados(prova, ano, questao);
    return Object.assign(L, { usados: usados.size * L.porNumero, fixos: info ? info.fixos.size : 0, guardados: info ? info.guardados.size : 0 });
}

/* barra "Cartões desta questão" no topo da correção */
function desenharBarraDoOrcamento() {
    const doc = docDaQuestao(), corr = doc && doc.getElementById('correctionContent');
    if (!corr || typeof modoSimulado !== 'undefined' && modoSimulado) return;
    const q = questoes[questaoAtualIndex];
    if (!q || !currentExam) return;
    let el = doc.getElementById('crivoOrcBarra');
    const c = contagemDaQuestao(currentExam, currentYear, q.num);
    if (!c) { if (el) el.remove(); return; }
    if (!el) { el = doc.createElement('div'); el.id = 'crivoOrcBarra'; corr.prepend(el); }
    el.style.cssText = 'border:1.5px solid #d3dbee;border-radius:10px;padding:8px 10px;margin:0 0 12px;font-size:14px;line-height:1.4;background:#fff;';
    const n = s => `<span style="color:#66708f;font-size:12.5px">${s}</span>`;
    const guard = c.guardados ? ` · ${c.guardados} ${c.guardados === 1 ? 'guardado' : 'guardados'}` : '';
    if (c.tipo === 'guardada') {
        el.innerHTML = `<b>Acertou: cartões guardados</b>${n(guard)}<br>` + n('Os cartões desta questão ficam fora da revisão até você errá-la. Os novos também.');
        return;
    }
    /* 59: uma barra só, pelo dever: verde até 80% do limite, amarela de 80% a 100%, vermelha no limite */
    const lim = c.limite, pct = Math.round(Math.min(1, lim ? c.usados / lim : 1) * 100), cheio = c.usados >= lim;
    const cor = cheio ? '#dc2626' : c.usados >= 0.8 * lim ? '#f59e0b' : '#16a34a';
    el.innerHTML = `<div style="display:flex;justify-content:space-between;gap:8px"><b>Dever desta questão: até ${lim} ${lim === 1 ? 'cartão' : 'cartões'}</b><b style="white-space:nowrap">${c.usados} de ${lim}</b></div>`
        + `<div style="height:9px;border-radius:5px;background:#e3e8f4;overflow:hidden;margin:6px 0 3px"><i style="display:block;height:100%;width:${pct}%;background:${cor}"></i></div>`
        + n(c.motivo + guard + (c.fixos ? ` · ${c.fixos} além do limite` : '')) + '<br>'
        + (c.o.impossivel ? n('A meta não cabe nem com todo o seu horário: cada questão errada fica com 1 cartão, o mais esquecido.')
            : cheio ? n('<b>Limite do dever atingido:</b> novos grifos ficam só como marcação ("Criar mesmo assim" desconta dos cartões de amanhã).')
            : n(`Cada cartão novo leva cerca de ${Math.max(1, Math.round(c.o.custoCartaoMin))} min de revisão até a prova.`))
        + (c.porNumero === 2 ? '<br>' + n('Cartão invertido ligado: cada número conta 2.') : '');
}
const _carregarQuestaoOrc = carregarQuestao;
carregarQuestao = async function () {
    const r = await _carregarQuestaoOrc.apply(this, arguments);
    setTimeout(() => { try { desenharBarraDoOrcamento(); } catch (e) { console.warn('orçamento:', e); } }, 250);
    return r;
};
window.addEventListener('message', ev => {
    if (!ev.data || !['QUESTION_ANSWERED', 'REVIEW_RATED'].includes(ev.data.type)) return;
    _orcCache = null;
    setTimeout(() => { try { desenharBarraDoOrcamento(); } catch {} }, 300);
});

/* na caixinha do grifo: a contagem e o limite (depois do número previsto, atualização 47) */
const _abrirEditorGrifoOrc = abrirEditorGrifo;
abrirEditorGrifo = function (spanEl) {
    _abrirEditorGrifoOrc(spanEl);
    const doc = docDaQuestao(), box = doc && doc.getElementById('crivoEditor');
    const h = (progress.grifados || []).find(g => g.id === spanEl.dataset.grifoId);
    if (!box || !h) return;
    const sit = box.querySelector('#crivoSituacao');
    const linha = doc.createElement('div');
    linha.id = 'crivoLimite';
    linha.style.cssText = 'border-radius:6px;padding:6px 8px;margin-top:6px;font-size:12px;line-height:1.45;';
    (sit || box.querySelector('input[name="crivoLado"]').closest('div')).insertAdjacentElement('afterend', linha);
    const avaliar = () => {
        const L = limiteDaQuestao(h.prova, h.ano, h.questao);
        const manter = !!h.parecido;                                         /* 56: virou só marcação por ser parecido com um cartão seu */
        if (!L || !h.numero || !h.lado || L.tipo === 'guardada') {
            if (h.semCartao && !manter) { delete h.semCartao; _gravarGrifo(); }
            linha.style.display = L && L.tipo === 'guardada' && h.numero && h.lado ? '' : 'none';
            if (L && L.tipo === 'guardada') { linha.style.background = '#f1f3f8'; linha.style.color = '#4b5263'; linha.textContent = 'Acertou: este cartão fica guardado (fora da revisão) até você errar a questão.'; }
            return;
        }
        if (manter) { linha.style.display = 'none'; return; }
        const usados = numerosUsados(h.prova, h.ano, h.questao, 0, h.id);
        const existe = (progress.grifados || []).some(g => g && g.id !== h.id && !g.semCartao && String(g.numero) === String(h.numero)
            && String(g.prova) === String(h.prova) && String(g.ano) === String(h.ano) && String(g.questao) === String(h.questao));
        const novo = !existe && !usados.has(String(h.numero));
        const antes = h.semCartao;
        const passa = novo && !h.forcado && usados.size >= L.numeros;
        if (passa) h.semCartao = true; else delete h.semCartao;
        if (!!antes !== !!h.semCartao) _gravarGrifo();
        const total = (usados.size + (h.semCartao ? 0 : novo ? 1 : 0)) * L.porNumero;
        linha.style.display = '';
        if (h.semCartao) {
            linha.style.background = '#fdecee'; linha.style.color = '#8f1d24';
            linha.innerHTML = `<b>Limite desta questão: ${L.limite} ${L.limite === 1 ? 'cartão' : 'cartões'}.</b><br>Este grifo fica só como marcação, sem cartão.`
                + '<br><button type="button" id="crivoCriarAssim" style="margin-top:5px;border:1.5px solid #f3b8bf;background:#fff;color:#8f1d24;border-radius:8px;padding:5px 9px;font-weight:700;cursor:pointer;">Criar mesmo assim</button>';
            linha.querySelector('#crivoCriarAssim').addEventListener('click', ev => {
                ev.stopPropagation();
                const min = Math.max(1, Math.round(L.o.custoCartaoMin * L.porNumero));
                if (!confirm(`Este cartão vai custar cerca de ${min} min de revisão até a prova, tempo que sai das questões. Esse tempo sai dos cartões de amanhã. Criar mesmo assim?`)) return;
                h.forcado = true; delete h.semCartao;
                progress.orcamento ||= {};
                (progress.orcamento.excessos ||= []).push({ data: new Date().toISOString(), chave: `${h.prova}|${h.ano}|${h.questao}`, numero: String(h.numero), min });
                _selCache = null; _gravarGrifo(); avaliar();
            });
        } else {
            const cheio = total >= L.limite;
            linha.style.background = cheio ? '#fff3d6' : '#f1f3f8'; linha.style.color = cheio ? '#8a5300' : '#4b5263';
            if (!cheio && total >= 0.8 * L.limite) { linha.style.background = '#fff3d6'; linha.style.color = '#8a5300'; }
            linha.innerHTML = `Dever desta questão: <b>${total} de ${L.limite}</b> cartões · ${escapeHtml(L.motivo)}${cheio ? ' · limite' : ''}`;
        }
        if (novo && !h.semCartao && !antes && _ultimoNovo !== h.id + '|' + h.numero) { _ultimoNovo = h.id + '|' + h.numero; }   /* 62: sem a faixa no topo */
        desenharBarraDoOrcamento();
    };
    const _gravarGrifo = () => { h.atualizado = new Date().toISOString(); setDirty(true); salvarBackup(); try { atualizarCorGrifos(); } catch {} };
    box.querySelector('#crivoNum')?.addEventListener('input', () => setTimeout(avaliar, 20));
    box.querySelectorAll('input[name="crivoLado"]').forEach(r => r.addEventListener('change', () => setTimeout(avaliar, 40)));
    setTimeout(avaliar, 60);
};
let _ultimoNovo = '';

/* ---------- 5. faixa do dever de hoje (59: substitui "Rumo à meta"; aparece ao responder e ao criar um cartão, some em 6 s) ---------- */
let _faixaTimer = null;
function mostrarFaixaRumoAMeta() {
    const o = orcamentoAtual(true);
    if (!o || !o.dever || !o.dever.horario || typeof feitosDoDiaNoDever !== 'function') return;
    const d = o.dever, f0 = feitosDoDiaNoDever(o.hoje);
    let f = document.getElementById('faixaRumoMeta');
    if (!f) { f = document.createElement('div'); f.id = 'faixaRumoMeta'; f.className = 'faixa-rumo'; f.setAttribute('role', 'status'); document.body.appendChild(f); f.addEventListener('click', () => { f.hidden = true; }); }
    const s = typeof situacaoDoDeverAgora === 'function' ? situacaoDoDeverAgora() : null;
    f.className = 'faixa-rumo ' + (f0.min >= d.min || (s && !s.atras) ? 'ok' : 'atencao');
    const hm = typeof _hmAviso === 'function' ? _hmAviso : (m => `${Math.round(m)} min`);
    f.innerHTML = `<span><b>Dever de hoje</b></span><span>Questões novas <b>${f0.novas}/${d.novas}</b></span><span>Refações <b>${f0.refeitas}/${d.refazer}</b></span>`
        + `<span>Cartões <b>${f0.cartoes}/${d.cartoes}</b></span><span>Tempo <b>${hm(f0.min)} de ${hm(d.min)}</b></span>`;
    f.hidden = false;
    clearTimeout(_faixaTimer); _faixaTimer = setTimeout(() => { f.hidden = true; }, 6000);
}
/* 62: a faixa não aparece mais ao responder nem ao criar cartão (atrapalhava os ícones do topo); a função fica para uso manual */
const _dataCurtaOrc = iso => iso.split('-').reverse().join('/');

/* ---------- 6. ajustes no editor do plano ---------- */
const _abrirEdicaoPlanoOrc = abrirEdicaoPlano;
abrirEdicaoPlano = function () {
    const r = _abrirEdicaoPlanoOrc.apply(this, arguments);
    try {
        const ov = document.getElementById('planoEdOverlay'), corpo = ov && ov.querySelector('.plano-ed-corpo');
        if (!corpo) return r;
        const sec = document.createElement('div');
        sec.id = 'orcEditor';
        corpo.insertAdjacentElement('afterend', sec);
        const desenhar = () => {
            const c = cfgOrcamento(), o = orcamentoAtual(true), est = o && o.estado;
            const falta = est && est.acervoFalta;
            const ef = est && est.ef, pct = x => `${Math.round(x * 100)}%`;
            sec.innerHTML = '<section class="plano-ed-bloco"><h4>6. Meta de questões</h4>'
                + `<label class="orc-lin">Até a prova principal${o ? ` (${_dataCurtaOrc(o.prova)})` : ''}: <input type="number" id="orcMeta" min="1" step="50" value="${c.meta || ''}" placeholder="${est ? est.meta : ''}" aria-label="Meta de questões"> questões</label>`
                + (c.meta ? '' : `<p class="desemp-nota">Sem meta, vale a sugerida: ${est ? est.meta.toLocaleString('pt-BR') : '—'} (as que faltam nas bancas do plano, com no mínimo 200 por semana). É o único número que não vem dos seus dados.</p>`)
                + (falta != null && est && est.meta - est.feitas > falta ? `<p class="desemp-nota">⚠️ No CRIVO faltam ${falta.toLocaleString('pt-BR')} questões das bancas escolhidas. A meta fica valendo e vai fechando conforme novas provas entram no CRIVO.</p>` : '')
                + '</section>'
                + '<section class="plano-ed-bloco"><h4>7. Dias bloqueados</h4><p class="desemp-nota">Plantões, viagens: não contam como dia de estudo.</p>'
                + `<div class="orc-chips">${c.bloqueados.filter(x => x >= isoDoDia(Date.now())).map(x => `<button type="button" class="orc-chip" data-desbloq="${x}" aria-label="Desbloquear ${_dataCurtaOrc(x)}">${_dataCurtaOrc(x)} ✕</button>`).join('') || '<span class="desemp-nota">Nenhum.</span>'}</div>`
                + '<div class="orc-lin"><input type="date" id="orcBloqData" aria-label="Dia para bloquear"><button type="button" class="aparencia-btn" id="orcBloqBtn">+ Bloquear</button></div></section>'
                + '<section class="plano-ed-bloco"><h4>8. Cartões</h4>'
                + `<label class="orc-lin"><input type="checkbox" id="orcInvertido" ${c.invertido ? 'checked' : ''}> Criar também verso → frente <span class="desemp-nota">(ligado, cada número conta 2 cartões)</span></label>`
                + `<p class="desemp-nota">${c.invertido ? 'Os cartões invertidos estão na revisão.' : 'Os cartões invertidos ficam suspensos (não são apagados): ligue para trazê-los de volta.'}</p>`
                + `<label class="orc-lin">Piso diário para cartões: <input type="number" id="orcPiso" min="0" max="100" value="${c.pisoCartoes || ''}" placeholder="sem piso" style="width:5.5em"> % do seu tempo real do dia</label>`
                + '<p class="desemp-nota">Vazio = sem piso: os cartões ficam só com o tempo que sobra depois das questões do dia.</p></section>'
                + '<section class="plano-ed-bloco"><h4>9. Estudo efetivo</h4>'
                + (ef ? `<p>Dos seus horários, você estudou de fato: ${ORDEM_DIAS.map(d => `${DIAS_SEMANA[d].slice(0, 3)} <b>${pct(ef[d])}</b>`).join(' · ')}</p>` : '<p>Ainda sem dias de estudo para medir.</p>')
                + '<p class="desemp-nota">Tempo estudando no CRIVO (sem descanso) ÷ tempo dos seus horários, por dia da semana, desde o seu primeiro dia. As previsões usam essa parte dos horários.</p></section>';
        };
        sec.addEventListener('change', e => {
            const t = e.target;
            if (t.id === 'orcMeta') salvarCfgOrcamento({ meta: +t.value > 0 ? Math.round(+t.value) : null });
            else if (t.id === 'orcInvertido') salvarCfgOrcamento({ invertido: t.checked });
            else if (t.id === 'orcPiso') salvarCfgOrcamento({ pisoCartoes: +t.value > 0 ? Math.min(100, +t.value) : null });
            else return;
            desenhar();
        });
        sec.addEventListener('click', e => {
            const c = cfgOrcamento();
            if (e.target.dataset.desbloq) { salvarCfgOrcamento({ bloqueados: c.bloqueados.filter(x => x !== e.target.dataset.desbloq) }); desenhar(); }
            if (e.target.id === 'orcBloqBtn') {
                const v = sec.querySelector('#orcBloqData').value;
                if (!/^\d{4}-\d\d-\d\d$/.test(v)) return;
                salvarCfgOrcamento({ bloqueados: [...new Set([...c.bloqueados, v])].sort() }); desenhar();
            }
        });
        desenhar();
    } catch (e) { console.warn('orçamento no editor:', e); }
    return r;
};

/* gráfico de questões acumuladas: real, necessário e previsão (aba Plano e, desde a 56, Início) */
function svgQuestoesAcumuladas(o) {
    const est = o.estado;
    const ini = est.diaPrimeira.length ? est.diaPrimeira.slice().sort()[0] : o.hoje;
    const tot = Math.max(est.meta, est.feitas, 1), dTot = Math.max(1, _orcDiasEntre(ini, o.prova));
    const X = dd => 30 + 300 * _orcLim(_orcDiasEntre(ini, dd) / dTot, 0, 1), Y = n => 130 - 120 * Math.min(1, n / tot);
    const porDia = new Map(); est.diaPrimeira.forEach(dd => porDia.set(dd, (porDia.get(dd) || 0) + 1));
    let acc = 0; const pts = [`${X(ini)},${Y(0)}`];
    [...porDia.keys()].sort().forEach(dd => { acc += porDia.get(dd); pts.push(`${X(dd).toFixed(1)},${Y(acc).toFixed(1)}`); });
    const prevX = o.previsao ? X(o.previsao > o.prova ? o.prova : o.previsao) : X(o.prova);
    const prevY = o.previsao && o.previsao > o.prova ? Y(o.previsaoRitmo) : Y(est.meta);
    return '<svg class="orc-graf" viewBox="0 0 340 150" role="img" aria-label="Questões acumuladas: real, necessário e previsão">'
        + '<line x1="30" y1="130" x2="335" y2="130" stroke="currentColor" opacity=".25"/><line x1="30" y1="8" x2="30" y2="130" stroke="currentColor" opacity=".25"/>'
        + `<text x="0" y="14" font-size="9" fill="currentColor" opacity=".7">${tot.toLocaleString('pt-BR')}</text><text x="20" y="133" font-size="9" fill="currentColor" opacity=".7">0</text>`
        + `<text x="30" y="145" font-size="9" fill="currentColor" opacity=".7">${_dataCurtaOrc(ini).slice(3)}</text><text x="300" y="145" font-size="9" fill="currentColor" opacity=".7">${_dataCurtaOrc(o.prova).slice(3)}</text>`
        + `<polyline points="${X(o.hoje)},${Y(est.feitas)} ${X(o.prova)},${Y(est.meta)}" fill="none" stroke="#66708f" stroke-dasharray="4 3" stroke-width="1.6"/>`
        + `<polyline points="${pts.join(' ')}" fill="none" stroke="#2b3f9a" stroke-width="2.4"/>`
        + (o.ritmoAtual > 0 ? `<polyline points="${X(o.hoje)},${Y(est.feitas)} ${prevX},${prevY}" fill="none" stroke="#A63268" stroke-dasharray="2 3" stroke-width="1.8"/>` : '')
        + '</svg>';
}
/* ---------- 7. painel na aba Plano (refeito na 57) ---------- */
const _numOrc = (x, d) => (x == null || !Number.isFinite(x) ? '—' : (Math.round(x * 10 ** d) / 10 ** d).toLocaleString('pt-BR'));
const _hOrc = x => `${_numOrc(x, 1)} h`;
const _ROT_MEDIDA = { tq: ['tempo por questão', 'min', 1], tr: ['tempo para refazer', 'min', 1], e: ['taxa de erro', '%', 0], tc: ['tempo por cartão', 's', 0], ef: ['estudo efetivo', '%', 0], x: ['revisões extras por esquecimento', '', 1] };
function _valMedida(k, v) { const r = _ROT_MEDIDA[k]; return r[1] === '%' ? `${_numOrc(v * 100, 0)}%` : `${_numOrc(v, r[2])}${r[1] ? ' ' + r[1] : ''}`; }
/* selo de confiança (F10) */
function seloDeConfianca(o) {
    const e = o.estado;
    return e.confiavel ? '<span class="orc-selo ok">confiável</span>'
        : `<span class="orc-selo">em calibração · ${e.feitas} de ${ORC_PADRAO.confiavelQuestoes} questões, ${e.diasAtividade} de ${ORC_PADRAO.confiavelDias} dias</span>`;
}
/* F8 em uma frase */
function textoDoQueMudar(o) {
    const x = o.mudar, h = o.hist;
    if (!x) return '';
    if (x.tipo === 'ok') return 'No ritmo da meta: o seu estudo real já cobre o necessário.';
    if (x.tipo === 'estudo') return `estudar <b>+${_hOrc(x.h)} por semana</b>. Cabe nos horários em que hoje você não estuda (cerca de ${_hOrc(h.ausencia)}).`;
    if (x.tipo === 'descanso') return `estudar <b>+${_hOrc(x.estudo)} por semana</b> (todo o tempo livre dos horários) e descansar no máximo <b>${_hOrc(x.descQ + x.descC)} por semana</b> (questões ${_hOrc(x.descQ)}, cartões ${_hOrc(x.descC)}).`;
    if (x.tipo === 'cartoes') return `estudar <b>+${_hOrc(x.estudo)} por semana</b>, sem descanso além do necessário, e no máximo <b>${_hOrc(Math.max(0, x.cartoesSemana))} de cartões por semana</b>.`;
    if (x.tipo === 'refacoes') return `estudar <b>+${_hOrc(x.estudo)} por semana</b>, sem descanso extra, sem cartões novos e <b>refazendo só o essencial</b>.`;
    return `nem com todo o horário estudando cabe a meta: a meta que cabe é <b>${x.meta.toLocaleString('pt-BR')} questões</b>.`;
}
let _filtroReg = { de: '', ate: '' }, _filtroHist = { de: '', ate: '' };
function _cabecalhoMin(chave, titulo, rotulo) {
    const min = !!cfgOrcamento().min[chave];
    return `<h3 class="orc-h3 orc-cab">${titulo}<button type="button" class="orc-min" data-min="${chave}" aria-expanded="${!min}">${min ? '▸ Mostrar' : `▾ ${rotulo || 'Esconder'}`}</button></h3>`;
}
function _filtroDatas(qual, f) {
    return `<div class="orc-filtro" data-filtro="${qual}"><label>de <input type="date" data-f="de" value="${f.de}"></label><label>até <input type="date" data-f="ate" value="${f.ate}"></label>${f.de || f.ate ? '<button type="button" class="aparencia-btn" data-f="limpar">Limpar</button>' : ''}</div>`;
}
function _linhasRegistro() {
    const reg = ((progress.orcamento || {}).registroPrev || []).slice().sort((a, b) => a.dia.localeCompare(b.dia));
    const out = [];
    reg.forEach((x, i) => {
        const ant = reg[i - 1];
        let causa = 'primeiro registro';
        if (ant) {
            let melhor = null;
            for (const k of ['tq', 'tr', 'e', 'tc', 'ef']) {
                if (x[k] == null || ant[k] == null || x[k] === ant[k]) continue;
                const rel = Math.abs(x[k] - ant[k]) / Math.max(1e-9, Math.abs(ant[k]));
                if (!melhor || rel > melhor.rel) melhor = { k, rel };
            }
            causa = melhor ? `${_ROT_MEDIDA[melhor.k][0]} ${x[melhor.k] > ant[melhor.k] ? 'subiu' : 'caiu'} de ${_valMedida(melhor.k, ant[melhor.k])} para ${_valMedida(melhor.k, x[melhor.k])}` : 'sem mudança nas medidas';
        }
        out.push({ dia: x.dia, de: ant ? ant.pt : null, para: x.pt, causa });
    });
    return out.reverse();
}
/* 59: a conta do dever de hoje, passo a passo, com os números do dia */
function _passoAPassoDoDever(o) {
    const d = o.dever;
    if (!o.calculavel || !d) return '';
    if (!d.horario) return '<p class="desemp-nota">Hoje não tem horário no plano: sem dever.</p>';
    const N = x => Math.round(x).toLocaleString('pt-BR'), m1 = x => _numOrc(x, 2), hm = x => (typeof _hmAviso === 'function' ? _hmAviso(Math.round(x)) : `${Math.round(x)} min`);
    const p = (t, ls) => `<p class="orc-passo-t"><b>${t}</b></p><ol class="orc-passos">${ls.map(x => `<li>${x}</li>`).join('')}</ol>`;
    const fixo = d.fixo ? ` (calculado às ${new Date(d.fixo).toTimeString().slice(0, 5)}, no primeiro acesso de hoje; fica igual até amanhã)` : '';
    if (d.livreHoje == null) return `<p class="desemp-nota">Dever de hoje${fixo}: ${d.novas} questões novas, ${d.refazer} refações e ${d.cartoes} cartões.</p>`;
    let s = `<h4 class="orc-h4">Dever de hoje, passo a passo${fixo}</h4>`;
    s += p(`Questões novas: ${d.novas}`, [
        `Questões que faltam: <b>${N(d.qrest)}</b>`,
        `Tempo de hoje para questões: horário ${N(d.horario)} min − cartões ${N(d.vencidos * d.custoC)} − refações ${N(d.minRefazer)}${d.desconto ? ` − excesso de ontem ${N(d.desconto)}` : ''} = <b>${N(d.livreHoje)} min</b>`,
        `Tempo para questões até a prova: horário até a prova − cartões − refações pendentes = <b>${N(d.livreTotal)} min</b>`,
        d.capOk ? `${N(d.qrest)} × ${N(d.livreHoje)} ÷ ${N(d.livreTotal)} = ${_numOrc(d.qrest * d.livreHoje / Math.max(1, d.livreTotal), 1)} → arredonda para cima: <b>${d.novas}</b>${d.novas < Math.ceil(d.qrest * d.livreHoje / Math.max(1, d.livreTotal)) ? ' (limitado ao que cabe hoje)' : ''}`
            : `A meta não cabe no horário: o dever é o máximo que cabe hoje = <b>${d.novas}</b>`,
        `Tempo: ${d.novas} × (tq + e × tr) = ${d.novas} × ${m1(d.custoQ)} min = <b>${hm(d.minNovas)}</b> (já inclui refazer as que você errar)`]);
    s += p(`Refações: ${d.refazer}`, [
        'Todas as pendentes (as que vencem hoje e as atrasadas), até onde couberem no horário de hoje',
        d.reservadas ? `${d.reservadas} delas já tiveram o tempo guardado no dia em que você fez a questão: não somam tempo de novo` : 'Cada uma leva tr',
        `Tempo: <b>${hm(d.minRefazer)}</b>`]);
    s += p(`Cartões: ${d.cartoes}`, [
        `Na revisão e vencendo no começo do dia (os que vencem agora + os já revisados hoje): <b>${N(d.vencidos)}</b> (sem os guardados, os acima do limite e os invertidos desligados)`,
        'Este número é calculado uma vez por dia, no primeiro acesso, e não muda até amanhã (nem ao salvar o plano ou sincronizar)',
        `Cabem no tempo que sobra: ${d.cartoes < d.vencidos ? `<b>${d.cartoes}</b>; os outros ficam para amanhã` : '<b>todos</b>'}`,
        `Tempo: ${d.cartoes} × ${m1(d.custoC * 60)} s = <b>${hm(d.minCartoes)}</b>`,
        'Os de "Revisar hoje" e os que ficaram de fora entram depois que o dever de hoje for cumprido']);
    s += `<p class="orc-passo-t"><b>Dever total: ${hm(d.min)}</b> · descanso disponível: ${hm(d.descanso)} · máximo de questões novas que cabem hoje: ${d.maximo != null ? d.maximo : o.dever.maximo}</p>`;
    s += `<p class="orc-passo-t"><b>Limite de cartões por questão errada: ${o.limites.erro}</b></p><ol class="orc-passos"><li>Sobra até a prova = horário ${N(o.Cap / 60)} h − questões, cartões e refações ${N(o.N / 60)} h = <b>${N((o.Cap - o.N) / 60)} h</b></li>`
        + `<li>Custo de um cartão novo até a prova: ${_numOrc(o.R, 2)} revisões × ${m1(o.estado.m.tc.v)} s = <b>${m1(o.custoCartaoMin)} min</b></li>`
        + `<li>Questões que você ainda vai errar: ${N(o.Qrest)} × ${_numOrc(o.estado.m.e.v * 100, 1)}% = <b>${N(o.Qrest * o.estado.m.e.v)}</b></li>`
        + `<li>${N(o.Cap - o.N)} min ÷ ${m1(o.custoCartaoMin)} ÷ ${N(o.Qrest * o.estado.m.e.v)} → <b>${o.limites.erro}</b>. Se você errar mais, o limite cai; se errar menos, sobe.</li></ol>`;
    return s;
}
function _blocoComoCalculado(o) {
    const e = o.estado, m = e.m, n = k => (m[k] && m[k].n ? ` (${m[k].n}${m[k].medido ? '' : ', poucos dados'})` : ' (sem dados)');
    const lin = (f, val) => `<tr><td>${f}</td><td>${val}</td></tr>`;
    return '<details class="orc-como"><summary>ℹ️ Como é calculado</summary>' + _passoAPassoDoDever(o) + '<h4 class="orc-h4">Fórmulas e medidas</h4><table class="orc-tab">'
        + lin('tq = mediana(tempo até confirmar + leitura da correção) das primeiras respostas, últimos 7 dias (até 30 para juntar 20)', _valMedida('tq', m.tq.v) + n('tq'))
        + lin('tr = mediana do tempo das refações', _valMedida('tr', m.tr.v) + n('tr'))
        + lin('e = primeiras respostas erradas ÷ primeiras respostas', _valMedida('e', m.e.v) + n('e'))
        + lin('tc = mediana do tempo de cada revisão de cartão', _valMedida('tc', m.tc.v) + n('tc'))
        + lin('x = revisões até voltar a acertar, em cada esquecimento', _valMedida('x', m.x.v) + n('x'))
        + lin('ef(dia da semana) = estudo real ÷ horários, desde o primeiro dia', e.ef ? ORDEM_DIAS.map(d => `${DIAS_SEMANA[d].slice(0, 3)} ${Math.round(e.ef[d] * 100)}%`).join(' · ') : 'sem dados')
        + lin('Tempo disponível = Σ horário do dia × ef, dias até a prova (sem bloqueados)', _hOrc(o.Hdisp))
        + lin('Questões que faltam = meta − feitas', o.Qrest.toLocaleString('pt-BR'))
        + (o.calculavel ? lin('Tempo das questões = faltam × (tq + e × tr) ÷ 60', _hOrc(o.Hq))
            + lin('R = agenda do CRIVO até a prova × (1 + taxa de esquecimento × x)', _numOrc(o.R, 1))
            + lin('Tempo dos cartões na revisão = revisões da agenda × (1 + esquec. × x) × tc', _hOrc(o.Hexist))
            + lin('Saldo = disponível − questões − cartões', _hOrc(o.Hcartoes))
            + lin('Estudo necessário por semana = (questões + cartões) ÷ semanas até a prova', _hOrc(o.EnSemanaH))
            + lin('Questões que cabem = (disponível − cartões) ÷ (tq + e × tr)', o.Qc.toLocaleString('pt-BR'))
            + lin('Tempo por questão alvo = (disponível − cartões) ÷ faltam − e × tr', `${_numOrc(o.alvoMin, 1)} min`)
            + lin('Limite por questão errada (dever) = máx(1, ⌊(horário até a prova − questões − cartões − refações) ÷ custo de um cartão ÷ (faltam × e)⌋)', String(o.limites.erro))
            + lin('Previsão pelo tempo = feitas + questões que cabem', o.previsaoTempo.toLocaleString('pt-BR')) : '')
        + lin('Previsão pelo ritmo = feitas + (novas nos últimos 7 dias ÷ dias com horário) × dias até a prova', o.previsaoRitmo.toLocaleString('pt-BR'))
        + '</table></details>';
}
const _renderPlanoOrc = renderPlano;
renderPlano = function () {
    const r = _renderPlanoOrc.apply(this, arguments);
    try {
        const el = document.getElementById('painelPlano');
        const o = orcamentoAtual(true);
        if (!el || !o) return r;
        garantirHistoricoDoPlano();
        const est = o.estado, cfg = cfgOrcamento(), hi = o.hist;
        let s = `<section class="desemp-bloco orc-painel"><h2>🎯 Meta e tempo ${seloDeConfianca(o)}</h2>`;
        if (!o.calculavel) s += `<div class="orc-alerta">Ainda faltam dados para calcular: ${o.faltam.map(k => k === 'ef' ? 'dias de estudo' : _ROT_MEDIDA[k][0]).join(', ')}. Resolva questões e revise cartões pelo CRIVO.</div>`;
        else if (o.impossivel) s += `<div class="orc-alerta"><b>A meta não cabe nem com todo o seu horário.</b> O dever de cada dia é o máximo que cabe; cada questão errada fica com 1 cartão na revisão (o mais esquecido). Para a meta caber: mais horário no plano ou uma meta menor.</div>`;
        else s += `<p><b>Meta:</b> ${est.meta.toLocaleString('pt-BR')} · <b>Esperado</b> no seu ritmo: ${o.previsaoTempo.toLocaleString('pt-BR')}${o.esperadoAbaixo ? ` (faltam ${_hOrc(Math.max(0, o.EnSemanaH - o.previstoSemanaH))} de estudo por semana)` : ''}. `
            + `O <b>dever</b> de cada dia é a parte dele do que falta até a meta, pelo seu horário${o.dever && o.dever.horario ? `: hoje, ${o.dever.novas} questões novas, ${o.dever.refazer} para refazer e ${o.dever.cartoes} cartões` : ''}.</p>`
            + `<p>Dever de cada questão errada: até <b>${o.limites.erro}</b> ${o.limites.erro === 1 ? 'cartão' : 'cartões'} na revisão; acima disso, o grifo vira só marcação. Nas questões que você acerta, os cartões ficam guardados até você errar.</p>`;
        /* F1: para onde vão as horas */
        if (hi) {
            s += _cabecalhoMin('horas', `Seus horários: ${_hOrc(hi.horario)} por semana`, 'Minimizar');
            if (!cfg.min.horas) {
                const tot = Math.max(hi.horario, hi.estudo + hi.descQ + hi.descC + hi.ausencia) || 1, w = x => `${(x / tot * 100).toFixed(1)}%`;
                s += `<div class="orc-hb"><i style="width:${w(hi.estudo)};background:#2b3f9a"></i><i style="width:${w(hi.descQ)};background:#6d8cff"></i><i style="width:${w(hi.descC)};background:#A63268"></i><i style="width:${w(hi.ausencia)};background:#d3d8e6"></i></div>`
                    + `<div class="orc-leg"><span style="--c:#2b3f9a">Estudo ${_hOrc(hi.estudo)}</span><span style="--c:#6d8cff">Descanso questões ${_hOrc(hi.descQ)}</span><span style="--c:#A63268">Descanso cartões ${_hOrc(hi.descC)}</span><span style="--c:#d3d8e6">Ausência ${_hOrc(hi.ausencia)}</span></div>`
                    + (o.calculavel ? `<table class="orc-tab"><tr><td>Estudo necessário</td><td>${_hOrc(o.EnSemanaH)}/semana</td></tr><tr><td>Seu estudo previsto (no seu ritmo)</td><td>${_hOrc(o.previstoSemanaH)}/semana</td></tr><tr><td>Falta</td><td>${_hOrc(Math.max(0, o.EnSemanaH - o.previstoSemanaH))}/semana</td></tr></table>` : '')
                    + `<p class="desemp-nota">Uma semana média desde ${_dataCurtaOrc(hi.desde)} (${hi.dias} ${hi.dias === 1 ? 'dia' : 'dias'}): a média de cada dia da semana, somadas; dia da semana que ainda não aconteceu usa o horário do plano. Estudo previsto: o seu estudo efetivo de cada dia da semana nos horários até a prova.</p>`;
            }
        }
        if (o.mudar) s += `<div class="orc-muda"><b>O que mudar:</b> ${textoDoQueMudar(o)}</div>`;
        /* previsões e gráfico */
        s += '<h3 class="orc-h3">Previsões</h3><table class="orc-tab">'
            + (o.calculavel ? `<tr><td>Pelo tempo (estudo real e tempo por questão)</td><td><b>${o.previsaoTempo.toLocaleString('pt-BR')}</b> de ${est.meta.toLocaleString('pt-BR')}</td></tr>` : '')
            + `<tr><td>Pelo ritmo (questões dos últimos 7 dias)</td><td><b>${o.previsaoRitmo.toLocaleString('pt-BR')}</b> de ${est.meta.toLocaleString('pt-BR')}</td></tr></table>`
            + svgQuestoesAcumuladas(o)
            + '<div class="orc-leg"><span style="--c:#2b3f9a">Real</span><span style="--c:#66708f">Necessário</span><span style="--c:#A63268">No ritmo atual</span></div>';
        /* F11: registro da previsão */
        s += _cabecalhoMin('registro', 'Registro da previsão');
        if (!cfg.min.registro) {
            const linhas = _linhasRegistro().filter(x => (!_filtroReg.de || x.dia >= _filtroReg.de) && (!_filtroReg.ate || x.dia <= _filtroReg.ate));
            s += _filtroDatas('reg', _filtroReg) + (linhas.length ? '<table class="orc-tab">' + linhas.map(x => `<tr><td>${_dataCurtaOrc(x.dia)}</td><td>${x.de != null ? `${x.de.toLocaleString('pt-BR')} → ` : ''}${x.para.toLocaleString('pt-BR')}</td><td>${escapeHtml(x.causa)}</td></tr>`).join('') + '</table>' : '<p class="desemp-nota">Nenhum registro neste período.</p>');
        }
        /* histórico do plano */
        s += _cabecalhoMin('historico', 'Mudanças no plano');
        if (!cfg.min.historico) {
            const hist = ((progress.orcamento || {}).planoHist || []).map((x, i) => ({ x, i })).filter(({ x }) => { const d = isoDoDia(+new Date(x.data)); return (!_filtroHist.de || d >= _filtroHist.de) && (!_filtroHist.ate || d <= _filtroHist.ate); }).reverse();
            s += _filtroDatas('hist', _filtroHist) + (hist.length ? hist.map(({ x, i }) => {
                const rs = resumoDaMudanca(x), quando = new Date(x.data).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
                const pode = x.tipo === 'cfg' || x.tipo === 'inicio' || ((x.tipo === 'plano' || x.tipo === 'restaurado') && x.antes);
                return `<details class="orc-hist"><summary><b>${quando}</b><br><span class="desemp-nota">${escapeHtml(rs.titulo)}</span></summary>`
                    + (rs.antes ? `<p><b>Antes:</b> ${escapeHtml(rs.antes)}</p>` : '') + (rs.depois ? `<p><b>${x.tipo === 'inicio' ? 'Plano' : 'Depois'}:</b> ${escapeHtml(rs.depois)}</p>` : '')
                    + (rs.delta ? `<p class="${rs.delta < 0 ? 'orc-neg' : 'orc-pos'}">${rs.delta > 0 ? '+' : '−'} ${_numOrc(Math.abs(rs.delta), 1)} h por semana</p>` : '')
                    + (pode ? `<button type="button" class="aparencia-btn" data-restaurar="${i}">${x.tipo === 'cfg' ? 'Voltar a esta configuração' : x.tipo === 'inicio' ? 'Voltar a este plano' : 'Voltar ao plano de antes'}</button>` : '') + '</details>';
            }).join('') : '<p class="desemp-nota">Nenhuma mudança neste período.</p>');
        }
        s += _blocoComoCalculado(o);
        if (o.revisoesHoje != null) s += `<p class="desemp-nota"><b>Revisão de cartões hoje:</b> cabem ${o.revisoesHoje}${_adiadosHoje ? ` · <b>${_plural(_adiadosHoje, 'fica', 'ficam')} para amanhã</b> (cartões de erro primeiro)` : ''}.</p>`;
        s += '<p class="desemp-nota">Tudo sai dos seus dados no CRIVO e muda conforme você estuda. É uma projeção do seu ritmo atual, não uma garantia de resultado na prova.</p></section>';
        el.insertAdjacentHTML('beforeend', s);
    } catch (e) { console.warn('painel do orçamento:', e); }
    return r;
};
document.getElementById('painelPlano').addEventListener('click', e => {
    const t = e.target.closest('[data-orc],[data-min],[data-restaurar],[data-f="limpar"]');
    if (!t) return;
    if (t.dataset.min) { const c = cfgOrcamento(); salvarCfgOrcamento({ min: Object.assign({}, c.min, { [t.dataset.min]: !c.min[t.dataset.min] }) }); renderPlano(); return; }
    if (t.dataset.restaurar != null) {
        if (!confirm('Voltar a este plano? O plano atual fica guardado no histórico.')) return;
        restaurarPlano(+t.dataset.restaurar); renderPlano(); try { atualizarMetaDoPlano(); } catch {} return;
    }
    if (t.dataset.f === 'limpar') { const q = t.closest('[data-filtro]').dataset.filtro; if (q === 'reg') _filtroReg = { de: '', ate: '' }; else _filtroHist = { de: '', ate: '' }; renderPlano(); return; }
    const a = t.dataset.orc;
    if (a === 'invertido') { salvarCfgOrcamento({ invertido: false }); renderPlano(); return; }
    abrirEdicaoPlano();
    setTimeout(() => { const f = document.getElementById(a === 'meta' ? 'orcMeta' : 'planoEdOverlay'); if (f && f.focus) { f.scrollIntoView({ block: 'center' }); if (a === 'meta') f.focus(); } }, 100);
});
document.getElementById('painelPlano').addEventListener('change', e => {
    const box = e.target.closest('[data-filtro]');
    if (!box) return;
    const f = box.dataset.filtro === 'reg' ? _filtroReg : _filtroHist;
    f[e.target.dataset.f] = e.target.value || '';
    renderPlano();
});
/* recalcula ao abrir o app */
const _showHomeOrc = showHome;
showHome = function () { const r = _showHomeOrc.apply(this, arguments); _orcCache = null; _idxQ = null; return r; };
