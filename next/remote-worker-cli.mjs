#!/usr/bin/env node
import {startRemoteWorker} from './remote-worker.mjs';
import {parseArgs} from 'node:util';
try{
 const {values}=parseArgs({options:{port:{type:'string',default:'8765'},workers:{type:'string',default:'4'},'max-kib':{type:'string',default:'256'}},strict:true});
 const parse=(s)=>{if(!/^\d+$/.test(s))throw Error('invalid numeric option');return Number(s)};
 const service=await startRemoteWorker({token:process.env.CONTINUUM_WORKER_TOKEN,port:parse(values.port),concurrency:parse(values.workers),maxBytes:1024*parse(values['max-kib'])});
 console.log(JSON.stringify({url:service.url,scope:'loopback; trusted TLS proxy or SSH tunnel required for remote access'}));
 const stop=async()=>{await service.close()};process.once('SIGINT',stop);process.once('SIGTERM',stop);
}catch(e){console.error(String(e));process.exitCode=1}
