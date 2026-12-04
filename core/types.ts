/** Experimental v0.1 contract. Callbacks must be deterministic and respect declared memory. */
export interface SourceNode {
 readonly kind: 'source'; readonly id: string; readonly bytes: number; readonly sha256: string;
 /** Fill the supplied buffer, without retaining it. The digest is checked by Core. */
 load(target: Uint8Array, signal?: AbortSignal): void | Promise<void>;
}
export interface ComputeNode {
 readonly kind: 'compute'; readonly id: string; readonly bytes: number;
 readonly operator: string; readonly version: string; readonly config: string;
 readonly deps: readonly string[]; readonly scratchBytes?: number;
 /** Treat inputs as read-only; fill output, do not retain buffers. */
 compute(inputs: readonly Uint8Array[], output: Uint8Array, signal?: AbortSignal): void | Promise<void>;
}
export type Node = SourceNode | ComputeNode;
export interface Plan {readonly nodes: readonly Node[]; readonly outputs: readonly string[]}
export interface Entry {id: string; fingerprint: string; key: string; bytes: number; digest: string}
export interface Manifest {identity: string; entries: Entry[]; outputs: string[]}
export interface Progress {committed: number; total: number; staged: number; computed: number; reused: number; peakManagedBytes: number}
export interface BuildOptions {
 budgetBytes: number; signal?: AbortSignal;
 /** Called after a durable commit, not inside an IndexedDB transaction. */
 onProgress?: (progress: Progress) => void | Promise<void>;
}
export interface BuildResult extends Progress {manifest: Manifest; initial: number; published: boolean}
