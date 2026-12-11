/* ============================================================
   PLANO: CONTINUAR DE ONDE PAROU · AVALIAÇÃO OBRIGATÓRIA (atualização 52)
   1) Depois de começar o plano do dia, o quadro do Início mostra:
      "▶ Continuar de onde parei" (volta à etapa em que você estava, no primeiro item ainda não feito) e
      "↺ Começar do início" (recomeça pela primeira etapa, só com o que ainda falta).
      O ponto em que você parou fica em progress.planoHoje e vai para o Drive. No dia seguinte, o plano volta a
      "não começado".
   2) Depois de responder uma questão, é preciso escolher a dificuldade (Errei/Difícil/Bom/Fácil) antes de
      ir para outra questão ou sair da resolução. Não vale para o simulado, que tem a própria avaliação no fim.
   ============================================================ */

/* ---------- 2) avaliação obrigatória ---------- */
function avaliacaoPendente() {
    if (window.__avaliacaoLivreNosTestes) return null;            /* só os testes automáticos antigos ligam isto */
    if (typeof modoSimulado !== 'undefined' && modoSimulado) return null;
    if (!currentRA || resolvingScreen.classList.contains('hidden')) return null;
    const q = questoes[questaoAtualIndex];
    if (!q || !currentExam || !currentYear) return null;
    const k = `${currentExam}|${currentYear}|${q.num}`;
    if (semGabarito.has(k)) return null;
    cartoesRevisao();
    const u = _respDoDia.get(k);
    if (!u || u.nota || _diaLocal(u.t) !== _diaLocal(Date.now())) return null;
    return k;
}
function avisarAvaliacaoPendente() {
    avisoGrifo('Escolha a dificuldade (Difícil, Bom ou Fácil) para registrar a revisão antes de seguir.');
    const doc = docDaQuestao(), rv = doc && doc.getElementById('crivoRevisao');
    if (rv) { rv.classList.add('pendente'); rv.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
}
const _carregarQuestaoAval = carregarQuestao;
carregarQuestao = async function (index) {
    if (index !== questaoAtualIndex && avaliacaoPendente()) { avisarAvaliacaoPendente(); return; }
    return _carregarQuestaoAval.apply(this, arguments);
};
const _showScreenAval = showScreen;
showScreen = function (s) {
    if (s !== resolvingScreen && avaliacaoPendente()) { avisarAvaliacaoPendente(); return; }
    return _showScreenAval.apply(this, arguments);
};
/* a etapa de questões só termina (tela "feito ✓") depois de avaliar a última questão */
const _etapaTerminouAval = _etapaTerminou;
_etapaTerminou = function () { return !avaliacaoPendente() && _etapaTerminouAval.apply(this, arguments); };

/* ---------- 1) onde parou no plano de hoje ---------- */
const _hojeISO = () => isoDoDia(Date.now());
function planoIniciadoHoje() { return !!(progress && progress.planoHoje && progress.planoHoje.dia === _hojeISO()); }
function marcarPlanoHoje(etapa, item) {
    if (!currentRA) return;
    const p = progress.planoHoje;
    if (p && p.dia === _hojeISO() && p.etapa === etapa && p.item === (item || null)) return;
    progress.planoHoje = { dia: _hojeISO(), etapa, item: item || null, atualizado: new Date().toISOString() };
    setDirty(true); salvarBackup();
}
/* etapa para continuar: a de onde parou (ou a próxima com itens); se nada falta dali em diante, a primeira com itens */
function etapaParaContinuar(c) {
    const ordem = c.ordem, p = progress.planoHoje;
    const ini = Math.max(0, p ? ordem.indexOf(p.etapa) : 0);
    for (let i = ini; i < ordem.length; i++) if (_itensDaEtapa(ordem[i], c) > 0) return i;
    for (let i = 0; i < ini; i++) if (_itensDaEtapa(ordem[i], c) > 0) return i;
    return -1;
}
const _naoFeita = k => { const [b, a, n] = k.split('|'); return !isRealizada(b, a, n); };
function textoDeOndeParou(c) {
    const i = etapaParaContinuar(c);
    if (i < 0) return '';
    const et = c.ordem[i], n = _itensDaEtapa(et, c);
    if (et === 'novas') {
        const k = c.lista.find(_naoFeita);
        if (k) { const [b, a, q] = k.split('|'); return `${ETAPAS_PLANO[et]} · ${b} ${a}, questão ${q}`; }
    }
    return `${ETAPAS_PLANO[et]} · ${n} ${n === 1 ? 'item' : 'itens'}`;
}

const _iniciarEtapaPlanoContinuar = _iniciarEtapaPlano;
_iniciarEtapaPlano = async function (et, c) {
    marcarPlanoHoje(et, null);
    const r = await _iniciarEtapaPlanoContinuar.apply(this, arguments);
    if (et === 'novas' && planoGuiado && planoGuiado.lista) {          /* vai à primeira questão ainda não feita */
        const k = planoGuiado.lista.find(_naoFeita);
        const idx = k ? questoes.findIndex(q => q.url === `json:${k.split('|').map(encodeURIComponent).join('/')}`) : -1;
        if (idx > 0 && idx !== questaoAtualIndex) await carregarQuestao(idx);
    }
    return r;
};
/* guarda a questão em que você está (etapas de questões e de revisões) */
const _carregarQuestaoPlano = carregarQuestao;
carregarQuestao = async function (index) {
    const r = await _carregarQuestaoPlano.apply(this, arguments);
    try {
        if (planoGuiado && (planoGuiado.etapa === 'novas' || planoGuiado.etapa === 'revisoes') && index === questaoAtualIndex) {
            const q = questoes[index];
            if (q && currentExam) marcarPlanoHoje(planoGuiado.etapa, `${currentExam}|${currentYear}|${q.num}`);
        }
    } catch (e) { console.warn('plano de hoje:', e); }
    return r;
};

async function continuarPlanoDeHoje() {
    const pl = planoAtivo();
    if (!pl) return _estudarPlanoDeHojeDoInicio();
    const c = calcularPlano(pl), i = etapaParaContinuar(c);
    if (i < 0) return _estudarPlanoDeHojeDoInicio();
    planoGuiado = { i: i - 1 };
    await _proximaEtapaPlano();
}
const _estudarPlanoDeHojeDoInicio = estudarPlanoDeHoje;
/* o botão principal do quadro continua de onde parou quando o plano de hoje já foi começado */
estudarPlanoDeHoje = async function (opcoes) {
    if (planoIniciadoHoje() && !(opcoes && opcoes.doInicio)) return continuarPlanoDeHoje();
    return _estudarPlanoDeHojeDoInicio.apply(this, arguments);
};

const _atualizarMetaDoPlanoContinuar = atualizarMetaDoPlano;
atualizarMetaDoPlano = function () {
    _atualizarMetaDoPlanoContinuar.apply(this, arguments);
    const box = document.getElementById('planoHome'), btn = document.getElementById('planoHomeBtn');
    if (!box || !btn) return;
    let ini = document.getElementById('planoInicioBtn');
    if (!ini) {
        ini = document.createElement('button');
        ini.type = 'button'; ini.id = 'planoInicioBtn'; ini.className = 'auth-btn home-btn-secondary plano-inicio-btn';
        ini.innerHTML = '↺ Começar do início <small>(só o que ainda falta)</small>';
        ini.addEventListener('click', () => estudarPlanoDeHoje({ doInicio: true }));
        btn.after(ini);
    }
    ini.hidden = true;
    const pl = planoAtivo();
    if (box.hidden || !pl) return;
    try {
        const c = calcularPlano(pl), restam = c.etapas.cartoes.n + c.revQ + c.etapas.novas.rest;
        if (!restam) return;
        if (planoIniciadoHoje()) {
            const onde = textoDeOndeParou(c);
            btn.innerHTML = '▶ Continuar de onde parei' + (onde ? `<small class="plano-onde">${escapeHtml(onde)}</small>` : '');
            ini.hidden = false;
        } else btn.textContent = '▶ Estudar o plano de hoje';
    } catch (e) { console.warn('plano de hoje:', e); }
};
