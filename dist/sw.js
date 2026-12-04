const CACHE='continuum-m0-shell-v1';const paths=['./','./index.html','./app.js','./bench/worker.js','./bench/terrain.js','./bench/store.js','./bench/oracle.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(paths)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;e.respondWith(caches.open(CACHE).then(async c=>(await c.match(e.request))??fetch(e.request)));});
