import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {read,validate,copyProjectDependencies,render} from './thumbnail.mjs';
import {vector,scaledAnchor,rotationMatrix,aimRotation} from './scene-rig.mjs';
import {blobShadow} from './blob-shadow.mjs';
import {particle} from './particle.mjs';
import {getAsset,registerAsset,searchAssets,importCatalog,retrieveVanilla} from './asset-registry.mjs';
import {getNativeAssets,openNativeAssets} from './native-assets.mjs';
import {sceneryFormats} from './scenery.mjs';
import {projectMeshes} from './mesh-bundle.mjs';
import {assertPreflightFrame,requirePreflight} from './preflight.mjs';
import {refreshImportedWorlds,importedWorldKeys} from './imported-world.mjs';
import {editModelPose} from './model-pose.mjs';
import {replaceItemModel} from './replace-model.mjs';
import {apply,sceneTransforms} from './native-transform.mjs';
const home=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'), axes=['X','Y','Z'];
const plus=(a,b)=>a.map((v,i)=>v+b[i]),minus=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),unit=a=>{let n=Math.hypot(...a);if(n<1e-9)throw Error('Zero direction');return a.map(x=>x/n);};
const save=(f,v)=>{fs.mkdirSync(path.dirname(path.resolve(f)),{recursive:true});const tmp=f+'.tmp';fs.writeFileSync(tmp,JSON.stringify(v,null,2));fs.renameSync(tmp,f);};
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
function validateSpec(spec){
 const allowed={poseModel:['calibration','center','height','inclination','frontTilt','twist','rotation','expect'],replaceItemModel:['model','source','target','landmarkTolerancePx'],particle:['block','position','count','size','radius'],orientWeapon:['asset','calibration','rotation','rotationDelta','viewAim','target','targetAnchor','forward','up','gripObject','handAnchor','gripWorld','gripCamera'],placeCamera:['position','rotation','anchor'],blobShadow:['shadow','position','groundZ','radius','opacity','bias','heading','castShadow'],texture:['resource','asset'],transform:['position','rotation','scale'],castShadow:['enabled']};
 for(const key of Object.keys(spec))if(!['schema','operations','size','render','overwriteProject','preflight'].includes(key))throw Error('Unknown revision field '+key);
 if(spec.schema!==1||!Array.isArray(spec.operations))throw Error('Revision needs schema:1 and operations array');
 for(const op of spec.operations){if(!allowed[op.op])throw Error('Unknown operation '+op.op);for(const key of Object.keys(op))if(!['op','id',...allowed[op.op]].includes(key))throw Error('Unknown '+op.op+' field '+key);if(op.op!=='texture'&&!op.id)throw Error(op.op+' needs id');
  if(op.op==='orientWeapon'){if(['gripObject','gripWorld','gripCamera'].filter(x=>op[x]!==undefined).length>1)throw Error('Choose only one grip destination');const modes=['rotation','rotationDelta','viewAim','target','forward'].filter(x=>op[x]!==undefined);if(modes.length!==1)throw Error('orientWeapon needs exactly one rotation, rotationDelta, viewAim, target, or forward');if(op.viewAim){for(const key of Object.keys(op.viewAim))if(!['side','slopeDegrees','depthRatio'].includes(key))throw Error('Unknown viewAim field '+key);if(op.viewAim.side&&!['left','right'].includes(op.viewAim.side))throw Error('viewAim side must be left or right');}}
 }
}
function finite(n,label){if(!Number.isFinite(n))throw Error(label+' must be finite');return n;}
function values(t){return {...t.default_values,...t.keyframes?.['0']};}
const take=(t,p,d)=>axes.map(a=>values(t)[p+'_'+a]??d);
function set(t,p,v){vector(v,p);t.keyframes??={};t.keyframes['0']??={};axes.forEach((a,i)=>t.keyframes['0'][p+'_'+a]=v[i]);}
function object(p,id){const t=p.timelines.find(t=>t.id===id);if(!t)throw Error('Unknown object '+id+'; run inspect once');return t;}
function parent(p,t){return t.parent&&t.parent!=='root'?object(p,t.parent):null;}
function transform(p,t,point,direction=false){let v=scaledAnchor(point,take(t,'SCA',1),take(t,'ROT',0));if(!direction)v=plus(v,take(t,'POS',0));const par=parent(p,t);if(par){for(const key of ['position','rotation','scale'])if(t.inherit?.[key]===false||t['inherit_'+key]===false)throw Error('World anchor requires normal transform inheritance on '+t.id);return transform(p,par,v,direction);}return v;}
function inverseLocal(t,v,direction=false){if(!direction)v=minus(v,take(t,'POS',0));const r=rotationMatrix(take(t,'ROT',0)),s=take(t,'SCA',1);if(s.some(x=>Math.abs(x)<1e-9))throw Error('Zero scale in anchor chain');return axes.map((_,i)=>dot(r.map(row=>row[i]),v)/s[i]);}
function inverse(p,t,v,direction=false){const par=parent(p,t);return inverseLocal(t,par?inverse(p,par,v,direction):v,direction);}
function camera(p){
 const t=object(p,p.project.view_main_camera);
 const {world}=sceneTransforms(p)(t);
 const direction=v=>unit(apply(world.linear,v));
 return {t,origin:world.origin,right:direction([-1,0,0]),up:direction([0,0,1]),forward:direction([0,1,0])};
}
export { values, take, object, transform, inverse, camera };
function cameraPoint(p,v){vector(v,'camera position');const c=camera(p);return plus(c.origin,plus(c.right.map(x=>x*v[0]),plus(c.up.map(x=>x*v[1]),c.forward.map(x=>x*v[2]))));}
function calibration(op){const asset=op.asset?getAsset(op.asset):null,cal={...asset?.calibration,...op.calibration};if(!cal.gripAnchor)throw Error('Weapon needs registry calibration.gripAnchor; use a calibrated asset');vector(cal.gripAnchor,'gripAnchor');return {asset,cal};}
function orient(p,op){const t=object(p,op.id),{asset,cal}=calibration(op),par=parent(p,t);let grip=transform(p,t,cal.gripAnchor);
 if(op.gripObject)grip=transform(p,object(p,op.gripObject),vector(op.handAnchor,'handAnchor'));
 if(op.gripWorld)grip=vector(op.gripWorld,'gripWorld');if(op.gripCamera)grip=cameraPoint(p,op.gripCamera);
 let rotation;if(op.rotation)rotation=vector(op.rotation,'rotation');else if(op.rotationDelta)rotation=plus(take(t,'ROT',0),vector(op.rotationDelta,'rotationDelta'));else{
  let forward,up=[0,0,1];if(op.viewAim){const c=camera(p),g=minus(transform(p,t,cal.barrelAnchor??cal.gripAnchor),c.origin),depth=dot(g,c.forward);if(depth<=1)throw Error('Grip is behind camera/near plane');const slope=finite(op.viewAim.slopeDegrees??22.5,'slopeDegrees')*Math.PI/180,k=finite(op.viewAim.depthRatio??1.7,'depthRatio');if(k<=0)throw Error('depthRatio must be positive');const sign=op.viewAim.side==='right'?1:-1;
   forward=plus(c.right.map(x=>x*(sign+dot(g,c.right)/depth*k)),plus(c.up.map(x=>x*(Math.tan(slope)+dot(g,c.up)/depth*k)),c.forward.map(x=>x*k)));up=c.up;
  }else if(op.target)forward=minus(transform(p,object(p,op.target),op.targetAnchor??[0,0,0]),grip);else forward=vector(op.forward,'forward');
  if(op.up)up=vector(op.up,'up');if(par){const scales=take(par,'SCA',1);if(Math.max(...scales)-Math.min(...scales)>1e-7)throw Error('Aimed weapon requires uniform parent scale');forward=inverse(p,par,forward,true);up=inverse(p,par,up,true);}
  rotation=aimRotation({forward,up},cal,asset?.metadata,t.name);
 }
 const localGrip=par?inverse(p,par,grip):grip;set(t,'ROT',rotation);set(t,'POS',minus(localGrip,scaledAnchor(cal.gripAnchor,take(t,'SCA',1),rotation)));
 const drift=Math.hypot(...minus(transform(p,t,cal.gripAnchor),grip));if(drift>1e-7)throw Error('Grip alignment failed');return {id:t.id,gripWorld:grip,gripError:drift,rotation};
}
function placeCamera(p,op){const t=object(p,op.id),c=camera(p);if(t.id===c.t.id)throw Error('Cannot attach camera to itself');vector(op.position,'camera position');t.parent=c.t.id;t.scale_resize=false;const destination=[-op.position[0],op.position[2],op.position[1]];if(op.rotation)set(t,'ROT',op.rotation);set(t,'POS',op.anchor?minus(destination,scaledAnchor(vector(op.anchor,'anchor'),take(t,'SCA',1),take(t,'ROT',0))):destination);return {id:t.id,parent:t.parent,position:op.position};}
function casting(p,id,on){object(p,id);if(typeof on!=='boolean')throw Error('castShadow must be boolean');for(const t of p.timelines.filter(t=>t.id===id||t.part_of===id))t.shadows=on;}
function blob(p,op,files){const t=object(p,op.id),material=read(path.join(home,'assets/materials.json')).blobShadow;const a=getAsset(material.textureAsset);const pos=op.position??[...transform(p,t,[0,0,0]).slice(0,2),op.groundZ??0];
 const preset=blobShadow({...material,...op,position:pos});preset.settings.alpha_mode=material.alphaMode??0;const id=op.shadow??'blob_'+op.id;let shadow=p.timelines.find(x=>x.id===id);
 if(!shadow){shadow={id,name:'Blob shadow – '+t.name,type:'surface',parent:'',parent_tree_index:p.timelines.filter(x=>x.type!=='bodypart').length,default_values:{},keyframes:{}};p.timelines.push(shadow);}if(shadow.type!=='surface')throw Error('Shadow id must identify a surface');
 const resource='prod_blob_mask',template='prod_blob_surface';if(!p.resources.some(r=>r.id===resource))p.resources.push({id:resource,type:'texture',filename:'blob-contact-mask.png'});
 if(!p.templates.some(t=>t.id===template))p.templates.push({id:template,type:'surface',name:'Validated black blob',shape:{tex:resource,face_camera:false}});
 shadow.temp=template;shadow.parent='';Object.assign(shadow,preset.settings);shadow.keyframes['0']={...shadow.keyframes['0'],...preset.values};files.set('blob-contact-mask.png',a.texture);casting(p,t.id,op.castShadow??false);return {id:t.id,shadow:id,radius:op.radius??material.radius,opacity:op.opacity??material.opacity};
}
function texture(p,op,files){const a=getAsset(op.asset),filename='asset-'+a.files.texture.sha256.slice(0,16)+'.png';files.set(filename,a.texture);
 if(op.resource){const r=p.resources.find(x=>x.id===op.resource);if(!r||r.type!=='texture')throw Error('Texture resource required; use legacy patch for model diffuse textures');r.filename=filename;}
 else{const t=object(p,op.id);if(t.type!=='surface')throw Error('Per-object texture currently requires surface');const source=p.templates.find(x=>x.id===t.temp),id='texture_'+op.id;let template=p.templates.find(x=>x.id===id);if(!template){template=structuredClone(source);template.id=id;p.templates.push(template);}const rid='asset_'+a.files.texture.sha256.slice(0,16);if(!p.resources.some(x=>x.id===rid))p.resources.push({id:rid,type:'texture',filename});template.shape.tex=rid;t.temp=id;}
 return {resource:op.resource,id:op.id,asset:op.asset,sha256:a.files.texture.sha256};
}
function revisionReceipt(project){
 const receipt=project+'.revision.json';
 return fs.existsSync(receipt)?read(receipt):undefined;
}
export function revise(input,specFile,output,png){
 return reviseProject(input,read(specFile),output,png);
}
async function reviseProject(input,spec,output,png){const start=performance.now();validateSpec(spec);if(path.resolve(input)===path.resolve(output))throw Error('Use a separate revision project path');if(fs.existsSync(output)&&!spec.overwriteProject)throw Error('Project output exists; choose a new revision path');
 const spatial=spec.size!==undefined||spec.operations.some(op=>['orientWeapon','placeCamera','transform','blobShadow','particle','poseModel','replaceItemModel'].includes(op.op));
 if(png&&spec.operations.some(op=>op.op==='particle'))throw Error('Particle revisions save a project. Play from frame 0 to the burst at frame 1 before exporting in Mine-imator.');
 if(spatial||png||spec.preflight!==undefined)assertPreflightFrame(spec.render?.frame);
 if((spatial||png)&&!spec.preflight)throw Error('Preflight is required for spatial revisions and production renders');
 if(png&&fs.existsSync(png)&&!spec.render?.overwrite)throw Error('Render output exists');
 const p=read(input);validate(p);
 if(spec.size){
  if(!Array.isArray(spec.size)||spec.size.length!==2||spec.size.some(x=>!Number.isInteger(x)||x<1||x>8192))throw Error('Invalid size');
  [p.project.video_width,p.project.video_height]=spec.size;
 }const sourceHash=hash(input),files=new Map(),receipt=[];let t=performance.now();
 for(const op of spec.operations){
  let result;
  switch(op.op){
   case 'orientWeapon':
    for(let i=0;i<(op.viewAim?8:1);i++)result=orient(p,op);
    break;
   case 'poseModel':result=editModelPose(p,input,object(p,op.id),op,files);break;
   case 'replaceItemModel':result=replaceItemModel(p,input,object(p,op.id),op,files);break;
   case 'placeCamera':result=placeCamera(p,op);break;
   case 'blobShadow':result=blob(p,op,files);break;
   case 'particle':result=particle(p,op);break;
   case 'texture':result=texture(p,op,files);break;
   case 'transform':{
    const obj=object(p,op.id);
    for(const [key,prefix] of [['position','POS'],['rotation','ROT'],['scale','SCA']])if(op[key])set(obj,prefix,op[key]);
    break;
   }
   case 'castShadow':
    if(typeof op.enabled!=='boolean')throw Error('enabled must be boolean');
    casting(p,op.id,op.enabled);
    result={affected:p.timelines.filter(t=>t.id===op.id||t.part_of===op.id).map(t=>t.id)};
    break;
   default:throw Error('Unsupported production operation '+op.op);
  }
  receipt.push({...op,...result});
 }
 validate(p);const editingMs=performance.now()-t;
 const supersampling=spec.render?.supersampling??(spec.operations.some(op=>op.op==='blobShadow')
  ?read(path.join(home,'assets/materials.json')).blobShadow.supersampling??1:revisionReceipt(input)?.supersampling??1);
 if(![1,2].includes(supersampling))throw Error('supersampling must be 1 or 2');
 const terrainCaches=refreshImportedWorlds(p,input);
 t=performance.now();
 const preflight=spec.preflight===undefined?undefined:requirePreflight(p,input,spec.preflight,spec.render?.frame,files);
 const preflightMs=performance.now()-t;
 const outDir=path.dirname(path.resolve(output));t=performance.now();
 copyProjectDependencies(p,input,output,terrainCaches.map(cache=>cache.from));
 const dependencyCopyMs=performance.now()-t;t=performance.now();
 for(const [name,file] of files){const target=path.join(outDir,name);if(Buffer.isBuffer(file))fs.writeFileSync(target,file);else fs.copyFileSync(file,target);}save(output,p);const serializationWriteMs=performance.now()-t;
 let rendered,renderingMs=0,exportError;
 if(png){
  t=performance.now();
  try{rendered=await productionRender(output,png,spec.render??{},supersampling,importedWorldKeys(p));}
  catch(error){exportError=error;}
  renderingMs=performance.now()-t;
 }
 if(hash(input)!==sourceHash)throw Error('Source project changed during revision');
 const result={project:path.resolve(output),...rendered,rendered:!!rendered,supersampling,sourceHash,
  verification:{command:'applied',export:exportError?'failed':png?'exported':'not-requested',
   geometry:preflight?(preflight.subjects.every(subject=>subject.geometry.wholeObjectInFrame===true)?'whole-object':'partial'):'not-requested',
   visual:'not-verified'},
  projectHash:hash(output),meshDependencies:projectMeshes(p,output).hashes,operations:receipt,preflightRequest:spec.preflight,preflight,terrainCaches,
  timings:{editingMs,preflightMs,dependencyCopyMs,serializationWriteMs,renderingMs,commandTotalMs:performance.now()-start},
  engineKeptRunning:!!rendered,
  ...(exportError&&{exportError:exportError.message})};
 save(output+'.revision.json',result);
 if(exportError)throw exportError;
 return result;
}
async function productionRender(project,png,options,supersampling,checkedWorlds){
 const factor=options.supersampling??supersampling;
 if(![1,2].includes(factor))throw Error('supersampling must be 1 or 2');
 if(factor===1)return render(project,png,options,checkedWorlds);
 if(fs.existsSync(png)&&!options.overwrite)throw Error('Render output exists');
 const p=read(project),size=[p.project.video_width,p.project.video_height];
 const temporary=path.join(path.dirname(path.resolve(project)),`.render-2x-${crypto.randomUUID()}.miproject`);
 const hi=path.resolve(png)+'.2x.png';[p.project.video_width,p.project.video_height]=size.map(x=>x*2);save(temporary,p);
 let native;
 try{native=await render(temporary,hi,options,checkedWorlds);}
 finally{fs.rmSync(temporary,{force:true});}
 execFileSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(home,'scripts/downsample.ps1'),'-InputPng',hi,'-OutputPng',path.resolve(png),'-Width',String(size[0]),'-Height',String(size[1])],{windowsHide:true});
 const b=fs.readFileSync(png);if(b.readUInt32BE(16)!==size[0]||b.readUInt32BE(20)!==size[1])throw Error('Downsample dimensions mismatch');
 return {render:path.resolve(png),sha256:hash(png),bridgeCalls:native.bridgeCalls,supersampling:2,nativeRender:hi,
  projectOpenMs:native.projectOpenMs,nativeRenderMs:native.nativeRenderMs};
}
export async function command(cmd,a){switch(cmd){
 case 'render-production':{
  const options=a[2]?read(a[2]):{};
  const {preflight:request,...renderOptions}=options;
  assertPreflightFrame(renderOptions.frame);
  const project=read(a[0]);validate(project);
  const receipt=revisionReceipt(a[0]);
  const meshDependencies=projectMeshes(project,a[0]).hashes;
  const matchingReceipt=receipt?.projectHash===hash(a[0]) &&
    JSON.stringify(receipt.meshDependencies??{})===JSON.stringify(meshDependencies);
  const selected=request??(matchingReceipt?receipt.preflightRequest:undefined);
  if(selected===undefined)throw Error('Preflight is required for production renders. Supply render options or a matching revision receipt.');
  refreshImportedWorlds(project,a[0]);
  const checked=requirePreflight(project,a[0],selected,renderOptions.frame);
  const supersampling=renderOptions.supersampling??receipt?.supersampling??1;
  return {...await productionRender(a[0],a[1],renderOptions,supersampling,importedWorldKeys(project)),supersampling,preflight:checked,meshDependencies};
 }
 case 'assets-search':{
  const query=a.join(' '),registered=searchAssets(query);
  try{return {assets:[...registered,...openNativeAssets().search(query)]};}
  catch(error){return {assets:registered,nativeError:error.message};}
 }
 case 'assets-get':return a[0]==='--native'?{assets:getNativeAssets(read(a[1]))}:getAsset(a[0]);
 case 'assets-import-mesh':return (await import('./mesh-import.mjs')).importEpicFightAsset(read(a[0]),path.dirname(path.resolve(a[0])));
 case 'assets-add':return registerAsset(read(a[0]));case 'assets-import':return {registered:importCatalog(a[0])};case 'assets-vanilla':return retrieveVanilla(a[0],a[1]);
 case 'revise':return revise(...a);
 case 'orient':case 'place-camera':case 'blob':case 'texture':case 'particle':{
  const [input,id,options,output,png]=a;
  const {preflight,render,...spec}=read(options);
  const size=cmd==='particle'?undefined:spec.size;
  if(cmd!=='particle')delete spec.size;
  return reviseProject(input,{schema:1,size,preflight,render,operations:[
   {...spec,id,op:({orient:'orientWeapon','place-camera':'placeCamera',blob:'blobShadow',texture:'texture',particle:'particle'})[cmd]}
  ]},output,png);
 }
 case 'help':return {architecture:'Method C: direct project edits + warm native render bridge',commands:['build SCENE.json [CATALOG.json] OUTPUT.miproject','terrain-query SCENE.json QUERIES.json','spatial-query PROJECT_OR_SCENE QUERIES.json','screen-query PROJECT QUERIES.json','preflight PROJECT CHECKS.json','preset NAME SCENE.json OUTPUT.json','render PROJECT PNG [OPTIONS.json]','revise PROJECT SPEC.json OUTPUT.miproject [PNG]','orient PROJECT ID OPTIONS.json OUTPUT.miproject [PNG]','place-camera PROJECT ID OPTIONS.json OUTPUT.miproject [PNG]','blob PROJECT ID OPTIONS.json OUTPUT.miproject [PNG]','texture PROJECT ID OPTIONS.json OUTPUT.miproject [PNG]','particle PROJECT ID OPTIONS.json OUTPUT.miproject','assets-search WORDS','assets-get ID','assets-get --native SELECTORS.json','assets-add SPEC.json','assets-import-mesh SPEC.json','assets-import CATALOG.json','assets-vanilla EXTRACTED_ROOT_OR_ZIP_OR_JAR PARTICLE_BASENAME'],revisionOperations:{particle:'Native block burst at frame 1. See references/production.md.'},nativeSelector:{kind:'character | special_block | block | item | texture',id:'Exact ID from assets-search',state:'Optional map of state names to string values'},
  nativeBlock:{repeat:'Optional positive integer counts [X,Y,Z], Z up',corner:'Optional parent-space minimum grid corner in scene units, 16 per block',position:'Alternative bottom-center pivot in scene units'},
  scenery:{file:'Manifest-relative or absolute file path',formats:sceneryFormats,randomize:'Optional boolean, default false'},
  environment:{geometry:'Palette, ordered layered fills and cuts, rectangular/polygon footprints, ramps and optional seed',
   ground:'Place root objects at a queried surface using ground.at [worldX,worldY]',
   queries:['bounds','surface','occupancy'],reference:path.join(home,'references/environment.md')},
  sceneReference:path.join(home,'references/inputs.md'),reference:path.join(home,'references/production.md')};
 default:throw Error('Unknown production command');}}

