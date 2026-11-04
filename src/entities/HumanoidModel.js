import { createHumanoidV1, animateHumanoidV1 } from './HumanoidModelV1.js';
import { createHumanoidV2, animateHumanoidV2 } from './HumanoidModelV2.js';

/**
 * Character Model Version Switch:
 * - Set HUMANOID_VERSION = 2 for the upgraded sculpted low-poly characters (~600 tris, elbows/knees/facial features)
 * - Set HUMANOID_VERSION = 1 to revert immediately to the legacy boxy 9-cube characters (~108 tris)
 */
export const HUMANOID_VERSION = 2;

export function createHumanoid(opts = {}) {
  const version = opts.version ?? HUMANOID_VERSION;
  if (version === 1) {
    return createHumanoidV1(opts);
  }
  return createHumanoidV2(opts);
}

export function animateHumanoid(rig, dt, state) {
  if (rig && rig.leftShin && rig.rightForearm) {
    return animateHumanoidV2(rig, dt, state);
  }
  return animateHumanoidV1(rig, dt, state);
}
