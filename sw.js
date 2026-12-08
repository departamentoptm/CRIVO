/* CRIVO: guarda o Guia de Plantão no aparelho para funcionar sem internet (atualização 49).
   Só cuida do plantao.html; todo o resto do site passa direto pela internet, como antes.
   A versão abaixo é trocada por ferramentas/publicar_guia.py a cada nova versão do Guia. */
const VERSAO_GUIA = 'guia-312f42879a55';
const ehGuia = url => new URL(url).pathname.endsWith('/plantao.html');

self.addEventListener('install', e => {
    e.waitUntil(caches.open(VERSAO_GUIA).then(c => c.add('plantao.html')).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
    e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('guia-') && k !== VERSAO_GUIA).map(k => caches.delete(k))))
        .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
    if (e.request.method !== 'GET' || !ehGuia(e.request.url)) return;
    e.respondWith(caches.open(VERSAO_GUIA).then(c => c.match('plantao.html').then(r => r || fetch(e.request).then(resp => {
        if (resp.ok) c.put('plantao.html', resp.clone());
        return resp;
    }))));
});
