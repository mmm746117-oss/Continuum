import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {SQLiteStore} from '../native-sdk.mjs';
import {wasmSuite} from './wasm-contracts.mjs';
const moduleBytes=await readFile(new URL('../rust-kernels/target/wasm32-unknown-unknown/release/continuum_kernels.wasm',import.meta.url));
const store=await SQLiteStore.open(':memory:');let rows;
try{rows=await wasmSuite(moduleBytes,store)}finally{store.close()}
await mkdir('next/results',{recursive:true});await writeFile('next/results/wasm-native.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));
if(rows.length!==5||rows.some(r=>!r.pass))process.exitCode=1;
