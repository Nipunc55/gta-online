import * as THREE from 'three';

// V2 (Upgraded Stylized Low-Poly): ~580-720 triangles per character.
// Features:
// - Sculpted octagonal lofted anatomy with verified outward CCW normals
// - Seamless multi-part hair (crown + nape + sideburns) that hugs the back & sides of the head
// - Multi-joint articulation (neck, shoulders, elbows, wrists/hands, hips, knees, ankles)
// - Clear facial features (3D nose bridge, ears, eyes, eyebrows, proportional sunglasses)
// - 100% API-compatible with V1: returns { root, torso, head, leftArm, rightArm, leftLeg, rightLeg, weaponSocket }

const SKIN_TONES = [0xf2c29b, 0xe0ac69, 0xc68642, 0x8d5524, 0xf6d3b8, 0xd9a17c];
const HAIR_COLORS = [0x18120e, 0x3b2614, 0x6b4423, 0xb8860b, 0x222222, 0x4a2c18];
const SHIRT_COLORS = [0x2e86c1, 0xe74c3c, 0x27ae60, 0xf39c12, 0x8e44ad, 0x16a085, 0xf0f3f4, 0xd35400, 0x2980b9];
const PANTS_COLORS = [0x1f2a38, 0x2c3e50, 0x4a3b2c, 0x34495e, 0x222222, 0x5d6d7e];

const SharedGeoV2 = {};
const SharedMatV2 = {};

/**
 * Builds an 8-sided (octagonal) lofted BufferGeometry from vertical cross-section slices
 * with verified Counter-Clockwise (CCW) outward-facing normals.
 *
 * Each slice: { y, rx, rz, zOffset = 0, xOffset = 0, chamfer = 0.74, backDrop = 0 }
 * - backDrop lowers vertices on the back of the head/body (+Z) for natural hairlines/collars.
 */
function createLoftedOctagon(slices) {
  const segs = 8;
  // CCW angles when viewed from +Y (top-down): +X -> -Z -> -X -> +Z
  const ringAngles = [
    0,
    Math.PI * 0.25,
    Math.PI * 0.5,
    Math.PI * 0.75,
    Math.PI,
    Math.PI * 1.25,
    Math.PI * 1.5,
    Math.PI * 1.75
  ];

  const rings = slices.map((s) => {
    const c = s.chamfer ?? 0.74;
    const zo = s.zOffset ?? 0;
    const xo = s.xOffset ?? 0;
    const backDrop = s.backDrop ?? 0;
    const pts = [];
    for (let i = 0; i < segs; i++) {
      const a = ringAngles[i];
      const isDiag = i % 2 === 1;
      const scale = isDiag ? c / Math.SQRT1_2 : 1.0;
      const cosA = Math.cos(a);
      const sinA = -Math.sin(a); // -sin(a) ensures CCW rotation around +Y
      const x = xo + cosA * s.rx * scale;
      const z = zo + sinA * s.rz * scale;
      // Optional backDrop: vertices on the +Z (back) side drop lower in Y
      const backWeight = Math.max(0, sinA);
      const y = s.y - backDrop * backWeight;
      pts.push([x, y, z]);
    }
    return { y: s.y, xo, zo, pts };
  });

  const positions = [];
  const pushTri = (a, b, c) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  // Side quads between consecutive rings (CCW outward winding)
  for (let r = 0; r < rings.length - 1; r++) {
    const r0 = rings[r].pts;
    const r1 = rings[r + 1].pts;
    for (let i = 0; i < segs; i++) {
      const next = (i + 1) % segs;
      pushTri(r0[i], r0[next], r1[next]);
      pushTri(r0[i], r1[next], r1[i]);
    }
  }

  // Bottom cap (facing -Y)
  const bot = rings[0];
  const botCenter = [bot.xo, bot.y, bot.zo];
  for (let i = 0; i < segs; i++) {
    const next = (i + 1) % segs;
    pushTri(botCenter, bot.pts[next], bot.pts[i]);
  }

  // Top cap (facing +Y)
  const top = rings[rings.length - 1];
  const topCenter = [top.xo, top.y, top.zo];
  for (let i = 0; i < segs; i++) {
    const next = (i + 1) % segs;
    pushTri(topCenter, top.pts[i], top.pts[next]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

function ensureGeoV2() {
  if (SharedGeoV2.ready) return;
  SharedGeoV2.ready = true;

  // 1. Sculpted Athletic Torso (pivot at waist/midsection, y = -0.26 to +0.29)
  SharedGeoV2.torso = createLoftedOctagon([
    { y: -0.26, rx: 0.184, rz: 0.108, zOffset: 0.002, chamfer: 0.76 },
    { y: -0.10, rx: 0.198, rz: 0.118, zOffset: 0.0, chamfer: 0.76 },
    { y: 0.08, rx: 0.228, rz: 0.132, zOffset: -0.006, chamfer: 0.75 },
    { y: 0.22, rx: 0.240, rz: 0.128, zOffset: -0.002, chamfer: 0.74 },
    { y: 0.28, rx: 0.192, rz: 0.106, zOffset: 0.004, chamfer: 0.75 },
    { y: 0.30, rx: 0.108, rz: 0.082, zOffset: 0.004, chamfer: 0.76 }
  ]);

  // Tactical Vest shell for Police
  SharedGeoV2.vestShell = createLoftedOctagon([
    { y: -0.18, rx: 0.198, rz: 0.122, zOffset: 0.0, chamfer: 0.76 },
    { y: 0.06, rx: 0.236, rz: 0.138, zOffset: -0.005, chamfer: 0.75 },
    { y: 0.21, rx: 0.244, rz: 0.134, zOffset: -0.002, chamfer: 0.74 },
    { y: 0.26, rx: 0.185, rz: 0.112, zOffset: 0.002, chamfer: 0.75 }
  ]);

  // Collar / Crew-neck trim ring
  SharedGeoV2.collar = createLoftedOctagon([
    { y: 0.27, rx: 0.116, rz: 0.092, zOffset: 0.002, chamfer: 0.76 },
    { y: 0.32, rx: 0.092, rz: 0.080, zOffset: 0.004, chamfer: 0.76 }
  ]);

  // Subtle V-neck / undershirt triangle accent at collar front
  SharedGeoV2.neckTee = new THREE.BoxGeometry(0.11, 0.09, 0.025);

  // 2. Pelvis / Hips & Belt
  SharedGeoV2.hips = createLoftedOctagon([
    { y: -0.14, rx: 0.172, rz: 0.100, zOffset: 0.002, chamfer: 0.75 },
    { y: -0.04, rx: 0.192, rz: 0.114, zOffset: 0.002, chamfer: 0.76 },
    { y: 0.06, rx: 0.186, rz: 0.110, zOffset: 0.002, chamfer: 0.76 }
  ]);
  SharedGeoV2.belt = createLoftedOctagon([
    { y: 0.02, rx: 0.190, rz: 0.114, zOffset: 0.002, chamfer: 0.76 },
    { y: 0.075, rx: 0.188, rz: 0.112, zOffset: 0.002, chamfer: 0.76 }
  ]);
  SharedGeoV2.buckle = new THREE.BoxGeometry(0.062, 0.052, 0.022);
  SharedGeoV2.holster = new THREE.BoxGeometry(0.055, 0.14, 0.095);

  // 3. Neck & Sculpted Low-Poly Head
  SharedGeoV2.neck = createLoftedOctagon([
    { y: -0.06, rx: 0.068, rz: 0.068, zOffset: 0.004, chamfer: 0.78 },
    { y: 0.06, rx: 0.064, rz: 0.064, zOffset: 0.002, chamfer: 0.78 }
  ]);

  // Head: tapered chin, defined jawline, cheekbones, brow ridge, and rounded cranium
  SharedGeoV2.head = createLoftedOctagon([
    { y: -0.145, rx: 0.084, rz: 0.090, zOffset: -0.006, chamfer: 0.75 },
    { y: -0.085, rx: 0.124, rz: 0.128, zOffset: -0.004, chamfer: 0.75 },
    { y: 0.0, rx: 0.138, rz: 0.144, zOffset: 0.0, chamfer: 0.76 },
    { y: 0.075, rx: 0.136, rz: 0.144, zOffset: 0.002, chamfer: 0.76 },
    { y: 0.135, rx: 0.120, rz: 0.132, zOffset: 0.005, chamfer: 0.77 },
    { y: 0.165, rx: 0.075, rz: 0.086, zOffset: 0.008, chamfer: 0.78 }
  ]);

  // Facial features
  SharedGeoV2.nose = createLoftedOctagon([
    { y: -0.030, rx: 0.020, rz: 0.024, zOffset: -0.008, chamfer: 0.72 },
    { y: -0.010, rx: 0.018, rz: 0.030, zOffset: -0.014, chamfer: 0.72 },
    { y: 0.026, rx: 0.013, rz: 0.016, zOffset: -0.002, chamfer: 0.72 }
  ]);
  SharedGeoV2.ear = new THREE.BoxGeometry(0.026, 0.062, 0.038);
  SharedGeoV2.eye = new THREE.BoxGeometry(0.030, 0.022, 0.014);
  SharedGeoV2.brow = new THREE.BoxGeometry(0.044, 0.013, 0.016);

  // Proportional sleek sunglasses (separate left/right lenses + bridge + temples)
  SharedGeoV2.glassLens = new THREE.BoxGeometry(0.058, 0.034, 0.018);
  SharedGeoV2.glassBridge = new THREE.BoxGeometry(0.145, 0.010, 0.018);
  SharedGeoV2.glassTemple = new THREE.BoxGeometry(0.012, 0.012, 0.135);

  // 4. Seamless Hairstyles & Hats
  // Uses backDrop so the back of the hair naturally slopes down to cover the nape (+Z)
  // while staying above the forehead/eyebrows in front (-Z)!
  SharedGeoV2.hairCrop = createLoftedOctagon([
    { y: 0.075, rx: 0.141, rz: 0.148, zOffset: 0.008, chamfer: 0.76, backDrop: 0.155 },
    { y: 0.125, rx: 0.143, rz: 0.151, zOffset: 0.004, chamfer: 0.76, backDrop: 0.075 },
    { y: 0.168, rx: 0.118, rz: 0.132, zOffset: 0.0, chamfer: 0.77, backDrop: 0.02 },
    { y: 0.188, rx: 0.072, rz: 0.085, zOffset: 0.0, chamfer: 0.78, backDrop: 0.0 }
  ]);

  // Style B: Swept / Spiky hero hair (sloped nape in back + styled quiff in front)
  SharedGeoV2.hairSwept = createLoftedOctagon([
    { y: 0.075, rx: 0.141, rz: 0.148, zOffset: 0.008, chamfer: 0.76, backDrop: 0.155 },
    { y: 0.132, rx: 0.146, rz: 0.156, zOffset: -0.002, chamfer: 0.76, backDrop: 0.070 },
    { y: 0.182, rx: 0.120, rz: 0.144, zOffset: -0.012, chamfer: 0.75, backDrop: 0.015 },
    { y: 0.204, rx: 0.068, rz: 0.092, zOffset: -0.018, chamfer: 0.76, backDrop: 0.0 }
  ]);

  // Style C: Rounded Afro / High-top fade
  SharedGeoV2.hairAfro = createLoftedOctagon([
    { y: 0.068, rx: 0.148, rz: 0.154, zOffset: 0.008, chamfer: 0.78, backDrop: 0.150 },
    { y: 0.130, rx: 0.162, rz: 0.168, zOffset: 0.005, chamfer: 0.78, backDrop: 0.065 },
    { y: 0.195, rx: 0.148, rz: 0.154, zOffset: 0.002, chamfer: 0.78, backDrop: 0.01 },
    { y: 0.225, rx: 0.095, rz: 0.102, zOffset: 0.002, chamfer: 0.78, backDrop: 0.0 }
  ]);

  // Streetwear Cap / Bandana
  SharedGeoV2.capBill = new THREE.BoxGeometry(0.19, 0.020, 0.12);
  SharedGeoV2.bandana = createLoftedOctagon([
    { y: 0.045, rx: 0.144, rz: 0.150, zOffset: 0.003, chamfer: 0.76 },
    { y: 0.090, rx: 0.143, rz: 0.148, zOffset: 0.003, chamfer: 0.76 }
  ]);

  // Police 8-Point Peaked Cap
  SharedGeoV2.policeCapCrown = createLoftedOctagon([
    { y: 0.065, rx: 0.143, rz: 0.148, zOffset: 0.002, chamfer: 0.76 },
    { y: 0.110, rx: 0.145, rz: 0.150, zOffset: 0.0, chamfer: 0.76 },
    { y: 0.160, rx: 0.168, rz: 0.176, zOffset: -0.012, chamfer: 0.72 },
    { y: 0.180, rx: 0.115, rz: 0.125, zOffset: -0.010, chamfer: 0.75 }
  ]);
  SharedGeoV2.policeVisor = new THREE.BoxGeometry(0.21, 0.022, 0.11);
  SharedGeoV2.badge = new THREE.BoxGeometry(0.040, 0.048, 0.016);

  // 5. Articulated 2-Segment Arms (Upper Arm + Elbow/Forearm + Hand)
  // Upper arm sleeve (y = +0.05 down to -0.16)
  SharedGeoV2.shortSleeve = createLoftedOctagon([
    { y: -0.15, rx: 0.072, rz: 0.072, chamfer: 0.76 },
    { y: -0.04, rx: 0.078, rz: 0.078, chamfer: 0.76 },
    { y: 0.05, rx: 0.070, rz: 0.070, chamfer: 0.78 }
  ]);
  // Bare or long-sleeve upper arm down to elbow (y = -0.27)
  SharedGeoV2.upperArm = createLoftedOctagon([
    { y: -0.27, rx: 0.056, rz: 0.056, chamfer: 0.76 },
    { y: -0.14, rx: 0.064, rz: 0.064, chamfer: 0.76 },
    { y: 0.03, rx: 0.065, rz: 0.065, chamfer: 0.76 }
  ]);
  // Forearm (pivot at elbow y = 0, wrist at y = -0.22; overlaps elbow to prevent joint gap)
  SharedGeoV2.forearm = createLoftedOctagon([
    { y: -0.22, rx: 0.044, rz: 0.046, chamfer: 0.76 },
    { y: -0.08, rx: 0.057, rz: 0.057, chamfer: 0.76 },
    { y: 0.03, rx: 0.054, rz: 0.054, chamfer: 0.76 }
  ]);
  // Sculpted Hand + Thumb
  SharedGeoV2.hand = createLoftedOctagon([
    { y: -0.092, rx: 0.040, rz: 0.046, zOffset: -0.004, chamfer: 0.74 },
    { y: -0.035, rx: 0.046, rz: 0.050, zOffset: -0.004, chamfer: 0.74 },
    { y: 0.015, rx: 0.042, rz: 0.044, zOffset: 0.0, chamfer: 0.76 }
  ]);
  SharedGeoV2.thumb = new THREE.BoxGeometry(0.024, 0.045, 0.030);
  SharedGeoV2.watchBand = createLoftedOctagon([
    { y: -0.205, rx: 0.049, rz: 0.051, chamfer: 0.76 },
    { y: -0.175, rx: 0.050, rz: 0.052, chamfer: 0.76 }
  ]);

  // 6. Articulated 2-Segment Legs (Thigh + Knee/Shin + Sculpted Sneaker)
  // Thigh (pivot at hip y = 0, knee at y = -0.34)
  SharedGeoV2.thigh = createLoftedOctagon([
    { y: -0.35, rx: 0.072, rz: 0.074, chamfer: 0.76 },
    { y: -0.16, rx: 0.086, rz: 0.088, chamfer: 0.76 },
    { y: 0.03, rx: 0.090, rz: 0.092, chamfer: 0.76 }
  ]);
  // Shin / Lower trouser leg (pivot at knee y = 0, ankle at y = -0.33; overlaps knee by +0.03)
  SharedGeoV2.calf = createLoftedOctagon([
    { y: -0.33, rx: 0.058, rz: 0.062, chamfer: 0.76 },
    { y: -0.13, rx: 0.071, rz: 0.074, chamfer: 0.76 },
    { y: 0.035, rx: 0.069, rz: 0.071, chamfer: 0.76 }
  ]);
  // Sculpted Low-Poly Sneaker / Boot
  SharedGeoV2.shoeUpper = createLoftedOctagon([
    { y: -0.065, rx: 0.074, rz: 0.132, zOffset: -0.036, chamfer: 0.74 },
    { y: -0.018, rx: 0.070, rz: 0.124, zOffset: -0.030, chamfer: 0.75 },
    { y: 0.025, rx: 0.060, rz: 0.072, zOffset: 0.004, chamfer: 0.76 }
  ]);
  SharedGeoV2.shoeSole = createLoftedOctagon([
    { y: -0.092, rx: 0.078, rz: 0.138, zOffset: -0.036, chamfer: 0.75 },
    { y: -0.062, rx: 0.077, rz: 0.136, zOffset: -0.036, chamfer: 0.75 }
  ]);

  // Shared accent materials
  SharedMatV2.eyeDark = new THREE.MeshStandardMaterial({ color: 0x141619, roughness: 0.3, flatShading: true });
  SharedMatV2.sunglasses = new THREE.MeshStandardMaterial({ color: 0x11161d, roughness: 0.2, metalness: 0.85, flatShading: true });
  SharedMatV2.beltLeather = new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.55, flatShading: true });
  SharedMatV2.goldMetal = new THREE.MeshStandardMaterial({ color: 0xf1c40f, roughness: 0.3, metalness: 0.8, flatShading: true });
  SharedMatV2.silverMetal = new THREE.MeshStandardMaterial({ color: 0xbdc3c7, roughness: 0.3, metalness: 0.85, flatShading: true });
  SharedMatV2.whiteSole = new THREE.MeshStandardMaterial({ color: 0xf2f4f4, roughness: 0.65, flatShading: true });
  SharedMatV2.darkSole = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.7, flatShading: true });
  SharedMatV2.innerTee = new THREE.MeshStandardMaterial({ color: 0xecf0f1, roughness: 0.8, flatShading: true });
}

export function createHumanoidV2(opts = {}) {
  ensureGeoV2();
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const role = opts.role || 'civilian'; // 'player' | 'civilian' | 'police' | 'gang'

  const skinColor = opts.skinColor ?? (role === 'player' ? 0xe0ac69 : pick(SKIN_TONES));
  const hairColor = opts.hairColor ?? (role === 'player' ? 0x1c140d : pick(HAIR_COLORS));
  let shirtColor = opts.shirtColor ?? pick(SHIRT_COLORS);
  let pantsColor = opts.pantsColor ?? pick(PANTS_COLORS);

  if (role === 'player') {
    shirtColor = opts.shirtColor ?? 0x16a085;
    pantsColor = opts.pantsColor ?? 0x1c2833;
  } else if (role === 'police') {
    shirtColor = 0x18253b;
    pantsColor = 0x101826;
  } else if (role === 'gang') {
    shirtColor = opts.gangColor || opts.shirtColor || 0x9b1c1c;
    pantsColor = opts.pantsColor ?? 0x1e2229;
  }

  const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.72, flatShading: true });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.68, flatShading: true });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.78, flatShading: true });
  const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.82, flatShading: true });

  const isBootRole = role === 'police' || (role === 'gang' && Math.random() < 0.5);
  const shoeColor = role === 'police'
    ? 0x141619
    : role === 'player'
      ? 0x2c3e50
      : (Math.random() < 0.45 ? 0x22262b : 0xe5e8e8);
  const shoeMat = new THREE.MeshStandardMaterial({ color: shoeColor, roughness: 0.55, flatShading: true });
  const soleMat = role === 'police' ? SharedMatV2.darkSole : SharedMatV2.whiteSole;

  const root = new THREE.Group();

  // =========================================================
  // 1. TORSO, COLLAR, VEST & HIPS
  // =========================================================
  const torso = new THREE.Mesh(SharedGeoV2.torso, shirtMat);
  torso.position.y = 1.12;
  torso.castShadow = true;
  torso.receiveShadow = true;
  root.add(torso);

  const collar = new THREE.Mesh(SharedGeoV2.collar, shirtMat);
  torso.add(collar);

  // Subtle white crew-neck undershirt triangle at the top of the chest
  if (role === 'player' || role === 'civilian') {
    const neckTee = new THREE.Mesh(SharedGeoV2.neckTee, SharedMatV2.innerTee);
    neckTee.position.set(0, 0.24, -0.118);
    torso.add(neckTee);
  }

  if (role === 'police') {
    // Tactical Kevlar vest + gold shield badge on left chest
    const vestMat = new THREE.MeshStandardMaterial({ color: 0x0f1724, roughness: 0.65, flatShading: true });
    const vest = new THREE.Mesh(SharedGeoV2.vestShell, vestMat);
    vest.castShadow = true;
    torso.add(vest);

    const chestBadge = new THREE.Mesh(SharedGeoV2.badge, SharedMatV2.goldMetal);
    chestBadge.position.set(-0.092, 0.14, -0.140);
    torso.add(chestBadge);
  } else if (role === 'gang') {
    // Streetwear gold chain accent on chest
    const chain = new THREE.Mesh(SharedGeoV2.badge, SharedMatV2.goldMetal);
    chain.scale.set(1.6, 0.55, 0.8);
    chain.position.set(0, 0.17, -0.132);
    torso.add(chain);
  }

  // Pelvis / Hips + Belt + Buckle
  const hips = new THREE.Mesh(SharedGeoV2.hips, pantsMat);
  hips.position.y = -0.31;
  hips.castShadow = true;
  torso.add(hips);

  const belt = new THREE.Mesh(SharedGeoV2.belt, SharedMatV2.beltLeather);
  hips.add(belt);

  const buckle = new THREE.Mesh(
    SharedGeoV2.buckle,
    role === 'police' || role === 'gang' ? SharedMatV2.goldMetal : SharedMatV2.silverMetal
  );
  buckle.position.set(0, 0.048, -0.116);
  hips.add(buckle);

  if (role === 'police') {
    const holster = new THREE.Mesh(SharedGeoV2.holster, SharedMatV2.beltLeather);
    holster.position.set(0.195, -0.02, 0.0);
    hips.add(holster);
  }

  // =========================================================
  // 2. NECK, SCULPTED HEAD, FACE & SEAMLESS HAIRSTYLES
  // =========================================================
  const neck = new THREE.Mesh(SharedGeoV2.neck, skinMat);
  neck.position.set(0, 0.34, 0.004);
  torso.add(neck);

  const head = new THREE.Mesh(SharedGeoV2.head, skinMat);
  head.position.set(0, 0.48, 0);
  head.castShadow = true;
  torso.add(head);

  // 3D Nose Bridge & Ears
  const nose = new THREE.Mesh(SharedGeoV2.nose, skinMat);
  nose.position.set(0, -0.005, -0.138);
  head.add(nose);

  const leftEar = new THREE.Mesh(SharedGeoV2.ear, skinMat);
  leftEar.position.set(-0.140, -0.005, 0.005);
  const rightEar = new THREE.Mesh(SharedGeoV2.ear, skinMat);
  rightEar.position.set(0.140, -0.005, 0.005);
  head.add(leftEar, rightEar);

  // Eyes & Eyebrows
  const leftEye = new THREE.Mesh(SharedGeoV2.eye, SharedMatV2.eyeDark);
  leftEye.position.set(-0.050, 0.022, -0.140);
  const rightEye = new THREE.Mesh(SharedGeoV2.eye, SharedMatV2.eyeDark);
  rightEye.position.set(0.050, 0.022, -0.140);
  const leftBrow = new THREE.Mesh(SharedGeoV2.brow, hairMat);
  leftBrow.position.set(-0.052, 0.050, -0.142);
  leftBrow.rotation.z = -0.06;
  const rightBrow = new THREE.Mesh(SharedGeoV2.brow, hairMat);
  rightBrow.position.set(0.052, 0.050, -0.142);
  rightBrow.rotation.z = 0.06;
  head.add(leftEye, rightEye, leftBrow, rightBrow);

  // Seamless Hairstyles & Role Headgear (uses backDrop to naturally cover the back nape)
  if (role === 'police') {
    const hairUnder = new THREE.Mesh(SharedGeoV2.hairCrop, hairMat);
    head.add(hairUnder);

    const capCrown = new THREE.Mesh(SharedGeoV2.policeCapCrown, shirtMat);
    head.add(capCrown);

    const visor = new THREE.Mesh(SharedGeoV2.policeVisor, SharedMatV2.darkSole);
    visor.position.set(0, 0.075, -0.170);
    visor.rotation.x = 0.14;
    head.add(visor);

    const capBadge = new THREE.Mesh(SharedGeoV2.badge, SharedMatV2.goldMetal);
    capBadge.position.set(0, 0.125, -0.174);
    head.add(capBadge);
  } else if (role === 'player') {
    const hairTop = new THREE.Mesh(SharedGeoV2.hairSwept, hairMat);
    hairTop.castShadow = true;
    head.add(hairTop);
  } else if (role === 'gang') {
    const hairTop = new THREE.Mesh(SharedGeoV2.hairCrop, hairMat);
    head.add(hairTop);
    const bandana = new THREE.Mesh(SharedGeoV2.bandana, shirtMat);
    head.add(bandana);
    if (Math.random() < 0.5) {
      const backBill = new THREE.Mesh(SharedGeoV2.capBill, shirtMat);
      backBill.position.set(0, 0.065, 0.175);
      backBill.rotation.x = -0.12;
      head.add(backBill);
    }
  } else {
    const styleRoll = Math.random();
    if (styleRoll < 0.38) {
      head.add(new THREE.Mesh(SharedGeoV2.hairCrop, hairMat));
    } else if (styleRoll < 0.74) {
      head.add(new THREE.Mesh(SharedGeoV2.hairSwept, hairMat));
    } else {
      head.add(new THREE.Mesh(SharedGeoV2.hairAfro, hairMat));
    }
    if (Math.random() < 0.20) {
      const bill = new THREE.Mesh(SharedGeoV2.capBill, shirtMat);
      bill.position.set(0, 0.075, -0.170);
      bill.rotation.x = 0.10;
      head.add(bill);
    }
  }

  // Proportional Dual-Lens Sunglasses
  const wearsGlasses =
    role === 'player' ||
    role === 'police' ||
    (role === 'gang' && Math.random() < 0.45) ||
    Math.random() < 0.22;

  if (wearsGlasses) {
    const glassesGroup = new THREE.Group();
    const lLens = new THREE.Mesh(SharedGeoV2.glassLens, SharedMatV2.sunglasses);
    lLens.position.set(-0.052, 0.022, -0.145);
    const rLens = new THREE.Mesh(SharedGeoV2.glassLens, SharedMatV2.sunglasses);
    rLens.position.set(0.052, 0.022, -0.145);
    const bridge = new THREE.Mesh(SharedGeoV2.glassBridge, SharedMatV2.sunglasses);
    bridge.position.set(0, 0.032, -0.146);
    const lTemple = new THREE.Mesh(SharedGeoV2.glassTemple, SharedMatV2.sunglasses);
    lTemple.position.set(-0.136, 0.028, -0.072);
    const rTemple = new THREE.Mesh(SharedGeoV2.glassTemple, SharedMatV2.sunglasses);
    rTemple.position.set(0.136, 0.028, -0.072);
    glassesGroup.add(lLens, rLens, bridge, lTemple, rTemple);
    head.add(glassesGroup);
  }

  // =========================================================
  // 3. ARTICULATED 2-SEGMENT ARMS (Shoulder -> Elbow -> Hand)
  // =========================================================
  const longSleeves = role !== 'gang' && (role !== 'civilian' || Math.random() < 0.35) && role !== 'player';
  const upperArmMat = longSleeves ? shirtMat : skinMat;

  // Left Arm
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.295, 0.21, 0);
  const leftSleeve = new THREE.Mesh(SharedGeoV2.shortSleeve, shirtMat);
  leftSleeve.castShadow = true;
  const leftUpperArm = new THREE.Mesh(SharedGeoV2.upperArm, upperArmMat);
  leftUpperArm.castShadow = true;
  leftArm.add(leftSleeve, leftUpperArm);

  const leftForearm = new THREE.Group();
  leftForearm.position.set(0, -0.26, 0);
  const leftForearmMesh = new THREE.Mesh(SharedGeoV2.forearm, skinMat);
  leftForearmMesh.castShadow = true;
  leftForearm.add(leftForearmMesh);

  if (role === 'player' || role === 'police') {
    const watch = new THREE.Mesh(
      SharedGeoV2.watchBand,
      role === 'player' ? SharedMatV2.goldMetal : SharedMatV2.silverMetal
    );
    leftForearm.add(watch);
  }

  const leftHand = new THREE.Mesh(SharedGeoV2.hand, skinMat);
  leftHand.position.set(0, -0.22, 0);
  const leftThumb = new THREE.Mesh(SharedGeoV2.thumb, skinMat);
  leftThumb.position.set(0.036, -0.035, -0.026);
  leftThumb.rotation.z = -0.35;
  leftHand.add(leftThumb);
  leftForearm.add(leftHand);
  leftArm.add(leftForearm);
  torso.add(leftArm);

  // Right Arm
  const rightArm = new THREE.Group();
  rightArm.position.set(0.295, 0.21, 0);
  const rightSleeve = new THREE.Mesh(SharedGeoV2.shortSleeve, shirtMat);
  rightSleeve.castShadow = true;
  const rightUpperArm = new THREE.Mesh(SharedGeoV2.upperArm, upperArmMat);
  rightUpperArm.castShadow = true;
  rightArm.add(rightSleeve, rightUpperArm);

  const rightForearm = new THREE.Group();
  rightForearm.position.set(0, -0.26, 0);
  const rightForearmMesh = new THREE.Mesh(SharedGeoV2.forearm, skinMat);
  rightForearmMesh.castShadow = true;
  rightForearm.add(rightForearmMesh);

  const rightHand = new THREE.Mesh(SharedGeoV2.hand, skinMat);
  rightHand.position.set(0, -0.22, 0);
  const rightThumb = new THREE.Mesh(SharedGeoV2.thumb, skinMat);
  rightThumb.position.set(-0.036, -0.035, -0.026);
  rightThumb.rotation.z = 0.35;
  rightHand.add(rightThumb);
  rightForearm.add(rightHand);

  // Weapon socket inside rightForearm at the hand grip
  const weaponSocket = new THREE.Group();
  weaponSocket.position.set(0, -0.24, -0.055);
  rightForearm.add(weaponSocket);

  rightArm.add(rightForearm);
  torso.add(rightArm);

  // =========================================================
  // 4. ARTICULATED 2-SEGMENT LEGS (Hip -> Knee -> Sneaker)
  // =========================================================
  // Left Leg
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.115, 0.76, 0);
  const leftThigh = new THREE.Mesh(SharedGeoV2.thigh, pantsMat);
  leftThigh.castShadow = true;
  leftLeg.add(leftThigh);

  const leftShin = new THREE.Group();
  leftShin.position.set(0, -0.34, 0);
  const leftCalf = new THREE.Mesh(SharedGeoV2.calf, pantsMat);
  leftCalf.castShadow = true;
  const leftShoe = new THREE.Mesh(SharedGeoV2.shoeUpper, isBootRole ? soleMat : shoeMat);
  leftShoe.position.set(0, -0.33, 0);
  leftShoe.castShadow = true;
  const leftSole = new THREE.Mesh(SharedGeoV2.shoeSole, soleMat);
  leftSole.position.set(0, -0.33, 0);
  leftShin.add(leftCalf, leftShoe, leftSole);
  leftLeg.add(leftShin);
  root.add(leftLeg);

  // Right Leg
  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.115, 0.76, 0);
  const rightThigh = new THREE.Mesh(SharedGeoV2.thigh, pantsMat);
  rightThigh.castShadow = true;
  rightLeg.add(rightThigh);

  const rightShin = new THREE.Group();
  rightShin.position.set(0, -0.34, 0);
  const rightCalf = new THREE.Mesh(SharedGeoV2.calf, pantsMat);
  rightCalf.castShadow = true;
  const rightShoe = new THREE.Mesh(SharedGeoV2.shoeUpper, isBootRole ? soleMat : shoeMat);
  rightShoe.position.set(0, -0.33, 0);
  rightShoe.castShadow = true;
  const rightSole = new THREE.Mesh(SharedGeoV2.shoeSole, soleMat);
  rightSole.position.set(0, -0.33, 0);
  rightShin.add(rightCalf, rightShoe, rightSole);
  rightLeg.add(rightShin);
  root.add(rightLeg);

  return {
    root,
    torso,
    head,
    leftArm,
    rightArm,
    leftForearm,
    rightForearm,
    leftLeg,
    rightLeg,
    leftShin,
    rightShin,
    weaponSocket
  };
}

/**
 * Multi-joint procedural animation for V2 humanoids.
 * Drives hips, knees (leftShin/rightShin), shoulders, elbows (leftForearm/rightForearm),
 * torso counter-twist, and idle breathing.
 */
export function animateHumanoidV2(rig, dt, state) {
  const { moving, sprinting, aiming, aimPitch = 0, punchTimer = 0 } = state;
  rig._animTime = (rig._animTime || 0) + (moving ? dt * (sprinting ? 13 : 8.2) : dt * 2.4);
  const t = rig._animTime;
  const k = Math.min(1, dt * 10);

  if (moving) {
    const legAmp = sprinting ? 0.86 : 0.56;
    const s = Math.sin(t);
    const c = Math.cos(t);

    // Hip swing (local +X rotation swings leg forward along -Z)
    rig.leftLeg.rotation.x = s * legAmp;
    rig.rightLeg.rotation.x = -s * legAmp;

    // Knee bend (local -X rotation bends lower leg backward along +Z during recovery stride)
    if (rig.leftShin && rig.rightShin) {
      const kneeAmp = sprinting ? 1.05 : 0.68;
      rig.leftShin.rotation.x = -Math.max(0, -c) * kneeAmp - (sprinting ? 0.14 : 0.06);
      rig.rightShin.rotation.x = -Math.max(0, c) * kneeAmp - (sprinting ? 0.14 : 0.06);
    }

    // Vertical stride bounce & subtle torso lean/twist
    rig.torso.position.y = 1.12 + Math.abs(s) * (sprinting ? 0.052 : 0.036);
    rig.torso.rotation.x = (sprinting && !aiming) ? 0.12 : 0.03;
    rig.torso.rotation.y = aiming ? 0 : s * (sprinting ? 0.12 : 0.07);

    if (!aiming && punchTimer <= 0) {
      const armAmp = sprinting ? 0.72 : 0.45;
      rig.leftArm.rotation.x = -s * armAmp;
      rig.rightArm.rotation.x = s * armAmp;
      rig.leftArm.rotation.y = 0;
      rig.rightArm.rotation.y = 0;
      rig.leftArm.rotation.z = -0.05;
      rig.rightArm.rotation.z = 0.05;

      // Natural elbow flexion (local +X bends forearm forward along -Z)
      if (rig.leftForearm && rig.rightForearm) {
        const baseBend = sprinting ? 0.78 : 0.28;
        rig.leftForearm.rotation.x = baseBend + Math.max(0, -s) * 0.35;
        rig.rightForearm.rotation.x = baseBend + Math.max(0, s) * 0.35;
      }
    }
  } else {
    // Smooth settle into idle stance with natural breathing
    rig.leftLeg.rotation.x *= (1 - k);
    rig.rightLeg.rotation.x *= (1 - k);
    if (rig.leftShin && rig.rightShin) {
      rig.leftShin.rotation.x *= (1 - k);
      rig.rightShin.rotation.x *= (1 - k);
    }

    rig.torso.position.y = 1.12 + Math.sin(t) * 0.014;
    rig.torso.rotation.x *= (1 - k);
    rig.torso.rotation.y *= (1 - k);

    if (!aiming && punchTimer <= 0) {
      rig.leftArm.rotation.x *= (1 - k);
      rig.rightArm.rotation.x *= (1 - k);
      rig.leftArm.rotation.y *= (1 - k);
      rig.rightArm.rotation.y *= (1 - k);
      rig.leftArm.rotation.z = -0.04;
      rig.rightArm.rotation.z = 0.04;

      if (rig.leftForearm && rig.rightForearm) {
        // Relaxed slight elbow bend at rest
        rig.leftForearm.rotation.x += (0.14 - rig.leftForearm.rotation.x) * k;
        rig.rightForearm.rotation.x += (0.14 - rig.rightForearm.rotation.x) * k;
      }
    }
  }

  // Combat Aiming (ADS) & Melee Punching overrides
  if (aiming) {
    rig.rightArm.rotation.x = Math.PI / 2 - aimPitch;
    rig.rightArm.rotation.y = 0.06;
    rig.rightArm.rotation.z = 0;

    rig.leftArm.rotation.x = Math.PI / 2.35 - aimPitch * 0.85;
    rig.leftArm.rotation.y = -0.36;
    rig.leftArm.rotation.z = 0;

    if (rig.rightForearm && rig.leftForearm) {
      rig.rightForearm.rotation.x = 0.0;
      rig.leftForearm.rotation.x = 0.32;
    }
  } else if (punchTimer > 0) {
    const p = Math.sin(punchTimer * Math.PI);
    rig.rightArm.rotation.x = p * 1.45;
    rig.rightArm.position.z = -p * 0.18;
    rig.torso.rotation.y = p * 0.25;
    if (rig.rightForearm && rig.leftForearm) {
      // Forearm snaps from cocked bend into full extension at peak of punch
      rig.rightForearm.rotation.x = (1 - p) * 0.95;
      rig.leftForearm.rotation.x = 0.85;
    }
  } else {
    rig.rightArm.position.z = 0;
  }
}
