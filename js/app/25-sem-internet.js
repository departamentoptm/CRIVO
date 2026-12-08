/* ============================================================
   CRIVO SEM INTERNET (atualização 50)
   - Liga o sw.js (que guarda no aparelho o que você abre e usa a cópia quando falta internet).
   - Na primeira visita com internet, guarda a estrutura do site (página, estilos e códigos, menos de 1 MB).
   - Faixa "Sem internet" no topo enquanto o aparelho estiver offline.
   - Botão "📥 Usar sem internet": baixa as provas escolhidas (questões, correções e imagens) e o Guia de Plantão.
   ============================================================ */
const CACHE_SITE_CRIVO = 'crivo-site';
const _swPermitido = () => 'serviceWorker' in navigator && 'caches' in window
    && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))
    && (!navigator.webdriver || localStorage.getItem('crivo_sw_teste') === '1');   /* nos testes automáticos só quando pedido */

/* ---------- liga o sw.js e guarda a estrutura do site ---------- */
function arquivosDaEstrutura() {
    const u = new Set([location.href.split('#')[0]]);
    document.querySelectorAll('script[src], link[rel="stylesheet"][href], img[src]').forEach(el => {
        const x = new URL(el.getAttribute('src') || el.getAttribute('href'), location.href);
        if (x.origin === location.origin) u.add(x.href);
    });
    ['exams/disciplinas.json', 'dados/indice.json', 'dados/temas_padrao.json', 'dados/duvidas.json', 'dados/plantao-temas.json', 'sobre.html', 'privacidade.html']
        .forEach(f => u.add(new URL(f, location.href).href));
    return [...u];
}
async function guardarEstrutura() {
    await Promise.all(arquivosDaEstrutura().map(u => fetch(u, { cache: 'no-cache' }).catch(() => null)));
}
if (_swPermitido()) {
    navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => {
        if (navigator.onLine) setTimeout(() => guardarEstrutura().catch(() => {}), 3000);
    }).catch(e => console.warn('sem internet:', e));
}

/* ---------- faixa "Sem internet" ---------- */
function atualizarFaixaSemInternet() {
    let f = document.getElementById('faixaSemInternet');
    if (!f) {
        f = document.createElement('div');
        f.id = 'faixaSemInternet'; f.className = 'faixa-sem-internet'; f.setAttribute('role', 'status');
        f.textContent = '📴 Sem internet: usando as provas guardadas no aparelho. O Drive sincroniza quando a conexão voltar.';
        document.body.prepend(f);
    }
    f.hidden = navigator.onLine;
}
addEventListener('online', atualizarFaixaSemInternet);
addEventListener('offline', atualizarFaixaSemInternet);
atualizarFaixaSemInternet();

/* ---------- o que já está guardado ---------- */
const _urlDados = (b, a, f) => new URL(`dados/${encodeURIComponent(b)}/${encodeURIComponent(a)}/${f}`, location.href).href;
async function situacaoGuardada() {
    if (!('caches' in window)) return { bancas: {}, guia: false };
    const c = await caches.open(CACHE_SITE_CRIVO);
    const bancas = {};
    for (const b of Object.keys(exams || {}).sort()) {
        const anos = Object.keys(exams[b] || {});
        let ok = 0;
        for (const a of anos) if (await c.match(_urlDados(b, a, 'questoes.json'))) ok++;
        bancas[b] = { total: anos.length, guardadas: ok };
    }
    const guia = !!(await caches.match(new URL('plantao.html', location.href).href));
    return { bancas, guia };
}
async function espacoUsado() {
    try { const e = await navigator.storage.estimate(); return e.usage || 0; } catch { return 0; }
}
const _mb = n => n < 1e6 ? 'menos de 1 MB' : `${(n / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} MB`;

/* ---------- baixar uma banca: questões, correções e imagens de cada edição ---------- */
async function baixarBanca(b, aoProgredir) {
    const anos = Object.keys(exams[b] || {}).sort((x, y) => y.localeCompare(x));
    let feitas = 0, falhas = 0;
    for (const a of anos) {
        try {
            const textos = [];
            for (const f of ['questoes.json', 'correcoes.json']) {
                const r = await fetch(_urlDados(b, a, f), { cache: 'no-cache' });
                if (r.ok) textos.push(await r.text()); else if (f === 'questoes.json') throw new Error('HTTP ' + r.status);
            }
            const imgs = new Set();
            for (const t of textos) for (const m of t.matchAll(/dados\/[^"'\\\s)]+?\.(?:jpe?g|png|gif|webp|svg)/gi)) imgs.add(m[0]);
            await Promise.all([...imgs].map(i => fetch(new URL(i, location.href).href).catch(() => null)));
        } catch (e) { falhas++; console.warn('baixar', b, a, e); }
        feitas++;
        aoProgredir(feitas, anos.length);
    }
    return falhas;
}

/* ---------- janela "Usar sem internet" ---------- */
async function abrirSemInternet() {
    if (!Object.keys(exams || {}).length) { try { await loadManifest(); } catch {} }
    const ov = document.createElement('div');
    ov.className = 'modal-overlay'; ov.id = 'semInternetOverlay';
    ov.innerHTML = '<div class="modal sem-internet" role="dialog" aria-modal="true" aria-labelledby="semInternetTit">'
        + '<h3 id="semInternetTit">📥 Usar sem internet</h3>'
        + '<p class="desemp-nota">O que você abre já fica guardado no aparelho. Para estudar tudo sem internet, baixe aqui as provas (questões, correções e imagens). '
        + 'Com internet, as provas guardadas se atualizam sozinhas quando você as abre.</p>'
        + '<div id="semInternetLista"></div><p class="desemp-nota" id="semInternetEspaco"></p><p class="plano-ed-msg" id="semInternetMsg" role="status"></p>'
        + '<div class="sem-internet-botoes"><button type="button" class="auth-btn home-btn-start" id="semInternetBaixar">📥 Baixar as marcadas</button>'
        + '<button type="button" class="auth-btn home-btn-secondary" id="semInternetApagar">🗑️ Apagar o que foi guardado</button>'
        + '<button type="button" class="auth-btn home-btn-secondary" id="semInternetFechar">Fechar</button></div></div>';
    document.body.appendChild(ov);
    const lista = ov.querySelector('#semInternetLista'), msg = t => { ov.querySelector('#semInternetMsg').textContent = t; };
    const disponivel = _swPermitido();
    let baixando = false;
    const desenhar = async () => {
        const s = await situacaoGuardada();
        const marcado = {};
        lista.querySelectorAll('input[data-item]').forEach(i => { marcado[i.dataset.item] = i.checked; });
        const est = (g, t) => g >= t ? '<span class="si-ok">✓ guardada</span>' : g ? `${g} de ${t} guardadas` : '—';
        lista.innerHTML = Object.keys(exams || {}).sort().map(b => {
            const x = s.bancas[b] || { total: 0, guardadas: 0 };
            return `<label class="si-linha"><input type="checkbox" data-item="${escapeHtml(b)}" ${marcado[b] !== false ? 'checked' : ''}>`
                + `<span>${escapeHtml(b)}<small>${_plural(x.total, 'edição', 'edições')}</small></span><span class="si-est" data-est="${escapeHtml(b)}">${est(x.guardadas, x.total)}</span></label>`;
        }).join('')
            + `<label class="si-linha"><input type="checkbox" data-item="guia" ${marcado.guia !== false ? 'checked' : ''}>`
            + `<span>Guia de Plantão<small>com os PDFs das fontes · cerca de 24 MB</small></span><span class="si-est" data-est="guia">${s.guia ? '<span class="si-ok">✓ guardado</span>' : '—'}</span></label>`;
        ov.querySelector('#semInternetEspaco').textContent = disponivel ? `Espaço usado pelo CRIVO no aparelho: ${_mb(await espacoUsado())}.` : '';
    };
    const fechar = () => { if (baixando && !confirm('O download ainda não terminou. Fechar assim mesmo? O que já baixou fica guardado.')) return; ov.remove(); };
    ov.addEventListener('click', async ev => {
        if (ev.target === ov || ev.target.id === 'semInternetFechar') return fechar();
        if (ev.target.id === 'semInternetApagar') {
            if (!confirm('Apagar do aparelho as provas e o Guia guardados? O seu progresso não é apagado.')) return;
            const c = await caches.open(CACHE_SITE_CRIVO);
            for (const k of await c.keys()) if (/\/dados\/[^/]+\/[^/]+\/(questoes\.json|correcoes\.json|img\/)/.test(new URL(k.url).pathname)) await c.delete(k);
            for (const k of await caches.keys()) if (k.startsWith('guia-')) await caches.delete(k);
            msg('Pronto: as provas e o Guia guardados foram apagados do aparelho.');
            return desenhar();
        }
        if (ev.target.id !== 'semInternetBaixar' || baixando) return;
        if (!disponivel) return msg('Este navegador não permite guardar o site para usar sem internet.');
        if (!navigator.onLine) return msg('Conecte-se à internet para baixar.');
        const itens = [...lista.querySelectorAll('input[data-item]:checked')].map(i => i.dataset.item);
        if (!itens.length) return msg('Marque pelo menos uma prova ou o Guia.');
        baixando = true; ev.target.disabled = true; msg('Baixando… pode continuar usando o CRIVO.');
        try { await navigator.storage.persist(); } catch {}
        await guardarEstrutura().catch(() => {});
        let falhas = 0;
        for (const it of itens) {
            const el = lista.querySelector(`[data-est="${CSS.escape(it)}"]`);
            if (it === 'guia') {
                if (el) el.textContent = 'baixando…';
                try { const r = await fetch('plantao.html'); if (!r.ok) throw new Error('HTTP ' + r.status); await r.arrayBuffer(); } catch (e) { falhas++; }
            } else {
                falhas += await baixarBanca(it, (f, t) => { if (el) el.innerHTML = `baixando ${f}/${t}<span class="si-barra"><i style="width:${Math.round(f / t * 100)}%"></i></span>`; });
            }
        }
        baixando = false; ev.target.disabled = false;
        msg(falhas ? `Terminou, mas ${_plural(falhas, 'item falhou', 'itens falharam')}. Toque em "Baixar as marcadas" de novo para tentar.` : 'Pronto: o que você marcou está guardado e funciona sem internet.');
        desenhar();
    });
    if (!disponivel) msg('Este navegador não permite guardar o site para usar sem internet.');
    desenhar();
}
document.getElementById('semInternetBtnHome')?.addEventListener('click', abrirSemInternet);
