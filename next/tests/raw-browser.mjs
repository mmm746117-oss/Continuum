import {BrowserStore} from '../idb.mjs';
import {StreamEngine} from '../stream-engine.mjs';
import {suite} from './contracts.mjs';
const assert=(v,m='assertion failed')=>{if(!v)throw Error(m)};
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
export async function rawBrowserSuite(){
 const name='raw-test-'+crypto.randomUUID(),rows=[];let raw,standard;
 try{
  standard=await BrowserStore.open(name);raw=await BrowserStore.open(name,{rawObjects:true});
  for(const row of await suite(raw))rows.push({...row,label:'Raw IDB: '+row.label});
  const key='obj:raw-probe',input=new Uint8Array([9,1,2,3,8]),sub=input.subarray(1,4);
  await raw.atomic([key],t=>t.put(key,sub));input.fill(7);
  assert(await standard.read(key)===null,'storage namespace collision');
  const stored=await req(raw.db.transaction('kv').objectStore('kv').get(key));
  assert(stored instanceof ArrayBuffer&&stored.byteLength===3,'raw storage encoding');
  const decoded=await raw.read(key);assert(decoded instanceof Uint8Array&&decoded.join()==='1,2,3','subarray isolation');
  decoded.fill(0);assert((await raw.readMany([key,key,'missing'])).get(key).join()==='1,2,3');
  await raw.atomic([key],t=>{assert(t.get(key).join()==='1,2,3');t.remove(key)});
  assert(await raw.read(key)===null);
  const chunkBytes=256*1024,count=32,budgetBytes=32*1048576,opts={chunkBytes,budgetBytes,concurrency:4};
  const bytes=new Uint8Array(chunkBytes*count);let x=1234567;
  for(let i=0;i<bytes.length;i++){x^=x<<13;x^=x>>>17;x^=x<<5;bytes[i]=x&255}
  const source=new Blob([bytes]),e0=new StreamEngine(standard,'raw-bench'),e1=new StreamEngine(raw,'raw-bench');
  const p0=await e0.buildStream(source,opts),p1=await e1.buildStream(source,opts);
  assert(p0.published&&p1.published&&p0.identity===p1.identity,'cold identity mismatch');
  raw.close();raw=await BrowserStore.open(name,{rawObjects:true});
  const arms=[{label:'typed',engine:e0,g:p0.generation},{label:'raw',engine:new StreamEngine(raw,'raw-bench'),g:p1.generation}],samples=[];
  async function run(a,record){
   const start=performance.now(),r=await a.engine.buildStream(source,opts),warmMs=performance.now()-start;
   assert(!r.published&&r.generation===a.g&&r.reused===count*2&&r.computed===0&&r.scannedBytes===bytes.length&&r.verifiedObjects===count*2&&r.peakManagedBytes<=budgetBytes,'warm metrics');
   let offset=0;const begin=performance.now();
   const receipt=await a.engine.visitPublished(budgetBytes,(_,b)=>{
    for(let j=0;j<b.length;j++)assert(b[j]===(bytes[offset+j]^165),'output byte oracle');
    offset+=b.length;
   });
   const exportMs=performance.now()-begin;
   assert(offset===bytes.length&&receipt.verifiedObjects===count,'export metrics');
   if(record)samples.push({arm:a.label,warmMs,exportMs});
  }
  for(const a of arms)await run(a,false);
  for(let i=0;i<5;i++)for(const a of i%2?[...arms].reverse():arms)await run(a,true);
  const summary=Object.fromEntries(arms.map(a=>[a.label,Object.fromEntries(['warmMs','exportMs'].map(k=>[k,median(samples.filter(s=>s.arm===a.label).map(s=>s[k]))]))]));
  rows.push({label:'Raw IDB isolation, reopen and paired strict streaming benchmark',pass:true,bytes:bytes.length,summary,samples,scope:'same input, separate stores; full source scan, stored payload verification and verified export with byte oracle; no external sink'});
 }catch(e){rows.push({label:'Raw IDB qualification',pass:false,error:String(e),stack:e.stack})}
 finally{raw?.close();standard?.close()}
 return rows;
}
