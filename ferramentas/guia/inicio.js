/* CRIVO (atualização 51): o Guia sempre abre no modo escuro; dá para mudar dentro dele, e na próxima vez abre escuro de novo */
(function () {
    try {
        var guia = JSON.parse(localStorage.gp2c || '{}');
        guia.d = 1;
        localStorage.gp2c = JSON.stringify(guia);
    } catch (e) {}
})();
