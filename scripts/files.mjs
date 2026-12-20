import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';

export const parseJson=bytes=>JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
export const readJson=file=>parseJson(fs.readFileSync(file));
export const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
export const fileSha256=file=>sha256(fs.readFileSync(file));

export function writeAtomic(file,bytes){
  fs.mkdirSync(path.dirname(path.resolve(file)),{recursive:true});
  const temporary=file+'.'+randomUUID()+'.tmp';
  try{
    fs.writeFileSync(temporary,bytes,{flag:'wx'});
    fs.renameSync(temporary,file);
  }finally{fs.rmSync(temporary,{force:true});}
}
export const writeJson=(file,value)=>writeAtomic(file,JSON.stringify(value,null,2));

export function pngDimensions(bytes,message='Asset texture must be PNG'){
  if(bytes.length<24||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error(message);
  return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
}

export function runPowerShell(script,args,options){
  return execFileSync('pwsh',['-NoProfile','-ExecutionPolicy','Bypass','-File',script,...args],
    {windowsHide:true,...options});
}
