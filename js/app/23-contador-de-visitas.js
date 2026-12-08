/* ============================================================
   CONTADOR DE VISITAS (atualização 48) — GoatCounter, sem cookies e sem dados pessoais
   A visita à página é contada pelo próprio count.js (no index.html).
   Aqui contamos, como "evento", cada tela interna aberta (Questões, Cartões, Simulado…),
   para saber quais funções são mais usadas. Nada do progresso, nome ou e-mail é enviado.
   O count.js não conta acessos feitos no próprio computador (localhost).
   ============================================================ */
const NOMES_DAS_TELAS = {
    authScreen: 'Início', resolvingScreen: 'Questões', revisaoScreen: 'Revisão', buscaScreen: 'Busca',
    cartoesScreen: 'Cartões', simuladoScreen: 'Simulado', desempenhoScreen: 'Desempenho', progressScreen: 'Gabarito',
};
let _ultimaTelaContada = null;
function contarTela(id) {
    if (!id || id === _ultimaTelaContada || !NOMES_DAS_TELAS[id]) return;
    _ultimaTelaContada = id;
    if (id === 'authScreen') return;                     /* o início já é a visita da página */
    try {
        const gc = window.goatcounter;
        if (gc && typeof gc.count === 'function') gc.count({ path: 'tela-' + id.replace(/Screen$/, ''), title: NOMES_DAS_TELAS[id], event: true });
    } catch (e) { /* o contador nunca pode atrapalhar o site */ }
}
const _showScreenContador = showScreen;
showScreen = function (s) {
    _showScreenContador(s);
    contarTela(s && s.id);
};
