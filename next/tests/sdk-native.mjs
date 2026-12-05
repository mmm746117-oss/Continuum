import {mkdir,mkdtemp,rm,writeFile,readFile,readdir,appendFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
import {SQLiteStore,NextEngine,StreamEngine,openFileSource,exportFile,buildAndExportStream,planChunks} from '../native-sdk.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url)),dir=await mkdtemp(join(tmpdir(),'continuum-sdk-')),rows=[];
const run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
let packageDir,db,input;
const hash=b=>createHash('sha256').update(b).digest('hex');
const exec=(command,args,cwd=dir)=>spawnSync(command,args,{cwd,encoding:'utf8',timeout:120000,windowsHide:true});
const npm=(args,cwd)=>process.platform==='win32'?exec('cmd.exe',['/d','/s','/c','npm',...args],cwd):exec('npm',args,cwd);
function success(r){assert.equal(r.status,0,r.stderr||r.stdout||String(r.error));return r.stdout}
const cli=(...args)=>exec(process.execPath,[join(packageDir,'cli.mjs'),...args]);
const options={budgetBytes:8*1048576,concurrency:4};
try{
 await run('Actual private tarball installed into isolated consumer',async()=>{
  const packs=join(dir,'packs');await mkdir(packs);
  const pack=JSON.parse(success(npm(['pack','--json','--pack-destination',packs],join(root,'next'))))[0];
  assert(pack.filename.endsWith('.tgz'));const tar=join(packs,pack.filename);
  // Keep shell arguments relative and whitespace-free on Windows.
  await writeFile(join(dir,'package.json'),JSON.stringify({name:'next-consumer-test',private:true,type:'module'}));
  success(npm(['install','--offline','--ignore-scripts','--no-audit','--no-fund','./packs/'+pack.filename],dir));
  packageDir=join(dir,'node_modules','continuum-next-experimental');
  const meta=JSON.parse(await readFile(join(packageDir,'package.json'),'utf8'));assert(meta.private&&meta.license==='UNLICENSED');
  await writeFile(join(dir,'consumer.mjs'),"import {NextEngine,SQLiteStore} from 'continuum-next-experimental/native'; import {BrowserStore} from 'continuum-next-experimental/browser'; const s=await SQLiteStore.open(':memory:'); const e=new NextEngine(s,'consumer'); if((await e.inspect()).epoch!==0||typeof BrowserStore.open!=='function')throw Error('exports'); s.close();");
  success(exec(process.execPath,['consumer.mjs']));
  const packageOutput=join(root,'next/results/package');await mkdir(packageOutput,{recursive:true});const bytes=await readFile(tar);
  await writeFile(join(packageOutput,pack.filename),bytes);await writeFile(join(packageOutput,'SHA256SUMS'),hash(bytes)+'  '+pack.filename+'\n');
  return {tarball:pack.filename,bytes:bytes.length,sha256:hash(bytes)};
 });
 await run('Packed CLI streams cold, edit and warm outputs with exact SHA-256',async()=>{
  db=join(dir,'cache.sqlite');input=join(dir,'input.bin');
  const size=8*65536+17,base=Buffer.alloc(size);
  for(let i=0;i<size;i++)base[i]=(i*17+(i>>>16)*31)&255;
  await writeFile(input,base);
  const args=['transform','--db',db,'--project','cli','--input',input,'--chunk-kib','64','--budget-mib','8','--workers','4'];
  const expected=b=>Buffer.from(b.map(x=>x^165));
  const coldPath=join(dir,'cold.bin'),cold=JSON.parse(success(cli(...args,'--output',coldPath)));
  assert.deepEqual(await readFile(coldPath),expected(base));assert.equal(cold.receipt.sha256,hash(expected(base)));
  assert.equal(cold.build.staged,9);assert.equal(cold.build.computed,9);
  const edit=Buffer.from(base);edit[2*65536+9]^=1;await writeFile(input,edit);
  const editPath=join(dir,'edit.bin'),edited=JSON.parse(success(cli(...args,'--output',editPath)));
  assert.deepEqual(await readFile(editPath),expected(edit));assert.equal(edited.build.staged,1);assert.equal(edited.build.computed,1);
  const warmPath=join(dir,'warm.bin'),warm=JSON.parse(success(cli(...args,'--output',warmPath)));
  assert.equal(warm.build.computed,0);assert.equal(warm.build.published,false);assert.deepEqual(await readFile(warmPath),expected(edit));
  assert.equal(warm.build.digestIndexBytes,18*32);
  const existing=await readFile(coldPath),refused=cli('export','--db',db,'--project','cli','--output',coldPath);
  assert.notEqual(refused.status,0);assert.deepEqual(await readFile(coldPath),existing);
  assert(!(await readdir(dir)).some(n=>n.includes('.continuum-')&&n.endsWith('.tmp')));
  return {cold:cold.build,edit:edited.build,warm:warm.build,outputSha256:warm.receipt.sha256};
 });
 await run('Native file mutation and mismatched publication fail closed',async()=>{
  const p=join(dir,'mutable.bin');await writeFile(p,Buffer.from([1,2,3]));
  const source=await openFileSource(p);try{
   await appendFile(p,Buffer.from([4]));await assert.rejects(()=>source.slice(0,3).arrayBuffer(),/input changed/);
  }finally{await source.close()}
  const store=await SQLiteStore.open(db);
  try{
   const engine=new NextEngine(store,'cli'),target=join(dir,'wrong-generation.bin');
   await assert.rejects(()=>exportFile(engine,target,{...options,expectedGeneration:'wrong'}),/generation changed/);
   await assert.rejects(()=>readFile(target),/ENOENT/);
   assert(!(await readdir(dir)).some(n=>n.includes('.continuum-')&&n.endsWith('.tmp')));
  }finally{store.close()}
 });
 await run('Packed CLI out-of-core transform',async()=>{
  const out=join(dir,'stream.bin');const r=JSON.parse(success(cli('transform','--db',db,'--project','stream-cli','--input',input,'--output',out,'--stream','--chunk-kib','64','--budget-mib','8','--workers','4')));
  assert.equal(r.build.mode,'stream-v1');assert.equal(r.build.digestIndexBytes,0);assert.equal(r.build.computed,0);assert.deepEqual(await readFile(out),await readFile(join(dir,'edit.bin')));
 });
 await run('Packed stream CLI fuses verified warm export',async()=>{
  const out=join(dir,'stream-warm.bin');const r=JSON.parse(success(cli('transform','--db',db,'--project','stream-cli','--input',input,'--output',out,'--stream','--chunk-kib','64','--budget-mib','8','--workers','4')));
  assert.equal(r.build.visitedUnchanged,true);assert.equal(r.build.published,false);assert.equal(r.build.computed,0);assert.equal(r.receipt.fused,true);assert.equal(r.receipt.additionalPayloadReads,0);
  assert.deepEqual(await readFile(out),await readFile(join(dir,'edit.bin')));
 });
 await run('Fused stream corruption and cancellation leave no destination',async()=>{
  const store=await SQLiteStore.open(db),source=await openFileSource(input),e=new StreamEngine(store,'stream-cli'),opts={...options,chunkBytes:65536};
  try{
   const g=(await e.inspect()).root.generation,entry=await store.read('entry:'+g+':17'),key='obj:'+entry.digest,old=await store.read(key),bad=old.slice();bad[0]^=1;
   const out=join(dir,'fused-corrupt.bin');await store.atomic([key],t=>t.put(key,bad));
   try{await assert.rejects(()=>buildAndExportStream(e,source,out,opts),/object integrity failure/);await assert.rejects(()=>readFile(out),/ENOENT/)}finally{await store.atomic([key],t=>t.put(key,old))}
   const cancel=new AbortController();let delivered=0;
   await assert.rejects(()=>e.buildStream(source,{...opts,signal:cancel.signal,onVerifiedOutput:()=>{delivered++;cancel.abort()}}),/AbortError/);
   assert.equal(delivered,1);assert.equal((await store.scanKeys('pin:')).length,0);
   assert(!(await readdir(dir)).some(n=>n.includes('.continuum-')&&n.endsWith('.tmp')));
  }finally{await source.close();store.close()}
 });
 await run('CLI maintenance and explicit inspection',async()=>{
  const result=JSON.parse(success(cli('gc','--db',db,'--page-size','32','--max-pages','1000')));assert(result.done);
  const state=JSON.parse(success(cli('inspect','--db',db,'--project','cli')));assert(state.project.root&&!state.project.pending&&!state.maintenance.active);
  const out=join(dir,'after-gc.bin');const receipt=JSON.parse(success(cli('export','--db',db,'--project','cli','--output',out)));
  assert.equal(receipt.sha256,hash(await readFile(join(dir,'edit.bin'))));
  return {deleted:result.deleted,objectsDeleted:result.objectsDeleted};
 });
}finally{await rm(dir,{recursive:true,force:true})}
await mkdir(join(root,'next/results'),{recursive:true});await writeFile(join(root,'next/results/sdk.json'),JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));
assert.equal(rows.length,7);assert(rows.every(x=>x.pass));
