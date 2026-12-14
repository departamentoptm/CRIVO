/* ============================================================
   DESCANSO (atualização 53)
   Botão "🛌 Descanso" na barra inferior da resolução e abaixo da barra de progresso dos cartões.
   Um modo de cada vez (troca no meio da sessão sem zerar a contagem):
   - Proporcional (padrão): descanso = (cartões ÷ meta de cartões + questões ÷ meta de questões) × tempo mínimo.
     Pergunta quando a soma chega a 1. Com "Não", a contagem continua e a pergunta volta a cada unidade inteira
     a mais (o descanso oferecido cresce). Depois de descansar, zera.
   - Por meta: ao completar a meta de cartões, pergunta; ao completar a de questões, pergunta de novo. Cada
     disparo zera só o contador daquela meta. Descanso = tempo mínimo.
   - Por tempo: a cada X minutos de estudo (cartões e questões juntos, com a leitura da correção), pergunta.
     O disparo zera a contagem de tempo. Descanso = tempo mínimo.
   "Acumular descanso recusado": cada "Não" soma o tempo oferecido ao próximo descanso (no proporcional, a
   contagem já continua sozinha).
   Sessão: do começo do estudo até voltar à tela inicial (lá tudo zera). Nos modos por meta e proporcional, a
   pergunta aparece ao avançar (próxima questão ou depois de avaliar o cartão); no modo por tempo, na hora.
   Enquanto a pergunta ou o descanso estão na tela, o tempo de estudo, o cronômetro da questão e o tempo do
   cartão param. O descanso não pausa; ao acabar, aviso visual + som contínuo + notificação; daí em diante conta
   o excesso. "Retornar à resolução" é o único jeito de voltar. Fechar a aba encerra o descanso naquele momento.
   Registro em progress.descansos (vai para o Drive): o descanso é dividido entre cartões e questões pelo tempo
   de estudo de cada um desde o descanso anterior. No simulado não há descanso.
   ============================================================ */
const DESCANSO_PADRAO = { modo: 'dever', minimoMin: 5, cartoes: 25, questoes: 15, tempoMin: 25, acumular: false, som: true };
const CHAVE_DESCANSO_ATIVO = 'crivo_descanso_ativo';

function cfgDescanso() {
    const c = Object.assign({}, DESCANSO_PADRAO, uiPrefs.descanso || {});
    if (!['dever', 'proporcional', 'meta', 'tempo'].includes(c.modo)) c.modo = 'dever';
    const num = (v, p, mi, ma) => (Number.isFinite(+v) && +v >= mi && +v <= ma ? +v : p);
    c.minimoMin = num(c.minimoMin, 5, 0.5, 240); c.cartoes = Math.round(num(c.cartoes, 25, 1, 9999));
    c.questoes = Math.round(num(c.questoes, 15, 1, 9999)); c.tempoMin = num(c.tempoMin, 25, 1, 600);
    c.acumular = !!c.acumular; c.som = c.som !== false;
    return c;
}
function salvarCfgDescanso(parcial) {
    uiPrefs.descanso = Object.assign(cfgDescanso(), parcial);
    guardarPrefsNoProgresso();
}

/* ---------- contagem da sessão ---------- */
const sessaoDescanso = { cartoes: 0, questoes: 0, estudoMs: 0, msCartoes: 0, msQuestoes: 0, limiar: 1, divida: 0, devidoMs: 0, estudoDeverMs: 0, recusadoMs: 0 };
function zerarSessaoDescanso() { Object.assign(sessaoDescanso, { cartoes: 0, questoes: 0, estudoMs: 0, msCartoes: 0, msQuestoes: 0, limiar: 1, divida: 0, devidoMs: 0, estudoDeverMs: 0, recusadoMs: 0 }); }
const unidadesProporcionais = (c = cfgDescanso()) => sessaoDescanso.cartoes / c.cartoes + sessaoDescanso.questoes / c.questoes;
function descansoAtivoAgora() { return !!(_descanso.pergunta || _descanso.ativo); }
const _emSimulado = () => typeof modoSimulado !== 'undefined' && !!modoSimulado;

/* tempo de estudo: o relógio de 15-tempo-e-inatividade.js, que já ignora aba escondida, inatividade e telas fora do estudo */
let _relogioVisto = null;
setInterval(() => {
    const r = relogioAtivo();
    if (_relogioVisto == null) { _relogioVisto = r; return; }
    const dt = Math.max(0, r - _relogioVisto); _relogioVisto = r;
    if (!dt || descansoAtivoAgora() || _emSimulado()) return;
    sessaoDescanso.estudoMs += dt; sessaoDescanso.estudoDeverMs += dt;
    if (!cartoesScreen.classList.contains('hidden')) sessaoDescanso.msCartoes += dt; else sessaoDescanso.msQuestoes += dt;
    if (cfgDescanso().modo === 'tempo') verificarDescanso('tempo');
    atualizarPainelDescanso();
}, 1000);

/* o relógio de estudo para enquanto a pergunta ou o descanso estão na tela */
const _haTempoCorrendoDescanso = _haTempoCorrendo;
_haTempoCorrendo = function () { return !descansoAtivoAgora() && _haTempoCorrendoDescanso.apply(this, arguments); };
/* e a pausa por inatividade não aparece por cima do descanso */
const _pausarPorInatividadeDescanso = pausarPorInatividade;
pausarPorInatividade = function () { if (descansoAtivoAgora()) return; return _pausarPorInatividadeDescanso.apply(this, arguments); };

/* cartões: cada avaliação conta; a pergunta aparece logo depois (é o "avançar" do cartão) */
const _avaliarCartaoDescanso = avaliarCartao;
avaliarCartao = function () {
    const emSessao = typeof cartEmSessao !== 'undefined' && cartEmSessao && cartFila && cartFila.length;
    const r = _avaliarCartaoDescanso.apply(this, arguments);
    if (emSessao) { sessaoDescanso.cartoes++; _somarDevido('cartao'); verificarDescanso('cartoes'); atualizarPainelDescanso(); }
    return r;
};
/* questões: cada confirmação conta; a pergunta aparece ao ir para outra questão */
window.addEventListener('message', ev => {
    if (!ev.data || ev.data.type !== 'QUESTION_ANSWERED' || ev.source !== questionFrame.contentWindow || _emSimulado()) return;
    sessaoDescanso.questoes++; atualizarPainelDescanso();
    const k = `${currentExam}|${currentYear}|${(questoes[questaoAtualIndex] || {}).num}`;
    setTimeout(() => {                                    /* 59: questão nova ou refação, pelo registro */
        const n = (progress && progress.registro || []).filter(e => e && e.acao === 'confirmou' && `${e.prova}|${e.ano}|${e.questao}` === k).length;
        _somarDevido(n > 1 ? 'refacao' : 'nova');
    }, 300);
});
const _carregarQuestaoDescanso = carregarQuestao;
carregarQuestao = async function (index) {
    const mudou = index !== questaoAtualIndex;
    const r = await _carregarQuestaoDescanso.apply(this, arguments);
    if (mudou && index === questaoAtualIndex) verificarDescanso('questoes');
    return r;
};
/* voltar à tela inicial encerra a sessão */
const _showScreenDescanso = showScreen;
showScreen = function (s) {
    const r = _showScreenDescanso.apply(this, arguments);
    if (s === authScreen && !descansoAtivoAgora()) zerarSessaoDescanso();
    atualizarBotoesDescanso();
    return r;
};

/* ---------- quando perguntar ---------- */
function verificarDescanso(motivo) {
    if (descansoAtivoAgora() || _emSimulado() || !currentRA || window.__descansoLivreNosTestes) return;   /* só os testes automáticos antigos ligam isto */
    const c = cfgDescanso(), min = c.minimoMin * 60000;
    if (c.modo === 'dever') {
        if (motivo === 'tempo') return;
        const dv = descansoPeloDever();
        if (dv) {
            if (dv.oferta >= min && dv.oferta >= sessaoDescanso.recusadoMs + min)
                perguntarDescanso({ ms: dv.oferta, motivo: 'dever', texto: dv.texto });
            return;
        }
    }
    if (c.modo === 'proporcional' || c.modo === 'dever') {
        if (motivo === 'tempo') return;
        const u = unidadesProporcionais(c);
        if (u >= sessaoDescanso.limiar) perguntarDescanso({ ms: Math.round(u * min), motivo: 'proporcional', texto: `Você fez ${_plural(sessaoDescanso.cartoes, 'cartão', 'cartões')} e ${_plural(sessaoDescanso.questoes, 'questão', 'questões')} nesta sessão.` });
    } else if (c.modo === 'meta') {
        if (motivo === 'cartoes' && sessaoDescanso.cartoes >= c.cartoes) {
            sessaoDescanso.cartoes = 0;
            perguntarDescanso({ ms: min + sessaoDescanso.divida, motivo: 'meta', texto: `Você completou a meta de ${_plural(c.cartoes, 'cartão', 'cartões')}.` });
        } else if (motivo === 'questoes' && sessaoDescanso.questoes >= c.questoes) {
            sessaoDescanso.questoes = 0;
            perguntarDescanso({ ms: min + sessaoDescanso.divida, motivo: 'meta', texto: `Você completou a meta de ${_plural(c.questoes, 'questão', 'questões')}.` });
        }
    } else if (motivo === 'tempo' && sessaoDescanso.estudoMs >= c.tempoMin * 60000) {
        sessaoDescanso.estudoMs = 0;
        perguntarDescanso({ ms: min + sessaoDescanso.divida, motivo: 'tempo', texto: `Você estudou ${fmtMin(c.tempoMin)} seguidos.` });
    }
}
const fmtMin = m => (m >= 1 && Number.isInteger(m) ? `${m} min` : `${Math.round(m * 60)} s`);
const fmtRel = ms => { const s = Math.max(0, Math.round(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const fmtDur = ms => { const s = Math.round(ms / 1000), m = Math.floor(s / 60); if (m >= 60) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; return m ? `${m} min${s % 60 ? ` ${s % 60} s` : ''}` : `${s} s`; };   /* 60: acima de 1 h, em horas */

/* ---------- pausa do estudo durante a pergunta e o descanso ---------- */
const _descanso = { pergunta: null, ativo: null, pausadoEm: 0, timerRodava: false };
function _pausarEstudo() {
    _descanso.pausadoEm = Date.now();
    relogioAtivo();                                   /* fecha o tempo de estudo até aqui */
    _descanso.timerRodava = !!isTimerRunning;
    if (_descanso.timerRodava) pausarTimer();
}
function _retomarEstudo() {
    const parado = Date.now() - (_descanso.pausadoEm || Date.now());
    if (typeof _cartInicioMs !== 'undefined' && _cartInicioMs) _cartInicioMs += parado;     /* o cartão na tela não conta o descanso */
    _relogioTick = Date.now(); _ultimaAtividade = Date.now(); _relogioNaAtividade = _relogioMs;
    if (_descanso.timerRodava) retomarTimer();
    _descanso.timerRodava = false;
}

/* ---------- véu, pergunta e descanso ---------- */
function _veu() {
    let v = document.getElementById('descansoVeu');
    if (v) return v;
    v = document.createElement('div');
    v.id = 'descansoVeu'; v.className = 'descanso-veu'; v.hidden = true;
    v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); v.setAttribute('aria-labelledby', 'descansoTit');
    v.innerHTML = '<div class="descanso-caixa" id="descansoCaixa"></div>';
    document.body.appendChild(v);
    v.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); } }, true);   /* não fecha sem escolha */
    v.addEventListener('click', _cliqueVeu);
    return v;
}
function perguntarDescanso(p) {
    if (descansoAtivoAgora()) return;
    fecharPainelDescanso();
    _pausarEstudo();
    _descanso.pergunta = p;
    const v = _veu();
    v.querySelector('#descansoCaixa').innerHTML = '<div class="descanso-emoji" aria-hidden="true">🛌</div><h2 id="descansoTit">Descansar agora?</h2>'
        + `<p>${escapeHtml(p.texto)}</p><p><b>Descanso: ${fmtDur(p.ms)}</b></p><p class="descanso-nota">O tempo de estudo está pausado.</p>`
        + '<button type="button" class="descanso-bt descanso-sim" data-d="sim">Sim</button><button type="button" class="descanso-bt descanso-nao" data-d="nao">Não</button>';
    v.hidden = false; document.body.classList.add('com-descanso');
    setTimeout(() => { try { v.querySelector('[data-d="sim"]').focus(); } catch {} }, 30);
}
function _cliqueVeu(e) {
    const b = e.target.closest('[data-d]');
    if (!b) return;
    const d = b.dataset.d;
    if (d === 'sim') iniciarDescanso(_descanso.pergunta.ms, _descanso.pergunta.motivo);
    else if (d === 'nao') recusarDescanso();
    else if (d === 'som') { _somLigado = false; pararSom(); _desenharDescanso(true); }
    else if (d === 'voltar') encerrarDescanso();
}
function recusarDescanso() {
    const p = _descanso.pergunta, c = cfgDescanso();
    _descanso.pergunta = null;
    if (c.modo === 'dever' && p && p.motivo === 'dever') sessaoDescanso.recusadoMs = p.ms;   /* 59: só pergunta de novo quando o descanso crescer mais um tempo mínimo */
    else if (c.modo === 'proporcional' || c.modo === 'dever') sessaoDescanso.limiar = Math.floor(unidadesProporcionais(c)) + 1;
    else if (c.acumular && p) sessaoDescanso.divida = p.ms;
    _veu().hidden = true; document.body.classList.remove('com-descanso');
    _retomarEstudo();
    atualizarPainelDescanso();
}

let _somLigado = true, _audio = null, _fonteSom = null, _intervaloDescanso = null, _avisoNotificacao = null;
function _prepararAudio() {
    try {
        _audio ||= new (window.AudioContext || window.webkitAudioContext)();
        if (_audio.state === 'suspended') _audio.resume();
    } catch { _audio = null; }
}
/* bipe duplo de 1,6 s em laço: tocado pelo relógio do áudio, segue certo mesmo com a aba em segundo plano */
function _bufferAlarme() {
    const sr = _audio.sampleRate, n = Math.round(sr * 1.6), buf = _audio.createBuffer(1, n, sr), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) {
        const t = i / sr, emBipe = (t < 0.18) || (t > 0.3 && t < 0.48);
        if (!emBipe) continue;
        const t0 = t < 0.18 ? t : t - 0.3, env = Math.min(1, t0 / 0.01, (0.18 - t0) / 0.02);
        d[i] = 0.35 * env * Math.sin(2 * Math.PI * 880 * t);
    }
    return buf;
}
function tocarSom(daquiSeg) {
    pararSom();
    if (!_audio || !_somLigado) return;
    try {
        _fonteSom = _audio.createBufferSource();
        _fonteSom.buffer = _bufferAlarme(); _fonteSom.loop = true;
        _fonteSom.connect(_audio.destination);
        _fonteSom.start(_audio.currentTime + Math.max(0, daquiSeg || 0));
    } catch { _fonteSom = null; }
}
function pararSom() { try { if (_fonteSom) _fonteSom.stop(); } catch {} _fonteSom = null; }

function iniciarDescanso(ms, motivo) {
    if (_descanso.ativo) return;
    if (!_descanso.pergunta) { fecharPainelDescanso(); _pausarEstudo(); }
    _descanso.pergunta = null;
    _prepararAudio();
    try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch {}
    _somLigado = cfgDescanso().som;
    const a = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), inicio: Date.now(), planejadoMs: Math.round(ms), motivo: motivo || 'manual',
        modo: cfgDescanso().modo, cartoes: sessaoDescanso.cartoes, questoes: sessaoDescanso.questoes,
        msCartoes: Math.round(sessaoDescanso.msCartoes), msQuestoes: Math.round(sessaoDescanso.msQuestoes), visto: Date.now(),
    };
    _descanso.ativo = a;
    try { localStorage.setItem(CHAVE_DESCANSO_ATIVO, JSON.stringify(Object.assign({ ra: currentRA }, a))); } catch {}
    tocarSom(a.planejadoMs / 1000);
    clearTimeout(_avisoNotificacao);
    _avisoNotificacao = setTimeout(() => {
        try { if (document.visibilityState !== 'visible' && 'Notification' in window && Notification.permission === 'granted') new Notification('CRIVO: o descanso acabou', { body: 'Hora de voltar aos estudos.', tag: 'crivo-descanso' }); } catch {}
    }, a.planejadoMs);
    const v = _veu(); v.hidden = false; document.body.classList.add('com-descanso');
    _desenharDescanso(true);
    clearInterval(_intervaloDescanso);
    _intervaloDescanso = setInterval(() => _desenharDescanso(false), 250);
}
let _faseDesenhada = '';
function _desenharDescanso(forcar) {
    const a = _descanso.ativo;
    if (!a) return;
    const passou = Date.now() - a.inicio, resta = a.planejadoMs - passou, fase = resta > 0 ? 'contando' : 'excesso';
    if (Date.now() - a.visto > 5000) { a.visto = Date.now(); try { localStorage.setItem(CHAVE_DESCANSO_ATIVO, JSON.stringify(Object.assign({ ra: currentRA }, a))); } catch {} }
    const caixa = _veu().querySelector('#descansoCaixa');
    if (forcar || fase !== _faseDesenhada) {
        _faseDesenhada = fase;
        const som = `<label class="descanso-tog"><input type="checkbox" id="descansoSomChk" ${_somLigado ? 'checked' : ''}> 🔔 Aviso sonoro</label>`;
        caixa.innerHTML = fase === 'contando'
            ? '<div class="descanso-emoji" aria-hidden="true">🛌</div><h2 id="descansoTit">Descansando</h2><div class="descanso-rel" id="descansoRel"></div>'
              + `<p>Pode sair da aba: a contagem continua.</p>${som}`
              + '<button type="button" class="descanso-bt descanso-volta" data-d="voltar">Retornar à resolução</button><p class="descanso-nota">Voltar antes conta só o tempo que você descansou.</p>'
            : '<div class="descanso-emoji" aria-hidden="true">⏰</div><h2 id="descansoTit">O descanso acabou</h2><div class="descanso-alerta">Tempo excedido</div><div class="descanso-rel excesso" id="descansoRel"></div>'
              + `${som}${_somLigado ? '<button type="button" class="descanso-bt descanso-nao" data-d="som">🔕 Desligar só o som</button>' : ''}`
              + '<button type="button" class="descanso-bt descanso-volta" data-d="voltar">Retornar à resolução</button><p class="descanso-nota" id="descansoTotal"></p>';
        caixa.querySelector('#descansoSomChk').addEventListener('change', ev => {
            _somLigado = ev.target.checked; salvarCfgDescanso({ som: _somLigado });
            if (!_somLigado) pararSom();
            else { const r = a.planejadoMs - (Date.now() - a.inicio); tocarSom(r > 0 ? r / 1000 : 0); }
            _desenharDescanso(true);
        });
        if (fase === 'excesso' && _somLigado && !_fonteSom) tocarSom(0);
    }
    const rel = caixa.querySelector('#descansoRel');
    if (rel) rel.textContent = fase === 'contando' ? fmtRel(resta) : '+' + fmtRel(-resta);
    const tot = caixa.querySelector('#descansoTotal');
    if (tot) tot.textContent = `Descanso total até agora: ${fmtDur(passou)} (${fmtDur(a.planejadoMs)} + excesso).`;
}
function _registrarDescanso(a, fim) {
    if (!a || !progress) return;
    const ms = Math.max(0, Math.round(fim - a.inicio));
    if (!Array.isArray(progress.descansos)) progress.descansos = [];
    if (progress.descansos.some(d => d.id === a.id)) return;
    progress.descansos.push({
        id: a.id, inicio: new Date(a.inicio).toISOString(), ms, planejadoMs: a.planejadoMs, excessoMs: Math.max(0, ms - a.planejadoMs),
        motivo: a.motivo, modo: a.modo, cartoes: a.cartoes, questoes: a.questoes, msCartoes: a.msCartoes, msQuestoes: a.msQuestoes,
    });
    setDirty(true); salvarBackup();
}
function encerrarDescanso() {
    const a = _descanso.ativo;
    if (!a) return;
    pararSom(); clearInterval(_intervaloDescanso); clearTimeout(_avisoNotificacao);
    _registrarDescanso(a, Date.now());
    try { localStorage.removeItem(CHAVE_DESCANSO_ATIVO); } catch {}
    _descanso.ativo = null; _faseDesenhada = '';
    /* depois de descansar, a contagem do modo recomeça */
    const c = cfgDescanso();
    if (c.modo === 'proporcional' || c.modo === 'dever') { sessaoDescanso.cartoes = 0; sessaoDescanso.questoes = 0; sessaoDescanso.limiar = 1; }
    if (c.modo === 'tempo') sessaoDescanso.estudoMs = 0;
    /* 59: o descanso por item recomeça; o que foi além do que as tarefas renderam fica como dívida */
    const usado = Date.now() - a.inicio, porItem = Math.max(0, sessaoDescanso.devidoMs * (1 + (_razaoDoDever() || 0)) - sessaoDescanso.estudoDeverMs);
    sessaoDescanso.devidoMs = 0; sessaoDescanso.estudoDeverMs = Math.max(0, usado - porItem); sessaoDescanso.recusadoMs = 0;
    sessaoDescanso.divida = 0; sessaoDescanso.msCartoes = 0; sessaoDescanso.msQuestoes = 0;
    _veu().hidden = true; document.body.classList.remove('com-descanso');
    _retomarEstudo();
    atualizarPainelDescanso();
}
/* fechar a aba encerra o descanso naquele momento */
window.addEventListener('pagehide', () => { if (_descanso.ativo) { _registrarDescanso(_descanso.ativo, Date.now()); try { localStorage.removeItem(CHAVE_DESCANSO_ATIVO); } catch {} } });
/* se a página foi fechada sem aviso, grava o descanso até o último momento visto */
function recuperarDescansoInterrompido() {
    try {
        const a = JSON.parse(localStorage.getItem(CHAVE_DESCANSO_ATIVO) || 'null');
        if (!a || a.ra !== currentRA || !progress) return;
        _registrarDescanso(a, a.visto || a.inicio);
        localStorage.removeItem(CHAVE_DESCANSO_ATIVO);
    } catch {}
}
const _showHomeDescanso = showHome;
showHome = function () { const r = _showHomeDescanso.apply(this, arguments); recuperarDescansoInterrompido(); return r; };

/* duração do descanso manual: o proporcional ao que já foi feito (no mínimo 1 min); nos outros modos, o tempo mínimo */
function duracaoDescansoManual() {
    const c = cfgDescanso();
    if (c.modo === 'dever') { const dv = descansoPeloDever(); if (dv && dv.oferta >= 60000) return dv.oferta; if (!dv) return Math.max(60000, Math.round(unidadesProporcionais(c) * c.minimoMin * 60000)); }
    if (c.modo === 'proporcional') return Math.max(60000, Math.round(unidadesProporcionais(c) * c.minimoMin * 60000));
    return Math.round(c.minimoMin * 60000) + sessaoDescanso.divida;
}

/* ---------- 59: descanso pelo dever ----------
   Por item: cada tarefa feita rende (tempo dela no dever) × (1 + descanso de hoje ÷ dever de hoje), menos o estudo
   que você gastou desde o último descanso (terminar mais rápido rende mais; mais devagar, menos).
   Por hora: o quanto você está adiantado no dever desta hora (o aviso por hora). Oferece o maior dos dois,
   sem passar do descanso que resta hoje nem do fim do horário de hoje. Meta que não cabe: sem descanso por item. */
const _numDesc = x => (Math.round(x * 10) / 10).toLocaleString('pt-BR');
function _deverDeHojeDesc() {
    if (!progress || typeof orcamentoAtual !== 'function') return null;
    const o = orcamentoAtual();
    return o && o.calculavel && o.dever && o.dever.horario && o.dever.min > 0 ? o : null;
}
function _razaoDoDever() { const o = _deverDeHojeDesc(); return o ? (o.impossivel ? 0 : o.dever.descanso / o.dever.min) : null; }
function _somarDevido(tipo) {
    const o = _deverDeHojeDesc();
    if (!o) return;
    const d = o.dever, min = tipo === 'cartao' ? (d.custoC != null ? d.custoC : (o.estado.m.tc.v || 0) / 60) : tipo === 'refacao' ? (d.custoR != null ? d.custoR : (o.estado.m.tr.v || 0)) : (d.custoQ != null ? d.custoQ : o.custoQ || 0);
    sessaoDescanso.devidoMs += min * 60000;
}
function descansoPeloDever() {
    const o = _deverDeHojeDesc();
    if (!o) return null;
    const d = o.dever, hoje = isoDoDia(Date.now()), agora = new Date();
    const usadoHoje = (Array.isArray(progress.descansos) ? progress.descansos : []).filter(x => x && x.inicio && isoDoDia(+new Date(x.inicio)) === hoje).reduce((t, x) => t + (+x.ms || 0), 0);
    const restaHoje = Math.max(0, d.descanso * 60000 - usadoHoje);
    const pl = planoAtivo(), agoraMin = agora.getHours() * 60 + agora.getMinutes();
    const fimHorario = typeof _horarioAte === 'function' && pl ? (_horarioAte(pl, agora, 24 * 60) - _horarioAte(pl, agora, agoraMin)) * 60000 : restaHoje;
    const sd = typeof situacaoDoDeverAgora === 'function' ? situacaoDoDeverAgora(agora) : null;
    const cumprido = !!(sd && sd.cumprido);
    const porItem = o.impossivel ? 0 : Math.max(0, Math.round(sessaoDescanso.devidoMs * (1 + d.descanso / d.min) - sessaoDescanso.estudoDeverMs));
    const porHora = sd && sd.adiantado ? sd.adiantado * 60000 : 0;
    const oferta = cumprido ? 0 : Math.max(0, Math.min(Math.max(porItem, porHora), restaHoje, fimHorario));
    const texto = porItem >= porHora ? 'Pelo dever: o descanso que as tarefas desta sessão renderam.' : `Pelo dever: você está ${fmtDur(porHora)} adiantado nesta hora.`;
    return { porItem, porHora, restaHoje, oferta, cumprido, texto };
}

/* ---------- botões e painel de configuração ---------- */
function _criarBotoesDescanso() {
    const pos = document.getElementById('posIndicator');
    if (pos && !document.getElementById('descansoBtn')) {
        pos.insertAdjacentHTML('beforebegin', '<button type="button" class="descanso-btn" id="descansoBtn" aria-haspopup="dialog" aria-expanded="false" title="Descanso"><span aria-hidden="true">🛌</span><span class="descanso-lbl"> Descanso</span></button>');
    }
    const barra = document.querySelector('#cartSessao .cart-barra');
    if (barra && !document.getElementById('descansoBtnCart')) {
        barra.insertAdjacentHTML('afterend', '<div class="cart-descanso-linha"><button type="button" class="descanso-btn" id="descansoBtnCart" aria-haspopup="dialog" aria-expanded="false" title="Descanso">🛌 Descanso</button></div>');
    }
    ['descansoBtn', 'descansoBtnCart'].forEach(id => document.getElementById(id)?.addEventListener('click', e => { e.stopPropagation(); alternarPainelDescanso(e.currentTarget); }));
}
function atualizarBotoesDescanso() {
    const b = document.getElementById('descansoBtn');
    if (b) b.hidden = _emSimulado();
}
function _painel() {
    let p = document.getElementById('descansoPainel');
    if (p) return p;
    p = document.createElement('div');
    p.id = 'descansoPainel'; p.className = 'descanso-painel'; p.hidden = true; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Descanso');
    document.body.appendChild(p);
    p.addEventListener('click', e => e.stopPropagation());
    p.addEventListener('change', e => {
        const t = e.target, c = cfgDescanso();
        if (t.name === 'descansoModo') salvarCfgDescanso({ modo: t.value });
        else if (t.dataset.campo) {
            const v = +t.value, lim = { minimoMin: [0.5, 240], cartoes: [1, 9999], questoes: [1, 9999], tempoMin: [1, 600] }[t.dataset.campo];
            if (Number.isFinite(v) && v >= lim[0] && v <= lim[1]) salvarCfgDescanso({ [t.dataset.campo]: v }); else t.value = c[t.dataset.campo];
        } else if (t.id === 'descansoAcumular') salvarCfgDescanso({ acumular: t.checked });
        else if (t.id === 'descansoSom') salvarCfgDescanso({ som: t.checked });
        desenharPainelDescanso();
        /* trocar o modo ou os números não zera a contagem: só confere se o que já foi feito cumpre a nova regra */
        if (cfgDescanso().modo === 'tempo') verificarDescanso('tempo'); else { verificarDescanso('cartoes'); verificarDescanso('questoes'); }
    });
    p.addEventListener('click', e => {
        if (e.target.id !== 'descansoAgoraBtn') return;
        if (_emSimulado()) { avisoGrifo('No simulado não há descanso: ele imita a prova.'); return; }
        iniciarDescanso(duracaoDescansoManual(), 'manual');
    });
    return p;
}
function desenharPainelDescanso() {
    const p = _painel(), c = cfgDescanso();
    const r = (v, t, d) => `<label class="descanso-modo"><input type="radio" name="descansoModo" value="${v}" ${c.modo === v ? 'checked' : ''}> ${t}</label><div class="descanso-explica">${d}</div>`;
    const n = (campo, w) => `<input type="number" data-campo="${campo}" value="${c[campo]}" min="${campo === 'minimoMin' ? 0.5 : 1}" step="${campo === 'minimoMin' ? 0.5 : 1}" style="width:${w || 58}px" inputmode="decimal">`;
    p.innerHTML = '<h3>🛌 Descanso</h3><button type="button" class="descanso-bt descanso-sim" id="descansoAgoraBtn">Descansar agora</button>'
        + '<div class="descanso-sub">Modo (um de cada vez)</div>'
        + r('dever', 'Pelo dever <small>(padrão)</small>', `Por item: cada tarefa rende a parte dela do descanso de hoje${_razaoDoDever() != null ? ` (${_numDesc(_razaoDoDever())} min por minuto de dever)` : ''}, mais o que você economizar. Por hora: o quanto você está adiantado no dever. Oferece o maior, a partir de ${fmtMin(c.minimoMin)}. Sem dever (sem plano ou dia sem horário), funciona como o proporcional.`)
        + r('proporcional', 'Proporcional', `Descanso = (cartões ÷ ${c.cartoes} + questões ÷ ${c.questoes}) × ${fmtMin(c.minimoMin)}. Pergunta ao chegar em 1×.`)
        + r('meta', 'Por meta', `Ao completar ${_plural(c.cartoes, 'cartão', 'cartões')} ou ${_plural(c.questoes, 'questão', 'questões')} (cada meta conta sozinha): ${fmtMin(c.minimoMin)}.`)
        + r('tempo', 'Por tempo', `A cada ${n('tempoMin', 54)} min de estudo: ${fmtMin(c.minimoMin)}.`)
        + `<hr><label>Tempo mínimo ${n('minimoMin')} min</label><label class="descanso-equiv">equivale a ${n('cartoes')} cartões ou ${n('questoes')} questões</label>`
        + `<hr><label><input type="checkbox" id="descansoAcumular" ${c.acumular ? 'checked' : ''}> Acumular descanso recusado</label>`
        + `<label><input type="checkbox" id="descansoSom" ${c.som ? 'checked' : ''}> Aviso sonoro</label>`
        + '<div class="descanso-explica descanso-status" id="descansoStatus"></div>';
    atualizarPainelDescanso();
}
function atualizarPainelDescanso() {
    const s = document.getElementById('descansoStatus');
    if (!s || document.getElementById('descansoPainel').hidden) return;
    const c = cfgDescanso(), base = `Nesta sessão: ${_plural(sessaoDescanso.cartoes, 'cartão', 'cartões')} e ${_plural(sessaoDescanso.questoes, 'questão', 'questões')}`;
    if (c.modo === 'dever') {
        const dv = descansoPeloDever();
        if (dv) { s.textContent = dv.cumprido ? 'Dever de hoje cumprido: o resto do horário é descanso livre.' : `Descanso disponível agora: por item ${fmtDur(dv.porItem)} · por hora ${fmtDur(dv.porHora)} · resta hoje ${fmtDur(dv.restaHoje)}.`; return; }
    }
    s.textContent = c.modo === 'proporcional' || c.modo === 'dever' ? `${base} (${unidadesProporcionais(c).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} de ${sessaoDescanso.limiar}).`
        : c.modo === 'tempo' ? `Estudo desde a última pergunta: ${fmtDur(sessaoDescanso.estudoMs)} de ${c.tempoMin} min.` : `${base} (metas: ${c.cartoes} e ${c.questoes}).`;
    if (sessaoDescanso.divida) s.textContent += ` Descanso acumulado: ${fmtDur(sessaoDescanso.divida)}.`;
}
function alternarPainelDescanso(botao) {
    const p = _painel();
    if (!p.hidden && p._botao === botao) return fecharPainelDescanso();
    p._botao = botao; desenharPainelDescanso(); p.hidden = false;
    botao.setAttribute('aria-expanded', 'true');
    const r = botao.getBoundingClientRect(), w = Math.min(340, innerWidth - 16);
    p.style.width = w + 'px';
    p.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    if (r.top > innerHeight / 2) { p.style.top = ''; p.style.bottom = (innerHeight - r.top + 8) + 'px'; }
    else { p.style.bottom = ''; p.style.top = (r.bottom + 8) + 'px'; }
}
function fecharPainelDescanso() {
    const p = document.getElementById('descansoPainel');
    if (!p || p.hidden) return;
    p.hidden = true; if (p._botao) p._botao.setAttribute('aria-expanded', 'false');
}
document.addEventListener('click', fecharPainelDescanso);
document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharPainelDescanso(); });
questionFrame.addEventListener('load', () => { try { questionFrame.contentWindow.addEventListener('mousedown', fecharPainelDescanso); } catch {} });
_criarBotoesDescanso();
atualizarBotoesDescanso();

/* ---------- médias para o Desempenho e o plano ---------- */
/* descanso de cada registro dividido entre cartões e questões pelo tempo de estudo de cada um antes dele;
   a média é o descanso total ÷ o que foi resolvido desde o primeiro descanso registrado */
function mediasDeDescanso() {
    const ds = Array.isArray(progress && progress.descansos) ? progress.descansos : [];
    if (!ds.length) return null;
    let msC = 0, msQ = 0, total = 0;
    for (const d of ds) {
        /* 56: teto de 15 min além do planejado (um descanso esquecido aberto não vira tempo de estudo de cada questão) */
        const a = +d.msCartoes || 0, b = +d.msQuestoes || 0, ms = Math.min(+d.ms || 0, (+d.planejadoMs || 0) + 15 * 60000);
        total += ms;
        if (a + b > 0) { msC += ms * a / (a + b); msQ += ms * b / (a + b); }
        else if (+d.cartoes && !+d.questoes) msC += ms; else if (+d.questoes && !+d.cartoes) msQ += ms; else { msC += ms / 2; msQ += ms / 2; }
    }
    const desde = ds.map(d => d.inicio).sort()[0];
    let nC = 0, nQ = 0;
    for (const c of Object.values(progress.cartoes || {})) for (const r of (c && c.revisoes) || []) if (r.data >= desde) nC++;
    for (const e of progress.registro || []) if (e.acao === 'confirmou' && e.data >= desde) nQ++;
    return { porCartaoMs: nC ? msC / nC : 0, porQuestaoMs: nQ ? msQ / nQ : 0, totalMs: total, n: ds.length, nC, nQ };
}
function descansoPorCartaoSeg() { const m = mediasDeDescanso(); return m ? m.porCartaoMs / 1000 : 0; }
function descansoPorQuestaoSeg() { const m = mediasDeDescanso(); return m ? m.porQuestaoMs / 1000 : 0; }

const _renderDesempenhoDescanso = renderDesempenho;
renderDesempenho = function () {
    const r = _renderDesempenhoDescanso.apply(this, arguments);
    try {
        const painel = document.getElementById('painelDesempenho');
        if (!painel || painel.querySelector('#desempDescanso')) return r;
        const m = mediasDeDescanso();
        const s = ms => fmtDur(Math.round(ms));
        const html = '<div class="desemp-bloco" id="desempDescanso"><h3>🛌 Descanso</h3>'
            + (m ? `<p>Tempo médio de descanso <b>por cartão: ${s(m.porCartaoMs)}</b> · <b>por questão: ${s(m.porQuestaoMs)}</b>.</p>`
                + `<p class="desemp-nota">${_plural(m.n, 'descanso', 'descansos')}, ${fmtDur(m.totalMs)} no total, para ${_plural(m.nC, 'cartão', 'cartões')} e ${_plural(m.nQ, 'questão', 'questões')} resolvidos desde o primeiro descanso. `
                + 'Contam só os descansos feitos (com o excesso); recusas não contam. O descanso é dividido entre cartões e questões pelo tempo de estudo de cada um. O dever não soma descanso ao tempo das tarefas: o descanso disponível é o que sobra do horário depois do dever.</p>'
              : '<p class="desemp-nota">Ainda não há descansos registrados. Use o botão 🛌 Descanso na resolução ou nos cartões.</p>')
            + '</div>';
        /* 60: antes de "Recomeçar do zero", que fica sempre por último */
        const rec = painel.querySelector('.recomecar');
        if (rec) rec.insertAdjacentHTML('beforebegin', html); else painel.insertAdjacentHTML('beforeend', html);
    } catch (e) { console.warn('descanso no desempenho:', e); }
    return r;
};
