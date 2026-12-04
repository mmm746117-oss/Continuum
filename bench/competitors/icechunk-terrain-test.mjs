import assert from 'node:assert/strict';
import { mkdtemp,rm,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
const dir=await mkdtemp(join(tmpdir(),'continuum-terrain-')),path=join(dir,'repo'),results=[];
async function call(label,args,code=0){
 const r=spawnSync(process.execPath,['icechunk-terrain.mjs',path,...args],{encoding:'utf8',timeout:300000});
 if(r.stderr)process.stderr.write(r.stderr);
 assert.equal(r.status,code,r.error?.message??r.stdout);
 const data=JSON.parse(r.stdout.trim().split('\n').at(-1));
 results.push({label,data});console.log(label,JSON.stringify(data));
 await writeFile('icechunk-terrain-results.json',JSON.stringify({scope:'native filesystem only; no browser-equivalent timings or memory claims',results},null,2));
 return data;
}
const expected=g=>({generation:g,verified:87,bytes:5591040});
try{
 await call('init',['init']);
 const a=await call('base-before',['run','0','before','3'],75);assert.deepEqual(a.state,[0,256,3,-1]);
 const b=await call('base-resume',['run','0']);assert.equal(b.initial,3);assert.equal(b.computed,84);assert.deepEqual(b.verified,expected(0));
 assert.deepEqual(await call('verify-base',['verify']),expected(0));
 const c=await call('edit-after',['run','1','after','1'],75);assert.deepEqual(c.state,[1,1,2,0]);
 assert.deepEqual(await call('verify-old-root',['verify']),expected(0));
 const d=await call('edit-resume',['run','1']);assert.equal(d.initial,2);assert.equal(d.computed,4);assert.deepEqual(d.verified,expected(1));
 assert.deepEqual(await call('verify-edit',['verify']),expected(1));
 console.log('Icechunk native provisional terrain recovery passed');
}finally{await rm(dir,{recursive:true,force:true})}
