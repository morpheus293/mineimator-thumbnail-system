import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {frameProjection, preflight} from '../scripts/preflight.mjs';
import {loadCuboidModel, modelGeometry} from '../scripts/model-geometry.mjs';
import {editModelPose, measurePose, poseRequirements} from '../scripts/model-pose.mjs';
import {replaceItemModel} from '../scripts/replace-model.mjs';
import {values as productionValues} from '../scripts/production.mjs';
import {values as nativeValues} from '../scripts/native-transform.mjs';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const claymoreProjectFile = path.join(rootDir, 'fixtures/claymore-audit/outputs/Claymore Reference Layout/Scene.miproject');
const claymoreModelFile = path.join(rootDir, 'fixtures/claymore-audit/outputs/Claymore Reference Layout/better claymore box uv.mimodel');
const originalFitFile = path.join(rootDir, 'fixtures/claymore-audit/work/original-fit/Scene.miproject');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const save = (file, value) => fs.writeFileSync(file, JSON.stringify(value));
const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mit-corrective-'));

test('frame 0 uses the first future keyframe values and checks its channels', () => {
  const project = read(claymoreProjectFile);
  const root = project.timelines.find(t => t.id === 'scene_claymore');
  const part = project.timelines.find(t => t.part_of === root.id);
  Object.assign(part, {keyframes: {'0': {POS_X: 1, POS_Y: 2, POS_Z: 3, ROT_X: 12, ROT_Y: -8, ROT_Z: 15}}});
  const baselineRoot = structuredClone(root.keyframes['0']);
  const baselinePart = structuredClone(part.keyframes['0']);
  const baseline = modelGeometry(project, claymoreProjectFile, root);
  const baselinePreflight = preflight(project, claymoreProjectFile, {subjects: [{id: root.id}]});
  root.keyframes = {'10': baselineRoot};
  part.keyframes = {'10': baselinePart};
  assert.deepEqual(nativeValues(root), baselineRoot);
  assert.deepEqual(productionValues(root), baselineRoot);
  assert.deepEqual(nativeValues(part), baselinePart);
  const future = modelGeometry(project, claymoreProjectFile, root);
  assert.ok(Math.max(...future.points.flatMap((point, i) => point.map((value, axis) => Math.abs(value - baseline.points[i][axis])))) < 1e-9);
  const futurePreflight = preflight(project, claymoreProjectFile, {subjects: [{id: root.id}]});
  assert.deepEqual(futurePreflight.subjects[0].pixelBounds, baselinePreflight.subjects[0].pixelBounds);
  part.keyframes = {'10': {BEND_ANGLE_X: 30}};
  assert.throws(() => modelGeometry(project, claymoreProjectFile, root), /Unsupported animated transform/);
});

test('replacement rejects part textures and invalid atlas metadata', () => {
  const dir = scratch();
  try {
    const project = read(originalFitFile);
    const item = project.timelines.find(t => t.type === 'item');
    const model = read(claymoreModelFile);
    model.texture = 'atlas.png';
    fs.copyFileSync(path.join(path.dirname(claymoreModelFile), 'better claymore box uv.png'), path.join(dir, 'atlas.png'));
    fs.copyFileSync(path.join(dir, 'atlas.png'), path.join(dir, 'part.png'));
    const op = {
      model: path.join(dir, 'Replacement.mimodel'),
      source: {grip: [.5, .5, .5], tip: [15.5, .5, 15.5], guard: [4, .5, 5]},
      target: {grip: [-1, -1, -15], tip: [-31, -1, 15], guard: [-8, -1, -6]},
    };
    for (const mutate of [
      value => { value.parts[0].texture = 'part.png'; value.parts[0].texture_size = [64, 64]; },
      value => { delete value.texture_size; },
      value => { value.texture_size = [64]; },
      value => { value.parts[0].texture_material = 'part.png'; },
      value => { value.parts[0].texture_normal = 'part.png'; },
      value => { value.texture = 'missing.png'; },
    ]) {
      const variant = structuredClone(model);
      mutate(variant);
      save(op.model, variant);
      const files = new Map();
      assert.throws(() => replaceItemModel(structuredClone(project), originalFitFile, structuredClone(item), op, files),
        /texture|atlas/i);
    }
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('calibrated orientation rejects child transforms that differ from the root mapping', () => {
  const calibration = {grip: [0, 0, -6], tip: [0, 0, 6], guard: [4, 0, 0], front: [0, -1, 0], edge: [1, 0, 0]};
  const cases = [
    project => {
      const root = project.timelines.find(t => t.id === 'scene_claymore');
      const part = project.timelines.find(t => t.part_of === root.id);
      Object.assign(root, {rot_point_custom: true, rot_point: [5, 0, 0]});
      part.inherit = {...part.inherit, rot_point: false};
    },
    project => {
      const root = project.timelines.find(t => t.id === 'scene_claymore');
      const part = project.timelines.find(t => t.part_of === root.id);
      part.keyframes = {'0': {ROT_X: 15}};
    },
  ];
  for (const mutate of cases) {
    const project = read(claymoreProjectFile);
    mutate(project);
    const root = project.timelines.find(t => t.id === 'scene_claymore');
    const geometry = modelGeometry(project, claymoreProjectFile, root);
    const projection = frameProjection(project);
    assert.throws(() => measurePose(geometry, projection, calibration), /root transform|semantic/i);
    const check = preflight(project, claymoreProjectFile, {subjects: [{id: root.id,
      orientation: {calibration, expect: {frontFace: 'front'}}}]});
    assert.equal(check.ok, false);
    assert.equal(check.subjects[0].orientation.ok, false);
  }
  const dir = scratch();
  try {
    const model = read(claymoreModelFile);
    model.texture = 'atlas.png';
    fs.copyFileSync(path.join(path.dirname(claymoreModelFile), 'better claymore box uv.png'), path.join(dir, 'atlas.png'));
    model.parts[0].position = [1, 0, 0];
    save(path.join(dir, 'offset.mimodel'), model);
    const project = read(originalFitFile);
    const item = project.timelines.find(t => t.type === 'item');
    assert.throws(() => replaceItemModel(project, originalFitFile, item, {
      model: path.join(dir, 'offset.mimodel'),
      source: {grip: [.5, .5, .5], tip: [15.5, .5, 15.5], guard: [4, .5, 5]},
      target: {grip: [-1, -1, -15], tip: [-31, -1, 15], guard: [-8, -1, -6]},
    }, new Map()), /root transform|semantic/i);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('pose editing rejects animated child bodypart timelines', () => {
  const project = read(claymoreProjectFile);
  const root = project.timelines.find(t => t.id === 'scene_claymore');
  const part = project.timelines.find(t => t.part_of === root.id);
  part.keyframes = {'0': {}, '5': {ROT_X: 10}};
  assert.throws(() => editModelPose(project, claymoreProjectFile, root, {center: [.61, .5], height: .74}, new Map()),
    /static/i);
});

test('ordinary cuboid loading rejects bend metadata and camera-facing shapes', () => {
  const dir = scratch();
  try {
    const source = read(claymoreModelFile);
    const file = path.join(dir, 'model.mimodel');
    for (const mutate of [
      value => { value.parts[0].bend = {part: 'upper', offset: 0, axis: 'x', angle: 30}; },
      value => { value.parts[0].shapes[0].face_camera = true; },
      value => { value.parts[0].shapes[0].bend = false; },
    ]) {
      const model = structuredClone(source);
      mutate(model);
      save(file, model);
      assert.throws(() => loadCuboidModel(file), /bend|face.camera|Unsupported/i);
    }
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('pose expectations are validated and cannot disable explicit targets', () => {
  const common = {center: [.61, .50], height: .74, inclination: 60, twist: 20,
    frontFace: 'front', edgeFace: 'edge', edgeExposure: .32, wholeObjectInFrame: true};
  for (const expected of [
    {center: null},
    {frontFace: 'side'},
    {edgeFace: 'left'},
    {height: 'high'},
    {edgeExposure: [.3]},
    {landmarks: {grip: [1]}},
  ]) assert.throws(() => poseRequirements(common, expected));
  const badProject = read(claymoreProjectFile);
  const badRoot = badProject.timelines.find(t => t.id === 'scene_claymore');
  assert.throws(() => editModelPose(badProject, claymoreProjectFile, badRoot,
    {center: [.61, .5], height: .74, expect: {center: null}}, new Map()), /center/i);
  const project = read(claymoreProjectFile);
  const root = project.timelines.find(t => t.id === 'scene_claymore');
  const result = editModelPose(project, claymoreProjectFile, root,
    {center: [.61, .5], height: .74, expect: {height: .9}}, new Map());
  assert.ok(Math.abs(result.measured.height - .74) < .01);
});
