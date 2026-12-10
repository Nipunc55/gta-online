import * as THREE from 'three';

export const AIRCRAFT_TYPES = {
  dodo: {
    id: 'dodo',
    name: 'MAMMATUS DODO',
    category: 'small_prop',
    sizeClass: 'LIGHT',
    width: 9.2,
    length: 6.8,
    cameraDist: 13.0,
    maxSpeed: 56,
    takeoffSpeed: 19,
    stallSpeed: 13,
    acceleration: 17,
    braking: 22,
    turnSpeed: 1.5,
    pitchSpeed: 1.35,
    rollRate: 6.0,
    pitchRate: 2.8,
    maxHealth: 240,
    hasPropeller: true,
    colors: [0xf8fafc, 0xfef08a, 0xe0f2fe]
  },
  jet: {
    id: 'jet',
    name: 'BUCKINGHAM SHAMAL JET',
    category: 'medium_jet',
    sizeClass: 'MEDIUM',
    width: 11.4,
    length: 10.6,
    cameraDist: 16.5,
    maxSpeed: 86,
    takeoffSpeed: 30,
    stallSpeed: 20,
    acceleration: 22,
    braking: 26,
    turnSpeed: 1.35,
    pitchSpeed: 1.2,
    rollRate: 5.0,
    pitchRate: 2.4,
    maxHealth: 340,
    hasPropeller: false,
    colors: [0xe2e8f0, 0x334155, 0xf1f5f9]
  },
  airliner: {
    id: 'airliner',
    name: 'FLYUS WIDEBODY AIRLINER',
    category: 'heavy_airliner',
    sizeClass: 'HEAVY',
    width: 22.0,
    length: 21.0,
    cameraDist: 28.0,
    maxSpeed: 96,
    takeoffSpeed: 42,
    stallSpeed: 28,
    acceleration: 11.5,
    braking: 16,
    turnSpeed: 0.72,
    pitchSpeed: 0.65,
    rollRate: 2.4,
    pitchRate: 1.4,
    maxHealth: 650,
    hasPropeller: false,
    colors: [0xf8fafc, 0xf1f5f9]
  }
};

const SharedAircraftGeo = new Map();

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _ab = new THREE.Vector3();
const _ad = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _nm = new THREE.Matrix3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

class GeoAccumulator {
  constructor() {
    this.pos = [];
    this.nor = [];
  }

  tri(a, b, c) {
    _ab.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    _ad.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    _n.crossVectors(_ab, _ad).normalize();
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.nor.push(_n.x, _n.y, _n.z, _n.x, _n.y, _n.z, _n.x, _n.y, _n.z);
  }

  quad(a, b, c, d) {
    _ab.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    _ad.set(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    _n.crossVectors(_ab, _ad).normalize();
    const P = [a, b, c, d];
    const order = [0, 1, 2, 0, 2, 3];
    for (let i = 0; i < 6; i++) {
      const pt = P[order[i]];
      this.pos.push(pt[0], pt[1], pt[2]);
      this.nor.push(_n.x, _n.y, _n.z);
    }
  }

  /** Lofts closed cross-section rings ordered CCW when viewed from +Z. */
  loftRings(rings, capFront = true, capRear = true) {
    const segs = rings[0].length;
    for (let r = 0; r < rings.length - 1; r++) {
      const r0 = rings[r];
      const r1 = rings[r + 1];
      for (let i = 0; i < segs; i++) {
        const next = (i + 1) % segs;
        this.quad(r0[i], r0[next], r1[next], r1[i]);
      }
    }
    if (capFront) {
      const r0 = rings[0];
      const c = [0, 0, 0];
      for (let i = 0; i < segs; i++) { c[0] += r0[i][0]; c[1] += r0[i][1]; c[2] += r0[i][2]; }
      c[0] /= segs; c[1] /= segs; c[2] /= segs;
      for (let i = 0; i < segs; i++) {
        const next = (i + 1) % segs;
        this.tri(c, r0[next], r0[i]);
      }
    }
    if (capRear) {
      const rN = rings[rings.length - 1];
      const c = [0, 0, 0];
      for (let i = 0; i < segs; i++) { c[0] += rN[i][0]; c[1] += rN[i][1]; c[2] += rN[i][2]; }
      c[0] /= segs; c[1] /= segs; c[2] /= segs;
      for (let i = 0; i < segs; i++) {
        const next = (i + 1) % segs;
        this.tri(c, rN[i], rN[next]);
      }
    }
  }

  addGeometry(geo, px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    _e.set(rx, ry, rz);
    _q.setFromEuler(_e);
    _p.set(px, py, pz);
    _s.set(sx, sy, sz);
    _m.compose(_p, _q, _s);
    _nm.getNormalMatrix(_m);
    const P = g.attributes.position;
    const N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i).applyMatrix4(_m);
      this.pos.push(_v.x, _v.y, _v.z);
      _n.fromBufferAttribute(N, i).applyMatrix3(_nm).normalize();
      this.nor.push(_n.x, _n.y, _n.z);
    }
  }

  box(cx, cy, cz, w, h, d, rx = 0, ry = 0, rz = 0) {
    const geo = new THREE.BoxGeometry(w, h, d);
    this.addGeometry(geo, cx, cy, cz, rx, ry, rz);
    geo.dispose();
  }

  cyl(cx, cy, cz, rTop, rBot, h, segs = 12, rx = 0, ry = 0, rz = 0) {
    const geo = new THREE.CylinderGeometry(rTop, rBot, h, segs);
    this.addGeometry(geo, cx, cy, cz, rx, ry, rz);
    geo.dispose();
  }

  build() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    return geo;
  }
}

/** Creates an elliptical cross-section ring at (z, cy) with radii (rx, ry). */
function makeOvalRing(z, cy, rx, ry, segs = 14) {
  const pts = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push([Math.cos(a) * rx, cy + Math.sin(a) * ry, z]);
  }
  return pts;
}

/** Creates a swept airfoil wing pair (left & right) using lofted airfoil cross-sections. */
function addSweptWingPair(acc, {
  rootX = 0.6, rootY = 1.4, rootZ = -0.5, rootChord = 3.2, rootThick = 0.24,
  tipX = 5.5, tipY = 1.65, tipZ = 1.2, tipChord = 1.1, tipThick = 0.1
}) {
  const makeAirfoil = (x, y, z, chord, thick) => [
    [x, y, z - chord * 0.5],               // leading edge
    [x, y + thick * 0.55, z - chord * 0.15],
    [x, y + thick * 0.45, z + chord * 0.2],
    [x, y, z + chord * 0.5],               // trailing edge
    [x, y - thick * 0.35, z + chord * 0.15],
    [x, y - thick * 0.45, z - chord * 0.2]
  ];
  // Right wing (+X)
  acc.loftRings([
    makeAirfoil(rootX, rootY, rootZ, rootChord, rootThick),
    makeAirfoil(tipX, tipY, tipZ, tipChord, tipThick)
  ], true, true);
  // Left wing (-X) — reverse ring order for outward normals
  acc.loftRings([
    makeAirfoil(-tipX, tipY, tipZ, tipChord, tipThick),
    makeAirfoil(-rootX, rootY, rootZ, rootChord, rootThick)
  ], true, true);
}

/** Creates a swept vertical tail fin using lofted airfoil sections. */
function addVerticalFin(acc, { baseY, baseZ, baseChord, tipY, tipZ, tipChord, thick = 0.18 }) {
  const makeFinRing = (y, z, chord, t) => [
    [0, y, z - chord * 0.5],
    [t * 0.5, y, z - chord * 0.1],
    [t * 0.4, y, z + chord * 0.25],
    [0, y, z + chord * 0.5],
    [-t * 0.4, y, z + chord * 0.25],
    [-t * 0.5, y, z - chord * 0.1]
  ];
  acc.loftRings([
    makeFinRing(baseY, baseZ, baseChord, thick),
    makeFinRing(tipY, tipZ, tipChord, thick * 0.55)
  ], true, true);
}

function addTire(tiresAcc, rimsAcc, x, y, z, r = 0.28, w = 0.18) {
  tiresAcc.cyl(x, y, z, r, r, w, 14, 0, 0, Math.PI / 2);
  rimsAcc.cyl(x, y, z, r * 0.58, r * 0.58, w + 0.02, 10, 0, 0, Math.PI / 2);
}

function buildSculptedDodo() {
  const body = new GeoAccumulator();
  const accent = new GeoAccumulator();
  const glass = new GeoAccumulator();
  const dark = new GeoAccumulator();
  const tires = new GeoAccumulator();
  const rims = new GeoAccumulator();

  // Sculpted 12-segment fuselage lofted from nose spinner to tailcone
  body.loftRings([
    makeOvalRing(-3.0, 1.25, 0.34, 0.32, 12),
    makeOvalRing(-2.3, 1.28, 0.56, 0.52, 12),
    makeOvalRing(-1.4, 1.34, 0.68, 0.66, 12),
    makeOvalRing(-0.2, 1.40, 0.72, 0.74, 12),
    makeOvalRing(1.0,  1.38, 0.62, 0.64, 12),
    makeOvalRing(2.2,  1.35, 0.42, 0.46, 12),
    makeOvalRing(3.5,  1.34, 0.18, 0.22, 12)
  ]);

  // Accent cowling band & fuselage side racing stripe
  accent.loftRings([
    makeOvalRing(-3.05, 1.25, 0.35, 0.33, 12),
    makeOvalRing(-2.35, 1.28, 0.58, 0.54, 12)
  ]);
  accent.box(0, 1.26, 0.3, 1.46, 0.14, 3.6);

  // Sloped cockpit windshield & side cabin windows
  glass.loftRings([
    makeOvalRing(-1.45, 1.72, 0.54, 0.28, 10),
    makeOvalRing(-0.95, 1.98, 0.64, 0.36, 10),
    makeOvalRing(0.15,  2.00, 0.62, 0.34, 10),
    makeOvalRing(0.65,  1.86, 0.48, 0.24, 10)
  ]);

  // High-wing swept airfoil (9.2m span) + dihedral
  addSweptWingPair(body, {
    rootX: 0.45, rootY: 2.18, rootZ: -0.25, rootChord: 1.65, rootThick: 0.20,
    tipX: 4.6,   tipY: 2.34,  tipZ: -0.05, tipChord: 1.05,  tipThick: 0.12
  });
  // Wingtip accent caps
  accent.box(-4.45, 2.34, -0.05, 0.38, 0.14, 1.08);
  accent.box(4.45,  2.34, -0.05, 0.38, 0.14, 1.08);

  // Diagonal wing struts
  dark.cyl(-1.65, 1.62, -0.25, 0.045, 0.045, 1.55, 8, 0, 0, -0.62);
  dark.cyl(1.65,  1.62, -0.25, 0.045, 0.045, 1.55, 8, 0, 0, 0.62);

  // Horizontal tailplane & sculpted vertical fin
  addSweptWingPair(body, {
    rootX: 0.15, rootY: 1.42, rootZ: 3.15, rootChord: 0.95, rootThick: 0.10,
    tipX: 1.65,  tipY: 1.44,  tipZ: 3.35, tipChord: 0.58,  tipThick: 0.06
  });
  addVerticalFin(accent, { baseY: 1.45, baseZ: 3.05, baseChord: 1.15, tipY: 2.65, tipZ: 3.45, tipChord: 0.58, thick: 0.12 });

  // Tricycle landing gear struts & 14-seg tires
  dark.cyl(0, 0.72, -2.25, 0.055, 0.045, 0.92, 8);
  addTire(tires, rims, 0, 0.26, -2.25, 0.26, 0.16);
  for (const sx of [-1.15, 1.15]) {
    dark.cyl(sx * 0.75, 0.72, 0.15, 0.06, 0.05, 1.05, 8, 0, 0, sx > 0 ? -0.38 : 0.38);
    addTire(tires, rims, sx, 0.28, 0.15, 0.28, 0.20);
  }

  return {
    body: body.build(),
    accent: accent.build(),
    glass: glass.build(),
    dark: dark.build(),
    tires: tires.build(),
    rims: rims.build()
  };
}

function buildSculptedJet() {
  const body = new GeoAccumulator();
  const accent = new GeoAccumulator();
  const glass = new GeoAccumulator();
  const dark = new GeoAccumulator();
  const tires = new GeoAccumulator();
  const rims = new GeoAccumulator();

  // Sleek 14-segment sculpted fuselage from pointed nose to tailcone
  body.loftRings([
    makeOvalRing(-5.3, 1.18, 0.10, 0.10, 14),
    makeOvalRing(-4.6, 1.24, 0.42, 0.38, 14),
    makeOvalRing(-3.6, 1.36, 0.72, 0.68, 14),
    makeOvalRing(-2.0, 1.46, 0.84, 0.84, 14),
    makeOvalRing(0.5,  1.46, 0.86, 0.86, 14),
    makeOvalRing(2.8,  1.46, 0.74, 0.74, 14),
    makeOvalRing(4.6,  1.48, 0.42, 0.46, 14),
    makeOvalRing(5.4,  1.50, 0.14, 0.18, 14)
  ]);

  // Accent cheatline along fuselage
  accent.box(0, 1.38, 0.2, 1.74, 0.16, 6.2);

  // Sleek wrap-around cockpit canopy
  glass.loftRings([
    makeOvalRing(-3.65, 1.65, 0.56, 0.34, 12),
    makeOvalRing(-2.95, 1.98, 0.68, 0.40, 12),
    makeOvalRing(-1.95, 2.02, 0.66, 0.36, 12)
  ]);
  // Cabin porthole windows
  for (let z = -1.2; z <= 1.8; z += 0.75) {
    glass.box(0, 1.62, z, 1.74, 0.22, 0.32);
  }

  // Swept low wings (11.4m span) + upturned winglets
  addSweptWingPair(body, {
    rootX: 0.75, rootY: 1.18, rootZ: -0.45, rootChord: 2.75, rootThick: 0.22,
    tipX: 5.55,  tipY: 1.36,  tipZ: 1.55,  tipChord: 0.95,  tipThick: 0.09
  });
  accent.box(-5.6, 1.72, 1.75, 0.12, 0.72, 0.82, -0.22, 0, 0.18);
  accent.box(5.6,  1.72, 1.75, 0.12, 0.72, 0.82, -0.22, 0, -0.18);

  // Swept T-tail vertical fin & horizontal stabilizer
  addVerticalFin(accent, { baseY: 1.75, baseZ: 3.1, baseChord: 2.0, tipY: 3.45, tipZ: 4.55, tipChord: 1.05, thick: 0.16 });
  addSweptWingPair(body, {
    rootX: 0.08, rootY: 3.35, rootZ: 4.45, rootChord: 1.15, rootThick: 0.10,
    tipX: 2.1,   tipY: 3.38,  tipZ: 5.15, tipChord: 0.58,  tipThick: 0.06
  });

  // Twin rear fuselage-mounted turbofan nacelles
  for (const sx of [-1.22, 1.22]) {
    body.cyl(sx, 1.65, 2.55, 0.42, 0.40, 2.35, 14, Math.PI / 2, 0, 0);
    dark.cyl(sx, 1.65, 1.34, 0.36, 0.38, 0.16, 14, Math.PI / 2, 0, 0);
    dark.cyl(sx, 1.65, 3.75, 0.30, 0.36, 0.24, 14, Math.PI / 2, 0, 0);
    // Pylon connecting engine to fuselage
    dark.box(sx * 0.72, 1.62, 2.55, 0.55, 0.16, 1.2);
  }

  // Tricycle landing gear
  dark.cyl(0, 0.65, -3.5, 0.065, 0.055, 0.9, 8);
  addTire(tires, rims, -0.15, 0.24, -3.5, 0.24, 0.16);
  addTire(tires, rims,  0.15, 0.24, -3.5, 0.24, 0.16);
  for (const sx of [-1.45, 1.45]) {
    dark.cyl(sx, 0.68, 0.55, 0.075, 0.065, 0.95, 8);
    addTire(tires, rims, sx, 0.28, 0.55, 0.28, 0.22);
  }

  return {
    body: body.build(),
    accent: accent.build(),
    glass: glass.build(),
    dark: dark.build(),
    tires: tires.build(),
    rims: rims.build()
  };
}

function buildSculptedAirliner() {
  const body = new GeoAccumulator();
  const accent = new GeoAccumulator();
  const glass = new GeoAccumulator();
  const dark = new GeoAccumulator();
  const tires = new GeoAccumulator();
  const rims = new GeoAccumulator();

  // Massive 16-segment wide-body fuselage (21m long, 3.3m wide)
  body.loftRings([
    makeOvalRing(-10.5, 2.35, 0.18, 0.18, 16),
    makeOvalRing(-9.6,  2.42, 0.85, 0.82, 16),
    makeOvalRing(-8.0,  2.65, 1.48, 1.48, 16),
    makeOvalRing(-5.5,  2.75, 1.68, 1.74, 16),
    makeOvalRing(0.0,   2.75, 1.70, 1.76, 16),
    makeOvalRing(5.5,   2.75, 1.62, 1.68, 16),
    makeOvalRing(8.2,   2.85, 1.10, 1.15, 16),
    makeOvalRing(10.4,  2.98, 0.34, 0.38, 16)
  ]);

  // Iconic upper-deck hump / flight deck fairing
  body.loftRings([
    makeOvalRing(-8.8, 3.10, 0.55, 0.35, 12),
    makeOvalRing(-7.2, 3.65, 1.18, 0.72, 12),
    makeOvalRing(-4.6, 3.65, 1.18, 0.72, 12),
    makeOvalRing(-2.8, 3.15, 0.80, 0.45, 12)
  ]);

  // Airline livery cheatline & belly accent
  accent.box(0, 2.65, 0.2, 3.44, 0.34, 14.5);

  // Flight deck wrap-around windshield
  glass.loftRings([
    makeOvalRing(-8.75, 3.38, 0.68, 0.28, 10),
    makeOvalRing(-7.95, 3.72, 1.14, 0.32, 10),
    makeOvalRing(-7.15, 3.76, 1.16, 0.26, 10)
  ]);
  // Passenger cabin window rows (left & right)
  for (let z = -6.2; z <= 6.2; z += 0.9) {
    glass.box(0, 3.05, z, 3.44, 0.28, 0.42);
  }

  // Swept wide-body main wings (22.0m total wingspan!)
  addSweptWingPair(body, {
    rootX: 1.55, rootY: 2.15, rootZ: -2.2, rootChord: 5.4, rootThick: 0.52,
    tipX: 10.8,  tipY: 2.75,  tipZ: 2.8,  tipChord: 1.65, tipThick: 0.16
  });
  // Wingtip winglets
  accent.box(-10.85, 3.35, 3.1, 0.18, 1.35, 1.4, -0.25, 0, 0.16);
  accent.box(10.85,  3.35, 3.1, 0.18, 1.35, 1.4, -0.25, 0, -0.16);

  // 4 Under-wing High-Bypass Turbofan Engines
  const engines = [
    { x: -4.2, y: 1.58, z: -1.45 },
    { x: -7.2, y: 1.82, z: 0.35 },
    { x:  4.2, y: 1.58, z: -1.45 },
    { x:  7.2, y: 1.82, z: 0.35 }
  ];
  for (const eng of engines) {
    body.cyl(eng.x, eng.y, eng.z, 0.72, 0.68, 2.7, 16, Math.PI / 2, 0, 0);
    // Metallic intake lip & dark fan face + exhaust nozzle
    rims.cyl(eng.x, eng.y, eng.z - 1.38, 0.71, 0.73, 0.16, 16, Math.PI / 2, 0, 0);
    dark.cyl(eng.x, eng.y, eng.z - 1.25, 0.62, 0.62, 0.2, 14, Math.PI / 2, 0, 0);
    dark.cyl(eng.x, eng.y, eng.z + 1.42, 0.52, 0.64, 0.35, 14, Math.PI / 2, 0, 0);
    // Under-wing engine pylon
    dark.box(eng.x, eng.y + 0.65, eng.z + 0.35, 0.28, 0.85, 1.9);
  }

  // Swept horizontal tailplane & tall vertical stabilizer (6.8m high)
  addSweptWingPair(body, {
    rootX: 0.45, rootY: 2.95, rootZ: 7.4, rootChord: 2.8, rootThick: 0.22,
    tipX: 4.5,   tipY: 3.15,  tipZ: 9.2, tipChord: 1.1, tipThick: 0.10
  });
  addVerticalFin(accent, { baseY: 3.3, baseZ: 6.4, baseChord: 4.0, tipY: 6.85, tipZ: 9.2, tipChord: 1.75, thick: 0.28 });

  // Heavy multi-wheel landing gear (nose dual + dual main bogies)
  dark.cyl(0, 0.95, -7.8, 0.11, 0.09, 1.35, 8);
  addTire(tires, rims, -0.24, 0.34, -7.8, 0.34, 0.22);
  addTire(tires, rims,  0.24, 0.34, -7.8, 0.34, 0.22);
  for (const sx of [-2.4, 2.4]) {
    dark.cyl(sx, 1.05, 0.6, 0.14, 0.12, 1.55, 8);
    for (const dz of [-0.45, 0.45]) {
      addTire(tires, rims, sx - 0.28, 0.42, 0.6 + dz, 0.42, 0.26);
      addTire(tires, rims, sx + 0.28, 0.42, 0.6 + dz, 0.42, 0.26);
    }
  }

  return {
    body: body.build(),
    accent: accent.build(),
    glass: glass.build(),
    dark: dark.build(),
    tires: tires.build(),
    rims: rims.build()
  };
}

function getAircraftGeo(typeKey) {
  if (SharedAircraftGeo.has(typeKey)) return SharedAircraftGeo.get(typeKey);
  let geo;
  if (typeKey === 'dodo') geo = buildSculptedDodo();
  else if (typeKey === 'airliner') geo = buildSculptedAirliner();
  else geo = buildSculptedJet();
  SharedAircraftGeo.set(typeKey, geo);
  return geo;
}

/**
 * Procedural high-poly sculpted 3D aircraft builder.
 * Forward is -Z, Up is +Y, Right is +X.
 */
export function buildAircraftModel(typeKey = 'dodo', colorHex = null) {
  const spec = AIRCRAFT_TYPES[typeKey] || AIRCRAFT_TYPES.dodo;
  const primaryColor = colorHex ?? spec.colors[Math.floor(Math.random() * spec.colors.length)];
  const accentColor = typeKey === 'airliner' ? 0x1d4ed8 : (typeKey === 'jet' ? 0x0ea5e9 : 0xdc2626);

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: primaryColor,
    roughness: 0.36,
    metalness: typeKey === 'dodo' ? 0.22 : 0.52
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.38,
    metalness: 0.32
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.12,
    metalness: 0.9
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.68,
    metalness: 0.35
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.92
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xd1d5db,
    roughness: 0.25,
    metalness: 0.85
  });

  const geo = getAircraftGeo(typeKey);
  const addLayer = (g, mat) => {
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    bodyGroup.add(m);
    return m;
  };

  addLayer(geo.body, bodyMat);
  addLayer(geo.accent, accentMat);
  addLayer(geo.glass, glassMat);
  addLayer(geo.dark, darkMat);
  addLayer(geo.tires, tireMat);
  addLayer(geo.rims, rimMat);

  // Dynamic moving parts (propeller or afterburner cones)
  let propeller = null;
  const afterburners = [];

  if (typeKey === 'dodo') {
    propeller = new THREE.Group();
    propeller.position.set(0, 1.25, -3.12);
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.38, 10), darkMat);
    spinner.rotation.x = -Math.PI / 2;
    propeller.add(spinner);
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, 0.04), darkMat);
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.1, 0.04), darkMat);
    propeller.add(b1, b2);
    bodyGroup.add(propeller);
  } else if (typeKey === 'jet') {
    for (const sx of [-1.22, 1.22]) {
      const ab = new THREE.Mesh(
        new THREE.ConeGeometry(0.28, 0.75, 10),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      );
      ab.rotation.x = Math.PI / 2;
      ab.position.set(sx, 1.65, 4.1);
      bodyGroup.add(ab);
      afterburners.push(ab);
    }
  } else if (typeKey === 'airliner') {
    const engines = [
      { x: -4.2, y: 1.58, z: 0.18 },
      { x: -7.2, y: 1.82, z: 1.98 },
      { x:  4.2, y: 1.58, z: 0.18 },
      { x:  7.2, y: 1.82, z: 1.98 }
    ];
    for (const eng of engines) {
      const ab = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 0.9, 10),
        new THREE.MeshBasicMaterial({ color: 0x60a5fa })
      );
      ab.rotation.x = Math.PI / 2;
      ab.position.set(eng.x, eng.y, eng.z);
      bodyGroup.add(ab);
      afterburners.push(ab);
    }
  }

  // Wingtip navigation lights (Red = Port -X, Green = Starboard +X)
  const navY = typeKey === 'dodo' ? 2.34 : (typeKey === 'airliner' ? 2.75 : 1.36);
  const navZ = typeKey === 'dodo' ? -0.05 : (typeKey === 'airliner' ? 2.8 : 1.55);
  const navPort = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff1744 }));
  navPort.position.set(-spec.width * 0.49, navY, navZ);
  const navStbd = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 6), new THREE.MeshBasicMaterial({ color: 0x00e676 }));
  navStbd.position.set(spec.width * 0.49, navY, navZ);
  bodyGroup.add(navPort, navStbd);

  // Nose landing headlight
  const headlightMat = new THREE.MeshBasicMaterial({ color: 0x2c3038 });
  const noseLight = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.1), headlightMat);
  noseLight.position.set(0, typeKey === 'airliner' ? 1.5 : 0.95, typeKey === 'airliner' ? -9.5 : (typeKey === 'dodo' ? -2.95 : -4.6));
  bodyGroup.add(noseLight);

  const headlightGroup = new THREE.Group();
  headlightGroup.visible = false;
  const spotLight = new THREE.SpotLight(0xfff5d6, 65, 95, Math.PI * 0.24, 0.5, 1.2);
  spotLight.position.set(0, 1.4, typeKey === 'airliner' ? -9.2 : -3.5);
  const spotTarget = new THREE.Object3D();
  spotTarget.position.set(0, -1.8, -32);
  headlightGroup.add(spotLight, spotTarget);
  spotLight.target = spotTarget;
  bodyGroup.add(headlightGroup);

  return {
    root,
    bodyGroup,
    bodyMat,
    propeller,
    afterburners,
    headlightMat,
    headlightGroup,
    spotLight
  };
}
