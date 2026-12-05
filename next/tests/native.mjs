import {SQLiteStore} from '../sqlite.mjs';
import {NextEngine} from '../engine.mjs';
import {suite,sample} from './contracts.mjs';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'continuum-next-'));let store;
const rows=[];
try{
 const path=join(dir,'contract.sqlite');store=await SQLiteStore.open(path);rows.push(...await suite(store));store.close();store=null;
 const restart=join(dir,'restart.sqlite');store=await SQLiteStore.open(restart);const c=new NextEngine(store,'restart');
 await c.build(await sample(),{budgetBytes:65536});const old=(await c.inspect()).root;store.close();store=null;
 const child=spawnSync(process.execPath,[fileURLToPath(new URL('./native-child.mjs',import.meta.url)),restart],{encoding:'utf8',timeout:30000});
 assert.equal(child.status,73,child.stderr);
 store=await SQLiteStore.open(restart);const recovered=new NextEngine(store,'restart'),s=await recovered.inspect();
 assert.equal(s.root.generation,old.generation);assert.equal(s.pending.committed,2);
 const r=await recovered.build(await sample(true),{budgetBytes:65536});assert.equal(r.initial,2);assert.equal(r.computed,1);
 // Reopen the portable publication under the opt-in native metadata hash.
 const portable=await recovered.build(await sample(true),{budgetBytes:65536});
 assert.equal(portable.nativeMetadataHashes,0);store.close();store=null;
 store=await SQLiteStore.open(restart,{nativeMetadataHash:true});
 const native=new NextEngine(store,'restart'),fast=await native.build(await sample(true),{budgetBytes:65536});
 assert.equal(fast.identity,portable.identity);assert.equal(fast.generation,portable.generation);assert(!fast.published&&fast.nativeMetadataHashes>0);
 store.close();store=null;store=await SQLiteStore.open(restart);
 const reopened=new NextEngine(store,'restart');
 assert.equal((await reopened.build(await sample(true),{budgetBytes:65536})).generation,portable.generation);
 const output=[];await reopened.visitPublished(65536,(_,b)=>output.push(...b));assert.deepEqual(output,Array(8).fill(5));
 rows.push({label:'Native child process abrupt exit and persistent resume',pass:true,exitCode:73,initial:r.initial,computed:r.computed});
}catch(e){rows.push({label:'Native process recovery',pass:false,error:String(e),stack:e.stack})}
finally{store?.close();await rm(dir,{recursive:true,force:true})}
await mkdir('next/results',{recursive:true});await writeFile('next/results/native.json',JSON.stringify(rows,null,2));
console.log(JSON.stringify(rows,null,2));assert.equal(rows.length,11);assert(rows.every(r=>r.pass));
