// Astra M0 dimensions/encoding, separate from the earlier provisional fixture.
// Seed, mixer, edit point and canonical stream encoding are local choices, documented in PROTOCOL_RECONCILIATION.
export const SIZE=2048,TILE=256,LEVELS=3,SEED=0x4d304d31,EDIT_X=777,EDIT_Y=1201;
export type Coord={level:number,x:number,y:number};
export const key=(c:Coord)=>`${c.level}/${c.x}/${c.y}`;
export function validateSize(n:number){if(!Number.isSafeInteger(n)||n<2048||n>16384||n%2048!==0||(n&(n-1))!==0)throw Error('unsupported dimensions; no padding');return n}
export function coords(level:number):Coord[]{if(!Number.isInteger(level)||level<0||level>LEVELS)throw Error('invalid level');const n=SIZE/(TILE*2**level);return Array.from({length:n*n},(_,i)=>({level,x:i%n,y:Math.floor(i/n)}))}
export const source=coords(0),outputs=Array.from({length:LEVELS},(_,i)=>coords(i+1)).flat();
export const affected=(c:Coord)=>c.x===Math.floor(EDIT_X/(TILE*2**c.level))&&c.y===Math.floor(EDIT_Y/(TILE*2**c.level));
export const editOutputs=outputs.filter(affected);
export function storageKey(g:number,c:Coord){return `${g===1&&affected(c)?1:0}:${key(c)}`}
export function sample(x:number,y:number,edit=false){
 if(edit&&x===EDIT_X&&y===EDIT_Y)return 0;
 let z=(SEED^Math.imul(x+1,0x9e3779b1)^Math.imul(y+1,0x85ebca6b))>>>0;
 z=Math.imul(z^(z>>>16),0x7feb352d)>>>0;
 z=Math.imul(z^(z>>>15),0x846ca68b)>>>0;
 z=(z^(z>>>16))>>>0;
 return 1024+z%58977;
}
export function fixture(c:Coord,edit=false){if(c.level!==0)throw Error('source only');const b=new Uint8Array(TILE*TILE*2),v=new DataView(b.buffer);for(let y=0;y<TILE;y++)for(let x=0;x<TILE;x++)v.setUint16((y*TILE+x)*2,sample(c.x*TILE+x,c.y*TILE+y,edit),true);return b}
export function children(c:Coord):Coord[]{if(c.level<1)throw Error('not derived');return Array.from({length:4},(_,i)=>({level:c.level-1,x:c.x*2+i%2,y:c.y*2+Math.floor(i/2)}))}
export const byteSize=(c:Coord)=>TILE*TILE*(c.level===0?2:4);
export function reduce(c:Coord,inputs:Map<string,Uint8Array>){
 const kids=children(c),views=kids.map(k=>{const a=inputs.get(key(k));if(!a||a.length!==byteSize(k))throw Error('invalid child '+key(k));return new DataView(a.buffer,a.byteOffset,a.byteLength)});
 const b=new Uint8Array(byteSize(c)),v=new DataView(b.buffer),stride=c.level===1?2:4;
 for(let y=0;y<TILE;y++)for(let x=0;x<TILE;x++){
  let min=65535,max=0;
  for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){
   const sx=2*x+dx,sy=2*y+dy,view=views[Math.floor(sy/TILE)*2+Math.floor(sx/TILE)],off=((sy%TILE)*TILE+sx%TILE)*stride;
   min=Math.min(min,view.getUint16(off,true));max=Math.max(max,view.getUint16(off+(stride===4?2:0),true));
  }
  v.setUint16((y*TILE+x)*4,min,true);v.setUint16((y*TILE+x)*4+2,max,true);
 }
 return b;
}
export async function hash(b:Uint8Array){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('')}
