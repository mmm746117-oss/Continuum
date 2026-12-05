// Synthetic, copyright-free audio fixture: valid little-endian PCM WAV files.
const enc=new TextEncoder();
export function wav(i){
 const samples=4096,b=new Uint8Array(44+samples*2),d=new DataView(b.buffer);
 const tag=(offset,name)=>b.set(enc.encode(name),offset);
 tag(0,'RIFF');d.setUint32(4,b.length-8,true);tag(8,'WAVE');tag(12,'fmt ');d.setUint32(16,16,true);
 d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,8000,true);d.setUint32(28,16000,true);
 d.setUint16(32,2,true);d.setUint16(34,16,true);tag(36,'data');d.setUint32(40,samples*2,true);
 for(let j=0;j<samples;j++)d.setInt16(44+2*j,((j*(i+3)*17+i*101)%65536)-32768,true);
 return b;
}
export function assets(edited=false){
 const files=[{path:'manifest.json',blob:new Blob(['{"format":"audio-fixture-v1","tracks":100}'])},{path:'empty.txt',blob:new Blob([])}];
 for(let i=0;i<100;i++){
  const id=String(i).padStart(3,'0');
  files.push({path:'audio/track-'+id+'.wav',blob:new Blob([wav(i)])});
  files.push({path:'lyrics/track-'+id+'.lrc',blob:new Blob(['[00:00.00] Track '+id+' '+(edited&&i===42?'B':'A')+'\n'])});
 }
 return files;
}
