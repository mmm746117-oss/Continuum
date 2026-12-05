import {SQLiteStore} from '../sqlite.mjs';
import {NextEngine} from '../engine.mjs';
import {sample} from './contracts.mjs';
const store=await SQLiteStore.open(process.argv[2]),engine=new NextEngine(store,'restart');
await engine.build(await sample(true),{budgetBytes:65536,concurrency:4,onProgress:p=>{if(p.committed===2)process.exit(73)}});
process.exit(1);
