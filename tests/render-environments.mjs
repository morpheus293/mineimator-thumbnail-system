// Run with a warm or launchable Extended bridge. Each fixture is an ordinary scene manifest.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build, read, render} from '../scripts/thumbnail.mjs';
import {compileEnvironment} from '../scripts/environment.mjs';
import {revise} from '../scripts/production.mjs';

const output = process.argv[2] && path.resolve(process.argv[2]);
if (!output) throw Error('Usage: node render-environments.mjs NEW_OUTPUT_DIRECTORY');
const fixtures = fileURLToPath(new URL('../assets/environments',import.meta.url));
const save = (file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2));
const data = {
  field:{surface:[[[0,0],0,'grass']], occupied:[[[0,0,-17],'dirt'],[[112,0,-1],null]]},
  excavation:{surface:[[[0,0],-80,'stone'],[[90,12],16,'grass']],
    occupied:[[[0,0,-79],null],[[95,10,-3],'dirt'],[[95,10,-36],'stone']]},
  hillside:{surface:[[[0,-70],-16],[[0,0],16],[[0,68],48]],
    occupied:[[[100,-70,-40],null],[[1,10,-34],'stone']]},
  cave:{surface:[[[5,-47],80,'grass'],[[5,-47],-16,'stone',32]],
    occupied:[[[5,-47,16],null],[[55,-47,16],'stone'],[[0,16,10],null]]},
  river:{surface:[[[5,0],-16,'water'],[[-65,4],16,'grass'],[[65,4],16,'grass'],[[36,0],0,'sand']],
    occupied:[[[0,0,-20],'water'],[[0,0,-36],'sand'],[[0,0,0],null]]},
  platform:{surface:[[[5,23],48,'masonry'],[[67,-17],0,'grass'],[[5,-54],16,'masonry'],[[5,-41],32,'masonry']],
    occupied:[[[5,23,25],'stone'],[[5,23,47],'masonry'],[[67,-17,10],null]]}
};

fs.mkdirSync(output);
const catalog = read(path.join(fixtures,'catalog.example.json'));
for (const entry of Object.values(catalog.assets)) entry.directory = path.resolve(fixtures,entry.directory);
const catalogFile = path.join(output,'catalog.json');
save(catalogFile,catalog);
const empty = path.join(output,'empty.json');
const template = read(path.join(fixtures,'field.json'));
save(empty,{name:'Empty render control',size:template.size,camera:template.camera,
  background:{...template.background,ground_show:false},objects:[]});
const blankProject = path.join(output,'empty.miproject');
build(empty,blankProject);
const blank = await render(blankProject,path.join(output,'empty.png'));

const summary = {};
for (const [name,test] of Object.entries(data)) {
  const scene = path.join(fixtures,name+'.json');
  const directory = path.join(output,name);
  const project = path.join(directory,'Scene.miproject');
  const terrain = compileEnvironment(read(scene).environment);
  const started = performance.now();
  const built = name==='platform' ? build(scene,catalogFile,project) : build(scene,project);
  const buildMs = performance.now()-started;
  const actual = read(project);
  for (const [at,height,material,atOrBelow] of test.surface) {
    const top = terrain.surface(at,{atOrBelow});
    assert.equal(top?.height,height,name+' surface at '+at);
    if (material) assert.equal(top.material,material,name+' surface material at '+at);
  }
  for (const [at,material] of test.occupied)
    assert.equal(terrain.occupancy(at)?.material ?? null,material,name+' occupancy at '+at);

  const blocks = new Set(), templates = new Map(actual.templates.map(t=>[t.id,t]));
  for (const timeline of actual.timelines.filter(t=>t.name.startsWith('Terrain · '))) {
    const material = timeline.name.slice('Terrain · '.length);
    const v = timeline.keyframes['0'];
    const [x,z,y] = templates.get(timeline.temp).block.repeat;
    const low = [v.POS_X-8*x,v.POS_Y-8*y,v.POS_Z];
    for (let k=0;k<z;k++) for (let j=0;j<y;j++) for (let i=0;i<x;i++) {
      const center = low.map((n,a)=>n+16*[i,j,k][a]+8);
      assert(!blocks.has(String(center)),name+' overlaps native cells');
      assert.equal(terrain.occupancy(center)?.material,material,name+' native material or continuity at '+center);
      blocks.add(String(center));
    }
  }
  assert.equal(blocks.size,built.environment.blocks,name+' occupancy coverage');
  assert.equal(actual.background.ground_show,false);
  if (name === 'river') assert.equal(terrain.surface([5,0],{supported:true}),null);
  if (name === 'platform') {
    const positions = Object.fromEntries(actual.timelines.filter(t=>t.id.startsWith('scene_')).map(t=>[t.id,t.keyframes['0']]));
    for (const [id,x,y,z] of [['steve',5,23,48],['pig',67,-17,0],['post-upper',-30,19,44],['post-lower',67,-58,-5]]) {
      const {POS_X,POS_Y,POS_Z} = positions['scene_'+id];
      assert.deepEqual([POS_X,POS_Y,POS_Z],[x,y,z],id+' native timeline ground placement');
    }
  }
  const image = await render(project,path.join(directory,name+'.png'));
  assert.notEqual(image.sha256,blank.sha256,name+' must render visible geometry');
  const hit = name==='platform' ? build(scene,catalogFile,project) : build(scene,project);
  assert(hit.cacheHit);
  assert.equal(hit.environmentMs,0);
  summary[name] = {built,buildMs,render:image,cacheCheckMs:hit.cacheCheckMs,
    queriesChecked:test.surface.length+test.occupied.length,verifiedNativeCells:blocks.size};
  console.log(name, JSON.stringify({cuboids:built.environment.cuboids,timelines:built.timelineCount,
    geometryMs:built.environmentMs,openMs:image.projectOpenMs,renderMs:image.nativeRenderMs}));
}

// Reopen a new copy with only the project's staged sibling files.
const revision = path.join(output,'revision.json');
save(revision,{schema:1,operations:[]});
const source = summary.platform.built;
const platform = read(path.join(fixtures,'platform.json'));
for (const id of ['post-upper','post-lower']) {
  const manifest = path.join(output,'without-'+id+'.json');
  save(manifest,{...platform,objects:platform.objects.filter(object=>object.id!==id)});
  const control = path.join(output,'without-'+id,'Scene.miproject');
  build(manifest,catalogFile,control);
  const rendered = await render(control,path.join(path.dirname(control),'control.png'));
  assert.notEqual(rendered.sha256,summary.platform.render.sha256,id+' must contribute visible geometry');
}
const reopened = await revise(source.project,revision,path.join(output,'relocated','Scene.miproject'),
  path.join(output,'relocated','reopened.png'));
for (const filename of source.dependencies) {
  assert.deepEqual(fs.readFileSync(path.join(path.dirname(source.project),filename)),
    fs.readFileSync(path.join(path.dirname(reopened.project),filename)));
}
assert.equal(reopened.sha256,summary.platform.render.sha256,'Portable character and custom resources must render identically');
summary.relocated = {copied:source.dependencies,render:reopened};
save(path.join(output,'results.json'),summary);
