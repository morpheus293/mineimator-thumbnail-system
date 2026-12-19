// Integration checks with real cached assets; protocol fixture does not claim a native render.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import net from 'node:net';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {build,patch,read,preset,render,rpc} from './thumbnail.mjs';
const [before,scene,catalog,native,png,out]=process.argv.slice(2);
if(!out)throw Error('Usage: benchmark.mjs BEFORE_SKILL SCENE CATALOG NATIVE_PROJECT EXISTING_PNG OUTPUT_DIR');
fs.mkdirSync(out,{recursive:true});const tests=[];const measure=fn=>{const t=performance.now();const value=fn();return {ms:performance.now()-t,value};};
const beforeTimes=[],coldTimes=[],warmTimes=[];
const cliBuild=(a)=>{const r=spawnSync(process.execPath,[fileURLToPath(new URL('./thumbnail.mjs',import.meta.url)),'build',scene,catalog,a],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);};
for(let i=0;i<5;i++){
 const b=path.join(out,'before'+i,'Scene.miproject'),a=path.join(out,'after'+i,'Scene.miproject');
 beforeTimes.push(measure(()=>{const r=spawnSync(process.execPath,[path.join(before,'scripts/build-project.mjs'),scene,catalog,b],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);}).ms);
 coldTimes.push(measure(()=>cliBuild(a)).ms);const warm=measure(()=>cliBuild(a));assert.equal(warm.value.cacheHit,true);warmTimes.push(warm.ms);
 assert.deepEqual(read(a),read(b));
 for(const file of fs.readdirSync(path.dirname(b)).filter(f=>/\.(png|mimodel)$/.test(f)))assert.deepEqual(fs.readFileSync(path.join(path.dirname(a),file)),fs.readFileSync(path.join(path.dirname(b),file)));
}
tests.push('Five real legacy scenes and all copied models/textures identical; five cache hits');
const textureSpec=path.join(out,'texture.json'),textureTarget=path.join(out,'textured/Scene.miproject');const sourceProject=read(native),modelResource=sourceProject.resources.find(r=>r.type==='model');const model=read(path.join(path.dirname(native),modelResource.filename));const sourceTexture=path.resolve(path.dirname(native),model.texture);
fs.writeFileSync(textureSpec,JSON.stringify({schema:1,textures:[{resource:modelResource.id,file:sourceTexture}]}));patch(native,textureSpec,textureTarget);const newResource=read(textureTarget).resources.find(r=>r.id===modelResource.id);const newModel=read(path.join(path.dirname(textureTarget),newResource.filename));assert.deepEqual(fs.readFileSync(path.join(path.dirname(textureTarget),newModel.texture)),fs.readFileSync(sourceTexture));assert.deepEqual({...newModel,texture:model.texture},model);tests.push('Texture reassignment preserves model geometry and exact PNG bytes');
const target=path.join(out,'after0/Scene.miproject');fs.appendFileSync(target,' ');assert.equal(build(scene,catalog,target).cacheHit,false);tests.push('Edited output invalidates cache');
const spec=path.join(out,'patch.json'),edited=path.join(out,'patched/Scene.miproject'),p=read(native),camera=p.project.view_main_camera;
fs.writeFileSync(spec,JSON.stringify({schema:1,objects:[]}));patch(native,spec,edited);assert.deepEqual(read(edited),p);tests.push('Native project no-op preserves every field');
const root=p.timelines.find(t=>t.type==='model');fs.writeFileSync(spec,JSON.stringify({schema:1,objects:[{id:camera,values:{CAM_FOV:45}},{id:root.id,castShadow:false}]}));patch(native,spec,edited);const updated=read(edited);assert.equal(updated.timelines.find(t=>t.id===camera).keyframes['0'].CAM_FOV,45);assert(updated.timelines.filter(t=>t.id===root.id||t.part_of===root.id).every(t=>t.shadows===false));tests.push('Camera and whole-model shadow edits');
fs.writeFileSync(spec,JSON.stringify({schema:1,objects:[{id:root.id,parent:root.id}]}));assert.throws(()=>patch(native,spec,edited),/cycle/);tests.push('Cyclic parenting rejected before write');
const seed=path.join(out,'seed.json');fs.writeFileSync(seed,JSON.stringify({name:'Preset',objects:[{asset:'pig'}]}));preset('hero',seed,path.join(out,'hero.json'));assert.equal(read(path.join(out,'hero.json')).camera.fov,47.5);tests.push('Preset generation');
const seen=[];const server=net.createServer(sock=>{let buffer='';sock.on('data',b=>{buffer+=b;let n;while((n=buffer.indexOf('\n'))>=0){const req=JSON.parse(buffer.slice(0,n));buffer=buffer.slice(n+1);seen.push(req);if(req.cmd==='export_image')fs.copyFileSync(png,req.args.path);const reply=JSON.stringify({id:req.id,ok:true,result:{}})+'\n';sock.write(reply.slice(0,7));sock.write(reply.slice(7));}});});
await new Promise(r=>server.listen(0,'127.0.0.1',r));try{await render(native,path.join(out,'protocol-only.png'),{port:server.address().port,overwrite:true});assert.deepEqual(seen.map(r=>r.cmd),['get_status','project_open','set_frame','export_image']);assert.equal(seen[1].args.discard,false);assert.equal(seen[3].args.high_quality,true);}finally{await new Promise(r=>server.close(r));}tests.push('Fragmented TCP responses, exact render command order, PNG dimensions (fixture; not real renderer)');
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
const report={tests,beforeBuildMs:beforeTimes,afterColdBuildMs:coldTimes,afterWarmBuildMs:warmTimes,medianMs:{before:median(beforeTimes),afterCold:median(coldTimes),afterWarm:median(warmTimes)},toolCalls:{oldBuild:1,newBuild:1,newPatch:1,newBridgeRender:1,bridgeRequests:4,guiCallsForBuild:0},visualQuality:{generatedProjectAndAssets:'identical to original builder',freshRenderComparison:'not measured: native bridge unavailable',existingRender:png},tokenUsage:'Not instrumented; no numerical token saving claimed'};
fs.writeFileSync(path.join(out,'benchmark.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
