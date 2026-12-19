import fs from 'node:fs';
import path from 'node:path';
import {readMeshBundle} from './mesh-bundle.mjs';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
const home=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const registryFile=path.join(home,'assets/registry.json');
export const assetHash=b=>crypto.createHash('sha256').update(b).digest('hex');
const hash=assetHash;
const read=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const save=(f,v)=>{fs.mkdirSync(path.dirname(f),{recursive:true});const tmp=f+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify(v,null,2));fs.renameSync(tmp,f);};
function updateRegistry(update){
 const lock=registryFile+'.lock';
 fs.mkdirSync(path.dirname(registryFile),{recursive:true});
 const deadline=Date.now()+10000;
 let handle;
 while(handle===undefined){
  try{handle=fs.openSync(lock,'wx');}
  catch(error){
   if(error.code!=='EEXIST')throw error;
   if(Date.now()>=deadline)throw Error('Asset registry is locked: '+lock);
   Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,40);
  }
 }
 try{const r=registry(),result=update(r);save(registryFile,r);return result;}
 finally{fs.closeSync(handle);fs.unlinkSync(lock);}
}
export function registry(){return fs.existsSync(registryFile)?read(registryFile):{schema:1,assets:{}};}
export function pngDimensions(bytes){if(bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||bytes.length<24)throw Error('Asset texture must be PNG');return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];}
const cacheDirectory=files=>path.join(home,'assets/cache',hash(JSON.stringify(files)));

export function cacheTexture(bytes,name){
 const dimensions=pngDimensions(bytes),sha256=hash(bytes);
 const directory=cacheDirectory({texture:{name,sha256}}),texture=path.join(directory,name);
 const cacheHit=fs.existsSync(texture)&&hash(fs.readFileSync(texture))===sha256;
 if(!cacheHit){
  fs.mkdirSync(directory,{recursive:true});
  const temp=texture+'.'+crypto.randomUUID()+'.tmp';
  try{fs.writeFileSync(temp,bytes);fs.renameSync(temp,texture);}finally{fs.rmSync(temp,{force:true});}
 }
 return {texture,dimensions,sha256,cacheHit};
}
export function registerAsset(spec){
 if(!/^[a-z0-9][a-z0-9/_.-]*$/.test(spec.id))throw Error('Invalid registry id');
 const texture=fs.readFileSync(spec.texture),dimensions=pngDimensions(texture),files={texture:{name:path.basename(spec.texture),sha256:hash(texture)}};
 let model;if(spec.model){model=read(spec.model);if(!Array.isArray(model.parts))throw Error('Expected validated native mimodel parts');files.model={name:path.basename(spec.model),sha256:hash(fs.readFileSync(spec.model))};if(path.basename(model.texture)!==files.texture.name)throw Error('Model texture name must match supplied texture filename');}
 const dir=cacheDirectory(files);fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,files.texture.name),texture);if(model)fs.copyFileSync(spec.model,path.join(dir,files.model.name));
 const entry={id:spec.id,type:model?'model':'texture',tags:spec.tags??[],provenance:spec.provenance??{texture:path.resolve(spec.texture),model:spec.model?path.resolve(spec.model):undefined},metadata:spec.metadata,calibration:spec.calibration,dimensions,files,directory:path.relative(home,dir).replaceAll('\\','/')};
 return updateRegistry(r=>{
  const old=r.assets[spec.id];if(!entry.calibration&&old?.files.model?.sha256===files.model?.sha256)entry.calibration=old?.calibration;
  r.assets[spec.id]=entry;return entry;
 });
}
export function publishMeshAsset({id,variant,tags,provenance,names,contents,bounds}){
 const files=Object.fromEntries(Object.entries(names).map(([key,name])=>[key,{name,sha256:hash(contents[key])}]));
 const directory=cacheDirectory(files);
 const cacheHit=fs.existsSync(directory);
 if(!cacheHit){
  fs.mkdirSync(path.dirname(directory),{recursive:true});
  const temporary=directory+'.'+crypto.randomUUID()+'.tmp';
  fs.mkdirSync(temporary);
  try{
   for(const [key,file] of Object.entries(files))fs.writeFileSync(path.join(temporary,file.name),contents[key],{flag:'wx'});
   readMeshBundle(temporary,names.carrier);
   try{fs.renameSync(temporary,directory);}
   catch(error){if(!fs.existsSync(directory))throw error;}
  }finally{fs.rmSync(temporary,{recursive:true,force:true});}
 }
 readMeshBundle(directory,names.carrier);
 const entry={id,type:'mesh',variant,tags,provenance,files,metadata:{bounds},
  dimensions:pngDimensions(contents.texture),directory:path.relative(home,directory).split(path.sep).join('/')};
 updateRegistry(r=>{
  const old=r.assets[id];
  if(old&&old.type!=='mesh')throw Error('Registry ID belongs to an existing non-mesh asset: '+id);
  r.assets[id]=entry;
 });
 return {...getAsset(id),cacheHit};
}
export function getAsset(id){const a=registry().assets[id];if(!a)throw Error('Asset not registered: '+id+'. Use assets-search, assets-vanilla, or assets-import; do not reconstruct it.');const directory=path.resolve(home,a.directory);for(const f of Object.values(a.files)){if(hash(fs.readFileSync(path.join(directory,f.name)))!==f.sha256)throw Error('Cached asset hash mismatch: '+id);}if(a.type==='mesh'){
 readMeshBundle(directory,a.files.carrier.name);
 const paths=Object.fromEntries(Object.entries(a.files).map(([key,file])=>[key==='metadata'?'meshMetadata':key,path.join(directory,file.name)]));
 return {...a,...paths,directory};
}return {...a,directory,texture:path.join(directory,a.files.texture.name),model:a.files.model?path.join(directory,a.files.model.name):undefined};}
export function searchAssets(query=''){const terms=query.toLowerCase().split(/\s+/).filter(Boolean);return Object.values(registry().assets).filter(a=>terms.every(t=>(a.id+' '+a.tags.join(' ')).toLowerCase().includes(t))).map(({id,type,tags,dimensions,calibration,metadata})=>({id,type,tags,dimensions,calibrated:!!calibration,forward:metadata?.forward}));}
export function importCatalog(file){const c=read(file);return Object.entries(c.assets).map(([id,a])=>registerAsset({id,texture:path.resolve(path.dirname(file),a.directory,a.texture),model:a.model?path.resolve(path.dirname(file),a.directory,a.model):undefined,metadata:a.metadata,calibration:a.calibration,tags:a.tags??['cached',a.type==='sprite'?'particle':'model']})).map(a=>a.id);}
export function retrieveVanilla(root,particle){
 if(!/^[a-z0-9_]+$/.test(particle))throw Error('Particle name must be an exact Minecraft basename');
 const relative='assets/minecraft/textures/particle/'+particle+'.png',direct=[path.join(root,relative),path.join(root,'minecraft/textures/particle',particle+'.png'),path.join(root,'textures/particle',particle+'.png')].find(f=>fs.existsSync(f));
 if(direct)return registerAsset({id:'minecraft/particle/'+particle,texture:direct,tags:['vanilla','minecraft','particle',particle],provenance:{source:path.resolve(direct),authentic:true}});
 if(/\.(zip|jar)$/i.test(root)&&fs.existsSync(root)){
  const out=path.join(home,'assets/cache/retrieved',particle+'.png');fs.mkdirSync(path.dirname(out),{recursive:true});
  const script=path.join(home,'scripts/retrieve-entry.ps1');execFileSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',script,'-Archive',path.resolve(root),'-Entry',relative,'-Output',out],{windowsHide:true});return registerAsset({id:'minecraft/particle/'+particle,texture:out,tags:['vanilla','minecraft','particle',particle],provenance:{archive:path.resolve(root),entry:relative,authentic:true}});
 }
 throw Error('Authentic particle not found in the explicit root/archive. Supply a registered Minecraft asset root; do not redraw '+particle+'.png.');
}



