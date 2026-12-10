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
const FEMALE_HAIR_COLORS = [
  0xf5deb3, // platinum blonde
  0xe6be5a, // honey blonde
  0xb8860b, // caramel / golden brown
  0x5c3317, // rich chestnut brown
  0x2b1d14, // dark chocolate
  0x18120e, // espresso black
  0x8b3a2b, // auburn red
  0x3e2319  // deep mahogany
];
const CLUB_HAIR_COLORS = [
  0xd63384, // vibrant magenta
  0x20c997, // turquoise pop
  0x8e44ad, // electric purple
  0xf06292  // pastel rose pink
];
const SHIRT_COLORS = [0x2e86c1, 0xe74c3c, 0x27ae60, 0xf39c12, 0x8e44ad, 0x16a085, 0xf0f3f4, 0xd35400, 0x2980b9];
const PANTS_COLORS = [0x1f2a38, 0x2c3e50, 0x4a3b2c, 0x34495e, 0x222222, 0x5d6d7e];
const DRESS_COLORS = [0xf06292, 0x4dd0e1, 0xffb74d, 0xba68c8, 0x81c784, 0xff8a65, 0xf8bbd0, 0xffffff, 0x212121];
const BIKINI_COLORS = [0xff1744, 0x00e5ff, 0xffea00, 0xf50057, 0x76ff03, 0xd500f9, 0xff6d00, 0xffffff, 0x2979ff];
const NIGHT_OUTFIT_COLORS = [0x181818, 0x9b111e, 0x4a148c, 0xc2185b, 0x0d47a1, 0xd4af37, 0x263238];
const LIPSTICK_COLORS = [0xd63031, 0xe84393, 0xff7675, 0xc0392b, 0x881122];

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

  // Female Sculpted Torso (tapered waist, bust contour, narrower shoulders)
  SharedGeoV2.femaleTorso = createLoftedOctagon([
    { y: -0.26, rx: 0.154, rz: 0.098, zOffset: 0.002, chamfer: 0.76 },
    { y: -0.10, rx: 0.144, rz: 0.092, zOffset: 0.0, chamfer: 0.76 },
    { y: 0.06, rx: 0.198, rz: 0.136, zOffset: -0.016, chamfer: 0.74 },
    { y: 0.18, rx: 0.206, rz: 0.140, zOffset: -0.014, chamfer: 0.73 },
    { y: 0.25, rx: 0.168, rz: 0.102, zOffset: -0.004, chamfer: 0.75 },
    { y: 0.29, rx: 0.094, rz: 0.076, zOffset: 0.002, chamfer: 0.76 }
  ]);

  // Female Crop Top (covers chest/bust, leaves lower midriff bare)
  SharedGeoV2.cropTop = createLoftedOctagon([
    { y: -0.02, rx: 0.152, rz: 0.102, zOffset: -0.004, chamfer: 0.75 },
    { y: 0.07, rx: 0.202, rz: 0.140, zOffset: -0.016, chamfer: 0.74 },
    { y: 0.19, rx: 0.210, rz: 0.144, zOffset: -0.014, chamfer: 0.73 },
    { y: 0.26, rx: 0.170, rz: 0.104, zOffset: -0.004, chamfer: 0.75 }
  ]);

  // Bikini Top (fitted cups band over bust)
  SharedGeoV2.bikiniTop = createLoftedOctagon([
    { y: 0.06, rx: 0.202, rz: 0.140, zOffset: -0.016, chamfer: 0.74 },
    { y: 0.19, rx: 0.210, rz: 0.144, zOffset: -0.014, chamfer: 0.73 }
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
  SharedGeoV2.suitTie = new THREE.BoxGeometry(0.042, 0.25, 0.018);
  SharedGeoV2.briefcaseBody = new THREE.BoxGeometry(0.095, 0.28, 0.38);
  SharedGeoV2.briefcaseHandle = new THREE.BoxGeometry(0.032, 0.055, 0.12);
  SharedGeoV2.briefcaseLatch = new THREE.BoxGeometry(0.102, 0.032, 0.042);

  // 2. Pelvis / Hips & Belt
  SharedGeoV2.hips = createLoftedOctagon([
    { y: -0.14, rx: 0.172, rz: 0.100, zOffset: 0.002, chamfer: 0.75 },
    { y: -0.04, rx: 0.192, rz: 0.114, zOffset: 0.002, chamfer: 0.76 },
    { y: 0.06, rx: 0.186, rz: 0.110, zOffset: 0.002, chamfer: 0.76 }
  ]);
  SharedGeoV2.femaleHips = createLoftedOctagon([
    { y: -0.14, rx: 0.180, rz: 0.108, zOffset: 0.002, chamfer: 0.75 },
    { y: -0.04, rx: 0.206, rz: 0.125, zOffset: 0.002, chamfer: 0.76 },
    { y: 0.06, rx: 0.195, rz: 0.116, zOffset: 0.002, chamfer: 0.76 }
  ]);
  // Bikini briefs & Skirts
  SharedGeoV2.bikiniBottom = createLoftedOctagon([
    { y: -0.12, rx: 0.178, rz: 0.106, zOffset: 0.002, chamfer: 0.75 },
    { y: -0.03, rx: 0.206, rz: 0.125, zOffset: 0.002, chamfer: 0.76 },
    { y: 0.05, rx: 0.196, rz: 0.118, zOffset: 0.002, chamfer: 0.76 }
  ]);
  SharedGeoV2.skirtFlared = createLoftedOctagon([
    { y: -0.42, rx: 0.310, rz: 0.220, zOffset: 0.0, chamfer: 0.76 },
    { y: -0.22, rx: 0.252, rz: 0.165, zOffset: 0.0, chamfer: 0.76 },
    { y: 0.05, rx: 0.198, rz: 0.120, zOffset: 0.002, chamfer: 0.76 }
  ]);
  SharedGeoV2.skirtPencil = createLoftedOctagon([
    { y: -0.38, rx: 0.202, rz: 0.124, zOffset: 0.0, chamfer: 0.76 },
    { y: -0.16, rx: 0.210, rz: 0.130, zOffset: 0.002, chamfer: 0.76 },
    { y: 0.05, rx: 0.198, rz: 0.120, zOffset: 0.002, chamfer: 0.76 }
  ]);
  SharedGeoV2.microSkirt = createLoftedOctagon([
    { y: -0.16, rx: 0.214, rz: 0.132, zOffset: 0.002, chamfer: 0.76 },
    { y: -0.04, rx: 0.210, rz: 0.128, zOffset: 0.002, chamfer: 0.76 },
    { y: 0.05, rx: 0.196, rz: 0.118, zOffset: 0.002, chamfer: 0.76 }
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
  SharedGeoV2.femaleNeck = createLoftedOctagon([
    { y: -0.06, rx: 0.058, rz: 0.058, zOffset: 0.004, chamfer: 0.78 },
    { y: 0.06, rx: 0.054, rz: 0.054, zOffset: 0.002, chamfer: 0.78 }
  ]);
  SharedGeoV2.choker = createLoftedOctagon([
    { y: -0.015, rx: 0.062, rz: 0.062, zOffset: 0.003, chamfer: 0.78 },
    { y: 0.015, rx: 0.060, rz: 0.060, zOffset: 0.003, chamfer: 0.78 }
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
  SharedGeoV2.lips = new THREE.BoxGeometry(0.046, 0.018, 0.020);
  SharedGeoV2.hoopEarring = new THREE.TorusGeometry(0.035, 0.006, 5, 12);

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

  // Female Hairstyles (Clean hairline at y = 0.072 leaves face, eyes & lips 100% open!)
  SharedGeoV2.femaleHairBase = createLoftedOctagon([
    { y: 0.072, rx: 0.142, rz: 0.148, zOffset: 0.006, chamfer: 0.76, backDrop: 0.145 },
    { y: 0.125, rx: 0.144, rz: 0.152, zOffset: 0.004, chamfer: 0.76, backDrop: 0.070 },
    { y: 0.170, rx: 0.122, rz: 0.136, zOffset: 0.001, chamfer: 0.77, backDrop: 0.020 },
    { y: 0.192, rx: 0.072, rz: 0.086, zOffset: 0.001, chamfer: 0.78, backDrop: 0.0 }
  ]);

  // Style D: Long flowing hair (back cascade down upper back + face-framing side tresses)
  SharedGeoV2.hairLongBack = createLoftedOctagon([
    { y: -0.28, rx: 0.165, rz: 0.055, zOffset: 0.115, chamfer: 0.78 },
    { y: -0.16, rx: 0.160, rz: 0.058, zOffset: 0.110, chamfer: 0.78 },
    { y: -0.04, rx: 0.154, rz: 0.062, zOffset: 0.100, chamfer: 0.78 },
    { y: 0.08,  rx: 0.145, rz: 0.065, zOffset: 0.085, chamfer: 0.78 }
  ]);
  SharedGeoV2.hairSideLock = createLoftedOctagon([
    { y: -0.18, rx: 0.022, rz: 0.032, zOffset: -0.020, chamfer: 0.74 },
    { y: -0.06, rx: 0.026, rz: 0.038, zOffset: -0.015, chamfer: 0.74 },
    { y: 0.06,  rx: 0.028, rz: 0.042, zOffset: -0.008, chamfer: 0.74 }
  ]);

  // Style E: High Ponytail (hair tie + swinging ponytail tail behind head)
  SharedGeoV2.hairTie = new THREE.TorusGeometry(0.028, 0.008, 5, 12);
  SharedGeoV2.ponytailTail = createLoftedOctagon([
    { y: -0.22, rx: 0.034, rz: 0.034, zOffset: 0.190, chamfer: 0.74 },
    { y: -0.06, rx: 0.048, rz: 0.048, zOffset: 0.200, chamfer: 0.74 },
    { y: 0.07,  rx: 0.054, rz: 0.054, zOffset: 0.180, chamfer: 0.75 },
    { y: 0.15,  rx: 0.038, rz: 0.038, zOffset: 0.145, chamfer: 0.75 },
    { y: 0.18,  rx: 0.026, rz: 0.026, zOffset: 0.125, chamfer: 0.75 }
  ]);

  // Style F: Chin-length stylish bob cut (curved back nape + jaw-framing locks)
  SharedGeoV2.hairBobBack = createLoftedOctagon([
    { y: -0.06, rx: 0.158, rz: 0.060, zOffset: 0.095, chamfer: 0.78 },
    { y: 0.02,  rx: 0.152, rz: 0.064, zOffset: 0.088, chamfer: 0.78 },
    { y: 0.08,  rx: 0.145, rz: 0.065, zOffset: 0.085, chamfer: 0.78 }
  ]);
  SharedGeoV2.hairBobLock = createLoftedOctagon([
    { y: -0.06, rx: 0.024, rz: 0.035, zOffset: -0.015, chamfer: 0.74 },
    { y: 0.02,  rx: 0.026, rz: 0.038, zOffset: -0.010, chamfer: 0.74 },
    { y: 0.07,  rx: 0.028, rz: 0.042, zOffset: -0.005, chamfer: 0.74 }
  ]);

  // Style G: Twin club buns
  SharedGeoV2.hairBun = new THREE.SphereGeometry(0.062, 7, 6);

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
  SharedGeoV2.femaleUpperArm = createLoftedOctagon([
    { y: -0.27, rx: 0.048, rz: 0.048, chamfer: 0.76 },
    { y: -0.14, rx: 0.054, rz: 0.054, chamfer: 0.76 },
    { y: 0.03, rx: 0.056, rz: 0.056, chamfer: 0.76 }
  ]);
  // Forearm (pivot at elbow y = 0, wrist at y = -0.22; overlaps elbow to prevent joint gap)
  SharedGeoV2.forearm = createLoftedOctagon([
    { y: -0.22, rx: 0.044, rz: 0.046, chamfer: 0.76 },
    { y: -0.08, rx: 0.057, rz: 0.057, chamfer: 0.76 },
    { y: 0.03, rx: 0.054, rz: 0.054, chamfer: 0.76 }
  ]);
  SharedGeoV2.femaleForearm = createLoftedOctagon([
    { y: -0.22, rx: 0.038, rz: 0.040, chamfer: 0.76 },
    { y: -0.08, rx: 0.048, rz: 0.048, chamfer: 0.76 },
    { y: 0.03, rx: 0.046, rz: 0.046, chamfer: 0.76 }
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
  SharedGeoV2.femaleThigh = createLoftedOctagon([
    { y: -0.35, rx: 0.064, rz: 0.066, chamfer: 0.76 },
    { y: -0.16, rx: 0.078, rz: 0.080, chamfer: 0.76 },
    { y: 0.03, rx: 0.082, rz: 0.084, chamfer: 0.76 }
  ]);
  // Shin / Lower trouser leg (pivot at knee y = 0, ankle at y = -0.33; overlaps knee by +0.03)
  SharedGeoV2.calf = createLoftedOctagon([
    { y: -0.33, rx: 0.058, rz: 0.062, chamfer: 0.76 },
    { y: -0.13, rx: 0.071, rz: 0.074, chamfer: 0.76 },
    { y: 0.035, rx: 0.069, rz: 0.071, chamfer: 0.76 }
  ]);
  SharedGeoV2.femaleCalf = createLoftedOctagon([
    { y: -0.33, rx: 0.050, rz: 0.054, chamfer: 0.76 },
    { y: -0.13, rx: 0.062, rz: 0.064, chamfer: 0.76 },
    { y: 0.035, rx: 0.060, rz: 0.062, chamfer: 0.76 }
  ]);
  // Nightlife thigh-high boots (covers shin and over the knee)
  SharedGeoV2.femaleBootCalf = createLoftedOctagon([
    { y: -0.33, rx: 0.055, rz: 0.058, chamfer: 0.76 },
    { y: -0.13, rx: 0.066, rz: 0.068, chamfer: 0.76 },
    { y: 0.08, rx: 0.074, rz: 0.076, chamfer: 0.76 }
  ]);
  // Stiletto Heel
  SharedGeoV2.stilettoHeel = new THREE.BoxGeometry(0.024, 0.065, 0.024);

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
  SharedMatV2.choker = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.45, flatShading: true });
  SharedMatV2.bootLeather = new THREE.MeshStandardMaterial({ color: 0x0f0f12, roughness: 0.3, metalness: 0.3, flatShading: true });
  SharedMatV2.briefcaseLeather = new THREE.MeshStandardMaterial({ color: 0x2c1b12, roughness: 0.42, metalness: 0.15, flatShading: true });
  SharedMatV2.tieRed = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.48, flatShading: true });
  SharedMatV2.tieGold = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.42, metalness: 0.25, flatShading: true });
  SharedMatV2.tieNavy = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.48, flatShading: true });
  SharedMatV2.tieBlack = new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.50, flatShading: true });
}

export function createHumanoidV2(opts = {}) {
  ensureGeoV2();
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const role = opts.role || 'civilian'; // 'player' | 'civilian' | 'police' | 'gang'

  const explicitFemale =
    opts.gender === 'female' ||
    opts.outfit === 'bikini' ||
    opts.outfit === 'night_hooker' ||
    opts.outfit === 'sundress' ||
    opts.outfit === 'crop_shorts' ||
    opts.outfit === 'office_skirt';
  const explicitMale = opts.gender === 'male';
  const isFemale = explicitFemale ? true : (explicitMale ? false : (role === 'civilian' ? Math.random() < 0.50 : false));

  let outfit = opts.outfit;
  if (!outfit && isFemale) {
    outfit = pick(['sundress', 'crop_shorts', 'office_skirt']);
  }

  const skinColor = opts.skinColor ?? (role === 'player' ? 0xe0ac69 : pick(SKIN_TONES));
  const hairColor = opts.hairColor ?? (
    isFemale
      ? (outfit === 'night_hooker' && Math.random() < 0.40 ? pick(CLUB_HAIR_COLORS) : (Math.random() < 0.10 ? pick(CLUB_HAIR_COLORS) : pick(FEMALE_HAIR_COLORS)))
      : (role === 'player' ? 0x1c140d : pick(HAIR_COLORS))
  );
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
  } else if (role === 'businessman') {
    const suitTone = opts.shirtColor ?? pick([0x1b263b, 0x22262e, 0x1f2937, 0x2d3748, 0x1e293b]);
    shirtColor = suitTone;
    pantsColor = suitTone;
  } else if (role === 'bodyguard') {
    shirtColor = 0x111318;
    pantsColor = 0x0d0f14;
  }

  const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.72, flatShading: true });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.68, flatShading: true });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.78, flatShading: true });
  const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.82, flatShading: true });

  // Female Outfit Materials
  let dressMat = null, bikiniMat = null, nightMat = null, cropMat = null, skirtMat = null;
  if (isFemale) {
    if (outfit === 'sundress') {
      const dressColor = opts.dressColor ?? pick(DRESS_COLORS);
      dressMat = new THREE.MeshStandardMaterial({ color: dressColor, roughness: 0.65, flatShading: true });
    } else if (outfit === 'bikini') {
      const bikiniColor = opts.bikiniColor ?? pick(BIKINI_COLORS);
      bikiniMat = new THREE.MeshStandardMaterial({ color: bikiniColor, roughness: 0.55, flatShading: true });
    } else if (outfit === 'night_hooker') {
      const nightColor = opts.outfitColor ?? pick(NIGHT_OUTFIT_COLORS);
      nightMat = new THREE.MeshStandardMaterial({ color: nightColor, roughness: 0.32, metalness: 0.28, flatShading: true });
    } else if (outfit === 'crop_shorts') {
      cropMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.68, flatShading: true });
      pantsMat.color.setHex(opts.pantsColor ?? pick([0x2c3e50, 0x1a252f, 0x34495e, 0x5d6d7e, 0xf0f3f4]));
    } else if (outfit === 'office_skirt') {
      shirtMat.color.setHex(opts.shirtColor ?? pick([0xf0f3f4, 0x2980b9, 0xe74c3c, 0xdfe6e9, 0x16a085]));
      const skirtColor = opts.pantsColor ?? pick([0x1b2631, 0x212f3d, 0x2c3e50, 0x17202a]);
      skirtMat = new THREE.MeshStandardMaterial({ color: skirtColor, roughness: 0.75, flatShading: true });
    }
  }

  const isSuitRole = role === 'businessman' || role === 'bodyguard';
  const isBootRole = role === 'police' || isSuitRole || (role === 'gang' && Math.random() < 0.5) || (isFemale && outfit === 'night_hooker');
  const shoeColor = role === 'police' || isSuitRole || (isFemale && outfit === 'night_hooker')
    ? 0x141619
    : role === 'player'
      ? 0x2c3e50
      : (Math.random() < 0.45 ? 0x22262b : 0xe5e8e8);
  const shoeMat = new THREE.MeshStandardMaterial({ color: shoeColor, roughness: 0.55, flatShading: true });
  const soleMat = (role === 'police' || isSuitRole || (isFemale && outfit === 'night_hooker')) ? SharedMatV2.darkSole : SharedMatV2.whiteSole;

  const root = new THREE.Group();

  // =========================================================
  // 1. TORSO, COLLAR, VEST & HIPS
  // =========================================================
  let torsoMeshMat = shirtMat;
  let torsoGeo = SharedGeoV2.torso;

  if (isFemale) {
    torsoGeo = SharedGeoV2.femaleTorso;
    if (outfit === 'sundress') torsoMeshMat = dressMat;
    else if (outfit === 'bikini' || outfit === 'crop_shorts') torsoMeshMat = skinMat;
    else if (outfit === 'night_hooker') torsoMeshMat = nightMat;
  }

  const torso = new THREE.Mesh(torsoGeo, torsoMeshMat);
  torso.position.y = 1.12;
  torso.castShadow = true;
  torso.receiveShadow = true;
  root.add(torso);

  if (!isFemale) {
    const collar = new THREE.Mesh(SharedGeoV2.collar, shirtMat);
    torso.add(collar);

    if (role === 'player' || role === 'civilian' || isSuitRole) {
      const neckTee = new THREE.Mesh(SharedGeoV2.neckTee, SharedMatV2.innerTee);
      neckTee.position.set(0, 0.24, -0.118);
      torso.add(neckTee);
    }

    if (isSuitRole) {
      const tieMat = role === 'bodyguard'
        ? SharedMatV2.tieBlack
        : pick([SharedMatV2.tieRed, SharedMatV2.tieGold, SharedMatV2.tieNavy]);
      const tie = new THREE.Mesh(SharedGeoV2.suitTie, tieMat);
      tie.position.set(0, 0.11, -0.132);
      torso.add(tie);
    }

    if (role === 'police') {
      const vestMat = new THREE.MeshStandardMaterial({ color: 0x0f1724, roughness: 0.65, flatShading: true });
      const vest = new THREE.Mesh(SharedGeoV2.vestShell, vestMat);
      vest.castShadow = true;
      torso.add(vest);

      const chestBadge = new THREE.Mesh(SharedGeoV2.badge, SharedMatV2.goldMetal);
      chestBadge.position.set(-0.092, 0.14, -0.140);
      torso.add(chestBadge);
    } else if (role === 'gang') {
      const chain = new THREE.Mesh(SharedGeoV2.badge, SharedMatV2.goldMetal);
      chain.scale.set(1.6, 0.55, 0.8);
      chain.position.set(0, 0.17, -0.132);
      torso.add(chain);
    }
  } else {
    // Female Torso Details
    if (outfit === 'sundress') {
      const collar = new THREE.Mesh(SharedGeoV2.collar, dressMat);
      torso.add(collar);
    } else if (outfit === 'office_skirt') {
      const collar = new THREE.Mesh(SharedGeoV2.collar, shirtMat);
      torso.add(collar);
    } else if (outfit === 'bikini') {
      const bTop = new THREE.Mesh(SharedGeoV2.bikiniTop, bikiniMat);
      bTop.castShadow = true;
      torso.add(bTop);
    } else if (outfit === 'crop_shorts') {
      const cTop = new THREE.Mesh(SharedGeoV2.cropTop, cropMat);
      cTop.castShadow = true;
      torso.add(cTop);
    }
  }

  // Pelvis / Hips & Belts / Skirts
  let hipsGeo = isFemale ? SharedGeoV2.femaleHips : SharedGeoV2.hips;
  let hipsMat = pantsMat;
  if (isFemale) {
    if (outfit === 'sundress' || outfit === 'bikini' || outfit === 'night_hooker') {
      hipsMat = skinMat;
    } else if (outfit === 'office_skirt') {
      hipsMat = skirtMat;
    }
  }

  const hips = new THREE.Mesh(hipsGeo, hipsMat);
  hips.position.y = -0.31;
  hips.castShadow = true;
  torso.add(hips);

  if (!isFemale) {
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
  } else {
    // Female Hips / Skirt Addons
    if (outfit === 'sundress') {
      const skirt = new THREE.Mesh(SharedGeoV2.skirtFlared, dressMat);
      skirt.castShadow = true;
      hips.add(skirt);
    } else if (outfit === 'office_skirt') {
      const skirt = new THREE.Mesh(SharedGeoV2.skirtPencil, skirtMat);
      skirt.castShadow = true;
      hips.add(skirt);
    } else if (outfit === 'night_hooker') {
      const skirt = new THREE.Mesh(SharedGeoV2.microSkirt, nightMat);
      skirt.castShadow = true;
      hips.add(skirt);
    } else if (outfit === 'bikini') {
      const bBot = new THREE.Mesh(SharedGeoV2.bikiniBottom, bikiniMat);
      bBot.castShadow = true;
      hips.add(bBot);
    } else if (outfit === 'crop_shorts') {
      const belt = new THREE.Mesh(SharedGeoV2.belt, SharedMatV2.beltLeather);
      hips.add(belt);
      const buckle = new THREE.Mesh(SharedGeoV2.buckle, SharedMatV2.silverMetal);
      buckle.position.set(0, 0.048, -0.116);
      hips.add(buckle);
    }
  }

  // =========================================================
  // 2. NECK, SCULPTED HEAD, FACE & SEAMLESS HAIRSTYLES
  // =========================================================
  const neckGeo = isFemale ? SharedGeoV2.femaleNeck : SharedGeoV2.neck;
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.set(0, 0.34, 0.004);
  torso.add(neck);

  if (isFemale && outfit === 'night_hooker') {
    const choker = new THREE.Mesh(SharedGeoV2.choker, SharedMatV2.choker);
    choker.position.set(0, 0.00, 0.0);
    neck.add(choker);
  }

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

  // Female Lips & Makeup
  if (isFemale) {
    const lipColor = outfit === 'night_hooker' ? 0xd63031 : pick(LIPSTICK_COLORS);
    const lipMat = new THREE.MeshStandardMaterial({ color: lipColor, roughness: 0.45, flatShading: true });
    const lips = new THREE.Mesh(SharedGeoV2.lips, lipMat);
    lips.position.set(0, -0.058, -0.142);
    head.add(lips);

    // Hoop Earrings (always on hookers, 75% on other females)
    if (outfit === 'night_hooker' || Math.random() < 0.75) {
      const earringMat = outfit === 'night_hooker' || Math.random() < 0.5 ? SharedMatV2.goldMetal : SharedMatV2.silverMetal;
      const lEarring = new THREE.Mesh(SharedGeoV2.hoopEarring, earringMat);
      lEarring.position.set(-0.144, -0.038, 0.005);
      lEarring.rotation.y = Math.PI / 2;
      const rEarring = new THREE.Mesh(SharedGeoV2.hoopEarring, earringMat);
      rEarring.position.set(0.144, -0.038, 0.005);
      rEarring.rotation.y = Math.PI / 2;
      head.add(lEarring, rEarring);
    }
  }

  // Hairstyles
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
  } else if (isFemale) {
    // All female styles share the clean crown base (leaves face & forehead 100% open!)
    const hairBase = new THREE.Mesh(SharedGeoV2.femaleHairBase, hairMat);
    hairBase.castShadow = true;
    head.add(hairBase);

    // Style variations: Long Flowing, High Ponytail, Bob Cut, or Twin Club Buns
    const fRoll = Math.random();
    if (fRoll < 0.45) {
      // Style 1: Long flowing hair (back cascade down shoulders + face-framing side tresses)
      const backMane = new THREE.Mesh(SharedGeoV2.hairLongBack, hairMat);
      backMane.castShadow = true;
      const lLock = new THREE.Mesh(SharedGeoV2.hairSideLock, hairMat);
      lLock.position.set(-0.136, 0, 0);
      lLock.castShadow = true;
      const rLock = new THREE.Mesh(SharedGeoV2.hairSideLock, hairMat);
      rLock.position.set(0.136, 0, 0);
      rLock.castShadow = true;
      head.add(backMane, lLock, rLock);
    } else if (fRoll < 0.72) {
      // Style 2: High Ponytail (scrunchie at crown + perky ponytail tail behind head)
      const scrunchie = new THREE.Mesh(SharedGeoV2.hairTie, SharedMatV2.goldMetal);
      scrunchie.position.set(0, 0.175, 0.125);
      scrunchie.rotation.x = 0.55;
      const tail = new THREE.Mesh(SharedGeoV2.ponytailTail, hairMat);
      tail.castShadow = true;
      head.add(scrunchie, tail);
    } else if (fRoll < 0.88) {
      // Style 3: Chic Bob Cut (curved nape + jawline framing side locks)
      const bobBack = new THREE.Mesh(SharedGeoV2.hairBobBack, hairMat);
      bobBack.castShadow = true;
      const lBob = new THREE.Mesh(SharedGeoV2.hairBobLock, hairMat);
      lBob.position.set(-0.136, 0, 0);
      lBob.castShadow = true;
      const rBob = new THREE.Mesh(SharedGeoV2.hairBobLock, hairMat);
      rBob.position.set(0.136, 0, 0);
      rBob.castShadow = true;
      head.add(bobBack, lBob, rBob);
    } else {
      // Style 4: Twin High Buns (left & right topknot buns)
      const lBun = new THREE.Mesh(SharedGeoV2.hairBun, hairMat);
      lBun.position.set(-0.105, 0.195, 0.025);
      const rBun = new THREE.Mesh(SharedGeoV2.hairBun, hairMat);
      rBun.position.set(0.105, 0.195, 0.025);
      head.add(lBun, rBun);
    }
  } else {
    // Male Civilian hairstyles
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
    role === 'bodyguard' ||
    (role === 'businessman' && Math.random() < 0.72) ||
    (isFemale && outfit === 'bikini' && Math.random() < 0.70) ||
    (isFemale && outfit === 'night_hooker' && Math.random() < 0.40) ||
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
  const shoulderX = isFemale ? 0.265 : 0.295;
  const upperArmGeo = isFemale ? SharedGeoV2.femaleUpperArm : SharedGeoV2.upperArm;
  const forearmGeo = isFemale ? SharedGeoV2.femaleForearm : SharedGeoV2.forearm;

  const hasSleeve = !isFemale
    ? (isSuitRole || (role !== 'gang' && (role !== 'civilian' || Math.random() < 0.35) && role !== 'player'))
    : (outfit === 'office_skirt' && Math.random() < 0.4);
  const upperArmMat = hasSleeve ? shirtMat : skinMat;
  const forearmMat = isSuitRole ? shirtMat : skinMat;

  // Left Arm
  const leftArm = new THREE.Group();
  leftArm.position.set(-shoulderX, 0.21, 0);
  if (hasSleeve) {
    const leftSleeve = new THREE.Mesh(SharedGeoV2.shortSleeve, shirtMat);
    leftSleeve.castShadow = true;
    leftArm.add(leftSleeve);
  }
  const leftUpperArm = new THREE.Mesh(upperArmGeo, upperArmMat);
  leftUpperArm.castShadow = true;
  leftArm.add(leftUpperArm);

  const leftForearm = new THREE.Group();
  leftForearm.position.set(0, -0.26, 0);
  const leftForearmMesh = new THREE.Mesh(forearmGeo, forearmMat);
  leftForearmMesh.castShadow = true;
  leftForearm.add(leftForearmMesh);

  if (role === 'player' || role === 'police' || isSuitRole || (isFemale && Math.random() < 0.25)) {
    const watch = new THREE.Mesh(
      SharedGeoV2.watchBand,
      (role === 'player' || role === 'businessman' || isFemale) ? SharedMatV2.goldMetal : SharedMatV2.silverMetal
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
  rightArm.position.set(shoulderX, 0.21, 0);
  if (hasSleeve) {
    const rightSleeve = new THREE.Mesh(SharedGeoV2.shortSleeve, shirtMat);
    rightSleeve.castShadow = true;
    rightArm.add(rightSleeve);
  }
  const rightUpperArm = new THREE.Mesh(upperArmGeo, upperArmMat);
  rightUpperArm.castShadow = true;
  rightArm.add(rightUpperArm);

  const rightForearm = new THREE.Group();
  rightForearm.position.set(0, -0.26, 0);
  const rightForearmMesh = new THREE.Mesh(forearmGeo, forearmMat);
  rightForearmMesh.castShadow = true;
  rightForearm.add(rightForearmMesh);

  const rightHand = new THREE.Mesh(SharedGeoV2.hand, skinMat);
  rightHand.position.set(0, -0.22, 0);
  const rightThumb = new THREE.Mesh(SharedGeoV2.thumb, skinMat);
  rightThumb.position.set(-0.036, -0.035, -0.026);
  rightThumb.rotation.z = 0.35;
  rightHand.add(rightThumb);
  rightForearm.add(rightHand);

  // Executive Leather Briefcase for Businessmen
  let briefcaseMesh = null;
  if (role === 'businessman') {
    briefcaseMesh = new THREE.Group();
    const caseBody = new THREE.Mesh(SharedGeoV2.briefcaseBody, SharedMatV2.briefcaseLeather);
    caseBody.castShadow = true;
    caseBody.position.set(0.03, -0.17, 0);
    const caseHandle = new THREE.Mesh(SharedGeoV2.briefcaseHandle, SharedMatV2.beltLeather);
    caseHandle.position.set(0.03, -0.015, 0);
    const latchL = new THREE.Mesh(SharedGeoV2.briefcaseLatch, SharedMatV2.goldMetal);
    latchL.position.set(0.03, -0.05, -0.10);
    const latchR = new THREE.Mesh(SharedGeoV2.briefcaseLatch, SharedMatV2.goldMetal);
    latchR.position.set(0.03, -0.05, 0.10);
    briefcaseMesh.add(caseBody, caseHandle, latchL, latchR);
    briefcaseMesh.position.set(0.02, -0.22, 0);
    rightForearm.add(briefcaseMesh);
  }

  // Weapon socket inside rightForearm at the hand grip
  const weaponSocket = new THREE.Group();
  weaponSocket.position.set(0, -0.24, -0.035);
  weaponSocket.rotation.x = -Math.PI / 2;
  rightForearm.add(weaponSocket);

  rightArm.add(rightForearm);
  torso.add(rightArm);

  // =========================================================
  // 4. ARTICULATED 2-SEGMENT LEGS (Hip -> Knee -> Sneaker)
  // =========================================================
  const hipX = isFemale ? 0.108 : 0.115;
  const thighGeo = isFemale ? SharedGeoV2.femaleThigh : SharedGeoV2.thigh;
  const calfGeo = isFemale
    ? (outfit === 'night_hooker' ? SharedGeoV2.femaleBootCalf : SharedGeoV2.femaleCalf)
    : SharedGeoV2.calf;

  const thighMat = isFemale && (outfit === 'sundress' || outfit === 'bikini' || outfit === 'night_hooker' || outfit === 'crop_shorts')
    ? skinMat
    : pantsMat;
  const calfMat = isFemale && outfit === 'night_hooker'
    ? SharedMatV2.bootLeather
    : (isFemale ? skinMat : pantsMat);

  // Left Leg
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-hipX, 0.76, 0);
  const leftThigh = new THREE.Mesh(thighGeo, thighMat);
  leftThigh.castShadow = true;
  leftLeg.add(leftThigh);

  const leftShin = new THREE.Group();
  leftShin.position.set(0, -0.34, 0);
  const leftCalf = new THREE.Mesh(calfGeo, calfMat);
  leftCalf.castShadow = true;

  const leftShoeMat = (isFemale && outfit === 'night_hooker') ? SharedMatV2.bootLeather : (isBootRole ? soleMat : shoeMat);
  const leftShoe = new THREE.Mesh(SharedGeoV2.shoeUpper, leftShoeMat);
  leftShoe.position.set(0, -0.33, 0);
  leftShoe.castShadow = true;
  const leftSole = new THREE.Mesh(SharedGeoV2.shoeSole, soleMat);
  leftSole.position.set(0, -0.33, 0);
  leftShin.add(leftCalf, leftShoe, leftSole);

  if (isFemale && (outfit === 'night_hooker' || outfit === 'office_skirt')) {
    const heel = new THREE.Mesh(SharedGeoV2.stilettoHeel, leftShoeMat);
    heel.position.set(0, -0.41, 0.06);
    leftShin.add(heel);
  }

  leftLeg.add(leftShin);
  root.add(leftLeg);

  // Right Leg
  const rightLeg = new THREE.Group();
  rightLeg.position.set(hipX, 0.76, 0);
  const rightThigh = new THREE.Mesh(thighGeo, thighMat);
  rightThigh.castShadow = true;
  rightLeg.add(rightThigh);

  const rightShin = new THREE.Group();
  rightShin.position.set(0, -0.34, 0);
  const rightCalf = new THREE.Mesh(calfGeo, calfMat);
  rightCalf.castShadow = true;

  const rightShoeMat = (isFemale && outfit === 'night_hooker') ? SharedMatV2.bootLeather : (isBootRole ? soleMat : shoeMat);
  const rightShoe = new THREE.Mesh(SharedGeoV2.shoeUpper, rightShoeMat);
  rightShoe.position.set(0, -0.33, 0);
  rightShoe.castShadow = true;
  const rightSole = new THREE.Mesh(SharedGeoV2.shoeSole, soleMat);
  rightSole.position.set(0, -0.33, 0);
  rightShin.add(rightCalf, rightShoe, rightSole);

  if (isFemale && (outfit === 'night_hooker' || outfit === 'office_skirt')) {
    const heel = new THREE.Mesh(SharedGeoV2.stilettoHeel, rightShoeMat);
    heel.position.set(0, -0.41, 0.06);
    rightShin.add(heel);
  }

  rightLeg.add(rightShin);
  root.add(rightLeg);

  return {
    root,
    torso,
    hips,
    head,
    leftArm,
    rightArm,
    leftForearm,
    rightForearm,
    leftLeg,
    rightLeg,
    leftShin,
    rightShin,
    weaponSocket,
    briefcaseMesh,
    isFemale,
    gender: isFemale ? 'female' : 'male',
    outfit
  };
}

/**
 * Multi-joint procedural animation for V2 humanoids.
 * Drives hips, knees (leftShin/rightShin), shoulders, elbows (leftForearm/rightForearm),
 * torso counter-twist, and idle breathing.
 */
export function animateHumanoidV2(rig, dt, state) {
  const {
    moving,
    sprinting,
    aiming,
    aimPitch = 0,
    punchTimer = 0,
    sitting = false,
    sunbathing = false,
    sunbathePose = 'SUPINE',
    checkingPhone = false,
    handsUp = false,
    talking = false,
    sassyIdle = false,
    flirting = false,
    waving = false,
    freefalling = false,
    carried = false,
    carryingBody = false,
    kissing = false,
    kissRole = 'initiator',
    kissProgress = 0,
    rejectSlapTimer = 0,
    lookYaw = null,
    lookPitch = null
  } = state;
  rig._animTime = (rig._animTime || 0) + (freefalling ? dt * 16 : (moving ? dt * (sprinting ? 13 : 8.2) : dt * 2.4));
  const t = rig._animTime;
  const k = Math.min(1, dt * 10);

  if (carried) {
    // Inverted-U (horseshoe) Fireman's-Carry drape over carrier's right shoulder:
    // Root is oriented with Euler 'YXZ' (-PI/2, yaw + PI, 0), so in root local space:
    //   +Y_root = BACKWARD behind carrier, -Y_root = FORWARD in front of carrier, -Z_root = STRAIGHT DOWN toward ground.
    const sway = Math.sin(t * 1.15) * (moving ? 0.12 : 0.025);

    // 1. Fold torso SHARPLY DOWNWARD (-Z_root) behind carrier's back:
    //    For a bone extending along +Y_root, negative rotation.x pitches +Y_root toward -Z_root (GROUND).
    const torsoPitch = -1.16 + sway * 0.08;
    const legPitch = 1.38;
    // Keep pelvis/hips (local y = -0.31 inside torso) locked at (0, 0.80, 0) where the legs attach!
    rig.torso.position.set(0, 0.80 + 0.31 * Math.cos(torsoPitch), 0.31 * Math.sin(torsoPitch));
    rig.torso.rotation.set(torsoPitch, 0, sway * 0.15);
    if (rig.hips) {
      // Align hips & attached female skirts (sundress / pencil / micro) 100% with the hanging thighs!
      // Net root pitch of hips = torsoPitch + hips.rotation.x = legPitch (+1.38 rad straight down).
      rig.hips.rotation.set(legPitch - torsoPitch, 0, 0);
    }

    // 2. Head hangs straight down toward ground behind carrier's back
    if (rig.head) {
      rig.head.rotation.set(-0.38 - Math.abs(sway) * 0.2, sway * 0.35, 0.10);
    }

    // 3. Arms hang VERTICALLY STRAIGHT DOWN toward the ground behind carrier's back:
    //    Net root pitch of upper arm (-Y_torso) = torsoPitch + armPitch = +PI/2 (+1.57 rad -> straight down -Z_root)
    const armDownPitch = (Math.PI * 0.5 - torsoPitch); // ~ +2.73 rad
    rig.leftArm.rotation.set(armDownPitch + sway * 0.22, 0.08, -0.10);
    rig.rightArm.rotation.set(armDownPitch - sway * 0.22, -0.08, 0.10);
    if (rig.leftForearm) rig.leftForearm.rotation.set(0.16 + Math.abs(sway) * 0.25, 0, 0);
    if (rig.rightForearm) rig.rightForearm.rotation.set(0.16 + Math.abs(sway) * 0.25, 0, 0);

    // 4. Align thigh sockets directly inside the rotated pelvis/skirt (hips origin at y=0.80, z=0)
    //    and fold thighs & shins SHARPLY DOWNWARD (-Z_root) down carrier's front chest:
    const hipSocketY = 0.80 - 0.05 * Math.cos(legPitch);
    const hipSocketZ = -0.05 * Math.sin(legPitch);
    rig.leftLeg.position.y = hipSocketY;
    rig.leftLeg.position.z = hipSocketZ;
    rig.rightLeg.position.y = hipSocketY;
    rig.rightLeg.position.z = hipSocketZ;
    rig.leftLeg.rotation.set(legPitch + sway * 0.16, 0, -0.05);
    rig.rightLeg.rotation.set(legPitch - 0.05 - sway * 0.16, 0, 0.05);
    if (rig.leftShin) rig.leftShin.rotation.set(-0.18, 0, 0);
    if (rig.rightShin) rig.rightShin.rotation.set(-0.14, 0, 0);
    return;
  }

  // Ensure carried pose offsets are cleanly reset whenever not carried
  rig.torso.position.z = 0;
  if (rig.hips) rig.hips.rotation.x = 0;
  rig.leftLeg.position.y = 0.76;
  rig.leftLeg.position.z = 0;
  rig.rightLeg.position.y = 0.76;
  rig.rightLeg.position.z = 0;

  if (kissing) {
    // 5-beat paired romantic kiss curve for V2 fallback / V2 street pedestrians
    const p = Math.max(0, Math.min(1, kissProgress));
    const smooth = (u) => {
      const c = Math.max(0, Math.min(1, u));
      return c * c * (3 - 2 * c);
    };
    let reach = 0, lean = 0, hold = 0;
    if (p < 0.18) {
      reach = smooth(p / 0.18);
    } else if (p < 0.32) {
      reach = 1;
      lean = smooth((p - 0.18) / 0.14);
      hold = lean * 0.5;
    } else if (p < 0.74) {
      reach = 1; lean = 1; hold = 1;
    } else if (p < 0.90) {
      const u = smooth((p - 0.74) / 0.16);
      reach = 1 - 0.35 * u; lean = 1 - u; hold = 1 - u;
    } else {
      reach = 0.65 * (1 - smooth((p - 0.90) / 0.10));
    }
    const sway = Math.sin(Math.max(0, (p - 0.25) / 0.55) * Math.PI * 2) * hold;
    const isReceiver = kissRole === 'receiver';

    rig.torso.position.y = 1.11 - 0.01 * lean;
    rig.torso.position.z = -0.02 * lean;
    rig.torso.rotation.set(0.14 * lean, 0.03 * sway, (isReceiver ? -0.04 : 0.04) * sway);
    if (rig.hips) rig.hips.rotation.set(0, 0, (isReceiver ? 0.04 : -0.04) * sway);

    rig.leftLeg.rotation.set(0.06 * lean, 0, -0.04);
    rig.rightLeg.rotation.set(isReceiver ? -0.18 * hold : -0.04 * lean, 0, 0.04);
    if (rig.leftShin) rig.leftShin.rotation.set(-0.08 * lean, 0, 0);
    if (rig.rightShin) rig.rightShin.rotation.set(isReceiver ? -0.42 * hold : -0.06 * lean, 0, 0);

    if (rig.head) {
      // Opposite head tilt around local Z after facing partner 180 deg
      rig.head.rotation.set(isReceiver ? -0.06 * lean : 0.06 * lean, 0.05 * lean, 0.26 * lean);
    }

    if (isReceiver) {
      // Both arms wrap gently onto partner's shoulders
      rig.leftArm.rotation.set(1.22 * reach, -0.22 * reach, -0.12 * reach);
      rig.rightArm.rotation.set(1.22 * reach, 0.22 * reach, 0.12 * reach);
      if (rig.leftForearm) rig.leftForearm.rotation.set(1.05 * reach, 0, 0);
      if (rig.rightForearm) rig.rightForearm.rotation.set(1.05 * reach, 0, 0);
    } else {
      // Right arm holds waist, left hand cups cheek/shoulder
      rig.rightArm.rotation.set(0.68 * reach, 0.34 * reach, 0.08 * reach);
      rig.leftArm.rotation.set(1.36 * reach, -0.26 * reach, -0.08 * reach);
      if (rig.rightForearm) rig.rightForearm.rotation.set(0.85 * reach, 0, 0);
      if (rig.leftForearm) rig.leftForearm.rotation.set(1.18 * reach, 0, 0);
    }
    return;
  }

  if (freefalling) {
    // Mid-air skydiving / panic flailing animation after cockpit ejection
    const flail = Math.sin(t);
    const flail2 = Math.cos(t * 1.15);
    rig.torso.position.y = 1.12;
    rig.torso.rotation.set(0.24, flail * 0.14, flail2 * 0.12);
    if (rig.hips) rig.hips.rotation.set(0, 0, -flail2 * 0.1);

    rig.leftArm.rotation.set(2.15 + flail * 0.55, 0.2, -0.75 + flail2 * 0.3);
    rig.rightArm.rotation.set(2.15 - flail * 0.55, -0.2, 0.75 - flail2 * 0.3);
    if (rig.leftForearm) rig.leftForearm.rotation.set(0.55 + Math.abs(flail) * 0.35, 0, 0);
    if (rig.rightForearm) rig.rightForearm.rotation.set(0.55 + Math.abs(flail2) * 0.35, 0, 0);

    rig.leftLeg.rotation.set(-0.35 + flail * 0.62, 0, -0.22);
    rig.rightLeg.rotation.set(-0.35 - flail * 0.62, 0, 0.22);
    if (rig.leftShin) rig.leftShin.rotation.set(-0.65 - Math.max(0, flail) * 0.45, 0, 0);
    if (rig.rightShin) rig.rightShin.rotation.set(-0.65 - Math.max(0, -flail) * 0.45, 0, 0);

    if (rig.head) rig.head.rotation.set(-0.22, flail2 * 0.25, 0);
  } else if (sunbathing) {
    const isSupine = sunbathePose !== 'PRONE';
    if (isSupine) {
      // 1. SUPINE POSE (Lying relaxed on back, chest breathing, one hand on stomach)
      rig.torso.position.y = 1.12 + Math.sin(t * 1.5) * 0.006;
      rig.torso.rotation.set(0, 0, 0);
      if (rig.hips) rig.hips.rotation.set(0, 0, 0);

      // Relaxed straight legs resting on towel
      rig.leftLeg.rotation.set(0, 0, -0.05);
      rig.rightLeg.rotation.set(0, 0, 0.05);
      if (rig.leftShin) rig.leftShin.rotation.set(0, 0, 0);
      if (rig.rightShin) rig.rightShin.rotation.set(0, 0, 0);

      // Left arm resting beside torso on towel
      rig.leftArm.rotation.set(0.10, 0, -0.32);
      if (rig.leftForearm) rig.leftForearm.rotation.set(0.20, 0, 0);

      // Right arm resting softly over midsection / stomach
      rig.rightArm.rotation.set(0.42, -0.15, 0.22);
      if (rig.rightForearm) rig.rightForearm.rotation.set(1.05, 0, 0);

      // Head relaxed on towel, gentle side-to-side turning
      if (rig.head) {
        rig.head.rotation.set(0.04, Math.sin(t * 0.6) * 0.18, 0);
      }
    } else {
      // 2. PRONE POSE (Lying on stomach, propped on elbows, playful kicking shins)
      rig.torso.position.y = 1.12;
      rig.torso.rotation.set(0.18, 0, 0);
      if (rig.hips) rig.hips.rotation.set(0, 0, 0);

      // Propped up on forearms / elbows
      rig.leftArm.rotation.set(-0.48, 0.10, -0.28);
      if (rig.leftForearm) rig.leftForearm.rotation.set(1.35, 0, 0);
      rig.rightArm.rotation.set(-0.48, -0.10, 0.28);
      if (rig.rightForearm) rig.rightForearm.rotation.set(1.35, 0, 0);

      // Legs lying on towel with playful alternating kicking feet
      rig.leftLeg.rotation.set(0, 0, -0.05);
      rig.rightLeg.rotation.set(0, 0, 0.05);
      const kickL = Math.max(0, Math.sin(t * 1.8));
      const kickR = Math.max(0, Math.sin(t * 1.8 + Math.PI));
      if (rig.leftShin) rig.leftShin.rotation.set(-kickL * 0.85, 0, 0);
      if (rig.rightShin) rig.rightShin.rotation.set(-kickR * 0.85, 0, 0);

      // Head lifted looking out at ocean waves
      if (rig.head) {
        rig.head.rotation.set(-0.42, Math.sin(t * 0.5) * 0.16, 0);
      }
    }
  } else if (sitting) {
    // Sitting posture for benches and curbs
    rig.leftLeg.rotation.x = Math.PI / 2;
    rig.rightLeg.rotation.x = Math.PI / 2;
    if (rig.leftShin) rig.leftShin.rotation.x = -Math.PI / 2;
    if (rig.rightShin) rig.rightShin.rotation.x = -Math.PI / 2;
    rig.torso.position.y = 0.58 + Math.sin(t) * 0.008;
    rig.torso.rotation.x = -0.05;
    rig.torso.rotation.y *= (1 - k);
    rig.leftArm.rotation.set(0.32, 0, -0.04);
    rig.rightArm.rotation.set(0.32, 0, 0.04);
    if (rig.leftForearm) rig.leftForearm.rotation.x = 0.52;
    if (rig.rightForearm) rig.rightForearm.rotation.x = 0.52;
  } else if (moving) {
    const legAmp = sprinting ? 0.86 : 0.56;
    const s = Math.sin(t);
    const c = Math.cos(t);

    // Hip swing (local +X rotation swings leg forward along -Z)
    rig.leftLeg.rotation.x = s * legAmp;
    rig.rightLeg.rotation.x = -s * legAmp;

    // Female hip sway & narrower gait
    if (rig.isFemale && rig.hips) {
      rig.hips.rotation.z = Math.sin(t) * (sprinting ? 0.05 : 0.085);
      rig.leftLeg.rotation.z = 0.02;
      rig.rightLeg.rotation.z = -0.02;
    }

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
      const armAmp = sprinting ? 0.72 : (rig.isFemale ? 0.38 : 0.45);
      rig.leftArm.rotation.x = -s * armAmp;
      rig.rightArm.rotation.x = s * armAmp;
      rig.leftArm.rotation.y = 0;
      rig.rightArm.rotation.y = 0;
      rig.leftArm.rotation.z = -0.05;
      rig.rightArm.rotation.z = 0.05;

      // Natural elbow flexion (local +X bends forearm forward along -Z)
      if (rig.leftForearm && rig.rightForearm) {
        const baseBend = sprinting ? 0.78 : (rig.isFemale ? 0.36 : 0.28);
        rig.leftForearm.rotation.x = baseBend + Math.max(0, -s) * 0.35;
        rig.rightForearm.rotation.x = baseBend + Math.max(0, s) * 0.35;
      }
    }
  } else {
    // Settle into idle stance
    if ((rig.isFemale && sassyIdle) || flirting) {
      // Sassy / flirtatious hand-on-hip stance
      rig.leftLeg.rotation.x *= (1 - k);
      rig.rightLeg.rotation.x *= (1 - k);
      rig.leftLeg.rotation.z = -0.07;
      rig.rightLeg.rotation.z = 0.05;
      if (rig.hips) rig.hips.rotation.z = -0.06 + (flirting ? Math.sin(t * 0.9) * 0.03 : 0);

      rig.torso.position.y = 1.11 + Math.sin(t) * 0.012;
      rig.torso.rotation.z = 0.04 + (flirting ? Math.sin(t * 0.9) * 0.03 : 0);

      rig.leftArm.rotation.set(0.18, 0, -0.42);
      if (rig.leftForearm) rig.leftForearm.rotation.x = 1.25;

      if (!waving) {
        rig.rightArm.rotation.set(0.08, 0, 0.12);
        if (rig.rightForearm) rig.rightForearm.rotation.x = 0.22;
      }
      if (rig.head && lookPitch === null) {
        rig.head.rotation.z = 0.09 + (flirting ? Math.sin(t * 1.1) * 0.04 : 0);
      }
    } else {
      rig.leftLeg.rotation.x *= (1 - k);
      rig.rightLeg.rotation.x *= (1 - k);
      rig.leftLeg.rotation.z *= (1 - k);
      rig.rightLeg.rotation.z *= (1 - k);
      if (rig.hips) rig.hips.rotation.z *= (1 - k);
      if (rig.leftShin && rig.rightShin) {
        rig.leftShin.rotation.x *= (1 - k);
        rig.rightShin.rotation.x *= (1 - k);
      }

      rig.torso.position.y = 1.12 + Math.sin(t) * 0.014;
      rig.torso.rotation.x *= (1 - k);
      rig.torso.rotation.y *= (1 - k);
      rig.torso.rotation.z *= (1 - k);

      if (!aiming && punchTimer <= 0 && !waving) {
        rig.leftArm.rotation.x *= (1 - k);
        rig.rightArm.rotation.x *= (1 - k);
        rig.leftArm.rotation.y *= (1 - k);
        rig.rightArm.rotation.y *= (1 - k);
        rig.leftArm.rotation.z = -0.04;
        rig.rightArm.rotation.z = 0.04;

        if (rig.leftForearm && rig.rightForearm) {
          rig.leftForearm.rotation.x += (0.14 - rig.leftForearm.rotation.x) * k;
          rig.rightForearm.rotation.x += (0.14 - rig.rightForearm.rotation.x) * k;
        }
      }
    }
  }

  // Waving at oncoming cars (street soliciting / greetings)
  if (waving && !aiming && punchTimer <= 0) {
    rig.rightArm.rotation.x = 1.45;
    rig.rightArm.rotation.y = 0.12;
    rig.rightArm.rotation.z = 0.32 + Math.sin(t * 7.5) * 0.24;
    if (rig.rightForearm) rig.rightForearm.rotation.x = 0.72;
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
  } else if (rejectSlapTimer > 0) {
    // Offended wind-up -> snappy open-palm slap -> indignant follow-through
    const prog = 1 - Math.max(0, Math.min(1, rejectSlapTimer));
    const slap = prog < 0.30 ? -(prog / 0.30) * 0.65 : (prog < 0.55 ? Math.sin(((prog - 0.30) / 0.25) * Math.PI * 0.5) : Math.max(0, 1 - (prog - 0.55) / 0.45));
    rig.torso.rotation.y = slap * 0.42;
    rig.rightArm.rotation.set(Math.max(0, slap) * 1.55 + (slap < 0 ? 0.65 : 0), -0.45 * slap, 0.45);
    if (rig.rightForearm) rig.rightForearm.rotation.x = slap > 0 ? 0.25 : 0.95;
    if (rig.head) rig.head.rotation.z = -slap * 0.16;
  } else if (punchTimer > 0) {
    const p = Math.sin(punchTimer * Math.PI);
    rig.rightArm.rotation.x = p * 1.45;
    rig.rightArm.position.z = -p * 0.18;
    rig.torso.rotation.y = p * 0.25;
    if (rig.rightForearm && rig.leftForearm) {
      rig.rightForearm.rotation.x = (1 - p) * 0.95;
      rig.leftForearm.rotation.x = 0.85;
    }
  } else if (handsUp) {
    // Surrender / Hold-up posture (hands raised, trembling)
    const tremble = Math.sin(t * 14) * 0.05;
    rig.leftArm.rotation.x = 2.65 + tremble;
    rig.rightArm.rotation.x = 2.65 - tremble;
    rig.leftArm.rotation.z = -0.28;
    rig.rightArm.rotation.z = 0.28;
    rig.leftArm.rotation.y = 0.12;
    rig.rightArm.rotation.y = -0.12;
    if (rig.leftForearm) rig.leftForearm.rotation.x = 0.42;
    if (rig.rightForearm) rig.rightForearm.rotation.x = 0.42;
    rig.torso.position.y = (sitting ? 0.58 : 1.10) + Math.sin(t * 8) * 0.015;
  } else if (checkingPhone) {
    // Smartphone inspection posture
    rig.rightArm.rotation.x = 0.74;
    rig.rightArm.rotation.y = -0.35;
    rig.rightArm.rotation.z = 0.08;
    if (rig.rightForearm) rig.rightForearm.rotation.x = 1.25;
    if (rig.head) rig.head.rotation.x = 0.36;
  } else if (talking) {
    // Social conversational gestures & head nodding
    const gesture = Math.sin(t * 3.2);
    rig.rightArm.rotation.x = 0.45 + gesture * 0.22;
    rig.rightArm.rotation.y = -0.15;
    if (rig.rightForearm) rig.rightForearm.rotation.x = 0.78 + gesture * 0.28;
    if (rig.head) {
      rig.head.rotation.y = Math.sin(t * 2) * 0.18;
      rig.head.rotation.x = Math.sin(t * 4.2) * 0.07;
    }
  } else {
    rig.rightArm.position.z = 0;
    if (rig.head && lookPitch === null) {
      rig.head.rotation.x *= (1 - k);
    }
  }

  // Carrying an NPC body over the right shoulder (upper-body posture override)
  if (carryingBody && !aiming && punchTimer <= 0) {
    rig.torso.rotation.z = -0.08;
    rig.torso.rotation.x = Math.max(rig.torso.rotation.x, 0.08);
    rig.rightArm.rotation.set(1.22, -0.22, 0.42);
    if (rig.rightForearm) rig.rightForearm.rotation.set(1.18, 0, 0);
  }

  // Look-at direction overrides
  if (lookYaw !== null && rig.head) {
    rig.head.rotation.y = lookYaw;
  } else if (!talking && rig.head) {
    rig.head.rotation.y *= (1 - k);
  }
  if (lookPitch !== null && rig.head) {
    rig.head.rotation.x = lookPitch;
  }
}
