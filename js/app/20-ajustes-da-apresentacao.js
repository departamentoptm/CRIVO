/* ============================================================
   AJUSTES DA REVISÃO ANTES DA APRESENTAÇÃO (atualização 45)
   1. Menus que abrem por cima da tela (Filtros, Bancas, Edições, Tempo, cronômetro dos cartões):
      só um aberto por vez; fecham com Esc e ao tocar na questão (que fica num quadro à parte).
   2. O botão "Cartões dos grifos" da tela inicial chama a versão completa de abrirTelaCartoes
      (antes ele chamava a primeira versão e o filtro de tag não era preenchido).
   ============================================================ */

/* ---------- 1. menus flutuantes ---------- */
const MENUS_FLUTUANTES = [
    { btn: 'filtrosBtn', menu: 'filtrosPainel' },
    { btn: 'bancaMultiBtn', menu: 'bancaMultiPanel' },
    { btn: 'anoMultiBtn', menu: 'anoMultiPanel' },
    { btn: 'tempoModoBtn', menu: 'tempoMenu' },
    { btn: 'cartTempoBtn', menu: 'cartTempoMenu' },
];
function fecharMenusFlutuantes(excetoBtn) {
    for (const { btn, menu } of MENUS_FLUTUANTES) {
        if (btn === excetoBtn) continue;
        const m = document.getElementById(menu), b = document.getElementById(btn);
        if (!m || m.hidden) continue;
        m.hidden = true;
        if (b && b.hasAttribute('aria-expanded')) b.setAttribute('aria-expanded', 'false');
    }
}
/* abrir um menu fecha os outros (fase de captura: roda antes do clique do próprio botão) */
document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest(MENUS_FLUTUANTES.map(x => '#' + x.btn).join(','));
    if (b) fecharMenusFlutuantes(b.id);
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharMenusFlutuantes(); });
/* tocar dentro da questão (iframe) tira o foco desta janela */
window.addEventListener('blur', () => { setTimeout(() => {
    if (document.activeElement && document.activeElement.id === 'questionFrame') fecharMenusFlutuantes();
}, 0); });
/* Esc dentro da questão também fecha */
(function ligarEscNoQuadro() {
    const fr = document.getElementById('questionFrame');
    if (!fr) return;
    const ligar = () => {
        try {
            const d = fr.contentDocument;
            if (!d || d._crivoEscMenus) return;
            d._crivoEscMenus = true;
            d.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharMenusFlutuantes(); });
            d.addEventListener('pointerdown', () => fecharMenusFlutuantes(), true);
        } catch { /* quadro de outra origem: ignora */ }
    };
    fr.addEventListener('load', ligar);
    ligar();
})();

/* ---------- 2. botão "Cartões dos grifos" da tela inicial ---------- */
(function () {
    const b = document.getElementById('cartoesBtnHome');
    if (!b || typeof _abrirTelaCartoesPainel !== 'function') return;
    b.removeEventListener('click', _abrirTelaCartoesPainel);   // a primeira versão, ligada em 11
    b.addEventListener('click', () => abrirTelaCartoes());
})();

/* ---------- 3. barra superior da resolução sem cortes nem sobreposição ---------- */
(function () {
    const tb = document.querySelector('#resolvingScreen .top-bar');
    const left = tb && tb.querySelector('.top-bar-left');
    if (!tb || !left) return;
    const NIVEIS = ['tb-c1', 'tb-c2', 'tb-c3', 'tb-c4'];
    const transborda = () => left.scrollWidth > left.clientWidth + 1;
    let agendado = false;
    function ajustarBarraTopo() {
        agendado = false;
        if (!tb.offsetWidth) return;
        tb.classList.remove(...NIVEIS);
        for (const n of NIVEIS) { if (!transborda()) break; tb.classList.add(n); }
    }
    const agendar = () => { if (!agendado) { agendado = true; requestAnimationFrame(ajustarBarraTopo); } };
    window.ajustarBarraTopo = agendar;
    if (window.ResizeObserver) new ResizeObserver(agendar).observe(tb);
    new MutationObserver(agendar).observe(left, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'style'] });
    window.addEventListener('resize', agendar);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(agendar);
    agendar();
})();
