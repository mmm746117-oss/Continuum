// Shared transactional KV contract. All keys are strings; missing values are null.
// atomic(keys, decide): reads declared keys and invokes a synchronous pure decision
// callback once under a write transaction; either all writes commit or none do.
// Reads/writes return independent values. No deletion/GC in this first slice.
export const sameBytes=(a,b)=>a instanceof Uint8Array&&b instanceof Uint8Array&&a.length===b.length&&a.every((v,i)=>v===b[i]);
export function decision(keys,values,fn){
 const allowed=new Set(keys), writes=new Map();
 const result=fn({get:k=>{if(!allowed.has(k))throw Error('undeclared read');return values.get(k)??null},put:(k,v)=>{if(!allowed.has(k)||v==null)throw Error('invalid write');writes.set(k,v)}});
 if(result&&typeof result.then==='function')throw Error('async transaction callback forbidden');
 return {writes,result};
}
