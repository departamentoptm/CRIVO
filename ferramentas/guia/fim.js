/* CRIVO (atualização 49): ligações do Guia com as questões, endereço direto de cada queixa e uso sem internet */
(function () {
    var MAPA = __MAPA__;
    var nome = function () { return (typeof S !== 'undefined' && S.p) ? (S.p === 'cad' ? 'Cetoacidose' : (S.p.indexOf('f:') === 0 ? S.p.slice(2) : '')) : ''; };
    /* "Questões sobre isso no CRIVO" no fim de cada queixa */
    function botaoQuestoes() {
        var q = nome(), m = document.getElementById('m');
        if (!q || !m || document.getElementById('crivoTreinar')) return;
        var temTemas = MAPA[q] && MAPA[q].length;
        var href = temTemas ? './#plantao=' + encodeURIComponent(q) : './#busca=' + encodeURIComponent(q);
        var d = document.createElement('div');
        d.className = 'c'; d.id = 'crivoTreinar';
        d.innerHTML = '<a class="crivo-treinar" target="_blank" rel="noopener" href="' + href + '">📚 Questões sobre isso no CRIVO</a>'
            + '<div class="s">' + (temTemas ? 'Abre as questões dos temas ligados a esta queixa.' : 'Abre a busca do CRIVO com o nome desta queixa.') + '</div>';
        m.appendChild(d);
    }
    if (typeof draw === 'function') {
        var _draw = draw;
        draw = function () { var r = _draw.apply(this, arguments); try { botaoQuestoes(); } catch (e) {} return r; };
    }
    /* plantao.html#q=Anafilaxia abre direto a queixa */
    function abrirDoEndereco() {
        var h = location.hash.match(/^#q=(.+)$/);
        if (!h || typeof nav !== 'function') return;
        var q = decodeURIComponent(h[1]);
        try { history.replaceState(history.state, '', location.pathname); } catch (e) {}
        nav(q === 'Cetoacidose' ? 'cad' : 'f:' + q);
    }
    abrirDoEndereco();
    addEventListener('hashchange', abrirDoEndereco);
    try { botaoQuestoes(); } catch (e) {}
    /* guarda o Guia no aparelho para funcionar sem internet */
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname)) && (!navigator.webdriver || localStorage.getItem('crivo_sw_teste') === '1')) navigator.serviceWorker.register('sw.js').catch(function () {});
})();
