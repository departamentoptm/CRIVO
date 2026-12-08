/* CRIVO sem internet (atualizações 49 e 50).
   - Guia de Plantão (plantao.html): guardado no aparelho e aberto direto dele; troca quando sai uma versão nova
     (a linha VERSAO_GUIA é atualizada por ferramentas/publicar_guia.py).
   - Resto do site (páginas, estilos, códigos, provas, correções e imagens): primeiro tenta a internet e guarda a
     resposta; sem internet (ou se a internet demorar mais de 8 s), usa a cópia guardada. Assim tudo o que você abre
     fica disponível offline e se atualiza sozinho quando há conexão.
   - Outros sites (Google Drive, contador de visitas) passam direto, sem cópia. */
const VERSAO_GUIA = 'guia-479970c157cd';
const CACHE_SITE = 'crivo-site';
const ehGuia = url => new URL(url).pathname.endsWith('/plantao.html');

/* o Guia (cerca de 24 MB) só é baixado quando você o abre ou o marca em "Usar sem internet", nunca sozinho */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

const apagarGuiasAntigos = () => caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('guia-') && k !== VERSAO_GUIA).map(k => caches.delete(k))));
function doGuia(req) {
    return caches.open(VERSAO_GUIA).then(c => c.match('plantao.html').then(r => r || fetch(req).then(resp => {
        if (resp.ok) c.put('plantao.html', resp.clone()).then(apagarGuiasAntigos);
        return resp;
    }).catch(() => caches.match('plantao.html').then(v => v || Response.error()))));   /* sem internet: a versão anterior, se houver */
}
function doSite(e) {
    const req = e.request;
    const daRede = fetch(req).then(resp => {
        if (resp.ok && resp.type === 'basic') { const copia = resp.clone(); e.waitUntil(caches.open(CACHE_SITE).then(c => c.put(req, copia))); }
        return resp;
    });
    const guardada = () => caches.open(CACHE_SITE).then(c => c.match(req));
    return new Promise(resolve => {
        let pronto = false;
        const usar = r => { if (!pronto && r) { pronto = true; resolve(r); } };
        const espera = setTimeout(() => guardada().then(usar), 8000);
        daRede.then(r => { clearTimeout(espera); usar(r); })
            .catch(() => { clearTimeout(espera); guardada().then(r => { if (r) usar(r); else { pronto = true; resolve(Response.error()); } }); });
    });
}
self.addEventListener('fetch', e => {
    const req = e.request;
    if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
    if (ehGuia(req.url)) return e.respondWith(doGuia(req));
    if (new URL(req.url).pathname.endsWith('/sw.js')) return;
    e.respondWith(doSite(e));
});
