import * as THREE from 'three';
import { createLightBeamMaterial } from '../world/LightBeamMaterial.js';
import { getBodyProfile } from './SportCarBlueprints.js';
import { createHumanoid } from './HumanoidModel.js';

// V2+ (High-Detail Stylized Low-Poly): ~3,800-5,200 triangles per vehicle.
// - Cached BufferGeometry per archetype (body, trim, glass, lights, tires, rims) -> zero extra draw calls
// - 9-station, 11-point lofted longitudinal hull with sculpted nose, hood, rocker bevels & rear deck
// - Flared 14-segment wheel arches with 3D fender lips & recessed wheel-well liners
// - Slanted 3-ring crowned greenhouse with A/B/C pillars, sunroof, shark-fin antenna, wipers & interior silhouette
// - Detailed front grille slats, recessed multi-element LED headlights/taillights, door handles & license plates
// - 24-segment smooth-shaded chamfered tires + 20-segment 3D split-spoke/turbine alloy rims, brake rotors & lug nuts

const SharedVehicleGeo = new Map();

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

  /** Counter-clockwise quad when viewed from outside. */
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

  /**
   * Lofts closed cross-section rings ordered CCW when viewed from +Z.
   * Each ring is an array of [x, y, z] points of equal length.
   */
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
      for (let i = 0; i < segs; i++) {
        c[0] += r0[i][0];
        c[1] += r0[i][1];
        c[2] += r0[i][2];
      }
      c[0] /= segs; c[1] /= segs; c[2] /= segs;
      for (let i = 0; i < segs; i++) {
        const next = (i + 1) % segs;
        this.tri(c, r0[next], r0[i]);
      }
    }
    if (capRear) {
      const rN = rings[rings.length - 1];
      const c = [0, 0, 0];
      for (let i = 0; i < segs; i++) {
        c[0] += rN[i][0];
        c[1] += rN[i][1];
        c[2] += rN[i][2];
      }
      c[0] /= segs; c[1] /= segs; c[2] /= segs;
      for (let i = 0; i < segs; i++) {
        const next = (i + 1) % segs;
        this.tri(c, rN[i], rN[next]);
      }
    }
  }

  box(cx, cy, cz, w, h, d, rx = 0, ry = 0, rz = 0) {
    const geo = new THREE.BoxGeometry(w, h, d);
    this.addGeometry(geo, cx, cy, cz, rx, ry, rz);
    geo.dispose();
  }

  /** Extruded 2D polygon along X from x0 to x1. Points are [z, y] in CCW order viewed from +X. */
  extrudeSideProfile(pts, x0, x1) {
    const n = pts.length;
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    // Side walls
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const a = pts[i], b = pts[next];
      this.quad([maxX, a[1], a[0]], [maxX, b[1], b[0]], [minX, b[1], b[0]], [minX, a[1], a[0]]);
    }
    // +X cap and -X cap (fan from centroid)
    let cz = 0, cy = 0;
    for (let i = 0; i < n; i++) { cz += pts[i][0]; cy += pts[i][1]; }
    cz /= n; cy /= n;
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const a = pts[i], b = pts[next];
      // +X face: looking from +X toward -X, +Y is up, -Z is right
      this.tri([maxX, cy, cz], [maxX, b[1], b[0]], [maxX, a[1], a[0]]);
      // -X face
      this.tri([minX, cy, cz], [minX, a[1], a[0]], [minX, b[1], b[0]]);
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
      if (N) _n.fromBufferAttribute(N, i).applyMatrix3(_nm).normalize();
      else _n.set(0, 1, 0);
      this.pos.push(_v.x, _v.y, _v.z);
      this.nor.push(_n.x, _n.y, _n.z);
    }
    if (g !== geo) g.dispose();
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** Builds a 14-segment polygonal wheel arch + 3D flared fender lip + dark wheel well liner on both left/right sides. */
function addFenderWithArch(bodyAcc, trimAcc, {
  zStart, zEnd, wheelZ, wheelY, archR, innerX, outerX, yBot, yTopFront, yTopRear
}) {
  const segs = 14;
  const archPts = [];
  for (let i = 0; i <= segs; i++) {
    // From front of wheel (-Z) to rear of wheel (+Z) over the top
    const a = Math.PI - (i / segs) * Math.PI; // PI -> 0
    const az = wheelZ + Math.cos(a) * archR;
    const ay = wheelY + Math.sin(a) * archR;
    archPts.push([az, ay]);
  }

  const topAtZ = (z) => {
    const t = Math.max(0, Math.min(1, (z - zStart) / (zEnd - zStart)));
    return yTopFront + (yTopRear - yTopFront) * t;
  };

  for (const side of [-1, 1]) {
    const xIn = side * innerX;
    const xOut = side * outerX;
    const xFlare = side * (outerX + 0.032);
    const xLip = side * (outerX + 0.050);

    // Front fender block before arch
    const zArchF = archPts[0][0];
    if (zArchF > zStart + 0.02) {
      const yTF = topAtZ(zStart);
      const yTA = topAtZ(zArchF);
      const pts = [
        [zStart, yBot],
        [zArchF, yBot],
        [zArchF, yTA],
        [zStart, yTF]
      ];
      bodyAcc.extrudeSideProfile(pts, xIn, xOut);
    }

    // Rear fender block after arch
    const zArchR = archPts[segs][0];
    if (zEnd > zArchR + 0.02) {
      const yTA = topAtZ(zArchR);
      const yTR = topAtZ(zEnd);
      const pts = [
        [zArchR, yBot],
        [zEnd, yBot],
        [zEnd, yTR],
        [zArchR, yTA]
      ];
      bodyAcc.extrudeSideProfile(pts, xIn, xOut);
    }

    // Arch segments over the wheel + 3D sculpted fender lip
    for (let i = 0; i < segs; i++) {
      const p0 = archPts[i];
      const p1 = archPts[i + 1];
      const yT0 = Math.max(p0[1] + 0.05, topAtZ(p0[0]));
      const yT1 = Math.max(p1[1] + 0.05, topAtZ(p1[0]));
      const quadPts = [
        [p0[0], p0[1]],
        [p1[0], p1[1]],
        [p1[0], yT1],
        [p0[0], yT0]
      ];
      bodyAcc.extrudeSideProfile(quadPts, xIn, xFlare);

      // Raised outer fender flare lip
      const a0 = Math.PI - (i / segs) * Math.PI;
      const a1 = Math.PI - ((i + 1) / segs) * Math.PI;
      const rLip = archR + 0.042;
      const l0 = [wheelZ + Math.cos(a0) * rLip, Math.min(yT0, wheelY + Math.sin(a0) * rLip)];
      const l1 = [wheelZ + Math.cos(a1) * rLip, Math.min(yT1, wheelY + Math.sin(a1) * rLip)];
      const lipPts = [
        [p0[0], p0[1]],
        [p1[0], p1[1]],
        [l1[0], l1[1]],
        [l0[0], l0[1]]
      ];
      bodyAcc.extrudeSideProfile(lipPts, xFlare, xLip);

      // Recessed dark wheel-well liner
      const linerIn = side * (innerX - 0.02);
      const linerOut = side * (outerX - 0.01);
      const rOut = archR + 0.03;
      const o0 = [wheelZ + Math.cos(a0) * rOut, wheelY + Math.sin(a0) * rOut];
      const o1 = [wheelZ + Math.cos(a1) * rOut, wheelY + Math.sin(a1) * rOut];
      if (side > 0) {
        trimAcc.quad([linerIn, p0[1], p0[0]], [linerIn, p1[1], p1[0]], [linerOut, p1[1], p1[0]], [linerOut, p0[1], p0[0]]);
        trimAcc.quad([linerIn, p0[1], p0[0]], [linerIn, o0[1], o0[0]], [linerIn, o1[1], o1[0]], [linerIn, p1[1], p1[0]]);
      } else {
        trimAcc.quad([linerOut, p0[1], p0[0]], [linerOut, p1[1], p1[0]], [linerIn, p1[1], p1[0]], [linerIn, p0[1], p0[0]]);
        trimAcc.quad([linerIn, p1[1], p1[0]], [linerIn, o1[1], o1[0]], [linerIn, o0[1], o0[0]], [linerIn, p0[1], p0[0]]);
      }
    }
  }
}

function buildTireAndRimGeo(spec, rimStyle) {
  const r = spec.wheelRadius;
  const w = spec.isPickup || spec.bodyStyle === 'box_suv' ? 0.30 : 0.28;
  const hw = w * 0.5;
  const rInner = r * 0.62;
  const rMidSide = r * 0.80;
  const rShoulder = r * 0.94;

  // 24-segment sculpted tire via LatheGeometry (revolved around Y, then rotated to X axle)
  const tirePts = [
    new THREE.Vector2(rInner, -hw * 0.84),
    new THREE.Vector2(rMidSide, -hw * 0.99),
    new THREE.Vector2(rShoulder, -hw),
    new THREE.Vector2(r, -hw * 0.72),
    new THREE.Vector2(r, 0),
    new THREE.Vector2(r, hw * 0.72),
    new THREE.Vector2(rShoulder, hw),
    new THREE.Vector2(rMidSide, hw * 0.99),
    new THREE.Vector2(rInner, hw * 0.84)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, 24);
  tireGeo.rotateZ(Math.PI / 2);

  // 3D Multi-Spoke Alloy Rim + Brake Rotor + Lug Nuts
  const rimAcc = new GeoAccumulator();
  const barrelR = rInner * 1.02;
  const barrelGeo = new THREE.CylinderGeometry(barrelR, barrelR, w * 0.82, 20, 1, true);
  barrelGeo.rotateZ(Math.PI / 2);
  rimAcc.addGeometry(barrelGeo);
  barrelGeo.dispose();

  // Outer stepped rim lip rings on both wheel faces
  const lipGeo = new THREE.TorusGeometry(barrelR * 0.96, 0.016, 6, 20);
  lipGeo.rotateY(Math.PI / 2);
  rimAcc.addGeometry(lipGeo, -hw * 0.80, 0, 0);
  rimAcc.addGeometry(lipGeo, hw * 0.80, 0, 0);
  lipGeo.dispose();

  // Inner brake rotor disc
  const dishGeo = new THREE.CylinderGeometry(barrelR * 0.84, barrelR * 0.84, 0.032, 20);
  dishGeo.rotateZ(Math.PI / 2);
  rimAcc.addGeometry(dishGeo, 0, 0, 0);
  dishGeo.dispose();

  // Center hub
  const hubGeo = new THREE.CylinderGeometry(barrelR * 0.25, barrelR * 0.27, w * 0.92, 12);
  hubGeo.rotateZ(Math.PI / 2);
  rimAcc.addGeometry(hubGeo);
  hubGeo.dispose();

  // 5 lug nuts around center hub on both faces
  const lugGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.024, 6);
  lugGeo.rotateZ(Math.PI / 2);
  const lugR = barrelR * 0.16;
  for (const xFace of [-hw * 0.86, hw * 0.86]) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      rimAcc.addGeometry(lugGeo, xFace, Math.cos(a) * lugR, Math.sin(a) * lugR);
    }
  }
  lugGeo.dispose();

  const spokeCount = rimStyle === 'multi_turbine' ? 8 : (rimStyle === 'steelie' ? 6 : 5);
  const spokeThick = rimStyle === 'deep_dish' ? 0.036 : (rimStyle === 'steelie' ? 0.052 : 0.024);
  const spokeLen = barrelR * 0.84;

  // Spokes rendered on both outer faces so left/right wheels both look detailed
  for (const xFace of [-hw * 0.72, hw * 0.72]) {
    for (let i = 0; i < spokeCount; i++) {
      const ang = (i / spokeCount) * Math.PI * 2;
      if (rimStyle === 'five_spoke_star' || rimStyle === 'deep_dish') {
        // Twin split-spoke Y-pattern
        for (const split of [-0.14, 0.14]) {
          const a = ang + split;
          const cy = Math.cos(a) * (spokeLen * 0.54);
          const cz = Math.sin(a) * (spokeLen * 0.54);
          rimAcc.box(xFace, cy, cz, 0.036, spokeLen, spokeThick, a, 0, 0);
        }
      } else {
        const tilt = rimStyle === 'multi_turbine' ? 0.28 : 0;
        const cy = Math.cos(ang) * (spokeLen * 0.52);
        const cz = Math.sin(ang) * (spokeLen * 0.52);
        rimAcc.box(xFace, cy, cz, 0.038, spokeLen, spokeThick, ang + tilt, 0, 0);
      }
    }
  }

  return { tireGeo, rimGeo: rimAcc.build() };
}

function compileVehicleGeometries(typeKey, spec) {
  const profile = getBodyProfile(spec.bodyStyle);
  const aero = spec.aeroKit || {};

  const bodyAcc = new GeoAccumulator();
  const trimAcc = new GeoAccumulator();
  const glassAcc = new GeoAccumulator();
  const hlAcc = new GeoAccumulator();
  const blAcc = new GeoAccumulator();

  const halfW = spec.width * 0.5;
  const halfL = spec.length * 0.5;
  const wz = spec.wheelBase * 0.5;
  const wheelY = spec.wheelRadius;
  const archR = spec.wheelRadius + 0.085;
  const groundClear = Math.max(0.14, spec.wheelRadius - 0.22);

  // Height helper relative to groundClear + chassisH
  const hScale = spec.chassisH / 0.52;
  const yOf = (normY) => groundClear + normY * 0.65 * hScale;

  const coreHalfW = halfW - 0.25;
  const hoodZ = profile.hoodZ * halfL;
  const cowlZ = profile.cowlZ * halfL;
  const rearDeckZ = profile.rearDeckZ * halfL;
  const noseZ = profile.noseZ * halfL;
  const tailZ = profile.tailZ * halfL;

  const yNose = yOf(profile.noseTipY);
  const yHood = yOf(profile.hoodStartY);
  const yCowl = yOf(profile.cowlY);
  const yBelt = yOf(profile.beltY);
  const yRearDeck = yOf(profile.rearDeckY);
  const yTail = yOf(profile.tailY);

  // 1. Central Lofted Body Hull (9-station, 11-point sculpted profile with rocker bevels & shoulder creases)
  const makeHullRing = (z, yBot, yTop, wScale, crown = 0.025) => {
    const w = coreHalfW * wScale;
    const wBot = w * 0.86;
    const wTop = w * (1 - profile.tumblehome * 0.55);
    const wCrown = wTop * 0.62;
    const h = yTop - yBot;
    const yRocker = yBot + h * 0.16;
    const yMid = yBot + h * 0.56;
    const yShoulder = yBot + h * 0.86;
    // 11-point sculpted cross-section ordered CCW from +Z
    return [
      [-wBot, yBot, z],
      [wBot, yBot, z],
      [w * 0.98, yRocker, z],
      [w, yMid, z],
      [w * 0.96, yShoulder, z],
      [wTop, yTop, z],
      [wCrown, yTop + crown * 0.72, z],
      [0, yTop + crown, z],
      [-wCrown, yTop + crown * 0.72, z],
      [-wTop, yTop, z],
      [-w * 0.96, yShoulder, z],
      [-w, yMid, z],
      [-w * 0.98, yRocker, z]
    ];
  };

  const noseTipZ = noseZ - 0.05;
  const hoodMidZ_hull = (hoodZ + cowlZ) * 0.5;
  const yHoodMid_hull = (yHood + yCowl) * 0.5 + 0.012;
  const midCabinZ = (cowlZ + rearDeckZ) * 0.5;
  const yMidCabin = (yCowl + yRearDeck) * 0.5;
  const rearMidZ = (rearDeckZ + tailZ) * 0.5;
  const yRearMid = (yRearDeck + yTail) * 0.5 + 0.008;

  const hullRings = [
    makeHullRing(noseTipZ, groundClear + 0.06, yNose * 0.82, profile.noseW * 0.92, 0.006),
    makeHullRing(noseZ, groundClear + 0.025, yNose, profile.noseW, 0.012),
    makeHullRing(hoodZ, groundClear, yHood, profile.noseW * 1.03, 0.024),
    makeHullRing(hoodMidZ_hull, groundClear, yHoodMid_hull, (profile.noseW + profile.midW) * 0.5, 0.028),
    makeHullRing(cowlZ, groundClear, yCowl, profile.midW, 0.030),
    makeHullRing(midCabinZ, groundClear, yMidCabin, profile.midW, 0.024),
    makeHullRing(rearDeckZ, groundClear, yRearDeck, profile.midW, 0.020),
    makeHullRing(rearMidZ, groundClear + 0.015, yRearMid, (profile.midW + profile.tailW) * 0.5, 0.018),
    makeHullRing(tailZ, groundClear + 0.045, yTail, profile.tailW, 0.012)
  ];

  // For pickup trucks, lower the rear bed floor after rearDeckZ and build raised bed walls
  if (spec.isPickup) {
    hullRings[6] = makeHullRing(rearDeckZ, groundClear, yRearDeck, profile.midW, 0.015);
    hullRings[7] = makeHullRing(rearMidZ, groundClear + 0.02, yRearDeck * 0.62, profile.tailW, 0.0);
    hullRings[8] = makeHullRing(tailZ, groundClear + 0.04, yRearDeck * 0.62, profile.tailW, 0.0);
    // Raised pickup bed side walls & tailgate
    const bedWallH = yRearDeck * 0.42;
    const bedWallY = yRearDeck * 0.62 + bedWallH * 0.5;
    const bedLen = tailZ - rearDeckZ - 0.06;
    const bedCenterZ = (rearDeckZ + tailZ) * 0.5;
    bodyAcc.box(-halfW + 0.10, bedWallY, bedCenterZ, 0.16, bedWallH, bedLen);
    bodyAcc.box(halfW - 0.10, bedWallY, bedCenterZ, 0.16, bedWallH, bedLen);
    bodyAcc.box(0, bedWallY, tailZ - 0.06, spec.width * 0.94, bedWallH, 0.12);
    // Dark bed liner floor
    trimAcc.box(0, yRearDeck * 0.62 + 0.02, bedCenterZ, spec.width * 0.78, 0.04, bedLen - 0.06);
  }

  bodyAcc.loftRings(hullRings, true, true);

  // 2. Sculpted Fenders, 6-segment Wheel Arches & Door Panels
  const frontEndZ = Math.min(cowlZ, -wz + archR + 0.16);
  const rearStartZ = Math.max(rearDeckZ - 0.25, wz - archR - 0.16);

  addFenderWithArch(bodyAcc, trimAcc, {
    zStart: noseZ + 0.05,
    zEnd: frontEndZ,
    wheelZ: -wz,
    wheelY,
    archR,
    innerX: coreHalfW - 0.02,
    outerX: halfW - 0.02,
    yBot: groundClear + 0.02,
    yTopFront: yNose + 0.04,
    yTopRear: yCowl - 0.02
  });

  addFenderWithArch(bodyAcc, trimAcc, {
    zStart: rearStartZ,
    zEnd: tailZ - 0.05,
    wheelZ: wz,
    wheelY,
    archR,
    innerX: coreHalfW - 0.02,
    outerX: halfW - 0.02,
    yBot: groundClear + 0.02,
    yTopFront: yBelt - 0.02,
    yTopRear: yTail + 0.02
  });

  // Sculpted Door Panels, Side Character Molding & Door Handles between front & rear arches
  const doorLen = Math.max(0.4, rearStartZ - frontEndZ);
  const doorCenterZ = (frontEndZ + rearStartZ) * 0.5;
  const doorH = yBelt - groundClear - 0.06;
  const doorY = groundClear + 0.04 + doorH * 0.5;
  const isFourDoor = spec.bodyStyle === 'three_box_sedan' || spec.bodyStyle === 'box_suv';
  for (const side of [-1, 1]) {
    const doorX = side * (coreHalfW + (halfW - coreHalfW) * 0.48);
    const doorThick = halfW - coreHalfW + 0.02;
    bodyAcc.box(doorX, doorY, doorCenterZ, doorThick, doorH, doorLen);

    // Lower rocker trim molding
    trimAcc.box(side * (halfW - 0.01), groundClear + 0.06, doorCenterZ, 0.03, 0.05, doorLen * 0.96);

    // 3D Door handles
    const handleY = yBelt - 0.09;
    const handleX = side * (halfW + 0.008);
    if (isFourDoor) {
      trimAcc.box(handleX, handleY, doorCenterZ - 0.08, 0.028, 0.032, 0.14);
      trimAcc.box(handleX, handleY, doorCenterZ + doorLen * 0.34, 0.028, 0.032, 0.14);
    } else {
      trimAcc.box(handleX, handleY, doorCenterZ + doorLen * 0.18, 0.028, 0.032, 0.15);
    }

    // Side air intake recess on mid-engine / GT cars
    if (profile.sideIntake || aero.sideSkirts === 'flared_intake') {
      trimAcc.box(side * (halfW - 0.03), doorY - 0.03, rearStartZ - 0.18, 0.08, doorH * 0.52, 0.34);
    }
  }

  // 3. Slanted Greenhouse / Cabin (Roof + A/B/C Pillars + Tinted Glass + Side Mirrors)
  const cabinBaseY = yCowl - 0.01;
  const cabinTopY = cabinBaseY + spec.cabinH;
  const baseFrontZ = cowlZ + 0.04;
  const baseRearZ = spec.isPickup ? rearDeckZ - 0.02 : Math.min(tailZ - 0.14, rearDeckZ + 0.22);
  const baseHalfW = Math.min(coreHalfW + 0.12, spec.cabinW * 0.5);

  const roofFrontZ = profile.roofFrontRatio * halfL;
  const roofRearZ = profile.roofRearRatio * halfL;
  const roofHalfW = baseHalfW * profile.roofWidthRatio;

  // Roof cap (3-ring longitudinally crowned)
  const roofThick = 0.065;
  const roofMidZ = (roofFrontZ + roofRearZ) * 0.5;
  const makeRoofRing = (z, lift = 0) => [
    [-roofHalfW, cabinTopY - roofThick + lift, z],
    [roofHalfW, cabinTopY - roofThick + lift, z],
    [roofHalfW * 0.92, cabinTopY + lift, z],
    [0, cabinTopY + 0.025 + lift, z],
    [-roofHalfW * 0.92, cabinTopY + lift, z]
  ];
  const roofRings = [
    makeRoofRing(roofFrontZ, 0),
    makeRoofRing(roofMidZ, 0.018),
    makeRoofRing(roofRearZ, 0)
  ];
  bodyAcc.loftRings(roofRings, true, true);

  // Sunroof glass panel on sport, supercar, sedan & suv
  if (!spec.isPickup && !spec.isPolice) {
    const srLen = Math.min(0.62, (roofRearZ - roofFrontZ) * 0.48);
    if (srLen > 0.25) {
      glassAcc.box(0, cabinTopY + 0.022, roofFrontZ + srLen * 0.65, roofHalfW * 1.15, 0.018, srLen);
    }
  }

  // Shark-fin roof antenna
  if (!spec.isPickup) {
    bodyAcc.box(0, cabinTopY + 0.055, roofRearZ - 0.14, 0.032, 0.065, 0.14, -0.25, 0, 0);
  }

  // Interior cabin silhouette (dashboard cowl, steering wheel & seat headrests)
  const dashZ = baseFrontZ + 0.20;
  const dashY = cabinBaseY + 0.04;
  trimAcc.box(0, dashY, dashZ, baseHalfW * 1.55, 0.14, 0.22);
  const wheelRing = new THREE.TorusGeometry(0.115, 0.018, 6, 12);
  trimAcc.addGeometry(wheelRing, -Math.min(0.34, spec.cabinW * 0.21), dashY + 0.10, dashZ + 0.12, -0.42, 0, 0);
  wheelRing.dispose();
  for (const side of [-1, 1]) {
    const sx = side * Math.min(0.34, spec.cabinW * 0.21);
    const sz = roofMidZ + 0.16;
    trimAcc.box(sx, cabinBaseY + 0.14, sz, 0.30, 0.26, 0.09, 0.14, 0, 0);
    trimAcc.box(sx, cabinBaseY + 0.31, sz + 0.03, 0.16, 0.12, 0.08, 0.08, 0, 0);
  }

  // Windshield wipers at cowl base
  for (const wx of [-0.30, 0.24]) {
    trimAcc.box(wx, cabinBaseY + 0.015, baseFrontZ + 0.03, 0.38, 0.018, 0.024, 0, -0.14, 0.06);
  }

  // Helper to build slanted pillar struts from base [x0, y0, z0] to top [x1, y1, z1]
  const addPillar = (acc, x0, y0, z0, x1, y1, z1, thickX, thickZ) => {
    const mx = (x0 + x1) * 0.5;
    const my = (y0 + y1) * 0.5;
    const mz = (z0 + z1) * 0.5;
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const len = Math.hypot(dx, dy, dz);
    const rx = Math.atan2(dz, dy);
    const rz = -Math.atan2(dx, Math.hypot(dy, dz));
    acc.box(mx, my, mz, thickX, len + 0.03, thickZ, rx, 0, rz);
  };

  for (const side of [-1, 1]) {
    // A-pillar (front windshield frame)
    addPillar(bodyAcc,
      side * (baseHalfW - 0.04), cabinBaseY, baseFrontZ,
      side * (roofHalfW - 0.03), cabinTopY - 0.02, roofFrontZ,
      0.065, 0.075
    );
    // B-pillar (dark trim center divider)
    const bBaseZ = (baseFrontZ + baseRearZ) * 0.45;
    const bTopZ = (roofFrontZ + roofRearZ) * 0.45;
    addPillar(trimAcc,
      side * (baseHalfW - 0.03), cabinBaseY, bBaseZ,
      side * (roofHalfW - 0.02), cabinTopY - 0.03, bTopZ,
      0.045, 0.065
    );
    // C-pillar (rear pillar / flying buttress on fastbacks)
    const cThick = profile.fastback ? 0.12 : 0.085;
    addPillar(bodyAcc,
      side * (baseHalfW - 0.04), cabinBaseY, baseRearZ,
      side * (roofHalfW - 0.03), cabinTopY - 0.02, roofRearZ,
      0.07, cThick
    );

    // Side Mirrors (stalk + aerodynamic housing)
    const mZ = baseFrontZ + 0.18;
    const mY = cabinBaseY + 0.08;
    trimAcc.box(side * (baseHalfW + 0.06), mY - 0.02, mZ, 0.10, 0.035, 0.04);
    bodyAcc.box(side * (baseHalfW + 0.12), mY + 0.01, mZ + 0.02, 0.12, 0.075, 0.085, 0, side * -0.18, 0);
  }

  // Slanted Tinted Glass (Front Windshield, Rear Window, Left/Right Side Windows)
  const gInset = 0.035;
  // Front windshield
  glassAcc.quad(
    [-baseHalfW + gInset, cabinBaseY, baseFrontZ + 0.02],
    [baseHalfW - gInset, cabinBaseY, baseFrontZ + 0.02],
    [roofHalfW - gInset, cabinTopY - 0.03, roofFrontZ + 0.02],
    [-roofHalfW + gInset, cabinTopY - 0.03, roofFrontZ + 0.02]
  );
  // Rear window
  glassAcc.quad(
    [baseHalfW - gInset, cabinBaseY, baseRearZ - 0.02],
    [-baseHalfW + gInset, cabinBaseY, baseRearZ - 0.02],
    [-roofHalfW + gInset, cabinTopY - 0.03, roofRearZ - 0.02],
    [roofHalfW - gInset, cabinTopY - 0.03, roofRearZ - 0.02]
  );
  // Right side window (+X)
  glassAcc.quad(
    [baseHalfW - gInset, cabinBaseY, baseRearZ - 0.04],
    [baseHalfW - gInset, cabinBaseY, baseFrontZ + 0.04],
    [roofHalfW - gInset, cabinTopY - 0.03, roofFrontZ + 0.04],
    [roofHalfW - gInset, cabinTopY - 0.03, roofRearZ - 0.04]
  );
  // Left side window (-X)
  glassAcc.quad(
    [-baseHalfW + gInset, cabinBaseY, baseFrontZ + 0.04],
    [-baseHalfW + gInset, cabinBaseY, baseRearZ - 0.04],
    [-roofHalfW + gInset, cabinTopY - 0.03, roofRearZ - 0.04],
    [-roofHalfW + gInset, cabinTopY - 0.03, roofFrontZ + 0.04]
  );

  // 4. Modular Aero Kit & Exterior Details
  // Front Grille, Horizontal Slats & Lower Bumper Intake
  const grilleH = spec.bodyStyle === 'box_suv' || spec.bodyStyle === 'pickup_truck' ? 0.22 : 0.13;
  const grilleY = groundClear + grilleH * 0.5 + 0.05;
  const grilleW = spec.width * 0.56;
  trimAcc.box(0, grilleY, noseZ - 0.015, grilleW, grilleH, 0.06);
  for (let s = -1; s <= 1; s++) {
    trimAcc.box(0, grilleY + s * (grilleH * 0.28), noseZ - 0.04, grilleW * 0.96, 0.018, 0.03);
  }
  // Side bumper intakes / fog-light housings
  for (const side of [-1, 1]) {
    trimAcc.box(side * (spec.width * 0.35), groundClear + 0.09, noseZ - 0.02, 0.24, 0.08, 0.06, 0, side * 0.14, 0);
  }
  // Rear license plate recess & lower bumper valance
  trimAcc.box(0, groundClear + 0.16, tailZ + 0.02, 0.36, 0.14, 0.03);

  // Front Splitter / Chin Spoiler / Bullbar
  if (aero.frontSplitter === 'carbon_lip') {
    trimAcc.box(0, groundClear + 0.01, noseZ - 0.07, spec.width * 0.97, 0.045, 0.25);
    for (const side of [-1, 1]) {
      trimAcc.box(side * (halfW - 0.03), groundClear + 0.06, noseZ - 0.06, 0.03, 0.10, 0.20);
      trimAcc.box(side * (halfW + 0.01), groundClear + 0.12, noseZ + 0.02, 0.07, 0.02, 0.16, 0.15, 0, side * -0.2);
    }
  } else if (aero.frontSplitter === 'chin_spoiler') {
    trimAcc.box(0, groundClear + 0.02, noseZ - 0.04, spec.width * 0.90, 0.06, 0.16);
  } else if (aero.frontSplitter === 'bullbar') {
    trimAcc.box(0, yNose * 0.72, noseZ - 0.09, spec.width * 0.70, 0.24, 0.08);
    for (const side of [-1, 1]) {
      trimAcc.box(side * 0.36, yNose * 0.76, noseZ - 0.07, 0.06, 0.32, 0.10);
    }
  }

  // Hood Styling (Vents / Power Bulge / Scoop)
  const hoodMidZ = (hoodZ + cowlZ) * 0.5;
  const hoodMidY = (yHood + yCowl) * 0.5 + 0.02;
  const hoodSlope = Math.atan2(yCowl - yHood, cowlZ - hoodZ);
  if (aero.hoodStyle === 'v_ridge_vents') {
    for (const side of [-1, 1]) {
      trimAcc.box(side * 0.30, hoodMidY + 0.01, hoodMidZ, 0.22, 0.03, 0.32, -hoodSlope, 0, 0);
    }
  } else if (aero.hoodStyle === 'power_bulge') {
    bodyAcc.box(0, hoodMidY + 0.03, hoodMidZ, 0.58, 0.08, 0.75, -hoodSlope, 0, 0);
    trimAcc.box(0, hoodMidY + 0.07, hoodMidZ - 0.34, 0.42, 0.05, 0.06, -hoodSlope, 0, 0);
  } else if (aero.hoodStyle === 'scoop') {
    trimAcc.box(0, hoodMidY + 0.06, hoodMidZ + 0.05, 0.36, 0.11, 0.42, -hoodSlope, 0, 0);
  }

  // Side Skirts / Running Boards
  if (aero.sideSkirts === 'flared_intake') {
    for (const side of [-1, 1]) {
      trimAcc.box(side * (halfW + 0.015), groundClear + 0.025, doorCenterZ, 0.08, 0.05, doorLen + 0.08);
    }
  } else if (aero.sideSkirts === 'step_bar') {
    for (const side of [-1, 1]) {
      trimAcc.box(side * (halfW + 0.04), groundClear + 0.04, doorCenterZ, 0.10, 0.05, doorLen * 0.9);
    }
  }

  // Rear Engine Louvers (Mid-Engine Supercars)
  if (aero.rearLouvers) {
    for (let i = 0; i < 4; i++) {
      const lz = rearDeckZ + 0.12 + i * 0.18;
      const ly = yRearDeck - 0.01 - i * 0.022;
      trimAcc.box(0, ly + 0.02, lz, spec.width * 0.48, 0.03, 0.10, 0.16, 0, 0);
    }
  }

  // SUV Roof Rails
  if (aero.roofRails) {
    for (const side of [-1, 1]) {
      trimAcc.box(side * (roofHalfW * 0.78), cabinTopY + 0.04, (roofFrontZ + roofRearZ) * 0.5, 0.04, 0.05, (roofRearZ - roofFrontZ) * 0.85);
    }
  }

  // Spoilers & Wings
  const wingZ = tailZ - 0.16;
  if (aero.spoiler === 'gt_high_wing') {
    const wingY = yTail + 0.30;
    trimAcc.box(0, wingY, wingZ, spec.width * 0.98, 0.04, 0.28, 0.10, 0, 0);
    for (const side of [-1, 1]) {
      trimAcc.box(side * (spec.width * 0.49), wingY - 0.01, wingZ, 0.03, 0.16, 0.32);
      trimAcc.box(side * 0.42, (yTail + wingY) * 0.5, wingZ - 0.02, 0.035, wingY - yTail, 0.12, -0.15, 0, 0);
    }
  } else if (aero.spoiler === 'pedestal_wing') {
    const wingY = yTail + 0.19;
    bodyAcc.box(0, wingY, wingZ, spec.width * 0.90, 0.045, 0.24, 0.08, 0, 0);
    for (const side of [-1, 1]) {
      trimAcc.box(side * 0.42, (yTail + wingY) * 0.5, wingZ, 0.04, wingY - yTail, 0.10);
    }
  } else if (aero.spoiler === 'ducktail') {
    bodyAcc.box(0, yTail + 0.06, tailZ - 0.06, spec.width * 0.88, 0.10, 0.14, -0.35, 0, 0);
  }

  // Rear Diffuser
  if (aero.diffuser === 'quad_fin' || aero.diffuser === 'dual_fin') {
    trimAcc.box(0, groundClear + 0.05, tailZ - 0.02, spec.width * 0.72, 0.10, 0.14);
    const finOffsets = aero.diffuser === 'quad_fin' ? [-0.42, -0.15, 0.15, 0.42] : [-0.28, 0.28];
    for (const fx of finOffsets) {
      trimAcc.box(fx, groundClear + 0.05, tailZ + 0.02, 0.03, 0.11, 0.14);
    }
  }

  // Exhaust Tips (14-segment sculpted pipes)
  const exY = groundClear + 0.09;
  const exZ = tailZ + 0.03;
  const addExhaust = (x) => {
    const pipe = new THREE.CylinderGeometry(0.044, 0.048, 0.13, 14, 1, true);
    pipe.rotateX(Math.PI / 2);
    trimAcc.addGeometry(pipe, x, exY, exZ);
    pipe.dispose();
    const bore = new THREE.CylinderGeometry(0.034, 0.034, 0.04, 12);
    bore.rotateX(Math.PI / 2);
    trimAcc.addGeometry(bore, x, exY, exZ + 0.03);
    bore.dispose();
  };
  if (aero.exhaust === 'center_dual') {
    addExhaust(-0.08); addExhaust(0.08);
  } else if (aero.exhaust === 'quad_sport') {
    addExhaust(-0.62); addExhaust(-0.50); addExhaust(0.50); addExhaust(0.62);
  } else if (aero.exhaust === 'dual_outer') {
    addExhaust(-0.56); addExhaust(0.56);
  } else {
    addExhaust(-0.52);
  }

  // 5. Multi-Element Headlights & Taillights with Dark Recessed Housings
  const hlY = yNose + 0.03;
  const hlZ = noseZ - 0.02;
  const hlX = spec.width * 0.34;
  if (aero.headlightStyle === 'aggressive_led') {
    for (const side of [-1, 1]) {
      trimAcc.box(side * hlX, hlY, hlZ + 0.015, 0.42, 0.10, 0.06, 0, side * 0.18, side * 0.14);
      hlAcc.box(side * hlX, hlY + 0.012, hlZ - 0.01, 0.38, 0.032, 0.05, 0, side * 0.18, side * 0.14);
      hlAcc.box(side * (hlX - 0.06 * side), hlY - 0.018, hlZ - 0.012, 0.18, 0.025, 0.05, 0, side * 0.18, side * 0.14);
    }
  } else if (aero.headlightStyle === 'angled_led') {
    for (const side of [-1, 1]) {
      trimAcc.box(side * hlX, hlY, hlZ + 0.015, 0.38, 0.12, 0.06, 0, side * 0.12, side * 0.08);
      hlAcc.box(side * hlX, hlY, hlZ - 0.01, 0.34, 0.055, 0.05, 0, side * 0.12, side * 0.08);
      hlAcc.box(side * hlX, hlY - 0.035, hlZ - 0.012, 0.32, 0.018, 0.05, 0, side * 0.12, side * 0.08);
    }
  } else if (aero.headlightStyle === 'truck_stacked') {
    for (const side of [-1, 1]) {
      trimAcc.box(side * hlX, hlY + 0.05, hlZ + 0.015, 0.28, 0.22, 0.06);
      hlAcc.box(side * hlX, hlY + 0.10, hlZ - 0.008, 0.23, 0.07, 0.05);
      hlAcc.box(side * hlX, hlY, hlZ - 0.008, 0.23, 0.07, 0.05);
    }
  } else {
    for (const side of [-1, 1]) {
      trimAcc.box(side * hlX, hlY, hlZ + 0.015, 0.36, 0.14, 0.06);
      const lamp = new THREE.CylinderGeometry(0.048, 0.048, 0.04, 14);
      lamp.rotateX(Math.PI / 2);
      hlAcc.addGeometry(lamp, side * (hlX - 0.08 * side), hlY, hlZ - 0.008);
      hlAcc.addGeometry(lamp, side * (hlX + 0.06 * side), hlY, hlZ - 0.008);
      lamp.dispose();
    }
  }

  const blY = yTail - 0.08;
  const blZ = tailZ + 0.02;
  if (aero.taillightStyle === 'lightbar_strip') {
    trimAcc.box(0, blY, blZ - 0.01, spec.width * 0.88, 0.09, 0.05);
    blAcc.box(0, blY, blZ + 0.006, spec.width * 0.84, 0.045, 0.04);
  } else if (aero.taillightStyle === 'dual_round') {
    for (const side of [-1, 1]) {
      trimAcc.box(side * 0.64, blY, blZ - 0.01, 0.34, 0.14, 0.05);
      const lamp = new THREE.CylinderGeometry(0.055, 0.055, 0.05, 14);
      lamp.rotateX(Math.PI / 2);
      blAcc.addGeometry(lamp, side * 0.56, blY, blZ + 0.004);
      blAcc.addGeometry(lamp, side * 0.72, blY, blZ + 0.004);
      lamp.dispose();
    }
  } else if (aero.taillightStyle === 'vertical') {
    for (const side of [-1, 1]) {
      trimAcc.box(side * (halfW - 0.14), blY, blZ - 0.01, 0.15, 0.30, 0.05);
      blAcc.box(side * (halfW - 0.14), blY, blZ + 0.006, 0.11, 0.25, 0.04);
    }
  } else {
    for (const side of [-1, 1]) {
      trimAcc.box(side * (spec.width * 0.34), blY, blZ - 0.01, 0.42, 0.11, 0.05, 0, side * -0.10, 0);
      blAcc.box(side * (spec.width * 0.34), blY + 0.016, blZ + 0.006, 0.38, 0.032, 0.04, 0, side * -0.10, 0);
      blAcc.box(side * (spec.width * 0.34), blY - 0.022, blZ + 0.006, 0.36, 0.024, 0.04, 0, side * -0.10, 0);
    }
  }

  const { tireGeo, rimGeo } = buildTireAndRimGeo(spec, aero.rimStyle || 'five_spoke_star');

  return {
    bodyGeo: bodyAcc.build(),
    trimGeo: trimAcc.build(),
    glassGeo: glassAcc.build(),
    hlGeo: hlAcc.build(),
    blGeo: blAcc.build(),
    tireGeo,
    rimGeo,
    cabinTopY,
    cabinBaseY,
    roofMidZ: (roofFrontZ + roofRearZ) * 0.5,
    hlY,
    noseZ,
    baseY: (groundClear + yBelt) * 0.5
  };
}

/**
 * Builds a seated V2 humanoid rig posed for driving inside the vehicle cabin.
 * Hides lower body/legs so they never clip through low-slung vehicle floor pans.
 */
function createSeatedDriverRig(spec, geos, role = 'civilian') {
  const rig = createHumanoid({ role, forceProcedural: true });

  if (rig.leftLeg) rig.leftLeg.visible = false;
  if (rig.rightLeg) rig.rightLeg.visible = false;
  if (rig.hips) rig.hips.visible = false;

  // Pose torso, head, and arms reaching forward toward the steering wheel
  rig.torso.position.y = 0;
  rig.torso.rotation.set(-0.08, 0, 0);
  if (rig.head) rig.head.rotation.set(0.06, 0, 0);

  if (rig.leftArm) rig.leftArm.rotation.set(0.62, -0.16, -0.08);
  if (rig.rightArm) rig.rightArm.rotation.set(0.62, 0.16, 0.08);
  if (rig.leftForearm) rig.leftForearm.rotation.set(0.72, 0, 0);
  if (rig.rightForearm) rig.rightForearm.rotation.set(0.72, 0, 0);

  rig.root.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = false;
      obj.receiveShadow = false;
    }
  });

  // Scale and position so head/hair/cap sits comfortably below the roof liner
  const driverScale = Math.min(0.90, Math.max(0.78, spec.cabinH / 0.48));
  const cabinTopY = geos.cabinBaseY + spec.cabinH;
  const seatX = -Math.min(0.34, spec.cabinW * 0.21);
  const seatY = (cabinTopY - 0.05) - 0.69 * driverScale;
  const seatZ = geos.roofMidZ - 0.02;

  rig.root.position.set(seatX, seatY, seatZ);
  rig.root.scale.setScalar(driverScale);

  return rig;
}

export function buildVehicleModelV2(typeKey, spec, bodyColor, headlightTex) {
  if (!SharedVehicleGeo.has(typeKey)) {
    SharedVehicleGeo.set(typeKey, compileVehicleGeometries(typeKey, spec));
  }
  const geos = SharedVehicleGeo.get(typeKey);

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyColor,
    roughness: 0.28,
    metalness: 0.68,
    flatShading: true
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x181b20,
    roughness: 0.78,
    metalness: 0.2,
    flatShading: true
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x16222f,
    roughness: 0.12,
    metalness: 0.88,
    transparent: true,
    opacity: 0.78
  });

  const bodyMesh = new THREE.Mesh(geos.bodyGeo, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyGroup.add(bodyMesh);

  const trimMesh = new THREE.Mesh(geos.trimGeo, trimMat);
  trimMesh.castShadow = true;
  trimMesh.receiveShadow = true;
  bodyGroup.add(trimMesh);

  const glassMesh = new THREE.Mesh(geos.glassGeo, glassMat);
  bodyGroup.add(glassMesh);

  // Articulated Rear Trunk Lid / Pickup Tailgate (opens smoothly when loading/unloading bodies)
  const trunkLidPivot = new THREE.Group();
  const halfL = spec.length * 0.5;
  if (spec.isPickup) {
    // Hinged rear tailgate that drops open downward
    const gateW = spec.width * 0.82;
    const gateH = spec.chassisH * 0.52;
    trunkLidPivot.position.set(0, geos.baseY - 0.14, halfL - 0.03);
    const gateMesh = new THREE.Mesh(new THREE.BoxGeometry(gateW, gateH, 0.06), bodyMat);
    gateMesh.position.set(0, gateH * 0.5, 0);
    gateMesh.castShadow = true;
    const handleBar = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.08), trimMat);
    handleBar.position.set(0, gateH - 0.06, 0.01);
    trunkLidPivot.add(gateMesh, handleBar);
  } else {
    // Hinged rear deck trunk lid that swings upward
    const lidW = spec.width * 0.76;
    const lidL = Math.min(0.72, spec.length * 0.16);
    trunkLidPivot.position.set(0, geos.cabinBaseY + 0.02, halfL - lidL - 0.08);
    const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(lidW, 0.05, lidL), bodyMat);
    lidMesh.position.set(0, 0.01, lidL * 0.5);
    lidMesh.castShadow = true;
    const lipTrim = new THREE.Mesh(new THREE.BoxGeometry(lidW * 0.94, 0.035, 0.05), trimMat);
    lipTrim.position.set(0, 0.01, lidL - 0.02);
    trunkLidPivot.add(lidMesh, lipTrim);
  }
  bodyGroup.add(trunkLidPivot);

  // Articulated Curb-Side Transit Doors for Buses (instant fallback + GLB swap pivot)
  let doorFrontPivot = null;
  let doorRearPivot = null;
  let doorFrontBasePos = null;
  let doorRearBasePos = null;
  if (spec.isBus) {
    const dH = 1.95;
    const dY = 1.42;
    const dX = spec.width * 0.5 - 0.02;
    const dFrontZ = spec.doorFrontZ ?? -4.15;
    const dRearZ = spec.doorRearZ ?? 0.85;

    doorFrontPivot = new THREE.Group();
    doorFrontBasePos = new THREE.Vector3(dX, dY, dFrontZ);
    doorFrontPivot.position.copy(doorFrontBasePos);
    doorFrontPivot.add(new THREE.Mesh(new THREE.BoxGeometry(0.08, dH, 1.12), glassMat));
    bodyGroup.add(doorFrontPivot);

    doorRearPivot = new THREE.Group();
    doorRearBasePos = new THREE.Vector3(dX, dY, dRearZ);
    doorRearPivot.position.copy(doorRearBasePos);
    doorRearPivot.add(new THREE.Mesh(new THREE.BoxGeometry(0.08, dH, 1.12), glassMat));
    bodyGroup.add(doorRearPivot);
  }

  // Seated V2 humanoid driver
  const driverGroup = new THREE.Group();
  let currentDriverRole = spec.isPolice ? 'police' : 'civilian';
  let driverRig = createSeatedDriverRig(spec, geos, currentDriverRole);
  driverGroup.add(driverRig.root);
  driverGroup.visible = false;
  bodyGroup.add(driverGroup);

  // Headlights, Taillights, Volumetric Beam Cones & SpotLight
  const hlMat = new THREE.MeshBasicMaterial({ color: 0xfff8d6 });
  const blMat = new THREE.MeshBasicMaterial({ color: 0x990011 });
  const hlMesh = new THREE.Mesh(geos.hlGeo, hlMat);
  const blMesh = new THREE.Mesh(geos.blGeo, blMat);
  bodyGroup.add(hlMesh, blMesh);

  const headlightGroup = new THREE.Group();
  bodyGroup.add(headlightGroup);

  const beamLen = 9.0;
  const beamGeo = new THREE.ConeGeometry(1.5, beamLen, 16, 1, true);
  beamGeo.translate(0, -beamLen * 0.5, 0);
  beamGeo.rotateX(Math.PI / 2);
  const beamMat = createLightBeamMaterial({ color: 0xfff1c8, intensity: 0.22, lengthFalloff: 1.6, edgeFalloff: 2.0 });

  [-spec.width * 0.34, spec.width * 0.34].forEach((lx) => {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(lx, geos.hlY, geos.noseZ - 0.04);
    beam.rotation.x = -0.075;
    headlightGroup.add(beam);
  });

  const poolW = spec.width * 2.55;
  const poolL = 13.0;
  const poolGeo = new THREE.PlaneGeometry(poolW, poolL);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({
    map: headlightTex,
    color: 0xfff7d6,
    transparent: true,
    opacity: 0.52,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2
  });
  const groundPool = new THREE.Mesh(poolGeo, poolMat);
  groundPool.position.set(0, 0.03, -spec.length / 2 - poolL * 0.5 + 0.2);
  groundPool.renderOrder = 1;
  root.add(groundPool);

  const spotLight = new THREE.SpotLight(0xfff5d6, 26, 38, Math.PI * 0.28, 0.55, 1.2);
  spotLight.position.set(0, geos.hlY + 0.08, geos.noseZ - 0.05);
  spotLight.castShadow = false;
  const spotTarget = new THREE.Object3D();
  spotTarget.position.set(0, -0.5, -spec.length / 2 - 18);
  bodyGroup.add(spotLight, spotTarget);
  spotLight.target = spotTarget;

  // Police Interceptor white doors & sleek aerodynamic lightbar
  let policeRed = null, policeBlue = null;
  if (spec.isPolice) {
    const doorMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f7, roughness: 0.35, flatShading: true });
    [-spec.width / 2 + 0.01, spec.width / 2 - 0.01].forEach((dx) => {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.03, spec.chassisH * 0.72, 1.55), doorMat);
      door.position.set(dx, geos.baseY, 0.04);
      bodyGroup.add(door);
    });
    const barY = geos.cabinTopY + 0.06;
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.07, 0.22), trimMat);
    barBase.position.set(0, barY, geos.roofMidZ);
    bodyGroup.add(barBase);

    policeRed = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.09, 0.20), new THREE.MeshBasicMaterial({ color: 0xff1122 }));
    policeRed.position.set(-0.31, barY + 0.01, geos.roofMidZ);
    bodyGroup.add(policeRed);

    policeBlue = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.09, 0.20), new THREE.MeshBasicMaterial({ color: 0x1177ff }));
    policeBlue.position.set(0.31, barY + 0.01, geos.roofMidZ);
    bodyGroup.add(policeBlue);
  }

  // 4 Sculpted Wheels (smooth 24-seg chamfered tire + 20-seg 3D spoke rim)
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x181a1e, roughness: 0.88, flatShading: false });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd8dce0, metalness: 0.85, roughness: 0.22, flatShading: false });

  const wx = spec.width * 0.5 - 0.06;
  const wz = spec.wheelBase * 0.5;
  const wheelCoords = [
    { x: -wx, z: -wz, isFront: true },
    { x: wx, z: -wz, isFront: true },
    { x: -wx, z: wz, isFront: false },
    { x: wx, z: wz, isFront: false }
  ];
  const wheels = [];
  let frontL = null, frontR = null;

  wheelCoords.forEach((wc) => {
    const wg = new THREE.Group();
    wg.position.set(wc.x, spec.wheelRadius, wc.z);
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(geos.tireGeo, tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(geos.rimGeo, rimMat);
    spin.add(tire, rim);
    wg.add(spin);
    root.add(wg);
    wheels.push({ group: wg, spin, isFront: wc.isFront });
    if (wc.isFront && wc.x < 0) frontL = wg;
    if (wc.isFront && wc.x > 0) frontR = wg;
  });

  const modelObj = {
    root,
    bodyGroup,
    chassis: bodyMesh,
    bodyMat,
    brakeMat: blMat,
    headlightMat: hlMat,
    headlightGroup,
    groundPool,
    spotLight,
    spotTarget,
    driverGroup,
    get driverRig() {
      return driverRig;
    },
    setDriverRole(role) {
      if (role === currentDriverRole) return;
      currentDriverRole = role;
      driverGroup.clear();
      driverRig = createSeatedDriverRig(spec, geos, role);
      driverGroup.add(driverRig.root);
    },
    wheels,
    frontL,
    frontR,
    policeRed,
    policeBlue,
    trunkLidPivot,
    doorFrontPivot,
    doorRearPivot,
    doorFrontBasePos,
    doorRearBasePos,
    spec
  };

  return modelObj;
}
