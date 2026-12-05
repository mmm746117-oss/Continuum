import {SQLiteStore} from '../sqlite.mjs';
import {nativePool} from '../pool-native.mjs';
import {workerSuite} from './worker-contracts.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
const store=await SQLiteStore.open(':memory:'),pool=nativePool(4);
let rows;
try{rows=await workerSuite(store,pool)}finally{await pool.close();store.close()}
await mkdir('next/results',{recursive:true});await writeFile('next/results/native-workers.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));
if(rows.length!==3||rows.some(r=>!r.pass))process.exitCode=1;
