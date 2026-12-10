import { createHumanoidV1, animateHumanoidV1 } from './HumanoidModelV1.js';
import { createHumanoidV2, animateHumanoidV2 } from './HumanoidModelV2.js';
import { createHumanoidGLB, animateHumanoidGLB, swapHumanoidGLB, setHumanoidShadowCasting } from './HumanoidModelGLB.js';

/**
 * Character Model Version Switch:
 * - Set ASSET_PACK_VERSION = 2 to use upgraded v2 Blender character & 1-draw-call NPC models
 * - Set ASSET_PACK_VERSION = 1 to revert immediately to legacy v1 Blender/procedural models
 * - Set USE_GLB_PLAYER = true to use the Blender-exported rigged low-poly characters
 * - Set USE_GLB_NPCS = true to use 1-draw-call Blender v2 rigged NPC archetypes
 * - Set HUMANOID_VERSION = 2 for the upgraded sculpted low-poly characters (~600 tris, elbows/knees/facial features)
 * - Set HUMANOID_VERSION = 1 to revert immediately to the legacy boxy 9-cube characters (~108 tris)
 */
export const ASSET_PACK_VERSION = 2;
export const HUMANOID_VERSION = 2;
export const USE_GLB_PLAYER = true;
export const USE_GLB_NPCS = true;
export const PLAYER_MALE_GLB_URL = ASSET_PACK_VERSION === 2 ? '/models/v2/player_jason_v2.glb' : '/models/player_lowpoly.glb';
export const PLAYER_FEMALE_GLB_URL = ASSET_PACK_VERSION === 2 ? '/models/v2/woman_lucia_v2.glb' : '/models/woman_lowpoly.glb';
export const PLAYER_GLB_URL = PLAYER_MALE_GLB_URL;

export const NPC_GLB_URLS = {
  male_casual: '/models/v2/npc_male_casual_v2.glb',
  male_suit: '/models/v2/npc_male_suit_v2.glb',
  police: '/models/v2/npc_police_v2.glb',
  gang: '/models/v2/npc_gang_v2.glb',
  female_casual: '/models/v2/npc_female_casual_v2.glb',
  female_beach: '/models/v2/npc_female_beach_v2.glb',
};

export const PLAYER_CHARACTERS = [
  { id: 'male', name: 'JASON', url: PLAYER_MALE_GLB_URL },
  { id: 'female', name: 'LUCIA', url: PLAYER_FEMALE_GLB_URL },
];

export { swapHumanoidGLB, setHumanoidShadowCasting };

const NPC_SKIN_TONES = [0xebc09e, 0xd8a382, 0xc68652, 0x9b684b, 0xf2cfb6, 0x7c4e36];
const NPC_MALE_HAIR = [0x1c1512, 0x3a261a, 0x5c3a21, 0x8c6239, 0x222222];
const NPC_FEMALE_HAIR = [0xf5deb3, 0xe0b35e, 0xb8860b, 0x5c3317, 0x2b1d14, 0x18120e, 0x8b3a2b];
const NPC_SHIRTS = [0x2e86c1, 0xe74c3c, 0x27ae60, 0xf39c12, 0x8e44ad, 0x16a085, 0xf0f3f4, 0xd35400, 0x2980b9];
const NPC_PANTS = [0x1f2a38, 0x2c3e50, 0x4a3b2c, 0x34495e, 0x22262e, 0x5d6d7e];
const NPC_BIKINI = [0xff1744, 0x00e5ff, 0xffea00, 0xf50057, 0x76ff03, 0xd500f9, 0xff6d00, 0x2979ff];
const NPC_NIGHTWALKER = [0x181818, 0x9b111e, 0x4a148c, 0xc2185b, 0x0d47a1, 0xd4af37];
const NPC_SUITS = [0x1f2937, 0x1e293b, 0x2d3748, 0x3f3f46, 0x1e1b4b];
const NPC_TIES = [0xb91c1c, 0x1d4ed8, 0xd97706, 0x0f766e, 0x6d28d9];
const NPC_SHOES = [0xf4f6f9, 0x1c1e24, 0x475569, 0x9ca3af];

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function resolveNpcGlbAndPalette(opts) {
  const role = opts.role || 'civilian';
  const outfit = opts.outfit || '';
  const isFemale = opts.gender === 'female' || role === 'beachgoer' || role === 'bikini' || role === 'nightwalker' || role === 'hooker' || role === 'club_girl';

  let url = NPC_GLB_URLS.male_casual;
  if (role === 'police') url = NPC_GLB_URLS.police;
  else if (role === 'gang') url = NPC_GLB_URLS.gang;
  else if (role === 'businessman' || role === 'bodyguard') url = NPC_GLB_URLS.male_suit;
  else if (isFemale && (role === 'beachgoer' || role === 'bikini' || role === 'nightwalker' || role === 'hooker' || outfit === 'bikini' || outfit === 'night_hooker')) {
    url = NPC_GLB_URLS.female_beach;
  } else if (isFemale) {
    url = NPC_GLB_URLS.female_casual;
  }

  if (opts.palette) {
    return { url, palette: opts.palette };
  }

  const skin = opts.skinColor ?? pick(NPC_SKIN_TONES);
  const hair = opts.hairColor ?? pick(isFemale ? NPC_FEMALE_HAIR : NPC_MALE_HAIR);

  if (role === 'police') {
    return {
      url,
      palette: {
        skin,
        hair,
        top: opts.shirtColor ?? 0x1f3b6e,
        jacket: 0x16294f,
        bottom: opts.pantsColor ?? 0x151e30,
        shoes: 0x14161a,
      },
    };
  }
  if (role === 'gang') {
    return {
      url,
      palette: {
        skin,
        hair,
        top: opts.shirtColor ?? pick([0xdc2626, 0xb91c1c, 0x991b1b, 0xef4444]),
        jacket: 0x991b1b,
        bottom: opts.pantsColor ?? pick([0x1f2937, 0x2b323c, 0x18181b]),
        shoes: pick([0xf4f6f9, 0x18181b]),
      },
    };
  }
  if (role === 'businessman' || role === 'bodyguard') {
    const suit = opts.shirtColor ?? pick(NPC_SUITS);
    return {
      url,
      palette: {
        skin,
        hair,
        top: 0xf8fafc,
        jacket: suit,
        trim: pick(NPC_TIES),
        bottom: opts.pantsColor ?? suit,
        shoes: 0x14161a,
      },
    };
  }
  if (url === NPC_GLB_URLS.female_beach) {
    const isNight = role === 'nightwalker' || role === 'hooker' || outfit === 'night_hooker';
    const col = opts.shirtColor ?? pick(isNight ? NPC_NIGHTWALKER : NPC_BIKINI);
    return {
      url,
      palette: {
        skin,
        hair,
        top: col,
        jacket: skin,
        bottom: opts.pantsColor ?? col,
        lips: pick([0xe11d48, 0xd946ef, 0xbe123c, 0xf43f5e]),
        shoes: isNight ? 0x18181b : 0xf4f6f9,
      },
    };
  }
  if (url === NPC_GLB_URLS.female_casual) {
    return {
      url,
      palette: {
        skin,
        hair,
        top: opts.shirtColor ?? pick([0xfafafa, 0xfef08a, 0x67e8f9, 0xfda4af]),
        jacket: pick([0xec4899, 0x3b82f6, 0x7c3aed, 0x0f172a, 0x10b981]),
        trim: pick([0xfbbf24, 0xf472b6, 0x38bdf8]),
        bottom: opts.pantsColor ?? pick(NPC_PANTS),
        lips: pick([0xd946ef, 0xe11d48, 0xf43f5e, 0xbe123c]),
        shoes: pick(NPC_SHOES),
      },
    };
  }

  // male_casual
  const shirt = opts.shirtColor ?? pick(NPC_SHIRTS);
  return {
    url,
    palette: {
      skin,
      hair,
      top: shirt,
      jacket: shirt,
      trim: 0xf8fafc,
      bottom: opts.pantsColor ?? pick(NPC_PANTS),
      shoes: pick(NPC_SHOES),
    },
  };
}

export function createHumanoid(opts = {}) {
  if (!opts.forceProcedural) {
    if (opts.glbUrl) {
      return createHumanoidGLB(opts.glbUrl, opts);
    }
    if (USE_GLB_PLAYER && opts.role === 'player') {
      return createHumanoidGLB(PLAYER_GLB_URL, opts);
    }
    if (ASSET_PACK_VERSION === 2 && USE_GLB_NPCS) {
      const { url, palette } = resolveNpcGlbAndPalette(opts);
      return createHumanoidGLB(url, { ...opts, palette });
    }
  }
  const version = opts.version ?? HUMANOID_VERSION;
  if (version === 1) {
    return createHumanoidV1(opts);
  }
  return createHumanoidV2(opts);
}

export function animateHumanoid(rig, dt, state) {
  if (rig && rig.isGLB) {
    return animateHumanoidGLB(rig, dt, state);
  }
  if (rig && rig.leftShin && rig.rightForearm) {
    return animateHumanoidV2(rig, dt, state);
  }
  return animateHumanoidV1(rig, dt, state);
}
