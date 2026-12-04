import test from 'node:test';
import assert from 'node:assert/strict';
import {source,outputs,editOutputs,fixture,children,reduce,key,storageKey,affected,shape,hash} from '../dist/bench/terrain.js';
import {expected} from '../dist/bench/oracle.js';
const tiles=new Map();
function build(generation,coords){for(const c of coords){const inputs=new Map(children(c).map(k=>[key(k),tiles.get(storageKey(generation,k))]));tiles.set(storageKey(generation,c),reduce(c,inputs));}}
function verify(g){let bytes=0;for(const c of outputs){const got=tiles.get(storageKey(g,c));assert.deepEqual(got,expected(c.level,c.x,c.y,g===1),key(c));bytes+=got.length;}return bytes;}
test('deterministic fixture, six levels and independent byte-exact base',()=>{for(const c of source)tiles.set(storageKey(0,c),fixture(c,false));assert.equal(source.length,256);assert.equal(outputs.length,87);build(0,outputs);assert.equal(verify(0),5591040);assert.equal(source.reduce((n,c)=>n+fixture(c,false).length,0),8388608);});
test('single edited source tile changes exactly six output work keys, preserves base and oracle matches',()=>{const dirty=source.filter(affected);assert.equal(dirty.length,1);assert.equal(editOutputs.length,6);for(const c of dirty)tiles.set(storageKey(1,c),fixture(c,true));build(1,editOutputs);assert.equal(verify(1),5591040);assert.equal(verify(0),5591040);assert.equal(outputs.filter(c=>storageKey(0,c)!==storageKey(1,c)).length,6);});
test('sha256 detects byte flip',async()=>{const c=outputs[0],bytes=tiles.get(storageKey(0,c));const h=await hash(bytes),copy=bytes.slice();copy[0]^=1;assert.notEqual(await hash(copy),h);});
test('maximum per-unit reservation fits 8 MiB with fixed tile sizes',()=>{const bytes=c=>{const [w,h]=shape(c);return w*h*(c.level?4:2);};const max=Math.max(...outputs.map(c=>4*(children(c).reduce((n,k)=>n+bytes(k),0)+bytes(c))+4096));assert.equal(max,1314816);assert.ok(max<8*1048576);console.log('Calculated peak reservation:',max,'bytes (not observed browser memory)');});
