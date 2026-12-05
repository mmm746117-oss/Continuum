import {SQLiteStore} from '../sqlite.mjs';import {warmSuite} from './warm-contracts.mjs';import {mkdir,writeFile} from 'node:fs/promises';
const store=await SQLiteStore.open(':memory:');let rows;try{rows=await warmSuite(store)}finally{store.close()}
await mkdir('next/results',{recursive:true});await writeFile('next/results/native-warm.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));if(rows.length!==5||rows.some(r=>!r.pass))process.exitCode=1;
