import {SQLiteStore} from '../sqlite.mjs';import {sourceSuite} from './source-contracts.mjs';import {mkdir,writeFile} from 'node:fs/promises';
const s=await SQLiteStore.open(':memory:');let rows;try{rows=await sourceSuite(s)}finally{s.close()}
await mkdir('next/results',{recursive:true});await writeFile('next/results/native-source.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));if(rows.length!==6||rows.some(x=>!x.pass))process.exitCode=1;
