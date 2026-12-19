import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {build as assemble} from './build-project.mjs';
import {getAsset,registry} from './asset-registry.mjs';
import {projectMeshes} from './mesh-bundle.mjs';
import {openNativeAssets} from './native-assets.mjs';
import {rendererConfig} from './renderer-config.mjs';
import {readScenerySources, scenerySourcePath} from './scenery.mjs';
import {queryEnvironment} from './environment.mjs';
import {scatterTemplates} from './environment-scene.mjs';
import {fileURLToPath} from 'node:url';
import {manifestWorldResource,refreshImportedWorlds,importedWorldKeys} from './imported-world.mjs';
import {assertPreflightFrame,requirePreflight} from './preflight.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const json=bytes=>JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
export const read=p=>json(fs.readFileSync(p));
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function write(p,v){fs.mkdirSync(path.dirname(path.resolve(p)),{recursive:true});const tmp=p+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify(v,null,2));fs.renameSync(tmp,p);}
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
 const textures=(spec.textures??[]).map(edit=>{const r=p.resources.find(r=>r.id===edit.resource);if(!r||!['model','texture'].includes(r.type))throw Error('Texture target must be a model or texture resource');const file=path.resolve(path.dirname(changes),edit.file),bytes=fs.readFileSync(file);if(bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Texture must be PNG');return {r,bytes,model:r.type==='model'?read(path.join(path.dirname(input),r.filename)):null};});
 validate(p);
 const preflight=spatial||spec.preflight!==undefined?requirePreflight(p,input,spec.preflight):undefined;
 const terrainCaches=refreshImportedWorlds(p,input);
 copyProjectDependencies(p,input,output,terrainCaches.map(cache=>cache.from));
 const dst=path.dirname(path.resolve(output));
 for(const {r,bytes,model} of textures){const name='texture-'+hash(bytes).slice(0,16)+'.png';fs.writeFileSync(path.join(dst,name),bytes);if(model){model.texture=name;const modelName='model-'+hash(JSON.stringify(model)).slice(0,16)+'.mimodel';write(path.join(dst,modelName),model);r.filename=modelName;}else r.filename=name;}
 write(output,p);return {project:path.resolve(output),...validate(p),preflight,terrainCaches};
}
export function copyProjectDependencies(p,input,output,obsoleteCaches=[]){
 const meshFiles=Object.keys(projectMeshes(p,input).hashes);
 const src=path.dirname(path.resolve(input)),dst=path.dirname(path.resolve(output));fs.mkdirSync(dst,{recursive:true});
 // Preserve legacy sibling assets and copy file-based scenery by its resource reference.
 if(src!==dst){
  const obsolete=new Set(obsoleteCaches.map(name=>name+'.meshcache'));
  const currentWorldCaches=new Set(p.resources.filter(r=>r.type==='fromworld').map(r=>r.filename+'.meshcache'));
  const dependencies=new Set(fs.readdirSync(src,{withFileTypes:true}).filter(entry=>entry.isFile()&&
   /\.(mimodel|png|meshcache|mimat|miparticles|mischematic)$/i.test(entry.name)&&
   !/^_mesh(?:-|tex-)/i.test(entry.name)&&
   !/^_scenery-.*\.meshcache$/i.test(entry.name)&&
   (!obsolete.has(entry.name)&&!/^Terrain-v2-[0-9a-f]+\.meshcache$/i.test(entry.name)
    ||currentWorldCaches.has(entry.name))).map(entry=>entry.name));
  for(const {type,filename} of p.resources){
   if(type!=='scenery'||typeof filename!=='string'||!filename||path.isAbsolute(filename))continue;
   const file=path.relative(src,path.resolve(src,filename));
   if(!file||file==='..'||file.startsWith('..'+path.sep)||path.isAbsolute(file))continue;
   if(fs.statSync(path.join(src,file),{throwIfNoEntry:false})?.isFile())dependencies.add(file);
   const cache=file+'.meshcache';
   if(fs.statSync(path.join(src,cache),{throwIfNoEntry:false})?.isFile())dependencies.add(cache);
  }
  for(const file of meshFiles)dependencies.add(file);
  for(const file of dependencies){
   const destination=path.join(dst,file);
   fs.mkdirSync(path.dirname(destination),{recursive:true});
   fs.copyFileSync(path.join(src,file),destination);
  }
 }
}
export function build(scene,catalog,output){
 const start=performance.now();
 if(output===undefined)[catalog,output]=[undefined,catalog];
 const sceneBytes=fs.readFileSync(scene),catalogBytes=catalog===undefined?undefined:fs.readFileSync(catalog);
 const c=catalogBytes?json(catalogBytes):{schema:1,assets:{}},s=json(sceneBytes);
 const inputs=[scene,...(catalog===undefined?[]:[catalog]),...fs.readdirSync(here).filter(f=>f.endsWith('.mjs')).map(f=>path.join(here,f))];
 if(s.calibrationFile)inputs.push(path.resolve(path.dirname(scene),s.calibrationFile));
 const registered=registry().assets;
 const registeredModels=[];
 for(const {asset:id} of [...(s.objects??[]),...scatterTemplates(s.environment)]){
  if(!id||Object.hasOwn(c.assets,id))continue;
  const type=registered[id]?.type;
  if(type!=='mesh'&&type!=='model')continue;
  const entry=getAsset(id);
  if(type==='mesh'){
   c.assets[id]={type,directory:entry.directory,files:entry.files,metadata:entry.metadata};
  }else{
   c.assets[id]={type,directory:entry.directory,model:entry.files.model.name,
    texture:entry.files.texture.name,metadata:entry.metadata};
   registeredModels.push([id,entry.metadata]);
  }
 }
 for(const a of Object.values(c.assets)){
  const names=a.type==='mesh'?Object.values(a.files).map(file=>file.name):[a.model,a.texture].filter(Boolean);
  for(const f of names)inputs.push(path.join(a.directory,f));
 }
 const worldResource=s.world?manifestWorldResource(s.world,scene):undefined;
 const manifestObjects=[...(s.objects??[]),...scatterTemplates(s.environment)];
 const scenerySources=readScenerySources(manifestObjects,path.dirname(path.resolve(scene)));
 const hasNative=Object.hasOwn(s,'environment')||manifestObjects.some(item=>Object.hasOwn(item,'native'));
 const native=hasNative||scenerySources.size?openNativeAssets():undefined;
 if(hasNative)inputs.push(path.join(here,'retrieve-entry.ps1'));
 const nativePack=native?.pack();
 const manifests=new Map([[scene,sceneBytes],...(catalogBytes?[[catalog,catalogBytes]]:[])]);
 const key=hash(JSON.stringify([inputs.map(p=>[path.resolve(p),hash(manifests.get(p)??fs.readFileSync(p))]),worldResource,nativePack,
  [...scenerySources].map(([filename,{sha256}])=>[filename,sha256]),...(registeredModels.length?[registeredModels]:[])]));
 const receipt=output+'.build.json',dir=path.dirname(path.resolve(output)),project=path.basename(output);
 if(fs.existsSync(receipt)){
  const old=read(receipt);
  if(old.key===key&&old.project===project&&old.files.every(([file,digest])=>{
   const local=path.join(dir,file);
   return fs.existsSync(local)&&hash(fs.readFileSync(local))===digest;
  }))return {...old.result,project:path.resolve(output),constructionMs:0,
   ...(old.result.environment&&{environmentMs:0}),cacheCheckMs:performance.now()-start,cacheHit:true};
 }
 const cacheCheckMs=performance.now()-start;
 const {project:built,constructionMs,environmentMs,...result}=assemble(scene,catalog,output,native,{scene:s,catalog:c,scenerySources,worldResource});
 const files=[project,...result.dependencies].map(file=>[file,hash(fs.readFileSync(path.join(dir,file)))]);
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
  if(!exe||hash(fs.readFileSync(exe))!=='a89337a500933d335d0ed9b245b7ddbcfc68e11ab79abd0b19e1608913704036')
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
 const b=fs.readFileSync(output);if(b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||b.readUInt32BE(16)!==p.project.video_width||b.readUInt32BE(20)!==p.project.video_height)throw Error('Export is not a PNG at the requested resolution');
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
 case 'assets-import-mesh':case 'revise':case 'orient':case 'place-camera':case 'blob':case 'texture':case 'particle':case 'assets-search':case 'assets-get':case 'assets-add':case 'assets-import':case 'assets-vanilla':case 'help':r=await (await import('./production.mjs')).command(cmd,a);break;
 default:throw Error('Usage: thumbnail.mjs help | doctor [PORT] | inspect PROJECT | patch PROJECT PATCH OUTPUT | build SCENE [CATALOG] OUTPUT | preset NAME INPUT OUTPUT | render PROJECT PNG [OPTIONS.json] | revise PROJECT SPEC OUTPUT [PNG]');}
 console.log(JSON.stringify({...r,elapsedMs:Math.round(performance.now()-start)}));}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(JSON.stringify({error:e.message,code:e.code,preflight:e.preflight}));process.exitCode=1;});


