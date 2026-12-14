/* ============================================================
   CRIVO · atualização 61 · gabarito oficial corrigido e ajustes da sincronização
   - Quando o gabarito oficial de uma questão muda no site, o CRIVO não grava mais uma resposta nova (antes, ela
     contava como refação de hoje, entrava nos tempos e na revisão espaçada). Agora guarda a correção em
     progress.gabaritosCorrigidos ({ 'banca|ano|questão': { correta, em } }) e todas as respostas daquela questão
     passam a usar o gabarito novo (acerto na 1ª resposta, revisão espaçada, cartões guardados, dever...).
     Respostas de ajuste gravadas antes da 61 (mesma alternativa e mesmo tempo da resposta anterior, gabarito
     diferente) viram correções e saem do registro.
   - Sincronização: a mesma resposta com gabaritos diferentes nos dois lados não vira duas (a chave não usa mais
     o gabarito); a leitura da correção fica com o maior tempo; o relógio de estudo e o registro do dever entram
     na assinatura (o envio ao fechar a página manda também o relógio).
   ============================================================ */
const _chaveQ61 = e => `${e.prova}|${e.ano}|${e.questao}`;
function aplicarGabaritosCorrigidos(p) {
    if (!p || !Array.isArray(p.registro)) return false;
    const corr = (p.gabaritosCorrigidos && typeof p.gabaritosCorrigidos === 'object') ? p.gabaritosCorrigidos : (p.gabaritosCorrigidos = {});
    const ult = new Map(), fora = new Set();
    for (const e of p.registro) {
        if (!e || e.acao !== 'confirmou') continue;
        const k = _chaveQ61(e), u = ult.get(k);
        if (u && u.opcao === e.opcao && e.correta && u.correta && e.correta !== u.correta && (e.tempoMs ?? null) === (u.tempoMs ?? null) && !e.sim) {
            fora.add(e);
            if (!corr[k] || String(corr[k].em) < String(e.data)) corr[k] = { correta: e.correta, em: e.data };
            continue;
        }
        ult.set(k, e);
    }
    if (fora.size) p.registro = p.registro.filter(e => !fora.has(e));
    let mudou = fora.size > 0;
    for (const e of p.registro) {
        const c = e && e.acao === 'confirmou' && e.correta ? corr[_chaveQ61(e)] : null;
        if (c && e.correta !== c.correta) { e.correta = c.correta; mudou = true; }
    }
    if (mudou) { p.estado = {}; p.registro.forEach(ev => aplicarEvento(p.estado, ev)); }
    return mudou;
}
function corrigirGabarito(b, a, n, oficial) {
    if (!progress) return;
    (progress.gabaritosCorrigidos ||= {})[`${b}|${a}|${n}`] = { correta: oficial, em: new Date().toISOString() };
    aplicarGabaritosCorrigidos(progress);
    try { _cartoesCache = null; } catch {}
    try { _selCache = null; _orcCache = null; } catch {}
    setDirty(true); salvarBackup();
}
const _mesclarGab = (a, b) => {
    const r = Object.assign({}, a || {});
    for (const [k, v] of Object.entries(b || {})) if (v && (!r[k] || String(v.em) > String(r[k].em))) r[k] = v;
    return r;
};
const _normalizarGab = normalizar;
normalizar = function (d) {
    const p = _normalizarGab.apply(this, arguments);
    p.gabaritosCorrigidos = _mesclarGab(null, d && d.gabaritosCorrigidos);
    aplicarGabaritosCorrigidos(p);
    return p;
};
/* a chave da resposta na sincronização sem o gabarito (o gabarito corrigido não duplica a resposta) */
_driveChaveEv = function (e) { return [e.data, e.prova, e.ano, e.questao, e.acao, e.opcao].join('|'); };
const _mesclarProgressoGab = mesclarProgresso;
mesclarProgresso = function (a, b) {
    const r = _mesclarProgressoGab.apply(this, arguments);
    r.gabaritosCorrigidos = _mesclarGab(a && a.gabaritosCorrigidos, b && b.gabaritosCorrigidos);
    /* leitura da correção: vale o maior tempo de cada resposta */
    const lt = Object.assign({}, (a && a.leituras) || {});
    for (const [k, v] of Object.entries((b && b.leituras) || {})) if (!(+lt[k] >= +v)) lt[k] = v;
    r.leituras = lt;
    return r;
};
const _nuvemGab = driveDadosParaNuvem;
driveDadosParaNuvem = function () {
    const o = JSON.parse(_nuvemGab.apply(this, arguments));
    o.gabaritosCorrigidos = progress.gabaritosCorrigidos || {};
    return JSON.stringify(o);
};
const _assinaturaGab = driveAssinatura;
driveAssinatura = function () {
    const o = progress.orcamento || {};
    return _assinaturaGab.apply(this, arguments) + JSON.stringify([progress.gabaritosCorrigidos || {}, o.estudo || {}, o.deveres || [], o.deverRecalc || '']);
};
