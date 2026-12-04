import {source,outputs,editOutputs,affected,fixture,children,reduce,key,storageKey,hash,byteSize,SEED,SIZE,TILE,LEVELS,type Coord} from './protocol-terrain.js';
import {open,claim,getState,getTile,commit,FORMAT,type State} from './protocol-store.js';
const ctx=self as DedicatedWorkerGlobalScope;
type Golden={key:string,bytes:number,sha256:string};
type Oracle={format:string,size:number,tile:number,levels:number,seed:number,sourceTiles:Golden[],generations:{generation:number,tiles:Golden[],streamSha256:string,payloadBytes:number}[],changed:string[]};
let busy=false;
const say=(type:string,data:object={})=>ctx.postMessage({type,...data});
class Ledger{
 peak=0;live=0;events:{kind:string,phase:string,bytes:number,live:number,ms:number}[]=[];
 constructor(readonly limit:number){if(!Number.isFinite(limit)||limit<=0)throw Error('invalid managed budget')}
 reserve(bytes:number,phase:string){if(this.live||bytes>this.limit)throw Error('managed reservation rejected: '+bytes);
 this.live=bytes;this.peak=Math.max(this.peak,bytes);this.events.push({kind:'reserve',phase,bytes,live:this.live,ms:performance.now()});
 return()=>{this.live=0;this.events.push({kind:'release',phase,bytes,live:0,ms:performance.now()})}}
}
async function oracle():Promise<Oracle>{
 const r=await fetch(new URL('../oracle.json',import.meta.url));if(!r.ok)throw Error('independent oracle unavailable');
 const o:Oracle=await r.json();
 if(o.format!=='terrain-2048-t256-u16le-v1'||o.size!==SIZE||o.tile!==TILE||o.levels!==LEVELS||o.seed!==SEED||o.sourceTiles.length!==64||o.generations.length!==2||o.generations.some(g=>g.tiles.length!==21))throw Error('oracle identity mismatch');
 return o;
}
async function checked(db:IDBDatabase,g:number,c:Coord,ref?:Golden){
 const t=await getTile(db,storageKey(g,c));
 if(t.bytes.length!==byteSize(c)||await hash(t.bytes)!==t.digest)throw Error('tile integrity failure '+key(c));
 if(ref&&(ref.key!==key(c)||ref.bytes!==t.bytes.length||ref.sha256!==t.digest))throw Error('independent oracle mismatch '+key(c));
 return t;
}
function ref(o:Oracle,g:number,c:Coord){return (c.level?o.generations[g].tiles:o.sourceTiles).find(x=>x.key===key(c))!}
function safeName(name:unknown){if(typeof name!=='string'||!/^continuum-protocol-[a-z0-9-]{1,80}$/.test(name))throw Error('invalid protocol namespace');return name}
ctx.onmessage=async e=>{
 if(busy){say('error',{message:'busy'});return}busy=true;
 let db:IDBDatabase|undefined,ledger:Ledger|undefined;
 try{
 const {name='continuum-protocol-m0',action='run',edit=false,budgetMiB=8,fault='',at=3,index=0}=e.data;
 db=await open(safeName(name));
 if(action==='inspect'){say('done',{state:await getState(db)});return}
 const o=await oracle();ledger=new Ledger(budgetMiB*1048576);
 const state=await getState(db);
 if(state&&state.format!==FORMAT)throw Error('input/operator identity mismatch');
 if(action==='verify'||action==='read'){
  if(state?.root==null)throw Error('no published root');
  const g=state.root;
  if(action==='read'){
   const c=outputs[index];if(!c)throw Error('invalid read index');
   const release=ledger.reserve(3*byteSize(c)+4096,'read');
   try{const t=await checked(db,g,c,ref(o,g,c));ctx.postMessage({type:'done',generation:g,key:key(c),bytes:t.bytes,digest:t.digest},[t.bytes.buffer])}finally{release()}return;
  }
  const hashes=[];let bytes=0;
  for(const c of outputs){const release=ledger.reserve(3*byteSize(c)+4096,'verify');try{const t=await checked(db,g,c,ref(o,g,c));hashes.push({key:key(c),sha256:t.digest});bytes+=t.bytes.length}finally{release()}}
  say('done',{verified:hashes.length,bytes,generation:g,hashes,expectedStreamSha256:o.generations[g].streamSha256,peakManagedBytes:ledger.peak,reservationEvents:ledger.events});return;
 }
 if(action!=='run')throw Error('invalid action');
 const start=performance.now();let s=await claim(db,edit),staged=0,computed=0,firstCommitMs:number|null=null;
 const initial=s.cursor,inputs=s.generation?source.filter(affected):source,work=s.generation?editOutputs:outputs;
 const committed=()=>{if(firstCommitMs===null)firstCommitMs=performance.now()-start};
 const detail=()=>({state:s,staged,computed,initial,peakManagedBytes:ledger!.peak,budgetBytes:ledger!.limit,firstCommitMs,elapsedMs:performance.now()-start,durability:'strict',reservationEvents:ledger!.events});
 const cut=(kind:string)=>say('fault',{kind,...detail()});
 // Validate previously staged source bytes, including the one edited source, before any reuse.
 for(const c of source){
  if(!s.sealed && (s.generation===0 ? source.indexOf(c)>=s.stage : affected(c)&&s.stage===0))continue;
  const release=ledger.reserve(byteSize(c)*4+4096,'source-identity');
  try{const t=await checked(db,s.generation,c,s.generation===1&&affected(c)?undefined:ref(o,0,c));
   if(s.generation===1&&affected(c)&&await hash(fixture(c,true))!==t.digest)throw Error('edited source identity mismatch');
  }finally{release()}
 }
 if(s.root===s.generation){
  // A repeated build cannot acknowledge a corrupt already-published artifact.
  for(const c of outputs){const release=ledger.reserve(byteSize(c)*3+4096,'repeat-verify');try{await checked(db,s.generation,c,ref(o,s.generation,c))}finally{release()}}
  say('done',detail());return
 }
 while(!s.sealed){
  if(s.stage===inputs.length){const next={...s,sealed:true};await commit(db,s,next);s=next;committed();break}
  const c=inputs[s.stage],release=ledger.reserve(4*byteSize(c)+4096,'stage');
  try{const bytes=fixture(c,s.generation===1),digest=await hash(bytes);
   if(s.generation===0&&digest!==ref(o,0,c).sha256)throw Error('source oracle mismatch');
   const next={...s,stage:s.stage+1};await commit(db,s,next,{key:storageKey(s.generation,c),tile:{bytes,digest}});s=next;staged++;committed();
  }finally{release()}
  if(staged%8===0)say('progress',{state:s,peak:ledger.peak,staged,computed});
 }
 while(s.cursor<work.length){
  const c=work[s.cursor],kids=children(c),release=ledger.reserve(4*(kids.reduce((n,k)=>n+byteSize(k),0)+byteSize(c))+4096,'reduce');
  let interrupted='';
  try{const map=new Map<string,Uint8Array>();
   for(const child of kids)map.set(key(child),(await checked(db,s.generation,child,child.level===0&&s.generation===1&&affected(child)?undefined:ref(o,s.generation,child))).bytes);
   const bytes=reduce(c,map),digest=await hash(bytes),next={...s,cursor:s.cursor+1};computed++;
   if(digest!==ref(o,s.generation,c).sha256)throw Error('kernel oracle mismatch '+key(c));
   const entry={key:storageKey(s.generation,c),tile:{bytes,digest}};
   if(fault==='before'&&s.cursor===at)interrupted=fault;
   else if(fault==='abort'&&s.cursor===at){try{await commit(db,s,next,entry,true);throw Error('unexpected commit')}catch(err){if(!(err instanceof Error)||err.message!=='transaction aborted'&&err.name!=='AbortError')throw err;interrupted=fault}}
   else{await commit(db,s,next,entry);s=next;committed();if(fault==='after'&&s.cursor-1===at)interrupted=fault}
  }finally{release()}
  if(interrupted){cut(interrupted);return}
  say('progress',{state:s,computed,staged,peak:ledger.peak});
 }
 for(const c of outputs){const release=ledger.reserve(byteSize(c)*3+4096,'publish-verify');try{await checked(db,s.generation,c,ref(o,s.generation,c))}finally{release()}}
 const next={...s,root:s.generation};
 if(fault==='publish'){try{await commit(db,s,next,undefined,true);throw Error('unexpected publication')}catch(err){if(!(err instanceof Error)||err.message!=='transaction aborted'&&err.name!=='AbortError')throw err;cut(fault);return}}
 await commit(db,s,next);s=next;committed();say('done',detail());
 }catch(err){say('error',{message:String(err),name:err instanceof Error?err.name:'Error',reservationEvents:ledger?.events})}
 finally{db?.close();busy=false}
};
