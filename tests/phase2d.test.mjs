import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync,execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test,{after} from 'node:test';
const isolated=fs.mkdtempSync(path.join(os.tmpdir(),'phase2d-cli-'));
after(()=>fs.rmSync(isolated,{recursive:true,force:true}));
fs.cpSync(fileURLToPath(new URL('../scripts',import.meta.url)),path.join(isolated,'scripts'),{recursive:true});
const cli=path.join(isolated,'scripts','thumbnail.mjs');
const jar=process.env.PHASE2D_NIGHTFALL_JAR;
const prototype=process.env.PHASE2D_PROTOTYPE_ZIP;
function run(...args){
  const result=spawnSync(process.execPath,[cli,...args],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr||result.stdout);
  return JSON.parse(result.stdout);
}
test('registers separate authored variants and reproduces the verified cache fixture', {skip:!jar||!prototype},t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'phase2d-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const spec=path.join(dir,'import.json');
  const records={};
  for(const variant of ['drawn','sheathed']){
    const id='phase2d-fixture-'+variant;
    fs.writeFileSync(spec,JSON.stringify({id,item:'efn:hf_murasama',variant,jars:[jar]}));
    const asset=run('assets-import-mesh',spec);
    const cached=run('assets-get',id);
    assert.equal(cached.type,'mesh');
    assert.equal(asset.variant,variant);
    assert.deepEqual(fs.readFileSync(cached.cache),execFileSync('tar.exe',['-xOf',prototype,(variant==='drawn'?'blade':'sheath')+'.blocks.meshcache']));
    assert.equal(run('assets-import-mesh',spec).cacheHit,true);
    records[variant]=cached;
  }
  assert.notEqual(records.drawn.cache,records.sheathed.cache);
});
test('build stages mesh dependencies and Phase 3 ignores the carrier for terrain', {skip:!jar},t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'phase2d-scene-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const write=(name,value)=>{const file=path.join(dir,name);fs.writeFileSync(file,JSON.stringify(value));return file;};
  const asset='phase2d-scene-fixture';
  run('assets-import-mesh',write('import.json',{id:asset,item:'efn:hf_murasama',variant:'sheathed',jars:[jar]}));
  const project=path.join(dir,'scene.miproject');
  const scene=write('scene.json',{name:'mesh test',objects:[{id:'sword',asset,scale:0.6}],camera:{position:[0,-120,22],rotation:[10,0,0]}});
  const built=run('build',scene,project);
  assert(built.dependencies.some(file=>file.endsWith('.blocks.meshcache')));
  assert.equal(run('build',scene,project).cacheHit,true);
  const query=run('spatial-query',project,write('query.json',{queries:[{type:'occupancy',at:[0,0,0]},{type:'mesh-bounds',id:'scene_sword'}]}));
  assert.equal(query.results[0].status,'clear');
  assert.equal(query.results[1].local.max[2],12.493376);
  const checks=write('checks.json',{subjects:[{id:'scene_sword'}],requireNativeDimensions:true});
  const checked=run('preflight',project,checks);
  assert.equal(checked.ok,true);
  assert.equal(checked.subjects[0].mesh.vertexCount,3912);
  const cache=path.join(dir,built.dependencies.find(file=>file.endsWith('.blocks.meshcache')));
  fs.appendFileSync(cache,'bad');
  assert.notEqual(spawnSync(process.execPath,[cli,'preflight',project,checks],{encoding:'utf8'}).status,0);
  assert.equal(run('build',scene,project).cacheHit,false);
  assert.equal(run('preflight',project,checks).ok,true);
  const revision=path.join(dir,'moved','scene.miproject');
  const revised=run('revise',project,write('revision.json',{schema:1,operations:[{op:'transform',id:'scene_sword',position:[1,0,0]}],preflight:{subjects:[{id:'scene_sword'}]}}),revision);
  assert.equal(Object.keys(revised.meshDependencies).length,4);
  assert.equal(run('preflight',revision,checks).ok,true);
  fs.unlinkSync(path.join(path.dirname(revision),Object.keys(revised.meshDependencies).find(f=>f.endsWith('.blocks.json'))));
  const blocked=spawnSync(process.execPath,[cli,'render',revision,path.join(dir,'missing.png'),write('render.json',{port:1,preflight:{subjects:[{id:'scene_sword'}]}})],{encoding:'utf8'});
  assert.notEqual(blocked.status,0);
  assert.match(blocked.stderr,/Missing mesh dependency/);
  assert.equal(fs.existsSync(path.join(dir,'missing.png')),false);
});

