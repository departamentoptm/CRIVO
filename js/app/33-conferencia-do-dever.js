/* ============================================================
   CRIVO · atualização 62 · conferência automática do dever e funil dos cartões
   - funilDosCartoes(): de todos os cartões até os cartões do dever de hoje (apagados, guardados, invertidos,
     acima do limite, na revisão; vencidos agora, revisados hoje, vencem depois).
   - conferirDever(): confere a cada abertura do Plano (e no Início) as regras do cálculo; qualquer falha aparece
     em Plano › Como é calculado e num aviso no painel do Início, e vai para o console.
   ============================================================ */
function funilDosCartoes() {
    const ini = +new Date(new Date().setHours(0, 0, 0, 0)), fim = fimDeHoje();
    const todos = Object.entries(progress.cartoes || {});
    const r = { total: todos.length, apagados: 0, guardado: 0, invertido: 0, excesso: 0, revisao: 0, novos: 0, atrasados: 0, hoje: 0, revisadosHoje: 0, depois: 0 };
    for (const [, c] of todos) if (cartaoApagado(c)) r.apagados++;
    const feitos = cartoesFeitosHojeNoDever();
    for (const x of listarCartoes()) {
        if (cartaoApagado(x.c)) continue;
        const s = situacaoNoOrcamento(x.id, x.c);
        if (s) { r[s] = (r[s] || 0) + 1; continue; }
        r.revisao++;
        if (!x.estado || !x.estado.proxima) r.novos++;
        else if (x.estado.proxima < ini) r.atrasados++;
        else if (x.estado.proxima <= fim) r.hoje++;
        else if (feitos.has(x.id)) r.revisadosHoje++;
        else r.depois++;
    }
    r.outros = r.total - r.apagados - r.guardado - r.invertido - r.excesso - r.revisao;
    return r;
}
function conferirDever(o) {
    o = o || orcamentoAtual();
    const itens = [];
    if (!o || !o.calculavel || !o.dever) return itens;
    const d = o.dever, E = o.estado, F = funilDosCartoes(), hoje = o.hoje;
    const add = (nome, ok, detalhe, nivel) => itens.push({ nome, ok: !!ok, nivel: ok ? 'ok' : (nivel || 'erro'), detalhe });
    const ap = (a, b, tol) => Math.abs(a - b) <= (tol == null ? 1 : tol);
    add('Funil: cada cartão está em um só lugar', F.outros === 0,
        `${F.total} = ${F.apagados} apagados + ${F.guardado} guardados + ${F.invertido} invertidos + ${F.excesso} acima do limite + ${F.revisao} na revisão${F.outros ? ` (sobram ${F.outros})` : ''}`);
    add('Na revisão = vencidos + revisados hoje + vencem depois', F.revisao === F.novos + F.atrasados + F.hoje + F.revisadosHoje + F.depois,
        `${F.revisao} = ${F.novos} novos + ${F.atrasados} atrasados + ${F.hoje} de hoje + ${F.revisadosHoje} já revisados hoje + ${F.depois} depois`);
    const k = numerosPorQuestao(o);
    add('O limite de cartões por questão parou de mudar', o.kUsado == null || o.kUsado === k, `limite usado ${o.kUsado != null ? o.kUsado : '-'} · limite calculado ${k}`);
    let acima = 0;
    for (const info of selecaoDosCartoes().porQ.values()) if (info.est.estado !== 'guardada' && info.ativos.size > k) acima++;
    add('Nenhuma questão errada com mais cartões na revisão do que o limite', acima === 0, acima ? `${acima} questões acima` : `todas até ${k}`);
    if (!d.horario) { add('Dia sem horário: sem dever', d.cartoes === 0 && d.novas === 0, `${d.cartoes} cartões, ${d.novas} questões`); return itens; }
    const fx = _cartoesDoDiaFixos(hoje);
    add('Cartões do dever fixos desde o primeiro acesso do dia', fx != null && fx === d.cartoes, `dever ${d.cartoes} · fixado ${fx != null ? fx : '-'}${(progress.orcamento.cartoesDia || {}).criado ? ` às ${new Date(progress.orcamento.cartoesDia.criado).toTimeString().slice(0, 5)}` : ''}`);
    const feitos = cartoesFeitosHojeNoDever().size;
    add('Cartões do dever ≤ vencidos no começo do dia', d.cartoes <= (E.cartoesVencidosDia || 0),
        `${d.cartoes} ≤ ${E.cartoesVencidosDia || 0} (vencidos agora ${E.cartoesVencidos || 0} + revisados hoje ${feitos})`, 'aviso');
    /* 63: só os de "Revisar hoje" pedidos hoje são extras; um pedido de outro dia não tira o cartão da conta */
    const rhC = (progress.orcamento || {}).revisarHoje || {};
    const lista = cartoesDeHoje().filter(x => !(rhC[x.id] && isoDoDia(+new Date(rhC[x.id])) === hoje)).length;
    const cumprido = deverDeHojeCumprido(o);
    const vencAgora = F.novos + F.atrasados + F.hoje;
    const esperado = cumprido ? null : Math.min(Math.max(0, d.cartoes - feitos), vencAgora);
    add('Lista de hoje = dever − revisados hoje', cumprido || lista <= esperado && lista >= Math.min(esperado, vencAgora) - _voltaramHoje(),
        cumprido ? `dever cumprido: ${lista} extras liberados` : `${lista} na lista · dever ${d.cartoes} − ${feitos} revisados = ${Math.max(0, d.cartoes - feitos)} (vencidos agora: ${vencAgora})`);
    add('Tempo do dever = questões + refações + cartões', ap(d.min, (d.minNovas || 0) + (d.minRefazer || 0) + (d.minCartoes || 0)),
        `${d.min} min = ${Math.round(d.minNovas)} + ${Math.round(d.minRefazer)} + ${Math.round(d.minCartoes)}`);
    add('Dever cabe no horário de hoje e descanso = o que sobra', d.min <= d.horario + 1 && ap(d.descanso, Math.max(0, d.horario - d.min)),
        `${d.min} ≤ ${d.horario} min · descanso ${d.descanso} = ${d.horario} − ${d.min}`, o.impossivel ? 'aviso' : 'erro');
    if (d.capOk && d.livreTotal > 0 && d.qrest != null) {
        const cab = Math.floor(Math.max(0, d.horario - (d.minRefazer || 0) - (d.desconto || 0) - (d.cartoesFixos ? (d.minCartoes || 0) : 0)) / d.custoQ);
        const esp = Math.max(0, Math.min(Math.ceil(d.qrest * d.livreHoje / d.livreTotal), cab, d.qrest));
        add('Questões novas = ⌈faltam × tempo de hoje ÷ tempo até a prova⌉', ap(d.novas, esp), `${d.novas} · conta ${esp} (${d.qrest} × ${d.livreHoje} ÷ ${d.livreTotal})`);
    }
    const st = (progress.orcamento || {}).dever || {};
    add('Dever guardado é o de hoje', st.dia === hoje && st.v >= 62, `dia ${st.dia || '-'} · versão ${st.v || '-'}`);
    return itens;
}
function _voltaramHoje() {
    const ini = +new Date(new Date().setHours(0, 0, 0, 0));
    try { return listarCartoes().filter(x => !situacaoNoOrcamento(x.id, x.c) && _voltouHoje(x, ini)).length; } catch { return 0; }
}
function _htmlFunil(F, d) {
    const max = Math.max(1, F.total), w = n => `${Math.max(n ? 0.6 : 0, 100 * n / max).toFixed(1)}%`;
    const lin = (rot, n, cor, sinal) => `<div class="fun-l"><span>${rot}</span><span class="fun-b"><i style="width:${w(n)};background:${cor}"></i></span><b>${sinal || ''}${n}</b></div>`;
    return '<h4 class="orc-h4">Funil dos cartões de hoje</h4>'
        + lin('Todos os seus cartões', F.total, '#b4b2a9')
        + lin('apagados', F.apagados, '#888780', '−') + lin('guardados (questão acertada)', F.guardado, '#5dcaa5', '−')
        + lin('invertidos desligados', F.invertido, '#afa9ec', '−') + lin('acima do limite por questão', F.excesso, '#f0997b', '−')
        + lin('<b>na revisão</b>', F.revisao, '#378add')
        + lin('novos (nunca revisados)', F.novos, '#378add') + lin('atrasados', F.atrasados, '#378add') + lin('vencem hoje', F.hoje, '#378add')
        + lin('já revisados hoje', F.revisadosHoje, '#16a34a') + lin('vencem depois', F.depois, '#d3d1c7')
        + `<p class="desemp-nota">Vencidos no começo do dia = vencidos agora + revisados hoje = ${F.novos + F.atrasados + F.hoje + F.revisadosHoje}. `
        + (d && d.horario ? `Cabem no tempo que sobra: ${d.cabemCart != null ? d.cabemCart.toLocaleString('pt-BR') : '-'}. <b>Dever de hoje: ${d.cartoes} cartões</b> (fixo até amanhã).` : 'Hoje sem horário: sem dever.') + '</p>';
}
function _htmlConferencia(itens) {
    if (!itens.length) return '';
    const erros = itens.filter(x => x.nivel === 'erro').length, avisos = itens.filter(x => x.nivel === 'aviso').length;
    const ic = x => x.nivel === 'ok' ? '✅' : x.nivel === 'aviso' ? '⚠️' : '❌';
    return `<h4 class="orc-h4">Conferência automática: ${itens.length - erros - avisos} de ${itens.length} ok${erros ? ` · ${erros} com erro` : ''}${avisos ? ` · ${avisos} aviso${avisos > 1 ? 's' : ''}` : ''}</h4>`
        + '<ul class="orc-conf">' + itens.map(x => `<li class="${x.nivel}">${ic(x)} <b>${x.nome}</b><br><small>${x.detalhe}</small></li>`).join('') + '</ul>';
}
const _passoAPassoConf = _passoAPassoDoDever;
_passoAPassoDoDever = function (o) {
    let s = _passoAPassoConf.apply(this, arguments);
    try {
        const itens = conferirDever(o);
        s = _htmlConferencia(itens) + s + _htmlFunil(funilDosCartoes(), o && o.dever);
        const ruins = itens.filter(x => x.nivel === 'erro');
        if (ruins.length) console.warn('conferência do dever:', ruins);
    } catch (e) { console.warn('conferência do dever:', e); }
    return s;
};
/* aviso no painel do Início quando a conferência encontra erro */
const _painelConf = desenharPainelDaMeta;
desenharPainelDaMeta = function () {
    const r = _painelConf.apply(this, arguments);
    try {
        const el = document.getElementById('painelMetaHome');
        if (!el || el.querySelector('.conf-erro')) return r;
        const erros = conferirDever().filter(x => x.nivel === 'erro');
        if (erros.length) el.insertAdjacentHTML('beforeend', `<div class="painel-aviso-cart conf-erro">❌ <b>A conferência do dever encontrou ${erros.length === 1 ? 'um problema' : erros.length + ' problemas'}</b> (${erros.map(x => x.nome).join('; ')}). Veja Plano › Como é calculado.</div>`);
    } catch (e) { console.warn('conferência do dever:', e); }
    return r;
};
