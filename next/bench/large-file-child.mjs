import {writeSync} from 'node:fs';
import {SQLiteStore,StreamEngine,openFileSource} from '../native-sdk.mjs';
const [db,path]=process.argv.slice(2);
const store=await SQLiteStore.open(db),source=await openFileSource(path),engine=new StreamEngine(store,'large-file');
try{
 await engine.buildStream(source,{budgetBytes:32*1048576,chunkBytes:512*1024,concurrency:4,onProgress:r=>{
  if(r.committed>=256){writeSync(1,JSON.stringify(r)+'\n');process.exit(73)}
 }});
 throw Error('expected abrupt process exit');
}finally{await source.close();store.close()}
