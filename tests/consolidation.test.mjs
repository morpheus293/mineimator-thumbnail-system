import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {readMeshBundle} from '../scripts/mesh-bundle.mjs';
import {rendererProfile,rendererSha256} from '../scripts/mesh-convert.mjs';

const scripts=fileURLToPath(new URL('../scripts',import.meta.url));
const fixtures=fileURLToPath(new URL('../assets/environments',import.meta.url));
const write=(file,value)=>fs.writeFileSync(file,JSON.stringify(value));
const read=file=>JSON.parse(fs.readFileSync(file));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function workspace(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mit-consolidation-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const f=name=>path.join(dir,name);
  const run=(...args)=>JSON.parse(execFileSync(process.execPath,args,{cwd:dir,encoding:'utf8'}));
  return {f,run};
}
function isolated(t){
  const {f,run}=workspace(t);
  fs.cpSync(scripts,f('scripts'),{recursive:true});
  const job=f('job');
  fs.mkdirSync(job);
  fs.copyFileSync(path.join(fixtures,'survey-post.png'),path.join(job,'survey-post.png'));
  fs.copyFileSync(path.join(fixtures,'survey-post.mimodel'),path.join(job,'survey-post.mimodel'));
  return {f,job,cli:(...args)=>run(f('scripts/thumbnail.mjs'),...args)};
}

test('relative catalog asset directories belong to the catalog for both builders',t=>{
  const {f,run}=workspace(t);
  const scene=f('scene.json'),catalog=path.join(fixtures,'catalog.example.json');
  write(scene,{name:'Catalog',objects:[{asset:'survey-post'}]});
  for(const [script,command] of [['build-project.mjs',[]],['thumbnail.mjs',['build']]]){
    const output=f(script+'/Scene.miproject');
    assert.ok(run(path.join(scripts,script),...command,scene,catalog,output).dependencies.includes('survey-post.png'));
    assert.deepEqual(fs.readFileSync(path.join(path.dirname(output),'survey-post.mimodel')),
      fs.readFileSync(path.join(fixtures,'survey-post.mimodel')));
  }
});

test('catalog import preserves sprites and registered sprites build from another directory',t=>{
  const {f,cli}=isolated(t);
  write(f('job/catalog.json'),{schema:1,assets:{sprite:{type:'sprite',directory:'.',texture:'survey-post.png'}}});
  cli('assets-import','job/catalog.json');
  assert.equal(cli('assets-get','sprite').type,'sprite');
  write(f('job/scene.json'),{name:'Sprite',objects:[{id:'sprite',asset:'sprite'}]});
  cli('build','job/scene.json','out/Scene.miproject');
  assert.equal(read(f('out/Scene.miproject')).timelines[1].type,'surface');
});

test('rig-only registered arm and held models participate in build and cache keys',t=>{
  const {f,cli}=isolated(t);
  write(f('asset.json'),{id:'arm',model:'job/survey-post.mimodel',texture:'job/survey-post.png'});
  cli('assets-add','asset.json');
  const held={id:'held',model:'job/survey-post.mimodel',texture:'job/survey-post.png'};
  write(f('asset.json'),held);
  cli('assets-add','asset.json');
  write(f('job/scene.json'),{name:'Rig',objects:[],firstPersonRigs:[{
    id:'hand',arm:{asset:'arm'},handAnchor:[0,0,0],
    held:{asset:'held',calibration:{gripAnchor:[0,0,0],muzzleDirection:[0,1,0]}}
  }]});
  const build=()=>cli('build','job/scene.json','out/Scene.miproject');
  assert.equal(build().cacheHit,false);
  assert.equal(build().cacheHit,true);
  assert.ok(read(f('out/Scene.miproject')).timelines.some(t=>t.id==='scene_hand-held'));
  write(f('asset.json'),{...held,metadata:{length:20}});
  cli('assets-add','asset.json');
  assert.equal(build().cacheHit,false);
});

test('build cache ignores unused catalog entries and verifies used output bytes',t=>{
  const {f,job,cli}=isolated(t);
  const assets={post:{type:'model',directory:job,model:'survey-post.mimodel',texture:'survey-post.png'}};
  write(f('job/scene.json'),{name:'Cache',objects:[{asset:'post'}]});
  const build=()=>cli('build','job/scene.json','job/catalog.json','out/Scene.miproject');
  write(f('job/catalog.json'),{schema:1,assets});
  assert.equal(build().cacheHit,false);
  assets.unused={type:'sprite',directory:job,texture:'unavailable.png'};
  write(f('job/catalog.json'),{schema:1,assets});
  assert.equal(build().cacheHit,true);
  fs.unlinkSync(f('out/survey-post.png'));
  assert.equal(build().cacheHit,false);
  assert.ok(fs.existsSync(f('out/survey-post.png')));
});

test('catalog model sidecars are staged and tracked as build inputs',t=>{
  const {f,job,cli}=isolated(t);
  const model=read(f('job/survey-post.mimodel'));
  model.parts[0].texture_material='maps/material.png';
  write(f('job/survey-post.mimodel'),model);
  fs.mkdirSync(f('job/maps'));
  fs.copyFileSync(f('job/survey-post.png'),f('job/maps/material.png'));
  write(f('job/scene.json'),{name:'Materials',objects:[{asset:'post'}]});
  write(f('job/catalog.json'),{schema:1,assets:{
    post:{type:'model',directory:job,model:'survey-post.mimodel',texture:'survey-post.png'}
  }});
  const build=()=>cli('build','job/scene.json','job/catalog.json','out/Scene.miproject');
  assert.ok(build().dependencies.includes('maps/material.png'));
  assert.equal(build().cacheHit,true);
  fs.appendFileSync(f('job/maps/material.png'),'changed');
  assert.equal(build().cacheHit,false);
  assert.deepEqual(fs.readFileSync(f('out/maps/material.png')),fs.readFileSync(f('job/maps/material.png')));
  cli('assets-import','job/catalog.json');
  const registered=cli('build','job/scene.json','registered/Scene.miproject');
  assert.ok(registered.dependencies.includes('maps/material.png'));
  assert.deepEqual(fs.readFileSync(f('registered/maps/material.png')),fs.readFileSync(f('job/maps/material.png')));
});

test('registry cache status and hydration distinguish missing and corrupt bytes',t=>{
  const {f,cli}=isolated(t);
  write(f('asset.json'),{id:'post',texture:'job/survey-post.png'});
  const asset=cli('assets-add','asset.json');
  const cache=f(asset.directory),source=f('source/'+path.basename(cache));
  fs.mkdirSync(f('source'));
  fs.renameSync(cache,source);
  assert.equal(cli('assets-cache').missing[0].id,'post');
  assert.throws(()=>cli('assets-get','post'),/assets-cache/);
  assert.deepEqual(cli('assets-cache','source').hydrated,['post']);
  const texture=path.join(cache,asset.files.texture.name);
  fs.writeFileSync(texture,'corrupt');
  assert.equal(cli('assets-cache').corrupt[0].id,'post');
  assert.deepEqual(cli('assets-cache','source').hydrated,['post']);
  assert.deepEqual(fs.readFileSync(texture),fs.readFileSync(f('job/survey-post.png')));
  fs.writeFileSync(path.join(source,asset.files.texture.name),'corrupt source');
  fs.unlinkSync(texture);
  assert.deepEqual(cli('assets-cache','source').hydrated,[]);
  assert.equal(fs.existsSync(texture),false);
});

test('mesh bundles require the verified renderer hash even when all bundle hashes match',t=>{
  const {f}=workspace(t);
  const payload=Buffer.from('fixture'),digest=hash(payload);
  const bundle=rendererSha256=>{
    const manifest={schema:1,renderer:rendererProfile,rendererSha256,geometry:[[0,0,0]],landmarks:Array(6).fill([0,0,0]),
      carrier:digest,cache:digest,texture:digest};
    const bytes=Buffer.from(JSON.stringify(manifest)),name=`_mesh-${hash(bytes)}.blocks`;
    for(const file of [name,name+'.meshcache',`_meshtex-${digest}.png`])fs.writeFileSync(f(file),payload);
    fs.writeFileSync(f(name+'.json'),bytes);
    return name;
  };
  assert.equal(readMeshBundle(f('.'),bundle(rendererSha256)).manifest.rendererSha256,rendererSha256);
  for(const wrong of [undefined,'0'.repeat(64)])assert.throws(()=>readMeshBundle(f('.'),bundle(wrong)),/renderer/i);
});

test('revision writes leave other writers’ temporary files intact',t=>{
  const {f,run}=workspace(t);
  write(f('Scene.miproject'),{format:34,project:{view_main_camera:'camera'},timelines:[{id:'camera'}],resources:[],templates:[]});
  write(f('edit.json'),{schema:1,operations:[]});
  for(const file of ['out.miproject','out.miproject.revision.json'])fs.writeFileSync(f(file+'.tmp'),'other writer');
  run(path.join(scripts,'thumbnail.mjs'),'revise','Scene.miproject','edit.json','out.miproject');
  assert.equal(read(f('out.miproject')).format,34);
  assert.equal(read(f('out.miproject.revision.json')).rendered,false);
  for(const file of ['out.miproject','out.miproject.revision.json'])
    assert.equal(fs.readFileSync(f(file+'.tmp'),'utf8'),'other writer');
});

test('revision stages declared files and sidecars without copying unrelated siblings',t=>{
  const {f,run}=workspace(t);
  fs.mkdirSync(f('src/nested'),{recursive:true});
  const model={parts:[{texture_material:'material.png',shapes:[{texture_normal:'normal.png'}]}],texture:'atlas.png'};
  write(f('src/model.mimodel'),model);
  const required=['atlas.png','material.png','normal.png','nested/diffuse.png','nested/scenery.blocks','nested/scenery.blocks.meshcache'];
  for(const file of [...required,'preview.png','unused.mimodel','unused.meshcache'])fs.writeFileSync(f('src/'+file),file);
  write(f('src/Scene.miproject'),{format:34,project:{view_main_camera:'camera'},timelines:[{id:'camera'}],templates:[],
    resources:[{type:'model',filename:'model.mimodel'},{type:'texture',filename:'nested/diffuse.png'},
      {type:'scenery',filename:'nested/scenery.blocks'}]});
  write(f('edit.json'),{schema:1,operations:[]});
  const revise=output=>run(path.join(scripts,'thumbnail.mjs'),'revise','src/Scene.miproject','edit.json',output);
  revise('out/Scene.miproject');
  assert.deepEqual(read(f('out/Scene.miproject')),read(f('src/Scene.miproject')));
  assert.deepEqual(read(f('out/model.mimodel')),model);
  for(const file of required)assert.equal(fs.readFileSync(f('out/'+file),'utf8'),file);
  for(const file of ['preview.png','unused.mimodel','unused.meshcache'])assert.equal(fs.existsSync(f('out/'+file)),false);
  fs.unlinkSync(f('src/nested/diffuse.png'));
  assert.throws(()=>revise('other/Scene.miproject'),/Missing project dependency.*diffuse\.png/);
  assert.equal(fs.existsSync(f('other/Scene.miproject')),false);
});

test('archive particle retrieval uses the PowerShell 7 invocation policy',t=>{
  const {f}=isolated(t);
  fs.writeFileSync(f('test.zip'),'archive placeholder');
  // Capture the real helper invocation without depending on the system archive tools.
  fs.writeFileSync(f('capture.mjs'),`
    import child from 'node:child_process';
    import {syncBuiltinESMExports} from 'node:module';
    import fs from 'node:fs';
    child.execFileSync=(exe,args)=>{
      fs.writeFileSync('invocation.json',JSON.stringify([exe,...args]));
      fs.copyFileSync('job/survey-post.png',args.at(-1));
    };
    syncBuiltinESMExports();
  `);
  execFileSync(process.execPath,['--import','./capture.mjs',f('scripts/thumbnail.mjs'),
    'assets-vanilla','test.zip','heart'],{cwd:f('.')});
  assert.deepEqual(read(f('invocation.json')).slice(0,5),['pwsh','-NoProfile','-ExecutionPolicy','Bypass','-File']);
});
