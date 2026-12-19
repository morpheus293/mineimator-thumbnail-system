// Model discovery and state resolution adapted from Wallecabj12/mineimator-mcp
// (src/assets.js, 92f685f065f365eb0e2c40d087a7b4539f8cc5d9). See ../references/mineimator-mcp.LICENSE.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {assetHash, cacheTexture} from './asset-registry.mjs';
import {minecraftPackFiles} from './renderer-config.mjs';

const modelKinds = {character: 'char', special_block: 'spblock'};
const kinds = ['character', 'special_block', 'block', 'item', 'texture'];
const texturePrefix = 'assets/minecraft/textures/';
const modelPrefix = 'assets/minecraft/models/';
const zipReader = fileURLToPath(new URL('./retrieve-entry.ps1', import.meta.url));
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const parseState = str => Object.fromEntries((str || '').split(',').filter(Boolean).map(pair => pair.split('=').map(s => s.trim())));
const optionValue = option => record(option) ? option.value : option;
const json = bytes => JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));

function modelParts(parts = []) {
  return parts.map(part => {
    const node = {name: part.name};
    if (part.position) node.position = part.position;
    if (part.bend) node.bend_axis = part.bend.axis;
    if (part.parts?.length) node.parts = modelParts(part.parts);
    return node;
  });
}

function resolveModelFile(entry, state) {
  let file = entry.file;
  for (const [key, options] of Object.entries(entry.states ?? {})) {
    const selected = options.find(option => optionValue(option) === state[key]) ?? options[0];
    if (selected?.file) file = selected.file;
  }
  if (!file) throw Error('Minecraft pack has no model file for ' + entry.name);
  return file;
}

function selectedModelOptions(entry, state) {
  return Object.entries(entry.states ?? {}).flatMap(([key, options]) =>
    options.filter(option => record(option) && option.value === state[key]));
}

function filterParts(parts, hiddenParts, hiddenShapes) {
  return (parts ?? []).filter(part => !hiddenParts.has(part.name)).map(part => ({
    ...part,
    ...(part.shapes && {shapes: part.shapes.filter(shape => !hiddenShapes.has(shape.description))}),
    ...(part.parts && {parts: filterParts(part.parts, hiddenParts, hiddenShapes)})
  }));
}

// Extended's format-9 loader reads shape_hide lists. Its shipped pig uses a string.
// Materialize these variants from the original model and its exact diffuse bytes.
function resolveModel(asset, payloads, options) {
  const model = json(payloads.get(asset.entry));
  const hiddenParts = new Set(options.flatMap(option => option.hide ?? []));
  const needsLocalModel = options.some(option => typeof option.shape_hide === 'string');
  const hiddenShapes = new Set(needsLocalModel ? options.flatMap(option => option.shape_hide ?? []) : []);
  const parts = filterParts(model.parts, hiddenParts, hiddenShapes);
  if (!needsLocalModel) return {...asset, parts: modelParts(parts)};
  if (options.some(option => Object.keys(option).some(key => !['value', 'file', 'hide', 'shape_hide'].includes(key))) ||
      parts.some(function hasAlternateTexture(part) {
        return part.texture || part.shapes?.some(shape => shape.texture) || part.parts?.some(hasAlternateTexture);
      }))
    throw Error('Cannot materialize a legacy shape-hide variant with additional materials: ' + asset.id);
  const textureEntry = texturePrefix + model.texture + '.png';
  return {...asset, parts: modelParts(parts), localModel: {...model, parts}, textureEntry, modelTexture: payloads.get(textureEntry)};
}

function normalizedSelector(input) {
  const select = typeof input === 'string' ? {id: input} : input;
  if (!record(select) || !Object.keys(select).every(key => ['id', 'kind', 'state'].includes(key)))
    throw Error('native must be an ID or an object with id, kind and optional state');
  const {id, kind, state = {}} = select;
  if (typeof id !== 'string' || !/^(?:[a-z0-9_.-]+:)?[a-z0-9_-][a-z0-9_./-]*$/.test(id) ||
      id.split(/[:/]/).some(segment => ['', '.', '..'].includes(segment)))
    throw Error('Invalid native asset ID: ' + id);
  if (kind !== undefined && !kinds.includes(kind)) throw Error('Unknown native asset kind: ' + kind);
  if (!record(state)) throw Error('Native state must be an object of string values');
  return {id, kind, state};
}

function setMatch(index, id, entry) {
  if (!index.has(id)) index.set(id, new Set());
  index.get(id).add(entry);
}

function describe(entry) {
  const {kind, id, name, source, states, defaults, pinned} = entry;
  const supported = states && Object.fromEntries(Object.entries(states)
    .map(([key, values]) => [key, pinned && Object.hasOwn(pinned, key) ? [pinned[key]] : values]));
  return {
    id, name, kind, type: kind, source: 'native', selector: {kind, id},
    ...(supported && {states: supported, defaultState: {...defaults, ...pinned}}),
    ...(source && {entry: source})
  };
}

export function openNativeAssets(config) {
  const files = minecraftPackFiles(config);
  const metadata = fs.readFileSync(files.metadata);
  const data = json(metadata);
  if (data.version !== files.version) throw Error('Renderer Minecraft pack metadata version does not match ' + files.version);
  const records = Object.fromEntries(kinds.map(kind => [kind, {exact: new Map(), alias: new Map()}]));
  const payloads = new Map();
  let textureIndexLoaded = false;
  let provenance;

  function pack() {
    return provenance ??= {
      version: files.version, patch: data.patch ?? 0,
      metadata: files.metadata, metadataSha256: assetHash(metadata),
      archive: files.archive, archiveSha256: assetHash(fs.readFileSync(files.archive))
    };
  }

  function readArchive(entries = [], index = false, diffuseModels = []) {
    const knownDiffuse = diffuseModels.filter(entry => payloads.has(entry))
      .map(entry => texturePrefix + json(payloads.get(entry)).texture + '.png');
    const missing = [...new Set([...entries, ...knownDiffuse])].filter(entry => !payloads.has(entry));
    const dynamicDiffuse = diffuseModels.filter(entry => !payloads.has(entry));
    if (!missing.length && !index) return;
    const result = JSON.parse(execFileSync('pwsh', [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', zipReader, '-Archive', files.archive, '-Batch'
    ], {input: JSON.stringify({entries: missing, index, diffuseModels: dynamicDiffuse}), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true}));
    for (const [name, bytes] of Object.entries(result.files)) payloads.set(name, Buffer.from(bytes, 'base64'));
    return result.index;
  }

  function add(entry, aliases = []) {
    const {exact, alias} = records[entry.kind];
    setMatch(exact, entry.id, entry);
    for (const id of aliases) setMatch(alias, id, entry);
  }

  for (const [kind, list] of [
    ['character', data.characters], ['special_block', data.special_blocks], ['block', data.blocks]
  ]) {
    for (const spec of list ?? []) {
      const {name} = spec;
      const states = Object.fromEntries(Object.entries(spec.states ?? {}).map(([key, values]) => [key, values.map(optionValue)]));
      const entry = {kind, id: name, name, states, defaults: parseState(spec.default_state), spec};
      const aliases = kind === 'block' ? [] : ['minecraft:' + name];
      if (kind === 'character' && name === 'human') aliases.push('player', 'minecraft:player');
      add(entry, aliases);
      if (kind === 'block' && typeof spec.id === 'string') {
        add({...entry, id: spec.id}, [spec.id.replace(/^minecraft:/, '')]);
      } else if (kind === 'block' && record(spec.id)) {
        for (const [id, state] of Object.entries(spec.id)) {
          add({...entry, id, pinned: parseState(state)}, [id.replace(/^minecraft:/, '')]);
        }
      }
    }
  }
  for (const id of new Set(data.item_textures ?? [])) {
    const name = path.posix.basename(id);
    add({kind: 'item', id, name}, [name, 'minecraft:' + name, 'minecraft:' + id]);
  }

  function textureEntry(id) {
    return {kind: 'texture', id, name: path.posix.basename(id), source: texturePrefix + id + '.png'};
  }

  function indexTextures() {
    if (textureIndexLoaded) return;
    for (const source of readArchive([], true)) {
      if (!source.startsWith(texturePrefix) || !source.endsWith('.png')) continue;
      const id = source.slice(texturePrefix.length, -4);
      add(textureEntry(id), [path.posix.basename(id)]);
    }
    textureIndexLoaded = true;
  }

  function matches(kind, id) {
    if (kind === 'texture') {
      id = id.replace(/^minecraft:/, '').replace(/^assets\/minecraft\/textures\//, '').replace(/\.png$/, '');
      if (id.includes('/') && !id.includes(':')) {
        // An explicit texture path can be fetched by exact name in the model batch.
        if (!textureIndexLoaded) return [textureEntry(id)];
      }
    }
    const {exact, alias} = records[kind];
    return [...(exact.get(id) ?? alias.get(id) ?? [])];
  }

  function resolve(input) {
    const {id, kind, state: overrides} = normalizedSelector(input);
    if (!kind || (kind === 'texture' && !id.includes('/'))) indexTextures();
    const found = (kind ? [kind] : kinds).flatMap(candidate => matches(candidate, id));
    if (!found.length) throw Error('Unknown native asset: ' + id + (kind ? ' (' + kind + ')' : ''));
    if (found.length > 1)
      throw Error('Ambiguous native asset ' + id + '. Select ' + found.map(e => e.kind + ' ' + e.id).join(', '));
    const entry = found[0];
    const state = {...entry.defaults, ...entry.pinned};
    for (const [key, value] of Object.entries(overrides)) {
      const options = entry.states?.[key];
      if (!Array.isArray(options)) throw Error(`Unknown state "${key}" for ${id}`);
      if (typeof value !== 'string' || !options.includes(value))
        throw Error(`Invalid state "${key}" for ${id}. Expected one of: ${options.join(', ')}`);
      if (entry.pinned && Object.hasOwn(entry.pinned, key) && entry.pinned[key] !== value)
        throw Error(`${id} fixes "${key}" to "${entry.pinned[key]}"`);
      state[key] = value;
    }
    if (Object.hasOwn(modelKinds, entry.kind)) {
      const file = resolveModelFile(entry.spec, state);
      return {...describe(entry), state, modelVersion: entry.spec.version ?? 0,
        file, entry: modelPrefix + entry.kind + '/' + file, options: selectedModelOptions(entry.spec, state)};
    }
    return {...describe(entry), state};
  }

  return {
    pack,
    search(query = '') {
      indexTextures();
      const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
      return kinds.flatMap(kind => [...records[kind].exact.values()].flatMap(set => [...set]))
        .map(describe)
        .filter(entry => {
          const keywords = entry.kind === 'character' && entry.name === 'human' ? ' player' : '';
          const stateTerms = Object.entries(entry.states ?? {}).flatMap(([key, values]) => [key, ...values]);
          const text = ['native vanilla minecraft', entry.kind, entry.id, entry.name, keywords, ...stateTerms].join(' ');
          return terms.every(term => text.includes(term));
        });
    },
    resolveParticleBlock(id) {
      const asset = resolve({kind: 'block', id});
      const spec = records.block.exact.get(asset.id).values().next().value.spec;
      const stateFile = 'assets/minecraft/blockstates/' + resolveModelFile(spec, asset.state);
      readArchive([stateFile]);
      const {variants = {}, multipart = []} = json(payloads.get(stateFile));
      let models = [...Object.values(variants), ...multipart.map(part => part.apply)].flat().map(v => v.model);
      if (!models.length) throw Error('Block has no particle geometry: ' + id);
      for (let depth = 0; models.length; depth++) {
        if (depth === 16) throw Error('Particle model inheritance is too deep: ' + id);
        const entries = [...new Set(models)].map(model => modelPrefix + model.replace(/^minecraft:/, '') + '.json');
        readArchive(entries);
        models = entries.flatMap(entry => {
          const {elements, parent} = json(payloads.get(entry));
          if (!elements && parent) return [parent];
          if (!elements?.length || elements.some(part => !part.from || !part.to || part.rotation?.angle))
            throw Error('Block lacks axis-aligned particle geometry: ' + id);
          return [];
        });
      }
      return asset;
    },
    resolveBatch(selectors) {
      const resolved = selectors.map(resolve);
      const diffuseModels = [...new Set(resolved.filter(asset => asset.options?.some(o => typeof o.shape_hide === 'string'))
        .map(asset => asset.entry))];
      readArchive(resolved.map(asset => asset.entry).filter(Boolean), false, diffuseModels);
      return resolved.map(({options, ...asset}) => {
        if (asset.file) return resolveModel(asset, payloads, options);
        if (asset.kind === 'texture') return {...asset, bytes: payloads.get(asset.entry)};
        return asset;
      });
    }
  };
}

export function getNativeAssets(selectors, assets = openNativeAssets()) {
  if (!Array.isArray(selectors) || !selectors.length) throw Error('Provide a nonempty array of native selectors');
  const resolved = assets.resolveBatch(selectors);
  const pack = assets.pack();
  return resolved.map(({bytes, localModel, modelTexture, ...asset}) => bytes ? {
    ...asset, ...cacheTexture(bytes, path.posix.basename(asset.entry)), provenance: {...pack, entry: asset.entry}
  } : {...asset, ...(localModel && {construction: 'local_model'}), provenance: {...pack, entry: asset.entry}});
}

// Project records adapted from Wallecabj12/mineimator-mcp, src/index.js.
export function nativeTemplate(asset) {
  const {kind, name, id, state} = asset;
  if (Object.hasOwn(modelKinds, kind)) {
    return {
      type: modelKinds[kind], model_tex: 'default', model_tex_material: 'default', model_tex_normal: 'default',
      model: {name, state, model_version: asset.modelVersion}
    };
  }
  const textures = {tex: 'default', tex_material: 'default', tex_normal: 'default'};
  if (kind === 'block') return {type: 'block', block: {name, state, ...textures, randomize: false}};
  if (kind === 'item') return {type: 'item', item: {
    name: id, ...textures, '3d': true, face_camera: false, bounce: false, spin: false
  }};
  throw Error('Native texture requires a project texture resource');
}
