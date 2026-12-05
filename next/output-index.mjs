// Immutable, bounded output index pages. The header commits to their ordered hash chain.
const SIZE=128,HASH=/^[a-f0-9]{64}$/;
const check=(v,m)=>{if(!v)throw Error(m)};
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export const pageKey=(g,i)=>'out:'+g+':'+i;
export async function makeIndex(outputs,hash){
 const pages=[];let next=null;
 for(let end=outputs.length;end>0;){
  const i=Math.floor((end-1)/SIZE),start=i*SIZE,indices=outputs.slice(start,end);
  const page={indices,next},digest=await hash(['output-page-v1',i,indices,next]);
  pages.push({i,page});next=digest;end=start;
 }
 return {pages:pages.reverse(),header:{outputCount:outputs.length,outputPages:pages.length,outputHash:next}};
}
export async function* outputIndices(store,g,h,hash){
 check(integer(h.count,1,1000000),'invalid header node count');
 // Backwards read compatibility only. Old clients must not open newer stores.
 if(Array.isArray(h.outputs)){
  check(integer(h.outputs.length,1,h.count),'invalid legacy outputs');
  for(const i of h.outputs){check(integer(i,0,h.count-1),'invalid output index');yield i}
  return;
 }
 check(integer(h.outputCount,1,h.count)&&h.outputPages===Math.ceil(h.outputCount/SIZE)&&HASH.test(h.outputHash),'invalid output header');
 let expected=h.outputHash,remaining=h.outputCount;
 for(let i=0;i<h.outputPages;i++){
  const page=await store.read(pageKey(g,i));
  check(page&&Array.isArray(page.indices)&&page.indices.length===Math.min(SIZE,remaining)&&page.indices.every(j=>integer(j,0,h.count-1))&&(page.next===null||HASH.test(page.next)),'invalid output page');
  check(await hash(['output-page-v1',i,page.indices,page.next])===expected,'output page integrity failure');
  remaining-=page.indices.length;expected=page.next;
  for(const j of page.indices)yield j;
 }
 check(remaining===0&&expected===null,'invalid output index end');
}
