import {compileEnvironment, footprint, footprintCells} from './environment.mjs';
import {fields, isRecord, point} from './validation.mjs';

const positionKeys = ['POS_X','POS_Y','POS_Z'];

function scatterGroups(spec) {
  const groups = spec?.scatter ?? [];
  if (!Array.isArray(groups)) throw Error('environment.scatter must be an array');
  return groups;
}

export function scatterTemplates(spec) {
  return scatterGroups(spec).map(group=>{
    if (!isRecord(group?.object)) throw Error('environment.scatter requires an object template');
    return group.object;
  });
}

function groundSettings(value, explicit) {
  fields(value, explicit ? ['at','atOrBelow','offset','anchor'] : ['atOrBelow','offset','anchor'],'ground');
  if ((value.atOrBelow !== undefined && !Number.isFinite(value.atOrBelow)) ||
      (value.offset !== undefined && !Number.isFinite(value.offset)))
    throw Error('ground.atOrBelow and ground.offset must be finite if supplied');
  if (value.anchor !== undefined) point(value.anchor,3,'ground.anchor');
  if (explicit) point(value.at,2,'ground.at');
  return value;
}

function place(terrain, item, ground) {
  if (item.parent || item.space === 'camera' || item.anchorGrip || Object.hasOwn(item,'corner') ||
      Object.hasOwn(item,'position') || positionKeys.some(key=>Object.hasOwn(item.values ?? {},key)))
    throw Error('ground requires a root object without position, corner, POS_* overrides or anchorGrip');
  const hit = terrain.surface(ground.at,{atOrBelow:ground.atOrBelow,supported:true});
  if (!hit) throw Error('No supporting terrain surface at '+JSON.stringify(ground.at)+' for '+(item.id ?? item.name ?? item.asset ?? 'object'));
  const position = point([...ground.at,hit.height+(ground.offset ?? 0)],3,'ground position');
  const shadow = item.blobShadow === true ? {} : item.blobShadow;
  return {
    ...item, ground, position,
    ...(isRecord(shadow) && {blobShadow:{groundZ:hit.height,...shadow}})
  };
}

function scatter(terrain, group, index) {
  fields(group,['footprint','object','count','materials','minSpacing','ground'],'scatter['+index+']');
  if (!isRecord(group.object) || Object.hasOwn(group.object,'id') || Object.hasOwn(group.object,'ground'))
    throw Error('Scatter object must be a template without id or ground');
  if (!Number.isSafeInteger(group.count) || group.count<0)
    throw Error('Scatter count must be a nonnegative integer');
  const minSpacing = group.minSpacing ?? 1;
  if (!Number.isFinite(minSpacing) || minSpacing<0) throw Error('Scatter minSpacing must be nonnegative');
  if (group.materials !== undefined && (!Array.isArray(group.materials) || !group.materials.length ||
      group.materials.some(name=>!terrain.palette.has(name))))
    throw Error('Scatter materials must name allowed palette materials');
  const allowed = group.materials ? new Set(group.materials) : null;
  const ground = groundSettings(group.ground ?? {},false);
  const area = footprint(group.footprint,'scatter footprint');
  terrain.reserve(area);
  const candidates = [];
  for (const [x,y] of footprintCells(area)) {
    const at = [terrain.toWorld(x+.5,0),terrain.toWorld(y+.5,1)];
    const hit = terrain.surface(at,{atOrBelow:ground.atOrBelow,supported:true});
    if (hit && (!allowed || allowed.has(hit.material))) candidates.push({x,y,at});
  }

  const objects = [], bins = new Map();
  for (let i = candidates.length-1; i >= 0 && objects.length < group.count; i--) {
    const j = Math.floor(terrain.random(2,index,i,0,0)*(i+1));
    const {x,y,at} = candidates[j];
    candidates[j] = candidates[i];
    if (minSpacing > 1) {
      const bx = Math.floor(x/minSpacing), by = Math.floor(y/minSpacing);
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1 && !near; dx++) {
        const bin = bins.get((bx+dx)+','+(by+dy));
        near = bin?.some(([px,py])=>Math.hypot(px-x,py-y)<minSpacing) ?? false;
      }
      if (near) continue;
      const key = bx+','+by, bin = bins.get(key) ?? [];
      bin.push([x,y]);
      bins.set(key,bin);
    }
    objects.push(place(terrain,group.object,{...ground,at}));
  }
  if (objects.length !== group.count)
    throw Error('Scatter '+index+' could place '+objects.length+' of '+group.count+' objects with the specified footprint, materials and spacing');
  return objects;
}

export function expandEnvironment(spec, inputs) {
  const terrain = compileEnvironment(spec);
  const cuboids = terrain.cuboids();
  const terrainObjects = cuboids.map(({from,to,material})=>({
    name:'Terrain · '+material,
    native:terrain.palette.get(material).native,
    corner:from.map(terrain.toWorld),
    repeat:to.map((n,i)=>n-from[i])
  }));
  const objects = inputs.map(item=>Object.hasOwn(item,'ground') ?
    place(terrain,item,groundSettings(item.ground,true)) : item);
  const scattered = scatterGroups(spec).flatMap((group,index)=>scatter(terrain,group,index));
  return {
    objects:[...objects,...scattered,...terrainObjects],
    palette:[...terrain.palette.values()].map(material=>material.native),
    stats:{bounds:terrain.bounds,blocks:terrain.blocks,cuboids:cuboids.length,
      groundPlacements:inputs.filter(item=>Object.hasOwn(item,'ground')).length,scattered:scattered.length}
  };
}
