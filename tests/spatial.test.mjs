import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const cli = fileURLToPath(new URL('../scripts/thumbnail.mjs', import.meta.url));
const historical = process.env.MURASAMA_RUN;
const scene = stage => path.join(historical,'work',stage,'Scene.miproject');
function run(t, command, project, request, ...args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'mine-spatial-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const requestFile = path.join(dir,'query.json');
  fs.writeFileSync(requestFile,JSON.stringify(request));
  const result = spawnSync(process.execPath,[cli,command,project,requestFile,...args],{encoding:'utf8'});
  return {status:result.status,data:JSON.parse(result.stdout || result.stderr)};
}
function query(t, project, queries) {
  const {status,data}=run(t,'spatial-query',project,{queries});
  assert.equal(status,0,JSON.stringify(data));
  return data.results;
}
test('asymmetric world selection uses the X extent and the inverse preserves negative cells', t => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mine-world-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const manifest=path.join(dir,'scene.json');
  fs.writeFileSync(manifest,JSON.stringify({world:{region:'.',from:[-17,60,-33],to:[-10,64,-22],position:[4,8,12]}}));
  const answers=query(t,manifest,[
    {type:'world-to-scene',at:[-17,60,-33]},
    {type:'world-to-scene',at:[1,0,0],direction:true},
    {type:'scene-to-world',at:[12,112,20]},
    {type:'occupancy',at:[12,112,20]},
    {type:'occupancy',at:[180,112,20]}
  ]);
  assert.deepEqual(answers[0].point,[4,120,12]);
  assert.deepEqual(answers[1].point,[0,-16,0]);
  assert.deepEqual(answers[2].cell,[-17,60,-33]);
  assert.equal(answers[3].status,'unknown');
  assert.equal(answers[4].status,'clear');
});
test('historical Anvil targets, support and finite visibility segments', {skip:!historical}, t=>{
  const cases=[
    ['import-final',[0,0,8],[-434,71,-469],'blocked',null],
    ['verified-import',[-16,0,8],[-434,71,-470],'blocked',null],
    ['corrected-world',[-16,16,8],[-435,71,-470],'clear',0]
  ];
  for (const [stage,at,cell,expected,height] of cases) {
    const project=JSON.parse(fs.readFileSync(scene(stage)));
    const v=project.timelines.find(x=>x.id==='t1').keyframes[0];
    const [identity,support,ray]=query(t,scene(stage),[
      {type:'occupancy',at},{type:'support',at},
      {type:'clearance',from:[v.POS_X,v.POS_Y,v.POS_Z],to:at}
    ]);
    assert.deepEqual(identity.cell,cell);
    assert.equal(identity.block,expected==='blocked'?'minecraft:grass_block':'minecraft:air');
    assert.equal(identity.status,expected);
    assert.equal(support.height,height);
    assert.equal(ray.status,expected);
  }
});
test('edited procedural repeat intersects the earlier hero position', {skip:!historical}, t=>{
  const [inside,outside]=query(t,scene('shoulder-verified'),[
    {type:'occupancy',at:[10.3,-15,3]},{type:'occupancy',at:[9.4,-29,10.8]}
  ]);
  assert.equal(inside.status,'blocked');
  assert.equal(inside.id,'t5');
  assert.equal(outside.status,'clear');
});

test('generated terrain shares occupancy, contact elevation and clearance queries', t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mine-environment-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const manifest=path.join(dir,'scene.json');
  fs.writeFileSync(manifest,JSON.stringify({environment:{
    origin:[32,-16,4],
    palette:{floor:{id:'minecraft:stone'}},
    operations:[{op:'fill',footprint:{rect:{from:[0,0],to:[2,2]}},fromZ:0,top:1,layers:[{material:'floor'}]}]
  }}));
  const [inside,floor,ray]=query(t,manifest,[
    {type:'occupancy',at:[36,-12,10]},
    {type:'support',at:[36,-12,28]},
    {type:'clearance',from:[36,-12,28],to:[36,-12,8]}
  ]);
  assert.equal(inside.status,'blocked');
  assert.equal(floor.height,20);
  assert.equal(ray.status,'blocked');
});

test('preflight detects terrain distortion and matches historical camera projections', {skip:!historical}, t=>{
  for(const [stage,ids] of [
    ['packed',[]],['framing',['t5']],['published-reframe',['t5']],
    ['shoulder-verified',['t3','t4','t5']],['pit-delivery',['t3','t4','t5']]
  ]){
    const {status,data}=run(t,'preflight',scene(stage),{
      subjects:stage==='pit-delivery'?[{at:[61,-40,27.68]}]:[]
    });
    assert.equal(status,0,JSON.stringify(data));
    assert.deepEqual(data.terrain.filter(v=>v.status==='distorted').map(v=>v.id),ids);
    if(stage==='pit-delivery')assert.ok(Math.abs(data.subjects[0].samples[0].pixel[1]/10.8-28)<.2);
  }
  for(const [stage,y,status] of [
    ['import-final',538.7,'blocked'],['verified-import',517.8,'blocked'],['corrected-world',517.8,'clear']
  ]){
    const {status:exit,data}=run(t,'preflight',scene(stage),{subjects:[{id:'scene_murasama',requireAir:true}]});
    assert.equal(exit,0);
    const sample=data.subjects[0].samples[0];
    assert.ok(Math.abs(sample.pixel[0]-960)<1);
    assert.ok(Math.abs(sample.pixel[1]-y)<1);
    assert.equal(sample.visibility.status,status);
    assert.equal(data.ok,status==='clear');
  }
});

test('preflight differentiates an empty subject behind a wall and a partial-block unknown', t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mine-wall-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'scene.miproject');
  const p={format:34,project:{video_width:1920,video_height:1080,view_main_camera:'c'},
    templates:[{id:'wall',block:{name:'stone'}}],resources:[],timelines:[
      {id:'c',type:'camera',keyframes:{0:{POS_Z:8,CAM_FOV:47}}},
      {id:'wall',type:'block',temp:'wall',keyframes:{0:{POS_Y:20}}}
    ]};
  const request={subjects:[{at:[0,40,8],requireAir:true,requireVisible:true}]};
  fs.writeFileSync(file,JSON.stringify(p));
  let {status,data}=run(t,'preflight',file,request);
  assert.equal(status,0);
  assert.equal(data.subjects[0].occupancy.status,'clear');
  assert.equal(data.subjects[0].samples[0].visibility.hit.id,'wall');
  assert.equal(data.subjects[0].samples[0].visibility.status,'blocked');
  p.templates[0].block.name='oak_stairs';
  fs.writeFileSync(file,JSON.stringify(p));
  ({status,data}=run(t,'preflight',file,request));
  assert.equal(status,0);
  assert.equal(data.subjects[0].samples[0].visibility.status,'unknown');
  assert.equal(data.ok,false);
});

test('preflight separates near/far clipping, edge clipping and allowed crop', t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mine-camera-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const project=path.join(dir,'scene.miproject');
  fs.writeFileSync(project,JSON.stringify({
    format:34,project:{video_width:800,video_height:600,view_main_camera:'c'},
    templates:[],resources:[],timelines:[{id:'c',type:'camera',keyframes:{0:{CAM_FOV:90}}}]
  }));
  const {status,data}=run(t,'preflight',project,{near:1,far:10,subjects:[
    {at:[0,5,0],offsets:[[0,0,0],[-10,0,0]],allowCrop:true},
    {at:[0,.5,0]},{at:[0,11,0]},{at:[0,-1,0]}
  ]});
  assert.equal(status,0);
  assert.equal(data.subjects[0].ok,true);
  assert.deepEqual(data.subjects[0].samples.map(s=>s.clip),['inside','frame']);
  assert.deepEqual(data.subjects.slice(1).map(s=>s.samples[0].clip),['near','far','behind']);
});

test('revision checks proposed placement before saving or rendering', {skip:!historical}, t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mine-revision-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const out=path.join(dir,'scene.miproject'),png=path.join(dir,'frame.png');
  const {status,data}=run(t,'revise',scene('corrected-world'),{
    schema:1,operations:[{op:'transform',id:'scene_murasama',position:[0,0,8]}],
    preflight:{subjects:[{id:'scene_murasama',requireAir:true}]}
  },out,png);
  assert.equal(status,1);
  assert.match(data.error,/Preflight failed/);
  assert.equal(data.preflight.subjects[0].occupancy.block,'minecraft:grass_block');
  assert.deepEqual(fs.readdirSync(dir),[]);
});

test('project-only receipts preserve intended 2x sampling and all changed IDs', {skip:!historical}, t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mine-receipt-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const out=path.join(dir,'scene.miproject');
  const spec={schema:1,operations:[
    {op:'transform',id:'scene_murasama',position:[-16,16,8]},
    {op:'blobShadow',id:'scene_murasama',position:[-16,16,0],groundZ:0}
  ],preflight:{subjects:[{id:'scene_murasama',requireAir:true,requireVisible:true}]}};
  const {status,data}=run(t,'revise',scene('corrected-world'),spec,out);
  assert.equal(status,0,JSON.stringify(data));
  const receipt=JSON.parse(fs.readFileSync(out+'.revision.json'));
  assert.equal(receipt.rendered,false);
  assert.equal(receipt.timings.renderingMs,0);
  assert.equal(receipt.supersampling,2);
  assert.equal(receipt.preflight.ok,true);
  assert.deepEqual(receipt.preflightRequest,spec.preflight);
  assert.deepEqual(receipt.operations.map(r=>[r.op,r.id]),[
    ['transform','scene_murasama'],['blobShadow','scene_murasama']
  ]);
  const second=path.join(dir,'second.miproject');
  assert.equal(run(t,'revise',out,{schema:1,operations:[]},second).data.supersampling,2);
  const third=path.join(dir,'third.miproject');
  assert.equal(run(t,'revise',out,{schema:1,operations:[],render:{supersampling:1}},third).data.supersampling,1);
});
