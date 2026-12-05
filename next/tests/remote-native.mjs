import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {mkdir,writeFile} from 'node:fs/promises';
import {SQLiteStore,StreamEngine,NextEngine,planChunks,RemoteExecutor} from '../native-sdk.mjs';
import {makeRequest,readRequest,makeResponse,FRAME_TYPE} from '../remote-protocol.mjs';
import assert from 'node:assert/strict';
const token=randomBytes(32).toString('base64url'),rows=[],children=[];
const run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
const childPath=fileURLToPath(new URL('../remote-worker-cli.mjs',import.meta.url));
async function launch(){
 const c=spawn(process.execPath,[childPath,'--port','0','--workers','4','--max-kib','64'],{env:{...process.env,CONTINUUM_WORKER_TOKEN:token},stdio:['ignore','pipe','pipe']});
 children.push(c);
 return new Promise((resolve,reject)=>{
  let buffer='',stderr='',ready=false;const timer=setTimeout(()=>{c.kill();reject(Error('worker startup timeout'))},20000);
  c.stderr.on('data',b=>{stderr+=b.toString()});
  c.on('error',e=>{clearTimeout(timer);reject(e)});
  c.on('exit',code=>{clearTimeout(timer);if(!ready)reject(Error('worker exited before readiness '+code+': '+stderr))});
  c.stdout.on('data',b=>{
   if(ready)return;buffer+=b.toString();
   if(buffer.includes('\n')){try{const data=JSON.parse(buffer.split('\n')[0]);ready=true;clearTimeout(timer);resolve(data.url)}catch(e){clearTimeout(timer);reject(e)}}
  });
 });
}
async function stop(c){if(c.exitCode!==null||c.signalCode!==null)return;await new Promise(resolve=>{c.once('exit',resolve);c.kill();setTimeout(()=>{if(c.exitCode===null&&c.signalCode===null)c.kill('SIGKILL')},3000).unref()})}
let worker,store;
try{
 const urls=await Promise.all([launch(),launch()]);
 worker=new RemoteExecutor({endpoints:urls,token,maxBytes:65536,concurrency:4});store=await SQLiteStore.open(':memory:');
 await run('Two real worker processes, five kernel types and round-robin dispatch',async()=>{
  const a=Uint8Array.from({length:65535},(_,i)=>(i*17+253)&255),b=Uint8Array.from({length:a.length},(_,i)=>(i*31+251)&255);
  for(const name of ['copy','invert','xor','parity','add']){
   const outputs=await Promise.all(Array.from({length:4},()=>worker.run(name,{mask:165},name==='add'?[a,b]:[a],a.length)));
   const want=Uint8Array.from(a,(x,i)=>name==='copy'?x:name==='invert'?255-x:name==='xor'?x^165:name==='parity'?x&1:(x+b[i])&255);
   for(const r of outputs)assert.deepEqual(r,want);
  }
  const stats=worker.stats();assert.equal(stats.peakActive,4);assert.deepEqual(stats.perEndpoint,[10,10]);return {stats,distinctProcesses:children.length};
 });
 await run('Reject unauthenticated, malformed and digest-invalid requests',async()=>{
  const input=new Uint8Array([1,2,3]),request=await makeRequest('xor',{mask:165},[input],input.length,65536);
  const post=(body,auth)=>fetch(urls[0],{method:'POST',headers:{'Content-Type':FRAME_TYPE,Authorization:'Bearer '+auth},body});
  let r=await post(request.raw,'a'.repeat(43));assert.equal(r.status,401);await r.text();
  r=await post(new Uint8Array([0,0,0,99,1]),token);assert.equal(r.status,400);await r.text();
  const corrupted=request.raw.slice();corrupted[corrupted.length-1]^=1;
  r=await post(corrupted,token);assert.equal(r.status,400);await r.text();
  r=await post(new Uint8Array(2*65536+4096),token);assert.equal(r.status,413);await r.text();
  assert.throws(()=>new RemoteExecutor({endpoints:['http://192.0.2.1/v1/kernel'],token}),/HTTPS or loopback/);
 });
 await run('Wrong response identity and changed bytes rejected',async()=>{
  let server;
  try{
   server=createServer(async(req,res)=>{
    const chunks=[];for await(const b of req)chunks.push(b);
    const task=await readRequest(new Uint8Array(Buffer.concat(chunks)),65536),raw=await makeResponse(task.id,new Uint8Array(task.bytes));
    raw[raw.length-1]^=1;res.writeHead(200,{'Content-Type':FRAME_TYPE});res.end(raw);
   });await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
   const corrupt=new RemoteExecutor({endpoints:['http://127.0.0.1:'+server.address().port+'/v1/kernel'],token});
   try{await assert.rejects(()=>corrupt.run('copy',{},[new Uint8Array([1,2])],2),/response digest mismatch/)}finally{await corrupt.close()}
  }finally{if(server)await new Promise(ok=>{server.close(ok);server.closeAllConnections()})}
 });
 await run('Remote durable stream, historical CPU reuse and edited output',async()=>{
  const input=Uint8Array.from({length:65536+17},(_,i)=>(i*17+(i>>>12))&255),blob=new Blob([input]),opts={chunkBytes:4096,budgetBytes:8*1048576,concurrency:4};
  const e=new StreamEngine(store,'remote-stream'),r=await e.buildStream(blob,{...opts,pool:worker});assert(r.published&&r.computed===17);
  const local=new NextEngine(store,'remote-local'),lr=await local.build(await planChunks(blob,opts),opts);assert.equal(lr.computed,0);assert.equal(lr.reused,34);
  const changed=input.slice();changed[3*4096+7]^=1;const edit=await e.buildStream(new Blob([changed]),{...opts,pool:worker});assert.equal(edit.computed,1);
  let offset=0;await e.visitPublished(opts.budgetBytes,(_,b)=>{for(const x of b)assert.equal(x,changed[offset++]^165)});assert.equal(offset,changed.length);
  return {first:r,shared:lr,edit,stats:worker.stats()};
 });
 await run('Unavailable worker leaves old publication intact and local resume succeeds',async()=>{
  const e=new StreamEngine(store,'remote-failure'),opts={chunkBytes:4,budgetBytes:65536,concurrency:1};
  const base=new Blob([new Uint8Array([11,12,13,14,15,16,17,18])]);await e.buildStream(base,opts);
  const old=(await e.inspect()).root,changed=new Blob([new Uint8Array([31,32,33,34,35,36,37,38])]);
  await stop(children[0]);
  const dead=new RemoteExecutor({endpoints:[urls[0]],token,concurrency:1,timeoutMs:1000});
  try{await assert.rejects(()=>e.buildStream(changed,{...opts,pool:dead}),/fetch failed|AbortError|remote timeout/)}finally{await dead.close()}
  const s=await e.inspect();assert.equal(s.root.generation,old.generation);assert.equal(s.pending.committed,0);
  const result=await e.buildStream(changed,opts);assert(result.published);
  const bytes=[];await e.visitPublished(opts.budgetBytes,(_,b)=>bytes.push(...b));assert.deepEqual(bytes,[31,32,33,34,35,36,37,38].map(x=>x^165));
  return {initial:result.initial,computed:result.computed};
 });
}catch(e){rows.push({label:'Remote qualification setup',pass:false,error:String(e),stack:e.stack})}
finally{await worker?.close();store?.close();await Promise.all(children.map(stop))}
await mkdir('next/results',{recursive:true});await writeFile('next/results/remote.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));assert.equal(rows.length,5);assert(rows.every(r=>r.pass));
