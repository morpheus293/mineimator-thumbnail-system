import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fields} from './environment.mjs';
import {loadCuboidModel, modelGeometry, requireSemanticTransform} from './model-geometry.mjs';
import {requireStaticRoot, setPoseChannels} from './model-pose.mjs';
import {frameProjection} from './preflight.mjs';
import {nativeRotation, vector} from './scene-rig.mjs';
import {apply, cross, dot, multiply, sceneTransforms, sub, times, transpose, unit} from './native-transform.mjs';

function landmarks(record) {
  fields(record,['grip','tip','guard'],'replacement landmarks');
  const {grip,tip,guard}=record;
  return [vector(grip,'grip'),vector(tip,'tip'),vector(guard,'guard')];
}

function basis([grip,tip,guard]) {
  const direction=unit(sub(tip,grip));
  const side=unit(cross(direction,sub(guard,grip)));
  return transpose([direction,cross(side,direction),side]);
}

export function replaceItemModel(project,input,t,op,files) {
  requireStaticRoot(t,project);
  const sourceTemplate=project.templates.find(template=>template.id===t.temp);
  const item=sourceTemplate?.item;
  if(t.type!=='item'||!item||item['3d']===false||item.face_camera||item.bounce||item.spin)
    throw Error('Replacement requires a static extruded item');
  if(project.timelines.some(other=>other.parent===t.id))
    throw Error('Replacement of items with attached timelines is unsupported');
  const tolerance=op.landmarkTolerancePx??2;
  if(!Number.isFinite(tolerance)||tolerance<=0||tolerance>20)
    throw Error('Landmark tolerance must be greater than zero and at most 20 pixels');
  const previous=sceneTransforms(project)(t);
  const source=landmarks(op.source).map(previous.point);
  const target=landmarks(op.target);
  const rotation=multiply(basis(source),transpose(basis(target)));
  const scale=Math.hypot(...sub(source[1],source[0]))/Math.hypot(...sub(target[1],target[0]));
  const position=sub(source[0],times(apply(rotation,target[0]),scale));
  const file=path.resolve(path.dirname(input),op.model);
  const {model,parts}=loadCuboidModel(file);
  if(typeof model.texture!=='string'||path.basename(model.texture)!==model.texture||!model.texture.endsWith('.png'))
    throw Error('Replacement model needs a sibling PNG atlas');
  if(!Array.isArray(model.texture_size)||model.texture_size.length!==2||
      model.texture_size.some(size=>!Number.isFinite(size)||size<=0))
    throw Error('Replacement model needs a valid texture_size');
  const atlas=path.join(path.dirname(file),model.texture);
  if(!fs.existsSync(atlas)||!fs.statSync(atlas).isFile())
    throw Error('Replacement atlas file is missing');
  if(fs.existsSync(path.join(path.dirname(input),model.texture))&&
      !fs.readFileSync(path.join(path.dirname(input),model.texture)).equals(fs.readFileSync(atlas)))
    throw Error('Replacement atlas conflicts with a source project dependency');
  if(model.texture_normal||model.texture_material||
      [...parts.values()].some(p=>p.texture!==undefined||p.texture_material!==undefined||p.texture_normal!==undefined||
        p.shapes.some(s=>s.texture||s.texture_normal||s.texture_material)))
    throw Error('Replacement supports a single model atlas');
  const suffix=crypto.createHash('sha256').update(t.id).update(fs.readFileSync(file)).digest('hex').slice(0,16);
  const resource='mit_model_'+suffix, template='mit_template_'+suffix;
  const filename=resource+'.mimodel';
  if(project.resources.some(r=>r.id===resource)||project.templates.some(r=>r.id===template))
    throw Error('Replacement resource ID already exists');
  files.set(filename,file);
  files.set(model.texture,path.join(path.dirname(file),model.texture));
  project.resources.push({id:resource,type:'model',filename});
  project.templates.push({id:template,type:'model',name:model.name,model:resource});
  Object.assign(t,{type:'model',temp:template,rot_point_custom:false,rot_point:[0,0,0],parts:[]});
  setPoseChannels(t,'POS',position);
  setPoseChannels(t,'ROT',nativeRotation(rotation));
  setPoseChannels(t,'SCA',[scale,scale,scale]);
  const partIds=new Map(), siblingIndex=new Map();
  for(const [name,part] of parts){
    const id=resource+'_'+partIds.size, parent=part.parent===null?t.id:partIds.get(part.parent);
    if(project.timelines.some(value=>value.id===id)) throw Error('Replacement part ID already exists');
    const index=siblingIndex.get(parent)??0;
    siblingIndex.set(parent,index+1);
    partIds.set(name,id);
    t.parts.push(id);
    project.timelines.push({id,name,type:'bodypart',temp:template,parent,parent_tree_index:index,
      part_of:t.id,model_part_name:name,default_values:{},keyframes:{'0':{}},
      scale_resize:false,lock_bend:true,shadows:t.shadows,
      inherit:{position:true,rotation:true,scale:true,rot_point:true,visibility:true,
        alpha:true,color:true,texture:true,surface:true,subsurface:true}});
  }
  const result=modelGeometry(project,input,t,files);
  const transform=requireSemanticTransform(result);
  const {projectPoint}=frameProjection(project);
  const errors=source.map((world,i)=>{
    const original=projectPoint(world).pixel, replacement=projectPoint(transform.point(target[i])).pixel;
    return original&&replacement?Math.hypot(...sub(original,replacement)):Infinity;
  });
  if(errors.some(error=>error>tolerance)) throw Error('Replacement landmark fit exceeds '+tolerance+' pixels');
  const normal=transpose(basis(target))[2];
  const widths=result.points.map(p=>dot(p,apply(rotation,normal)));
  return {model:filename,atlas:model.texture,landmarkErrorsPx:errors,
    scale,thicknessWorld:Math.max(...widths)-Math.min(...widths),scaleResize:false};
}

