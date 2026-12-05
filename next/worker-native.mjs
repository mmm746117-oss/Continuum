import {parentPort} from 'node:worker_threads';
import {handle} from './worker-handler.mjs';
if(!parentPort)throw Error('worker requires parent port');
parentPort.on('message',m=>handle(m,(value,transfer)=>parentPort.postMessage(value,transfer)));
