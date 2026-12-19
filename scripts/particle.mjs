import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {openNativeAssets, nativeTemplate} from './native-assets.mjs';
import {vector} from './scene-rig.mjs';
import {read} from './thumbnail.mjs';

export function particle(project, op) {
  const {id, block, position, count = 16, size = [0.8, 2.2], radius = 8} = op;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id) || ['root', 'null', 'default'].includes(id) ||
      [...project.timelines, ...project.templates, ...project.resources].some(entry => entry.id === id))
    throw Error('particle requires a unique emitter ID');
  vector(position, 'particle.position');
  if (!Number.isSafeInteger(count) || count < 1 || count > 256)
    throw Error('particle.count must be an integer from 1 to 256');
  if (!Array.isArray(size) || size.length !== 2 || !size.every(n => Number.isFinite(n) && n > 0) || size[0] > size[1])
    throw Error('particle.size must be [min, max] with positive, ordered values');
  if (!Number.isFinite(radius) || radius < 0) throw Error('particle.radius must be finite and nonnegative');

  const asset = openNativeAssets().resolveParticleBlock(block);
  const preset = read(fileURLToPath(new URL('../assets/block-particles.miparticles', import.meta.url)));
  const particles = preset.particles;
  const saveId = () => randomBytes(8).toString('hex');
  const blockId = saveId(), emitter = saveId();
  Object.assign(particles, {spawn_amount: count, spawn_region_sphere_radius: radius});
  Object.assign(particles.types[0], {
    id: saveId(), temp: blockId, scale_random_min: size[0] / 16, scale_random_max: size[1] / 16
  });
  project.templates.push(
    {id: blockId, name: asset.id, ...nativeTemplate(asset)},
    {id: emitter, name: id, type: 'particles', particles}
  );
  const rootIndex = project.timelines.reduce((index, timeline) =>
    !timeline.parent || timeline.parent === 'root' ? Math.max(index, (timeline.parent_tree_index ?? -1) + 1) : index, 0);
  const [POS_X, POS_Y, POS_Z] = position;
  const seed = {CUSTOM_SEED: true, SEED: 73};
  project.timelines.push({
    id, name: id, type: 'particles', temp: emitter, parent: 'root', parent_tree_index: rootIndex,
    default_values: {}, keyframes: {0: {POS_X, POS_Y, POS_Z, SPAWN: false, ...seed}, 1: {SPAWN: true, ...seed}}
  });
  return {id, block: asset.id, position, count, size, radius, burstFrame: 1};
}
