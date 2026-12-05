export * from './sdk.mjs';
import type {Store,WorkerExecutor,Executor,KernelName,KernelParams} from './sdk.mjs';
export interface BrowserStore extends Store {}
export class BrowserStore {
 private constructor();
 static open(name:string,options?:{rawObjects?:boolean}):Promise<BrowserStore>;
 close():void;
}
export interface BlobBrowserStore extends Store {}
export class BlobBrowserStore {
 private constructor();
 static open(name:string):Promise<BlobBrowserStore>;
 close():void;
}
export interface OpfsStore extends Store {}
export class OpfsStore {
 private constructor();
 static open(name:string,options?:{verifyInWorker?:boolean}):Promise<OpfsStore>;
 stats():Promise<{backend:'opfs-v1';payloadLogBytes:number;compaction:object|null;activeSlot:number;appendedBytes:number;workerVerifiedObjects:number;workerReturnedBytes:number;readBatches:number;payloadReads:number}>;
 compact(options?:{maxObjects?:number;signal?:AbortSignal}):Promise<{done:boolean;moved:number;bytesCopied:number;before:number;after:number;reclaimedBytes:number;initialBytes:number;totalReclaimedBytes:number;compaction:object|null}>;
 close():Promise<void>;
}
export function opfsCapabilities():{webLocks:boolean;directory:boolean;worker:boolean;secureContext:boolean};
export function browserPool(size?:number):WorkerExecutor;
export class GpuExecutor implements Executor {
 private constructor();
 static open(options?:{maxBytes?:number;deviceLimitBytes?:number;adapter?:object}):Promise<GpuExecutor>;
 run(name:KernelName,params:KernelParams,inputs:Uint8Array[],bytes:number,signal?:AbortSignal):Promise<Uint8Array>;
 stats():{backend:'webgpu-v1';capacityBytes:number;residentDeviceBufferBytes:number;completed:number;pending:number;closed:boolean;lost:unknown};
 close():Promise<void>;
}
export type StorageBackend='idb'|'blob'|'opfs';
export interface BrowserStoreLocator {readonly format:'continuum-browser-store-v1';readonly name:string;readonly backend:StorageBackend}
export interface StorageMeasurement {backend:StorageBackend;status:'qualified'|'failed'|'unsupported'|'pending'|'ready';warmMedianMs?:number;exportMedianMs?:number}
export interface StorageRecommendation {backend:StorageBackend;scoreMs:number;baselineScoreMs:number;margin:number;exportWeight:number;reason:string}
export function browserStoreLocator(name:string,backend?:StorageBackend):BrowserStoreLocator;
export function openBrowserStore(locator:BrowserStoreLocator):Promise<BrowserStore|BlobBrowserStore|OpfsStore>;
export function recommendStorage(rows:StorageMeasurement[],options?:{margin?:number;exportWeight?:number}):StorageRecommendation;
export function calibrateBrowserStorage(options?:{candidates?:StorageBackend[];chunkBytes?:number;chunks?:number;budgetBytes?:number;trials?:number;margin?:number;exportWeight?:number;signal?:AbortSignal}):Promise<{format:'continuum-storage-calibration-v1';bytes:number;chunks:number;chunkBytes:number;trials:number;rows:StorageMeasurement[];recommendation:StorageRecommendation;cleanupFailures:{backend:StorageBackend;temporaryName:string;error:string}[];scope:string}>;
