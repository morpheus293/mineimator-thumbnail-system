import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {preflight,frameProjection} from '../scripts/preflight.mjs';
import {sceneTransforms} from '../scripts/native-transform.mjs';

const audit=process.env.MIT_CLAYMORE_AUDIT;
const work=process.env.MIT_NATIVE_WORK;
const cli=fileURLToPath(new URL('../scripts/thumbnail.mjs',import.meta.url));
const oracle=fileURLToPath(new URL('./native-silhouette.py',import.meta.url));
const replacementMask=fileURLToPath(new URL('./native-replacement-mask.py',import.meta.url));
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
  const replacementSource=path.join(audit,'work/original-fit/Scene.miproject');
  const replacementOp={
    model:path.join(source,project.resources[0].filename),
    source:{grip:[.5,.5,.5],tip:[15.5,.5,15.5],guard:[4,.5,5]},
    target:{grip:calibration.grip,tip:calibration.tip,guard:calibration.guard},
  };
  const swapped=revise(replacementSource,'replacement',{op:'replaceItemModel',...replacementOp});
  assert.ok(swapped.receipt.operations[0].thicknessWorld>.375);
  assert.ok(swapped.receipt.operations[0].landmarkErrorsPx.every(error=>error<=2));
  const replacementProject=read(replacementSource);
  const replacementRoot=replacementProject.timelines.find(t=>t.id===id);
  const originalTransform=sceneTransforms(replacementProject)(replacementRoot);
  const {projectPoint:replacementProjectPoint}=frameProjection(replacementProject);
  const sourcePoints={grip:replacementOp.source.grip,tip:replacementOp.source.tip,guard:replacementOp.source.guard};
  const expectedSwapLandmarks=Object.fromEntries(Object.entries(sourcePoints).map(([name,value])=>{
    const projected=replacementProjectPoint(originalTransform.point(value));
    return [name,projected.pixel];
  }));
  const replacementBackground=path.join(dir,'replacement-background.miproject');
  save(replacementBackground,{...replacementProject,timelines:[replacementProject.timelines.find(t=>t.id===replacementProject.project.view_main_camera)],templates:[],resources:[]});
  const swapBackgroundPng=render(replacementBackground,'replacement-background',[{at:[0.74431,-35.26793,189.37746]}]);
  const swapSilhouette=JSON.parse(execFileSync('python',[replacementMask,'silhouette',swapBackgroundPng,swapped.png,
    JSON.stringify(expectedSwapLandmarks)],{encoding:'utf8'}));
  const predictedBounds=swapped.receipt.preflight.subjects[0].pixelBounds;
  for(const [index,value] of [predictedBounds.min[0],predictedBounds.min[1],predictedBounds.max[0],predictedBounds.max[1]].entries())
    assert.ok(Math.abs(swapSilhouette.bbox[index]-value)<=2,
      JSON.stringify({index,observed:swapSilhouette.bbox,projected:predictedBounds}));
  for(const [name,inside] of Object.entries(swapSilhouette.inside))
    assert.equal(inside,true,'Expected textured swap landmark '+name+' to be visible in the native render');
  const markerModel=read(path.join(source,project.resources[0].filename));
  markerModel.name='Landmark replacement markers';
  markerModel.texture='markers.png';
  markerModel.texture_size=[128,128];
  const markerTargets=[
    ['grip',replacementOp.target.grip,[16,20]],
    ['tip',replacementOp.target.tip,[56,20]],
    ['guard',replacementOp.target.guard,[96,20]],
  ];
  const half=1;
  markerModel.parts=[{name:'landmark_markers',position:[0,0,0],shapes:markerTargets.map(([,runtime,uv])=>{
    const center=[runtime[0],runtime[2],runtime[1]];
    return {type:'block',from:center.map(value=>value-half),to:center.map(value=>value+half),uv};
  })}];
  save(path.join(dir,'markers.mimodel'),markerModel);
  execFileSync('python',['-c',
    'from PIL import Image, ImageDraw; import sys; im=Image.new("RGB",(128,128)); d=ImageDraw.Draw(im); [d.rectangle((7+i*40,10,26+i*40,30), fill=c) for i,c in enumerate(("red","lime","blue"))]; im.save(sys.argv[1])',
    path.join(dir,'markers.png')]);
  const markerSwap=revise(replacementSource,'replacement-markers',{
    op:'replaceItemModel',...replacementOp,model:path.join(dir,'markers.mimodel')});
  assert.ok(markerSwap.receipt.operations[0].landmarkErrorsPx.every(error=>error<=2));
  const markerRaster=JSON.parse(execFileSync('python',[replacementMask,'colors',markerSwap.png],{encoding:'utf8'}));
  const markerExpected={grip:expectedSwapLandmarks.grip,tip:expectedSwapLandmarks.tip,guard:expectedSwapLandmarks.guard};
  const markerErrors={};
  for(const [name,color] of [['grip','red'],['tip','green'],['guard','blue']]){
    const observed=markerRaster[color].centroid;
    assert.ok(observed,'Expected '+color+' replacement marker to be present');
    assert.ok(markerRaster[color].pixels>100,JSON.stringify(markerRaster[color]));
    markerErrors[name]=Math.hypot(observed[0]-markerExpected[name][0],observed[1]-markerExpected[name][1]);
    assert.ok(markerErrors[name]<=2,JSON.stringify({name,color,observed,expected:markerExpected[name],error:markerErrors[name]}));
  }
  const masks=JSON.parse(execFileSync('python',[oracle,bg,before,combined.png,twisted.png,reversed.png],{encoding:'utf8'}));
  assert.equal(masks[before].bounds[1],0);
  for(const frame of [combined,twisted,reversed]){
    const {center,height,bounds}=masks[frame.png];
    assert.ok(Math.abs(center[0]-.61)<=.005&&Math.abs(center[1]-.5)<=.005);
    assert.ok(Math.abs(height-.74)<=.01);
    assert.ok(bounds[0]>0&&bounds[1]>0&&bounds[2]<3840&&bounds[3]<2160);
  }
  assert.deepEqual(masks[combined.png],masks[reversed.png]);
  const combinedBytes=fs.readFileSync(combined.png), reversedBytes=fs.readFileSync(reversed.png);
  assert.ok(combinedBytes.equals(reversedBytes),'Reversing the twist must reproduce the pre-twist PNG bytes');
  const sha256=value=>crypto.createHash('sha256').update(value).digest('hex');
  assert.equal(sha256(combinedBytes),sha256(reversedBytes));
  const replacementRaster={
    geometricLandmarkErrorsPx:swapped.receipt.operations[0].landmarkErrorsPx,
    textured:{bounds:swapSilhouette.bbox,projectedBounds:predictedBounds,inside:swapSilhouette.inside,expected:expectedSwapLandmarks},
    markers:{expected:markerExpected,observed:Object.fromEntries(['grip','tip','guard'].map((name,i)=>[name,markerRaster[['red','green','blue'][i]]])),errors:markerErrors},
  };
  save(path.join(dir,'results.json'),{masks,replacementRaster,reversedSha256:sha256(combinedBytes),
    elapsedMs:performance.now()-start,commands:tests.length,
    renders:tests.filter(r=>r.render).length,
    receipts:tests.map(r=>({project:r.project,render:r.render,timings:r.timings,
      nativeRenderMs:r.nativeRenderMs,bridgeCalls:r.bridgeCalls,verification:r.verification}))});
});

