import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import * as t from '../dist/bench/protocol-terrain.js';
const oracle=JSON.parse(await readFile(new URL('../bench/results/protocol-oracle.json',import.meta.url),'utf8'));
test('protocol fixture, source bytes and independent golden source hashes',async()=>{
 assert.equal(t.SIZE,2048);assert.equal(t.TILE,256);assert.equal(t.LEVELS,3);assert.equal(t.source.length,64);assert.equal(t.outputs.length,21);
 assert.equal(t.source.length*t.byteSize(t.source[0]),8388608);
 assert.equal(t.SEED,oracle.seed);
 assert.throws(()=>t.validateSize(2049),/no padding/);
 for(const c of t.source){const expected=oracle.sourceTiles.find(x=>x.key===t.key(c));assert.equal(await t.hash(t.fixture(c)),expected.sha256,t.key(c))}
});
test('both generations match 21 independent output hashes and canonical stream digest',async()=>{
 const tiles=new Map();
 for(const c of t.source)tiles.set(t.storageKey(0,c),t.fixture(c));
 function build(g,work){for(const c of work)tiles.set(t.storageKey(g,c),t.reduce(c,new Map(t.children(c).map(k=>[t.key(k),tiles.get(t.storageKey(g,k))]))))}
 async function verify(g){
  const header=Buffer.alloc(20);header.write('CTM0U16',0);header.writeUInt32LE(t.SIZE,8);header.writeUInt32LE(t.TILE,12);header.writeUInt32LE(t.LEVELS,16);
  const digest=createHash('sha256').update(header);let bytes=0;
  for(const c of t.outputs){const b=tiles.get(t.storageKey(g,c)),ref=oracle.generations[g].tiles.find(x=>x.key===t.key(c));assert.equal(b.length,ref.bytes);assert.equal(await t.hash(b),ref.sha256,t.key(c));digest.update(b);bytes+=b.length}
  assert.equal(bytes,5505024);assert.equal(digest.digest('hex'),oracle.generations[g].streamSha256);
 }
 build(0,t.outputs);await verify(0);
 const edited=t.source.filter(t.affected);assert.equal(edited.length,1);assert.equal(t.editOutputs.length,3);
 tiles.set(t.storageKey(1,edited[0]),t.fixture(edited[0],true));
 build(1,t.editOutputs);await verify(1);await verify(0);
 assert.deepEqual(t.editOutputs.map(t.key),oracle.changed);
});
test('uint16 edge cases, invalid child size and cooperative minimum reservation',()=>{
 const c=t.outputs[0],kids=t.children(c);
 const inputs=new Map(kids.map(k=>[t.key(k),new Uint8Array(t.byteSize(k))]));
 for(const a of inputs.values())a.fill(255);
 const first=inputs.get(t.key(kids[0]));first[0]=0;first[1]=0;
 const b=t.reduce(c,inputs),view=new DataView(b.buffer);
 assert.equal(view.getUint16(0,true),0);assert.equal(view.getUint16(2,true),65535);
 assert.equal(view.getUint16(4,true),65535);
 inputs.set(t.key(kids[0]),new Uint8Array(3));assert.throws(()=>t.reduce(c,inputs),/invalid child/);
 const max=Math.max(...t.outputs.map(c=>4*(t.children(c).reduce((n,k)=>n+t.byteSize(k),0)+t.byteSize(c))+4096));
 assert.equal(max,5246976);assert.ok(max<8*1048576);
});
