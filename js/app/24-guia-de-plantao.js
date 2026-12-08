/* ============================================================
   GUIA DE PLANTÃO (atualização 49)
   O Guia é a página plantao.html (gerada por ferramentas/publicar_guia.py). Aqui ficam as ligações com as questões,
   pelo mapa dados/plantao-temas.json (queixa -> temas "Disciplina|Tema"):
   - na correção, um chip "🚑 Ver no Guia: Anafilaxia" quando o tema da questão tem queixa no Guia;
   - nos pontos fracos do Desempenho, o link "🚑 Guia" ao lado do tema;
   - index.html#plantao=Anafilaxia (botão "Questões sobre isso" do Guia) abre as questões dos temas da queixa;
     index.html#busca=palavras abre a Busca já preenchida.
   ============================================================ */
let _mapaPlantao = null, _carregandoMapaPlantao = null;
async function mapaPlantao() {
    if (_mapaPlantao) return _mapaPlantao;
    if (!_carregandoMapaPlantao) _carregandoMapaPlantao = fetch('dados/plantao-temas.json', { cache: 'no-cache' })
        .then(r => r.ok ? r.json() : { queixas: {} }).catch(() => ({ queixas: {} }))
        .then(j => {
            const porTema = {};
            /* a ligação vale pelo nome do tema (a disciplina da planilha pode ser outra que a do catálogo) */
            for (const [q, temas] of Object.entries(j.queixas || {})) for (const x of temas || []) { const t = x.slice(x.indexOf('|') + 1); if (!(porTema[t] ||= []).includes(q)) porTema[t].push(q); }
            _mapaPlantao = { queixas: j.queixas || {}, porTema };
            return _mapaPlantao;
        });
    return _carregandoMapaPlantao;
}
const _linkPlantao = q => 'plantao.html#q=' + encodeURIComponent(q);
function queixasDoTema(mapa, d, t) { return t ? (mapa.porTema[t] || []) : []; }

/* ---------- chip no fim da correção ---------- */
async function chipDoGuiaNaCorrecao(b, a, n) {
    const mapa = await mapaPlantao();
    const qs = queixasDoTema(mapa, disciplinaDe(b, a, n), temaDe(b, a, n)).slice(0, 2);
    for (let i = 0; i < 40; i++) {
        const doc = docDaQuestao(), corr = doc && doc.getElementById('correctionContent');
        /* só no documento da questão nova (o quadro pode ainda mostrar a anterior) */
        if (corr && doc.URL === currentBlobUrl && doc.readyState !== 'loading') {
            const velho = doc.getElementById('crivoGuiaChip'); if (velho) velho.remove();
            if (!qs.length) return;
            const div = doc.createElement('div');
            div.id = 'crivoGuiaChip';
            div.style.cssText = 'margin:1.2rem 0 .4rem;display:flex;flex-wrap:wrap;gap:.5rem;';
            div.innerHTML = qs.map(q => `<a href="${_linkPlantao(q)}" target="_blank" rel="noopener" style="display:inline-block;padding:.45rem .8rem;border-radius:999px;border:1px solid #c9d2ee;background:#f2f5fc;color:#1a2a6c;font-weight:600;font-size:.9rem;text-decoration:none;">🚑 Ver no Guia de Plantão: ${escapeHtml(q)}</a>`).join('');
            corr.appendChild(div);
            return;
        }
        await new Promise(r => setTimeout(r, 150));
    }
}
const _carregarQuestaoPlantao = carregarQuestao;
carregarQuestao = async function (index) {
    const r = await _carregarQuestaoPlantao.apply(this, arguments);
    try {
        const q = questoes[index];
        if (q && q.url && q.url.startsWith('json:')) {
            const [b, a, n] = q.url.slice(5).split('/').map(decodeURIComponent);
            chipDoGuiaNaCorrecao(b, a, n);
        }
    } catch (e) { console.warn('guia na correção:', e); }
    return r;
};

/* ---------- link nos pontos fracos ---------- */
function linksDoGuiaNoDesempenho() {
    return mapaPlantao().then(mapa => {
        document.querySelectorAll('#desempenhoScreen .desemp-linha .desemp-nome').forEach(el => {
            if (el.querySelector('.crivo-guia-link')) return;
            const small = el.querySelector('small'), d = small ? small.textContent.trim() : '';
            const t = [...el.childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join('').trim();
            const q = queixasDoTema(mapa, d, t)[0];
            if (!q) return;
            el.insertAdjacentHTML('beforeend', ` <a class="crivo-guia-link" href="${_linkPlantao(q)}" target="_blank" rel="noopener" title="Revisar a conduta de ${escapeHtml(q)} no Guia de Plantão">🚑 Guia</a>`);
        });
    });
}
const _renderDesempenhoPlantao = renderDesempenho;
renderDesempenho = function () {
    const r = _renderDesempenhoPlantao.apply(this, arguments);
    linksDoGuiaNoDesempenho();
    return r;
};

/* ---------- index.html#plantao=… e #busca=… (vindos do Guia) ---------- */
let _pedidoDoPlantao = null;
function lerPedidoDoGuia() {
    const m = location.hash.match(/^#(plantao|busca)=(.+)$/);
    if (!m) return;
    _pedidoDoPlantao = { tipo: m[1], valor: decodeURIComponent(m[2]) };
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) {}
}
async function atenderPedidoDoGuia() {
    const p = _pedidoDoPlantao;
    if (!p || !currentUser) return;
    _pedidoDoPlantao = null;
    if (p.tipo === 'busca') {
        await abrirTelaBusca();
        document.getElementById('buscaInput').value = p.valor;
        buscar();
        return;
    }
    const mapa = await mapaPlantao();
    const temas = new Set((mapa.queixas[p.valor] || []).map(x => x.slice(x.indexOf('|') + 1)));
    if (!temas.size) { await abrirTelaBusca(); document.getElementById('buscaInput').value = p.valor; buscar(); return; }
    if (!Object.keys(exams || {}).length) await loadManifest();
    await loadDisciplinas();
    /* pares Disciplina|Tema como aparecem nas questões, para usar a mesma escolha do "Praticar" do Desempenho */
    const vistos = new Set(), pares = [];
    for (const q of _questoesDoAcervo()) {
        const t = temaDe(q.b, q.a, q.n), d = disciplinaDe(q.b, q.a, q.n) || '';
        if (t && temas.has(t) && !vistos.has(d + '|' + t)) { vistos.add(d + '|' + t); pares.push({ d, t }); }
    }
    estudarGrupo(questoesDosTemas(pares), `Guia de Plantão: ${p.valor}`);
}
lerPedidoDoGuia();
addEventListener('hashchange', () => { lerPedidoDoGuia(); atenderPedidoDoGuia(); });
const _showHomePlantao = showHome;
showHome = function () {
    const r = _showHomePlantao.apply(this, arguments);
    if (_pedidoDoPlantao) setTimeout(atenderPedidoDoGuia, 0);
    return r;
};
