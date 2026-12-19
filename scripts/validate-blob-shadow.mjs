import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import zlib from 'node:zlib';
import {read,build,render} from './thumbnail.mjs';import {shadowTexture} from './shadow-texture.mjs';import {expandBlobShadows} from './blob-shadow.mjs';
const [seed,catalog,out]=process.argv.slice(2);
if(!out)throw Error('Usage: node validate-blob-shadow.mjs MINIMAL_SCENE.json CATALOG.json OUTPUT_DIR');
const s=read(seed);if(s.objects.length!==1||!s.objects[0].blobShadow)throw Error('Seed must contain exactly one authentic weapon with blobShadow options');
if(!s.world)throw Error('Validation requires an imported grass world');
if(s.world?.region)s.world.region=path.resolve(path.dirname(seed),s.world.region);
if(s.calibrationFile)s.calibrationFile=path.resolve(path.dirname(seed),s.calibrationFile);
// Isolate alpha compositing from stochastic AO, wind, and cast shadows.
s.render={...s.render,render_samples:1,render_ssao:false,render_aa:false,render_indirect:false,render_reflections:false,render_glow:false,render_shadows:false};s.background={...s.background,sky_clouds_speed:0,wind:false,fog_show:false};s.objects[0].castShadow=false;
const png=shadowTexture();let offset=8,compressed=[];
while(offset<png.length){const size=png.readUInt32BE(offset),name=png.toString('ascii',offset+4,offset+8);if(name==='IDAT')compressed.push(png.subarray(offset+8,offset+8+size));offset+=size+12;}
const pixels=zlib.inflateSync(Buffer.concat(compressed)),n=128,stride=n*4+1,alpha=(x,y)=>pixels[y*stride+x*4+4];
for(let y=0;y<n;y++)for(let x=0;x<n;x++){assert.equal(alpha(x,y),alpha(n-1-x,y));assert.equal(alpha(x,y),alpha(x,n-1-y));for(let c=0;c<3;c++)assert.equal(pixels[y*stride+x*4+1+c],0);}
assert.equal(alpha(0,0),0);assert(alpha(63,63)>250);for(let x=64;x<127;x++)assert(alpha(x,63)>=alpha(x+1,63));
assert.equal(expandBlobShadows(s).objects[0].castShadow,false);
const outputs=[];fs.mkdirSync(out,{recursive:true});
for(const opacity of [0,.2,.4,.65]){
 const name=opacity===0?'control':'opacity-'+String(opacity).replace('.','');const scene={...s,name:'Blob validation '+name,objects:[{...s.objects[0],blobShadow:{...s.objects[0].blobShadow,opacity}}]};
 const input=path.join(out,name+'.json'),project=path.join(out,name,'Validation.miproject'),image=path.join(out,name+'.png');
 fs.writeFileSync(input,JSON.stringify(scene,null,2));build(input,catalog,project);
 const p=read(project),blob=p.timelines.find(t=>t.temp==='lib_contact_shadow');
 assert.equal(blob.keyframes['0'].EMISSIVE,0);assert.equal(blob.blend_mode,'normal');assert.equal(blob.alpha_mode,0);assert.equal(blob.keyframes['0'].ROT_X,90);assert.equal(p.templates.find(t=>t.id==='lib_contact_shadow').shape.face_camera,false);
 assert(p.timelines.filter(t=>t.type==='model'||t.type==='bodypart').every(t=>t.shadows===false));
 const start=performance.now();const result=await render(project,image,{overwrite:true});outputs.push({...result,opacity,elapsedMs:Math.round(performance.now()-start)});
}
const report={texture:'pure black RGBA; symmetric monotonic radial alpha',material:'zero emission, zero metallic, roughness 1; normal alpha blend',castShadows:false,guiInteractions:0,outputs};fs.writeFileSync(path.join(out,'validation.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
