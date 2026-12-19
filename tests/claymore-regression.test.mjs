import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {preflight} from '../scripts/preflight.mjs';

const audit = process.env.MIT_CLAYMORE_AUDIT;
const read = file => JSON.parse(readFileSync(file, 'utf8'));

test('Claymore tip clips even with a visible anchor', {skip: !audit}, () => {
  const directory = path.join(audit, 'outputs', 'Claymore Reference Layout');
  const file = path.join(directory, 'Scene.miproject');
  assert.ok(readdirSync(directory).some(name => name.endsWith('.mimodel')));
  assert.ok(readFileSync(path.join(directory, 'Reference Layout.png')).length > 100);
  const result = preflight(read(file), file, {subjects: [{id: 'scene_claymore'}]});
  assert.ok(result.subjects[0].samples.some(sample => sample.clip === 'inside'));
  assert.equal(result.ok, false);
  assert.ok(result.subjects[0].pixelBounds.min[1] < 0);
});

test('historical Claymore receipts only sampled one point', {skip: !audit}, () => {
  const receipts = [
    'work/fit-first', 'work/precision-1', 'work/precision-2',
    'outputs/Claymore Framed', 'outputs/Claymore Matched',
  ].map(dir => read(path.join(audit, dir, 'Scene.miproject.revision.json')));
  for (const receipt of receipts) {
    assert.equal(receipt.preflight.subjects.find(s => s.id === 'scene_claymore').samples.length, 1);
  }
  const original = path.join(audit, 'work/original-fit/Scene.miproject');
  assert.equal(read(original).timelines.find(t => t.id === 'scene_claymore').type, 'item');
});

