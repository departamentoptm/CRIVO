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
const ORC_PADRAO = { tq: 3, tr: 1.5, e: 0.35, tc: 15, tcria: 30, folga: 0.15, minEventos: 20, janelaDias: 7, janelaMaxDias: 30, kMax: 6, pisoCartoes: 0.1, minRespostaSeg: 30, pausaSessaoMin: 10 };
const ORC_R_INICIAL = d => Math.min(12, 4 + 1.5 * Math.log2(Math.max(d, 7) / 7));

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

/* ---------- 1. o cálculo (puro) ----------
   estado = {
     prova: 'AAAA-MM-DD', horarioMin: [min por dia da semana 0..6], bloqueados: ['AAAA-MM-DD'],
     provasInteiras: { cada, ate, depoisCada, horas }, efetivo: { razao, medido },
     meta, feitas, feitas7, feitasHoje,
     m: { tq, tr, e, tc, tcria } (cada um { v, medido }),  R: { erro, bom, medido } (opcional),
     cartoes: número de cartões ativos OU revisoesExist (soma já calculada), invertido }
*/
function calcularOrcamento(estado, hoje) {
    const E = estado, out = { hoje, prova: E.prova };
    const d = Math.max(0, _orcDiasEntre(hoje, E.prova));
    out.diasAteAProva = d;
    /* horas disponíveis: horários × estudo efetivo, sem dias bloqueados, menos a folga e as provas inteiras */
    const bloq = new Set(E.bloqueados || []);
    let minutos = 0, diasEstudo = 0, bloqueadosUteis = 0;
    for (let i = 0; i < d; i++) {
        const dia = _orcSomar(hoje, i), m = (E.horarioMin || [])[_orcDow(dia)] || 0;
        if (!m) continue;
        if (bloq.has(dia)) { bloqueadosUteis++; continue; }
        minutos += m; diasEstudo++;
    }
    const razao = E.efetivo && E.efetivo.razao > 0 ? E.efetivo.razao : 1;
    const pi = Object.assign({ cada: 2, ate: null, depoisCada: 1, horas: 5 }, E.provasInteiras || {});
    let nProvas = 0;
    if (pi.horas > 0 && d > 0) {
        const ate = pi.ate && pi.ate > hoje ? (pi.ate < E.prova ? pi.ate : E.prova) : hoje;
        const d1 = Math.max(0, _orcDiasEntre(hoje, ate)), d2 = Math.max(0, d - d1);
        if (pi.cada > 0) nProvas += Math.floor(d1 / (7 * pi.cada));
        if (pi.depoisCada > 0) nProvas += Math.floor(d2 / (7 * pi.depoisCada));
    }
    out.horasHorarios = minutos / 60;
    out.horasEfetivas = out.horasHorarios * razao;
    out.provasInteiras = nProvas; out.horasProvas = nProvas * pi.horas;
    out.Hdisp = out.horasEfetivas * (1 - ORC_PADRAO.folga) - out.horasProvas;
    out.diasEstudo = diasEstudo; out.diasBloqueados = bloqueadosUteis;
    /* tempos */
    const v = k => E.m[k].v;
    const tq = v('tq'), tr = v('tr'), e = _orcLim(v('e'), 0.01, 0.99), tc = v('tc'), tcria = v('tcria');
    const R = E.R && E.R.erro ? E.R.erro : ORC_R_INICIAL(d), Rbom = E.R && E.R.bom ? E.R.bom : R * 0.7;
    out.R = R; out.Rbom = Rbom; out.Rmedido = !!(E.R && E.R.medido);
    const porNumero = E.invertido ? 2 : 1;                       /* com o invertido, cada número vira 2 cartões */
    out.Hexist = (E.revisoesExist != null ? E.revisoesExist : (E.cartoes || 0) * R) * tc / 3600;
    out.Qrest = Math.max(0, (E.meta || 0) - (E.feitas || 0));
    out.Hq = out.Qrest * (tq + e * tr) / 60;
    out.Hcartoes = out.Hdisp - out.Hq - out.Hexist;
    const custoErro = tcria + R * tc, custoBom = tcria + Rbom * tc;
    out.custoCartaoMin = custoErro / 60;
    out.Cmax = out.Hcartoes > 0 ? out.Hcartoes * 3600 / custoErro : 0;
    out.impossivel = out.Hcartoes <= 0;
    /* limites (em cartões; com o invertido ligado, um número conta 2) */
    let kErro, kBom;
    if (out.impossivel) { kErro = 1; kBom = 0; }                   /* 56: meta impossível = 1 cartão (o mais esquecido) por questão errada */
    else if (!out.Qrest) { kErro = ORC_PADRAO.kMax; kBom = ORC_PADRAO.kMax; }
    else {
        kErro = _orcLim(Math.floor(out.Cmax / (out.Qrest * e)), 1, ORC_PADRAO.kMax);
        /* Bom: só o que sobra depois de reservar os cartões das questões erradas, pelo custo de um cartão de Bom */
        const sobra = out.Cmax - out.Qrest * e * kErro;
        kBom = _orcLim(Math.floor(sobra / (out.Qrest * (1 - e) * (custoBom / custoErro))), 0, kErro);
    }
    out.porNumero = porNumero;
    out.limites = { erro: kErro, bom: kBom, facil: 0 };
    /* ritmo (só acompanhamento: o limite já sai do tempo que sobra) */
    out.ritmoNecessario = diasEstudo ? out.Qrest / diasEstudo : out.Qrest;
    out.ritmoAtual = (E.feitas7 || 0) / Math.max(1, E.diasEstudo7 || 0);
    out.ritmoPct = out.ritmoNecessario ? Math.round(out.ritmoAtual / out.ritmoNecessario * 100) : 100;
    const hojeEstudo = ((E.horarioMin || [])[_orcDow(hoje)] || 0) > 0 && !bloq.has(hoje);
    out.metaHoje = hojeEstudo ? Math.ceil(out.ritmoNecessario) : 0;
    out.feitasHoje = E.feitasHoje || 0;
    /* previsão de quando fecha a meta no ritmo atual */
    out.previsao = null;
    if (!out.Qrest) out.previsao = hoje;
    else if (out.ritmoAtual > 0) {
        let falta = out.Qrest;
        for (let i = 0; i < 3650 && falta > 0; i++) {
            const dia = _orcSomar(hoje, i);
            if (((E.horarioMin || [])[_orcDow(dia)] || 0) > 0 && !bloq.has(dia)) falta -= out.ritmoAtual;
            if (falta <= 0) out.previsao = dia;
        }
    }
    /* revisões de cartão que cabem hoje: o tempo de hoje menos as questões da meta do dia */
    if (hojeEstudo) {
        const minHoje = ((E.horarioMin || [])[_orcDow(hoje)] || 0) * razao * (1 - ORC_PADRAO.folga);
        out.revisoesHoje = Math.max(0, Math.floor((minHoje - out.metaHoje * (tq + e * tr) - (E.descontoHojeMin || 0)) * 60 / tc));   /* 56: menos os excessos de ontem */
        /* 56: piso de 10% do tempo do dia para cartões, para os que ficam na revisão (até com a meta impossível) não acumularem */
        out.revisoesHoje = Math.max(out.revisoesHoje, Math.floor(minHoje * ORC_PADRAO.pisoCartoes * 60 / tc));
    } else out.revisoesHoje = null;                                /* dia sem estudo no plano: sem limite */
    out.descontoHojeMin = E.descontoHojeMin || 0;
    /* 56: minutos por questão que cabem até a prova (com a correção e os erros), sem cartões novos */
    out.minPorQuestaoQueCabe = out.Qrest ? Math.max(0, (out.Hdisp - out.Hexist) * 60 / out.Qrest) : null;
    out.tetoCartoesMin = out.revisoesHoje != null ? out.revisoesHoje * tc / 60 : null;
    /* horas por semana, divididas */
    const semanas = Math.max(1, d / 7);
    out.semana = {
        questoes: out.Qrest * tq / 60 / semanas, erros: out.Qrest * e * tr / 60 / semanas,
        cartoes: Math.max(0, out.Hexist + Math.max(0, out.Hcartoes)) / semanas, provas: out.horasProvas / semanas,
    };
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
    const hoje = isoDoDia(Date.now()), ano = +hoje.slice(0, 4);
    const junho = `${hoje.slice(5) <= '06-30' ? ano : ano + 1}-06-30`;
    return {
        meta: +o.meta > 0 ? Math.round(+o.meta) : null, metaAcerto: +o.metaAcerto > 0 ? +o.metaAcerto : null,
        bloqueados: Array.isArray(o.bloqueados) ? o.bloqueados.filter(x => /^\d{4}-\d\d-\d\d$/.test(x)).sort() : [],
        provasInteiras: Object.assign({ cada: 2, ate: junho, depoisCada: 1, horas: 5 }, o.provasInteiras || {}),
        invertido: !!o.invertido, atualizado: o.atualizado || null,
        /* 56: "Desfazer" do aviso dos cartões reorganizados, o próprio aviso e o aviso de horários */
        isentosAte: o.isentosAte || null, reorg56: o.reorg56 || null, horariosOk: o.horariosOk || null,
    };
}
function salvarCfgOrcamento(parcial) {
    progress.orcamento ||= {};
    progress.orcamento.cfg = Object.assign({}, cfgOrcamento(), parcial, { atualizado: new Date().toISOString() });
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
    const leit = Math.min(600000, +((progress.leituras || {})[ev.data]) || 0);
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

function montarEstadoOrcamento() {
    const pl = planoAtivo();
    if (!pl || !pl.data) return null;
    const cfg = cfgOrcamento(), hoje = isoDoDia(Date.now()), P = ORC_PADRAO;
    const disp = disponibilidadeDoPlano(pl);
    const horarioMin = [0, 1, 2, 3, 4, 5, 6].map(d => minutosDoDia(disp, d));
    const { primeiras, repeticoes } = _primeirasRespostas();
    const med = (lista, f, padrao, conv) => {
        const ult = _ultimosDias(lista.map(x => ({ t: +new Date(x.data || x.t), x })).filter(x => x.t), P.janelaDias);
        const vals = ult.map(o => f(o.x)).filter(x => x != null && Number.isFinite(x));
        return vals.length >= P.minEventos ? { v: conv(_mediana(vals)), medido: true, n: vals.length } : { v: padrao, medido: false, n: vals.length };
    };
    const m = {};
    const primV = primeiras.filter(_respostaValida), repV = repeticoes.filter(_respostaValida);
    m.tq = med(primV, _tempoDaResposta, P.tq, ms => ms / 60000);
    m.tr = med(repV, _tempoDaResposta, P.tr, ms => ms / 60000);
    const ultP = _ultimosDias(primV.map(x => ({ t: +new Date(x.data), x })), P.janelaDias);
    m.e = ultP.length >= P.minEventos ? { v: ultP.filter(o => o.x.opcao !== o.x.correta).length / ultP.length, medido: true, n: ultP.length } : { v: P.e, medido: false, n: ultP.length };
    const revs = [];
    for (const c of Object.values(progress.cartoes || {})) for (const r of (c && c.revisoes) || []) if (r && r.data) revs.push(r);
    m.tc = med(revs, r => (r.tempoMs != null ? Math.min(60000, +r.tempoMs) : null), P.tc, ms => ms / 1000);
    const gs = (progress.grifados || []).filter(g => g && g.criadoEm).map(g => ({ k: `${g.prova}|${g.ano}|${g.questao}`, t: +new Date(g.criadoEm) })).sort((a, b) => a.t - b.t);
    const gaps = [];
    for (let i = 1; i < gs.length; i++) if (gs[i].k === gs[i - 1].k && gs[i].t - gs[i - 1].t < 300000) gaps.push({ t: gs[i].t, g: (gs[i].t - gs[i - 1].t) * 2 });
    m.tcria = med(gaps, x => x.g, P.tcria, ms => Math.max(5, ms / 1000));
    /* o descanso médio (atualização 53) entra no tempo de cada questão e de cada cartão */
    if (typeof descansoPorQuestaoSeg === 'function') { m.tq.v += descansoPorQuestaoSeg() / 60; m.tc.v += descansoPorCartaoSeg(); }
    /* estudo efetivo (55, revisto na 56): horas de estudo reais ÷ horas dos horários atuais, nos últimos 7 dias
       com horário (dias sem estudo contam 0), desde o primeiro dia com atividade no CRIVO. Tempo de estudo do dia = o maior
       entre o relógio gravado (progress.orcamento.estudo) e a estimativa pelas sessões. Mudar os horários não zera a medida:
       as horas reais passam a ser comparadas com os horários novos. Com menos de 7 dias de histórico, vale 100% (estimativa). */
    const estudoPorDia = estudoPorDiaOrc(revs);
    const primeiroDia = [...estudoPorDia.keys()].sort()[0];
    const diasJanela = [];
    for (let i = 1; i <= 90 && diasJanela.length < P.janelaDias; i++) {
        const dd = _orcSomar(hoje, -i);
        if (!primeiroDia || dd < primeiroDia) break;
        if (horarioMin[_orcDow(dd)] > 0 && !cfg.bloqueados.includes(dd)) diasJanela.push(dd);
    }
    const efetivo = diasJanela.length >= P.janelaDias
        ? { razao: _orcLim(diasJanela.reduce((t, k) => t + (estudoPorDia.get(k) || 0), 0) / 60000 / diasJanela.reduce((t, k) => t + horarioMin[_orcDow(k)], 0), 0.05, 1.5), medido: true, n: diasJanela.length,
            horasSemana: diasJanela.reduce((t, k) => t + (estudoPorDia.get(k) || 0), 0) / 3600000 }
        : { razao: 1, medido: false, n: diasJanela.length };
    /* revisões por cartão até a prova: pelo algoritmo, com as falhas medidas nas suas revisões */
    const tHoje = Date.now(), tProva = +_orcDia(pl.data), revs14 = _ultimosDias(revs.map(r => ({ t: +new Date(r.data), r })), P.janelaDias);
    let R = null;
    if (revs14.length >= P.minEventos) {
        const falhas = revs14.filter(o => +o.r.nota === 1).length / revs14.length;
        const extra = 1 + 2 * falhas;                                   /* cada falha custa cerca de 2 revisões a mais */
        R = { erro: revisoesPeloAlgoritmo(null, tHoje, tProva, 3) * extra, bom: revisoesPeloAlgoritmo(null, tHoje, tProva, 4) * extra, medido: true, falhas };
    } else {
        const d = Math.max(0, _orcDiasEntre(hoje, pl.data)), base = ORC_R_INICIAL(d);
        const razaoBom = revisoesPeloAlgoritmo(null, tHoje, tProva, 4) / Math.max(1, revisoesPeloAlgoritmo(null, tHoje, tProva, 3));
        R = { erro: base, bom: base * razaoBom, medido: false };
    }
    /* revisões que os cartões que já existem ainda vão pedir até a prova */
    let revisoesExist = 0, nCart = 0;
    for (const x of listarCartoes()) {
        if (cartaoForaDaRevisao(x)) continue;
        nCart++;
        revisoesExist += x.estado ? revisoesPeloAlgoritmo(x.estado, Math.max(tHoje, x.estado.proxima), tProva) : R.erro;   /* 55: sem o −1 (dava −1 com a próxima revisão depois da prova) */
    }
    if (R.medido) revisoesExist *= 1 + 2 * R.falhas;
    /* 56: o que passou do limite ontem ("Criar mesmo assim", "Reativar") sai do tempo de cartões de hoje */
    const ontem = _orcSomar(hoje, -1);
    const descontoHojeMin = ((progress.orcamento || {}).excessos || []).filter(x => x && x.data && isoDoDia(+new Date(x.data)) === ontem).reduce((t, x) => t + (+x.min || 0), 0);
    /* questões feitas (novas) */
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
    return {
        prova: pl.data, banca: provasDoPlano(pl)[0].banca, horarioMin, bloqueados: cfg.bloqueados, provasInteiras: cfg.provasInteiras,
        efetivo, meta: cfg.meta || metaSugerida, metaSugerida: !cfg.meta, feitas: primeiras.length, feitas7, diasEstudo7,
        feitasHoje: diaPrimeira.filter(dd => dd === hoje).length, m, R, revisoesExist, cartoes: nCart, invertido: cfg.invertido,
        acervoFalta: _questoesQueFaltamNoCrivo(pl), descontoHojeMin, estudoPorDia,
        diaPrimeira,
    };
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

let _orcCache = null;
function orcamentoAtual(forcar) {
    if (!progress || !currentRA || window.__orcamentoLivreNosTestes) return null;   /* só os testes automáticos antigos ligam isto */
    if (!forcar && _orcCache && Date.now() - _orcCache.t < 60000) return _orcCache.v;
    let v = null;
    try {
        _montandoOrc = true;
        let est; try { est = montarEstadoOrcamento(); } finally { _montandoOrc = false; }
        if (est) { v = calcularOrcamento(est, isoDoDia(Date.now())); v.estado = est; _guardarOrcamento(v); }
    } catch (e) { console.warn('orçamento de cartões:', e); }
    _orcCache = { t: Date.now(), v };
    return v;
}
/* guarda o resumo do dia (só quando muda) */
function _guardarOrcamento(o) {
    const resumo = {
        data: o.hoje, Cmax: Math.round(o.Cmax), limites: o.limites, impossivel: o.impossivel,
        ritmoNecessario: +o.ritmoNecessario.toFixed(2), ritmoAtual: +o.ritmoAtual.toFixed(2), Hdisp: Math.round(o.Hdisp), Qrest: o.Qrest,
        medidas: Object.fromEntries(Object.entries(o.estado.m).map(([k, x]) => [k, { v: +x.v.toFixed(3), medido: x.medido }])), efetivo: o.estado.efetivo.razao,
    };
    progress.orcamento ||= {};
    const ant = progress.orcamento.ultimo;
    if (ant && JSON.stringify(ant) === JSON.stringify(resumo)) return;
    progress.orcamento.ultimo = resumo;
    const h = (progress.orcamento.historico ||= []).filter(x => x && x.data !== o.hoje);
    h.push(resumo); progress.orcamento.historico = h.slice(-400);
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
        return { t: c.t, certo: !(nota && nota.nota <= 2) };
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
    return { estado: 'erro', desde: rs[ult].t, acertosDepois: seguidos };
}
const _numeroDoCartao = (id, c) => String((c && c.numero) || String(id).split('|')[3] || '');
const _esquecimentos = c => ((c && c.revisoes) || []).filter(r => +r.nota === 1).length;
function numerosPorQuestao(o) { return o ? Math.max(1, Math.floor((o.limites.erro || 0) / (o.porNumero || 1))) : Infinity; }
let _selCache = null, _montandoOrc = false;
function selecaoDosCartoes() {
    if (!progress) return { porId: new Map(), porQ: new Map() };
    const cfg = cfgOrcamento();
    let k;
    if (_montandoOrc) { const u = (progress.orcamento || {}).ultimo; k = u && u.limites ? Math.max(1, Math.floor((u.limites.erro || 1) / (cfg.invertido ? 2 : 1))) : ORC_PADRAO.kMax; }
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
            const it = nums.get(n) || nums.set(n, { ids: [], esq: 0, fixo: false }).get(n);
            it.ids.push(x.id); it.esq = Math.max(it.esq, _esquecimentos(x.c));
            if (isentos && String(x.c.criado || '') <= isentos) it.fixo = true;
            if (forcados.has(`${kq}|${n}`)) it.fixo = true;
            const r = reat[x.id];
            if (r && +new Date(r) >= (est.desde || 0)) it.fixo = true;
        }
        const livres = [...nums.entries()].filter(([, it]) => !it.fixo);
        const ficam = est.estado === 'guardada' ? new Set()
            : new Set(livres.slice().sort((a, b) => b[1].esq - a[1].esq || (+a[0]) - (+b[0]) || a[0].localeCompare(b[0])).slice(0, k).map(([n]) => n));
        const info = { est, k, ativos: new Set(), fixos: new Set(), guardados: new Set() };
        for (const [n, it] of nums) {
            if (it.fixo) { info.fixos.add(n); continue; }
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

let _adiadosHoje = 0;
const _cartoesDeHojeOrc = cartoesDeHoje;
cartoesDeHoje = function () {
    const base = _cartoesDeHojeOrc.apply(this, arguments);
    if (!currentRA) return base;
    const ini = +new Date(new Date().setHours(0, 0, 0, 0)), hoje = isoDoDia(Date.now());
    const livre = !!window.__orcamentoLivreNosTestes;
    let lista = base.filter(x => !situacaoNoOrcamento(x.id, x.c) && (livre || !_voltouHoje(x, ini)));
    /* "Revisar hoje" (cartões parecidos): entram hoje, na frente, mesmo sem vencer; o agendamento só muda quando você responder */
    const rh = (progress.orcamento || {}).revisarHoje || {}, ja = new Set(lista.map(x => x.id)), extra = [];
    for (const [id, quando] of Object.entries(rh)) {
        if (ja.has(id) || isoDoDia(+new Date(quando)) !== hoje) continue;
        const c = (progress.cartoes || {})[id];
        if (!c || cartaoApagado(c) || situacaoNoOrcamento(id, c) || (c.revisoes || []).some(r => String(r.data) > String(quando))) continue;
        extra.push({ id, c, orfao: false, estado: estadoCartao(c) });
    }
    lista = extra.concat(lista.filter(x => !extra.some(e => e.id === x.id)));
    /* o limite do dia: o que cabe no orçamento de hoje, menos o que já foi revisado hoje (os pedidos e os de questões erradas primeiro) */
    _adiadosHoje = 0;
    const o = orcamentoAtual();
    if (o && o.revisoesHoje != null) {
        const feitasHoje = Object.values(progress.cartoes || {}).reduce((t, c) => t + ((c && c.revisoes) || []).filter(r => +new Date(r.data) >= ini).length, 0);
        const cabem = Math.max(0, o.revisoesHoje - feitasHoje);
        if (lista.length > cabem) {
            const pede = new Set(extra.map(x => x.id));
            const peso = x => pede.has(x.id) ? 0 : estadoDaQuestao(x.c.prova, x.c.ano, x.c.questao).estado === 'guardada' ? 2 : 1;
            const ordenada = lista.map((x, i) => ({ x, i, e: peso(x) })).sort((a, b) => a.e - b.e || a.i - b.i).map(q => q.x);
            _adiadosHoje = lista.length - cabem;
            lista = ordenada.slice(0, cabem);
        }
    }
    return lista;
};
/* aviso na lista de cartões de hoje */
const _renderListaCartoesOrc = renderListaCartoes;
renderListaCartoes = function () {
    const r = _renderListaCartoesOrc.apply(this, arguments);
    try {
        const area = document.getElementById('cartListaArea');
        area.querySelector('.orc-adiados')?.remove();
        if (cartDiaSel === isoDoDia(Date.now()) && _adiadosHoje > 0) {
            const p = document.createElement('p');
            p.className = 'desemp-nota orc-adiados';
            p.textContent = `${_plural(_adiadosHoje, 'cartão fica', 'cartões ficam')} para amanhã: não cabem no tempo de hoje (os de questões erradas vêm primeiro).`;
            area.prepend(p);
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
        : est.estado === 'guardada' ? (est.motivo === 'acertou' ? 'acertou' : 'acertou 2 vezes seguidas') : 'questão errada';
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
    const lim = c.limite, pct = lim ? Math.min(1, c.usados / lim) : 1;
    const cor = !lim || pct >= 1 ? '#dc2626' : pct > 0.66 ? '#f59e0b' : '#16a34a';
    el.innerHTML = `<b>Cartões desta questão na revisão: ${c.usados} de ${lim}</b> ${n('· ' + c.motivo + (c.usados >= lim ? ' · limite' : '') + guard + (c.fixos ? ` · ${c.fixos} além do limite` : ''))}`
        + `<div style="height:9px;border-radius:5px;background:#e3e8f4;overflow:hidden;margin:6px 0 3px"><i style="display:block;height:100%;width:${Math.round((lim ? pct : 1) * 100)}%;background:${cor}"></i></div>`
        + (c.o.impossivel ? n('A meta não cabe no tempo que você tem: cada questão errada fica com 1 cartão, o mais esquecido. Veja o plano.')
            : c.usados >= lim ? n('Novos grifos ficam só como marcação.')
            : n(`Cada cartão novo custa cerca de ${Math.max(1, Math.round(c.o.custoCartaoMin))} min até a prova.`))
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
            linha.innerHTML = `Cartões desta questão na revisão: <b>${total} de ${L.limite}</b> · ${escapeHtml(L.motivo)}${cheio ? ' · limite' : ''}`;
        }
        if (novo && !h.semCartao && !antes && _ultimoNovo !== h.id + '|' + h.numero) { _ultimoNovo = h.id + '|' + h.numero; mostrarFaixaRumoAMeta(); }
        desenharBarraDoOrcamento();
    };
    const _gravarGrifo = () => { h.atualizado = new Date().toISOString(); setDirty(true); salvarBackup(); try { atualizarCorGrifos(); } catch {} };
    box.querySelector('#crivoNum')?.addEventListener('input', () => setTimeout(avaliar, 20));
    box.querySelectorAll('input[name="crivoLado"]').forEach(r => r.addEventListener('change', () => setTimeout(avaliar, 40)));
    setTimeout(avaliar, 60);
};
let _ultimoNovo = '';

/* ---------- 5. faixa "Rumo à meta" (aparece ao criar um cartão novo e some em 6 s) ---------- */
let _faixaTimer = null;
function mostrarFaixaRumoAMeta() {
    const o = orcamentoAtual(true);
    if (!o) return;
    let f = document.getElementById('faixaRumoMeta');
    if (!f) { f = document.createElement('div'); f.id = 'faixaRumoMeta'; f.className = 'faixa-rumo'; f.setAttribute('role', 'status'); document.body.appendChild(f); f.addEventListener('click', () => { f.hidden = true; }); }
    const cls = o.ritmoPct >= 100 ? 'ok' : o.ritmoPct >= 80 ? 'atencao' : 'abaixo';
    f.className = 'faixa-rumo ' + cls;
    const prev = o.previsao ? _dataCurtaOrc(o.previsao) : '—';
    f.innerHTML = `<span>Hoje <b>${o.metaHoje ? `${o.feitasHoje}/${o.metaHoje}` : `${o.feitasHoje}`}</b>${o.metaHoje ? '' : ' (dia livre)'}</span><span>Semana <b>${o.ritmoPct}%</b> do ritmo</span><span>Fecha a meta em <b>${prev}</b></span>`;
    f.hidden = false;
    clearTimeout(_faixaTimer); _faixaTimer = setTimeout(() => { f.hidden = true; }, 6000);
}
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
            const pi = c.provasInteiras;
            sec.innerHTML = '<section class="plano-ed-bloco"><h4>6. Meta de questões</h4>'
                + `<label class="orc-lin">Até a prova principal${o ? ` (${_dataCurtaOrc(o.prova)})` : ''}: <input type="number" id="orcMeta" min="1" step="50" value="${c.meta || ''}" placeholder="${est ? est.meta : ''}" aria-label="Meta de questões"> questões</label>`
                + (c.meta ? '' : `<p class="desemp-nota">Sem meta, vale a sugerida: ${est ? est.meta.toLocaleString('pt-BR') : '—'} (as que faltam nas bancas do plano, com no mínimo 200 por semana).</p>`)
                + (falta != null && est && est.meta - est.feitas > falta ? `<p class="desemp-nota">⚠️ No CRIVO faltam ${falta.toLocaleString('pt-BR')} questões das bancas escolhidas. A meta fica valendo e vai fechando conforme novas provas entram no CRIVO.</p>` : '')
                + `<label class="orc-lin">Meta de acerto nas provas inteiras (opcional): <input type="number" id="orcAcerto" min="1" max="100" value="${c.metaAcerto || ''}" style="width:4.5em"> %</label></section>`
                + '<section class="plano-ed-bloco"><h4>7. Dias bloqueados</h4><p class="desemp-nota">Plantões, viagens: não contam como dia de estudo.</p>'
                + `<div class="orc-chips">${c.bloqueados.filter(x => x >= isoDoDia(Date.now())).map(x => `<button type="button" class="orc-chip" data-desbloq="${x}" aria-label="Desbloquear ${_dataCurtaOrc(x)}">${_dataCurtaOrc(x)} ✕</button>`).join('') || '<span class="desemp-nota">nenhum</span>'}</div>`
                + '<div class="orc-lin"><input type="date" id="orcBloqData" aria-label="Dia para bloquear"><button type="button" class="aparencia-btn" id="orcBloqBtn">+ Bloquear</button></div></section>'
                + '<section class="plano-ed-bloco"><h4>8. Provas inteiras</h4>'
                + `<div class="orc-lin">Uma a cada <input type="number" id="orcPiCada" min="0" max="12" value="${pi.cada}" style="width:3.6em"> semanas até <input type="date" id="orcPiAte" value="${pi.ate || ''}"></div>`
                + `<div class="orc-lin">depois, uma a cada <input type="number" id="orcPiDepois" min="0" max="12" value="${pi.depoisCada}" style="width:3.6em"> semana(s) · <input type="number" id="orcPiHoras" min="0" max="12" step="0.5" value="${pi.horas}" style="width:3.6em"> h cada</div>`
                + '<p class="desemp-nota">O tempo delas é reservado antes de tudo. Faça pelo Simulado. Use 0 para não reservar.</p></section>'
                + '<section class="plano-ed-bloco"><h4>9. Tempo de estudo efetivo</h4>'
                + (est ? `<p>Dos seus horários, você estudou de fato <b>${Math.round(est.efetivo.razao * 100)}%</b> <span class="orc-tag ${est.efetivo.medido ? 'med' : 'est'}">${est.efetivo.medido ? 'medido · 14 dias' : `estimativa inicial (${est.efetivo.n} de 14 dias com estudo)`}</span></p>` : '')
                + '<p class="desemp-nota">Razão entre o tempo estudando no CRIVO e o tempo dos seus horários, nos dias em que você estudou. As estimativas usam essa parte dos horários, menos 15% de folga para imprevistos.</p></section>'
                + '<section class="plano-ed-bloco"><h4>10. Cartão invertido</h4>'
                + `<label class="orc-lin"><input type="checkbox" id="orcInvertido" ${c.invertido ? 'checked' : ''}> Criar também verso → frente <span class="desemp-nota">(ligado, cada número conta 2 cartões)</span></label>`
                + `<p class="desemp-nota">${c.invertido ? 'Os cartões invertidos estão na revisão.' : 'Os cartões invertidos ficam suspensos (não são apagados): ligue para trazê-los de volta.'}</p></section>`;
        };
        sec.addEventListener('change', e => {
            const t = e.target, c = cfgOrcamento();
            if (t.id === 'orcMeta') salvarCfgOrcamento({ meta: +t.value > 0 ? Math.round(+t.value) : null });
            else if (t.id === 'orcAcerto') salvarCfgOrcamento({ metaAcerto: +t.value > 0 ? Math.min(100, +t.value) : null });
            else if (t.id === 'orcInvertido') salvarCfgOrcamento({ invertido: t.checked });
            else if (/^orcPi/.test(t.id)) {
                const pi = Object.assign({}, c.provasInteiras);
                if (t.id === 'orcPiCada') pi.cada = _orcLim(+t.value || 0, 0, 12);
                if (t.id === 'orcPiAte') pi.ate = t.value || null;
                if (t.id === 'orcPiDepois') pi.depoisCada = _orcLim(+t.value || 0, 0, 12);
                if (t.id === 'orcPiHoras') pi.horas = _orcLim(+t.value || 0, 0, 12);
                salvarCfgOrcamento({ provasInteiras: pi });
            } else return;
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
    const prevY = o.previsao && o.previsao > o.prova ? Y(est.feitas + o.ritmoAtual * o.diasEstudo) : Y(est.meta);
    return '<svg class="orc-graf" viewBox="0 0 340 150" role="img" aria-label="Questões acumuladas: real, necessário e previsão">'
        + '<line x1="30" y1="130" x2="335" y2="130" stroke="currentColor" opacity=".25"/><line x1="30" y1="8" x2="30" y2="130" stroke="currentColor" opacity=".25"/>'
        + `<text x="0" y="14" font-size="9" fill="currentColor" opacity=".7">${tot.toLocaleString('pt-BR')}</text><text x="20" y="133" font-size="9" fill="currentColor" opacity=".7">0</text>`
        + `<text x="30" y="145" font-size="9" fill="currentColor" opacity=".7">${_dataCurtaOrc(ini).slice(3)}</text><text x="300" y="145" font-size="9" fill="currentColor" opacity=".7">${_dataCurtaOrc(o.prova).slice(3)}</text>`
        + `<polyline points="${X(o.hoje)},${Y(est.feitas)} ${X(o.prova)},${Y(est.meta)}" fill="none" stroke="#66708f" stroke-dasharray="4 3" stroke-width="1.6"/>`
        + `<polyline points="${pts.join(' ')}" fill="none" stroke="#2b3f9a" stroke-width="2.4"/>`
        + (o.ritmoAtual > 0 ? `<polyline points="${X(o.hoje)},${Y(est.feitas)} ${prevX},${prevY}" fill="none" stroke="#A63268" stroke-dasharray="2 3" stroke-width="1.8"/>` : '')
        + '</svg>';
}
/* ---------- 7. painel na aba Plano ---------- */
const _renderPlanoOrc = renderPlano;
renderPlano = function () {
    const r = _renderPlanoOrc.apply(this, arguments);
    try {
        const el = document.getElementById('painelPlano');
        const o = orcamentoAtual(true);
        if (!el || !o) return r;
        const est = o.estado, h = x => `${(Math.round(x * 10) / 10).toLocaleString('pt-BR')} h`;
        const tag = x => `<span class="orc-tag ${x ? 'med' : 'est'}">${x ? 'medido' : 'estimativa inicial'}</span>`;
        let s = '<section class="desemp-bloco orc-painel"><h2>🃏 Cartões que ainda cabem</h2>';
        if (o.impossivel) {
            s += `<div class="orc-alerta"><b>A meta não cabe no tempo que você tem.</b> Faltam ${h(-o.Hcartoes)} para as questões e as revisões. Até isso mudar, cada questão errada fica com 1 cartão na revisão (o mais esquecido).`
                + '<div class="orc-alerta-botoes"><button type="button" class="aparencia-btn" data-orc="horas">Aumentar as horas</button><button type="button" class="aparencia-btn" data-orc="meta">Reduzir a meta</button><button type="button" class="aparencia-btn" data-orc="invertido">Suspender os invertidos</button></div></div>';
        } else s += `<p>Até a prova cabem cerca de <b>${Math.round(o.Cmax).toLocaleString('pt-BR')} cartões novos</b>, contando o tempo de revisá-los. Limite por questão: <b>${o.limites.erro}</b> na revisão se errar (ou Errei/Difícil), os mais esquecidos primeiro. Nas questões que você acerta, os cartões ficam guardados até você errar.</p>`;
        s += '<h3 class="orc-h3">Questões acumuladas</h3>' + svgQuestoesAcumuladas(o)
            + '<div class="orc-leg"><span style="--c:#2b3f9a">Real</span><span style="--c:#66708f">Necessário</span><span style="--c:#A63268">Previsão no ritmo atual</span></div>'
            + `<p class="desemp-nota">Ritmo necessário: ${String(Math.ceil(o.ritmoNecessario))} por dia de estudo · últimos 7 dias: ${String(Math.round(o.ritmoAtual * 10) / 10).replace('.', ',')} por dia (${o.ritmoPct}%). ${o.previsao ? `No ritmo atual, a meta fecha em ${_dataCurtaOrc(o.previsao)}.` : 'Sem questões nos últimos 7 dias, não dá para prever.'}</p>`;
        const sem = o.semana, totSem = sem.questoes + sem.erros + sem.cartoes + sem.provas || 1;
        const w = x => `${(x / totSem * 100).toFixed(1)}%`;
        s += `<h3 class="orc-h3">Horas por semana até a prova: ${h(totSem)}</h3><div class="orc-hb"><i style="width:${w(sem.questoes)};background:#2b3f9a"></i><i style="width:${w(sem.erros)};background:#6d8cff"></i><i style="width:${w(sem.cartoes)};background:#A63268"></i><i style="width:${w(sem.provas)};background:#f59e0b"></i></div>`
            + `<div class="orc-leg"><span style="--c:#2b3f9a">Questões ${h(sem.questoes)}</span><span style="--c:#6d8cff">Revisão de erros ${h(sem.erros)}</span><span style="--c:#A63268">Cartões ${h(sem.cartoes)}</span><span style="--c:#f59e0b">Provas inteiras ${h(sem.provas)}</span></div>`;
        const m = est.m, num = (x, d) => String(Math.round(x * 10 ** d) / 10 ** d).replace('.', ',');
        s += '<h3 class="orc-h3">De onde vêm os números</h3><table class="orc-tab">'
            + `<tr><td>Meta de questões</td><td>${est.meta.toLocaleString('pt-BR')} ${est.metaSugerida ? '<span class="orc-tag est">sugerida</span>' : ''}</td></tr>`
            + `<tr><td>Questões feitas / faltam</td><td>${est.feitas.toLocaleString('pt-BR')} / ${o.Qrest.toLocaleString('pt-BR')}</td></tr>`
            + `<tr><td>Horas até a prova (com estudo efetivo e folga, sem as provas inteiras)</td><td>${h(o.Hdisp)}</td></tr>`
            + `<tr><td>Tempo por questão (com a correção)</td><td>${num(m.tq.v, 1)} min ${tag(m.tq.medido)}</td></tr>`
            + `<tr><td>Refazer uma questão errada</td><td>${num(m.tr.v, 1)} min ${tag(m.tr.medido)}</td></tr>`
            + `<tr><td>Taxa de erro na 1ª vez</td><td>${Math.round(m.e.v * 100)}% ${tag(m.e.medido)}</td></tr>`
            + `<tr><td>Tempo por revisão de cartão</td><td>${num(m.tc.v, 0)} s ${tag(m.tc.medido)}</td></tr>`
            + `<tr><td>Criar um cartão</td><td>${num(m.tcria.v, 0)} s ${tag(m.tcria.medido)}</td></tr>`
            + `<tr><td>Revisões por cartão até a prova</td><td>${num(o.R, 1)} ${o.Rmedido ? '<span class="orc-tag med">pelo algoritmo</span>' : '<span class="orc-tag est">estimativa inicial</span>'}</td></tr>`
            + `<tr><td>Cartões que já existem (revisão até a prova)</td><td>${est.cartoes.toLocaleString('pt-BR')} · ${h(o.Hexist)}</td></tr>`
            + `<tr><td>Estudo efetivo</td><td>${Math.round(est.efetivo.razao * 100)}% ${tag(est.efetivo.medido)}</td></tr></table>`;
        if (o.revisoesHoje != null) s += `<p class="desemp-nota"><b>Revisão de cartões hoje:</b> cabem ${o.revisoesHoje}${_adiadosHoje ? ` · <b>${_plural(_adiadosHoje, 'fica', 'ficam')} para amanhã</b> (cartões de erro primeiro)` : ''}.</p>`;
        s += '<p class="desemp-nota">O cálculo garante que a meta de volume caiba no seu tempo; não é previsão de resultado na prova.</p></section>';
        el.insertAdjacentHTML('beforeend', s);
    } catch (e) { console.warn('painel do orçamento:', e); }
    return r;
};
document.getElementById('painelPlano').addEventListener('click', e => {
    const a = e.target.dataset && e.target.dataset.orc;
    if (!a) return;
    if (a === 'invertido') { salvarCfgOrcamento({ invertido: false }); renderPlano(); return; }
    abrirEdicaoPlano();
    setTimeout(() => { const f = document.getElementById(a === 'meta' ? 'orcMeta' : 'planoEdOverlay'); if (f && f.focus) { f.scrollIntoView({ block: 'center' }); if (a === 'meta') f.focus(); } }, 100);
});
/* recalcula ao abrir o app */
const _showHomeOrc = showHome;
showHome = function () { const r = _showHomeOrc.apply(this, arguments); _orcCache = null; _idxQ = null; return r; };
