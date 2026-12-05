import {GC_KEY,requireWritable} from './store.mjs';
// Warm verification is read-only: an unchanged root with no pending writer
// needs no new epoch. A concurrent writer still changes the epoch and the
// engine's final root/epoch check rejects the stale result. GC retains roots.
export async function claimBuild(store,key,identity,state){
 const snapshot=await store.readMany([key,GC_KEY]),s=state(snapshot.get(key));
 if(snapshot.get(GC_KEY)?.active)throw Error('cache maintenance active; resume garbage collection first');
 if(!s.pending&&s.root?.identity===identity)return {state:s,readOnly:true};
 const claimed=await store.atomic([key,GC_KEY],t=>{
  requireWritable(t);const live=state(t.get(key));
  if(live.pending&&live.pending.identity!==identity)throw Error('different pending plan; discard explicitly');
  if(!live.pending&&live.root?.identity===identity)return live;
  if(live.epoch>=Number.MAX_SAFE_INTEGER)throw Error('epoch exhausted');
  const next={...live,epoch:live.epoch+1,pending:live.pending??{identity,generation:crypto.randomUUID(),committed:0}};
  t.put(key,next);return next;
 });
 return {state:claimed,readOnly:!claimed.pending};
}
