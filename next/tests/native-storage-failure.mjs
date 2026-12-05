import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {SQLiteStore,NextEngine,digest} from '../native-sdk.mjs';
const dir=await mkdtemp(join(tmpdir(),'continuum-storage-failure-')),path=join(dir,'cache.sqlite'),rows=[];
let store;
const opts={budgetBytes:8*1048576,concurrency:1};
const old=Uint8Array.of(8,9,10),changed=new Uint8Array(randomBytes(256*1024));
async function plan(b){return {nodes:[{kind:'source',id:'asset',bytes:b.length,sha256:await digest(b),load(out){out.set(b)}}],outputs:['asset']}}
async function verify(engine,expected){let n=0;await engine.visitPublished(opts.budgetBytes,(_,b)=>{assert.deepEqual(b,expected);n++});assert.equal(n,1)}
try{
 store=await SQLiteStore.open(path);
 let e=new NextEngine(store,'disk-full');const initial=await e.build(await plan(old),opts);
 const pageCount=store.db.prepare('PRAGMA page_count').get().page_count;
 const cap=pageCount+4;assert.equal(store.db.prepare('PRAGMA max_page_count='+cap).get().max_page_count,cap);
 const p=await plan(changed);
 let failure;
 try{await e.build(p,opts)}catch(err){failure=err}
 assert(failure&&/database or disk is full|SQLITE_FULL/i.test(String(failure)),String(failure));
 const failed=await e.inspect();assert.equal(failed.root.generation,initial.generation);
 assert.equal(failed.pending?.committed,0);assert.equal(await store.read('obj:'+p.nodes[0].sha256),null);
 // Lift the real SQLite page limit before reopening and exporting the old root.
 store.db.exec('PRAGMA max_page_count=1073741823');store.close();store=null;
 store=await SQLiteStore.open(path);e=new NextEngine(store,'disk-full');
 await verify(e,old);
 const resumed=await e.build(p,opts);assert(resumed.published&&resumed.initial===0&&resumed.staged===1);
 await verify(e,changed);
 assert.equal(store.db.prepare('PRAGMA quick_check').get().quick_check,'ok');
 rows.push({label:'SQLite FULL during payload transaction rolls back and preserves previous root; reopen and resume',pass:true,pageCount,cap,error:String(failure),resumed});
}finally{store?.close();await rm(dir,{recursive:true,force:true});await mkdir('next/results',{recursive:true});await writeFile('next/results/native-storage-failure.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2))}
assert.equal(rows.length,1);
