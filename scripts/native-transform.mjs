import {rotationMatrix, vector} from './scene-rig.mjs';

export const fileAxes = ([x,y,z]) => [x,z,y];
export const zero = [0, 0, 0];
export const one = [1, 1, 1];
export const add = (a,b) => a.map((value,i) => value+b[i]);
export const sub = (a,b) => a.map((value,i) => value-b[i]);
export const product = (a,b) => a.map((value,i) => value*b[i]);
export const times = (a,n) => a.map(value => value*n);
export const dot = (a,b) => a.reduce((sum,value,i) => sum+value*b[i],0);
export const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
export function unit(a) {
  const length = Math.hypot(...a);
  if (length < 1e-10) throw Error('Degenerate direction');
  return times(a,1/length);
}
export const transpose = m => m[0].map((_,i) => m.map(row => row[i]));
export const apply = (m,v) => m.map(row => dot(row,v));
export const multiply = (a,b) => transpose(transpose(b).map(column => apply(a,column)));
const identity = rotationMatrix(zero);
const diagonal = (m,s) => m.map(row => product(row,s));
const at = (matrix,p) => add(apply(matrix.linear,p),matrix.origin);
const chain = (parent,local) => ({
  linear:multiply(parent.linear,local.linear), origin:at(parent,local.origin),
});
const lengths = m => transpose(m).map(column => Math.hypot(...column));
export function inverseLinear(m,v) {
  const [a,b,c] = transpose(m);
  const determinant = dot(a,cross(b,c));
  if (Math.abs(determinant) < 1e-10) throw Error('Singular transform');
  return [dot(v,cross(b,c)),dot(v,cross(c,a)),dot(v,cross(a,b))].map(n => n/determinant);
}
export function values(t) {
  const keyframes = Object.entries(t.keyframes??{})
    .map(([frame,value]) => [Number(frame),value])
    .filter(([frame]) => Number.isFinite(frame))
    .sort((a,b) => a[0]-b[0]);
  const selected = keyframes.filter(([frame]) => frame<=0).at(-1) ?? keyframes.find(([frame]) => frame>0);
  return {...t.default_values,...selected?.[1]};
}
export const take = (t,p,d) => ['X','Y','Z'].map(axis => values(t)[p+'_'+axis]??d);
export const localMatrix = (origin,rotation,scale=one) => ({
  origin, linear:diagonal(rotationMatrix(rotation),scale),
});

export function cuboidWorld({from,to,position=zero,rotation=zero,scale=one,inflate=0},partScale,matrix) {
  const stretch = product(vector(scale,'shape scale'),partScale);
  const shape = localMatrix(product(vector(position,'shape position'),partScale),vector(rotation,'shape rotation'));
  const bounds = [vector(from,'shape from').map(n => n-inflate),vector(to,'shape to').map(n => n+inflate)];
  return Array.from({length:8},(_,i) => {
    const corner = zero.map((_,axis) => bounds[(i>>axis)&1][axis]*stretch[axis]);
    return at(matrix,at(shape,corner));
  });
}

export function sceneTransforms(project, definitions = new Map()) {
  const timelines = new Map(project.timelines.map(t => [t.id,t]));
  const templates = new Map((project.templates??[]).map(t => [t.id,t]));
  const computed = new Map();
  const visiting = new Set();
  const base = {origin:zero,linear:identity};
  const inherit = (t,key) => t.inherit?.[key] ?? (key==='rot_point' ? t.type==='bodypart' : true);

  function resolve(t) {
    if (computed.has(t.id)) return computed.get(t.id);
    if (visiting.has(t.id)) throw Error('Cyclic timeline transform at '+t.id);
    visiting.add(t.id);
    const value = values(t);
    if (value.CAM_ROTATE || value.PATH_OBJ && value.PATH_OBJ!=='null' ||
        value.IK_TARGET && value.IK_TARGET!=='null' ||
        Object.entries(value).some(([key,v]) => key.startsWith('BEND_ANGLE_') && v))
      throw Error('Unsupported animated transform at '+t.id);
    const parent = t.parent && t.parent!=='root' ? timelines.get(t.parent) : null;
    if (t.parent && t.parent!=='root' && !parent) throw Error('Missing parent of '+t.id);
    const upstream = parent ? resolve(parent) : null;
    let basis = upstream ? (inherit(t,'rot_point') ? upstream.render : upstream.world) : base;
    const part = definitions.get(t.id);
    if (t.type==='bodypart' && !part) throw Error('Model part definition unavailable for '+t.id);
    if (part) basis = chain(basis,localMatrix(part.position,part.rotation));
    const template = templates.get(t.temp);
    let pivot = fileAxes(vector(t.rot_point??zero,'rotation point'));
    if (!t.rot_point_custom && !t.part_of && template) {
      if (['model','camera','group'].includes(t.type)) pivot = zero;
      else if (t.type==='item') pivot = [8,template.item?.['3d']===false?0:.5,0];
      else throw Error('Default pivot is unsupported for '+t.type);
    }
    vector(pivot,'rotation point');
    const pos = take(t,'POS',0), rot = take(t,'ROT',0), sca = take(t,'SCA',1);
    const resize = t.scale_resize ?? t.type!=='bodypart';
    const combinedScale = inherit(t,'scale')&&upstream ? product(sca,upstream.combinedScale) : sca;
    const rotates = inherit(t,'rotation');
    let world = chain(basis,localMatrix(pos,rot,sca));
    if (!rotates) world.linear = multiply(diagonal(identity,lengths(world.linear)),rotationMatrix(rot));
    if (resize || !inherit(t,'scale')) {
      const size = lengths(basis.linear);
      if (size.some(n => n<1e-10)) throw Error('Zero ancestor scale at '+t.id);
      const normalized = rotates ? diagonal(basis.linear,size.map(n => 1/n)) : identity;
      world.linear = multiply(normalized,localMatrix(pos,rot,combinedScale).linear);
    }
    if (!inherit(t,'position')) world.origin = pos;
    const render = {...world,origin:at(world,times(pivot,-1))};
    const resolved = {world,render,combinedScale,pivot,point:p => at(render,p)};
    visiting.delete(t.id);
    computed.set(t.id,resolved);
    return resolved;
  }
  return resolve;
}

