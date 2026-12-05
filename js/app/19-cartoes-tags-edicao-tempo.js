/* ============================================================
   CARTÕES: TAGS, EDIÇÃO DO TEXTO E CRONÔMETRO
   Tags (como no Anki): cada cartão tem tags; "::" faz hierarquia (Pediatria::Cardio::CIV) e filtrar por
   "Pediatria" também pega "Pediatria::Cardio". Um cartão novo já vem com tags automáticas (banca::edição e
   disciplina::tema), mais as tags escritas nos grifos dele; tudo pode ser editado. As tags filtram a revisão
   do dia, o painel, a exportação para o Anki (as tags vão junto no arquivo) e os números dos cartões no
   Desempenho. Guardadas no cartão (c.tags, c.tagsEm) e somadas entre aparelhos (vale a mudança mais recente).
   Edição: frente e verso (ou o texto do cloze) podem ser reescritos, com negrito, itálico e listas. O texto
   editado vale só no cartão (c.editado); o cartão continua ligado à questão e ao grifo ("Abrir a questão"),
   e "Restaurar o texto do grifo" desfaz a edição.
   Cronômetro: desativado, limite por cartão ou tempo total da sessão. Quando o tempo acaba, sempre avisa;
   no limite por cartão, pode também mostrar a resposta sozinho (opção). Fica neste aparelho (uiPrefs).
   ============================================================ */

/* ---------- tags ---------- */
const _tagLimpa = t => String(t || '').trim().replace(/\s+/g, '_').replace(/:{3,}/g, '::').replace(/^:+|:+$/g, '');
function lerTags(txt) { return [...new Set(String(txt || '').split(/[\s,;]+/).map(_tagLimpa).filter(Boolean))]; }
function tagsAutomaticas(c) {
    const d = disciplinaDe(c.prova, c.ano, c.questao), t = temaDe(c.prova, c.ano, c.questao);
    return [`${c.prova}::${c.ano}`, d ? (t ? `${d}::${t}` : d) : ''].map(_tagLimpa).filter(Boolean);
}
function _grifosDoNumero(c) {
    return (progress.grifados || []).filter(g => g && g.prova === c.prova && String(g.ano) === String(c.ano)
        && String(g.questao) === String(c.questao) && String(g.numero) === String(c.numero));
}
/* tags do cartão: as editadas; sem edição, as automáticas mais as escritas nos grifos dele */
function tagsDoCartao(c) {
    if (!c) return [];
    if (Array.isArray(c.tags)) return c.tags.slice();
    return [...new Set([...tagsAutomaticas(c), ..._grifosDoNumero(c).flatMap(g => Array.isArray(g.tags) ? g.tags : [])])];
}
function passaTag(c, filtro) {
    if (!filtro) return true;
    const f = filtro.toLowerCase();
    return tagsDoCartao(c).some(t => { t = t.toLowerCase(); return t === f || t.startsWith(f + '::'); });
}
/* todas as tags (e os níveis acima delas, para filtrar por "Pediatria" quando há "Pediatria::Cardio") */
function todasAsTags(cartoes) {
    const s = new Set();
    cartoes.forEach(c => tagsDoCartao(c).forEach(t => { const p = t.split('::'); for (let i = 1; i <= p.length; i++) s.add(p.slice(0, i).join('::')); }));
    return [...s].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}
const _irmaosDoCartao = id => {
    const c = progress.cartoes[id];
    return c && c.dir !== 'cz' ? ['fv', 'vf'].map(d => `${_baseCartao(id)}|${d}`).filter(x => progress.cartoes[x]) : [id];
};
function gravarTags(id, tags) {
    const em = new Date().toISOString();
    _irmaosDoCartao(id).forEach(x => { progress.cartoes[x].tags = tags.slice(); progress.cartoes[x].tagsEm = em; });
    setDirty(true); salvarBackup();
}
const _cartoesAtivos = () => Object.values(progress.cartoes || {}).filter(c => c && !cartaoApagado(c));
const _opcoesTag = (sel, rot) => `<option value="">${rot}</option>` + todasAsTags(_cartoesAtivos())
    .map(t => `<option value="${escapeHtml(t)}" ${t === sel ? 'selected' : ''}>${escapeHtml(t.replace(/::/g, ' › ').replace(/_/g, ' '))}</option>`).join('');

/* filtro de tag da tela dos cartões (revisão do dia e painel) */
let cartTagFiltro = '';
const cartTopo = document.querySelector('#cartoesScreen .cart-topo');
cartTopo.insertAdjacentHTML('beforeend', '<label class="cart-tag-rotulo" id="cartTagRotulo" for="cartTagFiltro">Filtrar por tag:'
    + '<select id="cartTagFiltro" class="cart-tag-filtro"></select></label>');
const cartTagSel = document.getElementById('cartTagFiltro');
function preencherFiltroTag() { cartTagSel.innerHTML = _opcoesTag(cartTagFiltro, 'Todas as tags'); document.getElementById('cartTagRotulo').hidden = !_cartoesAtivos().length; }
cartTagSel.addEventListener('change', () => {
    cartTagFiltro = cartTagSel.value;
    if (!document.getElementById('cartPainel').hidden) renderPainelCartoes(); else if (!cartEmSessao) renderListaCartoes();
});
const _listarCartoesDoDiaTag = listarCartoesDoDia;
listarCartoesDoDia = function (dia) { return _listarCartoesDoDiaTag(dia).filter(x => passaTag(x.c, cartTagFiltro)); };
const _abrirTelaCartoesTag = abrirTelaCartoes;
abrirTelaCartoes = async function (...a) { const r = await _abrirTelaCartoesTag(...a); preencherFiltroTag(); return r; };
const _renderListaCartoesTag = renderListaCartoes;
renderListaCartoes = function (...a) {
    _renderListaCartoesTag(...a);
    if (cartTagFiltro) {
        const r = document.getElementById('cartResumo');
        r.textContent = (r.textContent ? r.textContent + ' ' : '') + `Só os cartões com a tag “${cartTagFiltro.replace(/::/g, ' › ').replace(/_/g, ' ')}”.`;
    }
};

/* exportação: filtro por tag (as tags vão no arquivo do Anki) */
document.getElementById('cartExpTema').insertAdjacentHTML('afterend', '<select id="cartExpTag" aria-label="Tag"></select>');
const _preencherFiltrosExportacaoTag = preencherFiltrosExportacao;
preencherFiltrosExportacao = function () {
    _preencherFiltrosExportacaoTag();
    const el = document.getElementById('cartExpTag'), v = el.value;
    el.innerHTML = _opcoesTag(v, 'Todas as tags');
};

/* Desempenho: filtro de tag dos números dos cartões (as estatísticas das questões não mudam) */
let desempTagCartoes = '';
const _dadosDosCartoesBase = dadosDosCartoes;
function _dadosDesempCartoes() { return _dadosDosCartoesBase().filter(x => passaTag(x.c, desempTagCartoes)); }
const _blocoCartoesDesempenhoTag = blocoCartoesDesempenho;
blocoCartoesDesempenho = function () {
    const orig = dadosDosCartoes;
    dadosDosCartoes = _dadosDesempCartoes;
    try { return _blocoCartoesDesempenhoTag() .replace('<h2>🃏 Cartões</h2>', '<h2>🃏 Cartões</h2>' + (_cartoesAtivos().length
        ? `<select id="desempTagCartoes" class="cart-tag-filtro" aria-label="Filtrar os números dos cartões por tag">${_opcoesTag(desempTagCartoes, '🏷️ Todas as tags')}</select>` : '')); }
    finally { dadosDosCartoes = orig; }
};
const _cartoesPorGrupoTag = cartoesPorGrupo;
cartoesPorGrupo = function () {
    const orig = dadosDosCartoes;
    dadosDosCartoes = _dadosDesempCartoes;
    try { return _cartoesPorGrupoTag(); } finally { dadosDosCartoes = orig; }
};
const _contagemPorDiaTag = _contagemPorDia;
_contagemPorDia = function (tipo) {
    if (tipo !== 'c' || !desempTagCartoes) return _contagemPorDiaTag(tipo);
    const m = new Map();
    _cartoesAtivos().filter(c => passaTag(c, desempTagCartoes)).forEach(c => (c.revisoes || []).forEach(v => { const d = isoDoDia(+new Date(v.data)); m.set(d, (m.get(d) || 0) + 1); }));
    return m;
};
document.getElementById('painelDesempenho').addEventListener('change', e => {
    if (e.target.id !== 'desempTagCartoes') return;
    desempTagCartoes = e.target.value;
    renderDesempenho();
});

/* ---------- edição do texto do cartão ---------- */
const _PERMITIDAS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI', 'BR', 'DIV', 'P', 'MARK']);
/* só a formatação simples passa (o resto vira texto); <mark data-l="alvo|outro"> marca as lacunas do cloze */
function limparHtmlCartao(html) {
    const t = document.createElement('template');
    t.innerHTML = String(html || '');
    const visitar = no => {
        [...no.childNodes].forEach(n => {
            if (n.nodeType === 3) return;
            if (n.nodeType !== 1) { n.remove(); return; }
            visitar(n);
            if (!_PERMITIDAS.has(n.tagName)) { n.replaceWith(...n.childNodes); return; }
            const l = n.tagName === 'MARK' ? n.getAttribute('data-l') : null;
            [...n.attributes].forEach(a => n.removeAttribute(a.name));
            if (n.tagName === 'MARK') n.setAttribute('data-l', l === 'outro' ? 'outro' : 'alvo');
        });
    };
    visitar(t.content);
    return t.innerHTML.replace(/(<br>\s*)+$/i, '').trim();
}
const _textoDeHtml = html => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent.replace(/\s+/g, ' ').trim(); };
/* cloze editado: a lacuna escondida ("[...]") ou revelada; as outras lacunas, destacadas de leve */
function clozeEditadoHtml(c, revelar) {
    const k = _corDoNumero(c.numero), t = document.createElement('template');
    t.innerHTML = limparHtmlCartao(c.editado.texto);
    t.content.querySelectorAll('mark').forEach(m => {
        const s = document.createElement(m.dataset.l === 'alvo' && revelar ? 'b' : 'span');
        if (m.dataset.l === 'alvo') {
            if (revelar) { s.className = 'cloze-alvo'; s.style.background = `hsl(${k.h},${k.s}%,62%)`; s.innerHTML = m.innerHTML; }
            else { s.className = 'cloze-lacuna'; s.style.cssText = `border-color:hsl(${k.h},${k.s}%,40%);background:hsl(${k.h},${k.s}%,80%)`; s.textContent = '[...]'; }
        } else { s.className = 'cloze-outro'; s.style.background = `hsl(${k.h},${k.s}%,90%)`; s.innerHTML = m.innerHTML; }
        m.replaceWith(s);
    });
    return `<span class="cloze-frase" style="background:hsl(${k.h},${k.s}%,93%)">${t.innerHTML}</span>`;
}
/* texto do cloze (das frases) como HTML editável, com as lacunas marcadas */
function _clozeParaHtml(c) {
    return (c.frases || []).map(f => {
        let o = '', p = 0;
        (f.marcas || []).forEach(m => { o += escapeHtml(f.texto.slice(p, m.ini)) + `<mark data-l="${m.alvo ? 'alvo' : 'outro'}">${escapeHtml(f.texto.slice(m.ini, m.fim))}</mark>`; p = m.fim; });
        return o + escapeHtml(f.texto.slice(p));
    }).join(' ');
}
const _renderCartaoEd = renderCartao;
renderCartao = function () {
    _renderCartaoEd();
    const id = cartFila[0], c = id && progress.cartoes[id];
    if (!c) return;
    const ed = c.editado;
    if (ed && c.dir === 'cz' && ed.texto) document.getElementById('cartFrente').innerHTML = clozeEditadoHtml(c, cartMostrando);
    else if (ed && c.dir !== 'cz' && (ed.frente != null || ed.verso != null)) {
        const [a, b] = c.dir === 'vf' ? [ed.verso, ed.frente] : [ed.frente, ed.verso];
        document.getElementById('cartFrente').innerHTML = limparHtmlCartao(a);
        document.getElementById('cartVerso').innerHTML = limparHtmlCartao(b);
    }
    const t = tagsDoCartao(c);
    const box = document.getElementById('cartTags');
    box.innerHTML = (t.length ? `<span>🏷️ ${t.map(x => escapeHtml(x.replace(/::/g, ' › ').replace(/_/g, ' '))).join(' · ')}</span>` : '') + (ed ? '<span class="editado">✏️ texto editado</span>' : '');
    iniciarTempoCartao();
};
document.getElementById('cartao').insertAdjacentHTML('beforeend', '<div class="cart-tags" id="cartTags"></div>');
document.getElementById('cartInfoBtn').insertAdjacentHTML('beforebegin', '<button type="button" class="cart-acao" id="cartEditarBtn" title="Editar o texto e as tags do cartão"><span aria-hidden="true">✏️</span>Editar</button>');

function abrirEdicaoCartao(id) {
    const c = progress.cartoes[id];
    if (!c) return;
    const cz = c.dir === 'cz', ed = c.editado || {};
    const barra = '<div class="ed-barra" role="toolbar" aria-label="Formatação">'
        + '<button type="button" data-cmd="bold" title="Negrito"><b>N</b></button><button type="button" data-cmd="italic" title="Itálico"><i>I</i></button>'
        + '<button type="button" data-cmd="insertUnorderedList" title="Lista">• lista</button><button type="button" data-cmd="insertOrderedList" title="Lista numerada">1. lista</button></div>';
    const campo = (nome, rot, html) => `<label class="ed-rot">${rot}</label>${barra}<div class="ed-campo" contenteditable="true" data-campo="${nome}">${html}</div>`;
    const frente = ed.frente != null ? limparHtmlCartao(ed.frente) : (c.frente || []).map(escapeHtml).join('<br><br>');
    const verso = ed.verso != null ? limparHtmlCartao(ed.verso) : (c.verso || []).map(escapeHtml).join('<br><br>');
    const ov = document.createElement('div');
    ov.className = 'modal-overlay'; ov.id = 'cartEdOverlay';
    ov.innerHTML = '<div class="modal cart-ed" role="dialog" aria-modal="true" aria-labelledby="cartEdTit">'
        + `<h3 id="cartEdTit">✏️ Editar cartão</h3><p class="desemp-nota">${_rotuloCartao(c)}</p>`
        + (cz ? campo('texto', 'Texto do cloze (o trecho destacado em amarelo forte é a lacuna; não apague o destaque)', ed.texto ? limparHtmlCartao(ed.texto) : _clozeParaHtml(c))
              : campo('frente', 'Frente', frente) + campo('verso', 'Verso', verso))
        + `<label class="ed-rot" for="cartEdTags">Tags (separadas por espaço; use :: para níveis, ex.: Pediatria::Cardio)</label>`
        + `<input type="text" id="cartEdTags" class="ed-tags" value="${escapeHtml(tagsDoCartao(c).join(' '))}">`
        + '<p class="desemp-nota">O texto editado vale só neste cartão; o grifo e o vínculo com a questão continuam.</p>'
        + '<div class="escolha-botoes">'
        + (c.editado ? '<button type="button" class="aparencia-btn" data-acao="restaurar">↩️ Restaurar o texto do grifo</button>' : '')
        + '<button type="button" class="aparencia-btn" data-acao="cancelar">Cancelar</button>'
        + '<button type="button" class="auth-btn home-btn-review" data-acao="salvar">Salvar</button></div></div>';
    const fechar = () => { ov.remove(); document.removeEventListener('keydown', esc, true); };
    const esc = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(); } };
    ov.addEventListener('mousedown', e => { if (e.target.closest('.ed-barra button')) e.preventDefault(); });
    ov.addEventListener('click', e => {
        if (e.target === ov) return fechar();
        const fb = e.target.closest('.ed-barra button');
        if (fb) { document.execCommand(fb.dataset.cmd); return; }
        const b = e.target.closest('button[data-acao]');
        if (!b) return;
        const em = new Date().toISOString();
        if (b.dataset.acao === 'salvar') {
            let novo;
            if (cz) {
                const html = limparHtmlCartao(ov.querySelector('[data-campo="texto"]').innerHTML);
                if (!/<mark data-l="alvo">/.test(html)) { alert('O texto do cloze precisa manter o trecho destacado da lacuna.'); return; }
                novo = { texto: html };
            } else novo = { frente: limparHtmlCartao(ov.querySelector('[data-campo="frente"]').innerHTML), verso: limparHtmlCartao(ov.querySelector('[data-campo="verso"]').innerHTML) };
            if (!cz && (!_textoDeHtml(novo.frente) || !_textoDeHtml(novo.verso))) { alert('A frente e o verso não podem ficar vazios.'); return; }
            _irmaosDoCartao(id).forEach(x => { progress.cartoes[x].editado = novo; progress.cartoes[x].editadoEm = em; });
            gravarTags(id, lerTags(ov.querySelector('#cartEdTags').value));
        } else if (b.dataset.acao === 'restaurar') {
            if (!confirm('Voltar ao texto dos grifos? A edição deste cartão será descartada.')) return;
            _irmaosDoCartao(id).forEach(x => { progress.cartoes[x].editado = null; progress.cartoes[x].editadoEm = em; });
            setDirty(true); salvarBackup();
        }
        fechar();
        if (cartFila[0] === id) renderCartao();
    });
    document.addEventListener('keydown', esc, true);
    document.body.appendChild(ov);
    setTimeout(() => ov.querySelector('.ed-campo')?.focus(), 30);
}
document.getElementById('cartEditarBtn').addEventListener('click', () => { if (cartFila[0]) abrirEdicaoCartao(cartFila[0]); });

/* Anki: texto editado e tags do cartão */
const _linhasAnkiBase = linhasAnki;
linhasAnki = function (cartoes) {
    const linhas = _linhasAnkiBase(cartoes), cab = linhas.length - cartoes.length;
    cartoes.forEach((c, i) => {
        const col = linhas[cab + i].split('\t');
        col[2] = tagsDoCartao(c).join(' ');
        if (c.editado && c.dir === 'cz' && c.editado.texto) {
            const t = document.createElement('template'); t.innerHTML = limparHtmlCartao(c.editado.texto);
            t.content.querySelectorAll('mark').forEach(m => { if (m.dataset.l === 'alvo') { m.before('{{c1::'); m.after('}}'); } m.replaceWith(...m.childNodes); });
            col[0] = t.innerHTML.replace(/[\t\n]/g, ' ');
        } else if (c.editado && c.dir !== 'cz') {
            if (c.editado.frente != null) col[0] = limparHtmlCartao(c.editado.frente).replace(/[\t\n]/g, ' ');
            if (c.editado.verso != null) col[1] = limparHtmlCartao(c.editado.verso).replace(/[\t\n]/g, ' ');
        }
        linhas[cab + i] = col.join('\t');
    });
    return linhas;
};

/* ---------- tags no editor do grifo ---------- */
const _abrirEditorGrifoTag = abrirEditorGrifo;
abrirEditorGrifo = function (spanEl) {
    _abrirEditorGrifoTag(spanEl);
    const doc = docDaQuestao(), box = doc && doc.getElementById('crivoEditor');
    const h = (progress.grifados || []).find(g => g.id === spanEl.dataset.grifoId);
    if (!box || !h) return;
    const linha = doc.createElement('div');
    linha.style.cssText = 'padding:6px 10px 9px;border-top:1px solid #ddd;display:flex;align-items:center;gap:6px;';
    linha.innerHTML = '<b title="Tags do cartão deste grifo (separadas por espaço; :: para níveis)">🏷️</b>'
        + '<input type="text" id="crivoTags" placeholder="tags do cartão (ex.: Cardio::CIV)" style="flex:1;min-width:0;padding:6px;border:1px solid #bbb;border-radius:6px;font-size:14px;">';
    box.appendChild(linha);
    const inp = linha.querySelector('#crivoTags');
    inp.value = (Array.isArray(h.tags) ? h.tags : []).join(' ');
    inp.addEventListener('change', () => { h.tags = lerTags(inp.value); h.atualizado = new Date().toISOString(); setDirty(true); salvarBackup(); });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
    /* ordem inversa: ao dar número ao grifo de fora (frente ou cloze), os de dentro ainda sem número viram
       o verso (ou as lacunas) do mesmo cartão */
    const propagar = () => {
        if (!h.numero || (h.lado !== 'frente' && h.lado !== 'cloze')) return;
        let mudou = false;
        (progress.grifados || []).filter(g => g.dentroDe === h.id && !g.numero).forEach(g => {
            g.numero = h.numero; g.lado = h.lado === 'cloze' ? 'cloze' : 'verso'; g.atualizado = new Date().toISOString(); mudou = true;
        });
        if (mudou) { atualizarCorGrifos(); setDirty(true); salvarBackup(); }
    };
    box.addEventListener('change', () => setTimeout(propagar, 0));
    box.addEventListener('input', () => setTimeout(propagar, 0));
    const r = box.getBoundingClientRect(), win = doc.defaultView;
    if (r.bottom > win.innerHeight) box.style.top = Math.max(win.scrollY + 8, parseFloat(box.style.top) - (r.bottom - win.innerHeight) - 8) + 'px';
};

/* ---------- ocultar partes do cabeçalho do cartão ---------- */
/* O 👁 abre a lista das partes (disciplina, tema, assunto, origem); a escolha vale para todos os cartões, fica
   neste aparelho e vai para o Drive junto com a letra e os ícones (progress.preferencias). */
const PARTES_CAB = [['disciplina', 'Disciplina'], ['tema', 'Tema'], ['assunto', 'Assunto da questão'], ['origem', 'Banca, edição, questão e nº do cartão']];
if (!uiPrefs.cabecalhoOculto || typeof uiPrefs.cabecalhoOculto !== 'object') uiPrefs.cabecalhoOculto = {};
const cartOrigemEl = document.getElementById('cartOrigem');
cartOrigemEl.insertAdjacentHTML('beforebegin', '<div class="cart-cab-ctrl" id="cartCabCtrl">'
    + '<button type="button" class="cart-cab-olho" id="cartCabBtn" aria-haspopup="true" aria-expanded="false" title="Mostrar ou ocultar partes do cabeçalho">👁</button>'
    + '<div class="cart-cab-menu" id="cartCabMenu" hidden><b>Mostrar no cabeçalho</b>'
    + PARTES_CAB.map(([k, r]) => `<label><input type="checkbox" data-parte="${k}"> ${r}</label>`).join('') + '</div></div>');
function aplicarCabecalhoOculto() {
    const oc = uiPrefs.cabecalhoOculto || {};
    PARTES_CAB.forEach(([k]) => {
        cartOrigemEl.classList.toggle('oc-' + k, !!oc[k]);
        const cb = document.querySelector(`#cartCabMenu input[data-parte="${k}"]`); if (cb) cb.checked = !oc[k];
    });
    document.getElementById('cartCabBtn').classList.toggle('algo-oculto', PARTES_CAB.some(([k]) => oc[k]));
}
document.getElementById('cartCabBtn').addEventListener('click', e => {
    const m = document.getElementById('cartCabMenu'); m.hidden = !m.hidden; e.currentTarget.setAttribute('aria-expanded', String(!m.hidden));
});
document.getElementById('cartCabMenu').addEventListener('change', e => {
    const k = e.target.dataset.parte; if (!k) return;
    uiPrefs.cabecalhoOculto = Object.assign({}, uiPrefs.cabecalhoOculto, { [k]: !e.target.checked });
    salvarUi(); guardarPrefsNoProgresso(); aplicarCabecalhoOculto();
});
document.addEventListener('click', e => {
    const m = document.getElementById('cartCabMenu');
    if (!m.hidden && !e.target.closest('#cartCabCtrl')) { m.hidden = true; document.getElementById('cartCabBtn').setAttribute('aria-expanded', 'false'); }
});
const _aplicarPrefsDoProgressoCab = aplicarPrefsDoProgresso;
aplicarPrefsDoProgresso = function (...a) { const r = _aplicarPrefsDoProgressoCab(...a); aplicarCabecalhoOculto(); return r; };
aplicarCabecalhoOculto();

/* "ℹ️ Contexto": abre e fecha disciplina, tema, assunto e origem; fica aberto nos próximos cartões até fechar */
function aplicarContexto() {
    const aberto = !!uiPrefs.cartCtxAberto;
    document.getElementById('cartCtx').hidden = !aberto;
    const b = document.getElementById('cartCtxBtn');
    b.setAttribute('aria-expanded', String(aberto)); b.classList.toggle('aberto', aberto);
}
document.getElementById('cartCtxBtn').addEventListener('click', () => {
    uiPrefs.cartCtxAberto = !uiPrefs.cartCtxAberto; salvarUi(); guardarPrefsNoProgresso(); aplicarContexto();
});
{
    const _apl = aplicarPrefsDoProgresso;
    aplicarPrefsDoProgresso = function (...a) { const r = _apl(...a); aplicarContexto(); return r; };
}
aplicarContexto();

/* ---------- cronômetro dos cartões ---------- */
const _cartTempoPadrao = { modo: 'off', seg: 30, min: 20, auto: false };
uiPrefs.cartTempo = Object.assign({}, _cartTempoPadrao);
try { const v = JSON.parse(localStorage.getItem(UI_KEY)); if (v && v.cartTempo) Object.assign(uiPrefs.cartTempo, v.cartTempo); } catch {}
if (!['off', 'cartao', 'total'].includes(uiPrefs.cartTempo.modo)) uiPrefs.cartTempo.modo = 'off';
document.getElementById('cartBarraTempo').insertAdjacentHTML('beforeend',
    '<div class="cart-tempo" id="cartTempo"><span class="cart-tempo-relogio" id="cartTempoRelogio" aria-live="off"></span>'
    + '<button type="button" class="cart-engrenagem" id="cartTempoBtn" aria-haspopup="true" aria-expanded="false">⏱️</button>'
    + '<div class="cart-tempo-menu" id="cartTempoMenu" hidden><b>Cronômetro dos cartões</b>'
    + '<label><input type="radio" name="cartTempoModo" value="off"> <span>Desativado</span></label>'
    + '<label><input type="radio" name="cartTempoModo" value="cartao"> <span>Limite por cartão: <span class="cart-tempo-num"><input type="number" id="cartTempoSeg" min="5" max="600" step="5"> s</span></span></label>'
    + '<label><input type="radio" name="cartTempoModo" value="total"> <span>Tempo total da sessão: <span class="cart-tempo-num"><input type="number" id="cartTempoMin" min="1" max="300"> min</span></span></label>'
    + '<hr><label><input type="checkbox" id="cartTempoAuto"> <span>Mostrar a resposta sozinho quando o tempo do cartão acabar</span></label>'
    + '</div></div>');
let _cartTempoIni = 0, _cartSessaoIni = 0, _cartAvisouCartao = false, _cartAvisouTotal = false, _cartTempoTimer = null;
const _fmtMS = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function _rotuloCartTempo() {
    const t = uiPrefs.cartTempo;
    const b = document.getElementById('cartTempoBtn');
    b.title = 'Cronômetro: ' + (t.modo === 'cartao' ? `${t.seg} s por cartão` : t.modo === 'total' ? `${t.min} min no total` : 'desativado');
    b.setAttribute('aria-label', b.title);
    const m = document.getElementById('cartTempoMenu');
    m.querySelectorAll('input[name="cartTempoModo"]').forEach(r => { r.checked = r.value === t.modo; });
    m.querySelector('#cartTempoSeg').value = t.seg; m.querySelector('#cartTempoMin').value = t.min; m.querySelector('#cartTempoAuto').checked = !!t.auto;
}
function _tickCartTempo() {
    const t = uiPrefs.cartTempo, rel = document.getElementById('cartTempoRelogio');
    if (!cartEmSessao || cartoesScreen.classList.contains('hidden')) { rel.textContent = ''; return; }
    const agora = Date.now();
    if (t.modo === 'off') { rel.textContent = cartMostrando ? '' : _fmtMS(agora - _cartTempoIni - 999); rel.classList.remove('acabou'); return; }
    if (t.modo === 'cartao') {
        const resta = t.seg * 1000 - (agora - _cartTempoIni);
        rel.textContent = cartMostrando ? '' : _fmtMS(resta);
        rel.classList.toggle('acabou', resta <= 0 && !cartMostrando);
        if (resta <= 0 && !cartMostrando && !_cartAvisouCartao) {
            _cartAvisouCartao = true;
            avisoGrifo('⏰ Tempo do cartão esgotado' + (t.auto ? ': resposta mostrada.' : '.'));
            if (t.auto) { cartMostrando = true; renderCartao(); }
        }
    } else {
        const resta = t.min * 60000 - (agora - _cartSessaoIni);
        rel.textContent = resta > 0 ? `${_fmtMS(resta)} restantes` : 'tempo esgotado';
        rel.classList.toggle('acabou', resta <= 0);
        if (resta <= 0 && !_cartAvisouTotal) { _cartAvisouTotal = true; avisoGrifo('⏰ Tempo total da sessão de cartões esgotado.'); }
    }
}
function iniciarTempoCartao() {
    if (!cartMostrando) { _cartTempoIni = Date.now(); _cartAvisouCartao = false; }
    if (!_cartTempoTimer) _cartTempoTimer = setInterval(_tickCartTempo, 250);
    _tickCartTempo();
}
const _iniciarSessaoCartoesTempo = iniciarSessaoCartoes;
iniciarSessaoCartoes = function (ids) { _cartSessaoIni = Date.now(); _cartAvisouTotal = false; return _iniciarSessaoCartoesTempo(ids); };
function _salvarCartTempo() {
    const m = document.getElementById('cartTempoMenu'), t = uiPrefs.cartTempo;
    t.modo = (m.querySelector('input[name="cartTempoModo"]:checked') || {}).value || 'off';
    t.seg = Math.max(5, Math.min(600, parseInt(m.querySelector('#cartTempoSeg').value) || 30));
    t.min = Math.max(1, Math.min(300, parseInt(m.querySelector('#cartTempoMin').value) || 20));
    t.auto = m.querySelector('#cartTempoAuto').checked;
    salvarUi(); _rotuloCartTempo();
    _cartSessaoIni = Date.now(); _cartAvisouTotal = false; _cartTempoIni = Date.now(); _cartAvisouCartao = false;
    _tickCartTempo();
}
document.getElementById('cartTempoBtn').addEventListener('click', e => {
    const m = document.getElementById('cartTempoMenu'); m.hidden = !m.hidden;
    e.currentTarget.setAttribute('aria-expanded', String(!m.hidden));
});
document.getElementById('cartTempoMenu').addEventListener('change', _salvarCartTempo);
document.addEventListener('click', e => {
    const m = document.getElementById('cartTempoMenu');
    if (!m.hidden && !e.target.closest('#cartTempo')) { m.hidden = true; document.getElementById('cartTempoBtn').setAttribute('aria-expanded', 'false'); }
});
_rotuloCartTempo();
