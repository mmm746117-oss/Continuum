import {readFile,writeFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {SQLiteStore,NextEngine,nativePool,digest,kernelNode} from '../native-sdk.mjs';
import {kernel} from '../operators.mjs';
const [arm,dir,countText]=process.argv.slice(2),count=Number(countText);
if(!['next-inline','next-workers','direct'].includes(arm)||!Number.isSafeInteger(count)||count<1||count>128)throw Error('invalid benchmark args');
const file=(kind,i)=>join(dir,kind,String(i).padStart(3,'0')+'.bin');
const now=()=>performance.now(),start=now();
let store,pool;
try{
 if(arm==='direct'){
  for(let i=0;i<count;i++){const b=await readFile(file('inputs',i)),out=new Uint8Array(b.length);kernel('xor',{mask:165},[b],out);await writeFile(file('outputs',i),out)}
  console.log(JSON.stringify({computed:count,internalMs:now()-start})); 
 }else{
  store=await SQLiteStore.open(join(dir,'cache.sqlite'));
  if(arm==='next-workers')pool=nativePool(4);
  const e=new NextEngine(store,'pipeline'),nodes=[],outputs=[],scanStart=now();
  for(let i=0;i<count;i++){
   const path=file('inputs',i),s=await stat(path),b=await readFile(path),n=b.length,id='in-'+i;
   if(n!==s.size)throw Error('short input read');
   nodes.push({kind:'source',id,bytes:n,sha256:await digest(b),async load(out){const v=await readFile(path);if(v.length!==n)throw Error('size changed');out.set(v)}});
   outputs.push(kernelNode({id:'out-'+i,name:'xor',params:{mask:165},deps:[id],bytes:n},pool));
  }
  const scanMs=now()-scanStart,buildStart=now(),r=await e.build({nodes:[...nodes,...outputs],outputs:outputs.map(n=>n.id)},{budgetBytes:32*1048576,concurrency:pool?4:1});
  const buildMs=now()-buildStart,exportStart=now();let i=0;
  await e.visitPublished(32*1048576,async(entry,bytes)=>{if(entry.id!=='out-'+i)throw Error('output order');await writeFile(file('outputs',i++),bytes)});
  if(i!==count)throw Error('output count');
  const exportMs=now()-exportStart;
  console.log(JSON.stringify({scanMs,buildMs,exportMs,internalMs:now()-start,computed:r.computed,staged:r.staged,reused:r.reused,published:r.published,peakManagedBytes:r.peakManagedBytes}));
 }
}finally{await pool?.close();store?.close()}
