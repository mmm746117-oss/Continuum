// Compact resident index for topological entry digests. No object/string per entry.
const HEX=Array.from({length:256},(_,i)=>i.toString(16).padStart(2,'0'));
export class DigestIndex{
 constructor(count){
  if(!Number.isSafeInteger(count)||count<1||count>100000)throw Error('invalid digest index capacity');
  this.data=new Uint8Array(count*32);this.count=count;this.length=0;
 }
 append(hex){
  if(typeof hex!=='string'||!/^[a-f0-9]{64}$/.test(hex)||this.length>=this.count)throw Error('invalid digest append');
  const offset=this.length*32;
  for(let j=0;j<32;j++)this.data[offset+j]=parseInt(hex.slice(j*2,j*2+2),16);
  this.length++;
 }
 get(i){
  if(!Number.isSafeInteger(i)||i<0||i>=this.length)throw Error('digest not committed');
  let hex='';const offset=i*32;for(let j=0;j<32;j++)hex+=HEX[this.data[offset+j]];
  return hex;
 }
 get byteLength(){return this.data.byteLength}
}
