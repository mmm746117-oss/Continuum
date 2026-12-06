import {NextEngine,digest,planChunks,buildFile,createImmutableSource,kernelNode,collectGarbage,AdaptiveExecutor,WasmExecutor,planAssetPack,PagedGraphEngine,StreamEngine,writePublished,buildAndWriteGraph,type GraphPlan,type PagedProvider,type Store,type Executor,type Entry,type StreamResult} from 'continuum-next-experimental';
import {SQLiteStore,nativePool,openFileSource,exportFile,buildAndExportStream,buildAndExportGraph,RemoteExecutor,startRemoteWorker} from 'continuum-next-experimental/native';
import {BrowserStore,BlobBrowserStore,OpfsStore,browserPool,GpuExecutor,opfsCapabilities,browserStoreLocator,openBrowserStore,recommendStorage,calibrateBrowserStorage} from 'continuum-next-experimental/browser';
async function core(store:Store){
 const source=createImmutableSource([new Uint8Array([1,2,3])]);
 const graph:GraphPlan=await planChunks(source,{chunkBytes:2,name:'xor',params:{mask:5}});
 const engine=new NextEngine(store,'typed');
 const r=await engine.build(graph,{onProgress:p=>{const n:number=p.committed;void n},onVerifiedOutput:(entry,bytes)=>{const e:Entry=entry;bytes.fill(0);void e}});
 const provider:PagedProvider={count:1,outputCount:1,output:()=>0,async node(){return {kind:'source',bytes:1,sha256:await digest(new Uint8Array([1])),load(out){out[0]=1}}}};
 await new PagedGraphEngine(store,'paged').buildPaged(provider,{verifyWindow:8});
 const stream:StreamResult=await new StreamEngine(store,'stream').buildStream(source,{name:'copy'});
 await buildFile(store,'auto',source,{mode:'auto'});
 await writePublished(engine,async (bytes,e)=>{void bytes;void e.digest});
 const delivery=await buildAndWriteGraph(engine,graph,(bytes,e)=>{void bytes;void e.id});
 if(!delivery.receipt.fused){const n:number=delivery.receipt.readBatches;void n}
 // @ts-expect-error: the helper owns the visitor
 await buildAndWriteGraph(engine,graph,()=>{},{onVerifiedOutput:()=>{}});
 await collectGarbage(store,{pageSize:8,onProgress:s=>{void s.pages}});
 await planAssetPack([{path:'test.bin',blob:source}]);
 const node=kernelNode({id:'b',name:'copy',deps:['a'],bytes:1});
 void [r.generation,stream.mode,node.operator];
 // @ts-expect-error: invalid kernel
 await planChunks(source,{name:'not-a-kernel'});
 // @ts-expect-error: graph output identifiers are strings
 await engine.build({nodes:graph.nodes,outputs:[1]});
 // @ts-expect-error: indexed provider must use numeric output indices
 await new PagedGraphEngine(store,'bad').buildPaged({...provider,output:()=> 'x'});
 // @ts-expect-error: output visitor receives bytes, not strings
 await engine.build(graph,{onVerifiedOutput:(_e,b:string)=>{void b}});
}
async function native(){
 const store=await SQLiteStore.open(':memory:',{nativeMetadataHash:true}),pool=nativePool(2);
 const exec:Executor=pool;
 await core(store);
 const source=await openFileSource('input.bin'),engine=new StreamEngine(store,'file');
 await buildAndExportStream(engine,source,'new.bin',{pool:exec});
 await exportFile(engine,'other.bin',{expectedGeneration:'g'});
 await buildAndExportGraph(engine,await planChunks(source),'graph.bin',{concurrency:4});
 const worker=await startRemoteWorker({token:'example',deadlineMs:1000});
 const remote=new RemoteExecutor({endpoints:[worker.url],token:'example'});
 await remote.close();await worker.close();await source.close();await pool.close();store.close();
}
async function browser(){
 const idb=await BrowserStore.open('typed'),blob=await BlobBrowserStore.open('typed'),opfs=await OpfsStore.open('typed',{verifyInWorker:true});
 const pool=browserPool();await core(idb);await core(blob);await core(opfs);
 await opfs.compact({maxObjects:16});await opfs.stats();await opfs.close();idb.close();blob.close();await pool.close();
 await openBrowserStore(browserStoreLocator('typed','idb'));
 recommendStorage([{backend:'idb',status:'qualified',warmMedianMs:1,exportMedianMs:1}]);
 await calibrateBrowserStorage({candidates:['idb']});
 const gpu=await GpuExecutor.open();await gpu.close();void opfsCapabilities();
 const wasm=await WasmExecutor.open(new Uint8Array());await wasm.close();
 const adaptive=await AdaptiveExecutor.calibrate({candidates:[{id:'gpu',executor:gpu,maxBytes:262144}]});await adaptive.close();
 // @ts-expect-error: unsupported backend
 browserStoreLocator('typed','wrong');
}
void [core,native,browser];
