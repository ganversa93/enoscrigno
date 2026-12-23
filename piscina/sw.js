// Apre l'app dalla cache (subito, anche senza rete) e intanto aggiorna la copia
// salvata: una nuova versione pubblicata compare all'apertura successiva.
const CACHE = 'piscina-v1';
const FILE = ['./', 'index.html', 'style.css', 'calc.js', 'procedure.js', 'app.js', 'manifest.json',
  'icone/icona-192.png', 'icone/icona-512.png', 'icone/maschera-512.png', 'icone/apple-180.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILE.map(f => new Request(f, { cache: 'reload' })))));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  // Solo le cache di questa app: sullo stesso dominio possono essercene altre.
  e.waitUntil(caches.keys()
    .then(n => Promise.all(n.filter(x => x.startsWith('piscina-') && x !== CACHE).map(x => caches.delete(x))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const q = e.request;
  if (q.method !== 'GET' || new URL(q.url).origin !== location.origin) return;
  const rete = fetch(q.url, { cache: 'no-cache' }).then(async r => {
    if (r.ok) await (await caches.open(CACHE)).put(q.url, r.clone());
    return r;
  });
  e.waitUntil(rete.catch(() => {}));
  e.respondWith(caches.open(CACHE).then(async c => {
    const salvata = await c.match(q.url, { ignoreSearch: true });
    if (salvata) return salvata;
    try { return await rete; }
    catch (err) {
      const home = q.mode === 'navigate' && await c.match('index.html');
      if (home) return home;
      throw err;
    }
  }));
});
