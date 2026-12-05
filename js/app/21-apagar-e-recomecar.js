/* ============================================================
   APAGAR CARTÕES E RECOMEÇAR DO ZERO (atualização 46)
   1. Cartões apagados não voltam mais: ao juntar cópias com ids do formato antigo (Drive, outro aparelho),
      a exclusão mais recente vence; uma cópia "viva" só conta se tiver revisão depois da exclusão.
   2. Apagar cartões no Painel (botão direito / toque longo, seleção, "apagar todos os filtrados") e na lista do
      dia (botão direito / toque longo, "apagar os cartões deste dia"). Sempre pergunta: só o cartão ou cartão e
      grifos. Um cartão sozinho some na hora, com "Desfazer" por alguns segundos.
   3. Recomeçar do zero (em Desempenho): escolhe o que apagar; baixa antes um arquivo de segurança e pede
      "APAGAR". A data do recomeço vai junto para o Drive e para os outros aparelhos: em qualquer junção,
      o que é anterior a ela é ignorado. Carregar o arquivo de segurança desfaz o recomeço.
   ============================================================ */

/* ---------- 1. ids antigos: a exclusão mais recente vence ---------- */
migrarIdsCartoes = function () {
    const grupos = {};
    let mudou = false;
    for (const [id, c] of Object.entries(progress.cartoes || {})) {
        if (!c || typeof c !== 'object') continue;
        const m = id.match(/^(.*\|(?:fv|vf))\|[^|]*$/);
        const novo = m ? m[1] : id;
        if (novo !== id) mudou = true;
        (grupos[novo] ||= []).push(c);
    }
    if (!mudou) return false;
    const ultimaAtividade = c => [c.reativado || '', ...(c.revisoes || []).map(v => (v && v.data) || '')].sort().pop() || '';
    const r = {};
    for (const [id, lista] of Object.entries(grupos)) {
        if (lista.length === 1) { r[id] = lista[0]; continue; }
        const apagadoEm = lista.map(c => c.apagado || '').sort().pop();
        const vivos = lista.filter(c => !cartaoApagado(c) && (!apagadoEm || ultimaAtividade(c) > apagadoEm));
        const fonte = vivos.length ? vivos : lista;
        const revs = new Map();
        fonte.forEach(c => (c.revisoes || []).forEach(v => { if (v && v.data) revs.set(v.data + '|' + v.nota, v); }));
        const x = Object.assign({}, fonte.reduce((a, b) => String(b.criado || '') > String(a.criado || '') ? b : a));
        x.revisoes = [...revs.values()].sort((p, q) => new Date(p.data) - new Date(q.data));
        x.criado = fonte.map(c => c.criado).filter(Boolean).sort()[0] || x.criado;
        if (vivos.length) { delete x.apagado; delete x.reativado; }
        else { x.apagado = apagadoEm; delete x.reativado; }
        r[id] = x;
    }
    progress.cartoes = r;
    return true;
};

/* ---------- 3a. recomeço: dados, junção e filtro ---------- */
const ITENS_RECOMECO = [
    ['questoes', 'Respostas das questões', 'Meu Gabarito, histórico, desempenho e tempos'],
    ['revisoes', 'Revisão espaçada das questões', 'Classificações Difícil, Bom e Fácil'],
    ['historico', 'Histórico dos cartões', 'Os cartões voltam como novos'],
    ['cartoes', 'Cartões e grifos', 'Apaga os grifos e os cartões'],
    ['simulados', 'Simulados', ''],
    ['plano', 'Plano de estudo e meta diária', ''],
];
const _maxPorChave = (a, b) => {
    const r = Object.assign({}, a || {});
    for (const [k, v] of Object.entries(b || {})) if (v && (!r[k] || v > r[k])) r[k] = v;
    return r;
};
function recomecoEfetivo(p) {
    const r = {}, canc = p.recomecoCancelado || {};
    for (const [k, v] of Object.entries(p.recomeco || {})) if (v && !(canc[k] && canc[k] >= v)) r[k] = v;
    return r;
}
function aplicarRecomeco(p) {
    const r = recomecoEfetivo(p);
    if (!Object.keys(r).length) return p;
    if (r.questoes) {
        const t = r.questoes;
        p.registro = (p.registro || []).filter(e => e && String(e.data || '') >= t);
        p.estado = {}; p.registro.forEach(ev => aplicarEvento(p.estado, ev));
        for (const pr of Object.keys(p.resetados || {})) for (const an of Object.keys(p.resetados[pr] || {}))
            for (const q of Object.keys(p.resetados[pr][an] || {})) if (String((p.resetados[pr][an][q] || {}).quando || '') < t) delete p.resetados[pr][an][q];
        p.leituras = Object.fromEntries(Object.entries(p.leituras || {}).filter(([k]) => k >= t));
    }
    if (r.revisoes) p.avaliacoes = (p.avaliacoes || []).filter(a => a && String(a.data || '') >= r.revisoes);
    for (const [id, c] of Object.entries(p.cartoes || {})) {
        if (!c || typeof c !== 'object') continue;
        if (r.cartoes && String(c.criado || '') < r.cartoes) {
            const depois = (c.revisoes || []).filter(v => v && String(v.data || '') >= r.cartoes);
            if (!depois.length) { delete p.cartoes[id]; continue; }
            c.revisoes = depois; c.criado = r.cartoes;
        }
        if (r.historico) c.revisoes = (c.revisoes || []).filter(v => v && String(v.data || '') >= r.historico);
    }
    if (r.cartoes) p.grifados = (p.grifados || []).filter(g => g && String(g.criadoEm || '') >= r.cartoes);
    if (r.simulados) p.simulados = (p.simulados || []).filter(s => s && String(s.inicio || '') >= r.simulados);
    if (r.plano) {
        if (p.plano && String(p.plano.atualizado || '') < r.plano) p.plano = null;
        if (p.metaDiaria && String(p.metaDiaria.atualizado || '') < r.plano) p.metaDiaria = null;
    }
    return p;
}
const _mesclarRecomeco = mesclarProgresso;
mesclarProgresso = function (a, b) {
    const r = _mesclarRecomeco(a, b);
    r.recomeco = _maxPorChave(a && a.recomeco, b && b.recomeco);
    r.recomecoCancelado = _maxPorChave(a && a.recomecoCancelado, b && b.recomecoCancelado);
    return r;
};
const _migrarRecomeco = migrarProgresso;
migrarProgresso = function (d) {
    const x = _migrarRecomeco(d);
    /* o arquivo de segurança baixado antes de recomeçar desfaz aquele recomeço quando é carregado */
    if (d && d.recomecoDesfazer) x.recomecoCancelado = _maxPorChave(x.recomecoCancelado, d.recomecoDesfazer);
    return x;
};
const _normalizarRecomeco = normalizar;
normalizar = function (d) {
    const p = _normalizarRecomeco(d);
    p.recomeco = _maxPorChave(null, d && d.recomeco);
    p.recomecoCancelado = _maxPorChave(_maxPorChave(null, d && d.recomecoCancelado), d && d.recomecoDesfazer);
    return aplicarRecomeco(p);
};
if (typeof driveDadosParaNuvem === 'function') {
    const _nuvemRecomeco = driveDadosParaNuvem;
    driveDadosParaNuvem = function () {
        const o = JSON.parse(_nuvemRecomeco());
        o.recomeco = progress.recomeco || {}; o.recomecoCancelado = progress.recomecoCancelado || {};
        return JSON.stringify(o);
    };
}
if (typeof driveAssinatura === 'function') {
    const _assinRecomeco = driveAssinatura;
    driveAssinatura = function () { return _assinRecomeco() + JSON.stringify([progress.recomeco || {}, progress.recomecoCancelado || {}]); };
}

/* ---------- 2a. apagar cartões, com escolha e "Desfazer" ---------- */
const _irmaosDe = id => {
    const c = progress.cartoes[id];
    if (!c) return [id];
    return c.dir === 'cz' ? [id] : ['fv', 'vf'].map(d => `${_baseCartao(id)}|${d}`).filter(x => progress.cartoes[x]);
};
let _apagarPendente = null;           /* { ids: Set, grifos: Set, timer } - some da tela, mas só é gravado depois */
function _efetivarApagar() {
    const p = _apagarPendente;
    if (!p) return;
    _apagarPendente = null;
    clearTimeout(p.timer);
    const agora = new Date().toISOString();
    p.ids.forEach(id => { const c = progress.cartoes[id]; if (c) { c.apagado = agora; delete c.reativado; } });
    if (p.grifos.size) {
        progress.grifados = (progress.grifados || []).filter(g => !(g && p.grifos.has(g.id)));
        progress.grifosApagados = progress.grifosApagados || {};
        p.grifos.forEach(id => { progress.grifosApagados[id] = agora; });
        try { if (typeof aplicarGrifosDaQuestaoAtual === 'function') aplicarGrifosDaQuestaoAtual(); } catch {}
    }
    setDirty(true); salvarBackup();
    _fecharDesfazer();
}
window.addEventListener('pagehide', _efetivarApagar);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') _efetivarApagar(); });
const _listarCartoesSemPendentes = listarCartoes;
listarCartoes = function () {
    const l = _listarCartoesSemPendentes();
    return _apagarPendente ? l.filter(x => !_apagarPendente.ids.has(x.id)) : l;
};
function _atualizarTelasCartoes() {
    try { if (!document.getElementById('cartPainel').hidden) renderPainelCartoes(); } catch {}
    try { if (!cartEmSessao && !document.getElementById('cartListaArea').hidden) renderListaCartoes(); } catch {}
    try { atualizarContagemCartoes(); } catch {}
}
function _fecharDesfazer() { const t = document.getElementById('crivoDesfazer'); if (t) t.remove(); }
function _mostrarDesfazer(msg) {
    _fecharDesfazer();
    const t = document.createElement('div');
    t.id = 'crivoDesfazer'; t.className = 'crivo-desfazer'; t.setAttribute('role', 'status');
    t.innerHTML = `<span>${escapeHtml(msg)}</span><button type="button">Desfazer</button>`;
    t.querySelector('button').addEventListener('click', () => {
        if (_apagarPendente) { clearTimeout(_apagarPendente.timer); _apagarPendente = null; }
        _fecharDesfazer(); _atualizarTelasCartoes();
    });
    document.body.appendChild(t);
}
/* pergunta (só o cartão / cartão e grifos) e apaga. Um cartão: some na hora, com "Desfazer". Vários: só a pergunta. */
async function apagarCartoesComEscolha(ids) {
    _efetivarApagar();
    const todos = new Set();
    ids.forEach(id => _irmaosDe(id).forEach(x => todos.add(x)));
    if (!todos.size) return false;
    const pares = new Set([...todos].map(_baseCartao)).size;
    const grifos = new Set();
    todos.forEach(id => {
        const c = progress.cartoes[id]; if (!c) return;
        const lacuna = c.dir === 'cz' && id.split('|').length >= 6;      /* cloze com lacunas: só o grifo desta lacuna */
        grifosDoCartao(c).forEach(g => { if (!lacuna || id.endsWith('|' + g.id)) grifos.add(g.id); });
    });
    const um = pares === 1;
    const titulo = um ? 'Apagar este cartão?' : `Apagar ${pares} cartões?`;
    const corpo = `<p>${um ? 'O cartão' : 'Os cartões'} e o histórico de revisões ${um ? 'dele' : 'deles'} serão apagados`
        + ' (cartões de frente e verso, nos dois sentidos).</p>'
        + (grifos.size ? `<p>Você também pode apagar ${grifos.size === 1 ? 'o grifo' : `os ${grifos.size} grifos`} que ${grifos.size === 1 ? 'forma' : 'formam'} ${um ? 'o cartão' : 'esses cartões'}. `
            + 'Se os grifos ficarem, eles continuam marcados na questão, e o cartão só volta se você mudar o texto ou o número deles.</p>' : '');
    const v = await escolherOpcao(titulo, corpo, [
        { texto: 'Só ' + (um ? 'o cartão' : 'os cartões'), valor: 'cartao', classe: 'auth-btn home-btn-danger' },
        ...(grifos.size ? [{ texto: (um ? 'Cartão' : 'Cartões') + ' e grifos', valor: 'grifos', classe: 'auth-btn home-btn-danger' }] : []),
        { texto: 'Cancelar', valor: null },
    ]);
    if (!v) return false;
    _apagarPendente = { ids: todos, grifos: v === 'grifos' ? grifos : new Set(), timer: null };
    if (um) {
        _apagarPendente.timer = setTimeout(_efetivarApagar, 7000);
        _mostrarDesfazer(v === 'grifos' ? 'Cartão e grifos apagados.' : 'Cartão apagado.');
    } else _efetivarApagar();
    _atualizarTelasCartoes();
    return true;
}

/* ---------- 2b. menu do botão direito (e toque longo) ---------- */
function _fecharMenuCartao() { const m = document.getElementById('cartMenu'); if (m) m.remove(); }
function _abrirMenuCartao(x, y, itens) {
    _fecharMenuCartao();
    const m = document.createElement('div');
    m.id = 'cartMenu'; m.className = 'cart-menu'; m.setAttribute('role', 'menu'); m._aberto = Date.now();
    m.innerHTML = itens.map((it, i) => `<button type="button" role="menuitem" data-i="${i}" class="${it.perigo ? 'perigo' : ''}">${it.icone} ${escapeHtml(it.texto)}</button>`).join('');
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + 'px';
    m.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + 'px';
    m.addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (!b) return; _fecharMenuCartao(); itens[+b.dataset.i].acao(); });
    setTimeout(() => m.querySelector('button')?.focus(), 0);
}
document.addEventListener('pointerdown', e => { if (!e.target.closest || !e.target.closest('#cartMenu')) _fecharMenuCartao(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') _fecharMenuCartao(); });
window.addEventListener('scroll', () => { const m = document.getElementById('cartMenu'); if (m && Date.now() - (m._aberto || 0) > 400) _fecharMenuCartao(); }, true);
async function _abrirQuestaoDoCartao(id) {
    const c = progress.cartoes[id];
    if (!c) return;
    const ids = grifosDoCartao(c).map(g => g.id);
    await abrirQuestaoDoGabarito(c.prova, c.ano, c.questao);
    irParaGrifos(ids);
}
/* liga botão direito e toque longo (0,55 s) a um seletor dentro de uma área */
function _menuDeContexto(area, seletor, itensDe) {
    const abrir = (alvo, x, y) => { const it = itensDe(alvo); if (it.length) _abrirMenuCartao(x, y, it); };
    area.addEventListener('contextmenu', e => {
        const alvo = e.target.closest(seletor);
        if (!alvo) return;
        e.preventDefault(); abrir(alvo, e.clientX, e.clientY);
    });
    let t = null, x0 = 0, y0 = 0, alvoT = null;
    area.addEventListener('touchstart', e => {
        alvoT = e.target.closest(seletor);
        if (!alvoT || e.touches.length !== 1) return;
        x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
        t = setTimeout(() => { t = null; area._longo = Date.now(); abrir(alvoT, x0, y0); }, 550);
    }, { passive: true });
    const cancela = () => { if (t) { clearTimeout(t); t = null; } };
    area.addEventListener('touchmove', e => { if (t && (Math.abs(e.touches[0].clientX - x0) > 10 || Math.abs(e.touches[0].clientY - y0) > 10)) cancela(); }, { passive: true });
    area.addEventListener('touchend', cancela);
    /* depois de um toque longo, o clique que vem em seguida não abre o cartão */
    area.addEventListener('click', e => { if (area._longo && Date.now() - area._longo < 700) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}

/* lista do dia */
_menuDeContexto(document.getElementById('cartLista'), '.cartao-item', alvo => {
    const id = alvo.dataset.id;
    if (!progress.cartoes[id]) return [];
    return [
        { icone: '▶', texto: 'Revisar este cartão agora', acao: () => iniciarSessaoCartoes([id]) },
        { icone: '📄', texto: 'Abrir a questão', acao: () => _abrirQuestaoDoCartao(id) },
        { icone: '🗑️', texto: 'Apagar este cartão', perigo: true, acao: () => apagarCartoesComEscolha([id]) },
    ];
});
/* botão "Apagar os N cartões deste dia" */
(function () {
    const ini = document.getElementById('cartIniciarBtn');
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'cartApagarDiaBtn'; b.className = 'cart-apagar-dia'; b.hidden = true;
    ini.insertAdjacentElement('afterend', b);
    b.addEventListener('click', () => {
        const ids = listarCartoesDoDia(cartDiaSel).map(x => x.id);
        if (ids.length) apagarCartoesComEscolha(ids);
    });
    const _renderLista = renderListaCartoes;
    renderListaCartoes = function (...a) {
        const r = _renderLista(...a);
        const n = listarCartoesDoDia(cartDiaSel).length;
        b.hidden = !n;
        b.textContent = `🗑️ Apagar ${n === 1 ? 'o cartão' : `os ${n} cartões`} deste dia`;
        return r;
    };
})();

/* Painel: seleção, botão direito e "apagar todos os filtrados" */
const painelSelecao = new Set();
_menuDeContexto(document.getElementById('cartPainel'), '.cart-linha', alvo => {
    const id = alvo.dataset.id;
    if (!progress.cartoes[id]) return [];
    return [
        { icone: '📊', texto: 'Ver dados do cartão', acao: () => abrirDadosCartao(id) },
        { icone: '📄', texto: 'Abrir a questão', acao: () => _abrirQuestaoDoCartao(id) },
        { icone: '☑️', texto: painelSelecao.has(id) ? 'Desmarcar' : 'Marcar', acao: () => { painelSelecao.has(id) ? painelSelecao.delete(id) : painelSelecao.add(id); renderListaPainel(); } },
        { icone: '🗑️', texto: 'Apagar este cartão', perigo: true, acao: () => apagarCartoesComEscolha([id]) },
    ];
});
(function () {
    const _renderListaPainel = renderListaPainel;
    renderListaPainel = function (...a) {
        const r = _renderListaPainel(...a);
        const box = document.getElementById('cartListaPainel');
        if (!box) return r;
        const linhas = [...box.querySelectorAll('tr.cart-linha')];
        const visiveis = new Set(linhas.map(l => l.dataset.id));
        [...painelSelecao].forEach(id => { if (!progress.cartoes[id] || cartaoApagado(progress.cartoes[id])) painelSelecao.delete(id); });
        const thead = box.querySelector('table.cart-lista thead tr');
        if (thead) {
            const todosMarcados = linhas.length && linhas.every(l => painelSelecao.has(l.dataset.id));
            thead.insertAdjacentHTML('afterbegin', `<th class="cart-sel"><input type="checkbox" id="cpSelTodos" aria-label="Marcar todos os cartões da lista" ${todosMarcados ? 'checked' : ''}></th>`);
        }
        linhas.forEach(l => l.insertAdjacentHTML('afterbegin', `<td class="cart-sel"><input type="checkbox" class="cp-sel" aria-label="Marcar este cartão" ${painelSelecao.has(l.dataset.id) ? 'checked' : ''}></td>`));
        const nota = box.querySelector('.desemp-nota');
        if (nota) nota.textContent = nota.textContent.replace('Toque num cartão para ver os dados dele;', 'Toque num cartão para ver os dados dele; botão direito (ou toque longo) para mais opções;');
        const n = painelSelecao.size;
        const barra = `<div class="cart-sel-barra" ${n ? '' : 'hidden'}><span><b>${n} ${n === 1 ? 'selecionado' : 'selecionados'}</b></span>`
            + '<span><button type="button" id="cpSelLimpar" class="aparencia-btn">Limpar seleção</button> '
            + `<button type="button" id="cpSelApagar" class="aparencia-btn perigo">🗑️ Apagar selecionados (${n})</button></span></div>`;
        const wrap = box.querySelector('.cart-tabela-wrap');
        if (wrap) {
            wrap.insertAdjacentHTML('beforebegin', barra);
            if (linhas.length) wrap.insertAdjacentHTML('afterend', `<div class="cart-apagar-filtrados"><button type="button" id="cpApagarFiltrados" class="aparencia-btn perigo">🗑️ Apagar ${linhas.length === 1 ? 'o cartão filtrado' : `todos os ${linhas.length} cartões filtrados`}</button></div>`);
        }
        box._visiveis = visiveis;
        return r;
    };
    const painel = document.getElementById('cartPainel');
    /* clique na caixa de marcar não abre os dados do cartão */
    painel.addEventListener('click', e => {
        const cb = e.target.closest('.cp-sel, #cpSelTodos, td.cart-sel, th.cart-sel');
        if (!cb) return;
        e.stopImmediatePropagation();
        if (e.target.tagName !== 'INPUT') { const inp = cb.querySelector('input'); if (inp) { inp.checked = !inp.checked; inp.dispatchEvent(new Event('change', { bubbles: true })); } }
    }, true);
    painel.addEventListener('change', e => {
        const box = document.getElementById('cartListaPainel');
        if (e.target.id === 'cpSelTodos') {
            [...(box._visiveis || [])].forEach(id => e.target.checked ? painelSelecao.add(id) : painelSelecao.delete(id));
            renderListaPainel();
        } else if (e.target.classList.contains('cp-sel')) {
            const id = e.target.closest('tr').dataset.id;
            e.target.checked ? painelSelecao.add(id) : painelSelecao.delete(id);
            renderListaPainel();
        }
    });
    painel.addEventListener('click', async e => {
        if (e.target.closest('#cpSelLimpar')) { painelSelecao.clear(); renderListaPainel(); return; }
        if (e.target.closest('#cpSelApagar')) { if (await apagarCartoesComEscolha([...painelSelecao])) painelSelecao.clear(); _atualizarTelasCartoes(); return; }
        if (e.target.closest('#cpApagarFiltrados')) {
            const box = document.getElementById('cartListaPainel');
            if (await apagarCartoesComEscolha([...(box._visiveis || [])])) painelSelecao.clear();
            _atualizarTelasCartoes();
        }
    });
})();

/* ---------- 3b. "Recomeçar do zero", no fim de Desempenho ---------- */
function _contagensRecomeco() {
    const cartoesVivos = Object.values(progress.cartoes || {}).filter(c => c && !cartaoApagado(c));
    return {
        questoes: (progress.registro || []).filter(e => e && e.acao === 'confirmou').length,
        revisoes: (progress.avaliacoes || []).length,
        historico: cartoesVivos.reduce((s, c) => s + (c.revisoes || []).length, 0),
        cartoes: [(progress.grifados || []).length, cartoesVivos.length],
        simulados: (progress.simulados || []).length,
        plano: progress.plano || progress.metaDiaria ? 1 : 0,
    };
}
function _detalheRecomeco(k, n) {
    const pl = (q, s, p) => `${q} ${q === 1 ? s : p}`;
    return {
        questoes: pl(n, 'resposta', 'respostas'), revisoes: pl(n, 'classificação', 'classificações'),
        historico: pl(n, 'revisão de cartão', 'revisões de cartões'),
        cartoes: `${pl(n[0], 'grifo', 'grifos')} e ${pl(n[1], 'cartão', 'cartões')}`,
        simulados: pl(n, 'simulado', 'simulados'), plano: n ? 'plano salvo' : 'nenhum plano salvo',
    }[k];
}
function htmlRecomecar() {
    const n = _contagensRecomeco();
    return '<section class="desemp-bloco recomecar"><h2>🔄 Recomeçar do zero</h2>'
        + '<p class="desemp-nota">Escolha o que apagar. Vale para este aparelho e para todos os aparelhos ligados ao seu Google Drive.</p>'
        + ITENS_RECOMECO.map(([k, rot, desc]) => `<label class="recomecar-item"><input type="checkbox" data-recomecar="${k}">`
            + `<span><b>${rot}</b><small>${desc ? desc + ' · ' : ''}${_detalheRecomeco(k, n[k])}</small></span></label>`).join('')
        + '<div class="recomecar-acoes"><button type="button" id="recomecarBtn" class="aparencia-btn perigo">Recomeçar do zero…</button></div></section>';
}
const _renderDesempenhoRecomeco = renderDesempenho;
renderDesempenho = function (...a) {
    const r = _renderDesempenhoRecomeco(...a);
    const el = document.getElementById('painelDesempenho');
    if (el && !el.querySelector('.recomecar')) el.insertAdjacentHTML('beforeend', htmlRecomecar());
    return r;
};
function _baixarCopiaAntesDeRecomecar(desfazer) {
    const o = JSON.parse(driveDadosParaNuvem());
    o.recomecoDesfazer = desfazer;
    const d = new Date(), p2 = x => String(x).padStart(2, '0');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(o, null, 2)], { type: 'application/json' }));
    a.download = `Progresso_CRIVO_antes_de_recomecar_${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}h${p2(d.getMinutes())}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return a.download;
}
function _confirmarRecomeco(nomes) {
    return new Promise(res => {
        const ov = document.createElement('div');
        ov.className = 'modal-overlay';
        ov.innerHTML = '<div class="modal recomecar-modal" role="dialog" aria-modal="true" aria-labelledby="recTit"><h3 id="recTit">Apagar e recomeçar?</h3>'
            + `<p>Vai ser apagado: <b>${nomes.map(escapeHtml).join(', ')}</b>.</p>`
            + '<p>Antes, o CRIVO baixa um arquivo de segurança com tudo o que você tem hoje. Para desfazer, carregue esse arquivo em "Carregar arquivo de progresso", na tela inicial.</p>'
            + '<label for="recConf">Para confirmar, digite <b>APAGAR</b>:</label><input id="recConf" type="text" autocomplete="off" placeholder="APAGAR">'
            + '<p class="recomecar-erro" id="recErro" hidden>Digite APAGAR, em letras maiúsculas, para confirmar.</p>'
            + '<div class="escolha-botoes"><button type="button" class="aparencia-btn" data-v="0">Cancelar</button>'
            + '<button type="button" class="auth-btn home-btn-danger" data-v="1">Baixar cópia e apagar</button></div></div>';
        const fim = v => { ov.remove(); document.removeEventListener('keydown', esc, true); res(v); };
        const esc = e => { if (e.key === 'Escape') { e.preventDefault(); fim(false); } };
        const inp = ov.querySelector('#recConf'), erro = ov.querySelector('#recErro');
        inp.addEventListener('input', () => { erro.hidden = true; });
        const ok = () => { if (inp.value.trim() !== 'APAGAR') { erro.hidden = false; inp.focus(); return; } fim(true); };
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
        ov.addEventListener('click', e => {
            if (e.target === ov) return fim(false);
            const b = e.target.closest('button[data-v]');
            if (b) b.dataset.v === '1' ? ok() : fim(false);
        });
        document.addEventListener('keydown', esc, true);
        document.body.appendChild(ov);
        setTimeout(() => inp.focus(), 30);
    });
}
document.getElementById('painelDesempenho').addEventListener('click', async e => {
    if (!e.target.closest('#recomecarBtn')) return;
    const el = document.getElementById('painelDesempenho');
    const marcados = [...el.querySelectorAll('[data-recomecar]:checked')].map(c => c.dataset.recomecar);
    if (!marcados.length) { avisoGrifo('Marque o que você quer apagar.'); return; }
    const nomes = ITENS_RECOMECO.filter(([k]) => marcados.includes(k)).map(([, r]) => r.toLowerCase());
    if (!(await _confirmarRecomeco(nomes))) return;
    _efetivarApagar();
    const agora = new Date().toISOString();
    const desfazer = Object.fromEntries(marcados.map(k => [k, agora]));
    _baixarCopiaAntesDeRecomecar(desfazer);
    progress.recomeco = _maxPorChave(progress.recomeco, desfazer);
    aplicarRecomeco(progress);
    setDirty(true); salvarBackup();
    try { if (typeof driveAtivo !== 'undefined' && driveAtivo) await sincronizarDrive(false).catch(() => {}); } catch {}
    avisoGrifo('Pronto: o progresso escolhido foi apagado. A página vai recarregar.');
    setTimeout(() => location.reload(), 1500);
});
