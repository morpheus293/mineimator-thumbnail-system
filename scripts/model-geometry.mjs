import fs from 'node:fs';
import path from 'node:path';
import {vector} from './scene-rig.mjs';
import {cuboidWorld, fileAxes, one, product, sceneTransforms, zero} from './native-transform.mjs';

export function loadCuboidModel(file) {
  const model = JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  const parts = new Map();
  const coordinates = (v,label) => fileAxes(vector(v,label));
  if (model.format || model.variants || !Array.isArray(model.parts)) throw Error('Unsupported model format');
  function visit(nodes,parent,scale) {
    for (const part of nodes) {
      if (part.visible===false) continue;
      if (typeof part.name!=='string' || parts.has(part.name))
        throw Error('Unsupported model part '+part.name);
      if (part.bend!==undefined) throw Error('Unsupported model part bend '+part.name);
      const partScale = product(scale,coordinates(part.scale??one,'part scale'));
      parts.set(part.name,{
        parent, position:product(coordinates(part.position??zero,'part position'),scale),
        rotation:coordinates(part.rotation??zero,'part rotation'),scale:partScale,
        texture:part.texture,texture_material:part.texture_material,texture_normal:part.texture_normal,
        texture_size:part.texture_size,
        shapes:(part.shapes??[]).map(shape => {
          if (shape.visible===false) return shape;
          if (shape.type!=='block') throw Error('Unsupported model shape '+shape.type);
          if (shape.bend!==undefined && shape.bend!==true) throw Error('Unsupported model shape bend');
          if (shape.face_camera) throw Error('Unsupported camera-facing model shape');
          if (!Number.isFinite(shape.inflate??0)) throw Error('Unsupported model shape inflate');
          return {
            ...shape,
            from:coordinates(shape.from,'shape from'),to:coordinates(shape.to,'shape to'),
            position:coordinates(shape.position??zero,'shape position'),
            rotation:coordinates(shape.rotation??zero,'shape rotation'),
            scale:coordinates(shape.scale??one,'shape scale'),
          };
        }),
      });
      visit(part.parts??[],part.name,partScale);
    }
  }
  visit(model.parts,null,coordinates(model.scale??one,'model scale'));
  return {model,parts};
}

function sameTransform(a,b) {
  const scale = Math.max(1,...a.linear.flat().map(Math.abs),...b.linear.flat().map(Math.abs));
  return a.linear.every((row,i) => row.every((value,j) => Math.abs(value-b.linear[i][j])<=1e-7*scale)) &&
    a.origin.every((value,i) => Math.abs(value-b.origin[i])<=1e-7*scale);
}
export function requireSemanticTransform(geometry) {
  if (!geometry.semanticConsistent)
    throw Error('Semantic calibration requires model parts to share the root render transform');
  return geometry.transform;
}
export function modelGeometry(project,filename,root,files) {
  const rootTimeline = project.timelines.find(t => t.id===root.id);
  if (!rootTimeline) throw Error('Model root timeline missing from project');
  const template = project.templates.find(t => t.id===rootTimeline.temp);
  const resource = project.resources.find(r => r.id===template?.model);
  if (!resource?.filename || !/\.mimodel$/i.test(resource.filename))
    throw Error('External ordinary .mimodel geometry is required');
  const {parts} = loadCuboidModel(files?.get(resource.filename)??path.resolve(path.dirname(filename),resource.filename));
  const timelines = project.timelines.filter(t => t.part_of===rootTimeline.id);
  const ids = new Map(timelines.map(t => [t.model_part_name,t.id]));
  const definitions = new Map(timelines.map(t => [t.id,parts.get(t.model_part_name)]));
  if (ids.size!==parts.size || timelines.length!==parts.size)
    throw Error('Missing or duplicate model part timelines');
  const resolve = sceneTransforms(project,definitions);
  const rootTransform = resolve(rootTimeline);
  let semanticConsistent = true;
  const points = [];
  for (const t of timelines) {
    const part = definitions.get(t.id);
    if (!part || t.parent!==(part.parent===null ? root.id : ids.get(part.parent)))
      throw Error('Model part timeline hierarchy differs from model definition');
    if (t.inherit?.pose && !['root','',undefined].includes(rootTimeline.parent))
      throw Error('Inherited model pose is unsupported');
    const matrix = resolve(t).render;
    if (!sameTransform(matrix,rootTransform.render)) semanticConsistent=false;
    for (const shape of part.shapes) {
      if (shape.visible===false) continue;
      for (const point of cuboidWorld(shape,part.scale,matrix)) points.push(point);
      if (points.length>100000) throw Error('Model exceeds preflight vertex limit');
    }
  }
  if (!points.length) throw Error('Model contains no measurable cuboids');
  return {points,transform:rootTransform,semanticConsistent};
}

