import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {assetHash} from './asset-registry.mjs';

export const sceneryFormats = {
  '.schematic': 'gzip-compressed classic MCEdit or palette version 1',
  '.blocks': 'legacy Mine-imator'
};

// Check the fields the C++ builder uses to index raw block arrays before it sees the file.
function validateSchematic(bytes) {
  const buffer = gunzipSync(bytes);
  let cursor = 0;
  function take(length) {
    if (length < 0 || cursor + length > buffer.length) throw Error('Truncated schematic NBT');
    const start = cursor;
    cursor += length;
    return start;
  }
  const u8 = () => buffer[take(1)];
  const i16 = () => buffer.readInt16BE(take(2));
  const i32 = () => buffer.readInt32BE(take(4));
  function string() {
    const length = buffer.readUInt16BE(take(2));
    const start = take(length);
    return buffer.toString('utf8', start, cursor);
  }
  function compound(depth) {
    if (depth > 64) throw Error('Schematic NBT exceeds the nesting limit');
    const tags = new Map();
    let type;
    while ((type = u8()) !== 0) {
      const name = string();
      if (tags.has(name)) throw Error('Duplicate schematic NBT tag: ' + name);
      tags.set(name, {type, value: payload(type, depth)});
    }
    return tags;
  }
  function payload(type, depth) {
    switch (type) {
      case 1: return u8();
      case 2: return i16();
      case 3: return i32();
      case 4: case 6: take(8); break;
      case 5: take(4); break;
      case 8: string(); break;
      case 10: return compound(depth + 1);
      case 7: case 11: case 12: {
        const count = i32(), width = type === 7 ? 1 : type === 11 ? 4 : 8;
        return buffer.subarray(take(count * width), cursor);
      }
      case 9: {
        const element = u8(), count = i32();
        if (depth > 64 || count < 0 || count > buffer.length - cursor ||
            (count && (element < 1 || element > 12))) throw Error('Invalid schematic NBT list');
        for (let i = 0; i < count; i++) payload(element, depth + 1);
        break;
      }
      default: throw Error('Invalid schematic NBT tag type ' + type);
    }
  }
  if (u8() !== 10 || string() !== 'Schematic') throw Error('Expected a named Schematic root compound');
  const root = compound(0);
  function requireTag(name, ...types) {
    const tag = root.get(name);
    if (!tag || !types.includes(tag.type)) throw Error('Invalid or missing schematic ' + name);
    return tag.value;
  }
  const dimensions = ['Width','Length','Height'].map(name => requireTag(name, 2, 3));
  if (dimensions.some(n => n < 1)) throw Error('Schematic dimensions must be positive');
  const volume = dimensions.reduce((a, b) => a * b);
  if (root.has('Palette')) {
    if (requireTag('Version', 3) !== 1) throw Error('Only palette schematic version 1 is supported');
    const palette = requireTag('Palette', 10);
    const data = requireTag('BlockData', 7, 11);
    const width = root.get('BlockData').type === 7 ? 1 : 4;
    if (data.length !== volume * width) throw Error('Schematic BlockData length does not match its dimensions');
    const indexes = new Set();
    for (const [name, tag] of palette) {
      if (tag.type !== 3 || tag.value < 0 || tag.value >= palette.size || indexes.has(tag.value))
        throw Error('Schematic palette requires unique, contiguous indices');
      if (tag.value === 0 && !/^minecraft:(?:air|cave_air|void_air)$/.test(name))
        throw Error('Extended requires air at schematic palette index zero');
      indexes.add(tag.value);
    }
    for (let i = 0; i < data.length; i += width) {
      const index = width === 1 ? data[i] : data.readUInt32BE(i);
      if (index >= palette.size) throw Error('Schematic block index is outside its palette');
    }
  } else {
    if (root.has('AddBlocks')) throw Error('Extended does not support schematic AddBlocks IDs');
    if (requireTag('Blocks', 7).length !== volume || requireTag('Data', 7).length !== volume)
      throw Error('Schematic Blocks and Data lengths must match its dimensions');
  }
}

function validateLegacyBlocks(bytes) {
  if (bytes.length < 8) throw Error('Truncated legacy .blocks header');
  const start = 2 + bytes.readInt16BE(0);
  if (start < 2 || start + 6 > bytes.length) throw Error('Invalid legacy .blocks map name length');
  const dimensions = [0,2,4].map(offset => bytes.readInt16BE(start + offset));
  if (dimensions.some(n => n < 1) || start + 6 + 2 * dimensions.reduce((a, b) => a * b) !== bytes.length)
    throw Error('Legacy .blocks payload length does not match its dimensions');
}

export function scenerySourcePath(selector, sceneDirectory) {
  if (!selector || typeof selector !== 'object' || Array.isArray(selector) ||
      Object.keys(selector).some(key => !['file','randomize'].includes(key)) ||
      typeof selector.file !== 'string' || !selector.file.trim() ||
      (selector.randomize !== undefined && typeof selector.randomize !== 'boolean'))
    throw Error('scenery requires a file path and optional boolean randomize');
  return path.resolve(sceneDirectory, selector.file);
}

export function readScenerySources(objects, sceneDirectory) {
  const sources = new Map();
  for (const item of objects) {
    if (!Object.hasOwn(item, 'scenery')) continue;
    const source = scenerySourcePath(item.scenery, sceneDirectory);
    if (sources.has(source)) continue;
    const extension = path.extname(source).toLowerCase();
    if (extension === '.nbt') throw Error('Structure .nbt loads without visible scenery on this Extended renderer');
    if (!Object.hasOwn(sceneryFormats, extension)) throw Error('Scenery requires a .schematic or .blocks file: ' + source);
    const bytes = fs.readFileSync(source);
    sources.set(source, {extension, bytes, sha256:assetHash(bytes)});
  }
  return sources;
}

export function validateScenerySources(sources) {
  for (const [filename, {extension, bytes}] of sources) {
    try {
      if (extension === '.schematic') validateSchematic(bytes);
      else validateLegacyBlocks(bytes);
    } catch (error) {
      throw Error(filename + ': ' + error.message, {cause:error});
    }
  }
}

export function sceneryResource(source, selector, pack) {
  // Adapted from Wallecabj12's mineimator-mcp add_scenery. See references/mineimator-mcp.LICENSE.
  const settings = {
    scenery_tl_add:false, scenery_download_skins:false, scenery_palette:0, scenery_integrity:1,
    scenery_integrity_invert:false, randomize:selector.randomize ?? false
  };
  const key = assetHash(JSON.stringify([1, source.extension, source.sha256, settings,
    pack.version, pack.metadataSha256, pack.archiveSha256]));
  const filename = '_scenery-' + key + source.extension;
  return {
    resource:{id:'res_scenery_' + key, type:'scenery', filename, ...settings},
    meshCache:filename + '.meshcache'
  };
}

export function stageScenery(directory, filename, bytes) {
  const destination = path.join(directory, filename);
  let existing;
  try {
    existing = fs.readFileSync(destination);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (existing && bytes.equals(existing)) return;
  if (existing) fs.rmSync(destination + '.meshcache', {force:true});
  const temporary = destination + '.' + crypto.randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, bytes, {flag:'wx'});
    fs.renameSync(temporary, destination);
  } finally {
    fs.rmSync(temporary, {force:true});
  }
}
