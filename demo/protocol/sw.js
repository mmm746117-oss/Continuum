const CACHE='continuum-protocol-shell-v4';const paths=['./','./index.html','./app.js','./guided.js','./batch.js','./oracle.json','./bench/protocol-worker.js','./bench/protocol-terrain.js','./bench/protocol-store.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(paths)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;e.respondWith(caches.open(CACHE).then(async c=>(await c.match(e.request))??fetch(e.request)));});
