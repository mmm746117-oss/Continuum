import {cp,mkdir} from 'node:fs/promises';
await mkdir('dist',{recursive:true});
await cp('demo','dist',{recursive:true});

// Keep the corrected worker under its own service-worker scope for offline relaunch.
await mkdir('dist/protocol/bench',{recursive:true});
for(const name of ['protocol-worker.js','protocol-terrain.js','protocol-store.js'])await cp('dist/bench/'+name,'dist/protocol/bench/'+name);
