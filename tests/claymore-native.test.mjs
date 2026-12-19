import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {preflight} from '../scripts/preflight.mjs';

const audit=process.env.MIT_CLAYMORE_AUDIT;
const work=process.env.MIT_NATIVE_WORK;
const cli=fileURLToPath(new URL('../scripts/thumbnail.mjs',import.meta.url));
const oracle=fileURLToPath(new URL('./native-silhouette.py',import.meta.url));
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const save=(f,value)=>fs.writeFileSync(f,JSON.stringify(value));
const invoke=(...args)=>JSON.parse(execFileSync(process.execPath,[cli,...args],{encoding:'utf8'}));
const id='scene_claymore';
const calibration={grip:[-1,-1,-15],tip:[-31,-1,15],guard:[-8,-1,-6],front:[0,-1,0],edge:[1,0,1]};

test('Claymore native position, inclination, twist, reverse and replacement', {
  skip:!audit||!work||process.env.MIT_NATIVE_CLAYMORE!=='1',timeout:120000,
},()=>{
  const start=performance.now();
  const dir=fs.mkdtempSync(path.join(path.resolve(work),'native-claymore-'));
  const source=path.join(audit,'outputs/Claymore Reference Layout');
  const project=read(path.join(source,'Scene.miproject'));
  const root=project.timelines.find(t=>t.id===id);
  const camera=project.timelines.find(t=>t.id===project.project.view_main_camera);
  project.timelines=project.timelines.filter(t=>t.id===id||t.id===camera.id||t.part_of===id);
  project.templates=project.templates.filter(t=>t.id===root.temp);
  project.resources=project.resources.filter(r=>r.id===project.templates[0].model);
  for(const name of fs.readdirSync(source).filter(n=>/^better.*\.(mimodel|png)$/.test(n)))
    fs.copyFileSync(path.join(source,name),path.join(dir,name));
  const input=path.join(dir,'input.miproject');
  save(input,project);
  const background=path.join(dir,'background.miproject');
  save(background,{...project,timelines:[camera],templates:[],resources:[]});
  const tests=[];
  function render(inputPath,name,subjects){
    const options=path.join(dir,name+'-render.json');
    const png=path.join(dir,name+'.png');
    save(options,{preflight:{subjects}});
    tests.push(invoke('render',inputPath,png,options));
    return png;
  }
  function revise(from,name,op,exportImage=true){
    const spec=path.join(dir,name+'.json'), revised=path.join(dir,name,'Scene.miproject');
    const png=path.join(dir,name,name+'.png');
    save(spec,{schema:1,render:{supersampling:1},operations:[{id,...op}],
      preflight:{subjects:[{id,requireGeometry:true}]}});
    const receipt=invoke('revise',from,spec,revised,...(exportImage?[png]:[]));
    tests.push(receipt);
    return {project:revised,png,receipt};
  }
  const bg=render(background,'background',[{at:[1.80936,-33.87294,193.98358]}]);
  const before=render(input,'before',[{id,allowCrop:true,requireGeometry:true}]);
  assert.equal(tests.at(-1).preflight.subjects[0].geometry.wholeObjectInFrame,false);
  const position=revise(input,'position-only',{op:'poseModel',center:[.61,.5],height:.74},false);
  const inclination=revise(position.project,'inclination-only',{op:'poseModel',calibration,inclination:60},false);
  const combined=revise(input,'combined',{op:'poseModel',calibration,center:[.61,.5],height:.74,inclination:60});
  const twisted=revise(combined.project,'twist',{op:'poseModel',calibration,twist:20});
  const reversed=revise(twisted.project,'reverse',{op:'poseModel',calibration,twist:-20});
  for(const frame of [inclination,combined,twisted,reversed]){
    const measured=frame.receipt.operations[0].measured;
    assert.ok(Math.abs(measured.inclination-60)<2);
    const actual=read(frame.project);
    const withoutTransform=p=>({...p,timelines:p.timelines.map(t=>t.id===id?{...t,keyframes:{}}:t)});
    assert.deepEqual(withoutTransform(actual),withoutTransform(project));
  }
  const expected=combined.receipt.operations[0].measured;
  const changed=twisted.receipt.operations[0].measured;
  assert.ok(Math.abs(changed.twist-expected.twist-20)<2);
  assert.ok(Math.abs(reversed.receipt.operations[0].measured.twist-expected.twist)<2);
  const bad=preflight(read(twisted.project),twisted.project,{subjects:[{id,requireGeometry:true,
    orientation:{calibration,expect:{twist:expected.twist,edgeFace:expected.edgeFace}}}]});
  assert.equal(bad.ok,false);
  assert.ok(bad.subjects[0].orientation.errors.includes('twist'));
  const swapped=revise(path.join(audit,'work/original-fit/Scene.miproject'),'replacement',{
    op:'replaceItemModel',model:path.join(source,project.resources[0].filename),
    source:{grip:[.5,.5,.5],tip:[15.5,.5,15.5],guard:[4,.5,5]},
    target:{grip:calibration.grip,tip:calibration.tip,guard:calibration.guard},
  });
  assert.ok(swapped.receipt.operations[0].thicknessWorld>.375);
  assert.ok(swapped.receipt.operations[0].landmarkErrorsPx.every(error=>error<=2));
  const masks=JSON.parse(execFileSync('python',[oracle,bg,before,combined.png,twisted.png,reversed.png],{encoding:'utf8'}));
  assert.equal(masks[before].bounds[1],0);
  for(const frame of [combined,twisted,reversed]){
    const {center,height,bounds}=masks[frame.png];
    assert.ok(Math.abs(center[0]-.61)<=.005&&Math.abs(center[1]-.5)<=.005);
    assert.ok(Math.abs(height-.74)<=.01);
    assert.ok(bounds[0]>0&&bounds[1]>0&&bounds[2]<3840&&bounds[3]<2160);
  }
  assert.deepEqual(masks[combined.png],masks[reversed.png]);
  save(path.join(dir,'results.json'),{masks,elapsedMs:performance.now()-start,commands:tests.length,
    renders:tests.filter(r=>r.render).length,
    receipts:tests.map(r=>({project:r.project,render:r.render,timings:r.timings,
      nativeRenderMs:r.nativeRenderMs,bridgeCalls:r.bridgeCalls,verification:r.verification}))});
});

