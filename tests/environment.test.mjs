import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build, patch, preset, read} from '../scripts/thumbnail.mjs';
import {sceneryResource} from '../scripts/scenery.mjs';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'mit-environment-'));
after(() => fs.rmSync(scratch, {recursive:true, force:true}));
const stone = {kind:'block', id:'minecraft:stone'};
const save = (file, value) => fs.writeFileSync(file, JSON.stringify(value));
const fixture = fileURLToPath(new URL('../assets/scenery-steps.schematic', import.meta.url));
const xyz = ['POS_X','POS_Y','POS_Z'];

test('serializes native repeat axes and shares a template independently of placement', () => {
  const scene = path.join(scratch,'repeat.json'), output = path.join(scratch,'repeat.miproject');
  const repeat = [3,2,4];
  save(scene,{name:'Repetition',objects:[
    {id:'corner',native:stone,repeat,corner:[-32,16,-16]},
    {id:'pivot',native:stone,repeat,position:[56,16,0]},
    {id:'single',native:stone,corner:[0,16,0]},
    {id:'rotated',native:stone,repeat,corner:[0,0,0],scale:[2,3,1],rotation:[0,0,90]}
  ]});
  assert.equal(build(scene,output).timelineCount,5);
  const project = read(output);
  const [,corner,pivot,single,rotated] = project.timelines;
  assert.equal(corner.temp,pivot.temp);
  assert.equal(corner.temp,rotated.temp);
  assert.notEqual(corner.temp,single.temp);
  assert.deepEqual(project.templates[0].block.repeat,[3,4,2]);
  assert.equal(project.templates[0].block.repeat_enable,true);
  assert.deepEqual(xyz.map(key=>corner.keyframes['0'][key]),[-8,32,-16]);
  assert.deepEqual(xyz.map(key=>pivot.keyframes['0'][key]),[56,16,0]);
  assert.deepEqual(xyz.map(key=>single.keyframes['0'][key]),[8,24,0]);
  assert(xyz.every((key,i)=>Math.abs(rotated.keyframes['0'][key]-[48,-48,0][i])<1e-9));
});

test('rejects invalid repeat, ambiguous placement and invalid native state', () => {
  const scene = path.join(scratch,'invalid.json'), output = path.join(scratch,'invalid.miproject');
  for (const [object,error] of [
    [{native:stone,repeat:[1,0,1]}, /positive integers/],
    [{native:stone,repeat:[1,1.5,1]}, /positive integers/],
    [{native:stone,repeat:[1,1]}, /three finite/],
    [{native:stone,corner:[0,0,0],position:[0,0,0]}, /without position/],
    [{native:stone,corner:[0,0,0],values:{POS_Z:5}}, /POS_\*/],
    [{native:stone,corner:[0,0,0],space:'camera'}, /parent-space/],
    [{native:{kind:'item',id:'item/diamond_sword'},repeat:[4,3,2]}, /require a native block/],
    [{native:{kind:'block',id:'minecraft:spruce_log',state:{axis:'up'}},repeat:[4,3,2]}, /Invalid state/]
  ]) {
    save(scene,{name:'Invalid',objects:[object]});
    assert.throws(()=>build(scene,output),error);
    assert(!fs.existsSync(output));
  }
});

test('scenery builds deduplicate staging and preserve resource and cache on relocation', () => {
  const source = path.join(scratch,'source.schematic');
  fs.copyFileSync(fixture,source);
  const scene = path.join(scratch,'scenery.json'), output = path.join(scratch,'built','Scene.miproject');
  const objects = [
    {native:stone,corner:[0,0,0],repeat:[5,2,1]},
    {scenery:{file:'source.schematic'},id:'steps'},
    {scenery:{file:'source.schematic'},id:'copy',position:[10,40,9]}
  ];
  save(scene,{name:'Imports',objects});
  const first = build(scene,output);
  const [{filename,meshCache}] = first.scenery;
  const project = read(output);
  assert.equal(project.resources.length,1);
  assert.equal(project.resources[0].type,'scenery');
  assert.equal(project.resources[0].scenery_tl_add,false);
  assert.equal(project.timelines[2].temp,project.timelines[3].temp);
  assert.equal(first.cacheHit,false);
  assert.equal(build(scene,output).cacheHit,true);
  const receipt = read(output+'.build.json');
  assert(receipt.files.every(([file])=>!path.isAbsolute(file)));
  assert.equal(receipt.result.scenery[0].meshCache,meshCache);
  const movedManifest = path.join(scratch,'preset','Scene.json');
  preset('lineup',scene,movedManifest);
  assert.equal(read(movedManifest).objects[1].scenery.file,source);
  assert.equal(read(movedManifest).objects[0].position,undefined);
  const cache = path.join(path.dirname(output),meshCache);
  fs.writeFileSync(cache,'fixture cache');
  const edits = path.join(scratch,'patch.json'), revised = path.join(scratch,'revision','Scene.miproject');
  save(edits,{schema:1,objects:[{id:'scene_steps',values:{POS_Y:48,POS_Z:16}}],
    preflight:{subjects:[{id:'scene_steps',allowCrop:true}]}});
  patch(output,edits,revised);
  assert.equal(read(revised).timelines.find(t=>t.id==='scene_steps').keyframes[0].POS_Z,16);
  assert.deepEqual(read(revised).resources,project.resources);
  for (const file of [filename,meshCache])
    assert.deepEqual(fs.readFileSync(path.join(path.dirname(revised),file)),fs.readFileSync(path.join(path.dirname(output),file)));
  fs.writeFileSync(path.join(path.dirname(output),filename),'damaged stage');
  assert.equal(build(scene,output).cacheHit,false);
  assert(!fs.existsSync(cache));
  objects[1].scenery.randomize = true;
  save(scene,{name:'Imports',objects});
  const changed = build(scene,output).scenery;
  assert.equal(changed.length,2);
  assert.notEqual(changed[0].filename,filename);
  assert.equal(changed[1].filename,filename);
});

test('scenery filename includes source and renderer pack content and rejects unsupported files', () => {
  const source = {extension:'.blocks',sha256:'a'};
  const pack = {version:'1.20.2',metadataSha256:'b',archiveSha256:'c'};
  const name = (source,pack) => sceneryResource(source,{},pack).resource.filename;
  assert.notEqual(name(source,pack),name({...source,sha256:'d'},pack));
  assert.notEqual(name(source,pack),name(source,{...pack,archiveSha256:'d'}));
  assert.equal(name(source,pack),name(source,{...pack,archive:'/relocated/1.20.2.zip'}));
  const scene = path.join(scratch,'unsupported.json'), out = path.join(scratch,'unsupported.miproject');
  save(scene,{name:'Unsupported',objects:[{scenery:{file:'structure.nbt'}}]});
  assert.throws(()=>build(scene,out),/without visible scenery/);
  fs.writeFileSync(path.join(scratch,'invalid.blocks'),Buffer.alloc(8));
  save(scene,{name:'Malformed',objects:[{scenery:{file:'invalid.blocks'}}]});
  assert.throws(()=>build(scene,out),/payload length/);
});
