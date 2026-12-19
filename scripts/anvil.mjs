import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
function readNbt(buffer) {
  let o=0;
  const b=()=>buffer.readUInt8(o++);
  const i16=()=>{const v=buffer.readUInt16BE(o);o+=2;return v;};
  const i32=()=>{const v=buffer.readInt32BE(o);o+=4;return v;};
  const str=()=>{const n=i16();const v=buffer.toString('utf8',o,o+n);o+=n;return v;};
  function read(t) {
    switch(t) {
      case 1:return b();
      case 2:return i16();
      case 3:return i32();
      case 4:{const v=buffer.readBigInt64BE(o);o+=8;return v;}
      case 5:{const v=buffer.readFloatBE(o);o+=4;return v;}
      case 6:{const v=buffer.readDoubleBE(o);o+=8;return v;}
      case 7:{const n=i32();const v=buffer.subarray(o,o+n);o+=n;return v;}
      case 8:return str();
      case 9:{const type=b(),n=i32();return Array.from({length:n},()=>read(type));}
      case 10:{const v={}; for(let t=b();t;t=b())v[str()]=read(t);return v;}
      case 11:{const n=i32();return Array.from({length:n},i32);}
      case 12:{const n=i32();const v=buffer.subarray(o,o+n*8);o+=n*8;return v;}
      default:throw Error('tag '+t+' at '+o);
    }
  }
  const t=b();str();return read(t);
}
const regionCache = new Map();
export function readChunk(dir,x,z) {
  const rx=x>>5,rz=z>>5;
  const name=path.join(dir,`r.${rx}.${rz}.mca`);
  if (!regionCache.has(name)) { if (regionCache.size >= 3) regionCache.delete(regionCache.keys().next().value); regionCache.set(name,fs.existsSync(name)?fs.readFileSync(name):null); }
  const r=regionCache.get(name);
  if(!r?.length)return;
  const slot=((x&31)+(z&31)*32)*4;
  const offset=r.readUIntBE(slot,3)*4096;
  if(!offset||offset+5>=r.length)return;
  const size=r.readUInt32BE(offset);
  if (size < 1 || offset+4+size > r.length || size > r[slot+3]*4096-4) throw Error("Invalid Anvil chunk length");
  const type=r[offset+4];
  const compressed=r.subarray(offset+5,offset+4+size);
  const payload=type===2?zlib.inflateSync(compressed):type===1?zlib.gunzipSync(compressed):type===3?compressed:null;
  if(payload)return readNbt(payload); throw Error('Unsupported Anvil compression');
}
export function lookup(data,i,bits) {
  if(!data?.length)return 0;
  const n=Math.floor(64/bits);
  return Number(data.readBigUInt64BE(Math.floor(i/n)*8)>>BigInt((i%n)*bits)&((1n<<BigInt(bits))-1n));
}

