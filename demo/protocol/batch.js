// One tap, serial isolated test databases. Never changes the manual or guided smoke databases.
const $=id=>document.getElementById(id), KEY='continuum-batch-v1', LIMIT=8388608;
let running=false,cancel=false,report=null,storageError='',oracle;
try{report=JSON.parse(localStorage.getItem(KEY)||'null');if(report?.status==='running'){report.status='interrupted';report.finishedAt=new Date().toISOString();localStorage.setItem(KEY,JSON.stringify(report))}}catch(e){storageError=String(e)}
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
const iso=()=>new Date().toISOString();
function persist(){try{localStorage.setItem(KEY,JSON.stringify(report))}catch(e){storageError=String(e)}}
function render(){
 const n=report?.cases?.length??0,total=report?.planned??0;
 $('batchProgress').max=total||1;$('batchProgress').value=n;
 $('batchStart').disabled=running;$('batchMode').disabled=running;
 $('batchStop').disabled=!running||cancel;$('batchExport').disabled=!report||running;
 $('batchStatus').textContent=(report?report.status.toUpperCase()+' · '+n+'/'+total+' cases'+(report.failure?' · '+report.failure:''):'Ready to test')+(cancel&&running?' · stopping after this case':'')+(storageError?' · report storage warning: '+storageError:'');
 const s=report?.summary;
 $('batchStats').textContent=s?'Passed '+s.passed+' · failed '+s.failed+' · peak '+(s.peakManagedBytes/1048576).toFixed(3)+' MiB · elapsed '+(s.elapsedMs/1000).toFixed(2)+' s':'';
}
function runWorker(name,options){
 return new Promise((resolve,reject)=>{
  const worker=new Worker('./bench/protocol-worker.js',{type:'module'});
  const timer=setTimeout(()=>finish(Error('worker timeout')),60000);
  function finish(error,result){clearTimeout(timer);worker.terminate();error?reject(error):resolve(result)}
  worker.onerror=e=>finish(Error(e.message));
  worker.onmessage=({data:r})=>{if(['done','fault','error'].includes(r.type))finish(null,r)};
  worker.postMessage({name,budgetMiB:8,...options});
 });
}
function remove(name){
 return new Promise((resolve,reject)=>{
  const r=indexedDB.deleteDatabase(name),timer=setTimeout(()=>reject(Error('cleanup timed out')),10000);
  r.onsuccess=()=>{clearTimeout(timer);resolve()};r.onerror=()=>{clearTimeout(timer);reject(r.error)};r.onblocked=()=>{clearTimeout(timer);reject(Error('cleanup blocked'))};
 });
}
function ledger(r){
 let live=0,peak=0,events=r.reservationEvents??[];
 for(const e of events){assert(['reserve','release'].includes(e.kind),'invalid reservation kind');live+=(e.kind==='reserve'?1:-1)*e.bytes;assert(live>=0&&live===e.live,'invalid reservation balance');peak=Math.max(peak,live)}
 assert(live===0&&peak<=LIMIT,'reservation limit');
 if(r.peakManagedBytes!==undefined)assert(peak===r.peakManagedBytes,'reservation peak mismatch');
 return {eventCount:events.length,peakManagedBytes:peak,balanced:true};
}
function golden(r,g){
 const o=oracle.generations[g];
 return r.type==='done'&&r.generation===g&&r.verified===21&&r.bytes===5505024&&r.expectedStreamSha256===o.streamSha256&&r.hashes?.length===21&&r.hashes.every((t,i)=>t.key===o.tiles[i].key&&t.sha256===o.tiles[i].sha256);
}
const state=(r,g,c,root)=>r.state?.generation===g&&r.state?.cursor===c&&r.state?.root===root;
function schedule(mode){
 const repeats=mode==='quick'?2:5,rows=[];
 for(let i=0;i<repeats;i++)rows.push({kind:'fresh-warm',repeat:i});
 const faults=[];const per=mode==='quick'?1:3;
 for(const g of [0,1])for(const fault of ['before','abort','after'])for(let i=0;i<per;i++)faults.push({kind:'cutpoint',g,fault});
 if(mode!=='quick')faults.push({kind:'cutpoint',g:0,fault:'after'},{kind:'cutpoint',g:1,fault:'before'});
 let x=20261205;const random=()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296};
 for(let i=faults.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[faults[i],faults[j]]=[faults[j],faults[i]]}
 for(const row of faults)row.at=Math.floor(random()*(row.g?3:21));
 return [...rows,...faults,{kind:'publication-abort'},{kind:'budget-rejection'}];
}
function summarize(start){
 const cases=report.cases,ops=cases.flatMap(c=>c.operations);
 const stats=xs=>{const v=xs.filter(Number.isFinite).sort((a,b)=>a-b);return v.length?{n:v.length,median:v.length%2?v[(v.length-1)/2]:(v[v.length/2-1]+v[v.length/2])/2,p95:v[Math.ceil(.95*v.length)-1]}:null};
 return {passed:cases.filter(c=>c.pass).length,failed:cases.filter(c=>!c.pass).length,operations:ops.length,peakManagedBytes:Math.max(0,...ops.map(o=>o.ledger?.peakManagedBytes??0)),elapsedMs:performance.now()-start,freshWorkerWallMs:stats(ops.filter(o=>o.label==='fresh').map(o=>o.wallMs)),warmWorkerWallMs:stats(ops.filter(o=>o.label==='warm').map(o=>o.wallMs)),resumeWorkerWallMs:stats(ops.filter(o=>o.label==='resume').map(o=>o.wallMs)),resumeOperationFirstCommitMs:stats(ops.filter(o=>o.label==='resume').map(o=>o.result.firstCommitMs))};
}
async function one(spec,i){
 const name='continuum-protocol-batch-'+crypto.randomUUID(),c={index:i,spec,pass:false,operations:[]};
 async function op(label,options,check){
  const t=performance.now(),r=await runWorker(name,options),wallMs=performance.now()-t;
  const {reservationEvents,...result}=r;
  const item={label,wallMs,result};c.operations.push(item);
  item.ledger=ledger(r);
  assert(check(r),'Unexpected '+label+': '+(r.message??r.type));
  return r;
 }
 const verify=(g,label='verify')=>op(label,{action:'verify'},r=>golden(r,g));
 const base=async(label='setup')=>{await op(label,{},r=>r.type==='done'&&state(r,0,21,0)&&r.computed===21);return verify(0,'verify-base')};
 try{
  if(spec.kind==='fresh-warm'){
   await base('fresh');await op('warm',{},r=>r.type==='done'&&state(r,0,21,0)&&r.computed===0);await verify(0,'verify-warm');
  }else if(spec.kind==='cutpoint'){
   const {g,fault,at}=spec,count=g?3:21,cursor=at+Number(fault==='after');
   if(g)await base();
   const cut=await op('cut',{edit:!!g,fault,at},r=>r.type==='fault'&&r.kind===fault&&state(r,g,cursor,g?0:null)&&r.computed===at+1);
   if(g)await verify(0,'old-root');
   const resumed=await op('resume',{},r=>r.type==='done'&&state(r,g,count,g)&&r.initial===cursor&&r.computed===count-cursor);
   c.replay=cut.computed+resumed.computed-count;assert(c.replay===Number(fault!=='after'),'replay bound');await verify(g);
  }else if(spec.kind==='publication-abort'){
   const old=await base();await op('publication-abort',{edit:true,fault:'publish'},r=>r.type==='fault'&&state(r,1,3,0)&&r.computed===3);
   await verify(0,'old-root-after-abort');
   await op('publish',{},r=>r.type==='done'&&state(r,1,3,1)&&r.computed===0);
   const edited=await verify(1);const changed=old.hashes.filter((t,i)=>t.sha256!==edited.hashes[i].sha256).map(t=>t.key);
   assert(JSON.stringify(changed)===JSON.stringify(oracle.changed),'changed ancestors');c.changed=changed;
  }else{
   await op('budget-rejection',{budgetMiB:.01},r=>r.type==='error'&&r.message.includes('reservation rejected'));
   await op('unpublished',{action:'inspect'},r=>r.type==='done'&&r.state?.root===null);
  }
  c.pass=true;
 }catch(e){c.error=String(e)}
 try{await remove(name);c.cleaned=true}catch(e){c.cleaned=false;c.cleanupError=String(e);c.pass=false}
 return c;
}
async function start(){
 if(running||window.protocolBusy?.()||window.guidedBusy?.())return;
 running=true;cancel=false;storageError='';
 const mode=$('batchMode').value,plan=schedule(mode),startTime=performance.now();
 report={format:'continuum-batch-v1',scope:'Fresh test namespaces and worker relaunches in the same page; simulated transaction cutpoints, not OS app death, real quota failure or cold app launch',mode,seed:20261205,startedAt:iso(),status:'running',planned:plan.length,plan,cases:[],environment:{userAgent:navigator.userAgent,origin:location.origin,path:location.pathname,online:navigator.onLine,controlled:!!navigator.serviceWorker?.controller}};
 persist();render();$('guidedPanel').inert=true;$('manualPanel').inert=true;
 try{
  const response=await fetch('./oracle.json');assert(response.ok,'oracle unavailable');oracle=await response.json();assert(oracle.format==='terrain-2048-t256-u16le-v1'&&oracle.generations?.length===2,'wrong oracle');
  report.expectedStreamSha256=oracle.generations.map(g=>g.streamSha256);
  for(let i=0;i<plan.length&&!cancel;i++){
   const c=await one(plan[i],i);report.cases.push(c);report.summary=summarize(startTime);persist();render();
   if(!c.pass){report.failure=c.error??c.cleanupError??'case failed';break}
   await new Promise(resolve=>setTimeout(resolve,0)); // yield to the foreground UI
  }
  report.status=report.failure?'failed':report.cases.length===plan.length?'passed':'cancelled';
 }catch(e){report.status='failed';report.failure=String(e)}
 finally{report.summary=summarize(startTime);report.finishedAt=iso();persist();running=false;cancel=false;$('guidedPanel').inert=false;$('manualPanel').inert=false;render()}
}
window.collectBatchEvidence=()=>report?{...report,exportedAt:iso(),journalStorageWarning:storageError||null}:null;
$('batchStart').onclick=start;$('batchStop').onclick=()=>{cancel=true;render()};
$('batchExport').onclick=()=>{
 if(window.webkit?.messageHandlers?.continuumShare){window.webkit.messageHandlers.continuumShare.postMessage('batch');return}
 const url=URL.createObjectURL(new Blob([JSON.stringify(window.collectBatchEvidence(),null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='continuum-batch-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
render();
