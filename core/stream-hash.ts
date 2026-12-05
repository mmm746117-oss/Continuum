// Incremental SHA-256 for canonical byte streams. Fixed-size working buffers.
// Independent WebCrypto comparisons and standard known-answer vectors cover this implementation.
const K=new Uint32Array([
 0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
 0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
 0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
 0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
 0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
 0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
 0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
 0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
const rot=(x:number,n:number)=>(x>>>n)|(x<<(32-n));
export class StreamSHA256 {
 private h=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
 private w=new Uint32Array(64);private block=new Uint8Array(64);private used=0;private length=0;private final=false;
 private compress(src:Uint8Array,offset:number){
  const w=this.w,h=this.h;
  for(let i=0;i<16;i++){const j=offset+4*i;w[i]=(src[j]<<24)|(src[j+1]<<16)|(src[j+2]<<8)|src[j+3]}
  for(let i=16;i<64;i++){const x=w[i-15],y=w[i-2];w[i]=(w[i-16]+(rot(x,7)^rot(x,18)^(x>>>3))+w[i-7]+(rot(y,17)^rot(y,19)^(y>>>10)))>>>0}
  let [a,b,c,d,e,f,g,z]=h;
  for(let i=0;i<64;i++){
   const t1=(z+(rot(e,6)^rot(e,11)^rot(e,25))+((e&f)^(~e&g))+K[i]+w[i])>>>0;
   const t2=((rot(a,2)^rot(a,13)^rot(a,22))+((a&b)^(a&c)^(b&c)))>>>0;
   z=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;
  }
  h[0]=(h[0]+a)>>>0;h[1]=(h[1]+b)>>>0;h[2]=(h[2]+c)>>>0;h[3]=(h[3]+d)>>>0;
  h[4]=(h[4]+e)>>>0;h[5]=(h[5]+f)>>>0;h[6]=(h[6]+g)>>>0;h[7]=(h[7]+z)>>>0;
 }
 update(src:Uint8Array):this{
  if(this.final)throw Error('hash already finalized');
  if(!Number.isSafeInteger(this.length+src.length)||this.length+src.length>Math.floor(Number.MAX_SAFE_INTEGER/8))throw Error('stream too long');
  this.length+=src.length;let i=0;
  if(this.used){const n=Math.min(64-this.used,src.length);this.block.set(src.subarray(0,n),this.used);this.used+=n;i=n;if(this.used===64){this.compress(this.block,0);this.used=0}}
  while(i+64<=src.length){this.compress(src,i);i+=64}
  if(i<src.length){this.block.set(src.subarray(i),0);this.used=src.length-i}
  return this;
 }
 digestHex():string{
  if(this.final)throw Error('hash already finalized');this.final=true;
  const b=this.block;b[this.used++]=0x80;
  if(this.used>56){b.fill(0,this.used);this.compress(b,0);this.used=0}
  b.fill(0,this.used,56);new DataView(b.buffer).setBigUint64(56,BigInt(this.length)*8n,false);this.compress(b,0);
  return Array.from(this.h,x=>x.toString(16).padStart(8,'0')).join('');
 }
}
