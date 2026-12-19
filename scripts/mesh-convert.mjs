import assert from 'node:assert/strict';
import zlib from 'node:zlib';

// The format-2 writer and readback follow the verified Nightfall feasibility converter.
export const rendererProfile='extended-2.0.2-win-format2-v1';
export const rendererSha256='a89337a500933d335d0ed9b245b7ddbcfc68e11ab79abd0b19e1608913704036';
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const sub = (a, b) => a.map((x, i) => x - b[i]);
const mul = (a, k) => a.map(x => x * k);
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit = a => mul(a, 1/Math.hypot(...a));
const xyz = (stream, index, stride) => stream.slice(index * stride, (index + 1) * stride);
const range = vertices => {
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(const v of vertices)for(let i=0;i<3;i++){
    min[i]=Math.min(min[i],v[i]);max[i]=Math.max(max[i],v[i]);
  }
  return {min,max};
};
const i64 = n => {const b=Buffer.alloc(8); b.writeBigInt64BE(BigInt(n)); return b;};
const pack = v => v.reduce((val, x, i) => val | (Math.trunc((Math.max(-1,Math.min(1,x))+1)*127.5) << (8*i)),0);
const unpack = n => [0,1,2].map(i=>((n >>> (i*8)) & 255)/127.5-1);
const base = [0,0,0.8];
const dimensions = [2,2,5];
const cachePosition = ([x,y,z]) => [32-y,x,z];
const cacheDirection = ([x,y,z]) => [-y,x,z];
const mapSource = ([x,y,z]) => [x,z,y];
const sourcePosition = v => mul(mapSource(sub(v,base)),16);
const sourceNormal = v => unit(cacheDirection(mapSource(v)));
export const carrier = Buffer.from([0,0,0,1,0,1,0,1,0,0]); // empty Minecraft block cell

export function convertEpicFightMesh(source,kind) {
  const {positions,uvs,normals,parts,vindices,vcounts,weights} = source.vertices ?? {};
  assert(positions && uvs && normals && parts && Object.keys(parts).length, 'Expected Epic Fight positions, UVs, normals and parts');
  const part = {stride:3,count:0,array:[]};
  const ranges = [];
  for(const [name,section] of Object.entries(parts)) {
    assert(section.stride===3 && Number.isSafeInteger(section.count) && section.count>=0 &&
      section.count%3===0 && section.array?.length===section.count*3, 'Invalid Epic Fight part '+name);
    ranges.push({name,start:part.count/3,count:section.count/3});
    part.count+=section.count;
    assert(part.count<=300000, 'Epic Fight corner limit exceeded');
    for(const i of section.array)part.array.push(i);
  }
  for (const [table,stride] of [[positions,3],[uvs,2],[normals,3],[part,3]]) {
    assert.equal(table.stride,stride);
    assert(Number.isSafeInteger(table.count) && table.count>0 && table.count<=300000, 'Invalid attribute count');
    assert.equal(table.array.length, table.count*stride);
    assert(table.array.every(Number.isFinite));
  }
  assert(part.count>0 && part.count<=300000 && part.count%3===0, 'Invalid triangle corner count');
  const vertices = [], indices = [], tuples = new Map(), triangleOrdinals=[];
  if(kind==='blade-only') assert(vcounts?.array?.length===positions.count && vcounts.array.every(n=>n===1) && weights?.array?.length===1 && weights.array[0]===1 && vindices?.array?.length===2*positions.count, 'Blade component requires rigid Nightfall joints');
  for(let i=0;i<part.array.length;i+=9) {
    if(kind==='blade-only') {
      const joints=[0,3,6].map(j=>vindices.array[part.array[i+j]*2]);
      assert(joints.every(j=>j===joints[0]), 'Blade component crosses joint groups');
      if(joints[0]!==13) continue;
    }
    triangleOrdinals.push(i/9);
  }
  assert(triangleOrdinals.length, 'Mesh component has no triangles');
  const selected=new Set(triangleOrdinals); const usedPositions=new Set();
  for (let offset=0; offset<part.array.length; offset+=3) {
    if(!selected.has(Math.floor(offset/9)))continue;
    const tuple=part.array.slice(offset,offset+3);
    tuple.forEach((id,i)=>assert(Number.isInteger(id) && id>=0 && id<[positions,uvs,normals][i].count));
    usedPositions.add(tuple[0]);
    const key=tuple.join('/');
    if(!tuples.has(key)) {
      const [p,u,n]=tuple;
      const local=sourcePosition(xyz(positions.array,p,3));
      const pos=cachePosition(local);
      const uv=xyz(uvs.array,u,2);
      const normal=sourceNormal(xyz(normals.array,n,3));
      tuples.set(key,vertices.length);
      vertices.push({local,pos,uv,normal,tangent:[0,0,0]});
    }
    indices.push(tuples.get(key));
  }

  // The source-to-local basis reflects handedness. Restore outward winding.
  for(let i=0;i<indices.length;i+=3) {
    const swap=indices[i+1]; indices[i+1]=indices[i+2];indices[i+2]=swap;
  }
  let degenerate=0, uvDegenerate=0, sourceAligned=0, sourceOpposed=0;
  for(let i=0;i<indices.length;i+=3) {
    const [a,b,c]=indices.slice(i,i+3).map(j=>vertices[j]);
    const e1=sub(b.pos,a.pos),e2=sub(c.pos,a.pos);
    const face=cross(e1,e2);
    if(Math.hypot(...face)<1e-12*256) degenerate++;
    else if(dot(face,a.normal)<0) sourceAligned++;
    else sourceOpposed++;
    const [s1,t1]=sub(b.uv,a.uv),[s2,t2]=sub(c.uv,a.uv);
    const det=s1*t2-s2*t1;
    if(Math.abs(det)<1e-12) {uvDegenerate++;continue;}
    const tangent=mul(sub(mul(e1,t2),mul(e2,t1)),1/det);
    for(const v of [a,b,c]) v.tangent=v.tangent.map((x,k)=>x+tangent[k]);
  }
  let packedNormalAngle=0, maxPositionError=0,maxUvError=0;
  const vertexBytes=Buffer.alloc(vertices.length*36);
  for(const [i,v] of vertices.entries()) {
    const offset=i*36;
    v.pos.forEach((x,j)=>vertexBytes.writeFloatLE(x,offset+j*4));
    vertexBytes.writeUInt32LE(pack(v.normal),offset+12);
    vertexBytes.writeUInt32LE(0xffffffff,offset+16);
    v.uv.forEach((x,j)=>vertexBytes.writeFloatLE(x,offset+20+j*4));
    let tangent=sub(v.tangent,mul(v.normal,dot(v.normal,v.tangent)));
    if(Math.hypot(...tangent)<1e-9) tangent=cross(v.normal,Math.abs(v.normal[2])<0.8?[0,0,1]:[0,1,0]);
    vertexBytes.writeUInt32LE(pack(unit(tangent)),offset+32);
  }
  const indexBytes=Buffer.alloc(indices.length*4);
  indices.forEach((x,i)=>indexBytes.writeUInt32LE(x,i*4));
  const slots=Array.from({length:36},(_,i)=>i===12 ?
    Buffer.concat([i64(1),i64(vertices.length),i64(indices.length),vertexBytes,indexBytes]):i64(0));
  const bytes=zlib.gzipSync(Buffer.concat([Buffer.from([2]),...dimensions.map(i64),...slots]));



  const decoded=zlib.gunzipSync(bytes);
  const get64=o=>Number(decoded.readBigInt64BE(o));
  assert.equal(decoded[0],2);
  assert.deepEqual([get64(1),get64(9),get64(17)],dimensions);
  let cursor=25;
  for(let slot=0;slot<36;slot++) {
    assert.equal(get64(cursor),slot===12?1:0);
    cursor+=8;
    if(slot!==12)continue;
    assert.equal(get64(cursor),vertices.length);
    assert.equal(get64(cursor+8),indices.length);
    cursor+=16;
    for(const [i,v] of vertices.entries()) {
      const read=(k)=>decoded.readFloatLE(cursor+k*4);
      const n=unit(unpack(decoded.readUInt32LE(cursor+12)));
      maxPositionError=Math.max(maxPositionError,...v.pos.map((x,k)=>Math.abs(x-read(k))));
      maxUvError=Math.max(maxUvError,...v.uv.map((x,k)=>Math.abs(x-read(5+k))));
      packedNormalAngle=Math.max(packedNormalAngle, Math.acos(Math.max(-1,Math.min(1,dot(n,v.normal))))*180/Math.PI);
      const tangent=unpack(decoded.readUInt32LE(cursor+32));
      assert(tangent.every(Number.isFinite));
      assert.equal(decoded.readUInt32LE(cursor+16),0xffffffff);
      assert.equal(decoded.readUInt32LE(cursor+28),0);
      cursor+=36;
    }
    for(const x of indices){assert.equal(decoded.readUInt32LE(cursor),x);cursor+=4;}
  }
  assert.equal(cursor,decoded.length);
  assert(maxPositionError<0.001 && maxUvError<1e-6 && packedNormalAngle<1);


  const geometry=Array.from(usedPositions,p=>sourcePosition(xyz(positions.array,p,3)));
  const bounds=range(geometry);
  const landmarks=[0,1,2].flatMap(axis=>['min','max'].map(end=>geometry.find(v=>v[axis]===bounds[end][axis])));
  return {bytes, geometry, bounds, landmarks, triangleCount:indices.length/3, vertexCount:vertices.length,
    ranges:kind==='blade-only'?ranges.map(({name,start,count})=>({name,sourceStart:start,sourceCount:count,drawnCount:triangleOrdinals.filter(i=>i>=start&&i<start+count).length})):ranges, sourceTriangleOrdinals:kind==='blade-only'?triangleOrdinals:undefined,
    profile:{basis:'[x,z,y]',sourcePivot:base,scale:16,dimensions,slot:12,alpha:'mask'},
    diagnostics:{degenerate,uvDegenerate,maxPositionError,maxUvError,packedNormalAngle,sourceAligned,sourceOpposed}};
}

