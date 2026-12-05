import {SQLiteStore} from '../sqlite.mjs';
import {StreamEngine} from '../stream-engine.mjs';
import {randomBytes,createHash} from 'node:crypto';
import {NextEngine} from '../engine.mjs';
import {collectGarbage,inspectMaintenance} from '../gc.mjs';
import {gcSuite,makePlan} from './gc-contracts.mjs';
import {mkdtemp,rm,mkdir,writeFile,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'continuum-gc-')),path=join(dir,'cache.sqlite');let store;
let rows=[];
try{
 store=await SQLiteStore.open(path);rows=await gcSuite(store);
 const c=new NextEngine(store,'gc-reopen');await c.build(await makePlan(71),{budgetBytes:65536});
 const paused=await collectGarbage(store,{pageSize:1,maxPages:2});assert(!paused.done);store.close();store=null;
 store=await SQLiteStore.open(path);const journal=await inspectMaintenance(store);assert.equal(journal.token,paused.token);assert.equal(journal.pages,paused.pages);
 const result=await collectGarbage(store,{pageSize:2});assert(result.done);assert.equal(result.token,paused.token);
 const e=new NextEngine(store,'gc-reopen'),seen=[];await e.visitPublished(65536,(_,b)=>seen.push(...b));assert.deepEqual(seen,Array(8).fill(71).concat(Array(8).fill(171)));
 rows.push({label:'Durable maintenance journal survives SQLite close/reopen',pass:true,pages:result.pages});
 // Separate real disk database, with enough historical payload to measure physical shrinkage.
 store.close();store=null;
 const cp=join(dir,'compact.sqlite');store=await SQLiteStore.open(cp);
 const opts={chunkBytes:256*1024,budgetBytes:32*1048576,concurrency:4};
 const base=randomBytes(8*1048576),current=randomBytes(8*1048576),edit=Buffer.from(current);edit[0]^=1;
 const stream=new StreamEngine(store,'compact');
 await stream.buildStream(new Blob([base]),opts);await stream.buildStream(new Blob([current]),opts);
 const controller=new AbortController();
 await assert.rejects(()=>stream.buildStream(new Blob([edit]),{...opts,signal:controller.signal,onProgress:()=>controller.abort()}),/AbortError/);
 const preserved=await stream.inspect();assert(preserved.pending.committed>0);
 const gc=await collectGarbage(store);assert(gc.done&&gc.objectsDeleted>=64);
 const journalBefore=await inspectMaintenance(store);
 store.db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
 const bytesBefore=(await stat(cp)).size;
 const compact=store.compact(),bytesAfter=(await stat(cp)).size;
 assert(compact.checkpointComplete&&compact.before.freePages>0&&compact.after.freePages===0);
 assert(bytesBefore-bytesAfter>=8*1048576&&compact.reclaimedPageBytes===bytesBefore-bytesAfter);
 assert.deepEqual(await stream.inspect(),preserved);assert.deepEqual(await inspectMaintenance(store),journalBefore);
 assert.equal(store.db.prepare('PRAGMA quick_check').get().quick_check,'ok');
 store.close();store=null;
 store=await SQLiteStore.open(cp);const resumed=new StreamEngine(store,'compact');
 assert.deepEqual(await resumed.inspect(),preserved);
 async function verify(e,source){
  const h=createHash('sha256');let size=0;
  await e.visitPublished(opts.budgetBytes,(_,b)=>{h.update(b);size+=b.length});
  assert.equal(size,source.length);assert.equal(h.digest('hex'),createHash('sha256').update(Uint8Array.from(source,x=>x^165)).digest('hex'));
 }
 await verify(resumed,current);
 const done=await resumed.buildStream(new Blob([edit]),opts);assert(done.published&&done.initial===preserved.pending.committed&&done.computed===0);
 await verify(resumed,edit);
 rows.push({label:'Physical SQLite compaction preserves published bytes, pending frontier and GC journal after reopen',pass:true,bytesBefore,bytesAfter,compact,objectsDeleted:gc.objectsDeleted,resumedFrom:done.initial});
 // A second connection retaining a WAL snapshot must block truncation before VACUUM.
 const reader=await SQLiteStore.open(cp);
 try{
  reader.db.exec('BEGIN');await reader.read('project:compact');
  await store.atomic(['probe:compact'],t=>t.put('probe:compact',1));
  store.db.exec('PRAGMA busy_timeout=50');
  assert.throws(()=>store.compact(),/compaction blocked/);
  reader.db.exec('ROLLBACK');
  assert(store.compact().checkpointComplete);assert.equal(await store.read('probe:compact'),1);
  await verify(resumed,edit);
  rows.push({label:'Busy WAL reader prevents compaction; retry preserves bytes',pass:true});
 }finally{reader.close()}
 const memory=await SQLiteStore.open(':memory:');
 try{assert.throws(()=>memory.compact(),/disk-backed WAL/);rows.push({label:'In-memory compaction rejected',pass:true})}finally{memory.close()}
}catch(e){rows.push({label:'Native collection/reopen',pass:false,error:String(e),stack:e.stack})}
finally{store?.close();await rm(dir,{recursive:true,force:true})}
await mkdir('next/results',{recursive:true});await writeFile('next/results/native-gc.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));assert.equal(rows.length,9);assert(rows.every(r=>r.pass));
