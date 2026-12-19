import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const cli = fileURLToPath(new URL('../scripts/thumbnail.mjs', import.meta.url));

function query(t, queries, camera = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mine-screen-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = path.join(dir, 'camera.miproject');
  const request = path.join(dir, 'request.json');
  fs.writeFileSync(project, JSON.stringify({
    format: 34,
    project: { view_main_camera: 'eye', video_width: 1280, video_height: 720 },
    timelines: [{ id: 'eye', type: 'camera', keyframes: { 0: { CAM_FOV: 90, POS_Z: 5, ...camera } } }],
    resources: []
  }));
  fs.writeFileSync(request, JSON.stringify({ queries }));
  const result = spawnSync(process.execPath, [cli, 'screen-query', project, request], { encoding: 'utf8' });
  return { status: result.status, data: JSON.parse(result.stdout || result.stderr) };
}

function close(actual, expected) {
  assert.equal(actual.length, expected.length);
  actual.forEach((n, i) => assert.ok(Math.abs(n - expected[i]) < 1e-8, `${actual} differs from ${expected}`));
}

test('camera depth reconstructs a cropped screen anchor and yields the builder camera-space coordinates', t => {
  const { status, data } = query(t, [
    { type: 'screen-to-scene', uv: [1.0625, 0.25], depth: 12 },
    { type: 'scene-to-screen', points: [[-24, 12, 11], [-12, 12, 5]] }
  ]);
  assert.equal(status, 0, JSON.stringify(data));
  close(data.results[0].at, [-24, 12, 11]);
  close(data.results[0].cameraPosition, [24, 6, 12]);
  close(data.results[1].samples[0].uv, [1.0625, 0.25]);
  assert.equal(data.results[1].samples[0].clip, 'frame');
  close(data.results[1].bounds.min, [0.78125, 0.25]);
  close(data.results[1].bounds.max, [1.0625, 0.5]);
});

test('plane intersection honors camera yaw, and camera-parallel span matching honors the vertical FOV and aspect', t => {
  const { status, data } = query(t, [
    { type: 'screen-to-scene', uv: [0.5, 0.75], planeZ: 0 },
    { type: 'screen-to-scene', uv: [0.5, 0.5], span: { axis: 'height', units: 4, fraction: 0.25 } },
    { type: 'screen-to-scene', uv: [0.5, 0.5], span: { axis: 'width', units: 8, fraction: 0.25 } }
  ], { ROT_Z: 90 });
  assert.equal(status, 0, JSON.stringify(data));
  close(data.results[0].at, [10, 0, 0]);
  close(data.results.map(x => x.depth), [10, 8, 9]);
});

test('single-image inversion requires exactly one constraint', t => {
  const { status, data } = query(t, [ { type: 'screen-to-scene', uv: [0.5, 0.9], depth: 12, planeZ: 0 } ]);
  assert.equal(status, 1);
  assert.match(data.error, /exactly one/);
});

test('parallel and backwards plane rays yield no scene placement', t => {
  const { status, data } = query(t, [
    { type: 'screen-to-scene', uv: [0.5, 0.5], planeZ: 0 },
    { type: 'screen-to-scene', uv: [0.5, 0.25], planeZ: 0 },
    { type: 'scene-to-screen', points: [[0, -1, 5], [0, 0.5, 5]] }
  ]);
  assert.equal(status, 0, JSON.stringify(data));
  assert.equal(data.results[0].status, 'parallel');
  assert.equal(data.results[1].status, 'behind');
  assert.equal(data.results[2].bounds, null);
  assert.deepEqual(data.results[2].samples.map(sample => sample.clip), ['behind', 'near']);
});
