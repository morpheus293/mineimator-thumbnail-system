import {fields, isRecord, point} from './validation.mjs';
import {nativeRotation, rotationMatrix, vector} from './scene-rig.mjs';
import {frameProjection} from './preflight.mjs';
import {modelGeometry, requireSemanticTransform} from './model-geometry.mjs';
import {add, apply, cross, dot, multiply, sub, take, times, transpose, unit} from './native-transform.mjs';
import {axes} from './math.mjs';

const rad = Math.PI/180;
const angleError = (value,target) => (value-target+540)%360-180;
export function setPoseChannels(t,p,v) {
  t.keyframes??={};
  t.keyframes['0']??={};
  axes.forEach((axis,i) => t.keyframes['0'][p+'_'+axis]=v[i]);
}
export function axisRotation(axis,degrees) {
  if (!Number.isFinite(degrees)) throw Error('Rotation angle must be finite');
  const n=unit(vector(axis,'rotation axis'));
  const c=Math.cos(degrees*rad), s=Math.sin(degrees*rad);
  return transpose(axes.map((_,i) => {
    const e=axes.map((_,j)=>Number(i===j));
    return add(add(times(e,c),times(cross(n,e),s)),times(n,(1-c)*dot(n,e)));
  }));
}

export function semanticBasis(calibration) {
  fields(calibration,['grip','tip','front','edge','guard'],'model calibration');
  const {grip,tip,front,edge,guard}=calibration;
  const axis=unit(sub(vector(tip,'tip'),vector(grip,'grip')));
  const f=unit(vector(front,'front normal')), e=unit(vector(edge,'edge normal'));
  if (Math.abs(dot(axis,f))+Math.abs(dot(axis,e))+Math.abs(dot(e,f))>1e-6)
    throw Error('Longitudinal axis, front normal and edge normal must be orthogonal');
  if (guard) vector(guard,'guard');
  return {axis,front:f,edge:e,grip,tip,guard};
}

export function measurePose(geometry,projection,calibration) {
  const {points}=geometry;
  const projected=points.map(p=>projection.projectPoint(p));
  if (projected.some(p=>!p.pixel||p.depth<=0)) throw Error('Model crosses the camera plane');
  const bounds=projected.reduce((box,{pixel})=>[
    Math.min(box[0],pixel[0]),Math.min(box[1],pixel[1]),
    Math.max(box[2],pixel[0]),Math.max(box[3],pixel[1]),
  ],[Infinity,Infinity,-Infinity,-Infinity]);
  const {width,height,cam}=projection;
  const center=[(bounds[0]+bounds[2])/(2*width),(bounds[1]+bounds[3])/(2*height)];
  const result={center,height:(bounds[3]-bounds[1])/height,bounds,
    wholeObjectInFrame:projected.every(p=>p.clip==='inside')};
  if (!calibration) return result;
  const transform=requireSemanticTransform(geometry);
  const {grip,tip,guard,front,edge,axis}=semanticBasis(calibration);
  const worldGrip=transform.point(grip), worldTip=transform.point(tip);
  const view=unit(sub(cam.origin,times(add(worldGrip,worldTip),.5)));
  const direction=v=>unit(apply(transform.world.linear,v));
  // Cross products map normals correctly even when ancestors introduce shear.
  function normal(n) {
    const tangent=unit(cross(axis,n));
    return unit(cross(direction(tangent),direction(axis)));
  }
  const frontNormal=normal(front), edgeNormal=normal(edge);
  const projectedGrip=projection.projectPoint(worldGrip).pixel, projectedTip=projection.projectPoint(worldTip).pixel;
  if (!projectedGrip||!projectedTip) throw Error('Landmarks are behind the camera');
  const [x,y]=sub(projectedTip,projectedGrip);
  if (Math.hypot(x,y)<1e-7) throw Error('Projected longitudinal axis is degenerate');
  const longitudinal=direction(axis);
  const zeroTwist=unit(sub(view,times(longitudinal,dot(view,longitudinal))));
  const frontAroundAxis=unit(sub(frontNormal,times(longitudinal,dot(frontNormal,longitudinal))));
  const twist=Math.atan2(dot(cross(zeroTwist,frontAroundAxis),longitudinal),dot(zeroTwist,frontAroundAxis))/rad;
  const signedFace=n=>dot(n,view);
  const frontExposure=signedFace(frontNormal), edgeExposure=signedFace(edgeNormal);
  return {...result,inclination:Math.atan2(-y,x)/rad,twist,frontNormal,edgeNormal,
    frontFace:frontExposure>=0?'front':'back', edgeFace:edgeExposure>=0?'edge':'opposite',
    frontExposure:Math.abs(frontExposure),edgeExposure:Math.abs(edgeExposure),
    foreshortening:Math.sqrt(Math.max(0,1-dot(view,longitudinal)**2)),
    landmarks:{grip:projectedGrip,tip:projectedTip,...(guard&&{guard:projection.projectPoint(transform.point(guard)).pixel})}};
}

export function validatePoseRequirements(expected) {
  fields(expected,['center','height','inclination','twist','frontFace','edgeFace','edgeExposure','landmarks'],'pose requirements');
  if(expected.center!==undefined) point(expected.center,2,'center');
  for(const key of ['height','inclination','twist'])
    if(expected[key]!==undefined&&!Number.isFinite(expected[key])) throw Error(key+' must be finite');
  for(const [key,choices] of [['frontFace',['front','back']],['edgeFace',['edge','opposite']]])
    if(expected[key]!==undefined&&!choices.includes(expected[key]))
      throw Error(key+' must be '+choices.join(' or '));
  if(expected.edgeExposure!==undefined){
    const [low,high]=point(expected.edgeExposure,2,'edge exposure range');
    if(low<0||high>1||low>high) throw Error('edge exposure range must be ordered within 0 to 1');
  }
  if(expected.landmarks!==undefined){
    if(!isRecord(expected.landmarks)) throw Error('landmarks must be an object');
    for(const [name,target] of Object.entries(expected.landmarks)) point(target,2,name);
  }
}
export function poseRequirements(measured,expected) {
  validatePoseRequirements(expected);
  const errors=[];
  if(expected.center!==undefined&&Math.max(...sub(measured.center,expected.center).map(Math.abs))>.005) errors.push('center');
  for(const [key,tolerance] of [['height',.01],['inclination',2],['twist',2]]){
    if(expected[key]===undefined) continue;
    const difference=key==='height'?measured[key]-expected[key]:angleError(measured[key],expected[key]);
    if(!Number.isFinite(difference)||Math.abs(difference)>tolerance) errors.push(key);
  }
  for(const key of ['frontFace','edgeFace'])
    if(expected[key]!==undefined&&expected[key]!==measured[key]) errors.push(key);
  if(expected.edgeExposure!==undefined){
    const [low,high]=expected.edgeExposure;
    if(!(measured.edgeExposure>=low&&measured.edgeExposure<=high)) errors.push('edgeExposure');
  }
  for(const [name,target] of Object.entries(expected.landmarks??{})){
    const pixel=measured.landmarks?.[name];
    if(!pixel||Math.hypot(...sub(pixel,target))>2) errors.push('landmark '+name);
  }
  if(!measured.wholeObjectInFrame) errors.push('clipping');
  return {ok:errors.length===0,errors};
}

export function requireStaticRoot(t,project) {
  if(!['root','',undefined].includes(t.parent))
    throw Error('Pose editing requires a static root timeline');
  const timelines=[t,...(project?.timelines??[]).filter(other=>other.part_of===t.id)];
  if(timelines.some(timeline=>Object.keys(timeline.keyframes??{}).some(frame=>frame!=='0')))
    throw Error('Pose editing requires a static root timeline');
  const scale=take(t,'SCA',1);
  if(scale[0]<=0||Math.max(...scale)-Math.min(...scale)>1e-8)
    throw Error('Pose editing requires positive uniform scale');
  return scale[0];
}

function solve(matrix,residual) {
  const rows=matrix.map((row,i)=>[...row,residual[i]]);
  for(let i=0;i<rows.length;i++){
    const pivot=rows.slice(i).reduce((best,row)=>Math.abs(row[i])>Math.abs(best[i])?row:best);
    const index=rows.indexOf(pivot);
    [rows[i],rows[index]]=[rows[index],rows[i]];
    if(Math.abs(pivot[i])<1e-10) throw Error('Framing target is singular');
    rows[i]=times(pivot,1/pivot[i]);
    for(let j=0;j<rows.length;j++) if(j!==i) rows[j]=sub(rows[j],times(rows[i],rows[j][i]));
  }
  return rows.map(row=>row.at(-1));
}

export function editModelPose(project,filename,t,op,files) {
  if(op.expect!==undefined) validatePoseRequirements(op.expect);
  const initialScale=requireStaticRoot(t,project);
  const projection=frameProjection(project);
  const {cam}=projection;
  const initialPosition=take(t,'POS',0);
  let rotation=rotationMatrix(take(t,'ROT',0));
  const semantic=op.calibration ? semanticBasis(op.calibration):null;
  const measure=()=>measurePose(modelGeometry(project,filename,t,files),projection,op.calibration);
  const before=measure();
  if(op.twist!==undefined){
    if(!semantic) throw Error('Twist requires semantic calibration');
    rotation=multiply(rotation,axisRotation(semantic.axis,op.twist));
  }
  if(op.frontTilt!==undefined){
    if(!semantic) throw Error('Front tilt requires semantic calibration');
    rotation=multiply(rotation,axisRotation(semantic.edge,op.frontTilt));
  }
  if(op.rotation){
    fields(op.rotation,['space','axis','degrees'],'axis rotation');
    const {space,axis,degrees}=op.rotation;
    if(space==='local') rotation=multiply(rotation,axisRotation(axis,degrees));
    else if(space==='world') rotation=multiply(axisRotation(axis,degrees),rotation);
    else if(space==='camera') {
      vector(axis,'camera-space rotation axis');
      const world=add(add(times(cam.right,axis[0]),times(cam.up,axis[1])),times(cam.forward,axis[2]));
      rotation=multiply(axisRotation(world,degrees),rotation);
    } else throw Error('Rotation space must be local, world or camera');
  }
  const targetCenter=op.center===undefined?before.center:point(op.center,2,'screen center');
  const targetHeight=op.height??before.height;
  if(targetCenter.some(n=>n<0||n>1)||!Number.isFinite(targetHeight)||targetHeight<=0||targetHeight>1)
    throw Error('Center and height must be in normalized screen coordinates');
  const inclination=op.inclination??(op.twist!==undefined||op.frontTilt!==undefined?before.inclination:undefined);
  if(inclination!==undefined&&(!semantic||!Number.isFinite(inclination)))
    throw Error('Inclination requires a finite angle and semantic calibration');
  const depth=dot(sub(initialPosition,cam.origin),cam.forward);
  function evaluate(x) {
    setPoseChannels(t,'POS',add(initialPosition,add(times(cam.right,x[0]*depth),times(cam.up,x[1]*depth))));
    setPoseChannels(t,'SCA',axes.map(()=>initialScale*Math.exp(x[2])));
    const oriented=x.length===4?multiply(axisRotation(cam.forward,x[3]/rad),rotation):rotation;
    setPoseChannels(t,'ROT',nativeRotation(oriented));
    const measured=measure();
    const residual=[...sub(measured.center,targetCenter),measured.height-targetHeight];
    if(x.length===4) residual.push(angleError(measured.inclination,inclination)*rad);
    return {measured,residual};
  }
  let x=inclination===undefined?[0,0,0]:[0,0,0,0];
  let result=evaluate(x);
  for(let i=0;i<20&&Math.hypot(...result.residual)>1e-7;i++){
    const step=1e-5;
    const jacobian=transpose(x.map((_,j)=>sub(evaluate(x.map((n,k)=>n+(k===j?step:0))).residual,result.residual).map(n=>n/step)));
    const correction=solve(jacobian,result.residual);
    let improved=false;
    for(let damping=1;damping>=1/64;damping/=2){
      const next=sub(x,times(correction,damping));
      if(Math.abs(next[2])>8) continue;
      let candidate;
      try { candidate=evaluate(next); }
      catch { continue; }
      if(Math.hypot(...candidate.residual)<Math.hypot(...result.residual)){
        x=next;
        result=candidate;
        improved=true;
        break;
      }
    }
    if(!improved) break;
  }
  const measured=evaluate(x).measured;
  const acceptance=poseRequirements(measured,{...op.expect,center:targetCenter,height:targetHeight,...(inclination!==undefined&&{inclination})});
  if(!acceptance.ok) throw Error('Pose requirements failed: '+acceptance.errors.join(', '));
  return {before,measured,acceptance};
}

