// Transactional key/value contract, with bounded key-only range scans.
// atomic(keys, decide, {writeOnly}): declared reads, synchronous decision, atomic writes.
// A blind delete never loads the corresponding payload into JS.
export const sameBytes=(a,b)=>a instanceof Uint8Array&&b instanceof Uint8Array&&a.length===b.length&&a.every((v,i)=>v===b[i]);
export const GC_KEY='maintenance:gc';
export function requireWritable(t){if(t.get(GC_KEY)?.active)throw Error('cache maintenance active; resume garbage collection first')}
export function transactionKeys(keys,options={}){
 const all=[...new Set(keys)],blind=new Set(options.writeOnly??[]);
 if([...blind].some(k=>!all.includes(k)))throw Error('undeclared blind write');
 return {all,readable:all.filter(k=>!blind.has(k)),blind};
}
export function decision(keys,values,fn,blind=new Set()){
 const allowed=new Set(keys), writes=new Map();
 const result=fn({
  get:k=>{if(!allowed.has(k)||blind.has(k))throw Error('undeclared read');return values.get(k)??null},
  put:(k,v)=>{if(!allowed.has(k)||v==null)throw Error('invalid write');writes.set(k,v)},
  remove:k=>{if(!allowed.has(k))throw Error('undeclared delete');writes.set(k,null)}
 });
 if(result&&typeof result.then==='function')throw Error('async transaction callback forbidden');
 return {writes,result};
}
export function range(prefix,after,limit){
 if(typeof prefix!=='string'||!prefix.length||!/^[A-Za-z0-9:._-]+$/.test(prefix)||!Number.isSafeInteger(limit)||limit<1||limit>512||after!==null&&(typeof after!=='string'||!after.startsWith(prefix)||after>=prefix+'\uffff'))throw Error('invalid key scan');
 return {low:after??prefix,high:prefix+'\uffff',exclusive:after!==null};
}
