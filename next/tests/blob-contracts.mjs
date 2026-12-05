import {BlobBrowserStore,BrowserStore,NextEngine,StreamEngine,planChunks,digest,collectGarbage} from '../browser-sdk.mjs';
import {suite} from './contracts.mjs';
const check=(v,m='assertion failed')=>{if(!v)throw Error(m)};
async function reject(fn,re){try{await fn()}catch(e){check(re.test(String(e)),String(e));return}throw Error('expected rejection')}
const opts={chunkBytes:256*1024,budgetBytes:32*1048576,concurrency:4};
function fixture(count=128){
 return new Blob(Array.from({length:count},(_,i)=>{
  const b=new Uint8Array(opts.chunkBytes);let x=(i+1)*1234567;
  for(let j=0;j<b.length;j++){x^=x<<13;x^=x>>>17;x^=x<<5;b[j]=x&255}return b;
 }));
}
async function verify(e,blob){
 let offset=0;await e.visitPublished(opts.budgetBytes,async(_,b)=>{
  const src=new Uint8Array(await blob.slice(offset,offset+b.length).arrayBuffer());
  check(src.length===b.length&&b.every((v,i)=>v===(src[i]^165)),'byte oracle');offset+=b.length;
 });check(offset===blob.size,'output length');
}
export async function blobSuite(){
 const rows=[],run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 const name='blob-'+crypto.randomUUID();let store=await BlobBrowserStore.open(name);
 try{
  await run('Full core contract suite with actual Blob storage',async()=>{
   const contracts=await suite(store);check(contracts.length===10&&contracts.every(x=>x.pass),JSON.stringify(contracts));
   const key=(await store.scanKeys('obj:'))[0];check(await store.meta.read(key) instanceof Blob,'not stored as Blob');
   return {contracts};
  });
  await run('Concurrent revision changes reject without partial commit',async()=>{
   const other=await BlobBrowserStore.open(name);
   try{
    const original=store.snapshot.bind(store);let injected=false;
    store.snapshot=async keys=>{
     const rows=await original(keys);
     if(!injected){injected=true;await other.atomic(['race-probe'],t=>t.put('race-probe',2))}
     return rows;
    };
    try{await reject(()=>store.atomic(['race-probe','race-leak'],t=>{t.put('race-probe',3);t.put('race-leak',true)}),/stale Blob transaction/)}
    finally{store.snapshot=original}
    check(await store.read('race-probe')===2&&await store.read('race-leak')===null,'stale transaction leaked');
    await store.atomic(['race-probe'],t=>t.put('race-probe',4));check(await other.read('race-probe')===4);
   }finally{other.close()}
  });
  await run('Snapshot Blob decode preserves exact slices and caller isolation',async()=>{
   const backing=new Uint8Array([9,1,2,3,8]),value=backing.subarray(1,4),key='obj:'+await digest(value);
   await store.atomic([key],t=>t.put(key,value));backing.fill(0);
   const first=await store.read(key);check(first.join()==='1,2,3');first.fill(0);
   check((await store.read(key)).join()==='1,2,3');
   await store.atomic([key],t=>t.remove(key),{writeOnly:[key]});check(await store.read(key)===null);
  });
  await run('Interrupted edit survives close/reopen and garbage collection',async()=>{
   const blob=fixture(4),e=new StreamEngine(store,'blob-stream'),cold=await e.buildStream(blob,opts);
   check(cold.published);const a=new Uint8Array(await blob.arrayBuffer());a[17]^=1;const edited=new Blob([a]),c=new AbortController();
   await reject(()=>e.buildStream(edited,{...opts,concurrency:1,signal:c.signal,onProgress:p=>{if(p.committed>=2)c.abort()}}),/AbortError/);
   check((await e.inspect()).pending.committed===2);await verify(e,blob);store.close();store=await BlobBrowserStore.open(name);
   const reopened=new StreamEngine(store,'blob-stream'),r=await reopened.buildStream(edited,opts);
   check(r.initial===2&&r.computed===0&&r.published);await verify(reopened,edited);
   check((await collectGarbage(store,{pageSize:64})).done);await verify(reopened,edited);
   return {resume:r};
  });
 }finally{store.close()}
 return rows;
}
export async function blobBenchmark(){
 const blob=fixture(),plan=await planChunks(blob,opts),stores={},rows=[];
 const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
 try{
  for(const [id,cls] of [['idb',BrowserStore],['blob',BlobBrowserStore]])stores[id]=await cls.open('blobbench-'+crypto.randomUUID());
  const engines=Object.fromEntries(Object.entries(stores).map(([id,s])=>[id,new NextEngine(s,'bench')]));
  for(const id of ['idb','blob']){
   const start=performance.now(),r=await engines[id].build(plan,opts);check(r.published&&r.computed===128);
   rows.push({arm:id,phase:'cold',ms:performance.now()-start});await verify(engines[id],blob);
  }
  async function sample(id,trial,record){
   const e=engines[id],t=performance.now(),r=await e.build(plan,opts),buildMs=performance.now()-t;
   check(!r.published&&r.computed===0&&r.reused===256&&r.verifiedObjects===256&&r.peakManagedBytes<=opts.budgetBytes,'strict warm metrics');
   let bytes=0;const start=performance.now(),receipt=await e.visitPublished(opts.budgetBytes,(_,b)=>{bytes+=b.length}),exportMs=performance.now()-start;
   check(bytes===blob.size&&receipt.verifiedObjects===128,'export metrics');
   if(record)rows.push({arm:id,phase:'warm',trial,buildMs,exportMs});
  }
  await sample('idb',-1,false);await sample('blob',-1,false);
  for(let i=0;i<5;i++)for(const id of i%2?['blob','idb']:['idb','blob'])await sample(id,i,true);
  for(const e of Object.values(engines))await verify(e,blob);
  const summary={};for(const id of ['idb','blob']){
   const r=rows.filter(x=>x.arm===id&&x.phase==='warm');
   summary[id]={coldMs:rows.find(x=>x.arm===id&&x.phase==='cold').ms,warmMedianMs:median(r.map(x=>x.buildMs)),exportMedianMs:median(r.map(x=>x.exportMs))};
  }
  return {pass:true,bytes:blob.size,rows,summary,scope:'same browser and pre-scanned 32MiB graph, full strict verification, five paired warm trials, independent output oracle; single cold sample; distinct conflict behavior'};
 }finally{for(const s of Object.values(stores))s.close()}
}
