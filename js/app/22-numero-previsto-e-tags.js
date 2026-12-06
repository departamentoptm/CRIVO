/* ============================================================
   NÚMERO PREVISTO DO CARTÃO E TAGS RECOLHÍVEIS (atualização 47)
   Na caixinha do grifo:
   - "Último cartão: nº X" e quais cartões estão sem verso ou sem frente (sempre aparece);
   - "Preencher o número sozinho" (liga/desliga, vai para o Drive): ao escolher o lado de um grifo
     sem número, o número é previsto. Regras (por questão):
       Frente: completa o cartão mais antigo que tem verso e está sem frente; senão, o próximo número livre;
       Verso:  completa o cartão mais antigo que tem frente e está sem verso; senão, o próximo número livre;
       Cloze:  sempre o próximo número livre.
     Trocar o lado ajusta o número enquanto ele ainda for o previsto (se você digitar, ele fica);
   - Tags recolhidas numa linha "🏷️ Tags"; abertas, mostram as etiquetas e sugerem as tags já usadas.
   ============================================================ */

if (typeof uiPrefs.numeroAuto !== 'boolean') uiPrefs.numeroAuto = true;

/* situação dos cartões de uma questão, sem contar o grifo que está sendo editado */
function situacaoDosCartoes(h) {
    const n = {};
    (progress.grifados || []).forEach(g => {
        if (!g || g.id === h.id || !g.numero || !g.lado) return;
        if (String(g.prova) !== String(h.prova) || String(g.ano) !== String(h.ano) || String(g.questao) !== String(h.questao)) return;
        const x = n[g.numero] ||= { frente: false, verso: false, cloze: false };
        x[g.lado] = true;
    });
    const nums = Object.keys(n).map(Number).sort((a, b) => a - b);
    return {
        ultimo: nums.length ? nums[nums.length - 1] : 0,
        semVerso: nums.filter(k => n[k].frente && !n[k].verso),
        semFrente: nums.filter(k => n[k].verso && !n[k].frente),
    };
}
function numeroPrevisto(h, lado) {
    const s = situacaoDosCartoes(h);
    if (lado === 'frente' && s.semFrente.length) return s.semFrente[0];
    if (lado === 'verso' && s.semVerso.length) return s.semVerso[0];
    return Math.min(999, s.ultimo + 1);
}
function textoSituacao(h) {
    const s = situacaoDosCartoes(h);
    if (!s.ultimo) return 'Nenhum cartão nesta questão ainda.';
    const lista = (ks, falta) => (ks.length > 1 ? `os cartões ${ks.slice(0, -1).join(', ')} e ${ks[ks.length - 1]} estão` : `o cartão ${ks[0]} está`) + ` sem ${falta}`;
    const p = [];
    if (s.semVerso.length) p.push(lista(s.semVerso, 'verso'));
    if (s.semFrente.length) p.push(lista(s.semFrente, 'frente'));
    return `Último cartão: <b>nº ${s.ultimo}</b> · ${p.length ? p.join('; ') : 'todos completos'}`;
}

const _abrirEditorGrifoPrevisto = abrirEditorGrifo;
abrirEditorGrifo = function (spanEl) {
    _abrirEditorGrifoPrevisto(spanEl);
    const doc = docDaQuestao(), box = doc && doc.getElementById('crivoEditor');
    const h = (progress.grifados || []).find(g => g.id === spanEl.dataset.grifoId);
    if (!box || !h) return;
    const num = box.querySelector('#crivoNum');
    const radios = [...box.querySelectorAll('input[name="crivoLado"]')];

    /* ----- etiqueta "previsto", informação e liga/desliga ----- */
    num.insertAdjacentHTML('afterend', '<span id="crivoPrevisto" title="Número previsto. Digite outro, se quiser." style="display:none;font-size:11px;color:#2541b2;background:#e7edff;border-radius:4px;padding:1px 6px;">previsto</span>');
    const etiqueta = box.querySelector('#crivoPrevisto');
    const linhaLados = radios[0].closest('div');
    linhaLados.insertAdjacentHTML('afterend',
        '<div style="padding:0 10px 8px;">'
        + '<div id="crivoSituacao" style="background:#f1f3f8;border-radius:6px;padding:6px 8px;color:#4b5263;font-size:12px;line-height:1.45;"></div>'
        + '<label style="display:flex;align-items:center;gap:6px;margin-top:7px;font-size:12px;color:#4b5263;cursor:pointer;">'
        + '<input type="checkbox" id="crivoAuto" style="width:16px;height:16px;margin:0;"> Preencher o número sozinho</label></div>');
    const situacao = box.querySelector('#crivoSituacao'), auto = box.querySelector('#crivoAuto');
    auto.checked = uiPrefs.numeroAuto !== false;
    const atualizarSituacao = () => { situacao.innerHTML = textoSituacao(h); };
    atualizarSituacao();

    let previstoAtivo = false, programatico = false;
    const preencher = () => {
        if (!auto.checked || !h.lado) return;
        if (h.numero && !previstoAtivo) return;          /* número que já existia ou que você digitou: fica */
        const v = numeroPrevisto(h, h.lado);
        previstoAtivo = true; etiqueta.style.display = '';
        if (+num.value === v) return;
        programatico = true; num.value = v; num.dispatchEvent(new Event('input', { bubbles: true })); programatico = false;
    };
    num.addEventListener('input', () => { if (programatico) return; previstoAtivo = false; etiqueta.style.display = 'none'; });
    radios.forEach(r => r.addEventListener('change', () => setTimeout(preencher, 0)));
    auto.addEventListener('change', () => {
        uiPrefs.numeroAuto = auto.checked; guardarPrefsNoProgresso();
        if (auto.checked) preencher();
    });
    /* grifo novo que já abriu com um lado (sugestão da ordem inversa): prevê o número logo */
    if (!h.numero && h.lado) preencher();

    /* ----- tags recolhíveis, com etiquetas e sugestões ----- */
    const inp = box.querySelector('#crivoTags');
    if (inp) {
        const linhaTags = inp.closest('div');
        const bonito = t => escapeHtml(t.replace(/::/g, ' › ').replace(/_/g, ' '));
        const chip = t => `<span style="background:#eef0f6;border-radius:5px;padding:1px 7px;font-size:12px;color:#4b5263;white-space:nowrap;">${bonito(t)}</span>`;
        const cab = doc.createElement('div');
        cab.id = 'crivoTagsCab'; cab.setAttribute('role', 'button'); cab.tabIndex = 0; cab.setAttribute('aria-expanded', 'false');
        cab.style.cssText = 'padding:7px 10px;border-top:1px solid #ddd;display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;color:#4b5263;user-select:none;';
        cab.innerHTML = '<span style="flex:none;">🏷️ Tags</span><span id="crivoTagsRes" style="display:flex;gap:4px;flex-wrap:wrap;min-width:0;overflow:hidden;max-height:22px;"></span><span id="crivoTagsSeta" style="margin-left:auto;flex:none;">▸</span>';
        linhaTags.insertAdjacentElement('beforebegin', cab);
        linhaTags.style.borderTop = 'none'; linhaTags.style.display = 'none'; linhaTags.style.position = 'relative'; linhaTags.style.flexWrap = 'wrap';
        linhaTags.querySelector('b').style.display = 'none';
        linhaTags.insertAdjacentHTML('beforeend', '<div id="crivoTagsSug" role="listbox" style="display:none;position:absolute;left:10px;right:10px;top:40px;background:#fff;border:1px solid #c9cfdf;border-radius:8px;box-shadow:0 6px 16px rgba(0,0,0,.15);padding:3px;z-index:2;"></div>'
            + '<div id="crivoTagsChips" style="display:flex;gap:5px;flex-wrap:wrap;width:100%;"></div>');
        const res = cab.querySelector('#crivoTagsRes'), seta = cab.querySelector('#crivoTagsSeta');
        const sug = linhaTags.querySelector('#crivoTagsSug'), chips = linhaTags.querySelector('#crivoTagsChips');
        const lista = () => inp.value.trim().split(/\s+/).filter(Boolean);
        const desenhar = () => {
            const l = lista();
            chips.innerHTML = l.map(chip).join('');
            res.innerHTML = l.length ? l.map(chip).join('') : '<span style="color:#8a90a3;">nenhuma</span>';
        };
        const aberto = () => linhaTags.style.display !== 'none';
        const alternar = () => {
            const abrir = !aberto();
            linhaTags.style.display = abrir ? 'flex' : 'none';
            res.style.display = abrir ? 'none' : 'flex';
            seta.textContent = abrir ? '▾' : '▸'; cab.setAttribute('aria-expanded', String(abrir));
            if (abrir) setTimeout(() => inp.focus(), 0); else sug.style.display = 'none';
            const r = box.getBoundingClientRect(), win = doc.defaultView;
            if (r.bottom > win.innerHeight) box.style.top = Math.max(win.scrollY + 8, parseFloat(box.style.top) - (r.bottom - win.innerHeight) - 8) + 'px';
        };
        cab.addEventListener('click', alternar);
        cab.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alternar(); } });
        let usadas = null;
        const sugerir = () => {
            usadas ||= todasAsTags(Object.values(progress.cartoes || {}).filter(c => c && !cartaoApagado(c)));
            const partes = inp.value.split(/\s+/), parte = (partes[partes.length - 1] || '').toLowerCase();
            const ja = new Set(partes.slice(0, -1));
            const s = parte.length >= 2 ? usadas.filter(u => u.toLowerCase().includes(parte) && !ja.has(u) && u.toLowerCase() !== parte).slice(0, 6) : [];
            sug.innerHTML = s.map((u, i) => `<div role="option" data-i="${i}" style="padding:6px 8px;border-radius:6px;cursor:pointer;font-size:12px;">${bonito(u)}</div>`).join('');
            sug._lista = s;
            sug.style.display = s.length ? 'block' : 'none';
        };
        const escolher = t => {
            const p = inp.value.split(/\s+/); p[p.length - 1] = t;
            inp.value = p.join(' ') + ' ';
            sug.style.display = 'none'; desenhar();
            inp.dispatchEvent(new Event('change', { bubbles: true }));
            inp.focus();
        };
        sug.addEventListener('mousedown', e => { const d = e.target.closest('[data-i]'); if (!d) return; e.preventDefault(); escolher(sug._lista[+d.dataset.i]); });
        sug.addEventListener('mouseover', e => { sug.querySelectorAll('[data-i]').forEach(d => { d.style.background = d === e.target.closest('[data-i]') ? '#eef1fa' : ''; }); });
        inp.addEventListener('input', () => { desenhar(); sugerir(); });
        inp.addEventListener('keydown', e => {
            if (e.key === 'Tab' && sug.style.display !== 'none' && sug._lista && sug._lista.length) { e.preventDefault(); escolher(sug._lista[0]); }
            if (e.key === 'Escape' && sug.style.display !== 'none') { e.stopPropagation(); sug.style.display = 'none'; }
        });
        inp.addEventListener('blur', () => setTimeout(() => { sug.style.display = 'none'; }, 150));
        desenhar();
    }
};
