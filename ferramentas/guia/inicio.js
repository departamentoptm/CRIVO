/* CRIVO (atualização 49): o Guia abre no modo escuro quando o CRIVO está no modo escuro */
(function () {
    try {
        var crivo = JSON.parse(localStorage.getItem('crivo_ui') || '{}');
        var guia = JSON.parse(localStorage.gp2c || '{}');
        guia.d = crivo.tema === 'escuro' ? 1 : 0;
        localStorage.gp2c = JSON.stringify(guia);
    } catch (e) {}
})();
