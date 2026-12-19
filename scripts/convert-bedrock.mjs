import fs from "node:fs";
process.on("uncaughtException", error => { console.error(error.message); process.exitCode = 1; });
const [input, pngPath, output, atlasPath, metadataPath, configPath] = process.argv.slice(2);
if (!configPath) throw Error("Usage: node convert-bedrock.mjs GEO PNG MODEL ATLAS_SPEC METADATA OPTIONS");
const options = JSON.parse(fs.readFileSync(configPath, "utf8").replace(/^\uFEFF/, ""));
const read = p => JSON.parse(fs.readFileSync(p, "utf8").replace(/^\uFEFF/, ""));
const write = (p, value) => fs.writeFileSync(p, JSON.stringify(value));
const sum = (a,b) => a.map((n,i)=>n+b[i]);
const sub = (a,b) => a.map((n,i)=>n-b[i]);
const rotate = ([x,y,z], angles) => {
  const radians = angles.map(v => v * Math.PI/180);
  const [s,t,u] = radians.map(Math.sin), [a,b,c] = radians.map(Math.cos);
  [y,z] = [y*a-z*s, y*s+z*a];
  [x,z] = [x*b+z*t, -x*t+z*b];
  return [x*c-y*u, x*u+y*c, z];
};
function translatedRotation(angles) {
  const source = [-angles[0], angles[1], -angles[2]];
  const [right,up,forward] = [[1,0,0],[0,1,0],[0,0,1]].map(v=>rotate(v,source));
  const pitch = Math.asin(Math.max(-1,Math.min(1,-forward[1])));
  const ratio = 180/Math.PI;
  if(Math.abs(Math.cos(pitch))<1e-7)
    return [pitch*ratio, Math.atan2(-right[2],right[0])*ratio,0];
  return [pitch*ratio,Math.atan2(forward[0],forward[2])*ratio,Math.atan2(right[1],up[1])*ratio];
}
function originalVector(v,angles) {
  return rotate(v,[-angles[0], angles[1], -angles[2]]);
}
function standardUV([u,v],[x,y,z], mirror) {
  const face=(x,y,w,h)=>({uv:[x,y],uv_size:[w,h]});
  const result={
    west:face(u,v+z,z,y),north:face(u+z,v+z,x,y),east:face(u+z+x,v+z,z,y),south:face(u+2*z+x,v+z,x,y),
    up:face(u+z,v,x,z),down:face(u+z+x,v+z,x,-z)
  };
  if(mirror){
    [result.east,result.west]=[result.west,result.east];
    for(const f of Object.values(result)){f.uv[0]+=f.uv_size[0];f.uv_size[0]*=-1;}
  }
  return result;
}
  const name = options.name;
  const geometries = read(input)["minecraft:geometry"];
  const g = options.geometryId
    ? geometries?.find(entry => entry.description?.identifier === options.geometryId)
    : geometries?.length === 1 ? geometries[0] : undefined;
  if (!g?.description || !Array.isArray(g.bones)) throw Error(name+": expected a single Bedrock geometry or an explicit geometryId");
  const png = fs.readFileSync(pngPath);
  if (png.subarray(0,8).toString("hex") !== "89504e470d0a1a0a") throw Error(name+": source UV texture must be PNG");
  const factor = [png.readUInt32BE(16)/g.description.texture_width,png.readUInt32BE(20)/g.description.texture_height];
    if (factor.some(value => !Number.isFinite(value) || value <= 0)) throw Error(name+": invalid geometry texture size");
  const byName = new Map(g.bones.map(b=>[b.name,b]));
  if (byName.size !== g.bones.length || g.bones.some(b=>!b.name || (b.parent && !byName.has(b.parent)))) throw Error(name+": duplicate or missing bone names");
  for (const bone of g.bones) {
    const seen = new Set();
    for (let item = bone; item; item = byName.get(item.parent)) {
      if (seen.has(item.name)) throw Error(name+": cyclic hierarchy");
      seen.add(item.name);
    }
  }
  const children = new Map();
  for(const b of g.bones) {
    const parent=b.parent??"";
    if(!children.has(parent)) children.set(parent,[]);
    children.get(parent).push(b);
  }
  const excluded = new Set(options.omitBones ?? []);
  const atlasWidth=512;
  const blits=[];
  const points=[];
  let ax=1,ay=1,row=0;
  let shapeCount=0;
  function convert(b, parent = [0,0,0], world = v=>v) {
        if (excluded.has(b.name) || b.neverRender) return null;
    if (b.poly_mesh || b.texture_meshes) throw Error(name+": this converter supports cube geometry only");
    const pivot=b.pivot??[0,0,0], rotation=b.rotation??[0,0,0], position=sub(pivot,parent);
    const place = v => world(sum(position,originalVector(v,rotation)));
    const parts=(children.get(b.name)??[]).map(child=>convert(child,pivot,place)).filter(Boolean);
    const shapes=[];
    for (const cube of b.cubes??[]) {
            if (!cube.uv || !Array.isArray(cube.origin) || !Array.isArray(cube.size)) throw Error(name+": incomplete cube in "+b.name);
      if (cube.size.length !== 3 || cube.origin.length !== 3 || ![...cube.size,...cube.origin].every(Number.isFinite)) throw Error(name+": invalid cube coordinates in "+b.name);
      const origin = cube.origin.map((value,i)=>value+Math.min(0,cube.size[i]));
      const dimensions = cube.size.map(Math.abs);
      const map=Array.isArray(cube.uv)?standardUV(cube.uv,dimensions,cube.mirror??b.mirror):cube.uv;
      const [geoW,geoH,geoD] = dimensions;
      const width = (keys,dim,fallback) => Math.max(1,...keys.map(k=>Math.round(Math.abs(map[k]?.uv_size?.[dim]??fallback)*factor[dim])));
      const x = width(["north","south","up","down"],0,geoW);
      const y = width(["north","south","east","west"],1,geoH);
      const z = Math.max(width(["east","west"],0,geoD),width(["up","down"],1,geoD));
      const netW=2*x+2*z,netH=y+z;
      if(netW+2>atlasWidth)throw Error(name+": UV net is wider than the atlas");
      if(ax+netW>=atlasWidth){ax=1;ay+=row+2;row=0;}
      row=Math.max(row,netH);
      const dest={west:[ax,ay+z,z,y],south:[ax+z,ay+z,x,y],east:[ax+z+x,ay+z,z,y],north:[ax+2*z+x,ay+z,x,y],up:[ax+z,ay,x,z],down:[ax+z+x,ay,x,z]};
      for(const [face,rect] of Object.entries(dest)){
        const uv=map[face];
        if(!uv?.uv) continue;
        if (uv.uv_rotation || uv.rotation) throw Error(name+": rotated face UV requires a dedicated conversion");
        const defaultSize=["east","west"].includes(face)?[geoD,geoH]:["north","south"].includes(face)?[geoW,geoH]:[geoW,geoD];
        const span=uv.uv_size??defaultSize;
        if(!span[0]||!span[1])continue;
        const [u,v]=uv.uv;
        blits.push({dest:rect,src:[u*factor[0],v*factor[1],span[0]*factor[0],span[1]*factor[1]]});
      }
      const offset=sub(cube.pivot??pivot,pivot);
      const localRotation=cube.rotation??[0,0,0];
      const inflate=cube.inflate??0;
      const actual=dimensions.map(d=>Math.max(.002,d+2*inflate));
      const scale=actual.map((d,i)=>d/[x,y,z][i]);
      const start=sub(origin,cube.pivot??pivot).map(v=>v-inflate);
      const from=start.map((n,i)=>n/scale[i]);
      shapes.push({type:"block",from,to:sum(from,[x,y,z]),scale,position:offset,rotation:translatedRotation(localRotation),uv:[ax+z,ay+z]});
      shapeCount++;
      for(let bit=0;bit<8;bit++){
        const corner=start.map((d,i)=>d+((bit&(1<<i))?actual[i]:0));
        points.push(place(sum(offset,originalVector(corner,localRotation))));
      }
      ax+=netW+2;
    }
    if(!parts.length&&!shapes.length)return null;
    return {name:b.name,position,rotation:translatedRotation(rotation),shapes,parts};
  }
  const parts=(children.get("")??[]).map(b=>convert(b)).filter(Boolean);
  if(!parts.length)throw Error(name+": no renderable model parts");
  const bounds=[0,1,2].map(i=>[Math.min(...points.map(p=>p[i])),Math.max(...points.map(p=>p[i]))]);
  const [,maxZ]=bounds[2], [minZ]=bounds[2];
  const endCount = edge=>points.filter(p=>Math.abs(p[2]-edge)<(maxZ-minZ)*.28&&p[1]<(bounds[1][0]+bounds[1][1])/2).length;
  const forward=endCount(maxZ)<endCount(minZ)?1:-1;
  const origin=bounds.map(([lo,hi])=>(lo+hi)/2);origin[1]=bounds[1][0];
  const atlasSize=Math.max(atlasWidth,2**Math.ceil(Math.log2(ay+row+2)));
  if (atlasSize > 4096) throw Error(name+": UV atlas exceeds 4096 pixels");
  const model = { name, texture:options.textureFilename, texture_size:[atlasSize,atlasSize],
    parts:[{name:"Imported model",position:origin.map(n=>-n),parts}] };
  write(output,model);
  write(atlasPath,{size:atlasSize,blits});
  write(metadataPath,{bounds,shapeCount,forward,length:bounds[2][1]-bounds[2][0]});


