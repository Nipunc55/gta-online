import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { createHumanoidV2, animateHumanoidV2 } from './HumanoidModelV2.js';

/**
 * Blender GLB humanoid backend.
 *
 * Every character skinned to the standard `GTA_Player_Rig` skeleton (bone names below, same
 * rest pose) can share the clips baked by `blender/scripts/build_humanoid_anims.py`:
 *   Idle, Walk, Run, Jump, Fall, Aim, AimWalk, Punch, Death, Sit, Drive, HandsUp, Wave, Talk, Phone
 *
 * Clips come from the character's own .glb first, then from the shared library
 * (`/models/humanoid_anims.glb`), so a new character only needs mesh + rig.
 */
export const ANIM_LIBRARY_URL = '/models/humanoid_anims.glb';

const LOOP_ONCE_CLIPS = new Set(['Death']);
const SCRUBBED_CLIPS = new Set(['Punch', 'PickupBody', 'KissInitiator', 'KissReceiver', 'RejectSlap']);

const PALETTE_MATERIAL_MAP = {
  Mat_Fem_Hair: 'hair',
  Mat_Fem_CropTop: 'top',
  Mat_Fem_Jacket: 'jacket',
  Mat_Fem_JacketTrim: 'trim',
  Mat_Fem_Jeans: 'bottom',
  Mat_Fem_Lips: 'lips',
  Mat_Fem_ShoeUpper: 'shoes',
  Mat_Fem_Skin: 'skin',
};

const ZONE_BANDS = [
  [0.90, 'skin'],
  [0.80, 'top'],
  [0.70, 'jacket'],
  [0.60, 'trim'],
  [0.50, 'bottom'],
  [0.40, 'hair'],
  [0.30, 'lips'],
  [0.20, 'shoes'],
];

const _zoneColor = new THREE.Color();

function resolveZoneEntry(zVal) {
  for (let i = 0; i < ZONE_BANDS.length; i++) {
    const base = ZONE_BANDS[i][0];
    if (zVal >= base - 0.005 && zVal < base + 0.095) {
      const t = THREE.MathUtils.clamp((zVal - base - 0.01) / 0.07, 0, 1);
      return { key: ZONE_BANDS[i][1], ao: 0.55 + t * 0.45 };
    }
  }
  return null;
}

function applyGLBPalette(model, palette) {
  if (!palette) return;
  const clonedMats = new Map();
  const mapMat = (mat) => {
    if (!mat) return mat;
    const key = PALETTE_MATERIAL_MAP[mat.name];
    if (!key || palette[key] === undefined) return mat;
    if (!clonedMats.has(mat)) {
      const c = mat.clone();
      c.color.setHex(palette[key]);
      clonedMats.set(mat, c);
    }
    return clonedMats.get(mat);
  };
  model.traverse((node) => {
    if (!node.isMesh || !node.material) return;

    // v2 vertex-color + _zone / RGBA alpha-zone tinting (zero extra material draw calls)
    const geo = node.geometry;
    const colAttr = geo?.attributes?.color;
    const zoneAttr = geo?.attributes?._zone;
    const hasAlphaZone = !zoneAttr && colAttr && colAttr.itemSize === 4;
    if (colAttr && (zoneAttr || hasAlphaZone)) {
      const clonedGeo = geo.clone();
      const dstCol = clonedGeo.attributes.color;
      const srcZone = zoneAttr || dstCol;
      const count = dstCol.count;
      for (let i = 0; i < count; i++) {
        const zVal = zoneAttr ? srcZone.getX(i) : dstCol.getW(i);
        const entry = resolveZoneEntry(zVal);
        if (!entry || palette[entry.key] === undefined) continue;
        _zoneColor.setHex(palette[entry.key]);
        dstCol.setXYZ(
          i,
          _zoneColor.r * entry.ao,
          _zoneColor.g * entry.ao,
          _zoneColor.b * entry.ao
        );
      }
      dstCol.needsUpdate = true;
      node.geometry = clonedGeo;
      return;
    }

    // v1 multi-material palette fallback
    if (Array.isArray(node.material)) {
      node.material = node.material.map(mapMat);
    } else {
      node.material = mapMat(node.material);
    }
  });
}

const gltfLoader = new GLTFLoader();
const gltfCache = new Map(); // url -> Promise<gltf>

function loadGLB(url) {
  if (!gltfCache.has(url)) {
    gltfCache.set(
      url,
      new Promise((resolve, reject) => gltfLoader.load(url, resolve, undefined, reject))
    );
  }
  return gltfCache.get(url);
}

/** Preload the shared animation library (optional, e.g. during the loading screen). */
export function preloadHumanoidAnimations(url = ANIM_LIBRARY_URL) {
  return loadGLB(url).catch(() => null);
}

function findBone(bones, name) {
  // GLTFLoader sanitizes "UpperArm.R" -> "UpperArm_R"
  return bones[name] || bones[name.replace('.', '_')] || null;
}

/**
 * Creates a rigged humanoid backed by a Blender .glb. Returns synchronously with a V2
 * procedural fallback that swaps out once the .glb is ready, keeping `root` & `weaponSocket`.
 */
export function createHumanoidGLB(url, opts = {}) {
  const root = new THREE.Group();
  root.name = opts.name || 'HumanoidGLBRoot';

  const fallback = createHumanoidV2(opts);
  root.add(fallback.root);

  // Persistent weapon anchor: WeaponSystem keeps this reference for the rig's lifetime.
  // Convention (same as V1/V2): weapon barrel = local -Z, gun top = local +Y.
  const weaponSocket = new THREE.Group();
  weaponSocket.name = 'WeaponSocketAnchor';
  (fallback.weaponSocket || root).add(weaponSocket);

  const rig = {
    root,
    weaponSocket,
    isGLB: true,
    loaded: false,
    fallback,
    modelContainer: null,
    mixer: null,
    actions: {},
    activeActionName: null,
    bones: {},
    aimBlend: 0,
    palette: opts.palette || null,
    _castShadow: opts.castShadow !== false,
    lodInterval: 0,
    _lodAccum: 0,
  };

  const libraryUrl = opts.animLibraryUrl === undefined ? ANIM_LIBRARY_URL : opts.animLibraryUrl;
  rig.libraryUrl = libraryUrl;
  rig.url = url;
  loadAndBindGLB(rig, url);

  return rig;
}

/**
 * Dynamically swaps an existing GLB humanoid rig to a new .glb character model
 * (e.g. toggling between Male & Female player characters) while preserving
 * `rig.root` and `rig.weaponSocket` so scene and WeaponSystem references stay intact.
 */
export function swapHumanoidGLB(rig, url) {
  if (!rig || !rig.isGLB || !url) return;
  rig.url = url;
  loadAndBindGLB(rig, url);
}

function loadAndBindGLB(rig, url) {
  const { root, weaponSocket, fallback } = rig;
  const libraryPromise = rig.libraryUrl ? loadGLB(rig.libraryUrl).catch(() => null) : Promise.resolve(null);

  Promise.all([loadGLB(url), libraryPromise])
    .then(([gltf, library]) => {
      if (rig.url !== url) return; // superseded by a newer swap
      const model = SkeletonUtils.clone(gltf.scene);
      if (rig.palette) {
        applyGLBPalette(model, rig.palette);
      }
      const bones = {};
      const castShadow = rig._castShadow !== false;
      model.traverse((node) => {
        if (node.isMesh) {
          node.castShadow = castShadow;
          node.receiveShadow = true;
          if (node.isSkinnedMesh) node.frustumCulled = false;
        }
        if (node.isBone) bones[node.name] = node;
      });

      // Blender front (-Y) exports to glTF +Z; turn it to the game's forward (-Z)
      const container = new THREE.Group();
      container.name = 'GLBModelContainer';
      container.rotation.y = Math.PI;
      container.add(model);

      const mixer = new THREE.AnimationMixer(model);
      const clips = new Map();
      for (const clip of (library && library.animations) || []) clips.set(clip.name, clip);
      for (const clip of gltf.animations || []) clips.set(clip.name, clip); // character overrides
      const actions = {};
      for (const [name, clip] of clips) {
        const action = mixer.clipAction(clip);
        if (LOOP_ONCE_CLIPS.has(name)) {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        } else {
          action.setLoop(THREE.LoopRepeat, Infinity);
        }
        actions[name] = action;
      }

      const desiredStart = (rig.activeActionName && actions[rig.activeActionName]) || actions.Idle || Object.values(actions)[0];
      if (desiredStart) {
        desiredStart.play();
        rig.activeActionName = desiredStart.getClip().name;
      } else {
        rig.activeActionName = null;
      }

      // Weapon anchor on the WeaponSocket bone (bone +Y = barrel, bone +Z = gun top)
      const socketBone = findBone(bones, 'WeaponSocket') || findBone(bones, 'Hand.R');
      if (socketBone) {
        socketBone.add(weaponSocket);
        weaponSocket.position.set(0, 0, 0);
        weaponSocket.rotation.set(Math.PI / 2, 0, 0);
      } else {
        container.add(weaponSocket);
        weaponSocket.position.set(-0.35, 0.77, 0.06);
        weaponSocket.rotation.set(0, Math.PI, 0);
      }

      if (rig.modelContainer) {
        root.remove(rig.modelContainer);
      }
      if (fallback && fallback.root) {
        root.remove(fallback.root);
      }
      root.add(container);

      rig.bones = bones;
      rig.actions = actions;
      rig.modelContainer = container;
      rig.mixer = mixer;
      rig.spine = findBone(bones, 'Spine');
      rig.chest = findBone(bones, 'Chest');
      rig.head = findBone(bones, 'Head');
      rig.upperArmR = findBone(bones, 'UpperArm.R');
      rig.lowerArmR = findBone(bones, 'LowerArm.R');
      rig.carryBlend = 0;
      rig.savedOverlayQuats = null;
      rig.loaded = true;
    })
    .catch((err) => {
      console.warn(`[HumanoidModelGLB] Failed to load "${url}", keeping current mesh:`, err);
    });
}

function playClip(rig, name, fade) {
  if (!rig.actions[name]) return false;
  if (rig.activeActionName === name) return true;
  const next = rig.actions[name];
  const prev = rig.activeActionName ? rig.actions[rig.activeActionName] : null;
  next.reset();
  next.paused = false;
  next.setEffectiveTimeScale(1).setEffectiveWeight(1).play();
  if (prev && prev !== next) prev.crossFadeTo(next, fade, false);
  rig.activeActionName = name;
  return true;
}

/** Resolves the game-state flags (same flags as animateHumanoidV2) to a clip name. */
function pickClip(rig, s) {
  const has = (n) => !!rig.actions[n];
  if (s.carried && has('CarriedCorpse')) return 'CarriedCorpse';
  if (s.dead && has('Death')) return 'Death';
  if (s.freefalling && has('Fall')) return 'Fall';
  if (s.airborne && has('Jump')) return 'Jump';
  if (s.driving && has('Drive')) return 'Drive';
  if (s.sitting && has('Sit')) return 'Sit';
  if (s.handsUp && has('HandsUp')) return 'HandsUp';
  if (s.kissing) {
    const kClip = s.kissRole === 'receiver' ? 'KissReceiver' : 'KissInitiator';
    if (has(kClip)) return kClip;
  }
  if ((s.rejectSlapTimer || 0) > 0 && has('RejectSlap')) return 'RejectSlap';
  if ((s.pickupTimer || 0) > 0 && has('PickupBody')) return 'PickupBody';
  if ((s.punchTimer || 0) > 0 && has('Punch')) return 'Punch';
  if (s.aiming) {
    if (s.moving && has('AimWalk')) return 'AimWalk';
    if (has('Aim')) return 'Aim';
  }
  if (s.carryingBody) {
    if (s.moving && has('CarryWalk')) return 'CarryWalk';
    if (has('CarryIdle')) return 'CarryIdle';
  }
  if (s.moving) return s.sprinting && has('Run') ? 'Run' : 'Walk';
  if (s.waving && has('Wave')) return 'Wave';
  if (s.checkingPhone && has('Phone')) return 'Phone';
  if (s.talking && has('Talk')) return 'Talk';
  if (s.flirting && has('FlirtIdle')) return 'FlirtIdle';
  return 'Idle';
}

const CLIP_SPEED = { Walk: 1.15, Run: 1.2, AimWalk: 0.95, CarryWalk: 1.15 };

const _right = new THREE.Vector3();
const _rootQ = new THREE.Quaternion();
const _parentQ = new THREE.Quaternion();
const _invParentQ = new THREE.Quaternion();
const _deltaQ = new THREE.Quaternion();

/**
 * Rotate a bone about a WORLD-space axis (independent of the bone's own roll/axes).
 * local' = parentWorld^-1 * delta * parentWorld * local
 */
function rotateBoneWorld(bone, axisWorld, angle) {
  if (!bone || !bone.parent || Math.abs(angle) < 1e-5) return;
  bone.parent.getWorldQuaternion(_parentQ);
  _invParentQ.copy(_parentQ).invert();
  _deltaQ.setFromAxisAngle(axisWorld, angle);
  _invParentQ.multiply(_deltaQ).multiply(_parentQ);
  bone.quaternion.premultiply(_invParentQ);
  bone.updateMatrixWorld(true);
}

/** Toggle shadow casting for distant crowd LODs without per-frame traversal. */
export function setHumanoidShadowCasting(rig, enabled) {
  if (!rig) return;
  const flag = !!enabled;
  if (rig._castShadow === flag) return;
  rig._castShadow = flag;
  const target = rig.modelContainer || (rig.fallback && rig.fallback.root) || rig.root;
  if (target) {
    target.traverse((node) => {
      if (node.isMesh) node.castShadow = flag;
    });
  }
}

export function animateHumanoidGLB(rig, dt, state = {}) {
  if (!rig.loaded || !rig.mixer) {
    if (rig.fallback) animateHumanoidV2(rig.fallback, dt, state);
    return;
  }

  const clip = pickClip(rig, state);
  const lodInterval = state.lodInterval ?? rig.lodInterval ?? 0;
  if (lodInterval > 0 && clip === rig.activeActionName && !state.aiming && !SCRUBBED_CLIPS.has(clip)) {
    rig._lodAccum = (rig._lodAccum || 0) + dt;
    if (rig._lodAccum < lodInterval) return;
    dt = rig._lodAccum;
    rig._lodAccum = 0;
  } else {
    rig._lodAccum = 0;
  }

  // Restore clean post-mixer bone quaternions before mixer.update(dt) so Three.js
  // PropertyMixer's unchanged-track optimization never accumulates procedural overlays!
  if (rig.savedOverlayQuats) {
    if (rig.spine) rig.spine.quaternion.copy(rig.savedOverlayQuats.spine);
    if (rig.chest) rig.chest.quaternion.copy(rig.savedOverlayQuats.chest);
    if (rig.head) rig.head.quaternion.copy(rig.savedOverlayQuats.head);
    if (rig.upperArmR && rig.savedOverlayQuats.upperArmR) rig.upperArmR.quaternion.copy(rig.savedOverlayQuats.upperArmR);
    if (rig.lowerArmR && rig.savedOverlayQuats.lowerArmR) rig.lowerArmR.quaternion.copy(rig.savedOverlayQuats.lowerArmR);
  }

  const isKissOrSlap = clip === 'KissInitiator' || clip === 'KissReceiver' || clip === 'RejectSlap';
  const fade = clip === 'Punch' ? 0.06 : (isKissOrSlap || state.aiming || clip === 'Aim' ? 0.12 : 0.18);
  playClip(rig, clip, fade);

  const active = rig.actions[rig.activeActionName];
  if (active) {
    if (SCRUBBED_CLIPS.has(rig.activeActionName)) {
      let progress = 0;
      if (rig.activeActionName === 'KissInitiator' || rig.activeActionName === 'KissReceiver') {
        progress = Math.max(0, Math.min(1, state.kissProgress || 0));
      } else if (rig.activeActionName === 'RejectSlap') {
        progress = 1 - Math.max(0, Math.min(1, state.rejectSlapTimer || 0));
      } else {
        // Punch & PickupBody are driven by their gameplay timers (1 -> 0)
        const timerVal = rig.activeActionName === 'PickupBody' ? (state.pickupTimer || 0) : (state.punchTimer || 0);
        progress = 1 - Math.max(0, Math.min(1, timerVal));
      }
      active.paused = true;
      active.time = progress * active.getClip().duration;
    } else {
      active.timeScale = CLIP_SPEED[rig.activeActionName] || 1.0;
    }
  }

  rig.mixer.update(dt);

  if (rig.spine && rig.chest && rig.head) {
    if (!rig.savedOverlayQuats) {
      rig.savedOverlayQuats = {
        spine: rig.spine.quaternion.clone(),
        chest: rig.chest.quaternion.clone(),
        head: rig.head.quaternion.clone(),
        upperArmR: rig.upperArmR ? rig.upperArmR.quaternion.clone() : null,
        lowerArmR: rig.lowerArmR ? rig.lowerArmR.quaternion.clone() : null,
      };
    } else {
      rig.savedOverlayQuats.spine.copy(rig.spine.quaternion);
      rig.savedOverlayQuats.chest.copy(rig.chest.quaternion);
      rig.savedOverlayQuats.head.copy(rig.head.quaternion);
      if (rig.upperArmR && rig.savedOverlayQuats.upperArmR) rig.savedOverlayQuats.upperArmR.copy(rig.upperArmR.quaternion);
      if (rig.lowerArmR && rig.savedOverlayQuats.lowerArmR) rig.savedOverlayQuats.lowerArmR.copy(rig.lowerArmR.quaternion);
    }
  }

  // Upper-body aim pitch: bend spine + chest about the character's world RIGHT axis, so the
  // arms & weapon follow the crosshair while the head stays mostly level.
  const aimTarget = state.aiming ? 1 : 0;
  rig.aimBlend += (aimTarget - rig.aimBlend) * Math.min(1, dt * 14);
  if (rig.aimBlend > 0.01 && rig.chest) {
    const pitch = THREE.MathUtils.clamp(state.aimPitch || 0, -0.55, 0.95) * rig.aimBlend;
    rig.root.getWorldQuaternion(_rootQ);
    _right.set(1, 0, 0).applyQuaternion(_rootQ).normalize();
    // Positive camera pitch = camera above looking down -> lean forward (negative about right axis)
    rotateBoneWorld(rig.spine, _right, -pitch * 0.4);
    rotateBoneWorld(rig.chest, _right, -pitch * 0.6);
    rotateBoneWorld(rig.head, _right, pitch * 0.55);
  }
}
