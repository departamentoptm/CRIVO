/* ============================================================
   CARTÕES DOS GRIFOS (revisão dentro do CRIVO, sem precisar do Anki)
   Cada par de grifos com o mesmo número numa questão (um ou mais trechos "frente" e um ou mais "verso")
   vira um cartão nos dois sentidos: frente → verso e verso → frente, como o tipo "Basic (and reversed card)"
   do Anki. Trechos marcados como "Cloze" viram cartões de lacuna (um sentido só): a frase em volta do trecho
   aparece com ele escondido; trechos cloze com o mesmo número formam um só cartão, mesmo em frases diferentes
   (as frases são juntadas). Os cartões têm fila própria ("Cartões de hoje") e usam o mesmo FSRS-6 das questões, com as notas
   Errei, Difícil, Bom e Fácil.
   O cartão é identificado pela questão, pelo número e pelo sentido. Se o texto dos grifos daquele número mudar
   (um grifo novo, um grifo apagado, grifos juntados de outro aparelho), o cartão continua o mesmo, com o texto
   atualizado e o histórico de revisões mantido. Só fica "sem grifo de origem" se não sobrar par frente/verso
   com aquele número. Cartões antigos (identificados também pelo texto) são juntados no cartão da questão e
   número, somando as revisões. Um cartão apagado volta, sem o histórico, se o texto dos grifos mudar.
   As revisões ficam em progress.cartoes e são somadas entre aparelhos na sincronização com o Drive.
   ============================================================ */
/* Grifo dentro de grifo. "dentro" = as posições do grifo menor ficam dentro das do maior (mesma questão).
   - Verso dentro da frente: na frente, o trecho do verso vira "[...]"; todos os versos vão juntos no verso.
   - Cloze dentro de cloze (mesmo número): o de fora é o contexto e cada um de dentro é uma lacuna, com um
     cartão para cada lacuna (como c1, c2… do Anki); as outras lacunas aparecem destacadas de leve. */
const _dentro = (a, b) => a.dentroDe ? a.dentroDe === b.id : a !== b && (+a.startOffset || 0) >= (+b.startOffset || 0) && (+a.endOffset || 0) <= (+b.endOffset || 0)
    && (+a.endOffset || 0) > (+a.startOffset || 0) && ((+a.startOffset || 0) > (+b.startOffset || 0) || (+a.endOffset || 0) < (+b.endOffset || 0));
/* texto do grifo de fora com os de dentro marcados: devolve o texto (espaços juntados) e onde cada um ficou */
function textoComMarcas(fora, dentro) {
    const bruto = String(fora.bruto || fora.texto || ''), ini0 = +fora.startOffset || 0;
    const pos = dentro.map(g => {
        let a = g.dentroDe === fora.id && g.posNoFora != null ? +g.posNoFora : (+g.startOffset || 0) - ini0, alvo = String(g.bruto || g.texto || '');
        if (bruto.slice(a, a + alvo.length) !== alvo) a = bruto.indexOf(alvo);           /* posições antigas: procura o texto */
        return a < 0 ? null : { g, a, b: a + alvo.length };
    }).filter(Boolean).sort((x, y) => x.a - y.a);
    let out = '', esp = false; const marcas = pos.map(p => ({ g: p.g, ini: 0, fim: 0 }));
    for (let i = 0; i <= bruto.length; i++) {
        pos.forEach((p, k) => { if (p.a === i) marcas[k].ini = out.length; if (p.b === i) marcas[k].fim = out.length; });
        if (i === bruto.length) break;
        if (/\s/.test(bruto[i])) { if (!esp && out.length) out += ' '; esp = true; } else { out += bruto[i]; esp = false; }
    }
    const t = out.trimEnd();
    return { texto: t, marcas: marcas.map(m => ({ g: m.g, ini: Math.min(m.ini, t.length), fim: Math.min(m.fim, t.length) })).filter(m => m.fim > m.ini) };
}
function _semVersosDentro(f, versos) {
    const dentro = versos.filter(v => _dentro(v, f));
    if (!dentro.length) return f.texto;
    const r = textoComMarcas(f, dentro);
    let o = '', p = 0;
    r.marcas.forEach(m => { if (m.ini >= p) { o += r.texto.slice(p, m.ini) + '[...]'; p = m.fim; } });
    return (o + r.texto.slice(p)).replace(/\s+/g, ' ').trim();
}
/* pares completos dos grifos atuais: id do cartão -> dados (um id por sentido) */
function paresDosGrifos() {
    const porNumero = new Map();
    for (const g of progress.grifados || []) {
        if (!g || !g.numero || (g.lado !== 'frente' && g.lado !== 'verso')) continue;
        const k = `${g.prova}|${g.ano}|${g.questao}|${g.numero}`;
        if (!porNumero.has(k)) porNumero.set(k, { frente: [], verso: [] });
        porNumero.get(k)[g.lado].push(g);
    }
    /* em ordem no texto; o mesmo trecho grifado em dois aparelhos conta uma vez */
    const unicos = lista => [...new Map(lista.map(x => [`${x.startOffset || 0}|${x.texto}`, x])).values()]
        .sort((a, b) => (a.startOffset || 0) - (b.startOffset || 0));
    const ordenar = lista => unicos(lista).map(x => x.texto);
    const pares = new Map();
    for (const [k, p] of porNumero) {
        if (!p.frente.length || !p.verso.length) continue;
        /* um lado dentro do outro: o de fora mostra "[...]" no lugar do de dentro (vale nos dois sentidos) */
        const frente = unicos(p.frente).map(f => _semVersosDentro(f, p.verso)), verso = unicos(p.verso).map(v => _semVersosDentro(v, p.frente));
        const [prova, ano, questao, numero] = k.split('|');
        for (const dir of ['fv', 'vf']) pares.set(`${k}|${dir}`, { prova, ano, questao, numero, dir, frente, verso });
    }
    /* cloze: cada número vira um cartão (um sentido só). O cartão mostra a(s) frase(s) dos trechos desse número,
       juntas como se fossem uma, com esses trechos em lacuna; trechos cloze de outros números na mesma frase
       aparecem destacados de leve. */
    const clozePorQ = new Map();
    for (const g of progress.grifados || []) {
        if (!g || !g.numero || g.lado !== 'cloze') continue;
        const kq = `${g.prova}|${g.ano}|${g.questao}`;
        if (!clozePorQ.has(kq)) clozePorQ.set(kq, []);
        clozePorQ.get(kq).push(g);
    }
    const fraseDe = g => g.frase && g.frase.texto ? g.frase : { texto: g.texto || '', ini: 0, fim: (g.texto || '').length };
    for (const [kq, gs] of clozePorQ) {
        const [prova, ano, questao] = kq.split('|');
        for (const numero of [...new Set(gs.map(g => String(g.numero)))]) {
            let meus = gs.filter(g => String(g.numero) === numero).sort((a, b) => (a.startOffset || 0) - (b.startOffset || 0));
            /* contexto com lacunas dentro: um cartão por lacuna */
            const contextos = meus.filter(o => meus.some(i => _dentro(i, o)) && !meus.some(o2 => _dentro(o, o2)));
            const usados = new Set();
            for (const ctx of contextos) {
                const lacunas = meus.filter(i => _dentro(i, ctx));
                const r = textoComMarcas(ctx, lacunas);
                usados.add(ctx); lacunas.forEach(i => usados.add(i));
                for (const m of r.marcas) {
                    const frase = { texto: r.texto, marcas: r.marcas.map(x => ({ ini: x.ini, fim: x.fim, alvo: x.g === m.g, n: +numero })) };
                    const fr = (() => { let o = '', p = 0; frase.marcas.forEach(x => { o += frase.texto.slice(p, x.ini) + (x.alvo ? '[...]' : frase.texto.slice(x.ini, x.fim)); p = x.fim; }); return o + frase.texto.slice(p); })();
                    pares.set(`${kq}|${numero}|cz|${m.g.id}`, { prova, ano, questao, numero, dir: 'cz', tipo: 'cloze', frente: [fr], verso: [m.g.texto], frases: [frase] });
                }
            }
            meus = meus.filter(g => !usados.has(g));
            if (!meus.length) continue;
            const textos = [...new Set(meus.map(g => fraseDe(g).texto))].filter(Boolean);
            const frases = textos.map(texto => {
                const marcas = new Map();
                gs.forEach(g => { const f = fraseDe(g); if (f.texto === texto && f.fim > f.ini) marcas.set(`${f.ini}|${f.fim}`, { ini: f.ini, fim: f.fim, alvo: String(g.numero) === numero, n: +g.numero }); });
                return { texto, marcas: [...marcas.values()].sort((a, b) => a.ini - b.ini) };
            });
            if (!frases.length) continue;
            const frente = frases.map(f => { let o = '', p = 0; f.marcas.forEach(m => { o += f.texto.slice(p, m.ini) + (m.alvo ? '[...]' : f.texto.slice(m.ini, m.fim)); p = m.fim; }); return o + f.texto.slice(p); });
            pares.set(`${kq}|${numero}|cz`, { prova, ano, questao, numero, dir: 'cz', tipo: 'cloze', frente, verso: meus.map(g => g.texto), frases });
        }
    }
    return pares;
}
const _baseCartao = id => String(id).replace(/\|(fv|vf|cz)(\|[^|]*)?$/, '');
function cartaoApagado(c) { return !!(c && c.apagado && !(c.reativado && c.reativado > c.apagado)); }
/* ids antigos "prova|ano|questão|número|sentido|texto" -> "prova|ano|questão|número|sentido", somando as revisões */
function migrarIdsCartoes() {
    const grupos = {};
    let mudou = false;
    for (const [id, c] of Object.entries(progress.cartoes || {})) {
        if (!c || typeof c !== 'object') continue;
        const m = id.match(/^(.*\|(?:fv|vf))\|[^|]*$/);
        const novo = m ? m[1] : id;
        if (novo !== id) mudou = true;
        (grupos[novo] ||= []).push(c);
    }
    if (!mudou) return false;
    const r = {};
    for (const [id, lista] of Object.entries(grupos)) {
        if (lista.length === 1) { r[id] = lista[0]; continue; }
        const vivos = lista.filter(c => !cartaoApagado(c)), fonte = vivos.length ? vivos : lista;
        const revs = new Map();
        fonte.forEach(c => (c.revisoes || []).forEach(v => { if (v && v.data) revs.set(v.data + '|' + v.nota, v); }));
        const x = Object.assign({}, fonte.reduce((a, b) => String(b.criado || '') > String(a.criado || '') ? b : a));
        x.revisoes = [...revs.values()].sort((p, q) => new Date(p.data) - new Date(q.data));
        x.criado = fonte.map(c => c.criado).filter(Boolean).sort()[0] || x.criado;
        if (vivos.length) { delete x.apagado; delete x.reativado; }
        else x.apagado = lista.map(c => c.apagado).filter(Boolean).sort().pop();
        r[id] = x;
    }
    progress.cartoes = r;
    return true;
}
/* cria no progresso os cartões dos pares novos e atualiza o texto dos que mudaram; devolve os pares atuais */
function sincronizarCartoes() {
    const pares = paresDosGrifos();
    if (!progress.cartoes || typeof progress.cartoes !== 'object') progress.cartoes = {};
    let mudou = migrarIdsCartoes();
    const agora = new Date().toISOString();
    const mesmo = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
    for (const [id, p] of pares) {
        const c = progress.cartoes[id];
        if (!c) { progress.cartoes[id] = Object.assign({}, p, { criado: agora, revisoes: [] }); mudou = true; continue; }
        if (mesmo(c.frente, p.frente) && mesmo(c.verso, p.verso) && mesmo(c.frases, p.frases)) continue;
        if (cartaoApagado(c)) c.reativado = agora;          /* apagado e o texto mudou: volta como cartão novo */
        c.frente = p.frente; c.verso = p.verso; if (p.frases) c.frases = p.frases; mudou = true;
    }
    if (mudou) { setDirty(true); salvarBackup(); }
    return pares;
}
function estadoCartao(c) {
    let s = null;
    const desde = c.reativado && c.apagado ? c.reativado : '';
    for (const v of c.revisoes || []) {
        if (desde && String(v.data) < desde) continue;
        const t = +new Date(v.data), g = +v.nota;
        if (t && g >= 1 && g <= 4) s = fsrsRevisar(s ? { ...s } : null, g, t);
    }
    return s;
}
function listarCartoes() {
    const atuais = sincronizarCartoes();
    return Object.entries(progress.cartoes || {})
        .filter(([, c]) => c && !cartaoApagado(c))
        .map(([id, c]) => ({ id, c, orfao: !atuais.has(id), estado: estadoCartao(c) }));
}
/* vencidos (os mais atrasados primeiro) e depois os novos, na ordem em que foram criados */
function cartoesDeHoje() {
    const fim = fimDeHoje();
    return listarCartoes().filter(x => !x.estado || x.estado.proxima <= fim).sort((a, b) => {
        if (!!a.estado !== !!b.estado) return a.estado ? -1 : 1;
        if (a.estado) return a.estado.proxima - b.estado.proxima;
        return String(a.c.criado).localeCompare(String(b.c.criado)) || a.id.localeCompare(b.id);
    });
}

const cartoesScreen = document.getElementById('cartoesScreen');
const cartoesBtnHome = document.getElementById('cartoesBtnHome');
const cartDataInput = document.getElementById('cartDataInput');
let cartDiaSel = null, cartFila = [], cartFeitos = 0, cartMostrando = false, cartEmSessao = false;

function atualizarContagemCartoes() {
    if (!cartoesBtnHome || !currentRA) return;
    const n = cartoesDeHoje().length;
    cartoesBtnHome.textContent = `🃏 Cartões dos grifos${n ? ` - ${n} para hoje` : ''}`;
}
const _showHomeCartoes = showHome;
showHome = function () { _showHomeCartoes(); try { atualizarContagemCartoes(); } catch (e) { console.warn('cartões:', e); } };

/* cartões de um dia: hoje = vencidos e novos; dia futuro = os programados para ele; dia passado = os revisados nele */
function listarCartoesDoDia(dia) {
    const hoje = isoDoDia(Date.now());
    if (dia === hoje) return cartoesDeHoje();
    const todos = listarCartoes();
    if (dia > hoje) return todos.filter(x => x.estado && isoDoDia(x.estado.proxima) === dia)
        .sort((a, b) => a.estado.proxima - b.estado.proxima);
    const out = [];
    for (const x of todos) {
        const doDia = (x.c.revisoes || []).filter(v => isoDoDia(+new Date(v.data)) === dia);
        if (doDia.length) out.push(Object.assign({}, x, { notaDoDia: +doDia[doDia.length - 1].nota, quando: doDia[doDia.length - 1].data }));
    }
    return out.sort((a, b) => String(a.quando).localeCompare(String(b.quando)));
}

/* assunto específico da questão (resumo do catálogo de temas, dados/<BANCA>/temas.json), carregado quando
   os cartões são abertos; só o resumo fica na memória */
const _resumosCatalogo = {}, _catalogoPedido = {};
function carregarResumos(bancas) {
    return Promise.all([...new Set(bancas)].filter(Boolean).map(b => _catalogoPedido[b] || (_catalogoPedido[b] =
        fetch(`dados/${encodeURIComponent(b)}/temas.json`, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(d => {
            const q = (d && (d.questoes || d)) || {};
            for (const [id, x] of Object.entries(q)) if (x && x.resumo) _resumosCatalogo[id] = String(x.resumo);
        }).catch(() => { delete _catalogoPedido[b]; }))));
}
function resumoDe(banca, ano, num) { return _resumosCatalogo[`${banca}-${ano}-Q${num}`] || ''; }
/* cabeçalho do cartão (fica acima da frente e do verso): disciplina · tema, o assunto da questão e a origem */
function cabecalhoCartao(c) {
    const disc = disciplinaDe(c.prova, c.ano, c.questao), tema = temaDe(c.prova, c.ano, c.questao), res = resumoDe(c.prova, c.ano, c.questao);
    const tipo = c.dir === 'cz' ? 'cloze' : c.dir === 'vf' ? 'verso → frente' : 'frente → verso';
    /* cada parte pode ser ocultada pelo 👁 do cartão (js/app/19); a escolha vale para todos os cartões */
    return (disc || tema ? `<div class="cartao-cab-tema">${disc ? `<b class="cab-disciplina">${escapeHtml(disc)}</b>` : ''}`
            + `${disc && tema ? '<span class="cab-sep"> · </span>' : ''}${tema ? `<span class="cab-tema">${escapeHtml(tema)}</span>` : ''}</div>` : '')
        + (res ? `<div class="cartao-cab-resumo cab-assunto">${escapeHtml(res)}</div>` : '')
        + `<div class="cartao-cab-origem cab-origem">${escapeHtml(c.prova)} ${escapeHtml(c.ano)} · Questão ${escapeHtml(c.questao)} · cartão nº ${escapeHtml(c.numero)} · ${tipo}</div>`;
}
const _paraHtml = linhas => linhas.map(t => escapeHtml(t)).join('<br><br>');
function _rotuloCartao(c) {
    const disc = disciplinaDe(c.prova, c.ano, c.questao);
    return `${escapeHtml(c.prova)} ${escapeHtml(c.ano)} - Q${escapeHtml(c.questao)}${disc ? ' - ' + escapeHtml(disc) : ''}`
        + ` · cartão nº ${escapeHtml(c.numero)} · ${c.dir === 'cz' ? 'cloze' : c.dir === 'vf' ? 'verso → frente' : 'frente → verso'}`;
}
/* cloze na tela: a frase num tom claro da cor do número; o trecho em lacuna "[...]" (ou, na resposta, num tom
   mais escuro); trechos cloze de outros números, destacados de leve */
function _corDoNumero(n) { return PALETA_CORES[(((+n || 1) - 1) % PALETA_CORES.length + PALETA_CORES.length) % PALETA_CORES.length]; }
function clozeHtml(c, revelar) {
    const k = _corDoNumero(c.numero);
    return (c.frases || []).map(f => {
        let o = '', p = 0;
        for (const m of f.marcas || []) {
            o += escapeHtml(f.texto.slice(p, m.ini));
            const tr = escapeHtml(f.texto.slice(m.ini, m.fim));
            if (m.alvo) o += revelar ? `<b class="cloze-alvo" style="background:hsl(${k.h},${k.s}%,62%)">${tr}</b>`
                : `<span class="cloze-lacuna" style="border-color:hsl(${k.h},${k.s}%,40%);background:hsl(${k.h},${k.s}%,80%)">[...]</span>`;
            else { const x = _corDoNumero(m.n); o += `<span class="cloze-outro" style="background:hsl(${x.h},${x.s}%,90%)">${tr}</span>`; }
            p = m.fim;
        }
        return `<span class="cloze-frase" style="background:hsl(${k.h},${k.s}%,93%)">${o + escapeHtml(f.texto.slice(p))}</span>`;
    }).join(' ');
}
function _textoProximo(estado, g) {
    if (g === 1) return 'de novo agora';
    return textoIntervalo(fsrsRevisar(estado ? { ...estado } : null, g, Date.now()));
}

/* ---- lista do dia (como na tela da revisão espaçada) ---- */
function renderListaCartoes() {
    const hoje = isoDoDia(Date.now());
    if (!cartDiaSel) cartDiaSel = hoje;
    cartDataInput.value = cartDiaSel;
    document.getElementById('cartDataTexto').textContent = dataPorExtenso(cartDiaSel) + (cartDiaSel === hoje ? ' (hoje)' : '');
    const lista = listarCartoesDoDia(cartDiaSel);
    const passado = cartDiaSel < hoje, futuro = cartDiaSel > hoje;
    const fim0 = +new Date(hoje + 'T00:00:00');
    const atrasados = passado ? 0 : lista.filter(x => x.estado && x.estado.proxima < fim0).length;
    const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
    let resumo = '';
    if (lista.length) {
        if (passado) resumo = plural(lista.length, 'cartão revisado', 'cartões revisados') + ' neste dia.';
        else resumo = plural(lista.length, 'cartão programado', 'cartões programados') + (atrasados ? ` (${plural(atrasados, 'atrasado', 'atrasados')})` : '')
            + (futuro ? ' para este dia. Você pode adiantá-los, mas os intervalos ficam um pouco menores.' : '');
    }
    document.getElementById('cartResumo').textContent = resumo;
    document.getElementById('cartLista').innerHTML = lista.length
        ? lista.map(x => {
            let selo = '';
            if (passado) selo = `<span class="cartao-selo nota-${x.notaDoDia}">${escapeHtml(NOTAS[x.notaDoDia] || '')}</span>`;
            else if (!x.estado) selo = '<span class="cartao-selo novo">novo</span>';
            else if (x.estado.proxima < fim0) selo = `<span class="atraso">atrasado desde ${new Date(x.estado.proxima).toLocaleDateString('pt-BR')}</span>`;
            return `<div class="revisao-item cartao-item" role="button" tabindex="0" data-id="${escapeHtml(x.id)}" title="Revisar só este cartão">`
                + `<span>${_rotuloCartao(x.c)}${x.orfao ? ' · 📝 texto guardado' : ''}</span>${selo}</div>`;
        }).join('')
        : `<div class="revisao-vazia">${passado ? 'Nenhum cartão revisado neste dia.'
            : `Nenhum cartão programado para ${cartDiaSel === hoje ? 'hoje' : 'este dia'}.`
              + (Object.keys(progress.cartoes || {}).length ? ' 🎉' : ' Para criar cartões, grife trechos da correção e marque, com o mesmo número, um trecho como "Frente" e outro como "Verso", ou marque um trecho como "Cloze". 🖍️')}</div>`;
    const btn = document.getElementById('cartIniciarBtn');
    btn.hidden = passado;
    btn.disabled = !lista.length;
    btn.textContent = lista.length ? `▶ Iniciar revisão (${lista.length})` : '▶ Iniciar revisão';
}
function mostrarListaCartoes() {
    cartEmSessao = false;
    document.getElementById('cartListaArea').hidden = false;
    document.getElementById('cartSessao').hidden = true;
    renderListaCartoes();
}

/* ---- sessão de revisão ---- */
function iniciarSessaoCartoes(ids) {
    cartFila = ids.slice(); cartFeitos = 0; cartMostrando = false; cartEmSessao = true;
    document.getElementById('cartListaArea').hidden = true;
    document.getElementById('cartSessao').hidden = false;
    renderCartao();
}
let _cartInicioMs = 0;                                      /* tempo do cartão: da frente aparecer até a nota */
function renderCartao() {
    const id = cartFila[0], atual = id && progress.cartoes[id];
    if (!atual) { mostrarListaCartoes(); return; }          /* terminou: volta para a lista do dia */
    if (!cartMostrando) _cartInicioMs = Date.now();
    const restantes = cartFila.length;
    const total = cartFeitos + restantes;                  /* "3 de 12" e a barra de progresso */
    document.getElementById('cartSessaoResumo').textContent = `${cartFeitos + 1} de ${total}`;
    document.getElementById('cartSessaoResumo').title = `${restantes} ${restantes === 1 ? 'cartão restante' : 'cartões restantes'}`
        + (cartFeitos ? ` · ${cartFeitos} revisado${cartFeitos === 1 ? '' : 's'} nesta sessão` : '');
    document.getElementById('cartProgBarra').style.width = `${Math.round(100 * cartFeitos / Math.max(1, total))}%`;
    document.getElementById('cartOrigem').innerHTML = cabecalhoCartao(atual);
    if (!_catalogoPedido[atual.prova]) carregarResumos([atual.prova]).then(() => { if (cartFila[0] === id) document.getElementById('cartOrigem').innerHTML = cabecalhoCartao(atual); });
    document.getElementById('cartOrfao').hidden = paresDosGrifos().has(id);
    if (atual.dir === 'cz') {                              /* cloze: a mesma frase, com a lacuna e depois com a resposta */
        document.getElementById('cartFrente').innerHTML = clozeHtml(atual, cartMostrando);
        document.getElementById('cartVerso').innerHTML = '';
        document.getElementById('cartVerso').hidden = true;
    } else {
        const [ladoA, ladoB] = atual.dir === 'vf' ? [atual.verso, atual.frente] : [atual.frente, atual.verso];
        document.getElementById('cartFrente').innerHTML = _paraHtml(ladoA || []);
        document.getElementById('cartVerso').innerHTML = _paraHtml(ladoB || []);
        document.getElementById('cartVerso').hidden = !cartMostrando;
    }
    document.getElementById('cartMostrarBtn').hidden = cartMostrando;
    const notas = document.getElementById('cartNotas');
    notas.hidden = !cartMostrando;
    if (cartMostrando) {
        const estado = estadoCartao(atual);
        notas.querySelectorAll('button[data-nota]').forEach(b => {
            b.querySelector('.cartao-quando').textContent = _textoProximo(estado, +b.dataset.nota);
        });
    }
}
function avaliarCartao(g) {
    const id = cartFila[0], c = id && progress.cartoes[id];
    if (!c) return;
    if (!Array.isArray(c.revisoes)) c.revisoes = [];
    const tempoMs = _cartInicioMs ? Math.min(60000, Math.max(0, Date.now() - _cartInicioMs)) : 0;   /* no máximo 60 s, como no Anki */
    c.revisoes.push(Object.assign({ data: new Date().toISOString(), nota: g }, tempoMs ? { tempoMs } : {}));
    setDirty(true); salvarBackup();
    cartFila.shift();
    if (g === 1) cartFila.push(id);               /* Errei: volta no fim da sessão */
    cartFeitos++; cartMostrando = false;
    renderCartao();
}

async function abrirTelaCartoes() {
    try { await loadDisciplinas(); } catch {}
    cartDiaSel = isoDoDia(Date.now());
    carregarResumos(Object.values(progress.cartoes || {}).map(c => c && c.prova));      /* sem esperar: o cabeçalho se completa sozinho */
    preencherFiltrosExportacao();
    mostrarListaCartoes();
    showScreen(cartoesScreen);
}
cartoesBtnHome.addEventListener('click', abrirTelaCartoes);
document.getElementById('backFromCartoesBtn').addEventListener('click', () => {
    if (cartEmSessao) { mostrarListaCartoes(); return; }
    showHome(); showScreen(authScreen);
});
document.getElementById('cartDiaAnt').addEventListener('click', () => { cartDiaSel = somarDias(cartDiaSel, -1); renderListaCartoes(); });
document.getElementById('cartDiaProx').addEventListener('click', () => { cartDiaSel = somarDias(cartDiaSel, 1); renderListaCartoes(); });
cartDataInput.addEventListener('change', () => { if (cartDataInput.value) { cartDiaSel = cartDataInput.value; renderListaCartoes(); } });
document.getElementById('cartIniciarBtn').addEventListener('click', () => {
    const lista = listarCartoesDoDia(cartDiaSel);
    if (lista.length && cartDiaSel >= isoDoDia(Date.now())) iniciarSessaoCartoes(lista.map(x => x.id));
});
const _abrirItem = e => {
    const it = e.target.closest('.cartao-item');
    if (it && progress.cartoes[it.dataset.id]) iniciarSessaoCartoes([it.dataset.id]);
};
document.getElementById('cartLista').addEventListener('click', _abrirItem);
document.getElementById('cartLista').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _abrirItem(e); } });
document.getElementById('cartMostrarBtn').addEventListener('click', () => { cartMostrando = true; renderCartao(); });
document.getElementById('cartNotas').addEventListener('click', e => {
    const b = e.target.closest('button[data-nota]');
    if (b) avaliarCartao(+b.dataset.nota);
});
document.getElementById('cartApagarBtn').addEventListener('click', () => {
    const id = cartFila[0], c = id && progress.cartoes[id];
    if (!c) return;
    /* apaga os dois sentidos do mesmo par (mesma questão e número) */
    const irmaos = c.dir === 'cz' ? [id] : ['fv', 'vf'].map(d => `${_baseCartao(id)}|${d}`).filter(x => progress.cartoes[x]);
    const ativo = paresDosGrifos().has(id);
    if (!confirm('Apagar este cartão (nos dois sentidos) e o histórico de revisões dele?'
        + (ativo ? '\n\nOs grifos continuam na questão; o cartão só volta se você mudar o texto ou o número desses grifos.' : ''))) return;
    const agora = new Date().toISOString();
    irmaos.forEach(x => { progress.cartoes[x].apagado = agora; delete progress.cartoes[x].reativado; });
    setDirty(true); salvarBackup();
    cartFila = cartFila.filter(x => !irmaos.includes(x));
    cartMostrando = false;
    renderCartao();
});
/* "Abrir a questão": abre a questão já rolada até o grifo do cartão (que pisca), abre a correção se o grifo
   estiver nela, e mostra "Voltar aos cartões", que retoma a sessão no mesmo cartão. Se o grifo foi apagado,
   a questão abre no início, com um aviso. */
function grifosDoCartao(c) {
    return (progress.grifados || []).filter(g => g && g.prova === c.prova && String(g.ano) === String(c.ano) && String(g.questao) === String(c.questao)
        && String(g.numero) === String(c.numero) && (c.dir === 'cz' ? g.lado === 'cloze' : (g.lado === 'frente' || g.lado === 'verso')));
}
function irParaGrifos(ids, tentativa = 0) {
    const d = docDaQuestao();
    const spans = d ? ids.flatMap(id => [...d.querySelectorAll(`.crivo-highlight[data-grifo-id="${id}"]`)]) : [];
    if (!spans.length) {
        if (tentativa < 12) { setTimeout(() => irParaGrifos(ids, tentativa + 1), 250); return; }
        if (d && d.defaultView) d.defaultView.scrollTo(0, 0);
        avisoGrifo(ids.length ? 'Não foi possível achar o grifo deste cartão no texto.' : 'O grifo deste cartão foi apagado; a questão abriu no início.');
        return;
    }
    const corr = d.getElementById('correctionContent');
    if (corr && corr.contains(spans[0]) && getComputedStyle(corr).display === 'none' && typeof d.defaultView.showCorrection === 'function') d.defaultView.showCorrection();
    if (!d.getElementById('crivoPiscaCss')) {
        const st = d.createElement('style'); st.id = 'crivoPiscaCss';
        st.textContent = '@keyframes crivoPisca{0%,100%{box-shadow:0 0 0 0 rgba(245,158,11,0)}50%{box-shadow:0 0 0 4px rgba(245,158,11,.9)}}.crivo-pisca{animation:crivoPisca .7s ease-in-out 4}';
        (d.head || d.documentElement).appendChild(st);
    }
    spans[0].scrollIntoView({ block: 'center' });
    spans.forEach(s => s.classList.add('crivo-pisca'));
    setTimeout(() => spans.forEach(s => s.classList.remove('crivo-pisca')), 3200);
    /* a página da questão pode ser recarregada logo depois (restauração da resposta): refaz na página nova */
    setTimeout(() => { if (docDaQuestao() !== d && tentativa < 40) irParaGrifos(ids, tentativa + 1); }, 700);
}
const cartVoltarBtn = (() => {
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'cartVoltarBtn'; b.className = 'cart-voltar-btn'; b.hidden = true;
    b.textContent = '🃏 Voltar aos cartões';
    b.title = 'Voltar à revisão dos cartões, no mesmo cartão';
    document.body.appendChild(b);
    b.addEventListener('click', () => { b.hidden = true; showScreen(cartoesScreen); renderCartao(); });
    return b;
})();
const _showHomeVoltar = showHome;
showHome = function () { cartVoltarBtn.hidden = true; return _showHomeVoltar(); };
document.getElementById('cartAbrirBtn').addEventListener('click', async () => {
    const c = cartFila[0] && progress.cartoes[cartFila[0]];
    if (!c) return;
    const ids = grifosDoCartao(c).map(g => g.id);
    await abrirQuestaoDoGabarito(c.prova, c.ano, c.questao);
    cartVoltarBtn.hidden = !cartEmSessao;
    irParaGrifos(ids);
});
document.addEventListener('keydown', e => {
    if (cartoesScreen.classList.contains('hidden') || !cartEmSessao || e.repeat || e.ctrlKey || e.metaKey || e.altKey
        || e.target.closest('input, select, textarea')) return;
    if (!cartMostrando && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); if (cartFila.length) { cartMostrando = true; renderCartao(); } }
    else if (cartMostrando && /^[1-4]$/.test(e.key)) { e.preventDefault(); avaliarCartao(+e.key); }
});

/* ---- exportar todos os cartões para o Anki (uma nota por par; o tipo do Anki cria os dois sentidos) ---- */
function preencherFiltrosExportacao() {
    const todos = Object.values(progress.cartoes || {}).filter(c => c && !cartaoApagado(c));
    const bancas = [...new Set(todos.map(c => c.prova))].sort();
    const discs = [...new Set(todos.map(c => disciplinaDe(c.prova, c.ano, c.questao)).filter(Boolean))].sort();
    const opc = (lista, rotulo) => `<option value="">${rotulo}</option>` + lista.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
    const anos = [...new Set(todos.map(c => String(c.ano)))].sort((a, b) => b.localeCompare(a));
    const temas = [...new Set(todos.map(c => temaDe(c.prova, c.ano, c.questao)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const manter = (id, html) => { const el = document.getElementById(id), v = el.value; el.innerHTML = html; if ([...el.options].some(o => o.value === v)) el.value = v; };
    manter('cartExpBanca', opc(bancas, 'Todas as bancas'));
    manter('cartExpAno', opc(anos, 'Todas as edições'));
    manter('cartExpDisc', opc(discs, 'Todas as disciplinas'));
    manter('cartExpTema', opc(temas, 'Todos os temas'));
}
function exportarTodosCartoes() {
    const banca = document.getElementById('cartExpBanca').value, disc = document.getElementById('cartExpDisc').value;
    const ano = document.getElementById('cartExpAno').value, tema = document.getElementById('cartExpTema').value;
    const comOrfaos = document.getElementById('cartExpOrfaos').checked;
    const tag = (document.getElementById('cartExpTag') || {}).value || '';
    const atuais = paresDosGrifos();
    const notas = new Map();
    for (const [id, c] of Object.entries(progress.cartoes || {})) {
        if (!c || cartaoApagado(c) || (c.dir !== 'fv' && c.dir !== 'cz')) continue;
        if (!comOrfaos && !atuais.has(id)) continue;
        if (banca && c.prova !== banca) continue;
        if (ano && String(c.ano) !== ano) continue;
        const d = disciplinaDe(c.prova, c.ano, c.questao);
        if (disc && d !== disc) continue;
        if (tema && temaDe(c.prova, c.ano, c.questao) !== tema) continue;
        if (tag && !passaTag(c, tag)) continue;
        notas.set(id, { c, d });
    }
    if (!notas.size) { alert('Nenhum cartão com esses filtros.'); return; }
    const linhas = linhasAnki([...notas.values()].map(x => x.c));
    const nome = ['CRIVO_cartoes', banca, ano, disc, tema, tag.replace(/::/g, '-')].filter(Boolean).join('_').replace(/[\\/:*?"<>|\s]+/g, '-') + '.txt';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([linhas.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' }));
    a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    document.getElementById('cartExpMsg').textContent = `${notas.size} cartão(ões) exportado(s). No Anki: Arquivo → Importar.`;
}
document.getElementById('cartExpBtn').addEventListener('click', exportarTodosCartoes);

/* linhas do arquivo do Anki: frente/verso ("Basic (and reversed card)") e cloze ("Cloze", com {{c1::...}}), num só arquivo */
function linhasAnki(cartoes) {
    const linhas = ['#separator:tab', '#html:true', '#tags column:3', '#deck column:4', '#notetype column:5'];
    for (const c of cartoes) {
        const d = disciplinaDe(c.prova, c.ano, c.questao);
        const tag = [String(c.prova).trim().replace(/\s+/g, '_'), d ? d.replace(/\s+/g, '_') : ''].filter(Boolean).join(' ');
        const deck = `${c.prova}_${c.ano}_Q_${c.questao}`.replace(/[\t\n]/g, ' ');
        if (c.dir === 'cz') {
            const texto = (c.frases || []).map(f => {
                let o = '', p = 0;
                (f.marcas || []).forEach(m => { o += escAnki(f.texto.slice(p, m.ini)) + (m.alvo ? `{{c1::${escAnki(f.texto.slice(m.ini, m.fim))}}}` : escAnki(f.texto.slice(m.ini, m.fim))); p = m.fim; });
                return o + escAnki(f.texto.slice(p));
            }).join(' ');
            linhas.push([texto, '', tag, deck, 'Cloze'].join('\t'));
        } else {
            linhas.push([(c.frente || []).map(escAnki).join('<br><br>'), (c.verso || []).map(escAnki).join('<br><br>'), tag, deck, 'Basic (and reversed card)'].join('\t'));
        }
    }
    return linhas;
}
