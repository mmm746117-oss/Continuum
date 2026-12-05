import {kernel} from './operators.mjs';
export function handle(message,send){
 const {id,name,params,inputs,bytes}=message;
 try{
  if(!Number.isSafeInteger(id)||!Number.isSafeInteger(bytes)||bytes<1||bytes>64*1048576)throw Error('invalid worker request');
  const output=new Uint8Array(bytes);kernel(name,params,inputs,output);
  send({id,output},[output.buffer]);
 }catch(e){send({id,error:String(e)},[])}
}
