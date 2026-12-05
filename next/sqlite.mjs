import {DatabaseSync} from 'node:sqlite';
import {serialize,deserialize} from 'node:v8';
import {decision} from './store.mjs';
export class SQLiteStore{
 static async open(path){return new SQLiteStore(path)}
 constructor(path){
  this.db=new DatabaseSync(path);
  try{
   this.db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY,v BLOB NOT NULL) WITHOUT ROWID;');
   this.select=this.db.prepare('SELECT v FROM kv WHERE k=?');
   this.write=this.db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
  }catch(e){this.db.close();throw e}
 }
 get(k){const row=this.select.get(k);return row?deserialize(row.v):null}
 async read(k){return this.get(k)}
 async atomic(keys,fn){
  keys=[...new Set(keys)];this.db.exec('BEGIN IMMEDIATE');
  try{
   const {writes,result}=decision(keys,new Map(keys.map(k=>[k,this.get(k)])),fn);
   for(const [k,v] of writes)this.write.run(k,serialize(v));
   this.db.exec('COMMIT');return result;
  }catch(e){try{this.db.exec('ROLLBACK')}catch{}throw e}
 }
 close(){this.db.close()}
}
