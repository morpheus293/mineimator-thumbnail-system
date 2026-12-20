import fs from 'node:fs';
import path from 'node:path';
import {sha256,parseJson} from './files.mjs';
import {rendererProfile,rendererSha256} from './renderer-config.mjs';

const keyPattern=/^[a-f0-9]{64}$/;
const carrierPattern=/^_mesh-([a-f0-9]{64})\.blocks$/;
export const isMeshCarrier=filename=>typeof filename==='string'&&path.basename(filename).startsWith('_mesh-');

function checkedFile(directory,name,hash) {
  const stat=fs.statSync(path.join(directory,name),{throwIfNoEntry:false});
  if(!stat?.isFile())throw Error('Missing mesh dependency '+name);
  if(stat.size>32*1024*1024)throw Error('Mesh dependency exceeds size limit '+name);
  const bytes=fs.readFileSync(path.join(directory,name));
  if(hash&&sha256(bytes)!==hash)throw Error('Mesh dependency hash mismatch '+name);
  return bytes;
}

export function readMeshBundle(directory,filename) {
  const match=carrierPattern.exec(filename);
  if(!match)throw Error('Invalid mesh carrier name '+filename);
  const metadata=filename+'.json';
  const manifest=parseJson(checkedFile(directory,metadata,match[1]));
  if(manifest.renderer!==rendererProfile||manifest.rendererSha256!==rendererSha256)
    throw Error('Unsupported mesh manifest renderer '+metadata);
  if(manifest.schema!==1||!Array.isArray(manifest.geometry)||!manifest.geometry.length||
    manifest.geometry.length>300000||!Array.isArray(manifest.landmarks)||manifest.landmarks.length!==6||
    ![manifest.texture,manifest.cache,manifest.carrier].every(hash=>typeof hash==='string'&&keyPattern.test(hash)))
    throw Error('Invalid mesh manifest '+metadata);
  const hashes={
    [filename]:manifest.carrier,[filename+'.meshcache']:manifest.cache,
    ['_meshtex-'+manifest.texture+'.png']:manifest.texture,[metadata]:match[1]
  };
  for(const [name,hash] of Object.entries(hashes))if(name!==metadata)checkedFile(directory,name,hash);
  return {manifest,hashes,filename,texture:'_meshtex-'+manifest.texture+'.png'};
}

export function projectMeshes(project,projectFile) {
  const bundles=new Map(), timelines=new Map();
  const resources=new Map(project.resources.map(r=>[r.id,r]));
  for(const r of project.resources) {
    if(!isMeshCarrier(r.filename))continue;
    if(r.type!=='scenery')throw Error('Mesh carrier must be a scenery resource');
    bundles.set(r.id,readMeshBundle(path.dirname(path.resolve(projectFile)),r.filename));
  }
  if(!bundles.size)return {timelines,hashes:{}};
  const templates=new Map(project.templates.map(t=>[t.id,t]));
  for(const t of project.timelines) {
    const template=templates.get(t.temp);
    const bundle=bundles.get(template?.scenery);
    if(!bundle)continue;
    const texture=resources.get(template.block?.tex);
    if(template.type!=='scenery'||t.type!=='scenery'||texture?.type!=='blocksheet'||texture.filename!==bundle.texture||
      ![undefined,'default'].includes(template.block?.tex_material)||
      ![undefined,'default'].includes(template.block?.tex_normal))
      throw Error('Invalid mesh timeline or texture binding '+t.id);
    timelines.set(t.id,bundle);
  }
  return {timelines,hashes:Object.assign({},...[...bundles.values()].map(bundle=>bundle.hashes))};
}

export function meshTemplate(id,filename,texture) {
  return {
    template:{id:'mesh_'+id,type:'scenery',name:id,scenery:'mesh_res_'+id,
      block:{tex:'mesh_tex_'+id,tex_material:'default',tex_normal:'default'}},
    resources:[
      {id:'mesh_res_'+id,type:'scenery',filename,scenery_tl_add:false,scenery_download_skins:false,
        scenery_palette:0,scenery_integrity:1,scenery_integrity_invert:false,randomize:false},
      {id:'mesh_tex_'+id,type:'blocksheet',filename:texture}
    ]
  };
}

export const meshTimelineSettings={backfaces:false,rot_point_custom:true,rot_point:[0,0,0]};

