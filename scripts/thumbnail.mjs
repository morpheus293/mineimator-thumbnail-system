import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {build as assemble} from './build-project.mjs';
import {catalogAssetDirectory,getAsset,registry} from './asset-registry.mjs';
import {projectMeshes} from './mesh-bundle.mjs';
import {openNativeAssets} from './native-assets.mjs';
import {rendererConfig,rendererSha256} from './renderer-config.mjs';
import {readScenerySources, scenerySourcePath} from './scenery.mjs';
import {queryEnvironment} from './environment.mjs';
import {scatterTemplates} from './environment-scene.mjs';
import {fileURLToPath} from 'node:url';
import {manifestWorldResource,refreshImportedWorlds,importedWorldKeys} from './imported-world.mjs';
import {assertPreflightFrame,requirePreflight} from './preflight.mjs';
import {expandRigs} from './scene-rig.mjs';
import {parseJson,readJson as read,writeJson as write,sha256 as hash,fileSha256,pngDimensions,writeAtomic} from './files.mjs';
import {copyProjectDependencies,modelTextures} from './project-files.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
export {read,copyProjectDependencies};
export function validate(p){
 if(p.format!==34)throw Error('Only verified format 34 is supported');
 const ids=new Map(p.timelines.map(t=>[t.id,t]));if(ids.size!==p.timelines.length)throw Error('Duplicate timeline ids');
 if(ids.has('root'))throw Error('root is the reserved native scene root, not a timeline id');
 for(const t of p.timelines){const seen=new Set([t.id]);let parent=t.parent;while(parent&&parent!=='root'){if(!ids.has(parent)||seen.has(parent))throw Error('Missing parent or hierarchy cycle: '+t.id);seen.add(parent);parent=ids.get(parent).parent;}}
 if(!ids.has(p.project.view_main_camera))throw Error('Missing render camera');
 return {objects:p.timelines.length,camera:p.project.view_main_camera,size:[p.project.video_width,p.project.video_height]};
}
export function inspect(file){const p=read(file);return {...validate(p),objects:p.timelines.filter(t=>t.type!=='bodypart').map(t=>({id:t.id,name:t.name,type:t.type,parent:t.parent,values:t.keyframes?.['0']})),resources:p.resources};}
export function patch(input,changes,output){
 const p=read(input);validate(p);const spec=read(changes);if(spec.schema!==1)throw Error('Patch requires schema:1');
 let spatial=Object.keys(spec.project??{}).some(key=>/^(view_|video_(width|height|keep_aspect_ratio)$)/.test(key))
  ||Object.keys(spec.background??{}).some(key=>key.startsWith('ground_'))
  ||Object.hasOwn(spec.render??{},'render_distance');
 for(const edit of spec.objects??[]){const t=p.timelines.find(t=>t.id===edit.id);if(!t)throw Error('Unknown timeline '+edit.id);
  if(edit.parent!==undefined){t.parent=edit.parent;t.scale_resize=false;}
  const frame=String(edit.frame??0);if(!/^\d+$/.test(frame))throw Error('Frame must be a nonnegative integer');
  if(edit.parent!==undefined||Object.keys(edit.values??{}).length){
   assertPreflightFrame(Number(frame));
   spatial=true;
  }
  for(const [key,value] of Object.entries(edit.values??{})){if(!/^[A-Z][A-Z0-9_]*$/.test(key)||!(typeof value==='string'||typeof value==='boolean'||Number.isFinite(value)))throw Error('Invalid value '+key);}
  t.keyframes??={};t.keyframes[frame]={...t.keyframes[frame],...edit.values};
  if(edit.castShadow!==undefined){if(typeof edit.castShadow!=='boolean')throw Error('castShadow must be boolean');for(const child of p.timelines.filter(c=>c.id===t.id||c.part_of===t.id))child.shadows=edit.castShadow;}
 }
 for(const section of ['project','background','render'])if(spec[section])Object.assign(p[section],spec[section]);
  const textures=(spec.textures??[]).map(edit=>{const r=p.resources.find(r=>r.id===edit.resource);if(!r||!['model','texture'].includes(r.type))throw Error('Texture target must be a model or texture resource');const file=path.resolve(path.dirname(changes),edit.file),bytes=fs.readFileSync(file);pngDimensions(bytes,'Texture must be PNG');return {r,bytes,model:r.type==='model'?read(path.join(path.dirname(input),r.filename)):null};});
 validate(p);
 const preflight=spatial||spec.preflight!==undefined?requirePreflight(p,input,spec.preflight):undefined;
 const terrainCaches=refreshImportedWorlds(p,input);
 const staged=new Map();
 for(const {r,bytes,model} of textures){
  const name='texture-'+hash(bytes).slice(0,16)+'.png';
  staged.set(name,bytes);
  if(model){
   model.texture=name;
   r.filename='model-'+hash(JSON.stringify(model)).slice(0,16)+'.mimodel';
   staged.set(r.filename,Buffer.from(JSON.stringify(model,null,2)));
  }else r.filename=name;
 }
 copyProjectDependencies(p,input,output,staged);
 const dst=path.dirname(path.resolve(output));
 for(const [name,bytes] of staged)writeAtomic(path.join(dst,name),bytes);
 write(output,p);return {project:path.resolve(output),...validate(p),preflight,terrainCaches};
}
export function build(scene,catalog,output){
 const start=performance.now();
 if(output===undefined)[catalog,output]=[undefined,catalog];
 const sceneBytes=fs.readFileSync(scene),s=parseJson(sceneBytes);
 const c=catalog===undefined?{schema:1,assets:{}}:read(catalog);
 if(c.schema!==1||!c.assets||typeof c.assets!=='object'||Array.isArray(c.assets))throw Error('Expected a valid asset catalog');
 const inputs=fs.readdirSync(here).filter(f=>f.endsWith('.mjs')).map(f=>path.join(here,f));
 if(s.calibrationFile)inputs.push(path.resolve(path.dirname(scene),s.calibrationFile));
 const registered=registry().assets;
 const manifestObjects=[...(s.objects??[]),...scatterTemplates(s.environment)];
 const rigObjects=expandRigs(s.firstPersonRigs??[]);
 const selected=[];
 for(const id of new Set([...manifestObjects,...rigObjects].map(item=>item.asset).filter(Boolean))){
  const type=registered[id]?.type;
  if(!Object.hasOwn(c.assets,id)&&['mesh','model','sprite'].includes(type)){
   const entry=getAsset(id);
   c.assets[id]={type,directory:entry.directory,metadata:entry.metadata,...(type==='mesh'?{files:entry.files}:
    {model:entry.files.model?.name,texture:entry.files.texture.name})};
  }
  if(!Object.hasOwn(c.assets,id))continue;
  const a=c.assets[id],directory=catalogAssetDirectory(catalog??scene,a.directory);
  selected.push([id,a]);
  const names=a.type==='mesh'?Object.values(a.files).map(file=>file.name):[a.model,a.texture].filter(Boolean);
  const filenames=new Set(names);
  if(a.type==='model')for(const texture of modelTextures(read(path.join(directory,a.model))))filenames.add(texture);
  for(const f of filenames)inputs.push(path.join(directory,f));
 }
 const worldResource=s.world?manifestWorldResource(s.world,scene):undefined;
 const scenerySources=readScenerySources(manifestObjects,path.dirname(path.resolve(scene)));
 const hasNative=Object.hasOwn(s,'environment')||manifestObjects.some(item=>Object.hasOwn(item,'native'));
 const native=hasNative||scenerySources.size?openNativeAssets():undefined;
 if(hasNative)inputs.push(path.join(here,'retrieve-entry.ps1'));
 const nativePack=native?.pack();
 const key=hash(JSON.stringify([path.resolve(scene),hash(sceneBytes),selected,
  inputs.map(p=>[path.resolve(p),fileSha256(p)]),worldResource,nativePack,
  [...scenerySources].map(([filename,{sha256}])=>[filename,sha256])]));
 const receipt=output+'.build.json',dir=path.dirname(path.resolve(output)),project=path.basename(output);
 if(fs.existsSync(receipt)){
  const old=read(receipt);
  if(old.key===key&&old.project===project&&old.files.every(([file,digest])=>{
   const local=path.join(dir,file);
   return fs.existsSync(local)&&fileSha256(local)===digest;
  }))return {...old.result,project:path.resolve(output),constructionMs:0,
   ...(old.result.environment&&{environmentMs:0}),cacheCheckMs:performance.now()-start,cacheHit:true};
 }
 const cacheCheckMs=performance.now()-start;
 const {project:built,constructionMs,environmentMs,...result}=assemble(scene,catalog,output,native,{scene:s,catalog:c,rigObjects,scenerySources,worldResource});
 const files=[project,...result.dependencies].map(file=>[file,fileSha256(path.join(dir,file))]);
 write(receipt,{key,project,files,nativePack,result});
 return {...result,project:built,constructionMs,...(result.environment&&{environmentMs}),cacheCheckMs,cacheHit:false};
}
export function rpc(cmd,args={},port=41234,timeout=3000){return new Promise((resolve,reject)=>{
 const socket=net.createConnection({host:'127.0.0.1',port});let buffer='',settled=false;const timer=setTimeout(()=>done(Error('Bridge timeout: '+cmd)),timeout);
 function done(err,value){if(settled)return;settled=true;clearTimeout(timer);socket.destroy();err?reject(err):resolve(value);}
 socket.on('error',e=>done(e));socket.on('connect',()=>socket.write(JSON.stringify({id:1,cmd,args})+'\n'));
 socket.on('data',chunk=>{buffer+=chunk;if(buffer.length>8*1024*1024)return done(Error('Oversized bridge response'));let end;while((end=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,end);buffer=buffer.slice(end+1);if(!line.trim())continue;try{const r=JSON.parse(line);if(r.id===1)done(r.ok?null:Error(r.error?.message??'Bridge failure'),r.result??{});}catch(e){done(e);}}});
 socket.on('end',()=>done(Error('Bridge disconnected')));
 });}
export async function ensureBridge(port=41234){
 const transient=e=>['ECONNREFUSED','ECONNRESET','EPIPE','disconnected'].includes(e.code);
 for(let i=0;i<5;i++){try{const status=await rpc('get_status',{},port);if(status.window_state!=='load_assets')return status;break;}catch(e){if(!transient(e))throw e;await new Promise(r=>setTimeout(r,400));}}
 const config=rendererConfig(),exe=config.exe;
 if(!exe||!fs.existsSync(exe))throw Error('No compiled bridge executable configured; see assets/bridge.json');
 const dataDir=config.dataDir??path.join(path.dirname(exe),'BridgeData');fs.mkdirSync(dataDir,{recursive:true});
 let connected=false;try{await rpc('get_status',{},port);connected=true;}catch(e){if(!transient(e))throw e;}
 if(!connected)spawn(exe,['--bridge','--background'],{cwd:path.dirname(exe),detached:true,stdio:'ignore',windowsHide:true,
  env:{...process.env,MINEIMATOR_BRIDGE_PORT:String(port),MINEIMATOR_BRIDGE_DATA_DIR:dataDir}}).unref();
 const deadline=Date.now()+120000;while(Date.now()<deadline){await new Promise(r=>setTimeout(r,500));try{const status=await rpc('get_status',{},port);if(status.window_state!=='load_assets')return status;}catch(e){if(!transient(e))throw e;}}
 throw Error('Compiled Mine-imator started but its bridge did not become ready');
}
export async function render(project,output,options={},checkedWorlds){
 const p=read(project);validate(p);
 const mesh=projectMeshes(p,project);
 if(Object.keys(mesh.hashes).length){
  const exe=rendererConfig().exe;
  if(!exe||fileSha256(exe)!==rendererSha256)
   throw Error('Meshcache renderer differs from the verified Extended executable');
 }
 const port=options.port??41234;
 if(!Number.isInteger(port)||port<1||port>65535||!Number.isInteger(options.frame??0)||(options.frame??0)<0)throw Error('Invalid port or frame');
 if(fs.existsSync(output)&&!options.overwrite)throw Error('Output exists; set overwrite:true explicitly');
 const terrainCaches=refreshImportedWorlds(p,project);
 if(checkedWorlds&&JSON.stringify(importedWorldKeys(p))!==JSON.stringify(checkedWorlds))
  throw Error('Anvil data changed since preflight. Run preflight again.');
 const renderProject=terrainCaches.length?path.join(path.dirname(path.resolve(project)),`.render-world-${crypto.randomUUID()}.miproject`):project;
 await ensureBridge(port);fs.mkdirSync(path.dirname(path.resolve(output)),{recursive:true});
 if(terrainCaches.length)write(renderProject,p);
 try{
 let start=performance.now();
 await rpc('project_open',{path:path.resolve(renderProject),discard:false},port,600000);
 const projectOpenMs=performance.now()-start;
 await rpc('set_frame',{frame:options.frame??0},port);
 start=performance.now();
 await rpc('export_image',{path:path.resolve(output),overwrite:!!options.overwrite,high_quality:options.high_quality!==false,include_hidden:false,remove_background:false},port,600000);
 const nativeRenderMs=performance.now()-start;
 const b=fs.readFileSync(output),message='Export is not a PNG at the requested resolution';
 const [width,height]=pngDimensions(b,message);
 if(width!==p.project.video_width||height!==p.project.video_height)throw Error(message);
 return {render:path.resolve(output),sha256:hash(b),bridgeCalls:4,projectOpenMs,nativeRenderMs,terrainCaches};
 }finally{
  if(terrainCaches.length)fs.rmSync(renderProject,{force:true});
 }
}
export function preset(name,input,output){const s=read(input);const presets=read(path.join(here,'../assets/compositions.json'));if(!presets[name])throw Error('Unknown preset: '+name);const p=presets[name];s.camera={...p.camera,...s.camera};s.size??=[1920,1080];s.objects??=[];
 if(p.slots)for(let i=0;i<s.objects.length;i++){const slot=p.slots[i];if(slot&&!Object.hasOwn(s.objects[i],'corner')&&!Object.hasOwn(s.objects[i],'ground'))s.objects[i]={...slot,...s.objects[i]};}
 if(name==='first-person'){if(!s.firstPersonRigs?.length)throw Error('First-person preset requires firstPersonRigs; use foreground.example.json');for(const rig of s.firstPersonRigs)rig.position??=[25,-18,28];}
 // Preserve manifest-relative files when writing elsewhere.
 if(s.world?.region)s.world.region=path.resolve(path.dirname(input),s.world.region);
 if(s.calibrationFile)s.calibrationFile=path.resolve(path.dirname(input),s.calibrationFile);
 for(const item of [...s.objects,...scatterTemplates(s.environment)])if(Object.hasOwn(item,'scenery'))item.scenery.file=scenerySourcePath(item.scenery,path.dirname(input));
 write(output,s);return {scene:path.resolve(output),preset:name};}
async function main(){const [cmd,...a]=process.argv.slice(2),start=performance.now();let r;
 switch(cmd){case 'doctor':try{r={node:process.version,bridge:true,status:await ensureBridge(Number(a[0]??41234))};}catch(e){r={node:process.version,bridge:false,reason:e.code??e.message,renderFallback:'Stock Mine-imator: open generated project, Render > Render image'};}break;
 case 'inspect':r=inspect(a[0]);break;case 'patch':r=patch(...a);break;case 'build':r=build(...a);break;case 'preset':r=preset(...a);break;case 'render':r=await (await import('./production.mjs')).command('render-production',a);break;
 case 'screen-query':case 'spatial-query':case 'preflight':{
  if(a.length!==2)throw Error('Usage: thumbnail.mjs '+cmd+' INPUT REQUEST.json');
  const input=read(a[0]);if(input.format!==undefined)validate(input);
  r=cmd==='spatial-query'
   ?(await import('./spatial.mjs')).querySpatial(input,a[0],read(a[1]))
   :cmd==='screen-query'?(await import('./preflight.mjs')).screenQuery(input,read(a[1]))
   :(await import('./preflight.mjs')).preflight(input,a[0],read(a[1]));
  break;}
 case 'terrain-query':
  if(a.length!==2)throw Error('Usage: thumbnail.mjs terrain-query SCENE.json QUERIES.json');
  r=queryEnvironment(read(a[0]).environment,read(a[1]));break;
 case 'assets-import-mesh':case 'revise':case 'orient':case 'place-camera':case 'blob':case 'texture':case 'particle':case 'assets-search':case 'assets-get':case 'assets-add':case 'assets-import':case 'assets-cache':case 'assets-vanilla':case 'help':r=await (await import('./production.mjs')).command(cmd,a);break;
 default:throw Error('Usage: thumbnail.mjs help | doctor [PORT] | inspect PROJECT | patch PROJECT PATCH OUTPUT | build SCENE [CATALOG] OUTPUT | preset NAME INPUT OUTPUT | render PROJECT PNG [OPTIONS.json] | revise PROJECT SPEC OUTPUT [PNG]');}
 console.log(JSON.stringify({...r,elapsedMs:Math.round(performance.now()-start)}));}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(JSON.stringify({error:e.message,code:e.code,preflight:e.preflight}));process.exitCode=1;});


