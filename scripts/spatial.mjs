import { projectMeshes } from './mesh-bundle.mjs';
import path from 'node:path';
import { readChunk, lookup } from './anvil.mjs';
import { blockSize, compileEnvironment } from './environment.mjs';
import { fields, point } from './validation.mjs';
import { take, transform, inverse, values } from './production.mjs';

const swap = ([x,y,z]) => [x,z,y];
const mix = (a,b,t) => a.map((x,i)=>x+(b[i]-x)*t);
const within = (p,lo,hi) => p.every((v,i)=>lo[i]<=v&&v<hi[i]);
const xyz = (p,label) => point(p,3,label);
const blocks = /^(?:minecraft:)?(?:grass_block|dirt|coarse_dirt|stone|deepslate|cobblestone|sand|red_sand|gravel|bedrock|clay|netherrack|(?:[a-z_]+_)?planks|(?:[a-z_]+_)?log|(?:[a-z_]+_)?concrete)$/;
const air = /^(?:minecraft:)?(?:air|cave_air|void_air)$/;
const status = block => air.test(block)?'clear':blocks.test(block)?'blocked':'unknown';
const MAX_CELLS = 100000;

function interval(a,b,lo,hi) {
  let first=0,last=1;
  for(let axis=0;axis<3;axis++){
    const delta=b[axis]-a[axis];
    if(delta===0){
      if(a[axis]<lo[axis]||a[axis]>=hi[axis])return null;
      continue;
    }
    const u=(lo[axis]-a[axis])/delta, v=(hi[axis]-a[axis])/delta;
    first=Math.max(first,Math.min(u,v));
    last=Math.min(last,Math.max(u,v));
    if(first>=last)return null;
  }
  return [first,last];
}

function worldLayer(id,from,to,dir,local,unlocal,filtered) {
  if(!from.every((n,i)=>Number.isSafeInteger(n)&&Number.isSafeInteger(to[i])&&to[i]>n))
    throw Error('Invalid world selection bounds');
  const chunks=new Map();
  function cellAt(cell) {
    const [x,y,z]=cell;
    const cx=Math.floor(x/16),cz=Math.floor(z/16),sy=Math.floor(y/16);
    let block;
    try{
      const key=cx+','+cz;
      if(!chunks.has(key))chunks.set(key,readChunk(dir,cx,cz));
      const chunk=chunks.get(key);
      const bs=chunk?.sections?.find(s=>(s.Y>127?s.Y-256:s.Y)===sy)?.block_states;
      const palette=bs?.palette;
      let entry;
      if(palette?.length===1)entry=palette[0];
      else if(palette?.length>1 && bs.data?.length) {
        const index=(y&15)*256+(z&15)*16+(x&15);
        entry=palette[lookup(bs.data,index,Math.max(4,Math.ceil(Math.log2(palette.length))))];
      }
      block=typeof entry==='string'?entry:entry?.Name;
    }catch{/* Unreadable or unsupported chunk data is unknown. */}
    return {id,cell,block:block??null,status:filtered||!block?'unknown':status(block),provenance:'anvil'};
  }
  function forward([x,y,z],direction=false){
    const q=direction?[z,-x,y]:[z-from[2],to[0]-x,y-from[1]];
    return local(q.map(v=>v*blockSize),direction);
  }
  function backward(p,direction=false){
    const [x,y,z]=unlocal(p,direction).map(v=>v/blockSize);
    return direction?[-y,z,x]:[to[0]-y,from[1]+z,from[2]+x];
  }
  function occupancy(p){
    const at=backward(p),cell=at.map(Math.floor);
    if(!within(at,from,to))return null;
    return {...cellAt(cell),center:forward(cell.map(x=>x+.5))};
  }
  function hits(a,b){
    const u=backward(a),v=backward(b),range=interval(u,v,from,to);
    if(!range)return [];
    const [entry,exit]=range, cuts=[entry,exit];
    for(let axis=0;axis<3;axis++){
      const delta=v[axis]-u[axis];
      if(!delta)continue;
      const x=u[axis]+delta*entry,y=u[axis]+delta*exit;
      const low=Math.floor(Math.min(x,y))+1,high=Math.ceil(Math.max(x,y));
      if(high-low>MAX_CELLS)return [{t:entry,id,status:'unknown',reason:'segment-limit'}];
      for(let edge=low;edge<high;edge++){
        const t=(edge-u[axis])/delta;
        if(t>entry&&t<exit)cuts.push(t);
      }
    }
    cuts.sort((a,b)=>a-b);
    let unknown;
    for(let i=1;i<cuts.length;i++){
      if(cuts[i]-cuts[i-1]<1e-12)continue;
      const cell=mix(u,v,(cuts[i]+cuts[i-1])/2).map(Math.floor);
      const hit={...cellAt(cell),t:cuts[i-1]};
      if(hit.status==='blocked')return unknown?[unknown,hit]:[hit];
      if(hit.status==='unknown')unknown??=hit;
    }
    return unknown?[unknown]:[];
  }
  return {id,forward,backward,occupancy,hits,bottom:Math.min(...[from[0],to[0]].flatMap(x=>
    [from[1],to[1]].flatMap(y=>[from[2],to[2]].map(z=>forward([x,y,z])[2]))))};
}

function box(id,lo,hi,block,local,unlocal) {
  const result={id,block,status:status(block),provenance:'procedural'};
  return {
    occupancy:p=>within(unlocal(p),lo,hi)?result:null,
    hits(a,b){
      const range=interval(unlocal(a),unlocal(b),lo,hi);
      return range&&result.status!=='clear'?[{...result,t:range[0]}]:[];
    },
    bottom:Math.min(...[lo[0],hi[0]].flatMap(x=>[lo[1],hi[1]].flatMap(y=>
      [lo[2],hi[2]].map(z=>local([x,y,z])[2]))))
  };
}
const identity=p=>p;
const unknown=id=>({
  occupancy:()=>({id,status:'unknown',reason:'unsupported-terrain'}),
  hits:()=>[{id,t:0,status:'unknown',reason:'unsupported-terrain'}],bottom:0
});
const length=p=>Math.hypot(...p);
function nativeScale(p,t){
  return [0,1,2].map(axis=>length(transform(p,t,[0,1,2].map(i=>+(i===axis)),true)));
}
function supportedTransform(p,t){
  for(let current=t;current;current=p.timelines.find(a=>a.id===current.parent)){
    if(current.rot_point_custom&&current.rot_point?.some(Boolean))return false;
    if(take(current,'SCA',1).some(x=>!Number.isFinite(x)||x<=0))return false;
    if(Object.keys(current.keyframes??{}).some(k=>k!=='0'))return false;
  }
  // Parent transforms use renderer-specific pivot and inheritance rules.
  return !t.parent||t.parent==='root';
}

export function spatialModel(input,filename) {
  const layers=[],worlds=[],terrain=[];
  const meshTimelines=input.format===34?projectMeshes(input,filename).timelines:new Map();
  const dir=path.dirname(path.resolve(filename));
  const addWorld=(...args)=>{const layer=worldLayer(...args);layers.push(layer);worlds.push(layer);};
  if(input.format===34){
    const templates=new Map(input.templates.map(t=>[t.id,t]));
    const resources=new Map(input.resources.map(r=>[r.id,r]));
    for(const t of input.timelines){
      if(meshTimelines.has(t.id)||!['block','scenery'].includes(t.type)||t.visibility===false||values(t).VISIBLE===false)continue;
      const template=templates.get(t.temp);
      const res=resources.get(template?.scenery);
      let scale=null;
      try{scale=nativeScale(input,t);}catch{/* Unsupported inheritance. */}
      if(t.type==='scenery'||template?.block?.repeat_enable)terrain.push({id:t.id,scale});
      if(!supportedTransform(input,t)){layers.push(unknown(t.id));continue;}
      const local=(p,d)=>transform(input,t,p,d),unlocal=(p,d)=>inverse(input,t,p,d);
      if(t.type==='scenery'){
        if(res?.type!=='fromworld'||!t.rot_point_custom){layers.push(unknown(t.id));continue;}
        addWorld(t.id,swap(res.world_box_start),swap(res.world_box_end),
          path.resolve(dir,res.world_regions_dir),local,unlocal,
          !!res.world_filter_mode||!!res.world_filter_array?.length);
      }else if(template?.block?.name){
        const repeat=template.block.repeat_enable?template.block.repeat:[1,1,1];
        if(!Array.isArray(repeat)||repeat.length!==3||repeat.some(n=>!Number.isSafeInteger(n)||n<=0)){
          layers.push(unknown(t.id));continue;
        }
        const [w,d,h]=swap(repeat).map(n=>n*blockSize);
        layers.push(box(t.id,[-w/2,-d/2,0],[w/2,d/2,h],template.block.name,local,unlocal));
      }else layers.push(unknown(t.id));
    }
  }else{
    if(input.environment){
      const env=compileEnvironment(input.environment);
      layers.push(...env.cuboids().map(({from,to,material})=>
        box(material,from.map(env.toWorld),to.map(env.toWorld),
          env.palette.get(material).native.id,identity,identity)));
    }
    if(input.world){
      const w=input.world;
      const offset=xyz(w.position??[0,0,0],'world.position');
      if(w.rotation?.some(Boolean)||w.scale!==undefined&&w.scale!==1)
        throw Error('Use a built project for transformed world selections');
      addWorld('world_terrain',xyz(w.from,'world.from'),xyz(w.to,'world.to'),path.resolve(dir,w.region),
        (p,d)=>d?p:p.map((x,i)=>x+offset[i]),(p,d)=>d?p:p.map((x,i)=>x-offset[i]),false);
    }
    if(!input.environment&&!input.world)throw Error('Spatial query requires a project or a world/environment manifest');
  }
  function occupancy(at){
    const results=layers.map(l=>l.occupancy(at)).filter(Boolean);
    return results.find(r=>r.status==='blocked')??results.find(r=>r.status==='unknown')??
      results[0]??{status:'clear'};
  }
  function clearance(from,to){
    const hits=layers.flatMap(l=>l.hits(from,to)).sort((a,b)=>a.t-b.t);
    const endpoint=occupancy(to);
    if(endpoint.status!=='clear')hits.push({...endpoint,t:1});
    const first=hits.find(h=>h.status==='blocked'),uncertain=hits.find(h=>h.status==='unknown');
    if(first)return {status:'blocked',hit:{...first,point:mix(from,to,first.t)},uncertainBefore:!!uncertain&&uncertain.t<=first.t};
    return uncertain?{status:'unknown',hit:uncertain}:{status:'clear'};
  }
  function support(at){
    const current=occupancy(at);
    if(current.status!=='clear')return {status:current.status,height:null};
    const bottom=Math.min(at[2],...layers.map(l=>l.bottom))-1;
    const ray=clearance(at,[at[0],at[1],bottom]);
    if(ray.status==='blocked'&&!ray.uncertainBefore)return {status:'supported',height:ray.hit.point[2],hit:ray.hit};
    return {status:ray.status==='clear'?'unsupported':'unknown',height:null};
  }
  function mesh(id){
    const bundle=meshTimelines.get(id);
    if(!bundle)throw Error('Unknown mesh timeline '+id);
    const t=input.timelines.find(t=>t.id===id);
    const [x,z,y]=t.rot_point??[0,0,0];
    for(let node=t;node;node=input.timelines.find(parent=>parent.id===node.parent)){
      if(Object.keys(node.keyframes??{}).some(frame=>frame!=='0') ||
        (node!==t&&node.rot_point_custom&&node.rot_point?.some(Boolean)))
        throw Error('Unsupported mesh transform '+id);
    }
    if(!t.rot_point_custom)throw Error('Mesh timeline requires an explicit pivot '+id);
    const map=p=>transform(input,t,[p[0]-x,p[1]-y,p[2]-z]);
    const points=bundle.manifest.geometry.map(map);
    const world={min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};
    for(const p of points)for(let i=0;i<3;i++){
      world.min[i]=Math.min(world.min[i],p[i]);world.max[i]=Math.max(world.max[i],p[i]);
    }
    return {local:bundle.manifest.bounds,world,points,landmarks:bundle.manifest.landmarks.map(map),pivot:map([x,y,z])};
  }
  return {worlds,terrain,occupancy,clearance,support,mesh,meshTimelines};
}

export function querySpatial(input,filename,request){
  fields(request,['queries'],'spatial request');
  if(!Array.isArray(request.queries)||request.queries.length>256)throw Error('Expected up to 256 spatial queries');
  const model=spatialModel(input,filename);
  return {results:request.queries.map(q=>{
    switch(q.type){
      case 'world-to-scene':case 'scene-to-world':{
        fields(q,['type','at','id','direction'],'conversion');
        if(q.direction!==undefined&&typeof q.direction!=='boolean')throw Error('direction must be boolean');
        const world=q.id?model.worlds.find(w=>w.id===q.id):model.worlds.length===1?model.worlds[0]:null;
        if(!world)throw Error('Select a supported world terrain ID');
        const at=xyz(q.at,'at'), forward=q.type==='world-to-scene';
        const result=forward?world.forward(at,q.direction):world.backward(at,q.direction);
        return !forward&&!q.direction?{point:result,cell:result.map(Math.floor)}:{point:result};
      }
      case 'mesh-bounds':{
        fields(q,['type','id'],'mesh bounds');
        const {local,world,landmarks,pivot}=model.mesh(q.id);
        return {local,world,landmarks,pivot};
      }
      case 'occupancy':case 'support':
        fields(q,['type','at'],q.type);
        return model[q.type](xyz(q.at,'at'));
      case 'clearance':
        fields(q,['type','from','to'],'clearance');
        return model.clearance(xyz(q.from,'from'),xyz(q.to,'to'));
      default:throw Error('Unknown spatial query type '+q.type);
    }
  })};
}

