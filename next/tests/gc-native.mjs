import {SQLiteStore} from '../sqlite.mjs';
import {NextEngine} from '../engine.mjs';
import {collectGarbage,inspectMaintenance} from '../gc.mjs';
import {gcSuite,makePlan} from './gc-contracts.mjs';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'continuum-gc-')),path=join(dir,'cache.sqlite');let store;
let rows=[];
try{
 store=await SQLiteStore.open(path);rows=await gcSuite(store);
 const c=new NextEngine(store,'gc-reopen');await c.build(await makePlan(71),{budgetBytes:65536});
 const paused=await collectGarbage(store,{pageSize:1,maxPages:2});assert(!paused.done);store.close();store=null;
 store=await SQLiteStore.open(path);const journal=await inspectMaintenance(store);assert.equal(journal.token,paused.token);assert.equal(journal.pages,paused.pages);
 const result=await collectGarbage(store,{pageSize:2});assert(result.done);assert.equal(result.token,paused.token);
 const e=new NextEngine(store,'gc-reopen'),seen=[];await e.visitPublished(65536,(_,b)=>seen.push(...b));assert.deepEqual(seen,Array(8).fill(71).concat(Array(8).fill(171)));
 rows.push({label:'Durable maintenance journal survives SQLite close/reopen',pass:true,pages:result.pages});
}catch(e){rows.push({label:'Native collection/reopen',pass:false,error:String(e),stack:e.stack})}
finally{store?.close();await rm(dir,{recursive:true,force:true})}
await mkdir('next/results',{recursive:true});await writeFile('next/results/native-gc.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));assert.equal(rows.length,6);assert(rows.every(r=>r.pass));
