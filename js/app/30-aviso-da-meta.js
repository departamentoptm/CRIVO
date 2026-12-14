/* ============================================================
   CRIVO · atualização 55 · aviso "Abaixo da meta agora"
   ------------------------------------------------------------
   Compara o que você já fez hoje (cartões revisados, revisões de questões e questões novas) com o que o
   plano de hoje esperava até este horário: minutos do plano de hoje (desde a 56, cada item pesa o tempo
   que leva: cartão pelo tempo por cartão, questão pelo tempo por questão) × parte dos horários que já passou. Depois do último horário, espera o plano inteiro (o aviso continua até a meia-noite).
   Qualquer atraso faz o aviso piscar: no topo da resolução, no topo dos cartões e no quadro do plano do Início.
   "Ocultar" esconde só naquela questão (ou naquele cartão, ou até voltar ao Início).
   ============================================================ */

function _minutosHoraAviso(hhmm) { const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || ''); return m ? +m[1] * 60 + +m[2] : null; }

/* parte dos horários de hoje que já passou (0 a 1); null se hoje não tem horário */
function fracaoDoDiaNoPlano(pl, agora) {
    const d = agora || new Date(), lista = (disponibilidadeDoPlano(pl) || {})[d.getDay()] || [];
    const agoraMin = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
    let total = 0, passou = 0, fim = 0;
    for (const x of lista) {
        const a = _minutosHoraAviso(x.ini), b = _minutosHoraAviso(x.fim);
        if (a == null || b == null || b <= a) continue;
        total += b - a; passou += Math.max(0, Math.min(b, agoraMin) - a); fim = Math.max(fim, b);
    }
    if (!total) return null;
    return { fracao: passou / total, depoisDoFim: agoraMin >= fim };
}

/* feito hoje × esperado até agora, pelo plano de hoje */
/* 58: minutos de horário de hoje até um certo minuto do dia */
function _horarioAte(pl, d, ateMin) {
    let t = 0;
    for (const x of (disponibilidadeDoPlano(pl) || {})[d.getDay()] || []) {
        const a = _minutosHoraAviso(x.ini), b = _minutosHoraAviso(x.fim);
        if (a == null || b == null || b <= a) continue;
        t += Math.max(0, Math.min(b, ateMin) - a);
    }
    return t;
}
/* 58: com o dever do dia — estudo real de hoje (relógio) contra o dever × parte do horário até o fim desta hora */
function situacaoDoDeverAgora(agora) {
    const o = typeof orcamentoAtual === 'function' ? orcamentoAtual() : null;
    if (!o || !o.calculavel || !o.dever || !o.dever.horario || !o.dever.min) return null;
    const pl = planoAtivo(), d = agora || new Date(), hoje = isoDoDia(+d);
    if ((cfgOrcamento().bloqueados || []).includes(hoje)) return null;
    const total = _horarioAte(pl, d, 24 * 60);
    if (!total) return null;
    const agoraMin = d.getHours() * 60 + d.getMinutes();
    const fimHora = Math.min(24 * 60, (d.getHours() + 1) * 60);
    const feito = Math.round((typeof estudoGravado === 'function' ? estudoGravado(hoje) : 0) / 60000);
    const devMin = o.dever.min;
    const ateFimHora = Math.round(devMin * _horarioAte(pl, d, fimHora) / total);
    const ateAgora = devMin * _horarioAte(pl, d, agoraMin) / total;
    const dentro = _horarioAte(pl, d, agoraMin + 1) > _horarioAte(pl, d, agoraMin);
    const depoisDoFim = _horarioAte(pl, d, agoraMin) >= total;
    const s = { dever: true, hoje, feito, devMin, ateFimHora, hora: d.getHours(), depoisDoFim, cumprido: feito >= devMin };
    s.atras = !s.cumprido && (dentro || depoisDoFim) && feito < (depoisDoFim ? devMin : ateFimHora);
    s.adiantado = !s.cumprido && dentro && feito - ateAgora >= 5 ? Math.round(feito - ateAgora) : 0;
    /* compatibilidade (minutos) */
    s.feitos = feito; s.esperado = depoisDoFim ? devMin : ateFimHora; s.total = devMin; s.fracao = ateAgora / Math.max(1, devMin);
    const f = feitosDoDiaNoDever(hoje);
    s.partes = { cartoes: [f.cartoes, o.dever.cartoes], revisoes: [f.refeitas, o.dever.refazer], novas: [f.novas, o.dever.novas] };
    return s;
}
/* 59: o que já foi feito hoje do dever (questões novas, refações e cartões; os de "Revisar hoje" ficam fora: são além do dever) */
function feitosDoDiaNoDever(hoje) {
    const rh = ((progress && progress.orcamento) || {}).revisarHoje || {};
    let cartoes = 0;
    for (const [id, x] of Object.entries(progress.cartoes || {})) {
        const pedido = rh[id] && isoDoDia(+new Date(rh[id])) === hoje;
        for (const r of (x && x.revisoes) || []) if (r && r.data && isoDoDia(+new Date(r.data)) === hoje && !pedido) cartoes++;
    }
    const vistas = new Set(); let refeitas = 0, novas = 0;
    const confs = (progress.registro || []).filter(e => e && e.acao === 'confirmou' && e.data).sort((a, b) => String(a.data).localeCompare(String(b.data)));
    for (const ev of confs) {
        const k = `${ev.prova}|${ev.ano}|${ev.questao}`;
        if (isoDoDia(+new Date(ev.data)) === hoje) { if (vistas.has(k)) refeitas++; else novas++; }
        vistas.add(k);
    }
    if (hoje === isoDoDia(Date.now()) && typeof cartoesFeitosHojeNoDever === 'function') cartoes = cartoesFeitosHojeNoDever().size;   /* 62: cada cartão uma vez */
    return { cartoes, refeitas, novas, min: Math.round((typeof estudoGravado === 'function' ? estudoGravado(hoje) : 0) / 60000) };
}
function situacaoDaMetaAgora(agora) {
    if (!window.__avisoMetaLivreNosTestes && progress) { const sd = situacaoDoDeverAgora(agora); if (sd) return sd; }
    if (window.__avisoMetaLivreNosTestes || !progress) return null;
    const pl = typeof planoAtivo === 'function' ? planoAtivo() : null;
    if (!pl) return null;
    const d = agora || new Date(), hoje = isoDoDia(+d);
    if (typeof cfgOrcamento === 'function' && (cfgOrcamento().bloqueados || []).includes(hoje)) return null;
    const fr = fracaoDoDiaNoPlano(pl, d);
    if (!fr) return null;
    const c = calcularPlano(pl);
    /* feitos hoje */
    let cartoes = 0;
    for (const x of Object.values(progress.cartoes || {})) for (const r of (x && x.revisoes) || []) if (r && r.data && isoDoDia(+new Date(r.data)) === hoje) cartoes++;
    const vistas = new Set(); let revisoes = 0, novas = 0;
    const confs = (progress.registro || []).filter(e => e && e.acao === 'confirmou' && e.data).sort((a, b) => String(a.data).localeCompare(String(b.data)));
    for (const ev of confs) {
        const k = `${ev.prova}|${ev.ano}|${ev.questao}`, deHoje = isoDoDia(+new Date(ev.data)) === hoje;
        if (deHoje) { if (vistas.has(k)) revisoes++; else novas++; }
        vistas.add(k);
    }
    const pend = { cartoes: c.etapas.cartoes.n, revisoes: c.revQ != null ? c.revQ : (c.etapas.revisoes ? c.etapas.revisoes.n : 0), novas: c.etapas.novas.rest };
    /* 56: cada item pesa o tempo que leva (um cartão não vale uma questão): minutos do plano */
    const o = typeof orcamentoAtual === 'function' ? orcamentoAtual() : null;
    const w = { cartoes: (c.segC || 20) / 60, novas: c.minQ || 3, revisoes: o && o.estado.m.tr.v != null ? o.estado.m.tr.v : (c.minQ || 3) };
    const feitos = Math.round(cartoes * w.cartoes + revisoes * w.revisoes + novas * w.novas);
    const total = Math.round(feitos + pend.cartoes * w.cartoes + pend.revisoes * w.revisoes + pend.novas * w.novas);
    const esperado = Math.floor(total * (fr.depoisDoFim ? 1 : fr.fracao) + 1e-9);
    return {
        hoje, feitos, total, esperado, atras: feitos < esperado, depoisDoFim: fr.depoisDoFim, fracao: fr.fracao,
        partes: { cartoes: [cartoes, cartoes + pend.cartoes], revisoes: [revisoes, revisoes + pend.revisoes], novas: [novas, novas + pend.novas] },
    };
}

let _avisoCache = null, _avisoOculto = '', _visitaHome = 0;
function _situacaoAvisoCache() {
    if (_avisoCache && Date.now() - _avisoCache.t < 3000) return _avisoCache.v;
    let v = null;
    try { v = situacaoDaMetaAgora(); } catch (e) { console.warn('aviso da meta:', e); }
    _avisoCache = { t: Date.now(), v };
    return v;
}
const _hmAviso = m => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + String(Math.round(m % 60)).padStart(2, '0') : ''}` : `${Math.round(m)} min`);
function _textoAviso(s) {
    if (s.dever) {
        if (s.adiantado) { const ate = new Date(Date.now() + s.adiantado * 60000).toTimeString().slice(0, 5); return `<b>Dever em dia:</b> ${_hmAviso(s.adiantado)} adiantado - pode descansar até as ${ate}.`; }
        if (s.depoisDoFim) return `<b>Dever de hoje:</b> ${_hmAviso(s.feito)} de ${_hmAviso(s.devMin)} de estudo. O que faltou vai para os próximos dias.`;
        return `<b>Dever até as ${s.hora + 1}h:</b> ${_hmAviso(s.ateFimHora)} de estudo · você tem ${_hmAviso(s.feito)}.`;
    }
    const hora = new Date().toTimeString().slice(0, 5);
    if (s.depoisDoFim) return `<b>Abaixo da meta de hoje:</b> ${_hmAviso(s.feitos)} de ${_hmAviso(s.total)} do plano feitos`;
    return `<b>Abaixo da meta agora:</b> ${_hmAviso(s.feitos)} de ${_hmAviso(s.esperado)} do plano esperadas até as ${hora} (plano de hoje: ${_hmAviso(s.total)})`;
}
function _dicaAviso(s) {
    const p = s.partes;
    return `${s.dever ? 'Dever de hoje: ' : ''}Questões novas ${p.novas[0]}/${p.novas[1]} · Refações ${p.revisoes[0]}/${p.revisoes[1]} · Cartões ${p.cartoes[0]}/${p.cartoes[1]}`;
}
function _chaveDoAviso(onde) { return _chaveDoAvisoBase(onde) + '|' + new Date().getHours(); }
function _chaveDoAvisoBase(onde) {
    if (onde === 'res') return `q|${currentExam}|${currentYear}|${questaoAtualIndex}`;
    if (onde === 'cart') return `c|${(typeof cartFila !== 'undefined' && cartFila[0]) || ''}`;
    return `h|${_visitaHome}`;
}
function _caixaDoAviso(onde) {
    const id = 'avisoMeta-' + onde;
    let el = document.getElementById(id);
    if (el && el.isConnected) return el;
    let ancora = null, antes = false;
    if (onde === 'res') ancora = document.querySelector('#resolvingScreen .top-bar');
    else if (onde === 'cart') ancora = document.querySelector('#cartoesScreen .progress-header');
    else { ancora = document.querySelector('#planoHome .plano-home-hoje'); }                 /* 56: logo abaixo do "Hoje", antes do painel */
    if (!ancora) return null;
    el = document.createElement('div');
    el.id = id; el.className = 'aviso-meta aviso-meta-' + onde; el.hidden = true; el.setAttribute('role', 'alert');
    el.innerHTML = '<span class="aviso-meta-ic" aria-hidden="true">⚠️</span><span class="aviso-meta-txt"></span><button type="button" class="aviso-meta-x">Ocultar</button>';
    el.querySelector('.aviso-meta-x').addEventListener('click', () => { _avisoOculto = _chaveDoAviso(onde); el.hidden = true; });
    if (antes) ancora.before(el); else ancora.after(el);
    return el;
}
function atualizarAvisoDaMeta() {
    const telas = { res: 'resolvingScreen', cart: 'cartoesScreen', home: 'authScreen' };
    const visivel = Object.keys(telas).filter(k => { const t = document.getElementById(telas[k]); return t && !t.classList.contains('hidden'); });
    for (const onde of Object.keys(telas)) {
        const el = document.getElementById('avisoMeta-' + onde);
        if (el && !visivel.includes(onde)) el.hidden = true;
    }
    if (!visivel.length) return;
    const s = _situacaoAvisoCache();
    for (const onde of visivel) {
        if (onde === 'home') { const box = document.getElementById('planoHome'); if (!box || box.hidden) continue; }
        if (onde === 'cart' && !(typeof cartEmSessao !== 'undefined' && cartEmSessao)) { const e0 = document.getElementById('avisoMeta-cart'); if (e0) e0.hidden = true; continue; }
        const mostra = s && (s.atras || s.adiantado);
        const el = mostra ? _caixaDoAviso(onde) : document.getElementById('avisoMeta-' + onde);
        if (!el) continue;
        if (!mostra || _avisoOculto === _chaveDoAviso(onde)) { el.hidden = true; continue; }
        el.classList.toggle('aviso-meta-ok', !s.atras);
        el.querySelector('.aviso-meta-txt').innerHTML = _textoAviso(s);
        el.title = _dicaAviso(s);
        el.hidden = false;
    }
}

/* quando atualizar: nova questão, novo cartão, Início, troca de tela e a cada 30 s (o esperado cresce com o horário) */
const _carregarQuestaoAviso = carregarQuestao;
carregarQuestao = async function () { const r = await _carregarQuestaoAviso.apply(this, arguments); _avisoCache = null; atualizarAvisoDaMeta(); return r; };
const _renderCartaoAviso = renderCartao;
renderCartao = function () { const r = _renderCartaoAviso.apply(this, arguments); _avisoCache = null; atualizarAvisoDaMeta(); return r; };
const _atualizarMetaDoPlanoAviso = atualizarMetaDoPlano;
atualizarMetaDoPlano = function () { const r = _atualizarMetaDoPlanoAviso.apply(this, arguments); _avisoCache = null; atualizarAvisoDaMeta(); return r; };
const _showHomeAviso = showHome;
showHome = function () { _visitaHome++; const r = _showHomeAviso.apply(this, arguments); _avisoCache = null; setTimeout(atualizarAvisoDaMeta, 0); return r; };
const _showScreenAviso = showScreen;
showScreen = function () { const r = _showScreenAviso.apply(this, arguments); setTimeout(atualizarAvisoDaMeta, 0); return r; };
const _saveProgressAviso = saveProgressForQuestion;
saveProgressForQuestion = function () { const r = _saveProgressAviso.apply(this, arguments); _avisoCache = null; setTimeout(atualizarAvisoDaMeta, 50); return r; };
setInterval(() => { if (document.visibilityState === 'visible') { _avisoCache = null; atualizarAvisoDaMeta(); } }, 30000);
