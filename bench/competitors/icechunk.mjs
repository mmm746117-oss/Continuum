// Native local filesystem preflight only. This is not a browser benchmark.
import { Repository, Storage } from '@earthmover/icechunk';
import * as zarr from 'zarrita';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const directory=await mkdtemp(join(tmpdir(),'continuum-icechunk-'));
try {
 const path=join(directory,'repo');
 const repo=await Repository.create(await Storage.newLocalFilesystem(path));
 const session=await repo.writableSession('main');
 const root=zarr.root(session.store);
 await zarr.create(root);
 const array=await zarr.create(root.resolve('/minmax'),{shape:[4],chunk_shape:[4],data_type:'int16'});
 await zarr.set(array,null,{data:new Int16Array([-32768,32767,-3,10]),shape:[4],stride:[1]});
 const snapshot=await session.commit('Preflight values');
 const reopened=await Repository.open(await Storage.newLocalFilesystem(path));
 const view=await reopened.readonlySession({branch:'main'});
 const loaded=await zarr.open(zarr.root(view.store).resolve('/minmax'),{kind:'array'});
 const data=await zarr.get(loaded);
 assert.deepEqual(Array.from(data.data),[-32768,32767,-3,10]);
 console.log(JSON.stringify({pass:true,scope:'native local filesystem only; not browser durability evidence',snapshot,values:Array.from(data.data)}));
} finally {await rm(directory,{recursive:true,force:true});}
