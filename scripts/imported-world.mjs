import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {sha256} from './files.mjs';
import {fileAxes} from './math.mjs';

function fileDigest(filename){
  const file=fs.openSync(filename,'r');
  try{
    const before=fs.fstatSync(file), buffer=Buffer.allocUnsafe(1024*1024);
    const hash=createHash('sha256');
    let count;
    while((count=fs.readSync(file,buffer,0,buffer.length,null))>0)hash.update(buffer.subarray(0,count));
    const after=fs.fstatSync(file);
    if(before.size!==after.size || before.mtimeMs!==after.mtimeMs || before.ctimeMs!==after.ctimeMs)
      throw Error('Anvil data changed while checking '+filename);
    return hash.digest('hex');
  }finally{fs.closeSync(file);}
}

// Format 34 serializes Minecraft XYZ in X,Z,Y order.
export {fileAxes as filePoint} from './math.mjs';

export function importedWorldName(resource,project){
  const {world_box_start:from,world_box_end:to,world_regions_dir:source}=resource;
  if(!Array.isArray(from)||!Array.isArray(to)||from.length!==3||to.length!==3||
    ![...from,...to].every(Number.isSafeInteger)||from.some((x,i)=>to[i]<=x||to[i]-x>1024))
    throw Error('World bounds must be increasing integer coordinates, at most 1024 blocks per axis.');
  if(typeof source!=='string'||!source)throw Error('Imported world needs an Anvil region directory');
  const region=path.resolve(path.dirname(path.resolve(project)),source);
  const files=[];
  for(let x=Math.floor(from[0]/512);x<=Math.floor((to[0]-1)/512);x++){
    for(let z=Math.floor(from[1]/512);z<=Math.floor((to[1]-1)/512);z++){
      const name=`r.${x}.${z}.mca`, filename=path.join(region,name);
      const info=fs.statSync(filename,{throwIfNoEntry:false});
      if(info?.isFile()&&info.size>8192)files.push([name,fileDigest(filename)]);
    }
  }
  if(!files.length)throw Error('No Anvil region data intersects the selected world bounds in '+region);
  for(const name of fs.readdirSync(region).sort()){
    const external=name.match(/^c\.(-?\d+)\.(-?\d+)\.mcc$/);
    if(!external)continue;
    const [,x,z]=external.map(Number);
    if(x>=Math.floor(from[0]/16)&&x<=Math.floor((to[0]-1)/16)&&
       z>=Math.floor(from[1]/16)&&z<=Math.floor((to[1]-1)/16))
      files.push([name,fileDigest(path.join(region,name))]);
  }
  const signature=[from,to,resource.world_filter_mode??0,resource.world_filter_array??[],files];
  return 'Terrain-v2-'+sha256(JSON.stringify(signature)).slice(0,24);
}

export function manifestWorldResource(world,manifest){
  const region=path.resolve(path.dirname(path.resolve(manifest)),world.region);
  const resource={
    id:'res_world',type:'fromworld',world_regions_dir:region.replaceAll('\\','/'),
    world_box_start:fileAxes(world.from),world_box_end:fileAxes(world.to),
    world_filter_mode:0,world_filter_array:[],scenery_tl_add:false,scenery_download_skins:false
  };
  return {...resource,filename:importedWorldName(resource,manifest)};
}

export function refreshImportedWorlds(project,filename){
  const changes=[];
  for(const resource of project.resources??[]){
    if(resource.type!=='fromworld')continue;
    const next=importedWorldName(resource,filename);
    if(resource.filename!==next){
      changes.push({id:resource.id,from:resource.filename,to:next});
      resource.filename=next;
    }
    resource.world_regions_dir=path.resolve(path.dirname(path.resolve(filename)),resource.world_regions_dir).replaceAll('\\','/');
  }
  return changes;
}

export function importedWorldKeys(project){
  return (project.resources??[]).filter(r=>r.type==='fromworld').map(r=>[r.id,r.filename]);
}
