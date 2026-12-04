// Persistent journal for one guided physical smoke. The test DB is separate from manual lab data.
const KEY='continuum-guided-smoke-v1';
const $=id=>document.getElementById(id);
const session=crypto.randomUUID();
let journal=null,busy=false,loadError='';
try{journal=JSON.parse(localStorage.getItem(KEY)||'null');if(journal&&(journal.version!==1||!/^continuum-protocol-guided-[a-f0-9-]+$/.test(journal.name)||!Number.isInteger(journal.phase)||journal.phase<0||journal.phase>3||!Array.isArray(journal.steps)))throw Error('invalid guided journal')}catch(e){loadError=String(e);journal=null}
const assert=(v,msg)=>{if(!v)throw Error(msg)};
function save(){localStorage.setItem(KEY,JSON.stringify(journal))}
function render(){
 const phase=journal?.phase??0;
 $('guidedProgress').value=phase;
 $('guidedStatus').textContent=loadError|| (journal?.failure?'Stopped: '+journal.failure: ['Connect to Wi-Fi, then start.','Force-close the app, turn on airplane mode and disable Wi-Fi. Reopen the same app, then tap Continue.','Force-close the app once more while offline. Reopen the same app, then tap Continue.','Passed guided smoke. Share the combined report.'][phase]);
 $('guidedNext').textContent=phase===0?'Start guided test':'Continue guided test';
 $('guidedNext').disabled=busy||!!loadError||!!journal?.failure||phase===3;
 $('guidedReset').disabled=busy;
 $('guidedExport').disabled=busy||!journal;
}
function compact(r){
 const {reservationEvents,...rest}=r;
 if(!reservationEvents)return rest;
 let live=0,peak=0;
 for(const e of reservationEvents){assert(e.kind==='reserve'||e.kind==='release','unknown reservation event');live+=e.kind==='reserve'?e.bytes:-e.bytes;assert(live>=0&&live===e.live,'invalid reservation ledger');peak=Math.max(peak,live)}
 assert(live===0&&peak<=8388608,'reservation balance or limit');
 if(r.peakManagedBytes!==undefined)assert(peak===r.peakManagedBytes,'reservation peak mismatch');
 return {...rest,reservationEvents}; // keep raw evidence; no artifact payload retained
}
async function step(label,options,check){
 const startedAt=new Date().toISOString(),r=await window.execute({name:journal.name,budgetMiB:8,...options});
 const entry={label,session,startedAt,finishedAt:new Date().toISOString(),online:navigator.onLine,controlled:!!navigator.serviceWorker?.controller,result:r};
 journal.steps.push(entry);save();
 compact(r);assert(check(r),'unexpected result: '+label+' '+(r.message||r.type));
 return r;
}
const isState=(r,g,c,root)=>r.state?.generation===g&&r.state?.cursor===c&&r.state?.root===root;
const verified=(r,g)=>r.type==='done'&&r.generation===g&&r.verified===21&&r.bytes===5505024&&r.hashes?.length===21;
async function advance(){
 if(busy||loadError||journal?.failure||journal?.phase===3)return;
 busy=true;render();
 try{
  assert(window.execute,'manual worker unavailable');
  assert(navigator.serviceWorker?.controller&&navigator.serviceWorker.controller.scriptURL.endsWith('/protocol/sw.js'),'Corrected offline cache not controlling this page. Reload online.');
  const phase=journal?.phase??0;
  if(phase===0){assert(navigator.onLine,'Connect to Wi-Fi before starting.');assert(!journal,'Existing unfinished phase; export report and restart with a fresh guided session.')}
  else {assert(!navigator.onLine,'Turn on airplane mode and disable Wi-Fi.');assert(journal.lastSession!==session,'Force-close and reopen this app before continuing.')}
  if(!journal){journal={version:1,name:'continuum-protocol-guided-'+crypto.randomUUID(),phase:0,createdAt:new Date().toISOString(),steps:[],sessions:[],lastSession:null};save()}
  journal.sessions.push({phase,session,at:new Date().toISOString(),online:navigator.onLine,userAgent:navigator.userAgent,origin:location.origin,path:location.pathname,controlled:!!navigator.serviceWorker.controller,storageEstimate:await (navigator.storage?.estimate?.()??Promise.resolve(null)).catch(()=>null),persisted:await (navigator.storage?.persisted?.()??Promise.resolve(null)).catch(()=>null),reopenAttested:phase>0});save();
  if(phase===0){
   await step('base-before-3',{fault:'before',at:3},r=>r.type==='fault'&&isState(r,0,3,null)&&r.computed===4);
  }else if(phase===1){
   await step('base-checkpoint',{action:'inspect'},r=>r.type==='done'&&isState(r,0,3,null));
   await step('base-resume',{},r=>r.type==='done'&&isState(r,0,21,0)&&r.initial===3&&r.computed===18);
   await step('base-verify',{action:'verify'},r=>verified(r,0));
   await step('edit-before-1',{edit:true,fault:'before',at:1},r=>r.type==='fault'&&isState(r,1,1,0)&&r.computed===2);
   await step('old-root-before-reopen',{action:'verify'},r=>verified(r,0));
  }else{
   await step('edit-checkpoint',{action:'inspect'},r=>r.type==='done'&&isState(r,1,1,0));
   await step('publication-abort',{fault:'publish'},r=>r.type==='fault'&&isState(r,1,3,0)&&r.computed===2);
   await step('old-root-after-abort',{action:'verify'},r=>verified(r,0));
   await step('edit-publish',{},r=>r.type==='done'&&isState(r,1,3,1)&&r.initial===3&&r.computed===0);
   await step('edit-verify',{action:'verify'},r=>verified(r,1));
   await step('zero-kernel-repeat',{},r=>r.type==='done'&&isState(r,1,3,1)&&r.computed===0);
   await step('final-verify',{action:'verify'},r=>verified(r,1));
   const base=journal.steps.find(s=>s.label==='base-verify').result.hashes;
   const edited=journal.steps.find(s=>s.label==='final-verify').result.hashes;
   const changed=base.filter((t,i)=>t.key===edited[i].key&&t.sha256!==edited[i].sha256).map(t=>t.key);
   assert(JSON.stringify(changed)===JSON.stringify(['1/1/2','2/0/1','3/0/0']),'unexpected changed ancestors');
   journal.changed=changed;journal.completedAt=new Date().toISOString();
  }
  journal.phase=phase+1;journal.lastSession=session;save();
 }catch(e){
  // Preflight failures are retryable. Once an operation has started, preserve the partial report.
  const msg=String(e);
  if(journal&&journal.sessions.some(s=>s.phase===journal.phase&&s.session===session)){journal.failure=msg;try{save()}catch(err){loadError='Journal storage failed: '+err}}
  else $('guidedStatus').textContent=msg;
  busy=false;render();if(!journal?.failure&&!loadError)$('guidedStatus').textContent=msg;return;
 }
 busy=false;render();
}
window.guidedBusy=()=>busy;window.collectGuidedEvidence=()=>journal?{format:'continuum-guided-smoke-v1',scope:'physical smoke only; simulated commit cutpoints, user-attested reopen; not standalone qualification or measured process death',exportedAt:new Date().toISOString(),complete:journal.phase===3&&!journal.failure,journal}:null;
$('guidedNext').onclick=advance;
$('guidedExport').onclick=()=>{if(window.webkit?.messageHandlers?.continuumShare){window.webkit.messageHandlers.continuumShare.postMessage('guided');return}const url=URL.createObjectURL(new Blob([JSON.stringify(window.collectGuidedEvidence(),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='continuum-guided-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
$('guidedReset').onclick=()=>{if(!confirm('Start a fresh guided session? Export any previous report first. Manual test data will not be deleted.'))return;try{localStorage.removeItem(KEY);journal=null;loadError='';render()}catch(e){loadError=String(e);render()}};
render();
