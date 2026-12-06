import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {serialize} from 'node:v8';
import {randomBytes} from 'node:crypto';
import {connect} from 'node:net';
import {SQLiteStore,NextEngine,RemoteExecutor,buildAndExportGraph,exportFile} from '../native-sdk.mjs';
import {startRemoteWorker} from '../remote-worker.mjs';
import {readBounded,FRAME_TYPE} from '../remote-protocol.mjs';
import {sample} from './contracts.mjs';
const dir=await mkdtemp(join(tmpdir(),'continuum-hardening-')),rows=[];
const run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
const schema='CREATE TABLE kv (k TEXT PRIMARY KEY,v BLOB NOT NULL) WITHOUT ROWID';
function create(name,sql){const p=join(dir,name),db=new DatabaseSync(p);try{db.exec(sql)}finally{db.close()}return p}
try{
 await run('Foreign schemas and unsupported versions rejected without file mutation',async()=>{
  for(const [i,sql] of ['CREATE TABLE unrelated (id INTEGER PRIMARY KEY)',schema+'; CREATE TRIGGER foreign_trigger AFTER INSERT ON kv BEGIN SELECT 1; END',schema+'; PRAGMA application_id=99',schema+'; PRAGMA user_version=99','CREATE TABLE kv (k TEXT PRIMARY KEY,v TEXT NOT NULL) WITHOUT ROWID','PRAGMA application_id=1129598257; PRAGMA user_version=1'].entries()){
   const p=create('foreign-'+i+'.sqlite',sql),before=await readFile(p);
   await assert.rejects(()=>SQLiteStore.open(p),/foreign|unsupported|missing Continuum/);
   assert.deepEqual(await readFile(p),before);
  }
 });
 await run('Compatible legacy cache claims ownership without losing data, new format reopens',async()=>{
  const p=create('legacy.sqlite',schema),db=new DatabaseSync(p);
  db.prepare('INSERT INTO kv VALUES(?,?)').run('probe:legacy',serialize({value:71}));db.close();
  let s=await SQLiteStore.open(p);
  try{
   assert.deepEqual(await s.read('probe:legacy'),{value:71});
   assert.equal(s.db.prepare('PRAGMA application_id').get().application_id,1129598257);
   assert.equal(s.db.prepare('PRAGMA user_version').get().user_version,1);
   const e=new NextEngine(s,'legacy');assert((await e.build(await sample(),{budgetBytes:65536})).published);
   s.close();s=await SQLiteStore.open(p);
   const warm=await new NextEngine(s,'legacy').build(await sample(),{budgetBytes:65536});assert(!warm.published&&warm.reused===5);
  }finally{s.close()}
  await assert.rejects(()=>SQLiteStore.open(':memory:',{groupedReads:'yes'}),/invalid SQLite options/);
  const graphStore=await SQLiteStore.open(join(dir,'delivery.sqlite'));
  try{
   const e=new NextEngine(graphStore,'delivery'),plan=await sample(),opts={budgetBytes:65536};
   const occupied=join(dir,'occupied-graph.bin');await writeFile(occupied,Uint8Array.of(99));
   await assert.rejects(()=>buildAndExportGraph(e,plan,occupied,opts),/output already exists/);
   assert.equal((await e.inspect()).root,null);assert.equal((await e.inspect()).pending,null);
   assert.deepEqual(await readFile(occupied),Buffer.from([99]));
   const first=join(dir,'cold-graph.bin'),second=join(dir,'warm-graph.bin');
   const cold=await buildAndExportGraph(e,plan,first,opts),warm=await buildAndExportGraph(e,plan,second,opts);
   assert(cold.build.published&&!cold.receipt.fused&&!warm.build.published&&warm.receipt.fused);
   assert.equal(cold.receipt.sha256,warm.receipt.sha256);assert.deepEqual(await readFile(first),await readFile(second));
   const wrong=join(dir,'wrong-graph.bin');
   await assert.rejects(()=>exportFile(e,wrong,{...opts,expectedIdentity:'0'.repeat(64)}),/published identity changed/);
   await assert.rejects(()=>readFile(wrong),{code:'ENOENT'});
   assert.equal((await graphStore.scanKeys('pin:')).length,0);
  }finally{graphStore.close()}
 });
 await run('Fragmented remote frames stay bounded and reject oversized input',async()=>{
  async function* chunks(n){for(let i=0;i<n;i++)yield Uint8Array.of(i&255)}
  const b=await readBounded(chunks(8193),8193);assert.equal(b.length,8193);assert(b.every((x,i)=>x===(i&255)));
  await assert.rejects(()=>readBounded(chunks(8194),8193),/frame too large/);
 });
 await run('Remote incomplete request deadline releases admission and normal work resumes',async()=>{
  const token=randomBytes(32).toString('base64url'),service=await startRemoteWorker({token,concurrency:1,maxBytes:1024,deadlineMs:1000,maxConnections:4});
  let socket,client;
  try{
   const port=Number(new URL(service.url).port);
   socket=connect(port,'127.0.0.1');socket.on('error',()=>{});socket.resume();
   const closed=new Promise(resolve=>socket.once('close',resolve));
   await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('error',reject)});
   socket.write('POST /v1/kernel HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer '+token+'\r\nContent-Type: '+FRAME_TYPE+'\r\nContent-Length: 16\r\n\r\n');
   const until=async(fn,ms)=>{const t=Date.now();while(!fn()){if(Date.now()-t>ms)throw Error('condition timeout');await new Promise(r=>setTimeout(r,20))}};
   await until(()=>service.stats().active===1,800);
   // Observe server-side release independently of client TCP notification.
   await until(()=>service.stats().active===0&&service.stats().connections===0,3000);
   let timer;
   try{await Promise.race([closed,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('socket deadline failed')),4000)})])}finally{clearTimeout(timer)}
   assert.equal(service.stats().active,0);
   client=new RemoteExecutor({endpoints:[service.url],token,maxBytes:1024,concurrency:1,timeoutMs:5000});
   const b=Uint8Array.of(4,5,6),out=await client.run('copy',{},[b],b.length);assert.deepEqual(out,b);
   return {stats:service.stats()};
  }finally{socket?.destroy();await client?.close();await service.close()}
 });
}finally{await rm(dir,{recursive:true,force:true});await mkdir('next/results',{recursive:true});await writeFile('next/results/native-hardening.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2))}
assert.equal(rows.length,4);assert(rows.every(r=>r.pass));
