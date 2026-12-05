import {DatabaseSync} from 'node:sqlite';
import {serialize,deserialize} from 'node:v8';
import {decision,transactionKeys,range} from './store.mjs';
export class SQLiteStore{
 static async open(path){return new SQLiteStore(path)}
 constructor(path){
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
 get(k){const row=this.select.get(k);return row?deserialize(row.v):null}
 async read(k){return this.get(k)}
 async readMany(keys){
  if(!Array.isArray(keys)||keys.length>512)throw Error('invalid read batch');
  this.db.exec('BEGIN');try{const values=new Map([...new Set(keys)].map(k=>[k,this.get(k)]));this.db.exec('COMMIT');return values}catch(e){try{this.db.exec('ROLLBACK')}catch{}throw e}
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
 close(){this.db.close()}
}
