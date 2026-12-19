import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {assetHash} from '../scripts/asset-registry.mjs';
import {getNativeAssets, openNativeAssets} from '../scripts/native-assets.mjs';
import {command} from '../scripts/production.mjs';
import {minecraftPackFiles} from '../scripts/renderer-config.mjs';
import {build, read, validate} from '../scripts/thumbnail.mjs';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'mit-native-'));
after(() => fs.rmSync(scratch, {recursive: true, force: true}));
const save = (file, data) => fs.writeFileSync(file, JSON.stringify(data));
const nativeScene = fileURLToPath(new URL('../assets/native-scene.example.json', import.meta.url));
const log = {kind: 'block', id: 'minecraft:spruce_log'};
const alex = {kind: 'character', id: 'player', state: {type: 'slim', variant: 'alex'}};
const damage = {kind: 'texture', id: 'particle/damage'};
const pack = openNativeAssets();
const nativeDefaults = read(nativeScene).objects.map(object => object.native);

test('selects the renderer version with newer archives present', () => {
  const exe = path.join(scratch, 'Mine-imator.exe');
  const directory = path.join(scratch, 'Data', 'Minecraft');
  fs.mkdirSync(directory, {recursive: true});
  fs.writeFileSync(exe, '');
  for (const version of ['1.20.2', '1.20.4', '1.99.0']) {
    for (const extension of ['midata', 'zip']) fs.writeFileSync(path.join(directory, version + '.' + extension), '');
  }
  assert.equal(minecraftPackFiles({exe}).version, '1.20.2');
  const settings = path.join(scratch, 'Data', 'settings.midata');
  save(settings, {assets: {version: '1.20.4'}});
  assert.equal(minecraftPackFiles({exe}).version, '1.20.4');
  save(settings, {assets: {version: '1.21.0'}});
  assert.equal(minecraftPackFiles({exe}).version, '1.20.2');
});

test('discovers all native kinds and retains registry search', async () => {
  const kinds = new Set(pack.search().map(asset => asset.kind));
  assert.deepEqual([...kinds], ['character', 'special_block', 'block', 'item', 'texture']);
  assert(pack.search('slim player').some(result => result.selector.id === 'human'));
  const spruce = pack.search('spruce log').find(result => result.id === log.id);
  assert.deepEqual(spruce.selector, log);
  assert.deepEqual(spruce.defaultState, {variant: 'spruce', axis: 'y'});
  assert.deepEqual(spruce.states.variant, ['spruce']);
  const result = await command('assets-search', ['particle', 'damage']);
  assert(result.assets.some(asset => asset.id === 'minecraft/particle/damage' && asset.calibrated === false));
  assert(result.assets.some(asset => asset.id === damage.id && asset.source === 'native'));
});

test('resolves model variants and nested parts, block defaults, and exact items', () => {
  const [player, pig, chest, sword, spruce, verticalOak, horizontalSpruce, saddled] = pack.resolveBatch([
    ...nativeDefaults, {kind: 'block', id: 'log'}, {...log, state: {axis: 'z'}},
    {kind: 'character', id: 'pig', state: {saddle: 'true'}}
  ]);
  assert.equal(player.file, 'alex.mimodel');
  assert.deepEqual(player.state, alex.state);
  assert(player.parts.some(part => part.parts?.some(child => child.name === 'head')));
  assert.equal(pig.state.saddle, 'false');
  assert(pig.localModel);
  assert(!JSON.stringify(pig.localModel.parts).includes('saddle'));
  assert(!saddled.localModel);
  assert(JSON.stringify(saddled.parts).includes('saddle'));
  assert.equal(chest.file, 'chest_double.mimodel');
  assert.equal(chest.state.variant, 'christmas_double');
  assert.equal(sword.id, 'item/diamond_sword');
  assert.equal(spruce.name, 'log');
  assert.deepEqual(spruce.state, {variant: 'spruce', axis: 'y'});
  assert.deepEqual(verticalOak.state, {variant: 'oak', axis: 'y'});
  assert.deepEqual(horizontalSpruce.state, {variant: 'spruce', axis: 'z'});
  assert.deepEqual(pack.resolveBatch([{kind: 'block', id: 'spruce_log'}])[0].state, spruce.state);
});

test('rejects misspellings, ambiguous IDs and invalid states', () => {
  for (const [selector, error] of [
    ['chest', /Ambiguous native asset chest/],
    ['diamond_sword', /Ambiguous native asset diamond_sword/],
    [{kind: 'block', id: 'spruce_lo'}, /Unknown native asset/],
    [{...log, state: {axis: 'up'}}, /Invalid state "axis"/],
    [{...log, state: {axes: 'y'}}, /Unknown state "axes"/],
    [{...log, state: {variant: 'birch'}}, /fixes "variant" to "spruce"/],
    [{kind: 'character', id: 'pig', state: {saddle: false}}, /Invalid state "saddle"/],
    [{...log, state: null}, /state must be an object/],
    [{...log, states: {axis: 'x'}}, /optional state/],
    [{kind: 'texture', id: 'particle/../damage'}, /Invalid native asset ID/]
  ]) assert.throws(() => pack.resolveBatch([selector]), error);
});

test('retrieves exact texture bytes and reports content-addressed cache provenance', () => {
  const [first, sword] = getNativeAssets([damage, {kind: 'texture', id: 'minecraft:item/diamond_sword.png'}], pack);
  const [second] = getNativeAssets([{...damage, id: 'assets/minecraft/textures/particle/damage.png'}], pack);
  assert.deepEqual(second.provenance, first.provenance);
  assert.equal(second.cacheHit, true);
  assert.equal(first.provenance.entry, 'assets/minecraft/textures/particle/damage.png');
  assert.equal(first.provenance.archiveSha256, assetHash(fs.readFileSync(first.provenance.archive)));
  assert.equal(first.provenance.metadataSha256, assetHash(fs.readFileSync(first.provenance.metadata)));
  assert.equal(first.sha256, 'b90f5b80b15144c2ccae58164635cca4dff02e2486df4d828081857fd0cc0157');
  for (const result of [first, sword]) assert.equal(result.sha256, assetHash(fs.readFileSync(result.texture)));
});

test('builds native scene without a catalog, validates hierarchy and reuses the build cache', () => {
  const file = path.join(scratch, 'native', 'Scene.miproject');
  assert.equal(build(nativeScene, file).cacheHit, false);
  assert.equal(build(nativeScene, file).cacheHit, true);
  const project = read(file);
  validate(project);
  const entries = Object.fromEntries(project.templates.map(template => [template.type, template]));
  assert.deepEqual(entries.char.model.state, alex.state);
  assert.equal(entries.char.model_tex, 'default');
  assert.equal(entries.spblock.model.state.variant, 'christmas_double');
  assert.equal(entries.item.item.name, 'item/diamond_sword');
  assert.deepEqual(entries.block.block.state, {variant: 'spruce', axis: 'y'});
  assert.equal(project.resources.length, 1);
  const pigFile = path.join(path.dirname(file), project.resources[0].filename);
  const pigModel = read(pigFile);
  assert(!JSON.stringify(pigModel.parts).includes('saddle'));
  const head = project.timelines.find(t => t.part_of === 'scene_alex' && t.model_part_name === 'head');
  assert.equal(project.timelines.find(t => t.id === head.parent).model_part_name, 'body');
  assert.equal(read(file + '.build.json').nativePack.archiveSha256, pack.pack().archiveSha256);
  fs.appendFileSync(path.join(path.dirname(file), pigModel.texture), 'test corruption');
  assert.equal(build(nativeScene, file).cacheHit, false);
  assert.equal(assetHash(fs.readFileSync(path.join(path.dirname(file), pigModel.texture))), assetHash(pack.resolveBatch([nativeDefaults[1]])[0].modelTexture));
});

test('supports mixed catalog and native texture builds and rejects crossed selectors', () => {
  const directory = path.join(scratch, 'mixed');
  fs.mkdirSync(directory);
  const [texture] = getNativeAssets([damage], pack);
  const scene = path.join(directory, 'scene.json');
  const catalog = path.join(directory, 'catalog.json');
  const output = path.join(directory, 'out', 'Mixed.miproject');
  save(catalog, {schema: 1, assets: {sprite: {type: 'sprite', directory: path.dirname(texture.texture), texture: 'damage.png'}}});
  save(scene, {name: 'Mixed', objects: [{asset: 'sprite'}, {native: damage}]});
  assert.equal(build(scene, catalog, output).assets, 2);
  for (const resource of read(output).resources) {
    assert.equal(assetHash(fs.readFileSync(path.join(path.dirname(output), resource.filename))), texture.sha256);
  }
  const original = fs.readFileSync(output);
  save(scene, {name: 'Invalid', objects: [{asset: 'sprite', native: damage}]});
  assert.throws(() => build(scene, catalog, output), /exclusive/);
  assert.deepEqual(fs.readFileSync(output), original);
});
