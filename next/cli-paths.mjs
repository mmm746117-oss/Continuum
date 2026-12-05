import {lstat,stat,realpath} from 'node:fs/promises';
import {resolve,dirname,basename,join} from 'node:path';
const check=(v,m)=>{if(!v)throw Error(m)};
const key=p=>process.platform==='win32'?p.toLowerCase():p;
async function inspect(path){
 const absolute=resolve(path),parent=await realpath(dirname(absolute)),canonical=join(parent,basename(absolute));
 let s=null;
 try{s=await lstat(canonical,{bigint:true})}catch(e){if(e.code!=='ENOENT')throw e}
 if(s){check(!s.isSymbolicLink()&&s.isFile(),'expected regular non-symlink file: '+absolute)}
 return {path:canonical,key:key(canonical),stat:s};
}
const same=(a,b)=>a.key===b.key||!!(a.stat&&b.stat&&a.stat.ino!==0n&&a.stat.dev===b.stat.dev&&a.stat.ino===b.stat.ino);
/** Validate trusted local paths before opening SQLite. Not an adversarial
 * filesystem sandbox: callers must prevent concurrent path replacement. */
export async function validateCliPaths(command,{db,input,output}){
 const d=await inspect(db);check(command==='transform'||d.stat,'existing database required');
 if(d.stat)check(d.stat.nlink===1n,'database hard links not supported');
 const paths=[d];
 for(const suffix of ['-wal','-shm','-journal']){
  const p=await inspect(d.path+suffix);
  if(p.stat)check(p.stat.nlink===1n,'database sidecar hard links not supported');
  paths.push(p);
 }
 let i,o;
 if(input){i=await inspect(input);check(i.stat&&i.stat.size>0n,'input must be a nonempty regular file');check(!paths.some(p=>same(p,i)),'input aliases database or sidecar')}
 if(output){o=await inspect(output);check(!o.stat,'output already exists');check(!paths.some(p=>same(p,o)),'output aliases database or sidecar');check(!i||!same(i,o),'output aliases input')}
 return {db:d.path,input:i?.path,output:o?.path};
}
