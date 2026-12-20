import fs from 'node:fs';
import path from 'node:path';
import {parseJson,readJson} from './files.mjs';
import {projectMeshes} from './mesh-bundle.mjs';

export function localFilename(name){
  const file=path.posix.normalize(name.replaceAll('\\','/'));
  if(file==='.'||file==='..'||file.startsWith('../')||path.posix.isAbsolute(file)||/^[a-z]:/i.test(file))
    throw Error('Project dependency must be relative to its directory: '+name);
  return file;
}

// Native .mimodel texture loaders resolve these names from the project load folder.
export function modelTextures(model){
  const names=new Set();
  function visit(node){
    for(const name of [node.texture,node.texture_material,node.texture_normal]){
      if(typeof name==='string'&&/\.(png|jpe?g)$/i.test(name))names.add(localFilename(name));
    }
    for(const child of [...(node.parts??[]),...(node.shapes??[])])visit(child);
  }
  visit(model);
  return names;
}

export function copyProjectDependencies(project,input,output,staged=new Map()){
  const src=path.dirname(path.resolve(input)),dst=path.dirname(path.resolve(output));
  const dependencies=new Set(Object.keys(projectMeshes(project,input).hashes));
  function add(name,optional=false){
    const file=localFilename(name);
    if(!staged.has(file)&&!fs.statSync(path.join(src,file),{throwIfNoEntry:false})?.isFile()){
      if(optional)return;
      throw Error('Missing project dependency: '+path.join(src,file));
    }
    dependencies.add(file);
    return file;
  }
  for(const {type,filename} of project.resources){
    if(typeof filename!=='string'||!filename)continue;
    if(type!=='fromworld'){
      const file=add(filename);
      if(type==='model'&&/\.mimodel$/i.test(file)){
        const model=staged.get(file);
        for(const texture of modelTextures(Buffer.isBuffer(model)?parseJson(model):readJson(model??path.join(src,file))))add(texture);
      }
    }
    if(type==='scenery'||type==='fromworld')add(filename+'.meshcache',true);
  }
  fs.mkdirSync(dst,{recursive:true});
  if(src===dst)return;
  for(const file of dependencies){
    if(staged.has(file))continue;
    const destination=path.join(dst,file);
    fs.mkdirSync(path.dirname(destination),{recursive:true});
    fs.copyFileSync(path.join(src,file),destination);
  }
}
