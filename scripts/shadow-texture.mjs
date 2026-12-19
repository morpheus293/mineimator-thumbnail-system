import zlib from "node:zlib";

function chunk(name, payload) {
  const body=Buffer.concat([Buffer.from(name),payload]);
  const encoded=Buffer.alloc(body.length+8);
  encoded.writeUInt32BE(payload.length,0);
  body.copy(encoded,4);
  let crc=0xffffffff;
  for(const byte of body) {
    crc^=byte;
    for(let i=0;i<8;i++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  encoded.writeUInt32BE((~crc)>>>0,encoded.length-4);
  return encoded;
}

export function shadowTexture() {
  const size=128, stride=size*4+1;
  const scanlines=Buffer.alloc(size*stride);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const distance=Math.hypot((2*x+1-size)/size,(2*y+1-size)/size);
    // Continuous symmetric falloff; no hard center plateau or opaque rim.
    const t=Math.max(0,Math.min(1,distance));
    scanlines[y*stride+x*4+4]=Math.round(255*(1-t*t*(3-2*t)));
  }
  const header=Buffer.alloc(13);
  header.writeUInt32BE(size,0);
  header.writeUInt32BE(size,4);
  header[8]=8;
  header[9]=6;
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a","hex"),
    chunk("IHDR",header),chunk("IDAT",zlib.deflateSync(scanlines)),chunk("IEND",Buffer.alloc(0))
  ]);
}
