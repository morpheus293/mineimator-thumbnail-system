import { fields, point } from './environment.mjs';
import { camera, object, transform, values } from './production.mjs';
import { spatialModel } from './spatial.mjs';
import { modelGeometry } from './model-geometry.mjs';
import { measurePose, poseRequirements } from './model-pose.mjs';

const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
const plus=(a,b)=>a.map((x,i)=>x+b[i]);
const minus=(a,b)=>a.map((x,i)=>x-b[i]);
const xyz=(v,label)=>point(v,3,label);
const scale=(v,n)=>v.map(x=>x*n);

export function assertPreflightFrame(frame=0){
  if(frame!==0)throw Error('Production preflight supports frame 0 only. Render frame 0.');
}

export function requirePreflight(project,filename,request,frame=0,files){
  assertPreflightFrame(frame);
  if(!Array.isArray(request?.subjects)||!request.subjects.length)
    throw Error('Preflight requires at least one subject for a spatial edit or production render');
  const far=project.render?.render_distance??30000;
  if((request.near??1)!==1||(request.far??far)!==far)
    throw Error('Production preflight must use the saved camera clipping planes');
  const result=preflight(project,filename,request,files);
  if(!result.ok)throw Object.assign(Error('Preflight failed'),{preflight:result});
  return result;
}

export function frameProjection(project,near=1,far=project.render?.render_distance??30000) {
  if(project.format!==34)throw Error('Camera projection requires a format-34 project');
  if(!Number.isFinite(near)||!Number.isFinite(far)||near<=0||far<=near)throw Error('Invalid clipping planes');
  const {video_width:width,video_height:height}=project.project;
  const cam=camera(project);
  for(let t=cam.t;t;t=project.timelines.find(o=>o.id===t.parent)){
    if(Object.keys(t.keyframes??{}).some(frame=>frame!=='0') ||
      t.rot_point_custom&&t.rot_point?.some(Boolean))throw Error('Preflight requires a static camera with standard pivots');
  }
  if(Math.abs(dot(cam.right,cam.up))+Math.abs(dot(cam.right,cam.forward))+
    Math.abs(dot(cam.up,cam.forward))>1e-7)throw Error('Unsupported camera basis');
  const fov=Math.max(1,values(cam.t).CAM_FOV??45);
  if(![width,height,fov].every(Number.isFinite)||width<=0||height<=0||fov>=180)throw Error('Invalid camera projection');
  const focal=height/(2*Math.tan(fov*Math.PI/360));
  const depthClip=depth=>depth<=0?'behind':depth<near?'near':depth>far?'far':'inside';

  function projectPoint(at,margin=0){
    const vector=minus(at,cam.origin),depth=dot(cam.forward,vector);
    const pixel=depth>0?[width/2+focal*dot(cam.right,vector)/depth,
      height/2-focal*dot(cam.up,vector)/depth]:null;
    let clip=depthClip(depth);
    if(clip==='inside'){
      if(pixel[0]<0||pixel[0]>width||pixel[1]<0||pixel[1]>height)clip='frame';
      else if(pixel[0]<margin||pixel[0]>width-margin||pixel[1]<margin||pixel[1]>height-margin)clip='margin';
    }
    return {depth,pixel,clip};
  }
  return {cam,width,height,focal,depthClip,projectPoint};
}

export function screenQuery(project,request){
  fields(request,['queries'],'screen request');
  if(!Array.isArray(request.queries)||request.queries.length>256)throw Error('Expected up to 256 screen queries');
  const {cam,width,height,focal,depthClip,projectPoint}=frameProjection(project);
  const results=request.queries.map(q=>{
    if(q?.type==='scene-to-screen'){
      fields(q,['type','points'],'scene-to-screen');
      if(!Array.isArray(q.points)||!q.points.length||q.points.length>128)throw Error('Expected 1 to 128 scene points');
      const samples=q.points.map(at=>{
        const {pixel,depth,clip}=projectPoint(xyz(at,'point'));
        const uv=pixel?.every(Number.isFinite)?[pixel[0]/width,pixel[1]/height]:null;
        return {uv,depth,clip};
      });
      const visible=samples.filter(s=>s.uv&&['inside','frame'].includes(s.clip));
      const bounds=visible.length?{
        min:[0,1].map(i=>Math.min(...visible.map(s=>s.uv[i]))),
        max:[0,1].map(i=>Math.max(...visible.map(s=>s.uv[i])))
      }:null;
      return {samples,bounds};
    }
    if(q?.type!=='screen-to-scene')throw Error('Unknown screen query type '+q?.type);
    fields(q,['type','uv','depth','planeZ','span'],'screen-to-scene');
    const [u,v]=point(q.uv,2,'uv');
    let {depth}=q;
    const {planeZ,span}=q;
    if([depth,planeZ,span].filter(value=>value!==undefined).length!==1)
      throw Error('Choose exactly one constraint: depth, planeZ, or span');
    const right=(u-.5)*width/focal,up=(.5-v)*height/focal;
    const ray=plus(cam.forward,plus(scale(cam.right,right),scale(cam.up,up)));
    if(planeZ!==undefined){
      if(!Number.isFinite(planeZ))throw Error('planeZ must be finite');
      if(Math.abs(ray[2])<1e-10)return {status:'parallel'};
      depth=(planeZ-cam.origin[2])/ray[2];
    }
    if(span!==undefined){
      fields(span,['axis','units','fraction'],'span');
      const {axis,units,fraction}=span;
      if(!['width','height'].includes(axis)||![units,fraction].every(n=>Number.isFinite(n)&&n>0))
        throw Error('Span needs a width or height axis and positive finite units and fraction');
      depth=focal*units/(fraction*(axis==='width'?width:height));
    }
    if(!Number.isFinite(depth))throw Error('Computed depth must be finite');
    const status=depthClip(depth);
    if(status!=='inside')return {status,depth};
    const at=xyz(plus(cam.origin,scale(ray,depth)),'computed scene anchor');
    return {status:'ok',at,cameraPosition:xyz([right*depth,up*depth,depth],'computed camera anchor'),depth};
  });
  return {frame:0,size:[width,height],camera:cam.t.id,results};
}

export function preflight(project,filename,request,files) {
  fields(request,['subjects','near','far','requireNativeDimensions','allowDistortedTerrain'],'preflight');
  if(project.format!==34)throw Error('Preflight requires a format-34 project');
  const {subjects=[],near=1,far=project.render?.render_distance??30000,
    requireNativeDimensions=false,allowDistortedTerrain=[]}=request;
  if(!Array.isArray(subjects)||subjects.length>64||
    !Array.isArray(allowDistortedTerrain)||allowDistortedTerrain.some(id=>typeof id!=='string')||
    typeof requireNativeDimensions!=='boolean')throw Error('Invalid preflight options');
  const projection=frameProjection(project,near,far);
  const {cam,width,height,projectPoint}=projection;
  const model=spatialModel(project,filename);
  const terrain=model.terrain.map(({id,scale})=>{
    const result=!scale?'unknown':scale.some(n=>Math.abs(n-1)>1e-7)?'distorted':'native';
    return {id,scale,status:result,allowed:allowDistortedTerrain.includes(id)};
  });
  function sample(at,margin,checkVisibility=true){
    const {depth,pixel,clip}=projectPoint(at,margin);
    const vector=minus(at,cam.origin);
    const eyeAtNear=depth>=near?plus(cam.origin,vector.map(x=>x*near/depth)):null;
    return {at,depth,pixel,clip,visibility:checkVisibility&&['inside','margin','frame'].includes(clip)
      ?model.clearance(eyeAtNear,at):{status:'not-projected'}};
  }
  const results=subjects.map(subject=>{
    fields(subject,['id','at','offsets','allowCrop','requireAir','requireVisible','margin','requireGeometry','orientation'],'subject');
    const {id,at,offsets=[[0,0,0]],allowCrop=false,requireAir=false,requireVisible=false,margin=0,requireGeometry=false,orientation}=subject;
    if((id===undefined)===(at===undefined)||![allowCrop,requireAir,requireVisible,requireGeometry].every(x=>typeof x==='boolean')||
      !Array.isArray(offsets)||!offsets.length||offsets.length>128||
      !Number.isFinite(margin)||margin<0||margin>=Math.min(width,height)/2)throw Error('Invalid preflight subject');
    const timeline=id===undefined?null:object(project,id);
    let cuboids, geometryError;
    if(timeline?.type==='model'&&subject.offsets===undefined){
      try { cuboids=modelGeometry(project,filename,timeline,files); }
      catch(error) { geometryError=error.message; }
    }
    const anchor=cuboids?.transform.world.origin??(timeline?transform(project,timeline,[0,0,0]):xyz(at,'at'));
    const occupancy=model.occupancy(anchor);
    const mesh=model.meshTimelines.has(id)&&subject.offsets===undefined?model.mesh(id):undefined;
    const samples=mesh?mesh.landmarks.map(at=>sample(at,margin)):
      offsets.map(offset=>sample(plus(anchor,xyz(offset,'offset')),margin));
    const points=mesh?.points??cuboids?.points;
    const geometry=points?points.map(at=>sample(at,margin,false)):samples;
    const coverage=points?(mesh?'mesh':'cuboid'):timeline?(subject.offsets?'landmarks':'pivot-only'):'point';
    const nearPlaneClipped=!!points&&geometry.some(s=>s.depth<near)&&geometry.some(s=>s.depth>=near);
    const pixels=geometry.filter(s=>s.pixel&&s.clip!=='near'&&s.clip!=='far').map(s=>s.pixel);
    const pixelBounds=pixels.length?{
      min:[0,1].map(i=>pixels.reduce((min,p)=>Math.min(min,p[i]),Infinity)),
      max:[0,1].map(i=>pixels.reduce((max,p)=>Math.max(max,p[i]),-Infinity))
    }:null;
    const framing=geometry.every(s=>s.clip==='inside'||allowCrop&&['frame','margin'].includes(s.clip));
    const visibility=samples.every(s=>allowCrop&&s.clip==='frame'||s.visibility.status==='clear');
    let pose;
    if(orientation){
      fields(orientation,['calibration','expect'],'orientation');
      if(!cuboids) pose={ok:false,errors:['Orientation requires supported cuboid geometry']};
      else {
        try {
          const measured=measurePose(cuboids,projection,orientation.calibration);
          pose={measured,...poseRequirements(measured,orientation.expect===undefined?{}:orientation.expect)};
        } catch(error) {
          pose={ok:false,errors:[error.message]};
        }
      }
    }
    return {id,anchor,occupancy,samples,pixelBounds,...(pose&&{orientation:pose}),...(mesh&&{mesh:{vertexCount:mesh.points.length,localBounds:mesh.local,worldBounds:mesh.world}}),
      geometry:{coverage,pointCount:geometry.length,nearPlaneClipped,wholeObjectInFrame:points?geometry.every(s=>s.clip==='inside'):null,...(geometryError&&{reason:geometryError})},
      ok:framing&&(!pose||pose.ok)&&(!requireGeometry||!!points)&&(!requireAir||occupancy.status==='clear')&&(!requireVisible||visibility)};
  });
  return {frame:0,size:[width,height],camera:cam.t.id,near,far,terrain,subjects:results,
    ok:results.every(s=>s.ok)&&(!requireNativeDimensions||terrain.every(t=>t.allowed||t.status==='native'))};
}

