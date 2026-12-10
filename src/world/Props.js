import * as THREE from 'three';
import { GeoBuilder } from './GeoBuilder.js';
import { createLightBeamMaterial } from './LightBeamMaterial.js';

// Instanced low-poly street furniture & vegetation. Each prop type is one merged
// vertex-coloured geometry drawn with a single InstancedMesh.

let cachedLampPoolTex = null;
let cachedLeafTex = null;

function getLeafClusterTexture() {
  if (cachedLeafTex) return cachedLeafTex;
  if (typeof document === 'undefined') return null;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s; c.height = s;
  const g = c.getContext('2d');
  g.clearRect(0, 0, s, s);

  let seed = 4242;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  // Draw organic radial cluster of crisp stylized leaves (white-grey values for vertexColor tinting)
  for (let i = 0; i < 52; i++) {
    const ring = i < 16 ? 0.25 : (i < 36 ? 0.55 : 0.80);
    const a = (i / 52) * Math.PI * 2 + (rnd() - 0.5) * 0.45;
    const dist = ring * 82 * (0.72 + rnd() * 0.42);
    const cx = s * 0.5 + Math.cos(a) * dist;
    const cy = s * 0.5 + Math.sin(a) * dist;
    const len = 24 + rnd() * 16;
    const wid = 13 + rnd() * 7;
    const rot = a + (rnd() - 0.5) * 1.1;

    g.save();
    g.translate(cx, cy);
    g.rotate(rot);

    const shade = Math.round(205 + rnd() * 50);
    g.fillStyle = `rgb(${shade}, ${Math.min(255, shade + 6)}, ${Math.max(185, shade - 10)})`;
    g.beginPath();
    g.moveTo(-len * 0.5, 0);
    g.quadraticCurveTo(0, -wid, len * 0.55, 0);
    g.quadraticCurveTo(0, wid, -len * 0.5, 0);
    g.fill();

    // Subtle crisp leaf highlight vein
    g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(-len * 0.35, 0);
    g.lineTo(len * 0.38, 0);
    g.stroke();
    g.restore();
  }

  cachedLeafTex = new THREE.CanvasTexture(c);
  cachedLeafTex.colorSpace = THREE.SRGBColorSpace;
  return cachedLeafTex;
}

function buildLeafCanopyGeo(lobes) {
  const pos = [];
  const nor = [];
  const col = [];
  const uv = [];
  const cTop = new THREE.Color(0x88d44e); // backlit lime-emerald crown tips
  const cMid = new THREE.Color(0x3f9144); // lush mid foliage
  const cBot = new THREE.Color(0x204d30); // deep shaded emerald core
  const tmpC = new THREE.Color();

  // Compute bounding center + y range for smooth vertical/radial shading
  let minY = Infinity, maxY = -Infinity;
  let avgX = 0, avgY = 0, avgZ = 0;
  for (const lb of lobes) {
    avgX += lb.x; avgY += lb.y; avgZ += lb.z;
    minY = Math.min(minY, lb.y - lb.r);
    maxY = Math.max(maxY, lb.y + lb.r);
  }
  avgX /= lobes.length; avgY /= lobes.length; avgZ /= lobes.length;
  const spanY = Math.max(0.5, maxY - minY);

  const pushVert = (vx, vy, vz, u, v) => {
    pos.push(vx, vy, vz);
    uv.push(u, v);
    // Outward spherical normal biased gently upward for soft anime canopy lighting
    const nx = vx - avgX, ny = (vy - avgY) + 0.55, nz = vz - avgZ;
    const len = Math.hypot(nx, ny, nz) || 1;
    nor.push(nx / len, ny / len, nz / len);
    const hT = Math.max(0, Math.min(1, (vy - minY) / spanY));
    if (hT < 0.48) tmpC.copy(cBot).lerp(cMid, hT / 0.48);
    else tmpC.copy(cMid).lerp(cTop, (hT - 0.48) / 0.52);
    col.push(tmpC.r, tmpC.g, tmpC.b);
  };

  const qOrder = [0, 1, 2, 0, 2, 3];
  const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];

  lobes.forEach((lb, li) => {
    const count = 8;
    for (let k = 0; k < count; k++) {
      const yaw = (k / count) * Math.PI + li * 0.7;
      const tilt = ((k % 3) - 1) * 0.42;
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const ct = Math.cos(tilt), st = Math.sin(tilt);
      const hw = lb.r * (0.95 + (k % 2) * 0.18);
      const hh = lb.r * (0.85 + ((k + 1) % 2) * 0.2);

      // Local quad corners rotated by yaw + tilt around lobe center
      const pts = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([lx, ly]) => {
        const y1 = ly * ct;
        const z1 = -ly * st;
        const wx = lx * cy + z1 * sy;
        const wz = -lx * sy + z1 * cy;
        return [lb.x + wx, lb.y + y1, lb.z + wz];
      });

      for (const idx of qOrder) {
        pushVert(pts[idx][0], pts[idx][1], pts[idx][2], uvs[idx][0], uvs[idx][1]);
      }
    }
  });

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

function getStreetLampPoolTexture() {
  if (cachedLampPoolTex) return cachedLampPoolTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 62);
  grad.addColorStop(0.0, 'rgba(255, 242, 175, 0.95)');
  grad.addColorStop(0.2, 'rgba(255, 225, 130, 0.65)');
  grad.addColorStop(0.5, 'rgba(255, 200, 90, 0.26)');
  grad.addColorStop(0.8, 'rgba(255, 180, 60, 0.08)');
  grad.addColorStop(1.0, 'rgba(255, 180, 60, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  cachedLampPoolTex = new THREE.CanvasTexture(c);
  cachedLampPoolTex.colorSpace = THREE.SRGBColorSpace;
  return cachedLampPoolTex;
}

function buildPropGeometries() {
  const G = {};
  const cyl = (rt, rb, h, s = 6) => new THREE.CylinderGeometry(rt, rb, h, s);

  // Street lamp
  let b = new GeoBuilder();
  b.geometry(cyl(0.09, 0.13, 7), 0x3b3f45, 0, 3.5, 0);
  b.box(0, 7.0, -0.9, 0.12, 0.12, 1.9, 0x3b3f45);
  G.lamp = b.build();
  G.streetLampBulb = new THREE.BoxGeometry(0.52, 0.22, 0.85);

  const beamH = 6.7;
  const beamGeo = new THREE.ConeGeometry(3.0, beamH, 20, 1, true);
  beamGeo.translate(0, -beamH * 0.5, 0); // apex at (0, 0, 0), opens downward
  G.streetLampBeam = beamGeo;

  const poolGeo = new THREE.PlaneGeometry(8.5, 8.5);
  poolGeo.rotateX(-Math.PI / 2);
  G.streetLampPool = poolGeo;

  // Traffic light housing (lamp is a separate instanced mesh)
  b = new GeoBuilder();
  b.geometry(cyl(0.1, 0.12, 4.2), 0x2d3035, 0, 2.1, 0);
  b.box(0, 4.6, 0, 0.42, 1.2, 0.36, 0x1d1f23);
  b.box(0, 4.6, -0.2, 0.5, 1.3, 0.04, 0xf0c419);
  G.trafficLight = b.build();
  G.trafficLamp = new THREE.BoxGeometry(0.26, 0.26, 0.06);

  // Deciduous tree (trunk + branches in G.tree, alpha-cutout leaf clusters in G.treeCanopy)
  b = new GeoBuilder();
  b.geometry(cyl(0.16, 0.25, 2.7, 6), 0x6b4a2f, 0, 1.35, 0);
  b.geometry(cyl(0.08, 0.13, 1.4, 5), 0x6b4a2f, 0.35, 2.8, 0.15, 0, 0, -0.45);
  b.geometry(cyl(0.08, 0.12, 1.3, 5), 0x6b4a2f, -0.35, 2.75, -0.15, 0, 0, 0.45);
  G.tree = b.build();
  G.treeCanopy = buildLeafCanopyGeo([
    { x: 0.0, y: 3.7, z: 0.0, r: 1.95 },
    { x: 0.65, y: 4.5, z: 0.35, r: 1.45 },
    { x: -0.75, y: 4.2, z: -0.45, r: 1.35 },
    { x: 0.1, y: 5.0, z: -0.2, r: 1.2 }
  ]);

  // Curb-side street tree with cast-iron tree grate (downtown / midtown sidewalks).
  // Tall clear trunk + layered sunlit foliage crown so it never clips vehicles or pedestrians' heads.
  b = new GeoBuilder();
  // grate: dark iron frame ring (4 strips) + soil centre, non-overlapping (no z-fighting)
  const gy = 0.012, gH = 0.7, gIn = 0.5;
  b.quad([-gH, gy, gH], [gH, gy, gH], [gH, gy, gIn], [-gH, gy, gIn], 0x2a2c30);
  b.quad([-gH, gy, -gIn], [gH, gy, -gIn], [gH, gy, -gH], [-gH, gy, -gH], 0x2a2c30);
  b.quad([-gH, gy, gIn], [-gIn, gy, gIn], [-gIn, gy, -gIn], [-gH, gy, -gIn], 0x2a2c30);
  b.quad([gIn, gy, gIn], [gH, gy, gIn], [gH, gy, -gIn], [gIn, gy, -gIn], 0x2a2c30);
  b.quad([-gIn, gy, gIn], [gIn, gy, gIn], [gIn, gy, -gIn], [-gIn, gy, -gIn], 0x4a3a2a);
  b.geometry(cyl(0.11, 0.15, 3.4, 6), 0x5e4630, 0, 1.7, 0);
  b.geometry(cyl(0.06, 0.09, 1.1, 5), 0x5e4630, 0.25, 3.3, 0.1, 0, 0, -0.4);
  b.geometry(cyl(0.06, 0.09, 1.0, 5), 0x5e4630, -0.25, 3.2, -0.1, 0, 0, 0.4);
  G.streetTree = b.build();
  G.streetTreeCanopy = buildLeafCanopyGeo([
    { x: 0.0, y: 4.15, z: 0.0, r: 1.55 },
    { x: 0.45, y: 4.9, z: 0.25, r: 1.15 },
    { x: -0.45, y: 4.65, z: -0.3, r: 1.1 }
  ]);

  // Palm tree
  b = new GeoBuilder();
  for (let i = 0; i < 4; i++) {
    b.geometry(cyl(0.17 - i * 0.02, 0.2 - i * 0.02, 2.2, 6), 0x8a6a45, i * 0.12, 1.1 + i * 2.1, 0, 0, 0, -0.05);
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const leaf = new THREE.ConeGeometry(0.45, 3.2, 4);
    b.geometry(leaf, i % 2 ? 0x3c8f3a : 0x2f7a35,
      0.48 + Math.sin(a) * 1.3, 8.6, Math.cos(a) * 1.3,
      Math.cos(a) * 1.25, 0, -Math.sin(a) * 1.25, 1, 1, 0.25);
  }
  b.geometry(new THREE.IcosahedronGeometry(0.4, 0), 0x6b5030, 0.48, 8.7, 0);
  G.palm = b.build();

  // Bush
  b = new GeoBuilder();
  b.geometry(new THREE.IcosahedronGeometry(0.9, 0), 0x3d8a3a, 0, 0.6, 0, 0, 0, 0, 1.3, 0.8, 1.1);
  G.bush = b.build();

  // Bench
  b = new GeoBuilder();
  b.box(0, 0.45, 0, 1.8, 0.08, 0.5, 0x8b5a2b);
  b.box(0, 0.8, 0.22, 1.8, 0.4, 0.06, 0x8b5a2b);
  b.box(-0.8, 0.22, 0, 0.08, 0.45, 0.45, 0x333333);
  b.box(0.8, 0.22, 0, 0.08, 0.45, 0.45, 0x333333);
  G.bench = b.build();

  // Fire hydrant
  b = new GeoBuilder();
  b.geometry(cyl(0.14, 0.17, 0.7, 6), 0xd42a1e, 0, 0.35, 0);
  b.geometry(new THREE.SphereGeometry(0.15, 6, 4), 0xd42a1e, 0, 0.72, 0);
  b.box(0, 0.45, 0, 0.45, 0.1, 0.1, 0xb0201a);
  G.hydrant = b.build();

  // Trash bin
  b = new GeoBuilder();
  b.geometry(cyl(0.3, 0.26, 0.95, 8), 0x2f5d3a, 0, 0.47, 0);
  b.geometry(cyl(0.33, 0.33, 0.06, 8), 0x1f3d27, 0, 0.97, 0);
  G.bin = b.build();

  // Fountain (park centrepiece)
  b = new GeoBuilder();
  b.geometry(cyl(4.5, 4.8, 0.7, 12), 0xc9c2b2, 0, 0.35, 0);
  b.geometry(cyl(4.0, 4.0, 0.1, 12), 0x3fa9d6, 0, 0.62, 0);
  b.geometry(cyl(0.5, 0.7, 2.2, 8), 0xc9c2b2, 0, 1.4, 0);
  b.geometry(cyl(1.5, 1.2, 0.3, 10), 0xc9c2b2, 0, 2.5, 0);
  b.geometry(cyl(1.3, 1.3, 0.05, 10), 0x5cc2ea, 0, 2.66, 0);
  G.fountain = b.build();

  // GTA VI Vice-Dale Metro Mule Bus Stop Shelter (glass/steel canopy + bench + backlit ad box)
  b = new GeoBuilder();
  // Rear steel posts & horizontal canopy
  b.box(-1.85, 1.35, 0.55, 0.10, 2.70, 0.10, 0x263238);
  b.box( 1.85, 1.35, 0.55, 0.10, 2.70, 0.10, 0x263238);
  b.box( 0.0,  1.35, 0.55, 0.08, 2.70, 0.08, 0x263238);
  // Roof canopy + cyan Vice-Dale accent fascia
  b.box( 0.0,  2.74, -0.05, 4.10, 0.14, 1.55, 0x37474f);
  b.box( 0.0,  2.76, -0.84, 4.12, 0.12, 0.06, 0x00e5ff);
  // Tinted glass rear wall & illuminated right ad-panel
  b.box( 0.0,  1.45, 0.52, 3.60, 2.10, 0.05, 0x54728c);
  b.box( 1.88, 1.35, -0.02, 0.18, 2.15, 1.12, 0x1e293b);
  b.box( 1.78, 1.35, -0.02, 0.04, 1.75, 0.90, 0x38bdf8);
  // Integrated commuter bench
  b.box(-0.35, 0.48, 0.18, 2.35, 0.09, 0.46, 0x94a3b8);
  b.box(-1.35, 0.24, 0.18, 0.08, 0.48, 0.40, 0x263238);
  b.box( 0.65, 0.24, 0.18, 0.08, 0.48, 0.40, 0x263238);
  G.busShelter = b.build();

  // Bus Stop Route Totem Sign Pole
  b = new GeoBuilder();
  b.geometry(cyl(0.055, 0.065, 3.2, 6), 0x334155, 0, 1.6, 0);
  b.box(0, 2.78, 0, 0.54, 0.72, 0.10, 0x0f172a);
  b.box(0, 2.98, 0, 0.56, 0.14, 0.12, 0x00e5ff);
  b.box(0, 2.66, -0.055, 0.44, 0.36, 0.02, 0xf59e0b);
  G.busSignTotem = b.build();

  // Concrete Japanese Utility Pole (cross-arms, ceramic insulators, transformer, hazard wrap & street plaque)
  b = new GeoBuilder();
  b.geometry(cyl(0.13, 0.20, 9.2, 8), 0xc4c9cf, 0, 4.6, 0);
  // Yellow & black hazard wrap bands near eye level
  b.geometry(cyl(0.198, 0.202, 0.28, 8), 0xf0be26, 0, 1.05, 0);
  b.geometry(cyl(0.195, 0.198, 0.22, 8), 0x1d2126, 0, 1.30, 0);
  b.geometry(cyl(0.192, 0.195, 0.28, 8), 0xf0be26, 0, 1.55, 0);
  b.geometry(cyl(0.189, 0.192, 0.22, 8), 0x1d2126, 0, 1.80, 0);
  // Vertical blue-and-white Japanese street-name plaque facing -Z
  b.box(0, 2.45, -0.20, 0.22, 0.95, 0.05, 0x1d4e89);
  b.box(0, 2.48, -0.228, 0.16, 0.82, 0.015, 0xf4f7fa);
  // Pole-mounted cylindrical transformer drum
  b.geometry(cyl(0.24, 0.24, 0.85, 8), 0x9aa2ab, 0.26, 6.85, 0);
  b.box(0.13, 6.9, 0, 0.24, 0.12, 0.12, 0x5c646d);
  // Two galvanized steel cross-arms + 3 ceramic insulators each
  for (const armY of [7.9, 8.7]) {
    b.box(0, armY, 0, 1.85, 0.08, 0.08, 0x6f7780);
    for (const ix of [-0.78, 0.0, 0.78]) {
      b.geometry(cyl(0.035, 0.045, 0.16, 6), 0xf1f5f9, ix, armY + 0.10, 0);
    }
  }
  G.utilityPole = b.build();

  // Vintage wrought-iron street lantern (Sakura Avenue)
  b = new GeoBuilder();
  b.geometry(cyl(0.06, 0.11, 4.4, 8), 0x1e242b, 0, 2.2, 0);
  b.geometry(cyl(0.14, 0.18, 0.45, 8), 0x262d36, 0, 0.22, 0);
  b.box(0, 4.35, -0.35, 0.08, 0.08, 0.78, 0x1e242b);
  // Lantern top cap & bottom base
  b.geometry(new THREE.ConeGeometry(0.26, 0.24, 6), 0x1b2026, 0, 4.32, -0.72);
  b.geometry(cyl(0.14, 0.10, 0.08, 6), 0x1b2026, 0, 3.92, -0.72);
  G.vintageLamp = b.build();
  G.vintageLampBulb = new THREE.CylinderGeometry(0.13, 0.10, 0.30, 6);

  // Circular "No Parking" Japanese regulatory street sign (facing -Z)
  b = new GeoBuilder();
  b.geometry(cyl(0.035, 0.04, 2.8, 6), 0x8b939c, 0, 1.4, 0);
  const signDisc = (r, col, zOff) => {
    const segs = 14;
    for (let k = 0; k < segs; k++) {
      const a0 = (k / segs) * Math.PI * 2;
      const a1 = ((k + 1) / segs) * Math.PI * 2;
      const p0 = [Math.cos(a0) * r, 2.55 + Math.sin(a0) * r, zOff];
      const p1 = [Math.cos(a1) * r, 2.55 + Math.sin(a1) * r, zOff];
      b.quad([0, 2.55, zOff], p1, p0, p0, col);
    }
  };
  b.geometry(cyl(0.36, 0.36, 0.03, 14), 0xe2e8f0, 0, 2.55, 0, Math.PI / 2, 0, 0);
  signDisc(0.35, 0xd62828, -0.02); // red outer ring
  signDisc(0.25, 0x1d4e89, -0.024); // deep blue center
  b.geometry(new THREE.BoxGeometry(0.50, 0.075, 0.01), 0xd62828, 0, 2.55, -0.028, 0, 0, Math.PI / 4);
  G.streetSign = b.build();

  // Wooden A-Frame Chalkboard Menu Sign (hugs shopfronts)
  b = new GeoBuilder();
  b.box(-0.28, 0.48, 0, 0.05, 0.96, 0.06, 0x7c4e2d, { noTop: false });
  b.box(0.28, 0.48, 0, 0.05, 0.96, 0.06, 0x7c4e2d);
  b.box(0, 0.56, -0.04, 0.50, 0.72, 0.05, 0x222930);
  b.box(0, 0.56, 0.04, 0.50, 0.72, 0.05, 0x222930);
  b.box(0, 0.76, -0.072, 0.36, 0.05, 0.01, 0xf8fafc); // chalk header line
  b.box(0, 0.62, -0.072, 0.30, 0.035, 0.01, 0xfde68a);
  b.box(0, 0.50, -0.072, 0.34, 0.035, 0.01, 0xe2e8f0);
  G.aframeSign = b.build();

  // Cluster of Potted Plants (terracotta + teal ceramic pots with leafy greenery)
  b = new GeoBuilder();
  b.geometry(cyl(0.20, 0.15, 0.36, 8), 0xc4683b, -0.22, 0.18, 0.05);
  b.geometry(new THREE.IcosahedronGeometry(0.26, 0), 0x4aa348, -0.22, 0.52, 0.05);
  b.geometry(new THREE.IcosahedronGeometry(0.18, 0), 0x72c456, -0.18, 0.70, 0.08);
  b.geometry(cyl(0.16, 0.12, 0.28, 8), 0x2b8a82, 0.20, 0.14, -0.08);
  b.geometry(new THREE.IcosahedronGeometry(0.21, 0), 0x3b8c3f, 0.20, 0.42, -0.08);
  G.pottedPlant = b.build();

  // Warm Cedar Timber Cafe Bench
  b = new GeoBuilder();
  b.box(0, 0.44, 0, 1.65, 0.07, 0.46, 0xb87b48);
  b.box(0, 0.49, -0.12, 1.65, 0.03, 0.16, 0xc78954);
  b.box(0, 0.49, 0.12, 1.65, 0.03, 0.16, 0xc78954);
  b.box(-0.70, 0.22, 0, 0.07, 0.44, 0.40, 0x2b3036);
  b.box(0.70, 0.22, 0, 0.07, 0.44, 0.40, 0x2b3036);
  G.cafeBench = b.build();

  return G;
}

const COLLIDER_SIZE = {
  lamp: 0.18, trafficLight: 0.18, tree: 0.3, palm: 0.25, hydrant: 0.2, bin: 0.32, bench: null,
  streetTree: 0.16, fountain: 4.7, busShelter: null, busSignTotem: 0.12,
  utilityPole: 0.18, vintageLamp: 0.16, streetSign: 0.12, aframeSign: null, pottedPlant: null, cafeBench: null
};

export class Props {
  constructor(scene, colliders) {
    this.scene = scene;
    this.colliders = colliders;
    this.geos = buildPropGeometries();
    this.items = {};
    this.trafficLamps = []; // {x,y,z,rotY,axis}
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85 });
    const leafTex = getLeafClusterTexture();
    this.foliageMaterial = new THREE.MeshStandardMaterial({
      map: leafTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      vertexColors: true,
      roughness: 0.76,
      metalness: 0.0
    });
    this.foliageDepthMaterial = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: leafTex,
      alphaTest: 0.45
    });
  }

  add(type, x, y, z, rotY = 0, scale = 1, tint = null) {
    if (!this.items[type]) this.items[type] = [];
    const item = { x, y, z, rotY, scale, tint, occupiedBy: null };
    this.items[type].push(item);
    const r = COLLIDER_SIZE[type];
    if (r && this.colliders) {
      const h = type === 'fountain' ? 0.7 : 3;
      this.colliders.addBox(x - r * scale, y, z - r * scale, x + r * scale, y + h, z + r * scale, 'prop');
    }
    if (type === 'trafficLight') {
      this.trafficLamps.push({ x, y, z, rotY, axis: this._pendingAxis || 'z' });
    }
  }

  getBenches() {
    return this.items.bench || [];
  }

  getNearestFreeBench(x, z, maxDist = 80) {
    const list = this.items.bench;
    if (!list || list.length === 0) return null;
    let best = null, bestDist = maxDist * maxDist;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.occupiedBy && b.occupiedBy.state !== 'DEAD') continue;
      const d = (b.x - x) ** 2 + (b.z - z) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }

  addTrafficLight(x, y, z, rotY, axis) {
    this._pendingAxis = axis;
    this.add('trafficLight', x, y, z, rotY);
    this._pendingAxis = null;
  }

  build() {
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const col = new THREE.Color();
    for (const type of Object.keys(this.items)) {
      const list = this.items[type];
      const mesh = new THREE.InstancedMesh(this.geos[type], this.material, list.length);
      list.forEach((it, i) => {
        q.setFromAxisAngle(up, it.rotY);
        p.set(it.x, it.y, it.z);
        s.setScalar(it.scale);
        m4.compose(p, q, s);
        mesh.setMatrixAt(i, m4);
        col.set(it.tint !== null ? it.tint : 0xffffff);
        mesh.setColorAt(i, col);
      });
      mesh.castShadow = type !== 'bush' && type !== 'hydrant' && type !== 'pottedPlant';
      mesh.receiveShadow = true;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.scene.add(mesh);

      // Companion alpha-cutout foliage canopy InstancedMesh for lush dappled shadows
      const canopyGeo = this.geos[type + 'Canopy'];
      if (canopyGeo) {
        const canopyMesh = new THREE.InstancedMesh(canopyGeo, this.foliageMaterial, list.length);
        list.forEach((it, i) => {
          q.setFromAxisAngle(up, it.rotY);
          p.set(it.x, it.y, it.z);
          s.setScalar(it.scale);
          m4.compose(p, q, s);
          canopyMesh.setMatrixAt(i, m4);
          col.set(it.tint !== null ? it.tint : 0xffffff);
          canopyMesh.setColorAt(i, col);
        });
        canopyMesh.castShadow = true;
        canopyMesh.receiveShadow = true;
        canopyMesh.customDepthMaterial = this.foliageDepthMaterial;
        canopyMesh.instanceMatrix.needsUpdate = true;
        if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;
        canopyMesh.computeBoundingSphere();
        this.scene.add(canopyMesh);
      }
    }

    // Vintage lantern bulbs (Sakura Avenue)
    const vintageLamps = this.items.vintageLamp || [];
    if (vintageLamps.length) {
      this.vintageLampMat = new THREE.MeshBasicMaterial({ color: 0xe8e2d0 });
      this.vintageLampBulbMesh = new THREE.InstancedMesh(this.geos.vintageLampBulb, this.vintageLampMat, vintageLamps.length);
      vintageLamps.forEach((l, i) => {
        q.setFromAxisAngle(up, l.rotY);
        const fx = -Math.sin(l.rotY) * 0.72 * l.scale;
        const fz = -Math.cos(l.rotY) * 0.72 * l.scale;
        p.set(l.x + fx, l.y + 4.10 * l.scale, l.z + fz);
        s.setScalar(l.scale);
        m4.compose(p, q, s);
        this.vintageLampBulbMesh.setMatrixAt(i, m4);
      });
      this.vintageLampBulbMesh.instanceMatrix.needsUpdate = true;
      this.vintageLampBulbMesh.computeBoundingSphere();
      this.scene.add(this.vintageLampBulbMesh);
    }

    // Traffic light lamps (colour changes with the light phase)
    const n = this.trafficLamps.length;
    if (n) {
      this.lampMesh = new THREE.InstancedMesh(this.geos.trafficLamp, new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
      this.trafficLamps.forEach((l, i) => {
        q.setFromAxisAngle(up, l.rotY);
        // lamp sits on the front face of the housing (local -z)
        const fx = -Math.sin(l.rotY) * 0.2, fz = -Math.cos(l.rotY) * 0.2;
        p.set(l.x + fx, l.y + 4.6, l.z + fz);
        s.setScalar(1);
        m4.compose(p, q, s);
        this.lampMesh.setMatrixAt(i, m4);
        this.lampMesh.setColorAt(i, col.set(0x00ff55));
      });
      this.lampMesh.computeBoundingSphere();
      this.scene.add(this.lampMesh);
    }

    // Street lamp luminaire bulbs, volumetric light beams & ground light pools
    const streetLamps = this.items.lamp || [];
    this.streetLampCoords = [];
    if (streetLamps.length) {
      this.streetLampMat = new THREE.MeshBasicMaterial({ color: 0x9aa3ad });
      this.streetLampBulbMesh = new THREE.InstancedMesh(this.geos.streetLampBulb, this.streetLampMat, streetLamps.length);

      this.streetLampBeamMat = createLightBeamMaterial({ color: 0xffd98a, intensity: 0.0, lengthFalloff: 1.4, edgeFalloff: 2.2 });
      this.streetLampBeamMesh = new THREE.InstancedMesh(this.geos.streetLampBeam, this.streetLampBeamMat, streetLamps.length);
      this.streetLampBeamMesh.visible = false;
      this.streetLampBeamMesh.frustumCulled = false;

      this.streetLampPoolMat = new THREE.MeshBasicMaterial({
        map: getStreetLampPoolTexture(),
        color: 0xffe899,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3
      });
      this.streetLampPoolMesh = new THREE.InstancedMesh(this.geos.streetLampPool, this.streetLampPoolMat, streetLamps.length);
      this.streetLampPoolMesh.visible = false;
      this.streetLampPoolMesh.renderOrder = 2;

      streetLamps.forEach((l, i) => {
        q.setFromAxisAngle(up, l.rotY);
        const fx = -Math.sin(l.rotY) * 1.75 * l.scale;
        const fz = -Math.cos(l.rotY) * 1.75 * l.scale;
        const hx = l.x + fx;
        const hy = l.y + 6.88 * l.scale;
        const hz = l.z + fz;
        this.streetLampCoords.push({ x: hx, y: hy, z: hz });

        // Bulb
        p.set(hx, hy, hz);
        s.setScalar(l.scale);
        m4.compose(p, q, s);
        this.streetLampBulbMesh.setMatrixAt(i, m4);

        // Volumetric downward light beam
        p.set(hx, hy - 0.05, hz);
        s.set(l.scale, l.scale, l.scale);
        m4.compose(p, q, s);
        this.streetLampBeamMesh.setMatrixAt(i, m4);

        // Ground light pool decal
        p.set(hx, 0.04, hz);
        s.set(l.scale, l.scale, l.scale);
        m4.compose(p, q, s);
        this.streetLampPoolMesh.setMatrixAt(i, m4);
      });

      this.streetLampBulbMesh.instanceMatrix.needsUpdate = true;
      this.streetLampBulbMesh.computeBoundingSphere();
      this.scene.add(this.streetLampBulbMesh);

      this.streetLampBeamMesh.instanceMatrix.needsUpdate = true;
      this.streetLampBeamMesh.computeBoundingSphere();
      this.scene.add(this.streetLampBeamMesh);

      this.streetLampPoolMesh.instanceMatrix.needsUpdate = true;
      this.streetLampPoolMesh.computeBoundingSphere();
      this.scene.add(this.streetLampPoolMesh);

      // Local dynamic PointLight for real-time illumination on player and surroundings
      this.localLampLight = new THREE.PointLight(0xffe28a, 0, 24, 1.4);
      this.localLampLight.visible = false;
      this.scene.add(this.localLampLight);
    }
  }

  /** Toggle street lamp luminaire glow, beams & ground pools based on day/night cycle. */
  updateNightLights(isNight, nightFactor = 1.0) {
    const nf = Math.max(0, Math.min(1, nightFactor));
    if (this.streetLampMat) {
      this.streetLampMat.color.setHex(isNight ? 0xfff6b8 : 0x9aa3ad);
    }
    if (this.vintageLampMat) {
      this.vintageLampMat.color.setHex(isNight ? 0xffdfa0 : 0xe8e2d0);
    }
    if (this.streetLampBeamMat) {
      this.streetLampBeamMat.uniforms.uIntensity.value = nf * 0.22;
    }
    if (this.streetLampPoolMat) {
      this.streetLampPoolMat.opacity = nf * 0.76;
    }
    const vis = nf > 0.02;
    if (this.streetLampBeamMesh && this.streetLampBeamMesh.visible !== vis) {
      this.streetLampBeamMesh.visible = vis;
    }
    if (this.streetLampPoolMesh && this.streetLampPoolMesh.visible !== vis) {
      this.streetLampPoolMesh.visible = vis;
    }
  }

  update(dt, playerPos, isNight, nightFactor = 1.0) {
    if (!this.localLampLight) return;
    const nf = Math.max(0, Math.min(1, nightFactor));
    if (nf <= 0.05 || !playerPos || !this.streetLampCoords || !this.streetLampCoords.length) {
      this.localLampLight.intensity = 0;
      this.localLampLight.visible = false;
      return;
    }

    let nearest = null;
    let minDistSq = 28 * 28;
    for (let i = 0; i < this.streetLampCoords.length; i++) {
      const c = this.streetLampCoords[i];
      const dx = c.x - playerPos.x;
      const dz = c.z - playerPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minDistSq) {
        minDistSq = d2;
        nearest = c;
      }
    }

    if (nearest) {
      this.localLampLight.position.set(nearest.x, nearest.y - 0.5, nearest.z);
      this.localLampLight.intensity = nf * 2.8;
      this.localLampLight.visible = true;
    } else {
      this.localLampLight.intensity = 0;
      this.localLampLight.visible = false;
    }
  }

  /** Recolour traffic lamps. getState(axis) -> 'green'|'yellow'|'red'. */
  updateTrafficLights(getState) {
    if (!this.lampMesh) return;
    const zs = getState('z'), xs = getState('x');
    const key = zs + xs;
    if (key === this._lastKey) return;
    this._lastKey = key;
    const colors = { green: 0x22ff66, yellow: 0xffc400, red: 0xff2222 };
    const col = new THREE.Color();
    const yOff = { green: -0.36, yellow: 0, red: 0.36 };
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const s = new THREE.Vector3(1, 1, 1);
    this.trafficLamps.forEach((l, i) => {
      const st = l.axis === 'z' ? zs : xs;
      this.lampMesh.setColorAt(i, col.set(colors[st]));
      q.setFromAxisAngle(up, l.rotY);
      const fx = -Math.sin(l.rotY) * 0.2, fz = -Math.cos(l.rotY) * 0.2;
      p.set(l.x + fx, l.y + 4.6 + yOff[st], l.z + fz);
      m4.compose(p, q, s);
      this.lampMesh.setMatrixAt(i, m4);
    });
    this.lampMesh.instanceColor.needsUpdate = true;
    this.lampMesh.instanceMatrix.needsUpdate = true;
  }
}
