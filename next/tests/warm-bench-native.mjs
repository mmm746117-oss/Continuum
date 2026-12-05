import {SQLiteStore} from '../sqlite.mjs';import {compareWarm} from './warm-bench.mjs';import {mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=await mkdtemp(join(tmpdir(),'continuum-warm-'));let store,result;
try{store=await SQLiteStore.open(join(dir,'cache.sqlite'));result=await compareWarm(store)}catch(e){result={pass:false,error:String(e),stack:e.stack};process.exitCode=1}finally{store?.close();await rm(dir,{recursive:true,force:true})}
await mkdir('next/results',{recursive:true});await writeFile('next/results/warm-bench-native.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result.summary??result,null,2));
