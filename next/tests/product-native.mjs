import {SQLiteStore,nativePool,exportFile} from '../native-sdk.mjs';
import {productSuite} from './product-contracts.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
const store=await SQLiteStore.open(':memory:'),pool=nativePool(4);let rows;
await mkdir('next/results/asset-packs',{recursive:true});
try{rows=await productSuite(store,pool,(name,e)=>exportFile(e,'next/results/asset-packs/'+name,{budgetBytes:16*1048576}))}finally{await pool.close();store.close()}
await writeFile('next/results/native-product.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));
if(rows.length!==5||rows.some(r=>!r.pass))process.exitCode=1;
