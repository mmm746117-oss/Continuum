import {createServer} from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import {nativePool} from './pool-native.mjs';
import {MAX_REMOTE_BYTES,MAX_HEADER,FRAME_TYPE,tokenValid,readBounded,readRequest,makeResponse} from './remote-protocol.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
/** Loopback service; deploy cross-device only behind a trusted TLS reverse proxy
 * or SSH tunnel. No arbitrary code, commands, files or storage access.
 */
export async function startRemoteWorker({token,port=0,maxBytes=256*1024,concurrency=4,deadlineMs=30000,maxConnections=concurrency*4+8}={}){
 check(tokenValid(token)&&Number.isSafeInteger(port)&&port>=0&&port<=65535&&Number.isSafeInteger(maxBytes)&&maxBytes>=1&&maxBytes<=MAX_REMOTE_BYTES&&Number.isSafeInteger(concurrency)&&concurrency>=1&&concurrency<=16&&Number.isSafeInteger(deadlineMs)&&deadlineMs>=1000&&deadlineMs<=120000&&Number.isSafeInteger(maxConnections)&&maxConnections>=concurrency&&maxConnections<=128,'invalid worker configuration');
 const pool=nativePool(concurrency),expected=Buffer.from('Bearer '+token),cap=2*maxBytes+MAX_HEADER+4;
 let active=0,completed=0,closed=false,timedOut=0,connections=0;const headerTimers=new Map();
 const server=createServer({requestTimeout:deadlineMs,headersTimeout:Math.min(deadlineMs,10000),maxHeaderSize:8192,connectionsCheckingInterval:1000},async(req,res)=>{
  clearTimeout(headerTimers.get(req.socket));headerTimers.delete(req.socket);
  const send=(status)=>{if(!res.destroyed&&!res.headersSent){res.writeHead(status,{'Content-Type':'text/plain','Connection':'close','Cache-Control':'no-store'});res.end('request rejected')}};
  if(req.method!=='POST'||req.url!=='/v1/kernel'){send(404);return}
  const auth=Buffer.from(typeof req.headers.authorization==='string'?req.headers.authorization:'');
  if(auth.length!==expected.length||!timingSafeEqual(auth,expected)){send(401);return}
  if(req.headers['content-type']!==FRAME_TYPE){send(415);return}
  const length=req.headers['content-length'];if(length!==undefined&&(!/^\d+$/.test(length)||Number(length)>cap)){send(413);return}
  if(closed||active>=concurrency){send(503);return}
  active++;
  const controller=new AbortController(),cancel=()=>controller.abort();
  const timer=setTimeout(()=>{timedOut++;cancel();req.destroy();res.destroy()},deadlineMs);timer.unref();
  res.once('close',cancel);
  try{
   const raw=await readBounded(req,cap),task=await readRequest(raw,maxBytes);
   if(controller.signal.aborted)throw Error('request cancelled');
   const output=await pool.run(task.name,task.params,task.inputs,task.bytes,controller.signal);
   const response=await makeResponse(task.id,output);
   if(!controller.signal.aborted&&!res.destroyed){res.writeHead(200,{'Content-Type':FRAME_TYPE,'Content-Length':response.length,'Cache-Control':'no-store','Connection':'close'});res.end(response);completed++}
  }catch{send(400)}finally{clearTimeout(timer);res.off('close',cancel);active--}
 });
 server.maxConnections=maxConnections;server.maxRequestsPerSocket=1;
 server.on('connection',socket=>{
  connections++;socket.setTimeout(deadlineMs,()=>socket.destroy());const timer=setTimeout(()=>{timedOut++;socket.destroy()},Math.min(deadlineMs,10000));timer.unref();headerTimers.set(socket,timer);
  socket.once('close',()=>{connections--;clearTimeout(headerTimers.get(socket));headerTimers.delete(socket)});
 });
 try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.off('error',reject);resolve()})})}
 catch(e){await pool.close();throw e}
 const url='http://127.0.0.1:'+server.address().port+'/v1/kernel';
 return {url,stats:()=>({active,completed,timedOut,connections,maxConnections,deadlineMs}),async close(){
  if(closed)return;closed=true;
  const stopping=new Promise(resolve=>server.close(resolve));server.closeAllConnections();await pool.close();await stopping;
 }};
}
