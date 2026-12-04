// Shared corrected deterministic fixture and independently generated Python golden hashes.
export * from '../../dist/bench/protocol-terrain.js';
import {byteSize,hash,key,source,outputs,storageKey,children,reduce,affected,fixture,SIZE,TILE,LEVELS,SEED} from '../../dist/bench/protocol-terrain.js';
import oracle from '../../dist/protocol/oracle.json';
if(oracle.format!=='terrain-2048-t256-u16le-v1'||oracle.size!==SIZE||oracle.tile!==TILE||oracle.levels!==LEVELS||oracle.seed!==SEED||oracle.sourceTiles.length!==64||oracle.generations.length!==2||oracle.generations.some(g=>g.tiles.length!==21))throw Error('oracle identity mismatch');
const golden=(g,c)=>(c.level?oracle.generations[g].tiles:oracle.sourceTiles).find(x=>x.key===key(c));
export class Budget{
 constructor(limit=8*1048576){if(!Number.isFinite(limit)||limit<=0)throw Error('invalid budget');this.limit=limit;this.peak=0;this.live=0;this.events=[]}
 async with(bytes,fn,phase='tile'){if(this.live||bytes>this.limit)throw Error('managed reservation rejected');this.live=bytes;this.peak=Math.max(this.peak,bytes);this.events.push({kind:'reserve',phase,bytes,live:bytes,ms:performance.now()});try{return await fn()}finally{this.live=0;this.events.push({kind:'release',phase,bytes,live:0,ms:performance.now()})}}
 tile(c,fn){return this.with(4*(byteSize(c)+(c.level?children(c).reduce((n,k)=>n+byteSize(k),0):0))+4096,fn,c.level?'reduce':'stage')}
}
export async function checkDigest(bytes,c,g,digest){
 if(!(bytes instanceof Uint8Array)||bytes.length!==byteSize(c))throw Error('tile size '+key(c));
 if(await hash(bytes)!==digest)throw Error('tile integrity '+key(c));
 const expected=c.level===0&&g===1&&affected(c)?await hash(fixture(c,true)):golden(g,c)?.sha256;
 if(expected!==digest)throw Error('independent oracle mismatch '+key(c));
 return bytes;
}
export async function checked(tile,c,g){
 if(!tile)throw Error('missing '+key(c));return checkDigest(tile.bytes,c,g,tile.digest);
}
export async function calculate(c,g,read){
 const map=new Map();
 for(const k of children(c))map.set(key(k),await checked(await read(storageKey(g,k)),k,g));
 return reduce(c,map);
}
export async function verifySources(g,read,ledger){
 for(const c of source)await ledger.with(4*byteSize(c)+4096,async()=>checked(await read(storageKey(g,c)),c,g),'source-identity');
}
export async function verify(g,read,ledger=new Budget()){
 let bytes=0;const hashes=[];
 for(const c of outputs)await ledger.with(3*byteSize(c)+4096,async()=>{const a=await checked(await read(storageKey(g,c)),c,g);bytes+=a.length;hashes.push({key:key(c),sha256:golden(g,c).sha256})},'verify');
 return {generation:g,verified:outputs.length,bytes,hashes,expectedStreamSha256:oracle.generations[g].streamSha256};
}
