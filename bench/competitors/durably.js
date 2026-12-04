import { createDurably, defineJob } from '@coji/durably';
import { SQLocalKysely } from 'sqlocal/kysely';
import { z } from 'zod';

function result(value) {
  window.probeResult = value;
  document.querySelector('#result').textContent = JSON.stringify(value,null,2);
}
try {
  if (!crossOriginIsolated || !navigator.storage?.getDirectory) throw Error('Missing cross-origin isolation or OPFS');
  const sqlite = new SQLocalKysely('continuum-durably-preflight.sqlite3');
  const job = defineJob({
    name:'probe', input:z.object({n:z.number().int()}), output:z.object({value:z.number()}),
    run:async(step,input)=>{
      const a=await step.run('first',async()=>input.n+1);
      const b=await step.run('second',async()=>a*2);
      return {value:b};
    }
  });
  const durably=createDurably({dialect:sqlite.dialect,jobs:{probe:job},pollingIntervalMs:100,preserveSteps:true});
  await durably.init();
  const previous=localStorage.getItem('probe-run-id');
  if(previous){
    const run=await durably.getRun(previous);
    if(run?.status!=='completed'||run.output?.value!==42)throw Error('Persisted run mismatch: '+JSON.stringify(run));
    await durably.stop();
    result({pass:true,phase:'reopen',runId:previous,output:run.output,crossOriginIsolated});
  }else{
    const completed=new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('Timed out waiting for real Durably completion')),30000);
      durably.on('run:complete',event=>{clearTimeout(timeout);resolve(event);});
    });
    await durably.jobs.probe.trigger({n:20});
    const event=await completed;
    const run=await durably.getRun(event.runId);
    if(run?.status!=='completed'||run.output?.value!==42)throw Error('Unexpected run: '+JSON.stringify(run));
    localStorage.setItem('probe-run-id',event.runId);
    await durably.stop();
    result({pass:true,phase:'create',runId:event.runId,output:run.output,crossOriginIsolated});
  }
}catch(error){result({pass:false,error:String(error)});}
