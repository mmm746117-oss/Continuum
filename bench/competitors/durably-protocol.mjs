import { createDurably, defineJob } from '@coji/durably';
import { SQLocalKysely } from 'sqlocal/kysely';
import { Kysely, sql } from 'kysely';
import { z } from 'zod';
import { source, outputs, affected, editOutputs, fixture, storageKey, hash, checked, checkDigest, calculate, verify, verifySources, Budget } from './protocol-common.mjs';
const sqlite=new SQLocalKysely('continuum-protocol-u16-v1.sqlite3');
const db=new Kysely({dialect:sqlite.dialect});
const exec=q=>q.execute(db);
const stats={computed:0,staged:0,reusedUnacknowledged:0,peakManagedBytes:0};
const query=new URLSearchParams(location.search);
let fault=query.get('fault'), faultAt=Number(query.get('at')??3);
const report=v=>{window.terrainResult=v;document.querySelector('#result').textContent=JSON.stringify(v,null,2)};
const pause=async(g,phase,i)=>{
  if(fault===phase&&faultAt===i){
    window.terrainFault={g,phase,i,stats:{...stats},root:await root()};
    document.querySelector('#result').textContent=JSON.stringify(window.terrainFault,null,2);
    await new Promise(()=>{}); // harness closes the persistent browser context
  }
};
async function root(){const r=await exec(sql`SELECT generation FROM terrain_publication WHERE id=1`);return r.rows[0]?.generation??null}
async function read(k){
 const r=await exec(sql`SELECT payload AS bytes,digest FROM terrain_tiles WHERE key=${k}`);
 const row=r.rows[0];return row&&{bytes:row.bytes instanceof Uint8Array?row.bytes:new Uint8Array(row.bytes),digest:row.digest};
}
async function save(k,bytes){
 const digest=await hash(bytes);
 await exec(sql`INSERT OR IGNORE INTO terrain_tiles(key,payload,digest) VALUES(${k},${bytes},${digest})`);
 const stored=await read(k);
 if(!stored||stored.digest!==digest||stored.bytes.length!==bytes.length||await hash(stored.bytes)!==digest)throw Error('immutable payload mismatch '+k);
}
const job=defineJob({
 name:'protocol-terrain-v1',input:z.object({generation:z.union([z.literal(0),z.literal(1)]),budget:z.number().int().positive()}),
 output:z.object({generation:z.number(),verified:z.number(),bytes:z.number(),hashes:z.array(z.object({key:z.string(),sha256:z.string()})),expectedStreamSha256:z.string()}),
 run:async(step,{generation:g,budget})=>{
  const ledger=new Budget(budget);
  const src=g?source.filter(affected):source,work=g?editOutputs:outputs;
  if(g===1&&(await root())!==0&&(await root())!==1)throw Error('base not published');
  const unit=async(c,i,isSource)=>{
    const k=storageKey(g,c);
    return step.run((isSource?'source-':'output-')+i,async()=>{
      await ledger.tile(c,async()=>{
        stats.peakManagedBytes=Math.max(stats.peakManagedBytes,ledger.peak);
        const existing=await read(k);
        if(existing){await checked(existing,c,g);stats.reusedUnacknowledged++;return}
        const bytes=isSource?fixture(c,g===1):await calculate(c,g,read);
        if(isSource)stats.staged++;else{stats.computed++;await pause(g,'before',i)}
        await checkDigest(bytes,c,g,await hash(bytes));
        await save(k,bytes);
        if(!isSource)await pause(g,'after-payload',i);
      });
      return k; // only key, not megabytes of JSON step results
    });
  };
  for(let i=0;i<src.length;i++)await unit(src[i],i,true);
  for(let i=0;i<work.length;i++)await unit(work[i],i,false);
  return step.run('publish',async()=>{
    await verifySources(g,read,ledger);
    const result=await verify(g,read,ledger);
    stats.peakManagedBytes=Math.max(stats.peakManagedBytes,ledger.peak);
    window.protocolReservationEvents=ledger.events;
    // A single SQLite statement moves the logical publication root; immutable payloads survive replay.
    // No backwards publication if the edit already won.
    await exec(sql`INSERT INTO terrain_publication(id,generation) VALUES(1,${g}) ON CONFLICT(id) DO UPDATE SET generation=excluded.generation WHERE generation<=excluded.generation`);
    return result;
  });
 }
});
try{
 if(!crossOriginIsolated||!navigator.storage?.getDirectory)throw Error('required isolated OPFS unavailable');
 await exec(sql`CREATE TABLE IF NOT EXISTS terrain_tiles (key TEXT PRIMARY KEY, payload BLOB NOT NULL, digest TEXT NOT NULL)`);
 await exec(sql`CREATE TABLE IF NOT EXISTS terrain_publication (id INTEGER PRIMARY KEY CHECK(id=1),generation INTEGER NOT NULL)`);
 const durably=createDurably({dialect:sqlite.dialect,jobs:{terrain:job},pollingIntervalMs:100,leaseMs:10000,leaseRenewIntervalMs:1000,preserveSteps:true});
 await durably.init();
 window.inspectTerrain=async()=>({root:await root(),stats:{...stats}});
 window.verifyTerrain=async()=>{const g=await root();if(g===null)throw Error('nothing published');return verify(g,read)};
 window.readTerrain=async(i)=>{const g=await root(),c=outputs[i];if(g===null||!c)throw Error('invalid read');const l=new Budget();return l.with(3*262144+4096,async()=>{const b=await checked(await read(storageKey(g,c)),c,g);let raw='';for(let j=0;j<b.length;j+=8192)raw+=String.fromCharCode(...b.subarray(j,j+8192));return {generation:g,data:btoa(raw)}},'read')};
 window.startTerrain=async(g,budget=8*1048576)=>{
   const start=performance.now();
   try{
     // Discover the run by deterministic identity; avoid treating localStorage as a recovery cursor.
     const existing=(await durably.getRuns({jobName:'protocol-terrain-v1',limit:10})).find(r=>r.input?.generation===g);
     const triggered=existing?null:await durably.jobs.terrain.trigger({generation:g,budget},{idempotencyKey:'protocol-terrain-v1-'+g});
     const runId=existing?.id??triggered?.runId??triggered?.id;
     if(typeof runId!=='string'||!runId)throw Error('missing durable run ID');
     const completed=await durably.waitForRun(runId,{timeout:180000});
     report({pass:true,runId,output:completed.output,root:await root(),stats:{...stats},elapsedMs:performance.now()-start,reservationEvents:window.protocolReservationEvents??[]});
   }catch(error){report({pass:false,error:String(error),stats:{...stats}})}
 };
 window.terrainReady=true;
}catch(error){report({pass:false,error:String(error)})}
