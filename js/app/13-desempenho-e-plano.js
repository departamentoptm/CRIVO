/* ============================================================
   DESEMPENHO E PLANO DE ESTUDO
   - Desempenho: acerto pela ÚLTIMA resposta de cada questão (anuladas e excluídas ficam de fora), com os
     filtros do Meu gabarito; gráfico por disciplina e tema (barras divididas em acertos, erros e não
     respondidas, ou barras lado a lado: disponíveis, acertos e erros); evolução semanal; pontos fracos
     (temas com pelo menos 5 questões respondidas e menos de 60% de acerto) e sequência de dias.
   - Plano de estudo: prova principal (priorizada ou não), data da prova e horários disponíveis em cada dia
     da semana. O tempo do dia vai primeiro para as revisões (questões e cartões) e o resto para questões
     novas, que o aluno ainda não fez, distribuídas pelo peso das disciplinas. O tempo por questão é medido
     (15-tempo-e-inatividade.js). Uma simulação dia a dia (com as revisões que o FSRS vai gerar) diz se o
     tempo até a prova basta para terminar as questões. A meta do dia é calculada pelo plano.
   Plano fica no progresso (arquivo e Google Drive).
   ============================================================ */
const desempenhoScreen = document.getElementById('desempenhoScreen');
const LIMITE_PONTO_FRACO = 0.6, MINIMO_PONTO_FRACO = 5, SEGUNDOS_POR_CARTAO = 30;
const _chaveQ = (b, a, n) => `${b}|${a}|${n}`;
const _pct = (c, n) => n ? Math.round(100 * c / n) : 0;
const _plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;

function _questoesDoAcervo() {
    const out = [];
    for (const b of Object.keys(exams || {}).sort()) for (const a of Object.keys(exams[b] || {})) {
        for (const f of questoesDoManifest(b, a) || []) {
            const n = String(f.num);
            const k = _chaveQ(b, a, n);
            if (!semGabarito.has(k) && !imagemPendente.has(k)) out.push({ b, a, n });     /* sem imagem: fora do plano e do simulado */
        }
    }
    return out;
}
/* primeira resposta confirmada de cada questão (usada para saber quais questões novas foram feitas hoje) */
function primeirasRespostas(dia) {
    const m = new Map();
    for (const e of progress.registro || []) {
        if (e.acao !== 'confirmou' || !e.correta) continue;
        const k = _chaveQ(e.prova, e.ano, e.questao);
        if (!m.has(k) && !semGabarito.has(k) && !imagemPendente.has(k)) m.set(k, { certa: e.opcao === e.correta, data: e.data });
    }
    if (dia) for (const [k, r] of m) if (isoDoDia(+new Date(r.data)) !== dia) m.delete(k);   /* 1ª resposta dada naquele dia */
    return m;
}
/* última resposta confirmada de cada questão (o que o aluno sabe agora); com dia, a última daquele dia */
function ultimasRespostas(dia) {
    const m = new Map();
    for (const e of progress.registro || []) {
        if (e.acao !== 'confirmou' || !e.correta) continue;
        if (dia && isoDoDia(+new Date(e.data)) !== dia) continue;
        const k = _chaveQ(e.prova, e.ano, e.questao);
        if (!semGabarito.has(k) && !imagemPendente.has(k)) m.set(k, { certa: e.opcao === e.correta, data: e.data });
    }
    return m;
}
/* medida do acerto: 'primeira' (1ª resposta de cada questão) ou 'ultima' (o que o aluno sabe agora) */
function estatisticas(medida) {
    const pr = medida === 'primeira' ? primeirasRespostas() : ultimasRespostas();
    const porDisc = new Map();
    let n = 0, certas = 0;
    for (const [k, r] of pr) {
        const [b, a, q] = k.split('|');
        const d = disciplinaDe(b, a, q) || 'Sem disciplina', t = temaDe(b, a, q);
        n++; certas += r.certa ? 1 : 0;
        if (!porDisc.has(d)) porDisc.set(d, { n: 0, certas: 0, temas: new Map() });
        const x = porDisc.get(d); x.n++; x.certas += r.certa ? 1 : 0;
        if (t) {
            if (!x.temas.has(t)) x.temas.set(t, { n: 0, certas: 0 });
            const y = x.temas.get(t); y.n++; y.certas += r.certa ? 1 : 0;
        }
    }
    return { n, certas, porDisc };
}
function pontosFracos(est) {
    const out = [];
    for (const [d, x] of est.porDisc) for (const [t, y] of x.temas) {
        if (y.n >= MINIMO_PONTO_FRACO && y.certas / y.n < LIMITE_PONTO_FRACO) out.push({ d, t, n: y.n, certas: y.certas });
    }
    return out.sort((p, q) => p.certas / p.n - q.certas / q.n || q.n - p.n);
}
/* questões de um conjunto de temas para praticar: primeiro as não feitas (edições recentes antes); sem
   nenhuma, as que o aluno errou na última resposta */
function questoesDosTemas(pares) {
    const alvo = new Set(pares.map(p => p.d + '|' + p.t)), disc = new Set(pares.filter(p => !p.t).map(p => p.d));   /* sem tema = disciplina inteira */
    const doTema = _questoesDoAcervo().filter(q => { const d = disciplinaDe(q.b, q.a, q.n) || '';
        return disc.has(d) || alvo.has(d + '|' + (temaDe(q.b, q.a, q.n) || '')); })
        .sort((x, y) => y.a.localeCompare(x.a) || x.b.localeCompare(y.b) || (+x.n) - (+y.n));
    let lista = doTema.filter(q => !isRealizada(q.b, q.a, q.n));
    if (!lista.length) lista = doTema.filter(q => { const e = progress.estado?.[q.b]?.[q.a]?.[q.n]; return e && e.correct && e.selected !== e.correct; });
    return lista.map(q => _chaveQ(q.b, q.a, q.n));
}
async function estudarGrupo(chaves, nome) {
    if (!chaves.length) { alert('Não há questões para estudar neste grupo agora.'); return; }
    garantirFiltros();
    guardarFiltrosAnteriores();
    filtros.lista = chaves; filtros.listaNome = nome;
    filtros.revisao = false; filtros.revisaoDia = null;
    salvarFiltros();
    await loadDisciplinas();
    await rebuildQuestoes(false);
    renderAllFilterUI();
    if (questoes.length) await carregarQuestao(0); else showEmptyMessage();
    showScreen(resolvingScreen);
}

/* ---------- dias com estudo, sequência e meta ---------- */
function diasComEstudo() {
    const dias = new Set();
    (progress.registro || []).forEach(e => { if (e.acao === 'confirmou') dias.add(isoDoDia(+new Date(e.data))); });
    Object.values(progress.cartoes || {}).forEach(c => (c && c.revisoes || []).forEach(v => dias.add(isoDoDia(+new Date(v.data)))));
    return dias;
}
function sequenciaDeDias() {
    const dias = diasComEstudo();
    let d = isoDoDia(Date.now());
    if (!dias.has(d)) d = somarDias(d, -1);            /* hoje ainda sem estudo: a sequência vem até ontem */
    let n = 0;
    while (dias.has(d)) { n++; d = somarDias(d, -1); }
    return n;
}
function questoesDeHoje() {
    const hoje = isoDoDia(Date.now()), s = new Set();
    (progress.registro || []).forEach(e => { if (e.acao === 'confirmou' && isoDoDia(+new Date(e.data)) === hoje) s.add(_chaveQ(e.prova, e.ano, e.questao)); });
    return s.size;
}

/* ---------- tela: abas ---------- */
let abaAtual = 'desempenho';
function mostrarAba(aba) {
    abaAtual = aba;
    document.getElementById('abaDesempenho').setAttribute('aria-selected', String(aba === 'desempenho'));
    document.getElementById('abaPlano').setAttribute('aria-selected', String(aba === 'plano'));
    document.getElementById('painelDesempenho').hidden = aba !== 'desempenho';
    document.getElementById('painelPlano').hidden = aba !== 'plano';
    if (aba === 'desempenho') renderDesempenho(); else renderPlano();
}
async function abrirTelaDesempenho(aba) {
    await garantirDadosGabarito();
    try { await carregarAnulacoes(); } catch {}
    try { await loadDisciplinas(); } catch {}
    showScreen(desempenhoScreen);
    mostrarAba(aba || abaAtual);
}
document.getElementById('desempenhoBtnHome').addEventListener('click', () => abrirTelaDesempenho());
document.getElementById('backFromDesempenhoBtn').addEventListener('click', () => { showHome(); showScreen(authScreen); });
document.getElementById('abaDesempenho').addEventListener('click', () => mostrarAba('desempenho'));
document.getElementById('abaPlano').addEventListener('click', () => mostrarAba('plano'));

/* ---------- desempenho ---------- */
function _barra(c, n) {
    const p = _pct(c, n);
    return `<span class="desemp-barra" aria-hidden="true"><span style="width:${p}%" class="${p < LIMITE_PONTO_FRACO * 100 ? 'fraco' : 'bom'}"></span></span>`;
}
/* evolução: semanal = últimos 7 dias, mensal = últimos 30 dias (barras por dia), anual = últimos 12 meses (barras por mês) */
let evoModo = 'semanal';
function _evolucao(modo) {
    const hoje0 = new Date(); hoje0.setHours(0, 0, 0, 0);
    let baldes, indice;
    if (modo === 'anual') {
        baldes = Array.from({ length: 12 }, (_, i) => { const d = new Date(hoje0.getFullYear(), hoje0.getMonth() - 11 + i, 1);
            return { ini: d, rot: d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''), n: 0, certas: 0 }; });
        indice = t => (t.getFullYear() - baldes[0].ini.getFullYear()) * 12 + t.getMonth() - baldes[0].ini.getMonth();
    } else {
        const qtd = modo === 'mensal' ? 30 : 7;
        baldes = Array.from({ length: qtd }, (_, i) => { const d = new Date(hoje0); d.setDate(d.getDate() - (qtd - 1 - i));
            return { ini: d, rot: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), n: 0, certas: 0 }; });
        indice = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return Math.round((d - baldes[0].ini) / DIA_MS); };
    }
    const vistos = new Set();
    for (const e of progress.registro || []) {
        if (e.acao !== 'confirmou' || !e.correta) continue;
        const k = _chaveQ(e.prova, e.ano, e.questao);
        if (semGabarito.has(k) || imagemPendente.has(k)) continue;
        const t = new Date(e.data), i = indice(t), dia = k + '|' + isoDoDia(+t);
        if (i < 0 || i >= baldes.length || vistos.has(dia)) continue;      /* a mesma questão conta uma vez por dia */
        vistos.add(dia);
        baldes[i].n++; baldes[i].certas += e.opcao === e.correta ? 1 : 0;
    }
    return baldes;
}
function _blocoEvolucao() {
    const b = _evolucao(evoModo), maxN = Math.max(1, ...b.map(s => s.n)), compacto = b.length > 12;
    const botao = (m, t) => `<button type="button" class="aparencia-btn evo-btn" data-evo="${m}" aria-pressed="${evoModo === m}">${t}</button>`;
    return '<h2>📅 Evolução</h2><div class="desemp-vista evo-vista" role="group" aria-label="Período">'
        + botao('semanal', 'Semanal') + botao('mensal', 'Mensal') + botao('anual', 'Anual') + '</div>'
        + `<div class="desemp-semanas${compacto ? ' compacto' : ''}" style="grid-template-columns: repeat(${b.length}, 1fr)">`
        + b.map((s, i) => `<div class="desemp-semana" title="${s.rot}: ${s.n} questões, ${_pct(s.certas, s.n)}% de acerto">`
            + `<span class="desemp-semana-pct">${s.n && !compacto ? _pct(s.certas, s.n) + '%' : ''}</span>`
            + `<span class="desemp-semana-col"><span style="height:${Math.round(100 * s.n / maxN)}%"></span></span>`
            + `<span class="desemp-semana-n">${compacto ? '' : s.n}</span><span class="desemp-semana-data">${!compacto || i % 5 === 4 ? s.rot.slice(0, compacto ? 2 : 9) : ''}</span></div>`).join('')
        + `</div><p class="desemp-nota">Barras: questões respondidas por ${evoModo === 'anual' ? 'mês (últimos 12 meses)' : `dia (últimos ${b.length} dias)`}`
        + `${compacto ? '; toque numa barra para ver o número e o acerto' : '. Acima: % de acerto'}. A mesma questão conta uma vez por dia.</p>`;
}

/* filtros (os mesmos do Meu gabarito) e forma do gráfico */
const desempFiltros = { banca: '', ano: '', disciplina: '', modo: 'disciplina', mostrar: 'tudo', naoRealizadas: true, data: '', medida: 'ultima' };
let desempVista = 'dividida';                     /* 'dividida' (acertos/erros/não respondidas) ou 'lado' */
function _filtrosDesempenhoHtml() {
    const f = desempFiltros, opc = (v, t, sel) => `<option value="${escapeHtml(v)}" ${v === sel ? 'selected' : ''}>${escapeHtml(t)}</option>`;
    const bancas = Object.keys(exams || {}).sort();
    const anos = [...new Set(Object.values(exams || {}).flatMap(b => Object.keys(b || {})))].sort((a, b) => b.localeCompare(a));
    return '<div class="gab-filters desemp-filtros">'
        + `<select id="dfBanca" aria-label="Banca">${opc('', 'Todas as bancas', f.banca)}${bancas.map(b => opc(b, b, f.banca)).join('')}</select>`
        + `<select id="dfAno" aria-label="Edição">${opc('', 'Todas as edições', f.ano)}${anos.map(a => opc(a, a, f.ano)).join('')}</select>`
        + `<select id="dfDisc" aria-label="Disciplina">${opc('', 'Todas as disciplinas', f.disciplina)}${(DISCIPLINAS_LISTA || []).map(d => opc(d, d, f.disciplina)).join('')}</select>`
        + `<select id="dfModo" aria-label="Agrupar">${opc('disciplina', 'Por disciplina', f.modo)}${opc('banca', 'Por banca', f.modo)}${opc('banca-disciplina', 'Disciplinas por banca', f.modo)}</select>`
        + `<select id="dfMostrar" aria-label="Mostrar">${opc('tudo', 'Tudo', f.mostrar)}${opc('erros', 'Só erros', f.mostrar)}${opc('acertos', 'Só acertos', f.mostrar)}</select>`
        + `<label><input type="checkbox" id="dfNaoRealizadas" ${f.naoRealizadas ? 'checked' : ''}> Exibir questões não realizadas</label>`
        + `<label title="Mostrar só as questões respondidas num dia, com o resultado daquele dia"><input type="checkbox" id="dfPorData" ${f.data ? 'checked' : ''}> 📅 Filtrar por data</label>`
        + `<span class="gab-data" ${f.data ? '' : 'hidden'}><input type="date" id="dfData" value="${escapeHtml(f.data || isoDoDia(Date.now()))}" aria-label="Data"></span>`
        + '</div>'
        + '<div class="desemp-vista" role="group" aria-label="Forma do gráfico">'
        + `<button type="button" class="aparencia-btn" id="dvDividida" aria-pressed="${desempVista === 'dividida'}">Barras divididas</button>`
        + `<button type="button" class="aparencia-btn" id="dvLado" aria-pressed="${desempVista === 'lado'}">Barras lado a lado</button></div>`
        + '<div class="desemp-vista" role="group" aria-label="Medida do acerto">'
        + `<button type="button" class="aparencia-btn dm-btn" data-medida="ultima" aria-pressed="${desempFiltros.medida !== 'primeira'}" title="O resultado da última vez que você respondeu cada questão">Última resposta</button>`
        + `<button type="button" class="aparencia-btn dm-btn" data-medida="primeira" aria-pressed="${desempFiltros.medida === 'primeira'}" title="O resultado da primeira vez que você respondeu cada questão">1ª resposta</button></div>`;
}
/* contagem por grupo: disponíveis (acervo com os filtros), acertos e erros (última resposta) */
function contagensDesempenho() {
    const f = desempFiltros, resp = f.medida === 'primeira' ? primeirasRespostas(f.data || null) : ultimasRespostas(f.data || null);
    const grupos = new Map();
    const pega = (mapa, chave) => { if (!mapa.has(chave)) mapa.set(chave, { tot: 0, a: 0, e: 0, sub: new Map() }); return mapa.get(chave); };
    for (const q of _questoesDoAcervo()) {
        if (f.banca && q.b !== f.banca) continue;
        if (f.ano && q.a !== f.ano) continue;
        if (typeof ehExcluida === 'function' && ehExcluida(q.b, q.a, q.n)) continue;
        const d = disciplinaDe(q.b, q.a, q.n) || 'Sem disciplina';
        if (f.disciplina && d !== f.disciplina) continue;
        const r = resp.get(_chaveQ(q.b, q.a, q.n));
        if (f.data && !r) continue;                                  /* por data: só as respondidas no dia */
        const [g1, g2] = f.modo === 'banca' ? [q.b, q.a] : f.modo === 'banca-disciplina' ? [q.b, d] : [d, temaDe(q.b, q.a, q.n) || null];
        const x = pega(grupos, g1), y = g2 ? pega(x.sub, g2) : null;
        for (const z of [x, y]) {
            if (!z) continue;
            z.tot++;
            if (r) { if (r.certa) z.a++; else z.e++; }
        }
    }
    return grupos;
}
function _grafico(z, maxTot) {
    const f = desempFiltros, nao = Math.max(0, z.tot - z.a - z.e);
    const a = f.mostrar === 'erros' ? 0 : z.a, e = f.mostrar === 'acertos' ? 0 : z.e, n = f.naoRealizadas ? nao : 0;
    const base = Math.max(1, a + e + n);
    const tit = `${z.a} acertos, ${z.e} erros, ${nao} não respondidas, ${z.tot} disponíveis`;
    if (desempVista === 'lado') {
        const m = Math.max(1, maxTot), w = v => Math.round(100 * v / m);
        return `<span class="graf-lado" title="${tit}">`
            + (f.naoRealizadas ? `<span class="graf-linha"><span class="graf-rot">Disponíveis</span><span class="graf-trilho"><span class="seg tot" style="width:${w(z.tot)}%"></span></span><b>${z.tot}</b></span>` : '')
            + (f.mostrar !== 'erros' ? `<span class="graf-linha"><span class="graf-rot">Acertos</span><span class="graf-trilho"><span class="seg ok" style="width:${w(z.a)}%"></span></span><b>${z.a}</b></span>` : '')
            + (f.mostrar !== 'acertos' ? `<span class="graf-linha"><span class="graf-rot">Erros</span><span class="graf-trilho"><span class="seg erro" style="width:${w(z.e)}%"></span></span><b>${z.e}</b></span>` : '')
            + '</span>';
    }
    const p = v => (100 * v / base).toFixed(2);
    return `<span class="graf-dividida" title="${tit}"><span class="graf-trilho">`
        + (a ? `<span class="seg ok" style="width:${p(a)}%"></span>` : '') + (e ? `<span class="seg erro" style="width:${p(e)}%"></span>` : '')
        + (n ? `<span class="seg nao" style="width:${p(n)}%"></span>` : '') + '</span>'
        + `<span class="graf-legenda">${f.mostrar !== 'erros' ? `<span class="ok">✓ ${z.a}</span>` : ''}${f.mostrar !== 'acertos' ? `<span class="erro">✗ ${z.e}</span>` : ''}`
        + `${f.naoRealizadas ? `<span class="nao">○ ${nao}</span>` : ''}<span class="tot">de ${z.tot}</span></span></span>`;
}
function _blocoGrafico() {
    const grupos = contagensDesempenho(), f = desempFiltros;
    const ordenar = m => [...m.entries()].sort((x, y) => (f.modo === 'banca' && m === grupos) ? x[0].localeCompare(y[0])
        : (y[1].a + y[1].e) - (x[1].a + x[1].e) || y[1].tot - x[1].tot || String(x[0]).localeCompare(String(y[0]), 'pt-BR'));
    const visivel = z => f.naoRealizadas ? z.tot > 0 : (z.a + z.e) > 0;
    const lista = ordenar(grupos).filter(([, z]) => visivel(z));
    const titulo = f.modo === 'banca' ? 'Por banca e edição' : f.modo === 'banca-disciplina' ? 'Disciplinas por banca' : 'Por disciplina e tema';
    if (!lista.length) return `<section class="desemp-bloco"><h2>📚 ${titulo}</h2><p class="desemp-nota">Nada com esses filtros.</p></section>`;
    const maxTot = Math.max(1, ...lista.map(([, z]) => f.naoRealizadas ? z.tot : Math.max(z.a, z.e)));
    const praticar = f.modo === 'disciplina';
    const cg = typeof cartoesPorGrupo === 'function' ? cartoesPorGrupo() : new Map();
    const mini = x => typeof miniCartoes === 'function' ? miniCartoes(x) : '';
    return `<section class="desemp-bloco"><h2>📚 ${titulo}</h2>` + lista.map(([g, z]) => {
        const subs = ordenar(z.sub).filter(([, y]) => visivel(y));
        const maxSub = Math.max(1, ...subs.map(([, y]) => f.naoRealizadas ? y.tot : Math.max(y.a, y.e)));
        const cgg = cg.get(g);
        /* botões: Praticar (questões) e 🃏 Cartões (todos os cartões do tema ou da disciplina) */
        const botoes = (x, t) => praticar ? `<span class="desemp-botoes"><button type="button" class="aparencia-btn desemp-praticar" data-d="${escapeHtml(g)}"${t ? ` data-t="${escapeHtml(t)}"` : ''}>Praticar</button>`
            + `<button type="button" class="aparencia-btn desemp-cartoes" data-d="${escapeHtml(g)}"${t ? ` data-t="${escapeHtml(t)}"` : ''} ${x && x.tot ? '' : 'disabled'}>🃏 Cartões</button></span>` : '<span></span>';
        return `<details class="desemp-disc${praticar ? ' com-botoes' : ''}"><summary><span class="desemp-nome">${escapeHtml(g)}</span><span class="graf-col">${mini(cgg)}${_grafico(z, maxTot)}</span>${praticar ? botoes(cgg, null) : ''}</summary>`
            + (subs.length ? subs.map(([t, y]) => { const ct = cgg && cgg.sub.get(t);
                return `<div class="desemp-linha graf"><span class="desemp-nome">${escapeHtml(t)}</span><span class="graf-col">${mini(ct)}${_grafico(y, maxSub)}</span>${botoes(ct, t)}</div>`; }).join('')
                : '<p class="desemp-nota">Temas ainda não classificados para estas questões.</p>')
            + '</details>';
    }).join('') + '<p class="desemp-nota graf-legenda-geral"><span class="ok">■ acertos</span> <span class="erro">■ erros</span> <span class="nao">■ não respondidas</span> · '
        + `Acerto e erro pela ${desempFiltros.medida === 'primeira' ? '1ª' : 'última'} resposta de cada questão.</p></section>`;
}
/* tempos médios: até confirmar (todas as respostas com tempo medido) e lendo a correção (as leituras medidas) */
function temposMedios() {
    const lim = typeof MAX_TEMPO_QUESTAO_MS === 'number' ? MAX_TEMPO_QUESTAO_MS : 20 * 60000;
    const conf = (progress.registro || []).filter(e => e.acao === 'confirmou' && +e.tempoMs > 0).map(e => Math.min(lim, +e.tempoMs));
    const leit = Object.values(progress.leituras || {}).map(Number).filter(v => v > 0).map(v => Math.min(lim, v));
    const media = l => l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0;
    return { conf: media(conf), nConf: conf.length, leit: media(leit), nLeit: leit.length };
}
function _tempoCurto(ms) {
    const s = Math.round(ms / 1000);
    if (s < 60) return `${s} s`;
    const m = Math.floor(s / 60), r = s % 60;
    if (m >= 60) { const h = Math.floor(m / 60), mm = m % 60; return mm ? `${h} h ${mm} min` : `${h} h`; }   /* 60: acima de 1 hora, em horas */
    return r ? `${m} min ${r} s` : `${m} min`;
}
function renderDesempenho() {
    const el = document.getElementById('painelDesempenho');
    const est = estatisticas(), est1 = estatisticas('primeira');
    if (!est.n) {
        el.innerHTML = '<div class="revisao-vazia">Você ainda não respondeu questões. Resolva algumas e volte aqui para ver o seu desempenho. 📈</div>';
        return;
    }
    const fracos = temasPadrao ? pontosFracos(est1) : [];          /* pontos fracos pela 1ª resposta */
    let h = `<div class="desemp-resumo"><div><b>${est.n}</b><span>questões respondidas</span></div>`
        + `<div title="O resultado da primeira vez que você respondeu cada questão"><b>${_pct(est1.certas, est1.n)}%</b><span>de acerto na 1ª resposta</span></div>`
        + `<div title="O resultado da última vez que você respondeu cada questão"><b>${_pct(est.certas, est.n)}%</b><span>de acerto na última resposta</span></div>`
        + `<div><b>${sequenciaDeDias()}</b><span>dias seguidos</span></div>`
        + (() => {   /* 60: os mesmos tempos do dever e das previsões (medianas, sem teto, sem descanso) */
            const m = typeof medidasDeTempo === 'function' ? medidasDeTempo() : null;
            const t = (x, mult, rot) => `<div title="${x && x.n ? `Mediana de ${x.n} ${x.n === 1 ? 'caso' : 'casos'}` : 'Sem dados ainda'}"><b>${x && x.v != null ? _tempoCurto(x.v * mult) : '-'}</b><span>${rot}</span></div>`;
            return m ? t(m.tq, 60000, 'por questão nova (resolver e ler a correção)') + t(m.tr, 60000, 'por refação') + t(m.tc, 1000, 'por cartão') : ''; })()
        + '</div>'
        + '<p class="desemp-nota">Acerto na 1ª resposta: como você foi da primeira vez (não muda ao refazer). Acerto na última: o que você sabe agora. '
        + 'Anuladas, excluídas e questões sem imagem ficam de fora. '
        + 'Tempos: medianas dos últimos 7 dias (até 30 dias, se houver poucos casos), sem teto e sem descanso. São os mesmos tempos usados no dever e nas previsões do plano.</p>';
    h += '<section class="desemp-bloco"><h2>🎯 Pontos fracos</h2><p class="desemp-nota">Pela 1ª resposta de cada questão: refazer depois de ler a correção não esconde o tema.</p>';
    if (!temasPadrao) h += '<p class="desemp-nota">Os temas das questões ainda não foram classificados. Rode Actions → Gerar correções → ação <b>temas-padrao</b>.</p>';
    else if (!fracos.length) h += `<p class="desemp-nota">Nenhum tema com menos de ${LIMITE_PONTO_FRACO * 100}% de acerto entre os que têm pelo menos ${MINIMO_PONTO_FRACO} questões respondidas.</p>`;
    else {
        h += '<div class="desemp-lista">' + fracos.map((f, i) => `<div class="desemp-linha"><span class="desemp-nome">${escapeHtml(f.t)} <small>${escapeHtml(f.d)}</small></span>`
            + `<span class="desemp-num">${f.certas}/${f.n} · ${_pct(f.certas, f.n)}%</span>${_barra(f.certas, f.n)}`
            + `<button type="button" class="aparencia-btn desemp-praticar" data-fraco="${i}">Praticar</button></div>`).join('') + '</div>'
            + `<button type="button" class="auth-btn home-btn-review revisao-iniciar" id="estudarFracosBtn">▶ Estudar meus pontos fracos (${_plural(fracos.length, 'tema', 'temas')})</button>`;
    }
    h += '</section><section class="desemp-bloco" id="desempEvolucao">' + _blocoEvolucao() + '</section>';
    h += _filtrosDesempenhoHtml() + '<div id="desempGrafico">' + _blocoGrafico() + '</div>';
    el.innerHTML = h;
    el._fracos = fracos;
}
function _atualizarGraficoDesempenho() {
    const g = document.getElementById('desempGrafico');
    if (g) g.innerHTML = _blocoGrafico();
    document.getElementById('dvDividida')?.setAttribute('aria-pressed', String(desempVista === 'dividida'));
    document.getElementById('dvLado')?.setAttribute('aria-pressed', String(desempVista === 'lado'));
}
document.getElementById('painelDesempenho').addEventListener('change', e => {
    const f = desempFiltros, id = e.target.id;
    if (id === 'dfBanca') f.banca = e.target.value;
    else if (id === 'dfAno') f.ano = e.target.value;
    else if (id === 'dfDisc') f.disciplina = e.target.value;
    else if (id === 'dfModo') f.modo = e.target.value;
    else if (id === 'dfMostrar') f.mostrar = e.target.value;
    else if (id === 'dfNaoRealizadas') f.naoRealizadas = e.target.checked;
    else if (id === 'dfPorData') {
        const box = e.target.closest('.desemp-filtros').querySelector('.gab-data');
        box.hidden = !e.target.checked;
        f.data = e.target.checked ? (document.getElementById('dfData').value || isoDoDia(Date.now())) : '';
    } else if (id === 'dfData') f.data = e.target.value || '';
    else return;
    _atualizarGraficoDesempenho();
});
document.getElementById('painelDesempenho').addEventListener('click', async e => {
    const el = e.currentTarget;
    const dm = e.target.closest('.dm-btn');
    if (dm) { desempFiltros.medida = dm.dataset.medida; document.querySelectorAll('.dm-btn').forEach(b => b.setAttribute('aria-pressed', String(b === dm))); return _atualizarGraficoDesempenho(); }
    const evo = e.target.closest('.evo-btn');
    if (evo) { evoModo = evo.dataset.evo; document.getElementById('desempEvolucao').innerHTML = _blocoEvolucao(); return; }
    if (e.target.id === 'dvDividida' || e.target.id === 'dvLado') { desempVista = e.target.id === 'dvLado' ? 'lado' : 'dividida'; return _atualizarGraficoDesempenho(); }
    if (e.target.id === 'estudarFracosBtn') return estudarGrupo(questoesDosTemas(el._fracos || []), 'Pontos fracos');
    const c = e.target.closest('.desemp-cartoes');
    if (c) { e.preventDefault(); if (typeof abrirCartoesDoGrupo === 'function') await abrirCartoesDoGrupo(c.dataset.d, c.dataset.t || null); return; }
    const b = e.target.closest('.desemp-praticar');
    if (!b) return;
    e.preventDefault();                                          /* dentro do título da disciplina: não abre/fecha a lista */
    const par = b.dataset.fraco != null ? (el._fracos || [])[+b.dataset.fraco] : { d: b.dataset.d, t: b.dataset.t || '' };
    if (par) await estudarGrupo(questoesDosTemas([par]), par.t || par.d);
});

/* ---------- plano de estudo ---------- */
const DIAS_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0];
const _min = hhmm => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '')); return m ? (+m[1]) * 60 + (+m[2]) : null; };
function minutosDoDia(disp, dow) {
    return ((disp && disp[dow]) || []).reduce((t, x) => { const a = _min(x.ini), b = _min(x.fim); return t + (a != null && b != null && b > a ? b - a : 0); }, 0);
}
/* plano antigo (horas e dias por semana) vira horários: os dias a partir de segunda, a partir das 19h */
/* 56: horários irreais fazem o CRIVO achar que cabe mais do que cabe: acima de 40 h por semana ou sem dia livre */
function avisoDeHorarios(disp) {
    if (!disp) return '';
    const min = ORDEM_DIAS.reduce((t, d) => t + minutosDoDia(disp, d), 0), semFolga = ORDEM_DIAS.every(d => minutosDoDia(disp, d) > 0);
    const muito = min > 40 * 60;
    if (!muito && !semFolga) return '';
    const h = Math.round(min / 60);
    return muito && semFolga ? `Seus horários somam ${h} h por semana, acima de 40 h, e não há dia livre.`
        : muito ? `Seus horários somam ${h} h por semana, acima de 40 h.` : 'Não há nenhum dia livre na semana.';
}
function disponibilidadeDoPlano(pl) {
    if (pl && pl.disponibilidade) return pl.disponibilidade;
    const d = {}; ORDEM_DIAS.forEach(x => { d[x] = []; });
    if (pl && pl.horasSemana && pl.diasSemana) {
        const por = Math.round(60 * pl.horasSemana / pl.diasSemana), fim = 19 * 60 + Math.min(por, 4 * 60 + 59);
        ORDEM_DIAS.slice(0, pl.diasSemana).forEach(x => { d[x] = [{ ini: '19:00', fim: `${String(Math.floor(fim / 60)).padStart(2, '0')}:${String(fim % 60).padStart(2, '0')}` }]; });
    }
    return d;
}
function pesosDaProva(banca) {
    const bancas = banca ? [banca] : Object.keys(exams || {});
    const c = new Map(); let total = 0, anosTodos = [];
    for (const b of bancas) {
        const anos = Object.keys(exams?.[b] || {}).sort().reverse().slice(0, banca ? 5 : 999);
        anosTodos = anosTodos.concat(anos);
        for (const a of anos) for (const f of questoesDoManifest(b, a) || []) {
            const d = disciplinaDe(b, a, f.num);
            if (!d) continue;
            c.set(d, (c.get(d) || 0) + 1); total++;
        }
    }
    anosTodos = [...new Set(anosTodos)].sort().reverse();
    return { anos: anosTodos, pesos: [...c.entries()].map(([d, n]) => ({ d, p: n / Math.max(1, total) })).sort((x, y) => y.p - x.p) };
}
function _distribuir(n, pesos) {
    const base = pesos.map(x => ({ d: x.d, p: x.p, q: Math.floor(n * x.p), r: n * x.p - Math.floor(n * x.p) }));
    let falta = n - base.reduce((t, x) => t + x.q, 0);
    [...base].sort((a, b) => b.r - a.r).forEach(x => { if (falta > 0) { x.q++; falta--; } });
    return base;
}
function _novasDeHojePorDisciplina() {
    const hoje = isoDoDia(Date.now()), m = new Map();
    for (const [k, r] of primeirasRespostas()) {
        if (isoDoDia(+new Date(r.data)) !== hoje) continue;
        const [b, a, q] = k.split('|'), d = disciplinaDe(b, a, q);
        if (d) m.set(d, (m.get(d) || 0) + 1);
    }
    return m;
}

/* revisões que o FSRS vai gerar: dias depois da primeira resposta em que uma questão "Bom" volta */
function _deslocamentosTipicos(horizonteDias) {
    const t0 = +new Date(isoDoDia(Date.now()) + 'T12:00:00'), out = [];
    let s = fsrsRevisar(null, 3, t0);
    for (let i = 0; i < 30 && s; i++) {
        const d = Math.round((s.proxima - t0) / DIA_MS);
        if (d > horizonteDias) break;
        out.push(d);
        s = fsrsRevisar({ ...s }, 3, s.proxima);
    }
    return out;
}
/* simulação dia a dia até a véspera da prova: tempo do dia -> revisões (já programadas + geradas pelas
   questões novas, com atraso acumulado) -> o que sobra vira questões novas. Devolve quantas questões novas
   cabem e quando acabariam as que faltam. */
function simularPlano(pl, faltam, minQ, fator) {
    const disp = disponibilidadeDoPlano(pl), hoje = isoDoDia(Date.now());
    const dias = Math.round((+new Date(pl.data + 'T12:00:00') - +new Date(hoje + 'T12:00:00')) / DIA_MS);
    const H = Math.max(0, Math.min(dias, 1100));
    const devidas = new Array(H + 400).fill(0);              /* revisões já programadas (questões + cartões em minutos de questão) */
    const ini0 = +new Date(hoje + 'T00:00:00');
    for (const [, c] of cartoesRevisao()) { const i = Math.max(0, Math.floor((c.proxima - ini0) / DIA_MS)); if (i < devidas.length) devidas[i] += 1; }
    const cartMin = SEGUNDOS_POR_CARTAO / 60 / minQ;
    for (const x of listarCartoes()) { if (!x.estado) { devidas[0] += cartMin; continue; } const i = Math.max(0, Math.floor((x.estado.proxima - ini0) / DIA_MS)); if (i < devidas.length) devidas[i] += cartMin; }
    const respondidas = Math.max(1, primeirasRespostas().size), naRevisao = cartoesRevisao().size;
    const pInclui = Math.min(1, Math.max(0.2, naRevisao / respondidas));
    const desl = _deslocamentosTipicos(H + 1);
    let resta = faltam, backlog = 0, fim = null, novasTotal = 0;
    const feitasHoje = primeirasRespostas(), hojeFeitas = [...feitasHoje.values()].filter(r => isoDoDia(+new Date(r.data)) === hoje).length;
    for (let t = 0; t < H && resta > 0; t++) {
        const dow = new Date(+new Date(hoje + 'T12:00:00') + t * DIA_MS).getDay();
        let livre = minutosDoDia(disp, dow) * fator;
        const rev = backlog + devidas[t];
        const usado = Math.min(livre, rev * minQ);
        backlog = rev - usado / minQ; livre -= usado;
        let novas = Math.min(resta, Math.floor(livre / minQ));
        if (t === 0) novas = Math.max(0, novas - hojeFeitas);       /* as de hoje já feitas saíram de "faltam" */
        for (const d of desl) if (t + d < devidas.length) devidas[t + d] += novas * pInclui;
        resta -= novas; novasTotal += novas;
        if (resta <= 0) fim = somarDias(hoje, t);
    }
    return { dias, novasTotal, resta: Math.max(0, resta), fim };
}

/* ============================================================
   PLANO DE ESTUDO (ranking de provas, ordem do dia e sessão guiada)
   progress.plano = { provas: [{ banca, data }], ordem: ['cartoes','revisoes','novas'], disponibilidade,
                      limiteDiario, prova, data (= a 1ª do ranking, a principal), atualizado }
   - Ranking: as questões novas do dia são divididas entre as provas pela posição (1 prova 100%; 2: 60/40;
     3: 50/30/20; 4: 40/30/20/10; mais: em escada). Uma prova sem questões por fazer ou com a data passada
     sai da conta e a parte dela vai para as outras. Terminadas as do ranking, entram as outras bancas.
   - Ordem do dia (escolhida pelo usuário): cada etapa usa o tempo de que precisa e a seguinte fica com o que
     sobra. Os cartões que não cabem ficam para o dia seguinte, os das provas do ranking primeiro (a
     principal antes). As questões novas, quando não são a última etapa, ficam no ritmo para terminar a tempo.
   - Tempo de um cartão: a média medida dos seus cartões (20 s até haver 10 medidas).
   ============================================================ */
const ETAPAS_PLANO = { cartoes: '🃏 Cartões', revisoes: '🔁 Refações', novas: '📝 Questões novas' };
const ORDEM_PADRAO = ['cartoes', 'revisoes', 'novas'];
const PESOS_RANK = { 1: [1], 2: [0.6, 0.4], 3: [0.5, 0.3, 0.2], 4: [0.4, 0.3, 0.2, 0.1] };
function pesosDoRanking(n) {
    if (PESOS_RANK[n]) return PESOS_RANK[n];
    const t = n * (n + 1) / 2; return Array.from({ length: n }, (_, i) => (n - i) / t);
}
function provasDoPlano(pl) {
    if (!pl) return [];
    const l = Array.isArray(pl.provas) && pl.provas.length ? pl.provas : (pl.prova ? [{ banca: pl.prova, data: pl.data }] : []);
    return l.filter(p => p && p.banca);
}
function planoAtivo() { const p = progress.plano; return p && !p.removido && provasDoPlano(p).length ? p : null; }
function ordemDoDia(pl) {
    const o = Array.isArray(pl && pl.ordem) ? pl.ordem.filter(x => ORDEM_PADRAO.includes(x)) : [];
    return o.length === 3 && new Set(o).size === 3 ? o : ORDEM_PADRAO.slice();
}
const _diasAte = data => Math.round((+new Date(data + 'T12:00:00') - +new Date(isoDoDia(Date.now()) + 'T12:00:00')) / DIA_MS);
function segundosPorCartao() {
    const t = [];
    for (const c of Object.values(progress.cartoes || {})) for (const r of (c && c.revisoes) || []) if (+r.tempoMs > 0) t.push(+r.tempoMs);
    if (t.length < 10) return 20;
    const u = t.slice(-200);
    return Math.max(5, Math.round(u.reduce((a, b) => a + b, 0) / u.length / 1000));
}
const _rankDe = pl => { const m = new Map(); provasDoPlano(pl).forEach((p, i) => m.set(p.banca, i)); return b => (m.has(b) ? m.get(b) : 999); };
/* cartões do dia, os das provas do ranking primeiro (a principal antes); dentro de cada prova, a ordem de sempre */
function cartoesDoPlanoDeHoje(pl) {
    const r = _rankDe(pl);
    return cartoesDeHoje().map((x, i) => ({ x, i })).sort((a, b) => r(a.x.c.prova) - r(b.x.c.prova) || a.i - b.i).map(o => o.x);
}
const _listarCartoesDoDiaPlano = listarCartoesDoDia;
listarCartoesDoDia = function (dia) {
    const l = _listarCartoesDoDiaPlano(dia), pl = planoAtivo();
    if (!pl) return l;
    const r = _rankDe(pl);
    return l.map((x, i) => ({ x, i })).sort((a, b) => r(a.x.c.prova) - r(b.x.c.prova) || a.i - b.i).map(o => o.x);
};
function _diasDeEstudoAte(pl, data) {
    const disp = disponibilidadeDoPlano(pl), hoje = isoDoDia(Date.now()), D = Math.min(Math.max(0, _diasAte(data)), 1100);
    let n = 0;
    for (let t = 0; t < D; t++) if (minutosDoDia(disp, new Date(+new Date(hoje + 'T12:00:00') + t * DIA_MS).getDay()) > 0) n++;
    return n;
}
/* divide n vagas pelos pesos, sem passar do que cada um tem; o que não cabe vai para os outros */
function _cotas(n, itens) {
    const cota = itens.map(() => 0);
    let resta = n;
    for (let volta = 0; volta < 20 && resta > 0; volta++) {
        const abertos = itens.map((x, i) => i).filter(i => cota[i] < itens[i].max);
        if (!abertos.length) break;
        const tot = abertos.reduce((t, i) => t + itens[i].peso, 0) || abertos.length;
        const partes = abertos.map(i => { const x = resta * (itens[i].peso || (tot === abertos.length ? 1 : 0)) / tot; return { i, x, f: Math.floor(x) }; });
        let dado = 0;
        for (const p of partes) { const k = Math.min(p.f, itens[p.i].max - cota[p.i]); cota[p.i] += k; dado += k; }
        resta -= dado;
        for (const p of partes.sort((a, b) => (b.x - b.f) - (a.x - a.f) || a.i - b.i)) {
            if (resta <= 0) break;
            if (cota[p.i] < itens[p.i].max) { cota[p.i]++; resta--; dado++; }
        }
        if (!dado) break;
    }
    return cota;
}
/* questões novas de uma banca: pelo peso das disciplinas dela, as edições mais recentes primeiro */
function _novasDaBanca(banca, n, naoFeitas) {
    if (n <= 0) return [];
    const daBanca = naoFeitas.filter(q => q.b === banca).sort((x, y) => y.a.localeCompare(x.a) || (+x.n) - (+y.n));
    const { pesos } = pesosDaProva(banca), usadas = new Set(), out = [];
    for (const x of _distribuir(n, pesos)) {
        for (const q of daBanca) { if (out.length >= n || x.q <= 0) break; if (!usadas.has(q) && disciplinaDe(q.b, q.a, q.n) === x.d) { usadas.add(q); out.push(q); x.q--; } }
    }
    for (const q of daBanca) { if (out.length >= n) break; if (!usadas.has(q)) { usadas.add(q); out.push(q); } }
    return out;
}
function ordemQuestoesDoPlano(pl) { return pl && pl.ordemQuestoes === 'disciplina' ? 'disciplina' : 'prova'; }
const _numPlano = x => (Math.round(x * 10) / 10).toLocaleString('pt-BR');
function calcularPlano(pl) {
    const hoje = isoDoDia(Date.now()), dow = new Date().getDay(), disp = disponibilidadeDoPlano(pl);
    const mq = minutosPorQuestaoMedidos();
    /* pausas programadas (atualização 53): soma o descanso médio por questão e por cartão, arredondando para cima */
    const descQ = typeof descansoPorQuestaoSeg === 'function' ? descansoPorQuestaoSeg() : 0, descC = typeof descansoPorCartaoSeg === 'function' ? descansoPorCartaoSeg() : 0;
    let minQ = Math.ceil((mq.min + descQ / 60) * 10 - 1e-9) / 10, segC = Math.ceil(segundosPorCartao() + descC);
    /* 56: com o orçamento (plano com data), o plano usa as mesmas medidas dele (filtro de 30 s, mediana, descanso com teto)
       e a mesma meta de questões novas do dia */
    const _orc = typeof orcamentoAtual === 'function' ? orcamentoAtual() : null;
    if (_orc && _orc.estado.m.tq.v != null) minQ = Math.max(0.1, Math.ceil(_orc.estado.m.tq.v * 10 - 1e-9) / 10);
    if (_orc && _orc.estado.m.tc.v != null) segC = Math.max(1, Math.ceil(_orc.estado.m.tc.v));
    const minDia = minutosDoDia(disp, dow), minSemana = ORDEM_DIAS.reduce((t, d) => t + minutosDoDia(disp, d), 0);
    const ordem = ordemDoDia(pl), limite = +pl.limiteDiario > 0 ? +pl.limiteDiario : 0;
    const naoFeitas = _questoesDoAcervo().filter(q => !isRealizada(q.b, q.a, q.n) && !(typeof ehExcluida === 'function' && ehExcluida(q.b, q.a, q.n)));
    const faltamPor = new Map(); naoFeitas.forEach(q => faltamPor.set(q.b, (faltamPor.get(q.b) || 0) + 1));
    const provas = provasDoPlano(pl).map((p, i) => ({ banca: p.banca, data: p.data || '', pos: i, dias: p.data ? _diasAte(p.data) : null, faltam: faltamPor.get(p.banca) || 0 }));
    const ativas = provas.filter(p => p.faltam > 0 && (p.dias == null || p.dias >= 0));
    const pesos = pesosDoRanking(ativas.length);
    ativas.forEach((p, i) => { p.peso = pesos[i]; });
    /* ritmo: quantas questões novas por dia de estudo para terminar cada prova até a data dela */
    const ritmo = ativas.reduce((s, p) => s + (p.data && p.dias > 0 ? p.faltam / Math.max(1, _diasDeEstudoAte(pl, p.data)) : 0), 0);
    const cartoes = cartoesDoPlanoDeHoje(pl), revQ = contarRevisoesPendentes();
    const feitasHoje = [...primeirasRespostas().values()].filter(r => isoDoDia(+new Date(r.data)) === hoje).length;
    /* 58: com o orçamento, o dia segue o DEVER de hoje (a parte de hoje do que falta até a meta, pelo seu horário) */
    const dev = _orc && _orc.calculavel && _orc.dever && minDia ? _orc.dever : null;
    let livre = minDia;
    const refeitasHoje = dev ? (progress.registro || []).filter(ev => ev && ev.acao === 'confirmou' && isoDoDia(+new Date(ev.data)) === hoje).length - feitasHoje : 0;
    const etapas = {};
    ordem.forEach((et, idx) => {
        if (et === 'cartoes') {
            const n = dev ? cartoes.length : Math.min(cartoes.length, Math.max(0, Math.floor(livre * 60 / segC)));
            etapas.cartoes = { total: cartoes.length, n, ids: cartoes.slice(0, n).map(x => x.id), min: n * segC / 60 };
            livre -= etapas.cartoes.min;
        } else if (et === 'revisoes') {
            const minR = dev && dev.custoR != null ? dev.custoR : _orc && _orc.estado.m.tr.v != null ? _orc.estado.m.tr.v : minQ;   /* 57: refazer usa o seu tempo de refazer (59: sem repetir o tempo já guardado) */
            const nR = dev ? Math.max(0, Math.min(revQ, dev.refazer - Math.max(0, refeitasHoje))) : revQ;
            etapas.revisoes = { n: nR, min: nR * minR, deHoje: dev ? dev.refazer : null };
            livre = Math.max(0, livre - etapas.revisoes.min);
        } else {
            let n = Math.max(0, Math.floor(livre / minQ));
            if (dev) n = dev.novas;                                               /* 58: o dever de hoje */
            else if (_orc) n = Math.min(n, Math.max(_orc.metaHoje, 0));
            else if (idx < ordem.length - 1) n = Math.min(n, Math.ceil(ritmo));
            if (limite) n = Math.min(n, limite);
            const rest = Math.max(0, n - feitasHoje);
            etapas.novas = { n, feitas: Math.min(feitasHoje, n), rest, min: rest * (dev && dev.custoQ ? dev.custoQ : minQ) };   /* 59: no dever, já com o tempo de refazer os erros */
            livre -= etapas.novas.min;
        }
    });
    /* 58: dever cumprido e ainda há horário: o extra (o que cabe até o fim do horário de hoje) */
    let extra = 0, deverCumprido = false;
    if (dev && !etapas.novas.rest && !(etapas.revisoes && etapas.revisoes.n) && !(etapas.cartoes && etapas.cartoes.n)) {
        deverCumprido = true;
        const fr = typeof fracaoDoDiaNoPlano === 'function' ? fracaoDoDiaNoPlano(pl) : null;
        if (fr && !fr.depoisDoFim) extra = Math.max(0, Math.floor(minDia * (1 - fr.fracao) / (dev.custoQ || minQ)));
    }
    /* as questões novas que faltam hoje, divididas pelo ranking (depois as outras bancas) */
    const rest = minDia ? (deverCumprido ? extra : etapas.novas.rest) : 0;
    let lista = [];
    if (ativas.length) {
        const cotas = _cotas(rest, ativas.map(p => ({ peso: p.peso, max: p.faltam })));
        ativas.forEach((p, i) => { p.hoje = cotas[i]; lista.push(..._novasDaBanca(p.banca, cotas[i], naoFeitas)); });
    }
    if (lista.length < rest) {                                  /* ranking terminado: as outras bancas, pelo que falta em cada uma */
        const outras = [...faltamPor.keys()].filter(b => !ativas.some(p => p.banca === b));
        const cotas = _cotas(rest - lista.length, outras.map(b => ({ peso: faltamPor.get(b), max: faltamPor.get(b) })));
        outras.forEach((b, i) => lista.push(..._novasDaBanca(b, cotas[i], naoFeitas)));
    }
    /* ordem das questões novas: "como na prova" (padrão) = banca do ranking, edição mais recente, nº crescente;
       "disciplina" = agrupadas pela disciplina, como eram escolhidas */
    if (ordemQuestoesDoPlano(pl) === 'prova') {
        const posB = new Map(); lista.forEach(q => { if (!posB.has(q.b)) posB.set(q.b, posB.size); });
        lista.sort((x, y) => posB.get(x.b) - posB.get(y.b) || y.a.localeCompare(x.a) || (+x.n) - (+y.n));
    }
    lista = lista.map(q => _chaveQ(q.b, q.a, q.n));
    /* situação de cada prova: no ritmo se a parte dela nas questões novas de cada dia de estudo dá conta até a data */
    const diasSem = ORDEM_DIAS.filter(d => minutosDoDia(disp, d) > 0).length;
    let porDia = Math.floor(Math.max(0, minSemana / Math.max(1, diasSem) - (etapas.revisoes.min + etapas.cartoes.min)) / minQ);
    if (limite) porDia = Math.min(porDia, limite);
    /* 58: o selo compara a sua velocidade real (novas da banca nos últimos 7 dias ÷ dias com horário neles)
       com a necessária (a parte da prova na meta ÷ dias de estudo até a data dela) */
    const ini7 = _orcSomar(hoje, -7);
    let dias7 = 0; for (let i = 1; i <= 7; i++) if (minutosDoDia(disp, new Date(_orcSomar(hoje, -i) + 'T12:00:00').getDay()) > 0) dias7++;
    const novas7 = new Map();
    for (const [k, r] of primeirasRespostas()) { const d = isoDoDia(+new Date(r.data)); if (d >= ini7 && d < hoje) { const b = k.split('|')[0]; novas7.set(b, (novas7.get(b) || 0) + 1); } }
    provas.forEach(p => {
        const de = p.data ? Math.max(1, _diasDeEstudoAte(pl, p.data)) : null;
        p.ritmoReal = (novas7.get(p.banca) || 0) / Math.max(1, dias7);
        /* 60: a parte da prova na meta, sem passar das questões dela que existem no CRIVO */
        p.ritmoNec = de ? (Math.min(_orc && _orc.Qrest ? _orc.Qrest * (p.peso || 0) : p.faltam, p.faltam) / de) : null;
        if (!p.faltam) p.situacao = 'concluida';
        else if (p.dias != null && p.dias < 0) p.situacao = 'passou';
        else if (!p.data) p.situacao = 'sem-data';
        else p.situacao = p.ritmoReal >= p.ritmoNec ? 'ritmo' : 'atrasada';
    });
    const principal = provas[0];
    const metaHoje = etapas.cartoes.n + revQ + etapas.novas.n;
    /* 60: o dever pede mais questões novas do que o CRIVO tem agora (aviso; o dever continua pedindo o número cheio) */
    const faltamNoCrivo = dev ? Math.max(0, etapas.novas.rest - lista.length) : 0;
    return { dias: principal && principal.dias != null ? principal.dias : -1, principal, provas, ativas, ordem, etapas, lista, minDia, minSemana, dow,
             minQ, mq, segC, limite, revQ: etapas.revisoes ? etapas.revisoes.n : revQ, revQTotal: revQ, metaHoje, dist: [], cabem: Math.floor(minDia / minQ), dever: dev, deverCumprido, extra, faltamNoCrivo };
}
function questoesDoPlanoDeHoje(pl) { return calcularPlano(pl).lista; }
const _hm = m => m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + Math.round(m % 60) + ' min' : ''}` : `${Math.round(m)} min`;
const _dataBr = iso => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR');
const _dataCurtaPlano = iso => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const SITUACAO = { ritmo: ['no ritmo', 'ok'], atrasada: ['abaixo', 'alerta'], concluida: ['concluída', 'ok'], passou: ['data passou', 'nota'], 'sem-data': ['sem data', 'nota'] };

/* ---------- aba "Plano de estudo": resumo ---------- */
function renderPlano() {
    const el = document.getElementById('painelPlano'), pl = planoAtivo();
    el._calc = null;
    if (!pl) {
        el.innerHTML = '<section class="desemp-bloco plano-vazio"><h2>📆 Plano de estudo</h2>'
            + '<p>Diga quais provas você vai fazer, em ordem de prioridade, e os seus dias e horários. O CRIVO monta o que estudar em cada dia: cartões, revisões e questões novas.</p>'
            + '<button type="button" class="auth-btn home-btn-start" id="planoCriarBtn">Criar plano</button></section>';
        return;
    }
    const c = calcularPlano(pl);
    el._calc = c;
    const hojeTxt = c.minDia ? `${_hm(c.minDia)} (${(disponibilidadeDoPlano(pl)[c.dow] || []).map(x => `${x.ini} às ${x.fim}`).join(', ')})` : '';
    const linha = (i, et) => {
        const e = c.etapas[et];
        const qtd = et === 'cartoes' ? (e.n < e.total ? `${e.n} de ${e.total}` : `${e.n}`) : et === 'revisoes' ? `${e.n}` : `${e.feitas}/${e.n}`;
        return `<div class="plano-etapa"><span class="plano-etapa-n">${i + 1}</span><span>${ETAPAS_PLANO[et]}</span><b>${qtd}</b></div>`;
    };
    let h = '<section class="desemp-bloco plano-hoje"><h2>📆 Hoje</h2>';
    if (!c.minDia) h += '<p class="desemp-nota">Hoje não é dia de estudo no seu plano. Se quiser, faça os cartões e as revisões.</p>';
    else {
        const _o = typeof orcamentoAtual === 'function' ? orcamentoAtual() : null;
        const real = c.dever ? ` · dever de hoje: <b>${_hm(Math.round(c.dever.min))}</b> de estudo (descanso disponível: ${_hm(Math.round(c.dever.descanso))})` : '';
        h += `<p class="desemp-nota">Seus horários hoje: <b>${hojeTxt}</b>${real}</p>`;
    }
    h += '<div class="plano-etapas">' + c.ordem.map((et, i) => linha(i, et)).join('') + '</div>';
    if (c.etapas.cartoes.total > c.etapas.cartoes.n) h += `<p class="desemp-nota">${_plural(c.etapas.cartoes.total - c.etapas.cartoes.n, 'cartão fica', 'cartões ficam')} para amanhã (não cabem no tempo de hoje).</p>`;
    if (c.limite) h += `<p class="desemp-nota">Limite: no máximo ${c.limite} questões novas por dia.</p>`;
    h += `<button type="button" class="auth-btn home-btn-start revisao-iniciar" id="planoComecarBtn">${c.dever && c.deverCumprido ? (c.extra ? '▶ Continuar (extra)' : '✅ Dever de hoje feito') : c.dever ? '▶ Estudar o dever de hoje' : '▶ Estudar o plano de hoje'}</button></section>`;
    h += '<section class="desemp-bloco"><h2>🏁 Provas</h2><div class="plano-provas">' + c.provas.map((p, i) => {
        const [st, cls] = SITUACAO[p.situacao];
        const pct = p.peso ? ` · ${Math.round(p.peso * 100)}% das novas` : '';
        return `<div class="plano-prova"><span class="plano-etapa-n">${i + 1}</span><span class="plano-prova-nome">${escapeHtml(p.banca)}${i === 0 ? ' <span class="plano-principal">principal</span>' : ''}</span>`
            + `<span class="plano-prova-info">${p.data ? `${_dataCurtaPlano(p.data)} · ${p.dias >= 0 ? _plural(p.dias, 'dia', 'dias') : 'passou'}` : 'sem data'}${pct} · ${p.faltam} por fazer`
            + (p.ritmoNec != null && p.faltam ? `<br>seu ritmo: ${String(Math.round(p.ritmoReal * 10) / 10).replace('.', ',')} novas/dia · necessário: ${String(Math.round(p.ritmoNec * 10) / 10).replace('.', ',')}/dia` : '') + '</span>'
            + `<span class="plano-sit ${cls}">${st}</span></div>`;
    }).join('') + '</div>'
        + (c.faltamNoCrivo ? `<p class="desemp-nota aviso-falta-crivo">📚 <b>Faltam questões novas no CRIVO:</b> o dever de hoje pede ${c.etapas.novas.rest} e só há ${c.etapas.novas.rest - c.faltamNoCrivo}. As que faltam ficam pendentes até entrarem provas novas.</p>` : '')
        + `<p class="desemp-nota">${c.dever && c.dever.custoQ ? `Tempo por questão nova: ${_numPlano(c.dever.custoQ)} min (resolver, ler a correção e refazer as erradas); por refação: ${_numPlano(c.dever.custoR)} min; por cartão: ${Math.round(c.dever.custoC * 60)} s` : `Tempo por questão: ${String(c.minQ).replace('.', ',')} min; por cartão: ${c.segC} s`} (medianas dos seus dados).</p></section>`;
    const dias = ORDEM_DIAS.filter(d => (disponibilidadeDoPlano(pl)[d] || []).length).map(d => DIAS_SEMANA[d].slice(0, 3).toLowerCase());
    h += '<section class="desemp-bloco"><h2>⚙️ Seu plano</h2><div class="plano-resumo">'
        + `<div><span>Estudo</span><b>${dias.join(', ') || 'nenhum dia'} · ${_hm(c.minSemana)} por semana</b></div>`
        + `<div><span>Ordem do dia</span><b>${c.ordem.map(x => ETAPAS_PLANO[x].replace(/^\S+\s/, '')).join(' → ')}</b></div>`
        + `<div><span>Limite diário</span><b>${c.limite ? `${c.limite} questões novas` : 'sem limite'}</b></div></div>`
        + '<div class="plano-botoes"><button type="button" class="aparencia-btn" id="planoEditarBtn">✏️ Editar plano</button>'
        + '<button type="button" class="aparencia-btn" id="planoRemoverBtn">Remover plano</button></div></section>';
    el.innerHTML = h;
}
document.getElementById('painelPlano').addEventListener('click', async e => {
    const id = e.target.id;
    if (id === 'planoCriarBtn' || id === 'planoEditarBtn') abrirEdicaoPlano();
    else if (id === 'planoRemoverBtn') {
        if (!confirm('Remover o plano de estudo?')) return;
        progress.plano = { removido: true, atualizado: new Date().toISOString() };
        setDirty(true); salvarBackup(); renderPlano();
    } else if (id === 'planoComecarBtn') await estudarPlanoDeHoje();
});

/* ---------- janela "Editar plano" ---------- */
function abrirEdicaoPlano() {
    const pl = planoAtivo(), bancas = Object.keys(exams || {}).sort();
    const disp = JSON.parse(JSON.stringify(disponibilidadeDoPlano(pl)));
    ORDEM_DIAS.forEach(d => { if (!Array.isArray(disp[d])) disp[d] = []; });
    if (!pl) [1, 2, 3, 4, 5].forEach(d => { disp[d] = [{ ini: '19:00', fim: '21:00' }]; });
    const r = { provas: pl ? provasDoPlano(pl).map(p => ({ banca: p.banca, data: p.data || '' })) : (bancas[0] ? [{ banca: bancas[0], data: '' }] : []),
                ordem: ordemDoDia(pl), disponibilidade: disp, limite: pl && +pl.limiteDiario > 0 ? +pl.limiteDiario : 0, ordemQ: ordemQuestoesDoPlano(pl) };
    const ov = document.createElement('div');
    ov.className = 'modal-overlay'; ov.id = 'planoEdOverlay';
    ov.innerHTML = '<div class="modal plano-ed" role="dialog" aria-modal="true" aria-labelledby="planoEdTit"><div class="plano-ed-topo"><h3 id="planoEdTit">✏️ ' + (pl ? 'Editar plano' : 'Criar plano') + '</h3>'
        + '<button type="button" class="plano-ed-x" data-acao="cancelar" aria-label="Fechar">✕</button></div><div class="plano-ed-corpo"></div>'
        + '<p class="plano-ed-msg" id="planoMsg" role="alert"></p><div class="escolha-botoes"><button type="button" class="aparencia-btn" data-acao="cancelar">Cancelar</button>'
        + '<button type="button" class="auth-btn home-btn-start" id="planoSalvarBtn" data-acao="salvar">Salvar plano</button></div></div>';
    const corpo = ov.querySelector('.plano-ed-corpo');
    const desenhar = () => {
        const pesos = pesosDoRanking(r.provas.length), fora = bancas.filter(b => !r.provas.some(p => p.banca === b));
        const minSem = ORDEM_DIAS.reduce((t, d) => t + minutosDoDia(r.disponibilidade, d), 0);
        corpo.innerHTML = '<section class="plano-ed-bloco"><h4>1. Provas, em ordem de prioridade</h4><p class="desemp-nota">A 1ª é a principal (contagem na página inicial). As questões novas são divididas pela posição.</p>'
            + r.provas.map((p, i) => `<div class="plano-ed-prova" data-i="${i}"><span class="plano-etapa-n">${i + 1}</span><b>${escapeHtml(p.banca)}</b>`
                + `<input type="date" data-campo="data" value="${escapeHtml(p.data)}" min="${isoDoDia(Date.now())}" aria-label="Data da prova ${escapeHtml(p.banca)}">`
                + `<span class="plano-ed-pct">${Math.round(pesos[i] * 100)}%</span>`
                + `<button type="button" data-acao="subir" ${i ? '' : 'disabled'} aria-label="Subir ${escapeHtml(p.banca)}">↑</button><button type="button" data-acao="descer" ${i < r.provas.length - 1 ? '' : 'disabled'} aria-label="Descer ${escapeHtml(p.banca)}">↓</button>`
                + `<button type="button" data-acao="tirar" aria-label="Tirar ${escapeHtml(p.banca)}">✕</button></div>`).join('')
            + (fora.length ? `<div class="plano-ed-incluir"><select id="planoEdNova" aria-label="Prova para incluir">${fora.map(b => `<option>${escapeHtml(b)}</option>`).join('')}</select><button type="button" class="aparencia-btn" data-acao="incluir">+ Incluir prova</button></div>` : '')
            + '<p class="desemp-nota">As bancas fora do ranking entram depois que as do ranking terminarem.</p></section>'
            + '<section class="plano-ed-bloco"><h4>2. Dias e horários</h4><div class="plano-ed-dias">'
            + ORDEM_DIAS.map(d => `<button type="button" class="plano-ed-dia ${r.disponibilidade[d].length ? 'on' : ''}" data-acao="dia" data-dia="${d}" aria-pressed="${!!r.disponibilidade[d].length}" title="${DIAS_SEMANA[d]}">${DIAS_SEMANA[d][0]}</button>`).join('') + '</div>'
            + ORDEM_DIAS.filter(d => r.disponibilidade[d].length).map(d => `<div class="plano-ed-horas" data-dia="${d}"><span class="plano-ed-nome">${DIAS_SEMANA[d].slice(0, 3)}</span><span class="plano-ed-lista">`
                + r.disponibilidade[d].map((x, i) => `<span class="plano-horario"><input type="time" data-campo="ini" data-i="${i}" value="${escapeHtml(x.ini)}" aria-label="${DIAS_SEMANA[d]}: início"> às `
                    + `<input type="time" data-campo="fim" data-i="${i}" value="${escapeHtml(x.fim)}" aria-label="${DIAS_SEMANA[d]}: fim"><button type="button" data-acao="del" data-i="${i}" aria-label="Remover horário">×</button></span>`).join('')
                + `<button type="button" class="plano-ed-mais" data-acao="add" aria-label="Mais um horário na ${DIAS_SEMANA[d]}">+ horário</button></span></div>`).join('')
            + `<p class="desemp-nota plano-total">Total: <b>${_hm(minSem)} por semana</b></p>`
            + `<p class="plano-aviso-horas" ${avisoDeHorarios(r.disponibilidade) ? '' : 'hidden'}>${escapeHtml(avisoDeHorarios(r.disponibilidade))} Coloque só as horas em que você realmente estuda: com horários a mais, as metas e o limite de cartões ficam folgados demais.</p></section>`
            + '<section class="plano-ed-bloco"><h4>3. Ordem do dia</h4><p class="desemp-nota">Cada etapa usa o tempo de que precisa; a seguinte fica com o que sobra.</p>'
            + r.ordem.map((et, i) => `<div class="plano-ed-ordem" data-i="${i}"><span class="plano-etapa-n">${i + 1}</span><span>${ETAPAS_PLANO[et]}</span>`
                + `<button type="button" data-acao="osubir" ${i ? '' : 'disabled'} aria-label="Subir ${ETAPAS_PLANO[et]}">↑</button><button type="button" data-acao="odescer" ${i < 2 ? '' : 'disabled'} aria-label="Descer ${ETAPAS_PLANO[et]}">↓</button></div>`).join('') + '</section>'
            + '<section class="plano-ed-bloco"><h4>4. Limite diário (opcional)</h4>'
            + `<label class="plano-check"><span><input type="checkbox" id="planoLimiteChk" ${r.limite ? 'checked' : ''}> No máximo <input type="number" id="planoLimite" min="1" max="500" value="${r.limite || 30}" aria-label="Máximo de questões novas por dia"> questões novas por dia</span></label></section>`
            + '<section class="plano-ed-bloco"><h4>5. Ordem das questões novas</h4><p class="desemp-nota">Quais questões entram continua igual (pelo peso de cada disciplina na prova); aqui você escolhe a ordem em que aparecem. Com o embaralhar ligado na resolução, elas vêm embaralhadas.</p>'
            + [['prova', 'Como na prova', 'Edição mais recente primeiro, do nº 1 em direção ao 100.'], ['disciplina', 'Agrupadas por disciplina', 'Todas de uma disciplina, depois a próxima.']]
                .map(([v, t, d]) => `<label class="plano-ordemq ${r.ordemQ === v ? 'on' : ''}"><input type="radio" name="planoOrdemQ" value="${v}" ${r.ordemQ === v ? 'checked' : ''}><span><b>${t}</b><small>${d}</small></span></label>`).join('')
            + '</section>';
    };
    const lerCampos = () => {
        corpo.querySelectorAll('.plano-ed-prova').forEach(l => { r.provas[+l.dataset.i].data = l.querySelector('input[type=date]').value || ''; });
        corpo.querySelectorAll('.plano-ed-horas').forEach(l => {
            const d = +l.dataset.dia;
            l.querySelectorAll('input[type=time]').forEach(inp => { const x = r.disponibilidade[d][+inp.dataset.i]; if (x) x[inp.dataset.campo] = inp.value; });
        });
        const lim = parseInt(corpo.querySelector('#planoLimite').value);
        r.limite = corpo.querySelector('#planoLimiteChk').checked && lim > 0 ? Math.min(500, lim) : 0;
        const oq = corpo.querySelector('input[name="planoOrdemQ"]:checked'); if (oq) r.ordemQ = oq.value;
    };
    const fechar = () => { ov.remove(); document.removeEventListener('keydown', esc, true); };
    const esc = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); fechar(); } };
    const msg = t => { ov.querySelector('#planoMsg').textContent = t; };
    ov.addEventListener('change', ev => {
        lerCampos();
        if (ev.target.type === 'time') {
            const t = ov.querySelector('.plano-total b'); if (t) t.textContent = `${_hm(ORDEM_DIAS.reduce((s, d) => s + minutosDoDia(r.disponibilidade, d), 0))} por semana`;
            const av = ov.querySelector('.plano-aviso-horas'), txt = avisoDeHorarios(r.disponibilidade);
            if (av) { av.hidden = !txt; av.textContent = txt + (txt ? ' Coloque só as horas em que você realmente estuda: com horários a mais, as metas e o limite de cartões ficam folgados demais.' : ''); }
        }
        if (ev.target.id === 'planoLimiteChk' && ev.target.checked) ov.querySelector('#planoLimite').focus();
        if (ev.target.name === 'planoOrdemQ') ov.querySelectorAll('.plano-ordemq').forEach(l => l.classList.toggle('on', l.contains(ev.target)));
    });
    ov.addEventListener('click', ev => {
        if (ev.target === ov) return fechar();
        const b = ev.target.closest('button[data-acao]');
        if (!b) return;
        lerCampos();
        const a = b.dataset.acao, i = +(b.closest('[data-i]') || {}).dataset?.i;
        if (a === 'cancelar') return fechar();
        if (a === 'subir' || a === 'descer') { const j = a === 'subir' ? i - 1 : i + 1; [r.provas[i], r.provas[j]] = [r.provas[j], r.provas[i]]; }
        else if (a === 'tirar') r.provas.splice(i, 1);
        else if (a === 'incluir') { const v = ov.querySelector('#planoEdNova').value; if (v) r.provas.push({ banca: v, data: '' }); }
        else if (a === 'osubir' || a === 'odescer') { const j = a === 'osubir' ? i - 1 : i + 1; [r.ordem[i], r.ordem[j]] = [r.ordem[j], r.ordem[i]]; }
        else if (a === 'dia') { const d = +b.dataset.dia; r.disponibilidade[d] = r.disponibilidade[d].length ? [] : [{ ini: '19:00', fim: '21:00' }]; }
        else if (a === 'add' || a === 'del') {
            const d = +b.closest('.plano-ed-horas').dataset.dia, lista = r.disponibilidade[d];
            if (a === 'del') lista.splice(+b.dataset.i, 1);
            else { const u = lista[lista.length - 1], f = u ? _min(u.fim) : 7 * 60; const g = Math.min(f + 60, 23 * 60 + 59); lista.push({ ini: u ? u.fim : '07:00', fim: `${String(Math.floor(g / 60)).padStart(2, '0')}:${String(g % 60).padStart(2, '0')}` }); }
        } else if (a === 'salvar') {
            if (!r.provas.length) return msg('Inclua pelo menos uma prova.');
            if (!r.provas[0].data) return msg(`Escolha a data da prova principal (${r.provas[0].banca}).`);
            const hoje = isoDoDia(Date.now());
            const passada = r.provas.find(p => p.data && p.data < hoje);
            if (passada) return msg(`A data da ${passada.banca} já passou. Escolha hoje ou uma data futura.`);
            for (const d of ORDEM_DIAS) for (const x of r.disponibilidade[d]) {
                if (_min(x.ini) == null || _min(x.fim) == null || _min(x.fim) <= _min(x.ini)) return msg(`${DIAS_SEMANA[d]}: o fim de cada horário deve ser depois do início.`);
            }
            if (!ORDEM_DIAS.some(d => r.disponibilidade[d].length)) return msg('Marque pelo menos um dia de estudo.');
            if (corpo.querySelector('#planoLimiteChk').checked && !r.limite) return msg('Informe o número máximo de questões novas por dia.');
            /* atualização 55: desde quando valem estes horários (o estudo efetivo só mede os dias depois disso) */
            const _mesmos = pl && JSON.stringify(disponibilidadeDoPlano(pl)) === JSON.stringify(r.disponibilidade);
            const horariosDesde = (_mesmos && (pl.horariosDesde || pl.atualizado)) || new Date().toISOString();
            progress.plano = { provas: r.provas.map(p => ({ banca: p.banca, data: p.data || '' })), prova: r.provas[0].banca, data: r.provas[0].data, priorizar: true, horariosDesde,
                               ordem: r.ordem.slice(), disponibilidade: JSON.parse(JSON.stringify(r.disponibilidade)), limiteDiario: r.limite || null, ordemQuestoes: r.ordemQ,
                               atualizado: new Date().toISOString() };
            /* 57: histórico do plano (o plano anterior fica guardado com a data) */
            if (typeof registrarMudancaNoPlano === 'function') {
                if (typeof garantirHistoricoDoPlano === 'function' && pl) { const novo = progress.plano; progress.plano = pl; garantirHistoricoDoPlano(); progress.plano = novo; }
                const so = x => x && JSON.stringify([x.provas, x.disponibilidade, x.ordem, x.limiteDiario || null, x.ordemQuestoes || 'prova']);
                if (!pl || so(pl) !== so(progress.plano)) registrarMudancaNoPlano(pl ? 'plano' : 'criado', pl || null, progress.plano);
                if (typeof recalcularDeverDeHoje === 'function') recalcularDeverDeHoje();   /* 58: salvar o plano recalcula o dever de hoje */
            }
            setDirty(true); salvarBackup();
            fechar(); renderPlano(); atualizarMetaDoPlano();
            return;
        }
        desenhar();
    });
    document.addEventListener('keydown', esc, true);
    desenhar();
    document.body.appendChild(ov);
}

/* ---------- sessão guiada: "Estudar o plano de hoje" ---------- */
/* Passa pelas etapas na ordem do plano. Ao terminar uma etapa, uma tela curta mostra a próxima (Continuar ou
   Parar por hoje). Saindo no meio, o botão continua de onde parou (as etapas já feitas ficam vazias). */
let planoGuiado = null;
function _itensDaEtapa(et, c) {
    if (et === 'cartoes') return c.etapas.cartoes.ids.length;
    if (et === 'revisoes') return c.dever ? c.etapas.revisoes.n : contarRevisoesPendentes();
    return c.lista.length;
}
async function estudarPlanoDeHoje() {
    const pl = planoAtivo();
    if (!pl) { await abrirTelaDesempenho('plano'); return; }
    planoGuiado = { i: -1 };
    await _proximaEtapaPlano();
}
async function _proximaEtapaPlano() {
    const pl = planoAtivo();
    if (!planoGuiado || !pl) return;
    const c = calcularPlano(pl);
    while (++planoGuiado.i < c.ordem.length) {
        const et = c.ordem[planoGuiado.i];
        if (_itensDaEtapa(et, c) > 0) return _iniciarEtapaPlano(et, c);
    }
    if (c.dever && c.deverCumprido && c.extra > 0 && !planoGuiado.extra) {
        planoGuiado = { i: Math.max(-1, c.ordem.indexOf('novas') - 1), extra: true };
        _telaPlano('🎉 Dever de hoje cumprido', `Ainda cabem cerca de ${_plural(c.extra, 'questão', 'questões')} no seu horário de hoje. O extra deixa os próximos dias mais leves.`, true);
        return;
    }
    planoGuiado = null;
    _telaPlano(c.dever ? '🎉 Dever de hoje cumprido' : '🎉 Plano de hoje concluído', c.dever ? 'Você fez o dever de hoje. Bom descanso!' : 'Você fez tudo o que o plano pedia para hoje.', null);
}
async function _iniciarEtapaPlano(et, c) {
    planoGuiado.etapa = et;
    if (et === 'cartoes') { planoGuiado.ids = c.etapas.cartoes.ids.slice(); await abrirTelaCartoes(); iniciarSessaoCartoes(planoGuiado.ids.slice()); }
    else if (et === 'revisoes') { await abrirTelaRevisao(); document.getElementById('revIniciarBtn').click(); }
    else {
        planoGuiado.lista = c.lista.slice();
        if (filtros && filtros.embaralhar) planoGuiado.lista = embaralharComSemente(planoGuiado.lista, filtros.semente || 1);   /* o botão embaralhar vale também para o plano */
        await estudarGrupo(planoGuiado.lista, 'Plano de hoje');
    }
}
function _etapaTerminou() {
    const g = planoGuiado, hoje = isoDoDia(Date.now());
    if (!g || !g.etapa) return false;
    if (g.etapa === 'cartoes') return !cartEmSessao && g.ids.every(id => { const c = progress.cartoes[id]; return !c || (c.revisoes || []).some(r => isoDoDia(+new Date(r.data)) === hoje); });
    if (g.etapa === 'revisoes') return contarRevisoesPendentes() === 0;
    return g.lista.every(k => { const [b, a, n] = k.split('|'); return isRealizada(b, a, n); });
}
function _telaPlano(titulo, texto, proxima) {
    document.getElementById('planoTransicao')?.remove();
    const ov = document.createElement('div');
    ov.className = 'modal-overlay'; ov.id = 'planoTransicao';
    ov.innerHTML = `<div class="modal plano-transicao" role="dialog" aria-modal="true" aria-labelledby="planoTrTit"><h3 id="planoTrTit">${titulo}</h3><p>${texto}</p>`
        + '<div class="escolha-botoes">' + (proxima ? '<button type="button" class="aparencia-btn" data-acao="parar">Parar por hoje</button><button type="button" class="auth-btn home-btn-start" data-acao="continuar">Continuar</button>'
            : '<button type="button" class="auth-btn home-btn-start" data-acao="parar">Fechar</button>') + '</div></div>';
    ov.addEventListener('click', async e => {
        const a = e.target.closest('button[data-acao]')?.dataset.acao;
        if (!a) return;
        ov.remove();
        if (a === 'continuar') await _proximaEtapaPlano();
        else { planoGuiado = null; showHome(); showScreen(authScreen); }
    });
    document.body.appendChild(ov);
    ov.querySelector('button[data-acao]:last-child').focus();
}
setInterval(() => {
    if (!planoGuiado || !planoGuiado.etapa || document.getElementById('planoTransicao') || !_etapaTerminou()) return;
    const feita = planoGuiado.etapa, pl = planoAtivo();
    planoGuiado.etapa = null;
    if (!pl) { planoGuiado = null; return; }
    const c = calcularPlano(pl);
    const prox = c.ordem.slice(planoGuiado.i + 1).find(et => _itensDaEtapa(et, c) > 0);
    if (!prox) {
        planoGuiado = null;
        if (c.dever && c.deverCumprido && c.extra > 0) { planoGuiado = { i: -1 }; _proximaEtapaPlano(); return; }   /* 60: oferece o extra, como no fim do dever */
        _telaPlano(c.dever ? (c.deverCumprido ? '🎉 Dever de hoje cumprido' : `${ETAPAS_PLANO[feita]}: feito ✓`) : '🎉 Plano de hoje concluído',
            c.dever && !c.deverCumprido ? (c.faltamNoCrivo ? 'Faltam questões novas no CRIVO para completar o dever de hoje: as que faltam ficam pendentes até entrarem provas novas.' : 'Era a última etapa de hoje.') : `${ETAPAS_PLANO[feita]}: feito ✓. Era a última etapa de hoje.`, null);
        return;
    }
    _telaPlano(`${ETAPAS_PLANO[feita]}: feito ✓`, `Próximo: ${ETAPAS_PLANO[prox]} (${_itensDaEtapa(prox, c)}).`, prox);
}, 1000);

/* ---------- página inicial: contagem da prova principal, andamento de hoje e botão do plano ---------- */
function _feitosHoje() {
    const hoje = isoDoDia(Date.now());
    const cartoes = Object.values(progress.cartoes || {}).filter(c => c && (c.revisoes || []).some(r => isoDoDia(+new Date(r.data)) === hoje)).length;
    return cartoes + questoesDeHoje();
}
function atualizarMetaDoPlano() {
    const box = document.getElementById('planoHome');
    if (!box) return;
    const pl = planoAtivo();
    if (!currentRA || !pl || !Object.keys(exams || {}).length) { box.hidden = true; return; }
    try {
        const c = calcularPlano(pl), p = c.principal;
        document.getElementById('metaPlanoHoje').innerHTML = p.dias >= 0
            ? `📅 Faltam <b>${_plural(p.dias, 'dia', 'dias')}</b> para a ${escapeHtml(p.banca)} (${_dataCurtaPlano(p.data)})` : `📅 A data da ${escapeHtml(p.banca)} já passou: atualize o plano`;
        const feitos = _feitosHoje(), restam = c.etapas.cartoes.n + c.revQ + c.etapas.novas.rest, total = feitos + restam;
        document.getElementById('planoHomeTexto').textContent = total ? `Hoje: ${Math.min(feitos, total)} de ${total} itens do ${c.dever ? 'dever' : 'plano'}${!restam ? ' ✅' : ''}` : 'Hoje: nada programado';
        document.getElementById('planoHomeBarra').style.width = `${total ? Math.round(100 * Math.min(feitos, total) / total) : 0}%`;
        const nomeP = c.dever ? 'o dever de hoje' : 'o plano de hoje';
        document.getElementById('planoHomeBtn').textContent = restam ? (feitos ? `▶ Continuar ${nomeP}` : `▶ Estudar ${nomeP}`) : c.extra > 0 ? '▶ Continuar (extra)' : `✅ ${c.dever ? 'Dever' : 'Plano'} de hoje feito`;
        box.hidden = false;
    } catch (e) { box.hidden = true; console.warn('plano:', e); }
}
document.getElementById('metaPlanoHoje')?.addEventListener('click', () => abrirTelaDesempenho('plano'));
document.getElementById('planoHomeBtn')?.addEventListener('click', () => estudarPlanoDeHoje());
const _showHomePlano = showHome;
showHome = function () { _showHomePlano(); setTimeout(atualizarMetaDoPlano, 0); };

/* ---------- filtro "Questões do plano de hoje" (painel Filtros da barra inferior) ---------- */
const soPlanoHoje = document.getElementById('soPlanoHoje');
const _ehPlanoHoje = () => !!(Array.isArray(filtros.lista) && filtros.lista.length && /^Plano de hoje/.test(filtros.listaNome || ''));
const _atualizarFiltrosAtivosPlano = atualizarFiltrosAtivos;
atualizarFiltrosAtivos = function () {
    _atualizarFiltrosAtivosPlano();
    const on = _ehPlanoHoje();
    soPlanoHoje.checked = on;
    if (on) filtrosAtivos.textContent = String((parseInt(filtrosAtivos.textContent) || 0) + 1);
};
soPlanoHoje.addEventListener('change', async () => {
    if (!soPlanoHoje.checked) {
        restaurarFiltrosAnteriores(); renderAllFilterUI(); await rebuildQuestoes();
        return;
    }
    const pl = planoAtivo();
    if (!pl) { soPlanoHoje.checked = false; alert('Você ainda não tem um plano de estudo. Crie o seu em Desempenho → Plano.'); return; }
    const lista = calcularPlano(pl).lista;
    if (!lista.length) { soPlanoHoje.checked = false; alert('Não há questões novas do plano para hoje.'); return; }
    await estudarGrupo(lista, 'Plano de hoje');
});
