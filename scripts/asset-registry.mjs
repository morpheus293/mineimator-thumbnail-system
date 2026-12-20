import fs from 'node:fs';
import path from 'node:path';
import {readMeshBundle} from './mesh-bundle.mjs';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {sha256 as hash,fileSha256,parseJson,readJson as read,writeJson as save,writeAtomic,pngDimensions,runPowerShell} from './files.mjs';
import {localFilename,modelTextures} from './project-files.mjs';
const home=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const registryFile=path.join(home,'assets/registry.json');
export {sha256 as assetHash,pngDimensions} from './files.mjs';
const cacheRoot=path.join(home,'assets/cache');
export const catalogAssetDirectory=(file,directory)=>path.resolve(path.dirname(file),directory);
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
const cacheDirectory=files=>path.join(cacheRoot,hash(JSON.stringify(files)));

export function cacheTexture(bytes,name){
 const dimensions=pngDimensions(bytes),sha256=hash(bytes);
 const directory=cacheDirectory({texture:{name,sha256}}),texture=path.join(directory,name);
  const cacheHit=fs.existsSync(texture)&&fileSha256(texture)===sha256;
  if(!cacheHit)writeAtomic(texture,bytes);
 return {texture,dimensions,sha256,cacheHit};
}
export function registerAsset(spec){
 if(!/^[a-z0-9][a-z0-9/_.-]*$/.test(spec.id))throw Error('Invalid registry id');
  const texture=fs.readFileSync(spec.texture),dimensions=pngDimensions(texture);
  const names={texture:path.basename(spec.texture)},contents={texture};
  const modelBytes=spec.model&&fs.readFileSync(spec.model);
  const type=spec.type??(modelBytes?'model':'texture');
  if(!['model','sprite','texture'].includes(type)||(type==='model')!==!!modelBytes)throw Error('Invalid registered asset type '+type);
  if(modelBytes){
   const model=parseJson(modelBytes);
   if(!Array.isArray(model.parts))throw Error('Expected validated native mimodel parts');
   if(path.basename(model.texture)!==names.texture)throw Error('Model texture name must match supplied texture filename');
   names.model=path.basename(spec.model);
   contents.model=modelBytes;
   for(const name of modelTextures(model)){
    if(name===model.texture)continue;
    names[name]=name;
    contents[name]=fs.readFileSync(path.join(path.dirname(spec.model),name));
   }
  }
  const files=Object.fromEntries(Object.entries(names).map(([key,name])=>[key,{name,sha256:hash(contents[key])}]));
  const dir=cacheDirectory(files);
  for(const [key,file] of Object.entries(files))writeAtomic(path.join(dir,file.name),contents[key]);
  const entry={id:spec.id,type,tags:spec.tags??[],provenance:spec.provenance??{texture:path.resolve(spec.texture),model:spec.model?path.resolve(spec.model):undefined},metadata:spec.metadata,calibration:spec.calibration,dimensions,files,directory:path.relative(home,dir).replaceAll('\\','/')};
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
function cacheIssue(file,sha256){
 try{return fileSha256(file)===sha256?undefined:'corrupt';}
 catch(error){if(error.code==='ENOENT')return 'missing';throw error;}
}
export function assetCache(source){
 const result={directory:cacheRoot,hydrated:[],missing:[],corrupt:[]};
 if(source!==undefined&&!fs.statSync(source,{throwIfNoEntry:false})?.isDirectory())
  throw Error('Asset cache source directory not found: '+path.resolve(source));
 for(const asset of Object.values(registry().assets)){
  const directory=path.resolve(home,asset.directory),files=Object.values(asset.files);
  const pending=files.flatMap(file=>{
   const issue=cacheIssue(path.join(directory,file.name),file.sha256);
   return issue?[{file,issue}]:[];
  });
  if(!pending.length)continue;
  const key=path.relative(cacheRoot,directory);
  if(source&&/^[a-f0-9]{64}$/.test(key)){
   const bytes=files.map(file=>{
    try{return fs.readFileSync(path.join(source,key,localFilename(file.name)));}
    catch(error){if(error.code!=='ENOENT')throw error;}
   });
   if(bytes.every((buffer,i)=>buffer&&hash(buffer)===files[i].sha256)){
    for(const {file} of pending)writeAtomic(path.join(directory,file.name),bytes[files.indexOf(file)]);
    result.hydrated.push(asset.id);
    continue;
   }
  }
  for(const {file,issue} of pending)result[issue].push({id:asset.id,file:path.join(directory,file.name)});
 }
 return result;
}
export function getAsset(id){
 const {assets}=registry();
 if(!Object.hasOwn(assets,id))throw Error('Asset not registered: '+id+'. Use assets-search, assets-vanilla, or assets-import; do not reconstruct it.');
 const a=assets[id];
 const directory=path.resolve(home,a.directory);
 for(const f of Object.values(a.files)){
  const file=path.join(directory,f.name),issue=cacheIssue(file,f.sha256);
  if(issue)throw Error(`Cached asset ${issue}: ${id} (${file}). Use assets-cache [SOURCE_CACHE] or reimport the original asset.`);
 }
 if(a.type==='mesh'){
 readMeshBundle(directory,a.files.carrier.name);
 const paths=Object.fromEntries(Object.entries(a.files).map(([key,file])=>[key==='metadata'?'meshMetadata':key,path.join(directory,file.name)]));
 return {...a,...paths,directory};
}return {...a,directory,texture:path.join(directory,a.files.texture.name),model:a.files.model?path.join(directory,a.files.model.name):undefined};}
export function searchAssets(query=''){const terms=query.toLowerCase().split(/\s+/).filter(Boolean);return Object.values(registry().assets).filter(a=>terms.every(t=>(a.id+' '+a.tags.join(' ')).toLowerCase().includes(t))).map(({id,type,tags,dimensions,calibration,metadata})=>({id,type,tags,dimensions,calibrated:!!calibration,forward:metadata?.forward}));}
export function importCatalog(file){
 const c=read(file);
 return Object.entries(c.assets).map(([id,a])=>{
  const directory=catalogAssetDirectory(file,a.directory);
  return registerAsset({id,type:a.type,texture:path.resolve(directory,a.texture),
   model:a.model?path.resolve(directory,a.model):undefined,metadata:a.metadata,calibration:a.calibration,
   tags:a.tags??['cached',a.type==='sprite'?'particle':'model']}).id;
 });
}
export function retrieveVanilla(root,particle){
 if(!/^[a-z0-9_]+$/.test(particle))throw Error('Particle name must be an exact Minecraft basename');
 const relative='assets/minecraft/textures/particle/'+particle+'.png',direct=[path.join(root,relative),path.join(root,'minecraft/textures/particle',particle+'.png'),path.join(root,'textures/particle',particle+'.png')].find(f=>fs.existsSync(f));
 if(direct)return registerAsset({id:'minecraft/particle/'+particle,texture:direct,tags:['vanilla','minecraft','particle',particle],provenance:{source:path.resolve(direct),authentic:true}});
 if(/\.(zip|jar)$/i.test(root)&&fs.existsSync(root)){
   fs.mkdirSync(cacheRoot,{recursive:true});
   const stage=fs.mkdtempSync(path.join(cacheRoot,'retrieve-')),out=path.join(stage,particle+'.png');
   try{
    runPowerShell(path.join(home,'scripts/retrieve-entry.ps1'),['-Archive',path.resolve(root),'-Entry',relative,'-Output',out]);
    return registerAsset({id:'minecraft/particle/'+particle,texture:out,tags:['vanilla','minecraft','particle',particle],provenance:{archive:path.resolve(root),entry:relative,authentic:true}});
   }finally{fs.rmSync(stage,{recursive:true,force:true});}
 }
 throw Error('Authentic particle not found in the explicit root/archive. Supply a registered Minecraft asset root; do not redraw '+particle+'.png.');
}



