/* ============================================================
   CRIVO · atualização 56 · painel da meta, cartões parecidos e cartões guardados
   ------------------------------------------------------------
   - Início: "painel da meta" no quadro do plano (questões novas de hoje, tempo por questão contra o que cabe,
     tempo em cartões hoje contra o teto, estudo real nos 7 dias contra o planejado e o gráfico de questões
     acumuladas com a previsão no seu ritmo).
   - Correção: "Você já tem cartões sobre <tema>": os seus cartões do mesmo tema da questão, os 5 mais parecidos
     (palavras em comum com a questão), para pôr na revisão de hoje em vez de criar outros.
   - Caixinha do grifo: aviso quando o trecho grifado parece um cartão que você já tem ("Revisar hoje" deixa o
     grifo só como marcação e põe o cartão parecido na revisão de hoje).
   - Cartões: botão "Guardados" com os cartões fora da revisão (questões acertadas e o que passou do limite),
     com "Reativar" (além do limite, desconta do tempo de cartões de amanhã).
   - Início: aviso único "Cartões reorganizados" (com "Desfazer") e aviso de horários irreais (mais de 40 h por
     semana ou sem dia livre), com "Revisar horários".
   As regras dos cartões guardados ficam no js/app/29 (seção 3).
   ============================================================ */

/* ---------- palavras e semelhança ---------- */
const _PALAVRAS_VAZIAS = new Set(('para pela pelo pelas pelos como mais menos entre sobre apos antes ate sera sao pode deve devem quando qual quais '
    + 'temos esta este esse essa isso aquele aquela seus suas nossa nosso cada todo toda todos todas muito pouco outro outra outros outras '
    + 'paciente pacientes caso casos anos dias meses horas sendo seja onde porque tambem ainda apenas mesmo mesma assim entao alem desde '
    + 'questao alternativa alternativas correta incorreta resposta afirmativa letra item itens acima abaixo seguinte seguintes').split(' '));
function palavrasDe(txt) {
    return new Set(String(txt || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
        .split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !_PALAVRAS_VAZIAS.has(w)));
}
const textoDoCartao = c => [...((c && c.frente) || []), ...((c && c.verso) || [])].join(' ').replace(/\[\.\.\.\]/g, ' ');
const _rotuloCurto = c => {
    const t = (c.tipo === 'cloze' ? (c.frente || [])[0] : (c.frente || []).join(' / ')) || '';
    return t.length > 90 ? t.slice(0, 88) + '…' : t;
};
function _situacaoTexto(id, c) {
    const s = situacaoNoOrcamento(id, c);
    if (s === 'guardado') return 'guardado (fora da revisão até você errar a questão dele)';
    if (s === 'excesso') return 'guardado (além do limite da questão dele)';
    if (s === 'invertido') return 'suspenso (cartão invertido desligado)';
    /* 59: quando ele aparece na revisão */
    const e = typeof estadoCartao === 'function' ? estadoCartao(c) : null, prox = e && e.proxima;
    if (!prox) return 'na revisão · ainda não revisado (entra na próxima revisão)';
    const dias = Math.round((new Date(prox).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
    return dias <= 0 ? `na revisão · ${dias < 0 ? 'atrasado, ' : ''}vence hoje` : `na revisão · vence em ${dias === 1 ? '1 dia' : dias + ' dias'}`;
}
/* 59: o texto inteiro do cartão (frente e verso), para o botão "Ver" */
function _textoInteiroDoCartao(c) {
    const lin = a => (a || []).map(x => escapeHtml(String(x))).join('<br>');
    return `<b>Frente:</b> ${lin(c.frente) || '—'}<br><b>Verso:</b> ${lin(c.verso) || (c.tipo === 'cloze' ? '(lacuna)' : '—')}`;
}
const _CAIXA_VER = 'display:none;background:#f4f6fb;border-radius:8px;padding:7px 9px;margin:6px 0 0;font-size:13px;line-height:1.45;color:#1f2533';
const _BOTAO_VER = 'border:1.5px solid #c9d2ea;background:#fff;color:#2b3f9a;border-radius:8px;padding:2px 9px;font-weight:700;cursor:pointer;font-size:12px;margin-left:6px';

/* os seus cartões do mesmo tema da questão (sem os desta questão), os mais parecidos primeiro */
function cartoesParecidosDaQuestao(prova, ano, questao, texto, max) {
    const info = typeof temaInfo === 'function' ? temaInfo(prova, ano, questao) : null;
    if (!info || !info.tema) return null;
    const alvo = palavrasDe(texto), lista = [];
    for (const x of listarCartoes()) {
        if (x.c.dir === 'vf') continue;
        if (String(x.c.prova) === String(prova) && String(x.c.ano) === String(ano) && String(x.c.questao) === String(questao)) continue;
        const t = temaInfo(x.c.prova, x.c.ano, x.c.questao);
        if (!t || t.tema !== info.tema) continue;
        let comum = 0; for (const w of palavrasDe(textoDoCartao(x.c))) if (alvo.has(w)) comum++;
        lista.push({ x, comum, esq: _esquecimentos(x.c) });
    }
    lista.sort((a, b) => b.comum - a.comum || b.esq - a.esq || String(a.x.id).localeCompare(String(b.x.id)));
    return { tema: info.tema, total: lista.length, lista: lista.slice(0, max || 5) };
}
/* o cartão mais parecido com um trecho grifado (de outra questão): pelo menos 2 palavras e 60% das palavras do trecho */
function cartaoParecidoComTrecho(texto, prova, ano, questao) {
    const a = palavrasDe(texto);
    if (a.size < 2) return null;
    const tema = (temaInfo(prova, ano, questao) || {}).tema;
    let melhor = null;
    for (const x of listarCartoes()) {
        if (x.c.dir === 'vf') continue;
        if (String(x.c.prova) === String(prova) && String(x.c.ano) === String(ano) && String(x.c.questao) === String(questao)) continue;
        let comum = 0; for (const w of palavrasDe(textoDoCartao(x.c))) if (a.has(w)) comum++;
        const r = comum / a.size + (tema && (temaInfo(x.c.prova, x.c.ano, x.c.questao) || {}).tema === tema ? 0.05 : 0);
        if (comum >= 2 && comum / a.size >= 0.6 && (!melhor || r > melhor.r)) melhor = { x, r };
    }
    return melhor && melhor.x;
}

/* ---------- correção: "Você já tem cartões sobre <tema>" ---------- */
const _desenharBarraParecidos = desenharBarraDoOrcamento;
desenharBarraDoOrcamento = function () {
    const r = _desenharBarraParecidos.apply(this, arguments);
    try { desenharCartoesParecidos(); } catch (e) { console.warn('cartões parecidos:', e); }
    return r;
};
function desenharCartoesParecidos() {
    const doc = docDaQuestao(), barra = doc && doc.getElementById('crivoOrcBarra');
    let el = doc && doc.getElementById('crivoParecidos');
    if (!barra) { if (el) el.remove(); return; }
    const q = questoes[questaoAtualIndex];
    if (!q) return;
    const texto = (doc.body.innerText || '').slice(0, 20000);
    const p = cartoesParecidosDaQuestao(currentExam, currentYear, q.num, texto, 5);
    const chaveQ = `${currentExam}|${currentYear}|${q.num}`;
    if (!p || !p.lista.length) { if (el) el.remove(); return; }
    if (el && el.dataset.q === chaveQ && el.dataset.n === String(p.total)) return;      /* já desenhado: não desmarca as escolhas */
    if (!el) { el = doc.createElement('div'); el.id = 'crivoParecidos'; barra.insertAdjacentElement('afterend', el); }
    el.dataset.q = chaveQ; el.dataset.n = String(p.total);
    el.style.cssText = 'border:1.5px solid #d3dbee;border-radius:10px;padding:8px 10px;margin:0 0 12px;font-size:14px;line-height:1.4;background:#fff;';
    const cinza = s => `<span style="color:#66708f;font-size:12.5px">${s}</span>`;
    el.innerHTML = `<b>📚 Você já tem cartões sobre ${escapeHtml(p.tema)}</b><br>`
        + cinza(`${p.total} ${p.total === 1 ? 'cartão' : 'cartões'} neste tema · ${p.lista.length === p.total ? 'todos' : `os ${p.lista.length} mais parecidos com esta questão`}. Revise-os em vez de criar outros.`)
        + p.lista.map((o, i) => `<label style="display:flex;gap:8px;align-items:flex-start;padding:6px 0;border-top:1px solid #eef0f6;cursor:pointer">`
            + `<input type="checkbox" data-id="${escapeHtml(o.x.id)}" ${i < 2 && o.comum > 0 ? 'checked' : ''} style="width:18px;height:18px;margin:1px 0 0;flex-shrink:0">`
            + `<span style="flex:1">${escapeHtml(_rotuloCurto(o.x.c))}<button type="button" data-ver="${i}" style="${_BOTAO_VER}" aria-expanded="false">Ver</button><br>${cinza(`${escapeHtml(o.x.c.prova)} ${escapeHtml(o.x.c.ano)} · Q${escapeHtml(o.x.c.questao)} · ${_situacaoTexto(o.x.id, o.x.c)}`)}`
            + `<div data-texto="${i}" style="${_CAIXA_VER}">${_textoInteiroDoCartao(o.x.c)}</div></span></label>`).join('')
        + '<button type="button" id="crivoRevisarParecidos" style="margin-top:6px;border:0;background:#16a34a;color:#fff;border-radius:9px;padding:7px 12px;font-weight:700;cursor:pointer">Revisar hoje</button>'
        + ' <span id="crivoParecidosMsg" style="color:#14532d;font-size:12.5px"></span><br>'
        + cinza('"Revisar hoje" põe os marcados no início de Cartões › Hoje depois que o dever de hoje for cumprido (mesmo os guardados ou que vencem depois). A agenda de cada um só muda quando você responder.');
    if (!el._verLigado) el._verLigado = true, el.addEventListener('click', ev => {
        const v = ev.target.closest('button[data-ver]'); if (!v) return;
        ev.preventDefault(); ev.stopPropagation();
        const cx = el.querySelector(`[data-texto="${v.dataset.ver}"]`), abre = cx.style.display === 'none';
        cx.style.display = abre ? 'block' : 'none'; v.textContent = abre ? 'Fechar' : 'Ver'; v.setAttribute('aria-expanded', String(abre));
    });
    const btn = el.querySelector('#crivoRevisarParecidos');
    const contar = () => { const n = el.querySelectorAll('input[type=checkbox]:checked').length; btn.textContent = n ? `Revisar hoje (${n})` : 'Revisar hoje'; };
    el.addEventListener('change', contar); contar();
    btn.addEventListener('click', ev => {
        ev.stopPropagation();
        const ids = [...el.querySelectorAll('input[type=checkbox]:checked')].map(i => i.dataset.id);
        if (!ids.length) { el.querySelector('#crivoParecidosMsg').textContent = 'Marque pelo menos um cartão.'; return; }
        revisarHoje(ids);
        el.querySelector('#crivoParecidosMsg').textContent = `✓ ${ids.length === 1 ? 'Entra' : 'Entram'} em Cartões › Hoje, no início da fila, quando o dever de hoje for cumprido.`;
        try { atualizarContagemCartoes(); } catch {}
    });
}

/* ---------- caixinha do grifo: trecho parecido com um cartão que você já tem ---------- */
const _abrirEditorGrifoParecido = abrirEditorGrifo;
abrirEditorGrifo = function (spanEl) {
    const r = _abrirEditorGrifoParecido.apply(this, arguments);
    try {
        const doc = docDaQuestao(), box = doc && doc.getElementById('crivoEditor');
        const h = (progress.grifados || []).find(g => g.id === spanEl.dataset.grifoId);
        if (!box || !h || h.parecidoOk || window.__orcamentoLivreNosTestes) return r;
        const x = h.parecido ? { id: h.parecido, c: (progress.cartoes || {})[h.parecido] } : cartaoParecidoComTrecho(h.texto, h.prova, h.ano, h.questao);
        if (!x || !x.c) return r;
        const div = doc.createElement('div');
        div.id = 'crivoParecido';
        div.style.cssText = 'border-radius:8px;padding:7px 9px;margin-top:6px;font-size:12px;line-height:1.45;background:#fff3d6;color:#7a4a00;';
        const gravar = () => { h.atualizado = new Date().toISOString(); setDirty(true); salvarBackup(); try { atualizarCorGrifos(); } catch {} };
        const relado = () => box.querySelector('input[name="crivoLado"]:checked')?.dispatchEvent(new Event('change'));
        const desenhar = () => {
            const b = 'border:1.5px solid #e9c46a;background:#fff;color:#7a4a00;border-radius:8px;padding:4px 9px;font-weight:700;cursor:pointer;margin:5px 6px 0 0;';
            div.innerHTML = h.parecido
                ? '<b>Fica só como marcação.</b> O cartão parecido entra em Cartões › Hoje, no início da fila, quando o dever de hoje for cumprido.<br>'
                    + `<button type="button" data-p="criar" style="${b}">Criar mesmo assim</button>`
                : `<b>Parecido com um cartão seu:</b><br>"${escapeHtml(_rotuloCurto(x.c))}"<button type="button" data-p="ver" style="${_BOTAO_VER}">Ver</button><br><span style="opacity:.8">${escapeHtml(x.c.prova)} ${escapeHtml(x.c.ano)} · Q${escapeHtml(x.c.questao)} · ${_situacaoTexto(x.id, x.c)}</span>`
                    + `<div data-p-texto style="${_CAIXA_VER}">${_textoInteiroDoCartao(x.c)}</div>`
                    + `<button type="button" data-p="revisar" style="${b}">Revisar hoje em vez de criar</button><button type="button" data-p="criar" style="${b}">Criar mesmo assim</button>`;
        };
        div.addEventListener('click', ev => {
            const a = ev.target.closest('button[data-p]'); if (!a) return;
            ev.stopPropagation();
            if (a.dataset.p === 'ver') { const cx = div.querySelector('[data-p-texto]'), abre = cx.style.display === 'none'; cx.style.display = abre ? 'block' : 'none'; a.textContent = abre ? 'Fechar' : 'Ver'; return; }
            if (a.dataset.p === 'revisar') { revisarHoje([x.id]); h.parecido = x.id; h.semCartao = true; gravar(); desenhar(); try { desenharBarraDoOrcamento(); } catch {} }
            else { h.parecidoOk = true; delete h.parecido; delete h.semCartao; gravar(); div.remove(); relado(); }
        });
        desenhar();
        (box.querySelector('#crivoLimite') || box.querySelector('input[name="crivoLado"]').closest('div')).insertAdjacentElement('afterend', div);
    } catch (e) { console.warn('cartão parecido:', e); }
    return r;
};

/* ---------- Cartões: lista dos guardados ---------- */
let _verGuardados = false;
function listaDeGuardados() {
    const sel = selecaoDosCartoes(), grupos = new Map();
    for (const x of listarCartoes()) {
        const s = sel.porId.get(x.id);
        if (!s || x.c.dir === 'vf') continue;
        const kq = `${x.c.prova}|${x.c.ano}|${x.c.questao}`;
        (grupos.get(kq) || grupos.set(kq, []).get(kq)).push(x);
    }
    return grupos;
}
const _renderListaCartoesGuardados = renderListaCartoes;
renderListaCartoes = function () {
    const r = _renderListaCartoesGuardados.apply(this, arguments);
    try {
        const area = document.getElementById('cartListaArea');
        area.querySelector('.cart-abas')?.remove();
        if (window.__orcamentoLivreNosTestes) return r;
        const grupos = listaDeGuardados(), total = [...grupos.values()].reduce((t, l) => t + l.length, 0);
        if (!total && !_verGuardados) return r;
        const abas = document.createElement('div');
        abas.className = 'cart-abas'; abas.setAttribute('role', 'tablist');
        abas.innerHTML = `<button type="button" role="tab" data-aba="prog" aria-selected="${!_verGuardados}" class="${_verGuardados ? '' : 'on'}">Programados</button>`
            + `<button type="button" role="tab" data-aba="guard" aria-selected="${_verGuardados}" class="${_verGuardados ? 'on' : ''}">🗄️ Guardados (${total})</button>`;
        area.prepend(abas);
        abas.addEventListener('click', ev => { const b = ev.target.closest('button[data-aba]'); if (!b) return; _verGuardados = b.dataset.aba === 'guard'; renderListaCartoes(); });
        area.querySelector('.revisao-data').hidden = _verGuardados;
        if (!_verGuardados) return r;
        area.querySelector('.orc-adiados')?.remove();
        document.getElementById('cartResumo').textContent = `${_plural(total, 'cartão guardado', 'cartões guardados')}: ficam fora da revisão até você errar a questão. Reativar coloca de volta na revisão; além do limite, o tempo sai dos cartões de amanhã.`;
        document.getElementById('cartIniciarBtn').hidden = true;
        const sel = selecaoDosCartoes();
        const blocos = [...grupos.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })).map(([kq, lista]) => {
            const [prova, ano, questao] = kq.split('|'), info = sel.porQ.get(kq);
            const est = info ? info.est : estadoDaQuestao(prova, ano, questao);
            const pill = est.estado === 'guardada' ? `<span class="cart-pill ok">${est.motivo === 'acertou' ? 'acertou' : '2 acertos seguidos'}</span>` : '<span class="cart-pill">além do limite</span>';
            const naRev = info ? info.ativos.size + info.fixos.size : 0, nums = new Map();
            lista.forEach(x => { const n = _numeroDoCartao(x.id, x.c); if (!nums.has(n)) nums.set(n, []); nums.get(n).push(x); });
            const linhas = [...nums.entries()].sort((a, b) => Math.max(...b[1].map(x => _esquecimentos(x.c))) - Math.max(...a[1].map(x => _esquecimentos(x.c))) || (+a[0]) - (+b[0]))
                .map(([n, xs]) => { const e = Math.max(...xs.map(x => _esquecimentos(x.c)));
                    return `<div class="cart-guard-linha"><span>nº ${escapeHtml(n)} · ${escapeHtml(_rotuloCurto(xs[0].c))}<br><small>${e ? _plural(e, 'esquecimento', 'esquecimentos') : 'sem esquecimentos'}</small></span>`
                        + `<button type="button" class="aparencia-btn" data-reativar="${escapeHtml(xs.map(x => x.id).join(','))}">Reativar</button></div>`; }).join('');
            return `<div class="cart-guard"><div class="cart-guard-cab"><b>${escapeHtml(prova)} ${escapeHtml(ano)} · Q${escapeHtml(questao)}</b>${pill}<small>${naRev} na revisão · ${lista.length} ${lista.length === 1 ? 'guardado' : 'guardados'}</small></div>`
                + linhas + (nums.size > 1 ? `<button type="button" class="aparencia-btn cart-guard-todos" data-reativar="${escapeHtml(lista.map(x => x.id).join(','))}">Reativar todos</button>` : '') + '</div>';
        });
        document.getElementById('cartLista').innerHTML = blocos.join('') || '<div class="revisao-vazia">Nenhum cartão guardado.</div>';
    } catch (e) { console.warn('guardados:', e); }
    return r;
};
document.getElementById('cartLista')?.addEventListener('click', ev => {
    const b = ev.target.closest('button[data-reativar]');
    if (!b) return;
    ev.stopPropagation();
    const ids = b.dataset.reativar.split(',').filter(Boolean);
    const o = orcamentoAtual(), min = o ? Math.max(1, Math.round(o.custoCartaoMin * ids.length)) : 0;
    if (o && !confirm(`${ids.length === 1 ? 'Este cartão volta' : `Estes ${ids.length} cartões voltam`} para a revisão. Isso custa cerca de ${min} min até a prova; o tempo sai dos cartões de amanhã. Reativar?`)) return;
    reativarCartoes(ids);
    renderListaCartoes();
    try { atualizarContagemCartoes(); } catch {}
}, true);
function abrirCartoesGuardados() { _verGuardados = true; abrirTelaCartoes(); }
document.getElementById('cartoesBtnHome')?.addEventListener('click', () => { _verGuardados = false; }, true);

/* ---------- Início: painel da meta ---------- */
function _minutosDeCartoesHoje() {
    const ini = +new Date(new Date().setHours(0, 0, 0, 0));
    let ms = 0;
    for (const c of Object.values(progress.cartoes || {})) for (const r of (c && c.revisoes) || []) if (+new Date(r.data) >= ini) ms += Math.min(60000, +r.tempoMs || 0);
    return ms / 60000;
}
function desenharPainelDaMeta() {
    const box = document.getElementById('planoHome'), btn = document.getElementById('planoHomeBtn');
    if (!box || !btn) return;
    let el = document.getElementById('painelMetaHome');
    const o = !box.hidden && typeof orcamentoAtual === 'function' ? orcamentoAtual() : null;
    if (!o) { if (el) el.remove(); return; }
    if (!el) {
        el = document.createElement('div'); el.id = 'painelMetaHome'; el.className = 'painel-meta';
        el.addEventListener('click', ev => {
            if (!ev.target.closest('[data-min="painel"]')) return;
            const c = cfgOrcamento(); salvarCfgOrcamento({ min: Object.assign({}, c.min, { painel: !c.min.painel }) }); desenharPainelDaMeta();
        });
    }
    if (el.nextElementSibling !== btn) btn.before(el);
    const est = o.estado, pl = planoAtivo(), c = calcularPlano(pl), cfg = cfgOrcamento();
    const num = (x, d) => (x == null || !Number.isFinite(x) ? '—' : String(Math.round(x * 10 ** d) / 10 ** d).replace('.', ','));
    const n = c.etapas.novas.n, feitas = o.feitasHoje || est.feitasHoje || 0, nec = o.metaHoje;
    const minimizar = `<button type="button" class="orc-min" data-min="painel" aria-expanded="${!cfg.min.painel}">${cfg.min.painel ? '▸ Mostrar painel' : '▾ Minimizar'}</button>`;
    if (cfg.min.painel) {
        el.innerHTML = `<div class="painel-meta-mini"><span>Hoje <b>${feitas} de ${n}</b> questões${o.calculavel ? ` · previsão <b>${o.previsaoTempo.toLocaleString('pt-BR')}</b> de ${est.meta.toLocaleString('pt-BR')}` : ''}</span>${minimizar}</div>`;
        return;
    }
    /* 58: meta, esperado e dever */
    const d = o.dever, hm = m => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + String(Math.round(m % 60)).padStart(2, '0') + ' min' : ''}` : `${Math.round(m)} min`);
    const f0 = feitosDoDiaNoDever(o.hoje), refeitas = f0.refeitas, cartHoje = f0.cartoes;
    const lin = (rot, val) => `<div class="painel-meta-lin"><span>${rot}</span><b>${val}</b></div>`;
    let dev = '';
    if (d && d.horario) {
        if (c.deverCumprido) dev = `<div class="painel-dever painel-dever-ok">✅ <b>Dever de hoje cumprido.</b>${c.extra ? ` Ainda cabem cerca de ${_plural(c.extra, 'questão', 'questões')} no seu horário de hoje.` : ''}</div>`;
        else dev = `<div class="painel-dever"><b>Dever de hoje</b>`
            + lin('📝 Questões novas', `${feitas} de ${d.novas}`) + lin('🔁 Refações', `${Math.min(refeitas, d.refazer)} de ${d.refazer}`) + lin('🃏 Cartões', `${Math.min(cartHoje, d.cartoes)} de ${d.cartoes}`)
            + lin('Tempo de estudo', hm(d.min)) + lin('Descanso disponível', hm(d.descanso))
            + `<small class="desemp-nota">Máximo de hoje, se todo o horário virar estudo: ${_plural(d.maximo, 'questão', 'questões')}.${o.impossivel ? ' A meta não cabe nem com todo o horário: o dever é o máximo.' : ''}</small>`
            + (c.faltamNoCrivo ? `<div class="painel-aviso-cart">📚 <b>Faltam questões novas no CRIVO:</b> hoje só há ${_plural(Math.max(0, c.etapas.novas.rest - c.faltamNoCrivo), 'questão nova', 'questões novas')} para ${c.etapas.novas.rest} do dever. O dever continua pedindo o número cheio; as que faltam ficam pendentes até entrarem provas novas.</div>` : '')
            + '</div>';
    } else if (d) dev = '<div class="painel-dever">Hoje não há horário de estudo no seu plano.</div>';
    /* 60: aviso de cartões: só os que estão na revisão acima do limite por escolha sua ("Criar mesmo assim" e reativados) */
    let avCart = '';
    {
        let acima = 0, qs = 0;
        for (const info of selecaoDosCartoes().porQ.values()) if (info.est.estado !== 'guardada' && info.escolhas) { acima += info.escolhas; qs++; }
        if (acima) avCart = `🃏 ${_plural(acima * o.porNumero, 'cartão está', 'cartões estão')} na revisão <b>acima do dever</b> (criados com "Criar mesmo assim" ou reativados, em ${_plural(qs, 'questão', 'questões')}). Eles tiram tempo das questões da meta.`;
    }
    el.innerHTML = `<div class="painel-meta-topo">${seloDeConfianca(o)}${minimizar}</div>`
        + `<div class="painel-meta-tres"><div class="painel-meta-k"><span>Meta</span><b>${est.meta.toLocaleString('pt-BR')}</b></div>`
        + `<div class="painel-meta-k${o.calculavel && o.previsaoTempo < est.meta ? ' ruim' : ''}"><span>Esperado</span><b>${o.calculavel ? o.previsaoTempo.toLocaleString('pt-BR') : '—'}</b><small>no seu ritmo</small></div>`
        + `<div class="painel-meta-k"><span>Feitas</span><b>${est.feitas.toLocaleString('pt-BR')}</b></div></div>`
        + dev + (avCart ? `<div class="painel-aviso-cart">${avCart}</div>` : '')
        + (o.mudar && o.mudar.tipo !== 'ok' ? `<div class="painel-meta-muda"><b>Para sair do esperado e chegar à meta:</b> ${textoDoQueMudar(o)}</div>` : '')
        + svgQuestoesAcumuladas(o)
        + '<div class="orc-leg"><span style="--c:#2b3f9a">Real</span><span style="--c:#66708f">Meta</span><span style="--c:#A63268">Esperado</span></div>';
}

/* ---------- Início: avisos da atualização 56 (cartões reorganizados e horários) ---------- */
function _contagemReorganizacao() {
    const sel = selecaoDosCartoes();
    let naRevisao = 0, guardados = 0, qErradas = 0, qAcertadas = 0;
    for (const x of listarCartoes()) { if (x.c.dir === 'vf') continue; if (sel.porId.get(x.id)) guardados++; else naRevisao++; }
    for (const info of sel.porQ.values()) { if (info.est.estado === 'guardada') qAcertadas++; else if (info.ativos.size + info.fixos.size) qErradas++; }
    return { naRevisao, guardados, qErradas, qAcertadas };
}
function desenharAvisosDoInicio() {
    const home = document.getElementById('homeArea'), plano = document.getElementById('planoHome');
    if (!home || !plano || !progress || !currentRA || window.__orcamentoLivreNosTestes) return;
    const cfg = cfgOrcamento();
    /* cartões reorganizados (uma vez) */
    let a = document.getElementById('avisoReorg56');
    const n = cfg.reorg56 ? null : _contagemReorganizacao();
    if (!n || !n.guardados) { if (a) a.remove(); }
    else {
        if (!a) { a = document.createElement('div'); a.id = 'avisoReorg56'; a.className = 'aviso-56'; plano.after(a); }
        a.innerHTML = '<b>🃏 Cartões reorganizados</b><p>Questões que você acertou: cartões guardados até você errar. Questões erradas: ficam na revisão até o limite, os mais esquecidos primeiro. Nada foi apagado.</p>'
            + `<div class="aviso-56-k"><div><span>Na revisão</span><b>${n.naRevisao}</b><small>${_plural(n.qErradas, 'questão errada', 'questões erradas')}</small></div><div><span>Guardados</span><b>${n.guardados}</b><small>${_plural(n.qAcertadas, 'acertada', 'acertadas')} + excesso</small></div></div>`
            + '<div class="aviso-56-b"><button type="button" class="aparencia-btn" data-r="ver">Ver guardados</button><button type="button" class="aparencia-btn" data-r="desfazer">Desfazer</button><button type="button" class="aparencia-btn on" data-r="ok">Entendi</button></div>';
        a.onclick = ev => {
            const b = ev.target.closest('button[data-r]'); if (!b) return;
            if (b.dataset.r === 'ver') { abrirCartoesGuardados(); return; }
            if (b.dataset.r === 'desfazer') {
                if (!confirm('Os cartões que já existiam voltam todos para a revisão, como antes. Os novos continuam seguindo o limite. Desfazer?')) return;
                salvarCfgOrcamento({ isentosAte: new Date().toISOString(), reorg56: 'desfeito' });
            } else salvarCfgOrcamento({ reorg56: 'ok' });
            _selCache = null; a.remove();
            try { atualizarContagemCartoes(); atualizarMetaDoPlano(); } catch {}
        };
    }
    /* horários irreais */
    let hz = document.getElementById('avisoHorarios56');
    const pl = planoAtivo(), disp = pl ? disponibilidadeDoPlano(pl) : null, txt = pl ? avisoDeHorarios(disp) : '';
    if (!txt || cfg.horariosOk === JSON.stringify(disp)) { if (hz) hz.remove(); return; }
    if (!hz) { hz = document.createElement('div'); hz.id = 'avisoHorarios56'; hz.className = 'aviso-56 atencao'; plano.before(hz); }
    hz.innerHTML = `<b>⏰ Revise os seus horários</b><p>${escapeHtml(txt)} O CRIVO calcula as metas e o limite de cartões por esses horários: horas a mais deixam tudo folgado demais.</p>`
        + '<div class="aviso-56-b"><button type="button" class="aparencia-btn on" data-h="rev">Revisar horários</button><button type="button" class="aparencia-btn" data-h="manter">Manter</button></div>';
    hz.onclick = ev => {
        const b = ev.target.closest('button[data-h]'); if (!b) return;
        if (b.dataset.h === 'rev') abrirEdicaoPlano();
        else { salvarCfgOrcamento({ horariosOk: JSON.stringify(disp) }); hz.remove(); }
    };
}
const _atualizarMetaDoPlanoPainel = atualizarMetaDoPlano;
atualizarMetaDoPlano = function () {
    const r = _atualizarMetaDoPlanoPainel.apply(this, arguments);
    try { desenharPainelDaMeta(); } catch (e) { console.warn('painel da meta:', e); }
    try { desenharAvisosDoInicio(); } catch (e) { console.warn('avisos da 56:', e); }
    return r;
};

/* ---------- 60: Desempenho · dever × estudo real por dia (últimos 7 ou 30 dias) ----------
   Cinza: o dever do dia (tempo). Verde: o estudo real do dia, quando chega ao dever; amarelo, quando fica abaixo.
   Só os dias desde que o dever existe (progress.orcamento.deveres); hoje aparece, mas não entra na conta. */
let _deverDiasPeriodo = 7, _deverDiaSel = null;
function blocoDeverXEstudo() {
    const regs = (((progress && progress.orcamento) || {}).deveres || []).filter(x => x && x.dia && x.min > 0);
    if (!regs.length) return '';
    const hoje = isoDoDia(Date.now()), ini = _orcSomar(hoje, -(_deverDiasPeriodo - 1));
    const dias = regs.filter(x => x.dia >= ini && x.dia <= hoje);
    const hm = m => (typeof _hmAviso === 'function' ? _hmAviso(Math.round(m)) : `${Math.round(m)} min`);
    const passados = dias.filter(x => x.dia < hoje).map(x => ({ x, est: estudoGravado(x.dia) / 60000 }));
    const cumpridos = passados.filter(p => p.est >= p.x.min).length;
    const somaD = passados.reduce((t, p) => t + p.x.min, 0), somaE = passados.reduce((t, p) => t + Math.min(p.est, p.x.min), 0);
    const max = Math.max(1, ...dias.map(x => Math.max(x.min, estudoGravado(x.dia) / 60000)));
    const barras = dias.map(x => {
        const est = estudoGravado(x.dia) / 60000, ok = est >= x.min, h = v => Math.max(2, Math.round(100 * v / max));
        const rot = x.dia === hoje ? 'hoje' : `${Math.round(100 * est / x.min)}%`;
        return `<button type="button" class="dxe-col${_deverDiaSel === x.dia ? ' sel' : ''}" data-dxe="${x.dia}" title="${_dataCurtaOrc(x.dia)}: dever ${hm(x.min)} · estudo ${hm(est)}">`
            + `<span class="dxe-par"><i class="dxe-d" style="height:${h(x.min)}px"></i><i class="dxe-e${ok ? ' ok' : ''}" style="height:${h(est)}px"></i></span>`
            + `<small>${x.dia.slice(8, 10)}/${x.dia.slice(5, 7)}</small><small>${rot}</small></button>`;
    }).join('');
    let det = '';
    const sel = dias.find(x => x.dia === _deverDiaSel);
    if (sel) {
        const f = feitosDoDiaNoDever(sel.dia);
        det = `<p class="dxe-det"><b>${_dataCurtaOrc(sel.dia)}</b> · dever: ${hm(sel.min)}${sel.novas != null ? ` (${sel.novas} novas, ${sel.refazer} refações, ${sel.cartoes} cartões)` : ''}`
            + ` · feito: ${hm(f.min)} (${f.novas} novas, ${f.refeitas} refações, ${f.cartoes} cartões)</p>`;
    }
    const per = n => `<button type="button" class="aparencia-btn${_deverDiasPeriodo === n ? ' on' : ''}" data-dxe-p="${n}">${n} dias</button>`;
    return `<section class="desemp-bloco" id="desempDever"><h2>📋 Dever × estudo real</h2>`
        + `<div class="dxe-topo"><b>${passados.length ? `Dever cumprido: ${cumpridos} de ${_plural(passados.length, 'dia', 'dias')} · ${Math.round(100 * somaE / Math.max(1, somaD))}% do tempo` : 'O primeiro dia do dever é hoje'}</b><span>${per(7)}${per(30)}</span></div>`
        + `<div class="dxe-barras">${barras}</div>${det}`
        + '<p class="desemp-nota">Cinza: o dever do dia (tempo de estudo). Verde: o seu estudo real, quando chegou ao dever; amarelo, quando ficou abaixo. Toque num dia para ver questões novas, refações e cartões. Só aparecem os dias desde que o dever existe; hoje não entra na conta.</p></section>';
}
const _renderDesempenhoDever = renderDesempenho;
renderDesempenho = function () {
    const r = _renderDesempenhoDever.apply(this, arguments);
    try {
        const painel = document.getElementById('painelDesempenho');
        if (!painel || painel.querySelector('#desempDever')) return r;
        const html = blocoDeverXEstudo();
        if (!html) return r;
        const ref = painel.querySelector('#desempCartoes');
        if (ref) ref.insertAdjacentHTML('afterend', html); else painel.insertAdjacentHTML('afterbegin', html);
    } catch (e) { console.warn('dever × estudo:', e); }
    return r;
};
document.getElementById('painelDesempenho').addEventListener('click', e => {
    const p = e.target.closest('[data-dxe-p]'), d = e.target.closest('[data-dxe]');
    if (!p && !d) return;
    if (p) _deverDiasPeriodo = +p.dataset.dxeP;
    if (d) _deverDiaSel = _deverDiaSel === d.dataset.dxe ? null : d.dataset.dxe;
    const b = document.getElementById('desempDever');
    if (b) b.outerHTML = blocoDeverXEstudo();
});
