import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile,readFile,link,symlink,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const dir=await mkdtemp(join(tmpdir(),'continuum-cli-safety-')),cli=fileURLToPath(new URL('../cli.mjs',import.meta.url));
const rows=[];
const run=(args,status=1)=>{
 const r=spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',timeout:60000});
 assert.equal(r.status,status,JSON.stringify({args,status:r.status,stderr:r.stderr,stdout:r.stdout,error:String(r.error)}));return r;
};
const absent=async name=>assert.rejects(()=>lstat(join(dir,name)),{code:'ENOENT'});
const transform=(db='cache.sqlite',input='input.bin',output='out.bin',...extra)=>['transform','--db',db,'--project','test','--input',input,'--output',output,'--workers','0',...extra];
const source=Buffer.from([1,2,3,4,5,6]);
try{
 await writeFile(join(dir,'input.bin'),source);
 for(const args of [
  transform('absent.sqlite','input.bin','out.bin','--mask','999'),
  transform('absent.sqlite','input.bin','out.bin','--auto','--stream'),
  transform('absent.sqlite','missing.bin','out.bin'),
  transform('absent.sqlite','input.bin','no-parent/out.bin'),
  ['transform','--db','absent.sqlite','--project','bad project','--input','input.bin','--output','out.bin'],
 ]){
  run(args);await absent('absent.sqlite');await absent('out.bin');
 }
 for(const command of ['inspect','export','discard','gc','compact']){
  const args=[command,'--db','missing.sqlite'];
  if(!['gc','compact'].includes(command))args.push('--project','test');
  if(command==='export')args.push('--output','out.bin');
  if(command==='discard')args.push('--identity','0'.repeat(64));
  run(args);await absent('missing.sqlite');await absent('out.bin');
 }
 rows.push({label:'Invalid commands and missing databases create no cache or output',pass:true});
 run(transform('input.bin'));assert.deepEqual(await readFile(join(dir,'input.bin')),source);
 await writeFile(join(dir,'side.sqlite-wal'),source);
 run(transform('side.sqlite','side.sqlite-wal','out.bin'));await absent('side.sqlite');
 for(const suffix of ['','-wal','-shm','-journal']){
  run(transform('new.sqlite','input.bin','new.sqlite'+suffix));await absent('new.sqlite');
 }
 await writeFile(join(dir,'occupied.bin'),Buffer.from('unchanged'));
 run(transform('new.sqlite','input.bin','occupied.bin'));await absent('new.sqlite');
 assert.equal(await readFile(join(dir,'occupied.bin'),'utf8'),'unchanged');
 await mkdir(join(dir,'directory'));
 run(transform('directory'));await absent('out.bin');
 rows.push({label:'Input/database/sidecar collisions and occupied destinations rejected before SQLite',pass:true});
 await link(join(dir,'input.bin'),join(dir,'hard.sqlite'));
 run(transform('hard.sqlite'));assert.deepEqual(await readFile(join(dir,'input.bin')),source);
 let symlinkTest='passed';
 try{await symlink(join(dir,'input.bin'),join(dir,'symlink.sqlite'),'file')}
 catch(e){if(process.platform==='win32'&&['EPERM','EACCES'].includes(e.code))symlinkTest='unsupported permissions';else throw e}
 if(symlinkTest==='passed'){run(transform('symlink.sqlite'));assert.deepEqual(await readFile(join(dir,'input.bin')),source)}
 rows.push({label:'Hard-link and symlink database rejection',pass:true,symlinkTest});
 const cold=JSON.parse(run(transform(),0).stdout);
 const expected=Buffer.from(source.map(x=>x^165));assert.deepEqual(await readFile(join(dir,'out.bin')),expected);
 const before=JSON.parse(run(['inspect','--db','cache.sqlite','--project','test'],0).stdout);
 run(transform());const after=JSON.parse(run(['inspect','--db','cache.sqlite','--project','test'],0).stdout);
 assert.deepEqual(after,before);assert.deepEqual(await readFile(join(dir,'out.bin')),expected);
 const exported=JSON.parse(run(['export','--db','cache.sqlite','--project','test','--output','copy.bin'],0).stdout);
 assert.equal(exported.sha256,cold.receipt.sha256);
 rows.push({label:'Valid transform/export still work; occupied output cannot advance project',pass:true});
}finally{
 await rm(dir,{recursive:true,force:true});await mkdir('next/results',{recursive:true});await writeFile('next/results/cli-safety.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));
}
assert.equal(rows.length,4);
