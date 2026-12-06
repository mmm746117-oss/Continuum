export * from './sdk.mjs';
import type {Store,WorkerExecutor,ByteSource,NextEngine,StreamEngine,StreamOptions,StreamResult,WriteOptions,WriteReceipt,KernelName,KernelParams,Executor,Root,GraphPlan,GraphResult,BuildOptions} from './sdk.mjs';
export interface SQLiteStore extends Store {}
export class SQLiteStore {
 constructor(path:string,options?:{groupedReads?:boolean;nativeMetadataHash?:boolean});
 static open(path:string,options?:{groupedReads?:boolean;nativeMetadataHash?:boolean}):Promise<SQLiteStore>;
 compact():{before:object;after:object;reclaimedPageBytes:number;checkpointComplete:boolean;checkpoint:{busy:number;log:number;checkpointed:number};elapsedMs:number};
 close():void;
}
export function nativePool(size?:number):WorkerExecutor;
export function openFileSource(path:string):Promise<ByteSource&{assertStable():Promise<void>;close():Promise<void>}>;
export interface FileExportOptions extends WriteOptions {expectedGeneration?:string}
export interface FileReceipt extends WriteReceipt {sha256:string;path:string}
export function exportFile(engine:NextEngine,destination:string,options?:FileExportOptions):Promise<FileReceipt>;
export interface FusedFileReceipt extends Root {bytes:number;chunks:number;peakManagedBytes:number;fused:true;additionalPayloadReads:0;sha256:string;path:string}
export function buildAndExportStream(engine:StreamEngine,source:ByteSource,destination:string,options?:StreamOptions&FileExportOptions):Promise<{build:StreamResult;receipt:FusedFileReceipt|(FileReceipt&{fused:false})}>;
export class RemoteExecutor implements Executor {
 constructor(options:{endpoints:string[];token:string;maxBytes?:number;concurrency?:number;timeoutMs?:number});
 run(name:KernelName,params:KernelParams,inputs:Uint8Array[],bytes:number,signal?:AbortSignal):Promise<Uint8Array>;
 stats():{backend:'remote-v1';endpoints:number;active:number;peakActive:number;completed:number;perEndpoint:number[];closed:boolean};
 close():Promise<void>;
}
export function startRemoteWorker(options:{token:string;port?:number;maxBytes?:number;concurrency?:number;deadlineMs?:number;maxConnections?:number}):Promise<{url:string;stats():{active:number;completed:number;timedOut:number;connections:number;maxConnections:number;deadlineMs:number};close():Promise<void>}>;

export function buildAndExportGraph(engine:NextEngine,plan:GraphPlan,destination:string,options?:Omit<BuildOptions,'onVerifiedOutput'>&{batchSize?:number}):Promise<{build:GraphResult;receipt:(FileReceipt&{fused:false})|(Root&{bytes:number;chunks:number;peakManagedBytes:number;fused:true;sha256:string;path:string})}>;
