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
      if (typeof part.name!=='string' || parts.has(part.name) || part.bend_size || part.bend_axis)
        throw Error('Unsupported model part '+part.name);
      const partScale = product(scale,coordinates(part.scale??one,'part scale'));
      parts.set(part.name,{
        parent, position:product(coordinates(part.position??zero,'part position'),scale),
        rotation:coordinates(part.rotation??zero,'part rotation'),scale:partScale,
        shapes:(part.shapes??[]).map(shape => shape.visible===false?shape:{
          ...shape,
          from:coordinates(shape.from,'shape from'),to:coordinates(shape.to,'shape to'),
          position:coordinates(shape.position??zero,'shape position'),
          rotation:coordinates(shape.rotation??zero,'shape rotation'),
          scale:coordinates(shape.scale??one,'shape scale'),
        }),
      });
      visit(part.parts??[],part.name,partScale);
    }
  }
  visit(model.parts,null,coordinates(model.scale??one,'model scale'));
  return {model,parts};
}

export function modelGeometry(project,filename,root,files) {
  const template = project.templates.find(t => t.id===root.temp);
  const resource = project.resources.find(r => r.id===template?.model);
  if (!resource?.filename || !/\.mimodel$/i.test(resource.filename))
    throw Error('External ordinary .mimodel geometry is required');
  const {parts} = loadCuboidModel(files?.get(resource.filename)??path.resolve(path.dirname(filename),resource.filename));
  const timelines = project.timelines.filter(t => t.part_of===root.id);
  const ids = new Map(timelines.map(t => [t.model_part_name,t.id]));
  const definitions = new Map(timelines.map(t => [t.id,parts.get(t.model_part_name)]));
  if (ids.size!==parts.size || timelines.length!==parts.size)
    throw Error('Missing or duplicate model part timelines');
  const resolve = sceneTransforms(project,definitions);
  const points = [];
  for (const t of timelines) {
    const part = definitions.get(t.id);
    if (!part || t.parent!==(part.parent===null ? root.id : ids.get(part.parent)))
      throw Error('Model part timeline hierarchy differs from model definition');
    if (t.inherit?.pose && !['root','',undefined].includes(root.parent))
      throw Error('Inherited model pose is unsupported');
    const matrix = resolve(t).render;
    for (const shape of part.shapes) {
      if (shape.visible===false) continue;
      if (shape.type!=='block' || shape.bend_size || !Number.isFinite(shape.inflate??0))
        throw Error('Unsupported model shape '+shape.type);
      for (const point of cuboidWorld(shape,part.scale,matrix)) points.push(point);
      if (points.length>100000) throw Error('Model exceeds preflight vertex limit');
    }
  }
  if (!points.length) throw Error('Model contains no measurable cuboids');
  return {points,transform:resolve(root)};
}

