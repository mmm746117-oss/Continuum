import {SQLiteStore,nativePool} from '../native-sdk.mjs';
import {streamSuite} from './stream-contracts.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
const store=await SQLiteStore.open(':memory:'),pool=nativePool(4);let rows;
try{rows=await streamSuite(store,pool)}finally{await pool.close();store.close()}
await mkdir('next/results',{recursive:true});await writeFile('next/results/native-stream.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));
if(rows.length!==5||rows.some(r=>!r.pass))process.exitCode=1;
