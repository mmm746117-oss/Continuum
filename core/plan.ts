import type {Node,Plan} from './types.js';
const ID=/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const DIGEST=/^[a-f0-9]{64}$/;
import {MAX_PLAN_NODES as MAX_NODES,MAX_NODE_BYTES} from './limits.js';
export async function sha256(b: Uint8Array):Promise<string>{
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
}
const digestText=(v:unknown)=>sha256(new TextEncoder().encode(JSON.stringify(v)));
export interface Prepared {nodes: Node[]; outputs: string[]; fingerprints: Map<string,string>; identity:string}
function size(n:number,allowZero=false){if(!Number.isSafeInteger(n)||n<(allowZero?0:1)||n>MAX_NODE_BYTES)throw Error('invalid node or scratch size');return n}
function field(s:string){if(typeof s!=='string'||!s.length||s.length>1024)throw Error('invalid operator/version/config');return s}
export async function prepare(plan:Plan):Promise<Prepared>{
 if(!Array.isArray(plan.nodes)||!plan.nodes.length||plan.nodes.length>MAX_NODES||!Array.isArray(plan.outputs)||!plan.outputs.length||plan.outputs.length>MAX_NODES)throw Error('invalid plan size');
 const nodes:Node[]=[], fingerprints=new Map<string,string>();
 for(const n of plan.nodes){
  if(!n||typeof n.id!=='string'||!ID.test(n.id)||fingerprints.has(n.id))throw Error('invalid or duplicate node id');
  size(n.bytes);
  if(n.kind==='source'){
   if(typeof n.load!=='function'||!DIGEST.test(n.sha256))throw Error('invalid source');
   const copy={kind:'source' as const,id:n.id,bytes:n.bytes,sha256:n.sha256,load:n.load};
   nodes.push(copy);fingerprints.set(n.id,await digestText(['source-v1',copy.id,copy.bytes,copy.sha256]));
  }else if(n.kind==='compute'){
   if(typeof n.compute!=='function'||!Array.isArray(n.deps)||n.deps.length>64||new Set(n.deps).size!==n.deps.length)throw Error('invalid dependencies');
   const deps=[...n.deps];for(const id of deps)if(!fingerprints.has(id))throw Error('dependency must precede node: '+id);
   const copy={kind:'compute' as const,id:n.id,bytes:n.bytes,operator:field(n.operator),version:field(n.version),config:field(n.config),deps,scratchBytes:size(n.scratchBytes??0,true),compute:n.compute};
   nodes.push(copy);fingerprints.set(n.id,await digestText(['compute-v1',copy.id,copy.bytes,copy.operator,copy.version,copy.config,deps.map(id=>[id,fingerprints.get(id)])]));
  }else throw Error('unknown node kind');
 }
 const outputs=[...plan.outputs];
 if(new Set(outputs).size!==outputs.length||outputs.some(id=>!fingerprints.has(id)))throw Error('invalid outputs');
 return {nodes,outputs,fingerprints,identity:await digestText(['continuum-core-v1',nodes.map(n=>[n.id,fingerprints.get(n.id)]),outputs])};
}
