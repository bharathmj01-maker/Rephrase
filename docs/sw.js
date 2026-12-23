// Lets the page use several processor cores, and lets it open without internet. The AI model is stored separately.
const cache = 'rephrase-3', files = ['./', 'style.css', 'app.js', 'checks.js', 'model.js', 'prompts.json', 'wllama.js', 'wllama.wasm.gz', 'favicon.ico', 'licences.txt'];
self.addEventListener('install', e => e.waitUntil(caches.open(cache).then(c => c.addAll(files.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(all => Promise.all(all.filter(k => k.startsWith('rephrase-') && k !== cache).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const saved = await caches.open(cache);
    let r;
    try { r = await fetch(e.request, { cache: 'no-cache' }); if (r.ok) e.waitUntil(saved.put(e.request, r.clone())); }
    catch { r = await saved.match(e.request, { ignoreSearch: true }) ?? Response.error(); }
    if (r.status !== 200) return r;
    const headers = new Headers(r.headers);
    headers.set('Cross-Origin-Opener-Policy', 'same-origin'); headers.set('Cross-Origin-Embedder-Policy', 'require-corp'); headers.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
  })());
});
