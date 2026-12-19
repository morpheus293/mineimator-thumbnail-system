import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {convertEpicFightMesh,carrier,rendererProfile,rendererSha256} from './mesh-convert.mjs';
import {digest} from './mesh-bundle.mjs';
import {getAsset,publishMeshAsset,registry} from './asset-registry.mjs';

const zipReader=fileURLToPath(new URL('./mesh-archive.ps1',import.meta.url));
const assetId=/^[a-z0-9][a-z0-9-]{0,62}$/;

function location(id,kind) {
  const match=/^([a-z0-9_-]+):([a-z0-9_./-]+)$/.exec(id??'');
  if(!match||match[2].split('/').some(part=>!part||part==='.'||part==='..'))
    throw Error('Invalid Minecraft resource ID '+id);
  const [,ns,name]=match;
  if(kind==='texture'&&(!name.startsWith('textures/')||!name.endsWith('.png')))
    throw Error('Expected an explicit item-skin PNG resource');
  return 'assets/'+ns+'/'+(kind==='binding'?'item_skins/'+name+'.json':
    kind==='mesh'?'animmodels/'+name+'.json':name);
}

function resource(jars,entry) {
  const matches=[];
  for(const jar of jars) {
    const raw=execFileSync('pwsh',['-NoProfile','-File',zipReader,'-Archive',jar.file],{
      input:JSON.stringify({entries:[entry]}),encoding:'utf8',maxBuffer:16*1024*1024,windowsHide:true
    });
    const data=JSON.parse(raw)[entry];
    if(data)matches.push({jar,bytes:Buffer.from(data,'base64')});
  }
  if(!matches.length)throw Error('Mod JAR resource not found: '+entry);
  const [{jar,bytes}]=matches;
  return {bytes,provenance:{entry,archiveSha256:jar.sha256,sha256:digest(bytes),
    shadowed:matches.slice(1).map(match=>match.jar.sha256)}};
}

const json=bytes=>JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));

export function importEpicFightAsset(spec,baseDirectory) {
  const {id,item,variant,jars:inputs,component,tags=[]}=spec;
  if(!assetId.test(id??'')||!['drawn','sheathed'].includes(variant)||
    !Array.isArray(inputs)||!inputs.length||inputs.length>8||
    !Array.isArray(tags)||!tags.every(t=>typeof t==='string')||
    (component!==undefined&&(component!=='blade'||variant!=='drawn'||item!=='efn:hf_murasama')))
    throw Error('Invalid Epic Fight mesh import recipe');
  const bindingPath=location(item,'binding');
  const jars=inputs.map(input=>{
    if(typeof input!=='string'||!input.toLowerCase().endsWith('.jar'))throw Error('Expected a local mod JAR path');
    const file=path.resolve(baseDirectory,input);
    if(fs.statSync(file).size>512*1024*1024)throw Error('Mod JAR exceeds import size limit');
    return {file,sha256:digest(fs.readFileSync(file))};
  });
  const binding=resource(jars,bindingPath);
  const itemSkin=json(binding.bytes);
  if(itemSkin.renderer!=='efn:mesh_item_murasama')throw Error('Unsupported Epic Fight item renderer '+itemSkin.renderer);
  const prefix=variant==='drawn'?'mesh1':'mesh2';
  const mesh=resource(jars,location(itemSkin[prefix+'_main'],'mesh'));
  const texture=resource(jars,location(itemSkin[prefix+'_texture'],'texture'));

  for(const jar of jars)if(digest(fs.readFileSync(jar.file))!==jar.sha256)throw Error('Mod JAR changed during mesh import');
  const provenance={item,variant,component,adapter:'nightfall-item-murasama-v1',writer:rendererProfile,
    binding:binding.provenance,mesh:mesh.provenance,texture:texture.provenance};
  const meshTags=[...new Set(['epic-fight','mesh',item,variant,...tags])];
  const existing=registry().assets[id];
  if(existing?.type==='mesh'&&JSON.stringify(existing.provenance)===JSON.stringify(provenance)&&
    JSON.stringify(existing.tags)===JSON.stringify(meshTags))return {...getAsset(id),cacheHit:true};
  const {bytes, ...geometry}=convertEpicFightMesh(json(mesh.bytes),component==='blade'?'blade-only':variant);
  const manifest={schema:1,renderer:rendererProfile,rendererSha256,variant,provenance,
    carrier:digest(carrier),cache:digest(bytes),texture:digest(texture.bytes),...geometry};
  const meta=Buffer.from(JSON.stringify(manifest));
  const filename='_mesh-'+digest(meta)+'.blocks';
  return publishMeshAsset({id,variant,tags:meshTags,provenance,
    names:{carrier:filename,cache:filename+'.meshcache',metadata:filename+'.json',texture:'_meshtex-'+manifest.texture+'.png'},
    contents:{carrier,cache:bytes,metadata:meta,texture:texture.bytes},bounds:geometry.bounds});
}

