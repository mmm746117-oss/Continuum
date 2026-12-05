/** Public-facing declarations for the experimental API. Runtime checks still apply. */
export type Awaitable<T> = T | Promise<T>;
export type KernelName = 'copy' | 'invert' | 'xor' | 'parity' | 'add';
export interface KernelParams { mask?: number }
export interface Executor {
  run(name: KernelName, params: KernelParams, inputs: Uint8Array[], bytes: number, signal?: AbortSignal): Promise<Uint8Array>;
  stats?(): object;
  close?(): Awaitable<void>;
}
export interface WorkerExecutor extends Executor {
  stats(): {size:number; active:number; peakActive:number; completed:number; closed:boolean};
  close(): Promise<void>;
}
export interface Transaction { get(key:string): unknown; put(key:string,value:unknown):void; remove(key:string):void }
export interface Store {
  read(key:string):Promise<unknown>;
  readMany(keys:string[]):Promise<Map<string,unknown>>;
  scanKeys(prefix:string,after?:string|null,limit?:number):Promise<string[]>;
  atomic<T>(keys:string[],decide:(transaction:Transaction)=>T,options?:{writeOnly?:string[]}):Promise<T>;
  hashMetadata?(bytes:Uint8Array):string|null;
}
export interface ByteSource { readonly size:number; slice(start:number,end:number):{arrayBuffer():Promise<ArrayBuffer>}; assertStable?():Awaitable<void> }
export interface SourceDescriptor { kind:'source'; bytes:number; sha256:string; load(out:Uint8Array,signal?:AbortSignal):Awaitable<void> }
export interface ComputeDescriptor<Dependency=string> { kind:'compute'; bytes:number; deps:Dependency[]; operator:string; version:string; config:string; scratchBytes?:number; compute(inputs:Uint8Array[],out:Uint8Array,signal?:AbortSignal):Awaitable<void> }
export type GraphNode = (SourceDescriptor | ComputeDescriptor<string>) & {id:string};
export interface GraphPlan {nodes:GraphNode[];outputs:string[]}
export interface PagedProvider {readonly count:number; readonly outputCount:number; node(index:number):Awaitable<SourceDescriptor|ComputeDescriptor<number>>; output(index:number):Awaitable<number>; assertStable?():Awaitable<void>}
export interface Entry {readonly id:string;readonly bytes:number;readonly digest:string;readonly action:string|null}
export type Visitor = (entry:Entry,bytes:Uint8Array)=>Awaitable<void>;
export interface Progress {committed:number;total:number;staged:number;computed:number;reused:number;peakManagedBytes:number;maxConcurrent:number;batches:number}
export interface BuildOptions {budgetBytes?:number;concurrency?:number;signal?:AbortSignal;onProgress?:(p:Progress)=>Awaitable<void>;onVerifiedOutput?:Visitor;overlapVerification?:boolean}
export interface PagedOptions extends Omit<BuildOptions,'overlapVerification'> {verifyWindow?:number}
export interface ChunkOptions {name?:KernelName;params?:KernelParams;chunkBytes?:number;budgetBytes?:number;pool?:Executor;signal?:AbortSignal;onScan?:(scanned:number,total:number)=>Awaitable<void>;scanConcurrency?:number}
export interface StreamOptions extends Omit<BuildOptions,'overlapVerification'>, ChunkOptions {reuseSourceScan?:boolean}
export interface Root {identity:string;generation:string}
export interface ProjectState {format:'next-v1';epoch:number;root:Root|null;pending:(Root&{committed:number})|null}
export interface BuildResult extends Root {initial:number;total:number;staged:number;computed:number;reused:number;peakManagedBytes:number;maxConcurrent:number;batches:number;verificationBatches:number;verifiedObjects:number;digestIndexBytes:number;published:boolean;readOnlyWarm?:boolean;visitedUnchanged?:boolean}
export interface GraphResult extends BuildResult {nativeMetadataHashes:number;lookupBatches:number;workerVerifiedObjects:number;overlappedVerificationBatches:number;visitedOutputs?:number}
export interface PagedResult extends BuildResult {mode:'paged-graph-v1';dependencyReads:number;residentPlanNodes:0;maxDependencyEntries:number;concurrency:number;verifyWindow:number;verifiedPayloadReads:number;workerVerifiedObjects:number;nativeMetadataHashes:number;visitedOutputs:number}
export interface StreamResult extends BuildResult {mode:'stream-v1';nativeMetadataHashes:number;scanMs:number;scannedBytes:number;scanMaxConcurrent:number;scanBatches:number;sourceScanReused:boolean;buildMs:number;lookupBatches:number;maxBatchChunks:number}
export interface VisitReceipt extends Root {peakManagedBytes:number;readBatches:number;verifiedObjects:number}
export interface WriteOptions {budgetBytes?:number;signal?:AbortSignal;batchSize?:number;expectedGeneration?:string;expectedIdentity?:string}
export interface WriteReceipt extends VisitReceipt {bytes:number;chunks:number}
export class NextEngine {
 constructor(store:Store,project:string);
 inspect():Promise<ProjectState>;
 discardPending(identity:string):Promise<boolean>;
 build(plan:GraphPlan,options?:BuildOptions):Promise<GraphResult>;
 visitPublished(budgetBytes:number,visit:Visitor,signal?:AbortSignal,options?:{batchSize?:number;expectedGeneration?:string;expectedIdentity?:string}):Promise<VisitReceipt>;
}
export class PagedGraphEngine extends NextEngine {buildPaged(provider:PagedProvider,options?:PagedOptions):Promise<PagedResult>}
export class StreamEngine extends NextEngine {buildStream(source:ByteSource,options?:StreamOptions):Promise<StreamResult>}
export function digest(bytes:Uint8Array):Promise<string>;
export function planChunks(source:ByteSource,options?:ChunkOptions):Promise<GraphPlan & {scan:object}>;
export function kernelNode(options:{id:string;name:KernelName;params?:KernelParams;deps:string[];bytes:number},pool?:Executor):ComputeDescriptor<string>&{id:string};
export interface ExecutionOptions {chunkBytes?:number;mode?:'auto'|'graph'|'stream';residentNodeLimit?:number}
export interface ExecutionSelection {mode:'graph'|'stream';chunks:number;nodes:number;reason:string}
export function selectExecution(size:number,options?:ExecutionOptions):ExecutionSelection;
export function buildFile(store:Store,project:string,source:ByteSource,options?:ExecutionOptions&StreamOptions&{overlapVerification?:boolean}):Promise<{selection:ExecutionSelection;result:GraphResult|StreamResult;engine:StreamEngine}>;
export function writePublished(engine:NextEngine,sink:(bytes:Uint8Array,entry:Entry)=>Awaitable<void>,options?:WriteOptions):Promise<WriteReceipt>;
export interface MaintenanceState {active:boolean;token:string;phase:string;pages:number;deleted:number;[key:string]:unknown}
export function collectGarbage(store:Store,options?:{pageSize?:number;maxPages?:number;signal?:AbortSignal;onProgress?:(state:MaintenanceState)=>Awaitable<void>}):Promise<MaintenanceState&{done:boolean}>;
export function inspectMaintenance(store:Store):Promise<MaintenanceState|null>;
export function createImmutableSource(parts:Uint8Array[]):ByteSource;
export function clearSourceScan(source:ByteSource):void;
export function planAssetPack(inputs:{path:string;blob:ByteSource}[],options?:{budgetBytes?:number;chunkBytes?:number;signal?:AbortSignal;onScan?:(scanned:number,total:number)=>Awaitable<void>}):Promise<{plan:GraphPlan;assets:{path:string;bytes:number;crc32:number}[];zipBytes:number;peakScanManagedBytes:number}>;
export class WasmExecutor implements Executor {
 private constructor();
 static open(moduleBytes:BufferSource,{maxBytes,memoryLimitBytes}?:{maxBytes?:number;memoryLimitBytes?:number}):Promise<WasmExecutor>;
 run(name:KernelName,params:KernelParams,inputs:Uint8Array[],bytes:number,signal?:AbortSignal):Promise<Uint8Array>;
 stats():{backend:'rust-wasm-v1';capacityBytes:number;residentMemoryBytes:number;completed:number;closed:boolean};
 close():Promise<void>;
}
export class AdaptiveExecutor implements Executor {
 private constructor();
 static calibrate(options?:{candidates?:{id:string;executor:Executor;maxBytes:number}[];sizes?:number[];kernels?:KernelName[];budgetBytes?:number;samples?:number;minSampleMs?:number;maxRounds?:number;margin?:number;signal?:AbortSignal}):Promise<AdaptiveExecutor>;
 run(name:KernelName,params:KernelParams,inputs:Uint8Array[],bytes:number,signal?:AbortSignal):Promise<Uint8Array>;
 stats():{backend:'adaptive-v1';kernelVersion:string;calibration:unknown[];counts:Record<string,number>;closed:boolean};
 close():Promise<void>;
}

/** Caller stages the sink and commits only after success. */
export function buildAndWriteGraph(engine:NextEngine,plan:GraphPlan,sink:(bytes:Uint8Array,entry:Entry)=>Awaitable<void>,options?:Omit<BuildOptions,'onVerifiedOutput'>&{batchSize?:number}):Promise<{build:GraphResult;receipt:(WriteReceipt&{fused:false})|(Root&{bytes:number;chunks:number;peakManagedBytes:number;fused:true})}>;
