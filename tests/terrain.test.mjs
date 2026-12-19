import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {after, test} from 'node:test';
import {compileEnvironment, queryEnvironment} from '../scripts/environment.mjs';
import {expandEnvironment} from '../scripts/environment-scene.mjs';
import {scaledAnchor} from '../scripts/scene-rig.mjs';
import {build, preset, read} from '../scripts/thumbnail.mjs';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(),'mit-terrain-'));
after(()=>fs.rmSync(scratch,{recursive:true,force:true}));
const fixtures = fileURLToPath(new URL('../assets/environments',import.meta.url));
const palette = {
  grass:{id:'minecraft:grass_block'}, dirt:{id:'minecraft:dirt'},
  stone:{id:'minecraft:stone'}, water:{id:'minecraft:water',support:false}
};
const rect = (from,to)=>({rect:{from,to}});
const fill = (footprint,fromZ,top,material)=>({op:'fill',footprint,fromZ,top,layers:[{material}]});
const cut = (footprint,fromZ,toZ)=>({op:'cut',footprint,fromZ,toZ});
const native = {kind:'block',id:'minecraft:oak_sapling'};
const save = (file,value)=>fs.writeFileSync(file,JSON.stringify(value));

function expandBoxes(cuboids) {
  const occupied = new Map();
  for (const {from:[x0,y0,z0],to:[x1,y1,z1],material} of cuboids)
    for (let z=z0;z<z1;z++) for (let y=y0;y<y1;y++) for (let x=x0;x<x1;x++) {
      const key = [x,y,z].join(',');
      assert(!occupied.has(key),'overlap at '+key);
      occupied.set(key,material);
    }
  return occupied;
}

test('layers a flat field in two cuboids and queries arbitrary coordinates at a shifted origin',()=>{
  const op = fill(rect([-3,-1],[5,6]),-4,0,'grass');
  op.layers = [{material:'grass',depth:1},{material:'dirt'}];
  const origin = [0.1,-20.2,14.7];
  const terrain = compileEnvironment({origin,palette,operations:[op]});
  assert.deepEqual(terrain.bounds,{from:[-47.9,-36.2,-49.3],to:[80.1,75.8,14.7]});
  assert.equal(terrain.blocks,224);
  assert.equal(terrain.cuboids().length,2);
  assert.deepEqual(terrain.surface([16.1,-21]),{cell:[1,-1],height:14.7,material:'grass'});
  assert.deepEqual(terrain.occupancy([16.1,-21,14.7-16]),{cell:[1,-1,-1],material:'grass'});
  assert.equal(terrain.occupancy([16.1,-21,14.7]),null);
  assert.equal(terrain.occupancy([16.1,-21,-2]).material,'dirt');
  assert.equal(terrain.surface([80.1,0]),null);
});

test('rasterizes concave polygon and holes using cell centers and preserves gaps',()=>{
  const footprint = {polygon:[[0,0],[6,0],[6,2],[3,2],[3,5],[0,5]],
    holes:[[[1,1],[2,1],[2,3],[1,3]]]};
  const terrain = compileEnvironment({palette,operations:[fill(footprint,-1,1,'grass')]});
  assert.equal(terrain.blocks,(6*2+3*3-2)*2);
  assert.equal(terrain.surface([20,20]),null);
  assert.equal(terrain.surface([20,40]),null);
  assert.equal(terrain.surface([53,38]),null);
  assert.equal(terrain.surface([47.99,40]).height,16);
  assert.equal(expandBoxes(terrain.cuboids()).size,terrain.blocks);
});

test('subtraction exposes cave floors, keeps the roof and supports ceilings and fluid cells',()=>{
  const area=rect([-4,-4],[4,4]), passage=rect([-1,-4],[2,0]);
  const sphere={op:'cut',ellipsoid:{center:[.5,.5,1.5],radii:[2.3,2.1,2.4]}};
  const operations=[fill(area,-3,5,'stone'),cut(passage,0,3),sphere];
  const terrain = compileEnvironment({palette,operations});
  assert.equal(terrain.surface([3,-38]).height,80);
  assert.deepEqual(terrain.surface([3,-38],{atOrBelow:79}),{cell:[0,-3],height:0,material:'stone'});
  assert.equal(terrain.occupancy([3,-38,8]),null);
  assert.equal(terrain.occupancy([3,8,15]),null);
  assert.equal(terrain.occupancy([3,8,65]).material,'stone');
  assert.equal(terrain.occupancy([50,8,21]).material,'stone');
  const river = compileEnvironment({palette,operations:[
    fill(area,-2,0,'dirt'),fill(rect([0,-4],[2,4]),0,1,'water')]});
  assert.equal(river.surface([10,10]).material,'water');
  assert.equal(river.surface([10,10],{supported:true}),null);
  assert.equal(river.surface([-1,10],{supported:true}).height,0);
  const result = queryEnvironment({palette,operations},{queries:[
    {type:'bounds'},{type:'surface',at:[3,-38],atOrBelow:12},{type:'occupancy',at:[3,-38,8]}]});
  assert.deepEqual(result.results,[terrain.bounds,{cell:[0,-3],height:0,material:'stone'},null]);
});

test('matches an independent voxel oracle after many overlapping fills, layered overwrites and cuts',()=>{
  let state = 50381;
  function pick(n) {
    state = (Math.imul(state,1664525)+1013904223)>>>0;
    return Math.floor(state/0x100000000*n);
  }
  for (let iteration=0;iteration<20;iteration++) {
    const expected = new Map(), operations = [];
    for (let i=0;i<25;i++) {
      const x=pick(10)-5,y=pick(10)-5,z=pick(8)-4;
      const w=1+pick(6),h=1+pick(6),d=1+pick(6),area=rect([x,y],[x+w,y+h]);
      const subtract = pick(4)===0;
      const op = subtract ? cut(area,z,z+d) : fill(area,z,z+d,'grass');
      if (!subtract) op.layers = [{material:'grass',depth:1},{material:'stone'}];
      operations.push(op);
      for (let a=x;a<x+w;a++) for (let b=y;b<y+h;b++) for (let c=z;c<z+d;c++) {
        const key = [a,b,c].join(',');
        if (subtract) expected.delete(key);
        else expected.set(key,c===z+d-1?'grass':'stone');
      }
    }
    const terrain = compileEnvironment({palette,operations});
    assert.equal(terrain.blocks,expected.size);
    assert.deepEqual(expandBoxes(terrain.cuboids()),expected);
    for (const [coords,material] of expected)
      assert.equal(terrain.occupancy(coords.split(',').map(n=>16*Number(n)+8)).material,material);
  }
});

test('ramps, jitter, weighted layers and spaced vegetation are deterministic',()=>{
  const area = rect([-5,-4],[5,4]);
  const op = fill(area,-4,{axis:'y',from:0,to:6,run:2},'grass');
  const terrain = compileEnvironment({palette,operations:[op]});
  assert.deepEqual([-4,-3,-2,-1,0,1,2,3].map(y=>terrain.surface([10,y*16+3]).height),[0,0,32,32,64,64,96,96]);
  const reverse = compileEnvironment({palette,operations:[{...op,top:{axis:'y',from:6,to:0,run:2}}]});
  assert.deepEqual([-4,-3,-2,-1,0,1,2,3].map(y=>reverse.surface([10,y*16+3]).height),[96,96,64,64,32,32,0,0]);
  const spec = {palette,seed:'seed-a',operations:[{...op,jitter:2,layers:[{material:{grass:2,dirt:1},depth:1},{material:'stone'}]}],
    scatter:[{footprint:area,object:{native},count:6,minSpacing:2,materials:['grass']}]};
  const first = expandEnvironment(spec,[]);
  assert.deepEqual(expandEnvironment(structuredClone(spec),[]),first);
  assert.notDeepEqual(expandEnvironment({...spec,seed:'seed-b'},[]).objects,first.objects);
  const ground = compileEnvironment(spec), plants = first.objects.slice(0,6);
  for (const [i,plant] of plants.entries()) {
    const [x,y,z] = plant.position;
    assert.equal(ground.surface([x,y]).material,'grass');
    assert.equal(ground.surface([x,y]).height,z);
    for (const other of plants.slice(i+1)) assert(Math.hypot(x-other.position[0],y-other.position[1])>=32);
  }
});

test('guards empty/outside placement, malformed geometry, impossible scatter and explicit placement conflicts',()=>{
  const area=rect([0,0],[2,2]), op=fill(area,-1,0,'grass'), spec={palette,operations:[op]};
  assert.equal(compileEnvironment({...spec,operations:[op,cut(area,-1,0)]}).bounds,null);
  assert.throws(()=>expandEnvironment(spec,[{native,ground:{at:[32,8]}}]),/No supporting terrain/);
  assert.throws(()=>expandEnvironment(spec,[{native,position:[0,0,0],ground:{at:[8,8]}}]),/requires a root object/);
  assert.throws(()=>expandEnvironment({...spec,scatter:[{footprint:area,object:{native},count:3,minSpacing:10}]},[]),/could place 1 of 3/);
  assert.throws(()=>compileEnvironment({...spec,operations:[{...op,layers:[{material:'missing'}]}]}),/known material/);
  assert.throws(()=>compileEnvironment({...spec,operations:[{...op,layers:[{material:'grass',depth:1}]}]}),/no depth/);
  assert.throws(()=>compileEnvironment({...spec,operations:[fill(rect([0,0],[10000,10000]),-1,0,'grass')]}),/scan limit/);
  assert.throws(()=>queryEnvironment(spec,{queries:[{type:'surface',at:[1,2],atOrBelow:'?' }]}),/finite atOrBelow/);
});

test('OP builder resolves a transformed custom-model ground anchor and reuses its build receipt',()=>{
  const manifest = path.join(scratch,'scene.json'), catalog = path.join(scratch,'catalog.json');
  const project = path.join(scratch,'build','Scene.miproject');
  const spec = read(path.join(fixtures,'catalog.example.json'));
  spec.assets['survey-post'].directory = fixtures;
  save(catalog,spec);
  const anchor=[3,-2,4], rotation=[15,20,35], scale=[1.5,2,1];
  save(manifest,{name:'Ground anchor',objects:[{id:'model',asset:'survey-post',rotation,scale,
    ground:{at:[11.5,9.3],offset:2,anchor}}],
    environment:{palette,operations:[fill(rect([0,0],[3,3]),-2,2,'grass')]}});
  const built = build(manifest,catalog,project);
  assert.deepEqual(built.environment,{bounds:{from:[0,0,-32],to:[48,48,32]},blocks:36,cuboids:1,groundPlacements:1,scattered:0});
  assert.equal(built.timelineCount,4);
  const actual = read(project);
  const pose = actual.timelines.find(t=>t.id==='scene_model').keyframes['0'];
  const transformed = scaledAnchor(anchor,scale,rotation);
  assert(['X','Y','Z'].every((axis,i)=>Math.abs(pose['POS_'+axis]+transformed[i]-[11.5,9.3,34][i])<1e-10));
  assert.equal(build(manifest,catalog,project).environmentMs,0);
  const moved = path.join(scratch,'moved.json');
  preset('hero',manifest,moved);
  assert.equal(read(moved).objects[0].position,undefined);
  assert.deepEqual(read(moved).objects[0].ground.at,[11.5,9.3]);
});

test('generated terrain coexists with staged scenery and validates every palette entry',()=>{
  const filename = fileURLToPath(new URL('../assets/scenery-steps.schematic',import.meta.url));
  const manifest = path.join(scratch,'mixed.json'), project = path.join(scratch,'mixed','Scene.miproject');
  const scene = {
    name:'Mixed with scenery',
    environment:{palette,operations:[fill(rect([0,0],[2,2]),-1,0,'grass')],
      scatter:[{footprint:rect([0,0],[2,2]),count:1,object:{scenery:{file:filename}}}]}
  };
  save(manifest,scene);
  const built = build(manifest,project);
  assert.equal(built.timelineCount,3);
  assert.equal(built.scenery.length,1);
  assert.equal(built.environment.scattered,1);
  assert(fs.existsSync(path.join(path.dirname(project),built.scenery[0].filename)));
  scene.environment.palette={...palette,typo:{id:'minecraft:stone',state:{fake:'bad'}}};
  save(manifest,scene);
  assert.throws(()=>build(manifest,project),/Unknown state "fake"/);
});
