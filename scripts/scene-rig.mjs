export function vector(value, field) {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) {
    throw new Error(field + " needs three finite coordinates.");
  }
  return value;
}

const radians = Math.PI / 180;
const dot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const unit = (a,field) => {
  const length = Math.hypot(...a);
  if (length < 1e-8) throw new Error(field + " needs a nonzero direction. Forward and up must not be parallel.");
  return a.map(value => value/length);
};
const transpose = m => m[0].map((_,i)=>m.map(row=>row[i]));
const multiply = (a,b) => {
  const columns = transpose(b);
  return a.map(row=>columns.map(column=>dot(row,column)));
};
const apply = (m,v) => m.map(row=>dot(row,v));

// Native matrix_build transposes the engine's rotation product.
export function rotationMatrix(rotation) {
  const [x,y,z] = rotation.map(value=>-value*radians);
  const [sx,sy,sz] = [x,y,z].map(Math.sin), [cx,cy,cz] = [x,y,z].map(Math.cos);
  const rx = [[1,0,0],[0,cx,-sx],[0,sx,cx]];
  const ry = [[cy,0,sy],[0,1,0],[-sy,0,cy]];
  const rz = [[cz,-sz,0],[sz,cz,0],[0,0,1]];
  return multiply(multiply(rz,rx),ry);
}
export function nativeRotation(m) {
  const pitch = Math.asin(Math.max(-1,Math.min(1,m[2][1])));
  if (Math.abs(Math.cos(pitch)) < 1e-7) {
    return [-pitch/radians,0,-Math.atan2(m[1][0],m[0][0])/radians];
  }
  return [-pitch/radians,-Math.atan2(-m[2][0],m[2][2])/radians,-Math.atan2(-m[0][1],m[1][1])/radians];
}
function basis(forward, up, label) {
  const f = unit(vector(forward,label+" forward"),label+" forward");
  const right = unit(cross(f,unit(vector(up,label+" up"),label+" up")),label+" basis");
  return transpose([right,f,cross(right,f)]);
}

export function scaledAnchor(anchor, scale, rotation) {
  return apply(rotationMatrix(rotation),anchor.map((value,i)=>value*scale[i]));
}

export function aimRotation(aim, calibration, metadata, label) {
  const sign = metadata?.forward;
  const muzzle = calibration.muzzleDirection ?? (sign === 1 || sign === -1 ? [0,sign,0] : undefined);
  if (!muzzle) throw new Error(label+" has no muzzle direction. Set muzzleDirection in its calibration.");
  const source = basis(muzzle,calibration.upDirection ?? [0,0,1],label+" source");
  const target = basis(aim.forward ?? [0,1,0],aim.up ?? [0,0,1],label+" aim");
  const aligned = multiply(target,transpose(source));
  const correction = vector(calibration.correctiveRotation ?? [0,0,0],label+" correctiveRotation");
  return nativeRotation(multiply(aligned,rotationMatrix(correction)));
}

export function expandRigs(rigs) {
  if (!Array.isArray(rigs)) throw new Error("firstPersonRigs must be an array.");
  return rigs.flatMap(rig=>{
    const {id,arm,held} = rig;
    if (typeof id !== "string" || !id || !arm?.asset || !held?.asset)
      throw new Error("Each first-person rig needs an id, arm.asset, and held.asset.");
    const label = rig.name ?? id;
    const [mx,my,mz] = vector(arm.position ?? [0,0,0],"arm.position");
    const scale = arm.scale ?? 1;
    const nominalScale = vector(typeof scale === "number" ? [scale,scale,scale] : scale,"arm.scale");
    const armScale = vector(nominalScale.map((value,i)=>arm.values?.[["SCA_X","SCA_Y","SCA_Z"][i]] ?? value),"arm scale");
    if (["POS_X","POS_Y","POS_Z","ROT_X","ROT_Y","ROT_Z"].some(key=>Object.hasOwn(arm.values ?? {},key))) {
      throw new Error(label+" arm transform belongs in arm.position and arm.rotation.");
    }
    const anchor = vector(rig.handAnchor,"handAnchor");
    return [
      { id, type:"group", space:"camera", name:label, position:rig.position, rotation:rig.rotation },
      { id:id+"-mount", type:"group", parent:id, name:label+" arm mount", position:[mx,my,mz], rotation:arm.rotation },
      { id:id+"-arm", parent:id+"-mount", name:arm.name ?? "First-person arm", asset:arm.asset, scale:armScale, pose:arm.pose, values:arm.values, castShadow:arm.castShadow ?? false },
      { id:id+"-socket", type:"group", parent:id+"-mount", name:label+" grip socket", position:anchor.map((value,i)=>value*armScale[i]) },
      { ...held, id:id+"-held", parent:id+"-socket", space:"parent", name:held.name ?? "Held item",
        position:held.offset, aim:held.aim ?? {}, anchorGrip:true, castShadow:held.castShadow ?? false }
    ];
  });
}
