import fs from 'node:fs';
import path from 'node:path';
import { readChunk, lookup } from './anvil.mjs';
const [world, limitArg = "5"] = process.argv.slice(2);
const limit = Number(limitArg);
if (!world || !Number.isInteger(limit) || limit < 1 || limit > 30) {
  console.error("Usage: node find-plains.mjs WORLD_OR_REGION_DIRECTORY [MAX_RESULTS]");
  process.exit(2);
}
const root = path.resolve(world);
const dir = fs.existsSync(path.join(root,"region")) ? path.join(root,"region") : root;

function height(c,x,z) {
  const h=c.Heightmaps?.WORLD_SURFACE;
  if (!h) return NaN;
  return lookup(h,z*16+x,9)-65;
}
function chunkOverview(c) {
  if(!c?.Status?.endsWith('full')||!c.Heightmaps?.WORLD_SURFACE)return;
  const h=[]; let plains=0, grass=0, water=0;
  const sections=new Map(c.sections.map(s=>[s.Y>127?s.Y-256:s.Y,s]));
  for(let z=0;z<16;z+=2)for(let x=0;x<16;x+=2) {
    const y=height(c,x,z); if(!Number.isFinite(y))continue;
    const section=sections.get(Math.floor(y/16));
    if(!section?.biomes?.palette||!section?.block_states?.palette)continue;
    const b=section.biomes, bs=section.block_states;
    const biome=b.palette[lookup(b.data,(y&15)>>2<<4 | (z>>2)<<2 | x>>2,Math.max(1,Math.ceil(Math.log2(b.palette.length))))];
    if(biome==='minecraft:plains')plains++;
    const entry=bs.palette[lookup(bs.data,((y&15)*16+z)*16+x,Math.max(4,Math.ceil(Math.log2(bs.palette.length))))];
    const type=typeof entry==='string'?entry:entry?.Name;
    if(/grass|tall_grass/.test(type))grass++;
    if(/water|ice/.test(type))water++;
    h.push(y);
  }
  if(!h.length)return;
  h.sort((a,b)=>a-b); return {x:c.xPos,z:c.zPos,low:h[2],high:h.at(-3),mid:h[Math.floor(h.length/2)],plains,grass,water};
}
try {
  const regions=fs.readdirSync(dir).filter(name=>/^r\.-?\d+\.-?\d+\.mca$/.test(name));
  if(!regions.length) throw Error("The directory has no Anvil region files.");
  const chunks=new Map(), key=(x,z)=>x+","+z;
  let readErrors=0;
  for(const file of regions) {
    const [,a,b]=file.split(".");
    for(let dz=0;dz<32;dz++) for(let dx=0;dx<32;dx++){
      const x=Number(a)*32+dx,z=Number(b)*32+dz;
      try {
        const overview=chunkOverview(readChunk(dir,x,z));
        if(overview) chunks.set(key(x,z),overview);
      } catch { readErrors++; }
    }
  }
  const scores=[];
  for(const chunk of chunks.values()){
    if(chunk.plains<57||chunk.grass<58||chunk.high-chunk.low>3) continue;
    for(const facing of [1,-1]){
      let score=0;
      for(let dz=-1;dz<=5;dz++) for(let dx=-3;dx<=3;dx++){
        const area=chunks.get(key(chunk.x+dx,chunk.z+dz*facing));
        if(area)score+=1+0.6*area.plains/64+0.28*area.grass/64-0.25*area.water/64;
      }
      score-=0.9*(chunk.high-chunk.low);
      scores.push({x:chunk.x*16+8,y:chunk.mid,z:chunk.z*16+8,flatness:chunk.high-chunk.low,viewAlongZ:facing,score:Number(score.toFixed(2))});
    }
  }
  scores.sort((a,b)=>b.score-a.score);
  console.log(JSON.stringify({region:dir,chunks:chunks.size,readErrors,candidates:scores.slice(0,limit)}));
  if(!chunks.size) process.exitCode=1;
} catch(error) { console.error(error.message); process.exitCode=1; }

