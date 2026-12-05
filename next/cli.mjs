#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {validateCliPaths} from './cli-paths.mjs';
import {SQLiteStore,NextEngine,StreamEngine,selectExecution,planChunks,nativePool,openFileSource,exportFile,buildAndExportStream,collectGarbage,inspectMaintenance} from './native-sdk.mjs';
const help=`Continuum Next (private experimental SDK)
  continuum-next transform --db cache.sqlite --project example --input input.bin --output output.bin [--op xor --mask 165 --chunk-kib 256 --budget-mib 32 --workers 4 --scan-concurrency 4 --stream|--auto]
  continuum-next inspect --db cache.sqlite --project example
  continuum-next export --db cache.sqlite --project example --output output.bin [--budget-mib 32]
  continuum-next discard --db cache.sqlite --project example --identity <pending-identity>
  continuum-next gc --db cache.sqlite [--page-size 128 --max-pages 100]
  continuum-next compact --db cache.sqlite
Outputs never overwrite existing files. Use a stable input file and the same settings to resume.
GC is explicitly resumable; it trims historical cache, not current published roots.
Compact is separate blocking SQLite maintenance; stop other clients first, allow temporary disk space.
`;
const spec={auto:{type:'boolean'},stream:{type:'boolean'},db:{type:'string'},project:{type:'string'},input:{type:'string'},output:{type:'string'},op:{type:'string'},mask:{type:'string'},'chunk-kib':{type:'string'},'budget-mib':{type:'string'},workers:{type:'string'},'scan-concurrency':{type:'string'},identity:{type:'string'},'page-size':{type:'string'},'max-pages':{type:'string'}};
const allowed={transform:['db','project','input','output','op','mask','chunk-kib','budget-mib','workers','scan-concurrency','stream','auto'],inspect:['db','project'],export:['db','project','output','budget-mib'],discard:['db','project','identity'],gc:['db','page-size','max-pages'],compact:['db']};
const emit=o=>console.log(JSON.stringify(o,null,2));
function number(v,def,min,max,label){
 if(v===undefined)return def;
 if(!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)<min||Number(v)>max)throw Error('invalid '+label);
 return Number(v);
}
async function main(){
 const [command,...args]=process.argv.slice(2);
 if(!command||command==='--help'||command==='help'){console.log(help);return}
 if(!Object.hasOwn(allowed,command))throw Error('unknown command: '+command);
 const {values:v}=parseArgs({args,options:spec,strict:true,allowPositionals:false});
 if(Object.keys(v).some(k=>!allowed[command].includes(k)))throw Error('option not valid for '+command);
 for(const key of ['db',...(['gc','compact'].includes(command)?[]:['project']),...(command==='transform'?['input','output']:command==='export'?['output']:command==='discard'?['identity']:[])])if(!v[key])throw Error('missing --'+key);
 const budgetBytes=number(v['budget-mib'],32,1,4096,'budget')*1048576;
 if(v.project&&!/^[A-Za-z0-9._-]{1,80}$/.test(v.project))throw Error('invalid project');
 if(command==='discard'&&!/^[a-f0-9]{64}$/.test(v.identity))throw Error('invalid pending identity');
 const pageSize=number(v['page-size'],128,1,512,'page size'),maxPages=number(v['max-pages'],100,1,1000000,'page count');
 const op=v.op??'xor',workers=number(v.workers,4,0,16,'worker count');
 if(!['xor','copy','invert','parity'].includes(op)||v.mask!==undefined&&op!=='xor')throw Error('invalid operation/mask');
 const params=op==='xor'?{mask:number(v.mask,165,0,255,'mask')}:{};
 const chunkBytes=number(v['chunk-kib'],256,1,4096,'chunk size')*1024;
 const scanConcurrency=number(v['scan-concurrency'],4,1,16,'scan concurrency');
 if(v.auto&&v.stream)throw Error('choose --auto or --stream, not both');
 const paths=await validateCliPaths(command,v);
 const controller=new AbortController(),cancel=()=>controller.abort();
 process.on('SIGINT',cancel);let store,pool,source;
 try{
  store=await SQLiteStore.open(paths.db);
  if(command==='compact'){const r=store.compact();emit(r);if(!r.checkpointComplete)process.exitCode=1;return}
  if(command==='gc'){emit(await collectGarbage(store,{pageSize,maxPages,signal:controller.signal}));return}
  const engine=new StreamEngine(store,v.project);
  if(command==='inspect'){emit({project:await engine.inspect(),maintenance:await inspectMaintenance(store)});return}
  if(command==='discard'){emit({discarded:await engine.discardPending(v.identity)});return}
  if(command==='export'){emit(await exportFile(engine,paths.output,{budgetBytes,signal:controller.signal}));return}
  source=await openFileSource(paths.input);
  if(workers)pool=nativePool(workers);
  const selection=selectExecution(source.size,{chunkBytes,mode:v.stream?'stream':v.auto?'auto':'graph'});
  let result,receipt;
  if(selection.mode==='stream'){
   const combined=await buildAndExportStream(engine,source,paths.output,{name:op,params,chunkBytes,budgetBytes,pool,concurrency:workers||4,scanConcurrency,signal:controller.signal});
   result=combined.build;receipt=combined.receipt;
  }else{
   const plan=await planChunks(source,{name:op,params,chunkBytes,budgetBytes,pool,scanConcurrency,signal:controller.signal});
   await source.assertStable();
   result=await engine.build(plan,{budgetBytes,concurrency:workers||4,signal:controller.signal});
  }
  await source.assertStable();
  receipt??=await exportFile(engine,paths.output,{budgetBytes,signal:controller.signal,expectedGeneration:result.generation});
  emit({selection,build:result,receipt,pool:pool?.stats()??null});
 }finally{process.off('SIGINT',cancel);try{await pool?.close()}finally{try{await source?.close()}finally{store?.close()}}}
}
try{await main()}catch(e){console.error(String(e));process.exitCode=1}
