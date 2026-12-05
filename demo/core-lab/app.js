import {Continuum,exportPublished} from '../core/index.js';
import {deleteTestDatabase} from './delete-db.js';
const $=id=>document.getElementById(id),budget=8*1048576,namespace='core-studio-assets-v1',engine=new Continuum(namespace);
let selected=[],busy=false,worker,report=null;
const assert=(v,m)=>{if(!v)throw Error(m)};
const sample=(edit=false)=>[{path:'intro.txt',blob:new Blob([edit?'Hello, edited world!':'Hello, Continuum!'])},{path:'asset.bin',blob:new Blob([Uint8Array.from({length:1025},(_,i)=>i&255)])}];
const status=(s,d)=>{$('status').textContent=s;if(d!==undefined)$('detail').textContent=JSON.stringify(d,null,2)};
const compact=r=>({initial:r.initial,total:r.total,staged:r.staged,computed:r.computed,reused:r.reused,peakManagedBytes:r.peakManagedBytes,published:r.published,identity:r.manifest.identity});
function lock(v){busy=v;for(const id of ['files','sample','build','inspect','discard','cleanup','export','selftest','report'])$(id).disabled=v||(id==='report'&&!report);$('stop').disabled=true}
function run(name,assets,cutAt,display=false){
 return new Promise((resolve,reject)=>{
  const w=new Worker('./worker.js',{type:'module'});worker=w;if(display)$('stop').disabled=false;
  const timeout=setTimeout(()=>finish(Error('worker timeout')),240000);
  function finish(err,result,terminate=true){clearTimeout(timeout);if(terminate)w.terminate();if(worker===w)worker=null;$('stop').disabled=true;err?reject(err):resolve(result)}
  w.onerror=e=>finish(Error(e.message));
  w.onmessage=({data:m})=>{
   if(m.type==='scan'&&display){$('progress').max=m.total||1;$('progress').value=m.done;status('Scanning source files…')}
   if(m.type==='progress'&&display){$('progress').max=m.total;$('progress').value=m.committed;status('Building · '+m.committed+'/'+m.total,{staged:m.staged,reused:m.reused,peakManagedBytes:m.peakManagedBytes})}
   if(m.type==='done')finish(null,m,false);
   if(m.type==='cut')finish(null,m,true); // intentional abrupt worker termination
   if(m.type==='error')finish(Error(m.message),undefined,false);
  };
  w.postMessage({namespace:name,assets,cutAt});
 });
}
function selection(){ $('selection').textContent=selected.length?selected.length+' files · '+selected.reduce((s,a)=>s+a.blob.size,0).toLocaleString()+' bytes':'No files selected.' }
$('files').onchange=()=>{selected=Array.from($('files').files,f=>({path:f.name,blob:f}));selection()};
$('sample').onclick=()=>{selected=sample();$('files').value='';selection()};
async function operation(fn){if(busy)return;lock(true);try{await fn()}catch(e){status('Stopped: '+e.message)}finally{lock(false)}}
$('build').onclick=()=>operation(async()=>{assert(selected.length,'Select files or load the example first');const m=await run(namespace,selected,undefined,true);status('Published ZIP ready', {...compact(m.result),zipBytes:m.zipBytes,assets:m.assets,scanPeak:m.scanPeak})});
$('stop').onclick=()=>{worker?.postMessage({action:'cancel'});$('stop').disabled=true;status('Cancelling at safe boundary…')};
$('inspect').onclick=()=>operation(async()=>{const s=await engine.inspect();status(s.pending?'Unfinished build retained':s.root?'Published artifact available':'No artifact yet',{root:s.root?.identity??null,pending:s.pending?.identity??null,committed:s.pending?.entries.length??0,outputs:s.root?.outputs.length??0})});
$('discard').onclick=()=>operation(async()=>{const s=await engine.inspect();if(!s.pending){status('No unfinished build');return}if(confirm('Discard only unfinished work? The published ZIP is retained.')){await engine.discardPending(s.pending.identity);status('Unfinished build discarded')}});
$('cleanup').onclick=()=>operation(async()=>{let after=null,deleted=0;do{const p=await engine.cleanup(after,128);deleted+=p.deleted;after=p.nextAfter}while(after!==null);status('Cleanup complete',{deleted})});
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),30000)}
$('export').onclick=()=>operation(async()=>{
 // Picker must be requested within the original user activation, before asynchronous storage reads.
 if(typeof window.showSaveFilePicker==='function'){
  const handle=await window.showSaveFilePicker({suggestedName:'continuum-assets.zip',types:[{description:'ZIP archive',accept:{'application/zip':['.zip']}}]});
  const receipt=await exportPublished(engine,await handle.createWritable(),budget);status('ZIP saved',{bytes:receipt.bytes,sha256:receipt.sha256});return;
 }
 let bytes=0;const parts=[],limit=32*1048576;
 const receipt=await exportPublished(engine,new WritableStream({write(b){bytes+=b.length;if(bytes>limit)throw Error('ZIP exceeds 32 MiB download fallback; use a streaming sink');parts.push(b.slice())},abort(){parts.length=0}}),budget);
 download(new Blob(parts,{type:'application/zip'}),'continuum-assets.zip');status('ZIP export ready',{bytes:receipt.bytes,sha256:receipt.sha256});
});
const digest=async c=>{const r=await exportPublished(c,new WritableStream({write(){}}),budget);return {bytes:r.bytes,sha256:r.sha256}};
const erase=name=>deleteTestDatabase('continuum-core-v1-'+name);
$('selftest').onclick=()=>operation(async()=>{
 const name='studio-test-'+crypto.randomUUID(),c=new Continuum(name),cases=[],start=performance.now();
 let outcome='passed';
 const test=async(label,fn)=>{const value=await fn();cases.push({label,pass:true,...value});$('testStatus').textContent=cases.length+'/5 passed';$('testDetail').textContent=JSON.stringify(cases,null,2);return value};
 report={format:'continuum-core-studio-selftest-v1',scope:'same-page worker termination, not OS app death',status:'running',cases};
 try{
  const first=await test('Fresh publication',async()=>{const m=await run(name,sample());assert(m.result.published&&m.result.staged===7,'fresh counts');return {result:compact(m.result),receipt:await digest(c)}});
  await test('Identical repeat',async()=>{const m=await run(name,sample());assert(!m.result.published&&m.result.staged===0&&m.result.reused===7,'repeat counts');assert((await digest(c)).sha256===first.receipt.sha256,'repeat digest');return {result:compact(m.result)}});
  await test('Terminate worker after committed checkpoint',async()=>{const cut=await run(name,sample(true),4);assert(cut.type==='cut','cut not reached');const s=await c.inspect();assert(s.pending?.entries.length===4,'checkpoint mismatch');assert((await digest(c)).sha256===first.receipt.sha256,'old root changed');return {committed:4}});
  await test('Resume edited artifact',async()=>{const m=await run(name,sample(true));const r=m.result;assert(r.initial===4&&r.published,'resume frontier');const receipt=await digest(c);assert(receipt.sha256!==first.receipt.sha256,'edited digest unchanged');return {result:compact(r),receipt}});
  await test('Cleanup and verify final publication',async()=>{let after=null,deleted=0;const expected=await digest(c);do{const p=await c.cleanup(after);deleted+=p.deleted;after=p.nextAfter}while(after!==null);assert(deleted>0&&(await digest(c)).sha256===expected.sha256,'cleanup integrity');return {deleted}});
 }catch(e){outcome='failed';report.error=String(e)}
 finally{
  report.status='cleaning';
  $('testStatus').textContent='Reclaiming isolated test database…';
  try{report.cleanup=await erase(name);report.cleaned=true}
  catch(e){report.cleaned=false;outcome='failed';report.cleanupError=String(e)}
  report.elapsedMs=performance.now()-start;
  report.finishedAt=new Date().toISOString();
  // Terminal status is the last report mutation. Consumers must never see a partial terminal report.
  report.status=outcome;
  $('testStatus').textContent=report.status.toUpperCase()+' · '+cases.length+'/5';
  $('testDetail').textContent=JSON.stringify(report,null,2);
 }
});
$('report').onclick=()=>{if(report)download(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),'continuum-core-selftest.json')};
window.collectCoreStudioEvidence=()=>report?structuredClone(report):null;
lock(false);
