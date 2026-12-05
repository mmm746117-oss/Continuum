import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {serialize,deserialize} from 'node:v8';
import {decision,transactionKeys,range} from './store.mjs';
export class SQLiteStore{
 static async open(path,options){return new SQLiteStore(path,options)}
 constructor(path,{groupedReads=false,nativeMetadataHash=false}={}){
  this.nativeMetadataHash=nativeMetadataHash===true;
  this.groupedReads=groupedReads===true;this.groupedStatements=new Map();
  this.db=new DatabaseSync(path);
  try{
   this.db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY,v BLOB NOT NULL) WITHOUT ROWID;');
   this.select=this.db.prepare('SELECT v FROM kv WHERE k=?');
   this.remove=this.db.prepare('DELETE FROM kv WHERE k=?');
   this.scanInclusive=this.db.prepare('SELECT k FROM kv WHERE k>=? AND k<? ORDER BY k LIMIT ?');
   this.scanExclusive=this.db.prepare('SELECT k FROM kv WHERE k>? AND k<? ORDER BY k LIMIT ?');
   this.write=this.db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
  }catch(e){this.db.close();throw e}
 }
 // Trusted native adapter: exactly SHA-256 over the supplied canonical bytes.
 hashMetadata(bytes){return this.nativeMetadataHash?createHash('sha256').update(bytes).digest('hex'):null}
 get(k){const row=this.select.get(k);return row?deserialize(row.v):null}
 async read(k){return this.get(k)}
 async readMany(keys){
  if(!Array.isArray(keys)||keys.length>512)throw Error('invalid read batch');
  const unique=[...new Set(keys)];
  this.db.exec('BEGIN');try{
   const values=this.groupedReads?this.readGrouped(unique):new Map(unique.map(k=>[k,this.get(k)]));
   this.db.exec('COMMIT');return values;
  }catch(e){try{this.db.exec('ROLLBACK')}catch{}throw e}
 }
 // At most ten cached statement sizes. Duplicate padding does not change SQL IN semantics.
 // Iterate rows instead of accumulating a second array of serialized payloads.
 readGrouped(keys){
  const values=new Map(keys.map(k=>[k,null]));if(!keys.length)return values;
  const size=2**Math.ceil(Math.log2(keys.length));let stmt=this.groupedStatements.get(size);
  if(!stmt){stmt=this.db.prepare('SELECT k,v FROM kv WHERE k IN ('+Array(size).fill('?').join(',')+')');this.groupedStatements.set(size,stmt)}
  const args=keys.concat(Array(size-keys.length).fill(keys[keys.length-1]));
  for(const row of stmt.iterate(...args))values.set(row.k,deserialize(row.v));
  return values;
 }
 async scanKeys(prefix,after=null,limit=128){
  const r=range(prefix,after,limit);return (r.exclusive?this.scanExclusive:this.scanInclusive).all(r.low,r.high,limit).map(row=>row.k);
 }
 async atomic(keys,fn,options={}){
  const {all,readable,blind}=transactionKeys(keys,options);keys=all;this.db.exec('BEGIN IMMEDIATE');
  try{
   const {writes,result}=decision(keys,new Map(readable.map(k=>[k,this.get(k)])),fn,blind);
   for(const [k,v] of writes){if(v===null)this.remove.run(k);else this.write.run(k,serialize(v))}
   this.db.exec('COMMIT');return result;
  }catch(e){try{this.db.exec('ROLLBACK')}catch{}throw e}
 }
 // Explicit physical maintenance, not a logical GC operation. SQLite owns
 // locking, journaling and crash recovery; no manual file replacement.
 compact(){
  const db=this.db,mode=db.prepare('PRAGMA journal_mode').get().journal_mode;
  if(mode!=='wal')throw Error('compaction requires a disk-backed WAL database');
  const sizes=()=>{
   const pageSize=db.prepare('PRAGMA page_size').get().page_size;
   const pages=db.prepare('PRAGMA page_count').get().page_count;
   const freePages=db.prepare('PRAGMA freelist_count').get().freelist_count;
   return {pageSize,pages,freePages,allocatedBytes:pages*pageSize,freePageBytes:freePages*pageSize};
  };
  const checkpoint=()=>db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
  const start=performance.now(),pre=checkpoint();
  if(pre.busy!==0)throw Error('compaction blocked by active SQLite reader/writer; retry when idle');
  const before=sizes();
  db.exec('VACUUM');
  const post=checkpoint(),after=sizes();
  return {before,after,reclaimedPageBytes:before.allocatedBytes-after.allocatedBytes,checkpointComplete:post.busy===0,checkpoint:{busy:post.busy,log:post.log,checkpointed:post.checkpointed},elapsedMs:performance.now()-start};
 }
 close(){this.db.close()}
}
