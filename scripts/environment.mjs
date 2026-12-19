import {createHash} from 'node:crypto';

export const blockSize = 16;
const coordinateLimit = 1_000_000;
const columnVisitLimit = 1_048_576;
const blockLimit = 4_194_304;
const cuboidLimit = 65_536;

export const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export function fields(value, keys, label) {
  if (!isRecord(value)) throw Error(label + ' must be an object');
  const unknown = Object.keys(value).find(key => !keys.includes(key));
  if (unknown !== undefined) throw Error(label + ' has unknown field ' + unknown);
}

export function point(value, dimensions, label, validate = Number.isFinite) {
  if (!Array.isArray(value) || value.length !== dimensions ||
      !Array.from(value).every(validate)) throw Error(label + ' requires ' + dimensions + ' valid coordinates');
  return value;
}

const gridInteger = value => Number.isSafeInteger(value) && Math.abs(value) <= coordinateLimit;
const gridNumber = value => Number.isFinite(value) && Math.abs(value) <= coordinateLimit;
const cellKey = (x,y) => x + ',' + y;

function ringContains(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a,b] = ring[j], [c,d] = ring[i];
    if (Math.min(a,c) <= x && x <= Math.max(a,c) && Math.min(b,d) <= y && y <= Math.max(b,d) &&
        (c-a)*(y-b) === (d-b)*(x-a)) return true;
    if ((b > y) !== (d > y) && x < a + (c-a)*(y-b)/(d-b)) inside = !inside;
  }
  return inside;
}

export function footprint(value, label) {
  fields(value, ['rect','polygon','holes'], label);
  if (Object.hasOwn(value, 'rect')) {
    if (Object.hasOwn(value, 'polygon') || Object.hasOwn(value, 'holes'))
      throw Error(label + ' needs either rect or polygon with optional holes');
    fields(value.rect, ['from','to'], label+'.rect');
    const from = point(value.rect.from, 2, label+'.rect.from', gridInteger);
    const to = point(value.rect.to, 2, label+'.rect.to', gridInteger);
    if (from.some((n,i) => n >= to[i])) throw Error(label + ' rectangle bounds must increase');
    return {from, to, contains:() => true};
  }
  function ring(points) {
    if (!Array.isArray(points) || points.length < 3) throw Error(label + ' ring needs at least three vertices');
    const checked = points.map(p => point(p, 2, label+' vertex', gridInteger));
    if (new Set(checked.map(([x,y])=>cellKey(x,y))).size < 3)
      throw Error(label + ' ring needs at least three distinct vertices');
    return checked;
  }
  const outer = ring(value.polygon);
  const holeInputs = value.holes ?? [];
  if (!Array.isArray(holeInputs)) throw Error(label + '.holes must be an array of rings');
  const holes = holeInputs.map(ring);
  const from = [...outer[0]], to = [...outer[0]];
  for (const vertex of outer) for (let i = 0; i < 2; i++) {
    from[i] = Math.min(from[i], vertex[i]);
    to[i] = Math.max(to[i], vertex[i]);
  }
  if (from.some((n,i)=>n === to[i])) throw Error(label + ' needs a nonempty polygon bounding box');
  return {from, to, contains:(x,y)=>ringContains(outer,x+.5,y+.5) &&
    !holes.some(hole=>ringContains(hole,x+.5,y+.5))};
}

export function* footprintCells({from,to,contains}) {
  for (let y = from[1]; y < to[1]; y++) for (let x = from[0]; x < to[0]; x++)
    if (contains(x,y)) yield [x,y];
}

function parsePalette(value) {
  if (!isRecord(value) || !Object.keys(value).length) throw Error('environment.palette needs at least one material');
  return new Map(Object.entries(value).map(([name,entry])=>{
    if (!/^[a-z][a-z0-9_-]{0,62}$/.test(name)) throw Error('Invalid material name ' + name);
    fields(entry, ['id','state','support'], 'palette.'+name);
    if (typeof entry.id !== 'string' || !entry.id || (entry.state !== undefined && !isRecord(entry.state)) ||
        (entry.support !== undefined && typeof entry.support !== 'boolean'))
      throw Error('Invalid native block selector or support flag for palette.'+name);
    const {support = true, ...selector} = entry;
    return [name,{support,native:{kind:'block',...selector}}];
  }));
}

function randomFor(seed) {
  if (!(Number.isSafeInteger(seed) || (typeof seed === 'string' && seed.length)))
    throw Error('environment.seed must be a safe integer or nonempty string');
  const base = createHash('sha256').update(JSON.stringify(seed)).digest().readUInt32LE();
  return (domain,a,b,c,d) => {
    let n = base ^ Math.imul(domain+1, 0x27d4eb2d) ^ Math.imul(a+1, 0x9e3779b1) ^
      Math.imul(b+1, 0x85ebca77) ^ Math.imul(c+1, 0xc2b2ae3d) ^ Math.imul(d+1, 0x165667b1);
    n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
    n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
    return ((n ^ (n >>> 16)) >>> 0) / 0x100000000;
  };
}

function parseLayers(layers, palette, label) {
  if (!Array.isArray(layers) || !layers.length) throw Error(label + ' needs top-down layers');
  return layers.map((layer, i)=>{
    fields(layer, ['material','depth'], label+'.layers['+i+']');
    const last = i === layers.length - 1;
    if (last ? Object.hasOwn(layer, 'depth') : !gridInteger(layer.depth) || layer.depth <= 0)
      throw Error(label + ' needs positive depths for upper layers and no depth for the bottom layer');
    const weights = typeof layer.material === 'string' ? [[layer.material,1]] :
      isRecord(layer.material) ? Object.entries(layer.material).sort(([a],[b])=>a<b?-1:a>b?1:0) : [];
    const total = weights.reduce((n,[,weight])=>n+weight,0);
    if (!weights.length || !Number.isFinite(total) ||
        weights.some(([name,w])=>!palette.has(name) || !Number.isFinite(w) || w<=0))
      throw Error(label + ' needs a known material or positive weights for known materials');
    return {depth:layer.depth ?? Infinity, weights, total};
  });
}

function elevation(top, area, label) {
  if (gridInteger(top)) return () => top;
  fields(top, ['axis','from','to','run'], label+'.top');
  const {axis,from,to,run = 1} = top;
  if (!['x','y'].includes(axis) || ![from,to,run].every(gridInteger) || run < 1)
    throw Error(label + '.top ramp needs x or y, integer from/to and a positive integer run');
  const i = axis === 'x' ? 0 : 1;
  const groups = Math.floor((area.to[i]-area.from[i]-1)/run);
  if (!groups && from !== to) throw Error(label + '.top ramp needs at least two runs for different elevations');
  return (x,y)=>{
    const g = Math.floor(((i === 0 ? x : y)-area.from[i])/run);
    return groups ? from + Math.floor((to-from)*g/groups) : from;
  };
}

function layeredSpans(low, high, layers, sample) {
  const spans = [];
  for (let i = 0; i < layers.length && high > low; i++) {
    const {depth,weights,total} = layers[i];
    const bottom = Math.max(low,high-depth);
    let material = weights[0][0];
    if (weights.length > 1) {
      let remaining = sample(i)*total;
      for (const [name,weight] of weights) {
        material = name;
        remaining -= weight;
        if (remaining < 0) break;
      }
    }
    spans.push({low:bottom,high,material});
    high = bottom;
  }
  return spans;
}

// Each column is a sorted stack of disjoint half-open intervals.
function overlay(previous, low, high, additions) {
  const spans = [...additions];
  for (const span of previous ?? []) {
    if (span.high <= low || span.low >= high) spans.push(span);
    else {
      if (span.low < low) spans.push({...span,high:low});
      if (span.high > high) spans.push({...span,low:high});
    }
  }
  spans.sort((a,b)=>a.low-b.low);
  const compact = [];
  for (const span of spans) {
    const last = compact.at(-1);
    if (last?.high === span.low && last.material === span.material)
      compact[compact.length-1] = {...last,high:span.high};
    else compact.push(span);
  }
  return compact;
}

export function compileEnvironment(spec) {
  fields(spec, ['seed','origin','palette','operations','scatter'], 'environment');
  const origin = point(spec.origin ?? [0,0,0],3,'environment.origin', value=>Number.isFinite(value) &&
    Math.abs(value)<=Number.MAX_SAFE_INTEGER/32);
  const palette = parsePalette(spec.palette);
  const random = randomFor(spec.seed ?? 0);
  if (!Array.isArray(spec.operations)) throw Error('environment.operations must be an array');
  const rows = new Map();
  let visits = 0;
  function reserve({from,to}) {
    visits += (to[0]-from[0])*(to[1]-from[1]);
    if (visits > columnVisitLimit) throw Error('Environment exceeds the footprint scan limit of '+columnVisitLimit+' cells');
  }
  function apply(x,y,low,high,additions = []) {
    if (low >= high) return;
    const row = rows.get(y);
    if (!additions.length && !row?.has(x)) return;
    const next = overlay(row?.get(x),low,high,additions);
    if (next.length) {
      if (row) row.set(x,next);
      else rows.set(y,new Map([[x,next]]));
    } else {
      row.delete(x);
      if (!row.size) rows.delete(y);
    }
  }
  for (const [index,op] of spec.operations.entries()) {
    const label = 'environment.operations['+index+']';
    if (op?.op === 'fill') {
      fields(op, ['op','footprint','fromZ','top','jitter','layers'], label);
      const area = footprint(op.footprint,label+'.footprint');
      const topAt = elevation(op.top,area,label);
      const layers = parseLayers(op.layers,palette,label);
      const jitter = op.jitter ?? 0;
      if (!gridInteger(op.fromZ) || !gridInteger(jitter) || jitter < 0)
        throw Error(label + ' needs integer fromZ and nonnegative integer jitter');
      reserve(area);
      for (const [x,y] of footprintCells(area)) {
        const high = topAt(x,y) + (jitter ? Math.floor(random(0,index,x,y,0)*(2*jitter+1))-jitter : 0);
        const bottom = op.fromZ;
        apply(x,y,bottom,high,layeredSpans(bottom,high,layers,i=>random(1,index,x,y,i)));
      }
    } else if (op?.op === 'cut' && Object.hasOwn(op,'ellipsoid')) {
      fields(op,['op','ellipsoid'],label);
      fields(op.ellipsoid,['center','radii'],label+'.ellipsoid');
      const center = point(op.ellipsoid.center,3,label+'.ellipsoid.center',gridNumber);
      const radii = point(op.ellipsoid.radii,3,label+'.ellipsoid.radii',n=>gridNumber(n)&&n>0);
      const [cx,cy,cz] = center, [rx,ry,rz] = radii;
      const area = {from:[Math.floor(cx-rx),Math.floor(cy-ry)],to:[Math.ceil(cx+rx),Math.ceil(cy+ry)],contains:()=>true};
      reserve(area);
      for (const [x,y] of footprintCells(area)) {
        const rest = 1 - ((x+.5-cx)/rx)**2 - ((y+.5-cy)/ry)**2;
        if (rest < 0) continue;
        const dz = rz*Math.sqrt(rest);
        apply(x,y,Math.ceil(cz-dz-.5),Math.floor(cz+dz-.5)+1);
      }
    } else if (op?.op === 'cut') {
      fields(op,['op','footprint','fromZ','toZ'],label);
      if (![op.fromZ,op.toZ].every(gridInteger) || op.fromZ >= op.toZ)
        throw Error(label + ' cut needs increasing integer fromZ/toZ');
      const area = footprint(op.footprint,label+'.footprint');
      reserve(area);
      for (const [x,y] of footprintCells(area)) apply(x,y,op.fromZ,op.toZ);
    } else throw Error(label + ' requires fill or cut');
  }

  const toWorld = (grid, axis) => origin[axis] + blockSize*grid;
  function toGrid(world, axis) {
    const cell = Math.floor((world-origin[axis])/blockSize);
    if (!Number.isSafeInteger(cell)) return cell;
    // A decimal origin can round the subtraction just below a generated grid edge.
    if (world >= toWorld(cell+1,axis)) return cell+1;
    return world < toWorld(cell,axis) ? cell-1 : cell;
  }
  let blocks = 0;
  const low = [Infinity,Infinity,Infinity], high = [-Infinity,-Infinity,-Infinity];
  for (const [y,row] of rows) for (const [x,spans] of row) {
    low[0] = Math.min(low[0],x); high[0] = Math.max(high[0],x+1);
    low[1] = Math.min(low[1],y); high[1] = Math.max(high[1],y+1);
    low[2] = Math.min(low[2],spans[0].low); high[2] = Math.max(high[2],spans.at(-1).high);
    for (const span of spans) blocks += span.high - span.low;
  }
  if (blocks > blockLimit) throw Error('Environment exceeds the occupied block limit of '+blockLimit);
  const bounds = blocks ? {from:low.map(toWorld),to:high.map(toWorld)} : null;

  function surface(at, {atOrBelow = Infinity, supported = false} = {}) {
    const cell = point(at,2,'surface.at').map(toGrid);
    const spans = rows.get(cell[1])?.get(cell[0]) ?? [];
    for (let i = spans.length-1; i >= 0; i--) {
      const span = spans[i], height = toWorld(span.high,2);
      if (spans[i+1]?.low === span.high || height > atOrBelow || (supported && !palette.get(span.material).support)) continue;
      return {cell,height,material:span.material};
    }
    return null;
  }
  function occupancy(at) {
    const cell = point(at,3,'occupancy.at').map(toGrid);
    const span = rows.get(cell[1])?.get(cell[0])?.find(s=>s.low<=cell[2]&&cell[2]<s.high);
    return span ? {cell,material:span.material} : null;
  }
  function cuboids() {
    const result = [];
    let active = new Map(), lastY;
    function finishActive() {
      for (const rectangle of active.values()) result.push(rectangle);
      if (result.length > cuboidLimit) throw Error('Environment exceeds the native cuboid limit of '+cuboidLimit);
    }
    for (const y of [...rows.keys()].sort((a,b)=>a-b)) {
      if (y !== lastY+1) {
        finishActive();
        active = new Map();
      }
      lastY = y;
      const row = rows.get(y), bySpan = new Map();
      // Join X runs with identical vertical intervals and material, then extend matching runs along Y.
      for (const x of [...row.keys()].sort((a,b)=>a-b)) for (const span of row.get(x)) {
        const key = JSON.stringify([span.low,span.high,span.material]);
        const runs = bySpan.get(key) ?? [];
        const last = runs.at(-1);
        if (last?.end === x) last.end++;
        else runs.push({start:x,end:x+1,span});
        bySpan.set(key,runs);
      }
      const next = new Map();
      for (const [key,runs] of bySpan) for (const {start,end,span} of runs) {
        const id = key+','+start+','+end;
        const rectangle = active.get(id) ?? {from:[start,y,span.low],to:[end,y+1,span.high],material:span.material};
        rectangle.to[1] = y+1;
        next.set(id,rectangle);
        active.delete(id);
      }
      finishActive();
      active = next;
    }
    finishActive();
    return result;
  }

  return {origin,palette,random,reserve,blocks,bounds,toWorld,surface,occupancy,cuboids};
}

export function queryEnvironment(spec, request) {
  fields(request,['queries'],'terrain query');
  if (!Array.isArray(request.queries)) throw Error('terrain query requires a queries array');
  const start = performance.now();
  const terrain = compileEnvironment(spec);
  const geometryMs = performance.now()-start;
  const results = request.queries.map(query=>{
    switch (query?.type) {
      case 'bounds':
        fields(query,['type'],'bounds query');
        return terrain.bounds;
      case 'occupancy':
        fields(query,['type','at'],'occupancy query');
        return terrain.occupancy(query.at);
      case 'surface':
        fields(query,['type','at','atOrBelow','supported'],'surface query');
        if ((query.atOrBelow !== undefined && !Number.isFinite(query.atOrBelow)) ||
            (query.supported !== undefined && typeof query.supported !== 'boolean'))
          throw Error('surface query needs finite atOrBelow and boolean supported if supplied');
        return terrain.surface(query.at,query);
      default: throw Error('terrain query type must be bounds, occupancy or surface');
    }
  });
  return {geometryMs,results};
}
