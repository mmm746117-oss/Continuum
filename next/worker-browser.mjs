import {handle} from './worker-handler.mjs';
self.onmessage=({data})=>handle(data,(value,transfer)=>self.postMessage(value,transfer));
