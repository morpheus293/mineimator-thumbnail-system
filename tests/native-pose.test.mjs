import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {preflight,frameProjection} from '../scripts/preflight.mjs';
import {modelGeometry} from '../scripts/model-geometry.mjs';

import {poseRequirements} from '../scripts/model-pose.mjs';

const cli=fileURLToPath(new URL('../scripts/thumbnail.mjs',import.meta.url));
const mask=fileURLToPath(new URL('./native-marker-mask.py',import.meta.url));
const audit=process.env.MIT_CLAYMORE_AUDIT;
const output=process.env.MIT_NATIVE_WORK;
const save=(file,data)=>fs.writeFileSync(file,JSON.stringify(data));
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

test('orientation rejects the right framing with wrong twist, front or edge',()=>{
  const common={center:[.61,.50],height:.74,inclination:60,twist:20,
    frontFace:'front',edgeFace:'edge',edgeExposure:.32,wholeObjectInFrame:true};
  const expected={center:[.61,.50],height:.74,inclination:60,twist:20,
    frontFace:'front',edgeFace:'edge',edgeExposure:[.29,.35]};
  assert.ok(poseRequirements(common,expected).ok);
  for(const [key,value] of [['twist',0],['frontFace','back'],['edgeFace','opposite'],['edgeExposure',.09]])
    assert.deepEqual(poseRequirements({...common,[key]:value},expected).errors,[key]);
});

test('independent native 4K markers verify pivots, part offset and scale modes',
  {skip:!audit||!output, timeout:120000},()=>{
    const start=performance.now();
    const dir=fs.mkdtempSync(path.join(path.resolve(output),'native-markers-'));
    const original=read(path.join(audit,'outputs/Claymore Reference Layout/Scene.miproject'));
    const camera=original.timelines.find(t=>t.id===original.project.view_main_camera);
    camera.default_values={};
    camera.keyframes={'0':{POS_Y:-65,POS_Z:12,CAM_FOV:45}};
    const root=original.timelines.find(t=>t.id==='scene_claymore');
    const part=original.timelines.find(t=>t.part_of===root.id);
    Object.assign(root,{parent:'rig',rot_point_custom:true,rot_point:[.7,-1.1,.4],
      scale_resize:false,keyframes:{'0':{ROT_X:8,ROT_Y:-12,ROT_Z:25}}});
    Object.assign(part,{shadows:false,keyframes:{'0':{ROT_X:13,ROT_Y:9,ROT_Z:-16}}});
    const rig={id:'rig',name:'Transform rig',type:'folder',parent:'root',default_values:{},
      keyframes:{'0':{POS_Z:13,ROT_X:-9,ROT_Y:12,ROT_Z:11,SCA_X:1.4,SCA_Y:.78,SCA_Z:1.18}}};
    original.timelines=[camera,rig,root,part];
    const template=original.templates.find(t=>t.id===root.temp);
    original.templates=[template];
    original.resources=[{id:template.model,type:'model',filename:'Markers.mimodel'}];
    original.project.video_width=3840;
    original.project.video_height=2160;
    const centers=[[-5,3,-1],[0,-4,1],[6,2,2.5]];
    const half=.17;
    save(path.join(dir,'Markers.mimodel'),{name:'Spatial markers',texture:'Markers.png',texture_size:[128,128],
      parts:[{name:part.model_part_name,position:[2,1,-1],rotation:[8,-5,3],
        shapes:centers.map((center,i)=>({type:'block',from:center.map(v=>v-half),
          to:center.map(v=>v+half),uv:[16+i*40,20]}))}]});
    execFileSync('python',['-c',
      'from PIL import Image, ImageDraw; import sys; im=Image.new("RGB",(128,128)); d=ImageDraw.Draw(im); [d.rectangle((7+i*40,10,26+i*40,30), fill=c) for i,c in enumerate(("red","lime","blue"))]; im.save(sys.argv[1])',
      path.join(dir,'Markers.png')]);
    const samples=[];
    const spec={preflight:{subjects:[{id:root.id,requireGeometry:true}]}};
    const options=path.join(dir,'render.json');
    save(options,spec);
    function predicted(project,file){
      const {points}=modelGeometry(project,file,root);
      const projection=frameProjection(project);
      return centers.map((_,i)=>{
        const corners=points.slice(i*8,(i+1)*8);
        const center=corners.reduce((sum,value)=>sum.map((v,k)=>v+value[k]/8),[0,0,0]);
        return projection.projectPoint(center).pixel;
      });
    }
    for(const mode of [false,true]){
      part.scale_resize=mode;
      const project=path.join(dir,'mode-'+mode+'.miproject');
      const png=path.join(dir,'mode-'+mode+'.png');
      save(project,original);
      const exportReceipt=JSON.parse(execFileSync(process.execPath,[cli,'render',project,png,options],{encoding:'utf8'}));
      const observed=JSON.parse(execFileSync('python',[mask,png],{encoding:'utf8'}));
      const projected=predicted(original,project);
      const errors=observed.map((pixel,i)=>distance(pixel,projected[i]));
      samples.push({mode,errors,observed,projected,nativeRenderMs:exportReceipt.nativeRenderMs,
        bridgeCalls:exportReceipt.bridgeCalls});
      assert.ok(Math.max(...errors)<=2,JSON.stringify(samples.at(-1)));
      const wrong=structuredClone(original);
      wrong.timelines.find(t=>t.id===root.id).rot_point_custom=false;
      assert.ok(Math.max(...observed.map((pixel,i)=>distance(pixel,predicted(wrong,project)[i])))>2);
      assert.ok(preflight(original,project,spec.preflight).ok);
    }
    assert.ok(samples[0].projected.some((pixel,i)=>distance(pixel,samples[1].observed[i])>2),
      'The wrong scale mode must fail the independent landmark tolerance');
    const futureData=structuredClone(original);
    const futureRoot=futureData.timelines.find(t=>t.id===root.id);
    const futurePart=futureData.timelines.find(t=>t.id===part.id);
    futurePart.scale_resize=false;
    futureRoot.keyframes={'10':structuredClone(futureRoot.keyframes['0'])};
    futurePart.keyframes={'10':structuredClone(futurePart.keyframes['0'])};
    const futureProject=path.join(dir,'future.miproject'), futurePng=path.join(dir,'future.png');
    save(futureProject,futureData);
    const futureReceipt=JSON.parse(execFileSync(process.execPath,[cli,'render',futureProject,futurePng,options],{encoding:'utf8'}));
    const futureObserved=JSON.parse(execFileSync('python',[mask,futurePng],{encoding:'utf8'}));
    const futureProjected=predicted(futureData,futureProject);
    const futureErrors=futureObserved.map((pixel,i)=>distance(pixel,futureProjected[i]));
    assert.ok(Math.max(...futureErrors)<=2,JSON.stringify({futureObserved,futureProjected,futureErrors}));
    assert.ok(fs.readFileSync(futurePng).equals(fs.readFileSync(path.join(dir,'mode-false.png'))),
      'A future first keyframe must be identical to the same values keyed at frame 0');
    samples.push({mode:'future-keyframe',errors:futureErrors,observed:futureObserved,projected:futureProjected,
      nativeRenderMs:futureReceipt.nativeRenderMs,bridgeCalls:futureReceipt.bridgeCalls});
    save(path.join(dir,'results.json'),{samples,elapsedMs:performance.now()-start});
  });


test('native 4K face colors independently identify front, back and both edges',
  {skip:!audit||!output,timeout:120000},()=>{
    const dir=fs.mkdtempSync(path.join(path.resolve(output),'native-faces-'));
    const original=read(path.join(audit,'outputs/Claymore Reference Layout/Scene.miproject'));
    const camera=original.timelines.find(t=>t.id===original.project.view_main_camera);
    camera.default_values={};
    camera.keyframes={'0':{POS_Y:-52,POS_Z:12,CAM_FOV:45}};
    const root=original.timelines.find(t=>t.id==='scene_claymore');
    const part=original.timelines.find(t=>t.part_of===root.id);
    Object.assign(root,{rot_point_custom:false,default_values:{}});
    Object.assign(part,{scale_resize:false,default_values:{},keyframes:{'0':{}},shadows:false});
    original.timelines=[camera,root,part];
    const template=original.templates.find(t=>t.id===root.temp);
    original.templates=[template];
    original.resources=[{id:template.model,type:'model',filename:'Faces.mimodel'}];
    const shape={type:'block',from:[-2,-7,-1],to:[2,7,1],uv:[20,20]};
    save(path.join(dir,'Faces.mimodel'),{name:'Face identity',texture:'Faces.png',texture_size:[64,64],
      parts:[{name:part.model_part_name,position:[0,0,0],shapes:[shape]}]});
    execFileSync('python',['-c',
      'from PIL import Image, ImageDraw; import sys; im=Image.new("RGB",(64,64),(55,55,55)); d=ImageDraw.Draw(im); [d.rectangle((a,20,b,33),fill=c) for a,b,c in [(18,19,"blue"),(20,23,"cyan"),(24,25,"lime"),(26,29,"red")]]; im.save(sys.argv[1])',
      path.join(dir,'Faces.png')]);
    const calibration={grip:[0,0,-6],tip:[0,0,6],front:[0,-1,0],edge:[1,0,0]};
    const mask=fileURLToPath(new URL('./native-face-mask.py',import.meta.url));
    const observed=[];
    function quadArea(corners){
      return Math.abs(corners.reduce((sum,[x,y],i)=>{
        const [nx,ny]=corners[(i+1)%corners.length];
        return sum+x*ny-y*nx;
      },0))/2;
    }
    for(const [yaw,front,edge] of [[28,'front','edge'],[-28,'front','opposite'],[152,'back','edge']]){
      root.keyframes={'0':{POS_Z:12,ROT_X:-7,ROT_Z:yaw}};
      const project=path.join(dir,'yaw'+yaw+'.miproject');
      const png=project.replace('.miproject','.png'), options=project+'.json';
      save(project,original);
      const spec={subjects:[{id:root.id,requireGeometry:true,orientation:{calibration,expect:{frontFace:front,edgeFace:edge}}}]};
      save(options,{preflight:spec});
      const result=JSON.parse(execFileSync(process.execPath,[cli,'render',project,png,options],{encoding:'utf8'}));
      const counts=JSON.parse(execFileSync('python',[mask,png],{encoding:'utf8'}));
      const {transform}=modelGeometry(original,project,root);
      const {projectPoint,cam}=frameProjection(original);
      const quad=([axis,fixed,span])=>quadArea([[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,z])=>{
        const model=[a*span,a*span,z*7];
        model[axis]=fixed;
        return projectPoint(transform.point(model)).pixel;
      }));
      const measured=result.preflight.subjects[0].orientation.measured;
      const lengths=[0,1,2].map(axis=>Math.hypot(...transform.world.linear.map(row=>row[axis])));
      const faceOnArea=([axis,fixed])=>{
        const center=transform.point([0,0,0].map((value,i)=>i===axis?fixed:value));
        const halfWidth=axis===1?2*lengths[0]:lengths[1];
        const halfHeight=7*lengths[2];
        return quadArea([[1,1],[1,-1],[-1,-1],[-1,1]].map(([a,b])=>{
          const at=center.map((value,i)=>value+cam.right[i]*a*halfWidth+cam.up[i]*b*halfHeight);
          return projectPoint(at).pixel;
        }));
      };
      const expected={front:[1,-1,2],back:[1,1,2],edge:[0,2,1],opposite:[0,-2,1]};
      for(const name of [front,edge]){
        const area=quad(expected[name]);
        assert.ok(Math.abs(counts[name]/area-1)<.05,JSON.stringify({yaw,name,counts,area}));
        const exposure=name==='front'||name==='back'?measured.frontExposure:measured.edgeExposure;
        const fullArea=faceOnArea(expected[name]);
        assert.ok(Math.abs(counts[name]/fullArea-exposure)<.05,
          JSON.stringify({yaw,name,counts,fullArea,exposure,rasterExposure:counts[name]/fullArea}));
      }
      for(const name of Object.keys(counts).filter(name=>name!==front&&name!==edge))
        assert.equal(counts[name],0);
      observed.push({yaw,front,edge,counts,frontProjectedArea:quad(expected[front]),
        edgeProjectedArea:quad(expected[edge]),frontExposure:measured.frontExposure,
        edgeExposure:measured.edgeExposure,
        rasterFrontExposure:counts[front]/faceOnArea(expected[front]),
        rasterEdgeExposure:counts[edge]/faceOnArea(expected[edge]),nativeRenderMs:result.nativeRenderMs});
    }
    save(path.join(dir,'results.json'),observed);
  });
