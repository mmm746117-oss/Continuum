// Shared executable transform for DVC and direct baseline.
import {readFile,writeFile} from 'node:fs/promises';
import {kernel} from './operators.mjs';
const [input,output]=process.argv.slice(2);
if(!input||!output)throw Error('input/output required');
const bytes=await readFile(input),out=new Uint8Array(bytes.length);
kernel('xor',{mask:165},[bytes],out);
await writeFile(output,out);
console.log('CONTINUUM_BENCH_EXECUTED '+input);
