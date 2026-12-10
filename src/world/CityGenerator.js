import * as THREE from 'three';
import { GeoBuilder } from './GeoBuilder.js';
import {
  ROADS, ROAD_HALF, ROAD_EXTENT, LAND_HALF, CURB_H, GRID, PITCH, DISTRICT, SIDEWALK_W,
  ISLAND2_CX, ISLAND2_CZ, ISLAND2_GRID, ISLAND2_ROADS_X, ISLAND2_ROADS_Z,
  ISLAND2_ROAD_EXTENT_X, ISLAND2_ROAD_EXTENT_Z, ISLAND2_LAND_HALF, ISLAND2_BEACH_HALF,
  AIRPORT_BOUNDS, GRAND_PARK_BOUNDS, DESERT_BOUNDS, POLICE_HELIPAD, LAMBO_DEALERSHIP,
  BUS_STOPS, METRO_DEPOT_BOUNDS
} from './CityLayout.js';
import { Props } from './Props.js';
import { MallBuilder } from './MallBuilder.js';
import { SpecialBuildings, LAMAR_HOUSE, PLAYER_HOUSE, PAY_N_SPRAY } from './SpecialBuildings.js';
import { SakuraDistrict } from './SakuraDistrict.js';

// Builds every static mesh of the city (ground, roads, blocks, buildings, props)
// and registers building colliders. Uses one draw call per block.

const GLASS = [0x4a6d8c, 0x5b7f95, 0x3e5a73, 0x7d8f9b, 0xa7b4bd, 0x2f4b5e, 0x6f8fa8, 0x8e9aa5];
const CONCRETE = [0xc9b99a, 0xd8cfc0, 0xb7aa96, 0x9c9184, 0xe2dccf, 0xa89a88];
const MID = [0xb5694e, 0xc98d5f, 0xd9c7a4, 0x9a9387, 0xe0d2b4, 0x8c5a48, 0xc4b59a, 0x7f8a8f, 0xd1a77a];
const PASTEL = [0xf2d7b6, 0xe8c4c4, 0xc9dfe8, 0xf0e6c8, 0xd6e8c9, 0xe6d3ef, 0xf5f0e6, 0xf2c7a0];
const ROOF = [0x8c4b3a, 0x5a5f66, 0x7a3d2f, 0x4a4f55, 0x9b6a4a];
const AWNING = [0xc0392b, 0x2e86c1, 0x27ae60, 0xf39c12, 0x8e44ad, 0x16a085];

function makeWindowTextures() {
  if (typeof document === 'undefined') {
    return { map: null, emissiveMap: null };
  }
  const w = 512, h = 512;
  const mapCanvas = document.createElement('canvas');
  mapCanvas.width = w; mapCanvas.height = h;
  const mg = mapCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = w; emCanvas.height = h;
  const eg = emCanvas.getContext('2d');

  // Base fill: white for map (multiplied by building vertex colors), black for emissive
  mg.fillStyle = '#ffffff';
  mg.fillRect(0, 0, w, h);
  eg.fillStyle = '#000000';
  eg.fillRect(0, 0, w, h);

  // 8x8 grid of distinct windows (64 cells, each 64x64)
  // Only ~25% of windows are lit with diverse warm & office tones; ~75% are dark.
  const warmPalettes = [
    '#ffd875', // warm amber office
    '#ffbe55', // cozy home gold
    '#f5aa38', // tungsten incandescent
    '#c9873a', // dim late-night desk lamp
    '#e2b46c', // soft golden glow
    '#d8ebfa', // modern cool white office
    '#ffcf66', // warm apartment light
    '#eaf4fd', // soft white daylight lamp
    '#ffc24d', // vibrant amber
    '#b8742d', // dim room light
  ];

  // Seeded hash per cell (col, row) so layout is deterministic and nicely distributed
  function cellHash(c, r) {
    const s = Math.sin(c * 17.13 + r * 31.41) * 43758.5453;
    return s - Math.floor(s);
  }

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const cx = col * 64;
      const cy = row * 64;
      const hVal = cellHash(col, row);

      // Outer concrete/wall frame
      mg.fillStyle = '#ffffff';
      mg.fillRect(cx, cy, 64, 64);
      eg.fillStyle = '#000000';
      eg.fillRect(cx, cy, 64, 64);

      // Window recessed glass pane in map (dark architectural glass)
      const glassTint = ((col + row) % 2 === 0) ? '#222f3e' : '#2b3a4a';
      mg.fillStyle = glassTint;
      mg.fillRect(cx + 8, cy + 9, 48, 46);
      mg.fillStyle = '#3a4c5f';
      mg.fillRect(cx + 8, cy + 9, 48, 4); // top lintel shadow
      mg.fillStyle = '#e4e8ec';
      mg.fillRect(cx + 31, cy + 9, 2, 46); // vertical mullion
      mg.fillStyle = '#c8d0d8';
      mg.fillRect(cx + 8, cy + 30, 48, 2); // horizontal transom

      // Emissive glowing light: only ~25% of windows are lit (sparse and natural)
      const isLit = hVal > 0.74; // ~26% of windows lit
      if (isLit) {
        const pIdx = Math.floor((hVal * 100) % warmPalettes.length);
        const litColor = warmPalettes[pIdx];
        eg.fillStyle = litColor;
        eg.fillRect(cx + 9, cy + 10, 46, 44);

        // Blinds / curtain variations on some lit windows
        if (hVal > 0.90) {
          // Blinds pulled halfway down
          eg.fillStyle = '#000000';
          eg.fillRect(cx + 9, cy + 10, 46, 20);
          for (let by = cy + 32; by < cy + 54; by += 4) {
            eg.fillRect(cx + 9, by, 46, 1); // thin slat shadows
          }
        } else if (hVal > 0.83) {
          // Curtains drawn on both sides, center glow
          eg.fillStyle = '#000000';
          eg.fillRect(cx + 9, cy + 10, 10, 44);
          eg.fillRect(cx + 45, cy + 10, 10, 44);
        } else if (hVal > 0.78) {
          // Top valence / partial shade
          eg.fillStyle = 'rgba(0, 0, 0, 0.45)';
          eg.fillRect(cx + 9, cy + 10, 46, 12);
        }

        // Window mullions block the interior light
        eg.fillStyle = '#000000';
        eg.fillRect(cx + 31, cy + 10, 2, 44);
        eg.fillRect(cx + 9, cy + 30, 46, 2);
      }
    }
  }

  // Ensure corner [0..8, 0..8] is strictly pure white in map and pure black in emissive (for roofs/slabs)
  mg.fillStyle = '#ffffff';
  mg.fillRect(0, 0, 8, 8);
  eg.fillStyle = '#000000';
  eg.fillRect(0, 0, 8, 8);

  const map = new THREE.CanvasTexture(mapCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;

  return { map, emissiveMap };
}

function makeWindowTexture() {
  return makeWindowTextures().map;
}

function makeAsphaltTexture() {
  if (typeof document === 'undefined') return null;
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s; c.height = s;
  const g = c.getContext('2d');

  // Clean cool blue-slate stylized asphalt
  g.fillStyle = '#566474';
  g.fillRect(0, 0, s, s);

  // Subtle longitudinal tonal variation
  for (let x = 0; x < s; x += 8) {
    const wave = Math.sin((x / s) * Math.PI * 4) * 4;
    const v = Math.round(wave);
    g.fillStyle = v >= 0 ? `rgba(255,255,255,${v * 0.008})` : `rgba(12,20,32,${-v * 0.008})`;
    g.fillRect(x, 0, 8, s);
  }

  // Deterministic fine mineral speckle (subtle, not noisy)
  let seed = 1337;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 4800; i++) {
    const px = Math.floor(rnd() * s);
    const py = Math.floor(rnd() * s);
    const sz = rnd() < 0.8 ? 1 : 2;
    g.fillStyle = rnd() < 0.5 ? 'rgba(215, 228, 242, 0.06)' : 'rgba(20, 30, 44, 0.07)';
    g.fillRect(px, py, sz, sz);
  }

  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function makeSidewalkTileTexture() {
  if (typeof document === 'undefined') return null;
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s; c.height = s;
  const g = c.getContext('2d');

  // Mortar joint base
  g.fillStyle = '#9aa1ab';
  g.fillRect(0, 0, s, s);

  // 3x3 grid of 1m x 1m concrete paving slabs (mapped at 3m per repeat)
  const cells = 3;
  const cell = s / cells;
  const shades = ['#dedbd2', '#d7d4cb', '#e2dfd7', '#d4d1c8', '#dcd9d0', '#d9d6cd'];
  for (let r = 0; r < cells; r++) {
    for (let col = 0; col < cells; col++) {
      const x = col * cell;
      const y = r * cell;
      g.fillStyle = shades[(r * 3 + col * 2) % shades.length];
      g.fillRect(x + 2, y + 2, cell - 4, cell - 4);
      // Crisp sunlit bevel highlight on top/left slab edges
      g.fillStyle = 'rgba(255, 255, 255, 0.25)';
      g.fillRect(x + 2, y + 2, cell - 4, 2);
      g.fillRect(x + 2, y + 2, 2, cell - 4);
    }
  }

  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function makeTextTexture(text, opts = {}) {
  const w = opts.w || 512, h = opts.h || 128;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = opts.bg || '#ffffff';
  g.fillRect(0, 0, w, h);
  if (opts.border) {
    g.strokeStyle = opts.border;
    g.lineWidth = 10;
    g.strokeRect(5, 5, w - 10, h - 10);
  }
  g.fillStyle = opts.color || '#111111';
  g.font = `${opts.weight || 900} ${opts.size || 72}px ${opts.font || 'Montserrat, Arial, sans-serif'}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class CityGenerator {
  constructor(scene, layout, colliders, props) {
    this.scene = scene;
    this.layout = layout;
    this.colliders = colliders;
    this.props = props;
    this.rng = layout.rng;
    this.parkingSpots = [];
    this.policeSpots = [];
    this.beachSpots = []; // Vespucci beach umbrella & sunbathing towel spots {x, y, z, occupiedBy}
    this.zones = {};
    this.buildingMeshes = [];
    this.beaconSpots = []; // {x,y,z,group} aviation obstruction lights (see SkylineBeacons)
    this._beaconGroup = 0;
    this.mapFeatures = []; // Recorded 2D vector features for illustrated runtime map baking

    const { map, emissiveMap } = makeWindowTextures();
    this.windowTex = map;
    this.windowEmissiveTex = emissiveMap;
    this.buildingMat = new THREE.MeshStandardMaterial({
      map: this.windowTex,
      emissiveMap: this.windowEmissiveTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.0,
      vertexColors: true,
      roughness: 0.74,
      metalness: 0.08
    });
    this.groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    this.asphaltMat = new THREE.MeshStandardMaterial({
      map: makeAsphaltTexture(),
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02
    });
    this.sidewalkMat = new THREE.MeshStandardMaterial({
      map: makeSidewalkTileTexture(),
      vertexColors: true,
      roughness: 0.90,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1
    });
    this.detailMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
    this.sakuraDistrict = new SakuraDistrict(this.scene, this.colliders, this.props);

    this.buildGround();
    this.buildRoadMarkings();
    for (const block of layout.blocks) this.buildBlock(block);
    this.buildSidewalkTiles();
    this.specialBuildings = new SpecialBuildings(this.scene, this.colliders, this.props, this.buildingMat, this.detailMat);
    this.buildStreetProps();
    this.sakuraDistrict.buildStreetDressing(this.props);
    this.sakuraDistrict.loadAndBuildInstanced();
    this.buildBusStops(1, this.props, this.scene);
    this.buildOuterRing();

    // Island 2 (Vice Island) with 2-tier distance culling
    this.island2SkylineGroup = new THREE.Group();
    this.island2DetailGroup = new THREE.Group();
    this.scene.add(this.island2SkylineGroup);
    this.scene.add(this.island2DetailGroup);
    this.propsIsland2 = new Props(this.island2DetailGroup, this.colliders);
    this.buildIsland2();
    this.buildBusStops(2, this.propsIsland2, this.island2DetailGroup);
    this.propsIsland2.build();
    this.island2DetailGroup.visible = false;
  }

  /** Distance culling: hide Island 2 street details & props when far away in Los Santos. */
  updateIslandCulling(playerX) {
    if (!this.island2DetailGroup) return false;
    const active = playerX < -240;
    if (this.island2DetailGroup.visible !== active) {
      this.island2DetailGroup.visible = active;
    }
    return active;
  }

  updateNightLights(nightFactor = 0) {
    if (this.sakuraDistrict) this.sakuraDistrict.updateNightLights(nightFactor);
    if (!this.buildingMat) return;
    this.buildingMat.emissiveIntensity = Math.max(0, Math.min(1, nightFactor)) * 0.95;
  }

  update(dt, playerPos = null) {
    if (this.mallBuilder) this.mallBuilder.update(dt);
    if (this.specialBuildings) this.specialBuildings.update(dt, playerPos);
  }

  triggerPayNSpray() {
    if (this.specialBuildings) this.specialBuildings.triggerPayNSpray();
  }

  addMesh(geo, mat, cast = true) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    this.scene.add(m);
    return m;
  }

  /** Register aviation beacons: optional spire tip + 4 roof corners (if tall enough). */
  addBeacons(cx, cz, w, d, roofY, tipY = null) {
    const g = this._beaconGroup++;
    if (tipY !== null) this.beaconSpots.push({ x: cx, y: tipY, z: cz, group: g });
    const hx = w / 2 - 0.5, hz = d / 2 - 0.5;
    if (roofY - CURB_H > 60) {
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        this.beaconSpots.push({ x: cx + sx * hx, y: roofY + 0.6, z: cz + sz * hz, group: g });
      }
    } else if (tipY === null) {
      // shorter towers: two diagonal corners only
      this.beaconSpots.push({ x: cx - hx, y: roofY + 0.6, z: cz - hz, group: g });
      this.beaconSpots.push({ x: cx + hx, y: roofY + 0.6, z: cz + hz, group: g });
    }
  }

  addCollider(cx, cz, w, d, h, y0 = 0, tag = 'building') {
    this.colliders.addBox(cx - w / 2, y0, cz - d / 2, cx + w / 2, y0 + h, cz + d / 2, tag);
  }

  // ------------------------------------------------------------ ground
  buildGround() {
    const g = new GeoBuilder();
    const a = new GeoBuilder();
    const E = ROAD_EXTENT;
    // Clean blue-slate textured asphalt base under every road (1 draw call)
    const rep = (E * 2) / 18;
    a.quad([-E, 0, E], [E, 0, E], [E, 0, -E], [-E, 0, -E], 0xffffff, [
      [0, 0], [rep, 0], [rep, rep], [0, rep]
    ]);
    this.addMesh(a.build(), this.asphaltMat, false);

    // outer ring of grass on land
    const L = LAND_HALF, h = CURB_H;
    const ring = (x0, z0, x1, z1, col) => g.box((x0 + x1) / 2, h / 2, (z0 + z1) / 2, x1 - x0, h, z1 - z0, col);
    ring(-L, -L, L, -E, 0x6f9a4a);
    ring(-L, E, L, L, 0x6f9a4a);
    // West side split around z = [-8, 8] for the Ocean Bay Bridge approach
    ring(-L, -E, -E, -ROAD_HALF, 0x6f9a4a);
    ring(-L, ROAD_HALF, -E, E, 0x6f9a4a);
    ring(E, -E, L, E, 0x6f9a4a);
    // outer sidewalk strip around the outer roads
    const s = SIDEWALK_W, y = h + 0.01, F = E + s;
    const top = (x0, z0, x1, z1) => g.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], 0xd5d2c9);
    top(-F, -F, F, -E);
    top(-F, E, F, F);
    top(-F, -E, -E, -ROAD_HALF);
    top(-F, ROAD_HALF, -E, E);
    top(E, -E, F, E);
    this.addMesh(g.build(), this.groundMat, false);

    // Beach: sloped sand ring that dips under the ocean
    const b = new GeoBuilder();
    const B = 470, O = 560;
    const sand = 0xe6d3a3, wet = 0xc8b27e;
    // 4 trapezoids (inner edge at y=0, mid at -0.75, outer -1.6)
    const sides = [
      [[-L, -L], [L, -L], [B, -B], [-B, -B]],
      [[L, L], [-L, L], [-B, B], [B, B]],
      [[-L, L], [-L, -L], [-B, -B], [-B, B]],
      [[L, -L], [L, L], [B, B], [B, -B]]
    ];
    for (const [a, c, d, e] of sides) {
      // CCW perimeter order: a (inner1) -> c (inner2) -> d (outer2) -> e (outer1) gives normal pointing +Y (up)
      b.quad([a[0], 0, a[1]], [c[0], 0, c[1]], [d[0], -0.82, d[1]], [e[0], -0.82, e[1]], sand);
      const k = O / B;
      // CCW perimeter order: e (outer1) -> d (outer2) -> d*k (deep2) -> e*k (deep1) gives normal pointing +Y (up)
      b.quad([e[0], -0.82, e[1]], [d[0], -0.82, d[1]], [d[0] * k, -2.5, d[1] * k], [e[0] * k, -2.5, e[1] * k], wet);
    }
    const beachMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
    this.addMesh(b.build(), beachMat, false);
  }

  // ------------------------------------------------------------ markings
  buildRoadMarkings() {
    const g = new GeoBuilder();
    const y = 0.015;
    const yellow = 0xf2c230, white = 0xf2f2f2;
    const rect = (x0, z0, x1, z1, col) => g.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], col);

    for (let i = 0; i <= GRID; i++) {
      const r = ROADS[i];
      for (let j = 0; j < GRID; j++) {
        const a = ROADS[j] + ROAD_HALF, bEnd = ROADS[j + 1] - ROAD_HALF;
        const skipNS = i === 6 && (j === 1 || j === 2);
        const skipEW = i === 2 && (j === 5 || j === 6);
        // ---- North-south road segment at x = r
        if (!skipNS) {
          rect(r - 0.28, a + 3.5, r - 0.12, bEnd - 3.5, yellow);
          rect(r + 0.12, a + 3.5, r + 0.28, bEnd - 3.5, yellow);
          for (let z = a + 5; z < bEnd - 5; z += 9) {
            rect(r - 3.9, z, r - 3.7, z + 3, white);
            rect(r + 3.7, z, r + 3.9, z + 3, white);
          }
          // crosswalks + stop lines
          for (const [zc, dir] of [[a + 1.5, 1], [bEnd - 1.5, -1]]) {
            for (let x = r - 7.2; x < r + 7.2; x += 1.2) rect(x, zc - 1.3, x + 0.6, zc + 1.3, white);
            const zs = zc + dir * 2.0;
            if (dir === 1) rect(r + 0.3, zs, r + 7.6, zs + 0.4, white); // northbound stops here
            else rect(r - 7.6, zs - 0.4, r - 0.3, zs, white);           // southbound
          }
        }
        // ---- East-west road segment at z = r
        if (!skipEW) {
          rect(a + 3.5, r - 0.28, bEnd - 3.5, r - 0.12, yellow);
          rect(a + 3.5, r + 0.12, bEnd - 3.5, r + 0.28, yellow);
          for (let x = a + 5; x < bEnd - 5; x += 9) {
            rect(x, r - 3.9, x + 3, r - 3.7, white);
            rect(x, r + 3.7, x + 3, r + 3.9, white);
          }
          for (const [xc, dir] of [[a + 1.5, 1], [bEnd - 1.5, -1]]) {
            for (let z = r - 7.2; z < r + 7.2; z += 1.2) rect(xc - 1.3, z, xc + 1.3, z + 0.6, white);
            const xs = xc + dir * 2.0;
            if (dir === 1) rect(xs, r - 7.6, xs + 0.4, r - 0.3, white); // westbound (lanes z<r)
            else rect(xs - 0.4, r + 0.3, xs, r + 7.6, white);           // eastbound (lanes z>r)
          }
        }
      }
    }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
    this.addMesh(g.build(), mat, false);
    // Street-level road detail (arrows, manholes, drains) merged into its own single mesh
    this.buildRoadDetails();
  }

  // ------------------------------------------------------------ road details
  /**
   * Lane turn arrows before every stop line, manhole covers in the lanes and
   * curb-side storm drain grates. Uses a deterministic hash (NOT this.rng) so the
   * rest of the procedural city stays identical. One merged mesh, 1 draw call.
   */
  buildRoadDetails() {
    const g = new GeoBuilder();
    const hash = (x, z) => {
      const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
      return s - Math.floor(s);
    };
    const yArrow = 0.016, yMan = 0.013, yDrain = 0.014, yAo = 0.011;
    const white = 0xf2f4f7;
    const shoulderCol = 0xe8edf2;
    const curbAoCol = 0x2b3440;

    // Up-facing flat quad from 4 [x,z] corners (auto-fixes winding)
    const flat = (pts, y, col) => {
      let [a, b, c, d] = pts;
      const cy = (b[1] - a[1]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[1] - a[1]);
      if (cy < 0) [b, d] = [d, b];
      g.quad([a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], [d[0], y, d[1]], col);
    };

    // Hollow diamond crosswalk-warning marking (◇) centered at (cx, cz) pointing along (fx, fz)
    const diamond = (cx, cz, fx, fz) => {
      const rx = -fz, rz = fx;
      const P = (u, v) => [cx + rx * u + fx * v, cz + rz * u + fz * v];
      const hw = 0.72, hl = 1.35, t = 0.20;
      const iw = hw - t, il = hl - t * 1.45;
      // 4 chamfered sides forming hollow diamond
      flat([P(0, hl), P(hw, 0), P(iw, 0), P(0, il)], yArrow, white);
      flat([P(hw, 0), P(0, -hl), P(0, -il), P(iw, 0)], yArrow, white);
      flat([P(0, -hl), P(-hw, 0), P(-iw, 0), P(0, -il)], yArrow, white);
      flat([P(-hw, 0), P(0, hl), P(0, il), P(-iw, 0)], yArrow, white);
    };

    // Lane arrow at lane centre (cx,cz) pointing along (fx,fz). kind: 'S' | 'SL' | 'SR'
    const arrow = (cx, cz, fx, fz, kind) => {
      const rx = -fz, rz = fx; // right-hand vector
      const P = (u, v) => [cx + rx * u + fx * v, cz + rz * u + fz * v];
      const shape = (uv) => flat(uv.map(([u, v]) => P(u, v)), yArrow, white);
      // shaft + head (markings are long along travel so they read from the driver's seat)
      shape([[-0.15, -2.6], [0.15, -2.6], [0.15, 0.4], [-0.15, 0.4]]);
      shape([[-0.6, 0.4], [0.6, 0.4], [0, 1.9], [0, 1.9]]);
      if (kind === 'SL' || kind === 'SR') {
        const s = kind === 'SL' ? -1 : 1;
        // horizontal branch + sideways head
        shape([[0.15 * s, -1.25], [1.0 * s, -1.25], [1.0 * s, -0.85], [0.15 * s, -0.85]]);
        shape([[1.0 * s, -1.65], [1.0 * s, -0.45], [1.8 * s, -1.05], [1.8 * s, -1.05]]);
      }
    };

    // Manhole cover: rim octagon + darker lid with two lighter bars
    const manhole = (x, z) => {
      const n = 10, R = 0.62, r = 0.5;
      for (let k = 0; k < n; k++) {
        const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
        const o0 = [x + Math.cos(a0) * R, z + Math.sin(a0) * R], o1 = [x + Math.cos(a1) * R, z + Math.sin(a1) * R];
        const i0 = [x + Math.cos(a0) * r, z + Math.sin(a0) * r], i1 = [x + Math.cos(a1) * r, z + Math.sin(a1) * r];
        flat([i0, o0, o1, i1], yMan, 0x5b5e63);      // rim ring segment
        flat([[x, z], i0, i1, i1], yMan, 0x26282c);  // lid wedge
      }
      flat([[x - 0.38, z - 0.05], [x + 0.38, z - 0.05], [x + 0.38, z + 0.05], [x - 0.38, z + 0.05]], yMan + 0.001, 0x3c3f44);
      flat([[x - 0.05, z - 0.38], [x + 0.05, z - 0.38], [x + 0.05, z + 0.38], [x - 0.05, z + 0.38]], yMan + 0.001, 0x3c3f44);
    };

    // Storm drain grate hugging the curb. along = 'z' for NS roads, 'x' for EW roads
    const drain = (x, z, along) => {
      const L = 0.65, W = 0.3; // half sizes (along, across)
      const box = (du0, du1, dv0, dv1, y, col) => along === 'z'
        ? flat([[x + dv0, z + du0], [x + dv1, z + du0], [x + dv1, z + du1], [x + dv0, z + du1]], y, col)
        : flat([[x + du0, z + dv0], [x + du1, z + dv0], [x + du1, z + dv1], [x + du0, z + dv1]], y, col);
      box(-L - 0.08, L + 0.08, -W - 0.08, W + 0.08, yDrain, 0x55585d); // concrete apron
      box(-L, L, -W, W, yDrain + 0.001, 0x151618);                     // dark opening
      for (let k = -2; k <= 2; k++) {                                   // iron slats
        const u = k * 0.24;
        box(u - 0.04, u + 0.04, -W, W, yDrain + 0.002, 0x45484d);
      }
    };

    const laneIn = 1.9, laneOut = 5.9;          // lane centres from road centreline
    const curb = ROAD_HALF - 0.45;              // drain centre from road centreline
    for (let i = 0; i <= GRID; i++) {
      const r = ROADS[i];
      for (let j = 0; j < GRID; j++) {
        const a = ROADS[j] + ROAD_HALF, bEnd = ROADS[j + 1] - ROAD_HALF;
        const mid = (a + bEnd) / 2;
        const skipNS = i === 6 && (j === 1 || j === 2);
        const skipEW = i === 2 && (j === 5 || j === 6);

        // ---- NS road at x = r. Northbound (-Z) uses x > r, stops near z = a.
        if (!skipNS) {
          arrow(r + laneIn, a + 9.5, 0, -1, 'SL');
          arrow(r + laneOut, a + 9.5, 0, -1, 'SR');
          arrow(r - laneIn, bEnd - 9.5, 0, 1, 'SL');
          arrow(r - laneOut, bEnd - 9.5, 0, 1, 'SR');
          // Outer shoulder lines + curb-contact AO strips
          const sh = ROAD_HALF - 0.55;
          flat([[r - sh - 0.09, a + 3.2], [r - sh + 0.09, a + 3.2], [r - sh + 0.09, bEnd - 3.2], [r - sh - 0.09, bEnd - 3.2]], yArrow, shoulderCol);
          flat([[r + sh - 0.09, a + 3.2], [r + sh + 0.09, a + 3.2], [r + sh + 0.09, bEnd - 3.2], [r + sh - 0.09, bEnd - 3.2]], yArrow, shoulderCol);
          flat([[r - ROAD_HALF, a], [r - ROAD_HALF + 0.42, a], [r - ROAD_HALF + 0.42, bEnd], [r - ROAD_HALF, bEnd]], yAo, curbAoCol);
          flat([[r + ROAD_HALF - 0.42, a], [r + ROAD_HALF, a], [r + ROAD_HALF, bEnd], [r + ROAD_HALF - 0.42, bEnd]], yAo, curbAoCol);
          if (i >= 2 && i <= 5 && j >= 2 && j <= 5) {
            diamond(r + laneIn, a + 15.5, 0, -1);
            diamond(r + laneOut, a + 15.5, 0, -1);
            diamond(r - laneIn, bEnd - 15.5, 0, 1);
            diamond(r - laneOut, bEnd - 15.5, 0, 1);
          }
        }
        // ---- EW road at z = r. Westbound (-X) uses z < r, stops near x = a.
        if (!skipEW) {
          arrow(a + 9.5, r - laneIn, -1, 0, 'SL');
          arrow(a + 9.5, r - laneOut, -1, 0, 'SR');
          arrow(bEnd - 9.5, r + laneIn, 1, 0, 'SL');
          arrow(bEnd - 9.5, r + laneOut, 1, 0, 'SR');
          // Outer shoulder lines + curb-contact AO strips
          const sh = ROAD_HALF - 0.55;
          flat([[a + 3.2, r - sh - 0.09], [bEnd - 3.2, r - sh - 0.09], [bEnd - 3.2, r - sh + 0.09], [a + 3.2, r - sh + 0.09]], yArrow, shoulderCol);
          flat([[a + 3.2, r + sh - 0.09], [bEnd - 3.2, r + sh - 0.09], [bEnd - 3.2, r + sh + 0.09], [a + 3.2, r + sh + 0.09]], yArrow, shoulderCol);
          flat([[a, r - ROAD_HALF], [bEnd, r - ROAD_HALF], [bEnd, r - ROAD_HALF + 0.42], [a, r - ROAD_HALF + 0.42]], yAo, curbAoCol);
          flat([[a, r + ROAD_HALF - 0.42], [bEnd, r + ROAD_HALF - 0.42], [bEnd, r + ROAD_HALF], [a, r + ROAD_HALF]], yAo, curbAoCol);
          if (i >= 2 && i <= 5 && j >= 2 && j <= 5) {
            diamond(a + 15.5, r - laneIn, -1, 0);
            diamond(a + 15.5, r - laneOut, -1, 0);
            diamond(bEnd - 15.5, r + laneIn, 1, 0);
            diamond(bEnd - 15.5, r + laneOut, 1, 0);
          }
        }

        // Manholes: 1–2 per segment, in a lane, away from arrows & dashes
        const h1 = hash(r, mid), h2 = hash(mid, r);
        const lanes = [-laneOut, -laneIn, laneIn, laneOut];
        if (!skipNS) manhole(r + lanes[Math.floor(h1 * 4)], mid + (h2 - 0.5) * 30);
        if (!skipEW) manhole(mid + (h1 - 0.5) * 30, r + lanes[Math.floor(h2 * 4)]);
        if (!skipNS && h1 > 0.55) manhole(r + lanes[Math.floor(h2 * 4)], mid - 20 + h1 * 6);

        // Storm drains near both ends of each curb (water runs to the corners)
        for (const side of [-1, 1]) {
          if (!skipNS) {
            drain(r + side * curb, a + 6.5, 'z');
            drain(r + side * curb, bEnd - 6.5, 'z');
          }
          if (!skipEW) {
            drain(a + 6.5, r + side * curb, 'x');
            drain(bEnd - 6.5, r + side * curb, 'x');
          }
        }
      }
    }

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3 });
    this.addMesh(g.build(), mat, false);
  }

  /**
   * Segmented concrete sidewalk flagstones around every Los Santos block (1 draw call).
   */
  buildSidewalkTiles() {
    const g = new GeoBuilder();
    const s = SIDEWALK_W;
    const y = CURB_H + 0.008;
    const emitRect = (x0, z0, x1, z1) => {
      const u0 = x0 / 3.0, u1 = x1 / 3.0;
      const v0 = z0 / 3.0, v1 = z1 / 3.0;
      g.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], 0xffffff, [
        [u0, v1], [u1, v1], [u1, v0], [u0, v0]
      ]);
    };
    const emitPerimeter = (x0, x1, z0, z1) => {
      emitRect(x0, z0, x1, z0 + s);
      emitRect(x0, z1 - s, x1, z1);
      emitRect(x0, z0 + s, x0 + s, z1 - s);
      emitRect(x1 - s, z0 + s, x1, z1 - s);
    };
    for (const block of this.layout.blocks) {
      if (block.type === DISTRICT.GRAND_PARK) continue;
      emitPerimeter(block.x0, block.x1, block.z0, block.z1);
    }
    emitPerimeter(GRAND_PARK_BOUNDS.minX, GRAND_PARK_BOUNDS.maxX, GRAND_PARK_BOUNDS.minZ, GRAND_PARK_BOUNDS.maxZ);
    this.addMesh(g.build(), this.sidewalkMat, false);
  }

  // ------------------------------------------------------------ blocks
  buildBlock(block) {
    if (block.type === DISTRICT.GRAND_PARK) {
      if (block.bx === 5 && block.bz === 1) {
        this.buildGrandCentralPark();
      }
      return;
    }
    const W = new GeoBuilder(); // windowed walls
    const D = new GeoBuilder(); // ground + details
    const { x0, x1, z0, z1 } = block;
    // Block slab = sidewalk colour, inner lot coloured by type
    D.box(block.cx, CURB_H / 2, block.cz, x1 - x0, CURB_H, z1 - z0, 0xb9b4aa);
    const s = SIDEWALK_W;
    const lotColor = {
      residential: 0x77a356, park: 0x6ea84c, parking: 0x45484d, downtown: 0xcfc8bb,
      midtown: 0xa9a49a, police: 0x55585e, hospital: 0xcfc8bb, ammunation: 0xa9a49a,
      industrial: 0x4b5058, nightclub: 0x241d30, bar: 0x3b2a28, sakura: 0xc9bfb2
    }[block.type] || 0xa9a49a;
    D.quad([x0 + s, CURB_H + 0.01, z1 - s], [x1 - s, CURB_H + 0.01, z1 - s], [x1 - s, CURB_H + 0.01, z0 + s], [x0 + s, CURB_H + 0.01, z0 + s], lotColor);

    const inner = { x0: x0 + s + 0.5, x1: x1 - s - 0.5, z0: z0 + s + 0.5, z1: z1 - s - 0.5 };
    switch (block.type) {
      case DISTRICT.DOWNTOWN: this.genDowntown(block, inner, W, D); break;
      case DISTRICT.MIDTOWN: this.genMidtown(block, inner, W, D); break;
      case DISTRICT.RESIDENTIAL: this.genResidential(block, inner, W, D); break;
      case DISTRICT.PARK: this.genPark(block, inner, W, D); break;
      case DISTRICT.INDUSTRIAL: this.genIndustrial(block, inner, W, D); break;
      case DISTRICT.PARKING: this.genParking(block, inner, W, D, 'public'); break;
      case DISTRICT.POLICE: this.genPolice(block, inner, W, D); break;
      case DISTRICT.HOSPITAL: this.genHospital(block, inner, W, D); break;
      case DISTRICT.AMMU: this.genAmmu(block, inner, W, D); break;
      case DISTRICT.MALL: this.genMall(block, inner, W, D); break;
      case DISTRICT.NIGHTCLUB: this.genNightclub(block, inner, W, D); break;
      case DISTRICT.BAR: this.genBar(block, inner, W, D); break;
      case DISTRICT.SAKURA:
        this.sakuraDistrict.registerBlock(block, inner, this.colliders, (f) => this.recordFeature(f), this.props);
        break;
    }
    if (W.vertexCount) this.buildingMeshes.push(this.addMesh(W.build(), this.buildingMat, true));
    if (D.vertexCount) this.addMesh(D.build(), this.detailMat, true);
  }

  /** Record a 2D vector feature for MapRenderer's illustrated runtime map bake. */
  recordFeature(feat) {
    if (this.mapFeatures) this.mapFeatures.push(feat);
  }

  /** A box building with windows + collider. */
  building(W, D, cx, cz, w, d, h, color, opts = {}) {
    const y0 = CURB_H;
    W.box(cx, y0 + h / 2, cz, w, h, d, color, { windows: opts.windows || { u: 3.2, v: 3.5 }, topColor: opts.roof || 0x6b6e73 });
    this.addCollider(cx, cz, w, d, h + y0, 0);
    if (opts.record !== false) {
      this.recordFeature({
        kind: 'building',
        cx, cz, w, d, h,
        color,
        roof: opts.roof || 0x6b6e73,
        roofType: opts.roofType || 'flat'
      });
    }
    // roof parapet
    if (opts.parapet !== false && h > 8) {
      const pc = opts.trim || 0x8d8f93;
      D.box(cx, y0 + h + 0.4, cz - d / 2 + 0.2, w, 0.8, 0.4, pc);
      D.box(cx, y0 + h + 0.4, cz + d / 2 - 0.2, w, 0.8, 0.4, pc);
      D.box(cx - w / 2 + 0.2, y0 + h + 0.4, cz, 0.4, 0.8, d, pc);
      D.box(cx + w / 2 - 0.2, y0 + h + 0.4, cz, 0.4, 0.8, d, pc);
    }
    // rooftop clutter
    if (opts.clutter !== false && h > 6) {
      const n = 1 + Math.floor(this.rng() * 3);
      for (let i = 0; i < n; i++) {
        const bw = 1.5 + this.rng() * 3, bd = 1.5 + this.rng() * 3;
        const bx = cx + (this.rng() - 0.5) * (w - bw - 2);
        const bz = cz + (this.rng() - 0.5) * (d - bd - 2);
        D.box(bx, y0 + h + 0.7, bz, bw, 1.4, bd, 0x9fa3a8);
      }
    }
  }

  genDowntown(block, r, W, D) {
    const rng = this.rng;
    const lots = [];
    const mx = (r.x0 + r.x1) / 2, mz = (r.z0 + r.z1) / 2;
    const layout = rng();
    if (layout < 0.3) {
      lots.push({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, big: true });
    } else if (layout < 0.55) {
      lots.push({ x0: r.x0, x1: mx - 1, z0: r.z0, z1: r.z1 });
      lots.push({ x0: mx + 1, x1: r.x1, z0: r.z0, z1: r.z1 });
    } else {
      lots.push({ x0: r.x0, x1: mx - 1, z0: r.z0, z1: mz - 1 });
      lots.push({ x0: mx + 1, x1: r.x1, z0: r.z0, z1: mz - 1 });
      lots.push({ x0: r.x0, x1: mx - 1, z0: mz + 1, z1: r.z1 });
      lots.push({ x0: mx + 1, x1: r.x1, z0: mz + 1, z1: r.z1 });
    }
    const tallFactor = block.ring < 1 ? 1 : 0.7;
    for (const lot of lots) {
      const lw = lot.x1 - lot.x0, ld = lot.z1 - lot.z0;
      const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2;
      const glass = rng() < 0.65;
      const color = glass ? rng.pick(GLASS) : rng.pick(CONCRETE);
      if (lot.big) {
        // Plaza with a single landmark tower
        const tw = lw * 0.55, td = ld * 0.55;
        const h = rng.range(90, 160) * tallFactor;
        this.building(W, D, cx, cz, tw, td, h, color, { windows: { u: 2.6, v: 3.6 } });
        // upper tier + spire
        D.box(cx, CURB_H + h + 4, cz, tw * 0.6, 8, td * 0.6, color);
        D.geometry(new THREE.CylinderGeometry(0.15, 0.35, 16, 6), 0xdddddd, cx, CURB_H + h + 16, cz);
        this.addBeacons(cx, cz, tw, td, CURB_H + h, CURB_H + h + 24.2);
        // plaza trees & benches
        for (const [px, pz] of [[lot.x0 + 5, lot.z0 + 5], [lot.x1 - 5, lot.z0 + 5], [lot.x0 + 5, lot.z1 - 5], [lot.x1 - 5, lot.z1 - 5]]) {
          this.props.add('tree', px, CURB_H, pz, rng() * 6, 0.9);
          D.box(px, CURB_H + 0.3, pz, 3.4, 0.6, 3.4, 0x8d8f93);
        }
        this.props.add('bench', cx, CURB_H, lot.z1 - 4, 0);
        this.props.add('bench', cx, CURB_H, lot.z0 + 4, Math.PI);
        continue;
      }
      // podium
      const podH = rng.range(5, 9);
      this.building(W, D, cx, cz, lw - 1, ld - 1, podH, rng.pick(CONCRETE), { windows: { u: 3.5, v: 3.2 }, clutter: false, parapet: false });
      // tower (with L-shaped wing variant on larger lots)
      const tw = Math.max(12, lw - rng.range(6, 12)), td = Math.max(12, ld - rng.range(6, 12));
      const h = rng.range(40, 120) * tallFactor;
      const isLShape = lw > 28 && ld > 28 && rng() < 0.35;
      if (isLShape) {
        const w1 = tw, d1 = td * 0.48;
        const w2 = tw * 0.48, d2 = td * 0.52;
        const cz1 = cz - td * 0.26;
        const cx2 = cx - tw * 0.26, cz2 = cz + td * 0.24;
        W.box(cx, CURB_H + podH + h / 2, cz1, w1, h, d1, color, { windows: { u: glass ? 2.6 : 3.2, v: 3.5 }, topColor: 0x7b8694 });
        W.box(cx2, CURB_H + podH + h / 2, cz2, w2, h, d2, color, { windows: { u: glass ? 2.6 : 3.2, v: 3.5 }, topColor: 0x7b8694 });
        this.addCollider(cx, cz1, w1, d1, CURB_H + podH + h, 0);
        this.addCollider(cx2, cz2, w2, d2, CURB_H + podH + h, 0);
        this.recordFeature({ kind: 'building', cx, cz: cz1, w: w1, d: d1, h: podH + h, color, roof: 0x7b8694, roofType: 'skylight' });
        this.recordFeature({ kind: 'building', cx: cx2, cz: cz2, w: w2, d: d2, h: podH + h, color, roof: 0x7b8694, roofType: 'flat' });
        // Glass skylight on main wing roof
        D.box(cx, CURB_H + podH + h + 0.35, cz1, w1 * 0.55, 0.7, d1 * 0.45, 0x5bc0be);
        this.addBeacons(cx, cz1, w1, d1, CURB_H + podH + h);
        continue;
      }
      W.box(cx, CURB_H + podH + h / 2, cz, tw, h, td, color, { windows: { u: glass ? 2.6 : 3.2, v: 3.5 }, topColor: 0x6b6e73 });
      this.addCollider(cx, cz, tw, td, CURB_H + podH + h, 0);
      const roofY = CURB_H + podH + h;
      let roofType = 'flat';
      if (rng() < 0.45) {
        const h2 = h * rng.range(0.15, 0.35);
        W.box(cx, CURB_H + podH + h + h2 / 2, cz, tw * 0.7, h2, td * 0.7, color, { windows: { u: 2.6, v: 3.5 } });
        const hasSpire = rng() < 0.5;
        if (hasSpire) D.geometry(new THREE.CylinderGeometry(0.12, 0.25, 10, 5), 0xcccccc, cx, CURB_H + podH + h + h2 + 5, cz);
        else D.box(cx, CURB_H + podH + h + h2 + 0.35, cz, tw * 0.42, 0.7, td * 0.42, 0x5bc0be);
        roofType = hasSpire ? 'tiered' : 'skylight';
        this.addBeacons(cx, cz, tw, td, roofY, hasSpire ? roofY + h2 + 10.2 : roofY + h2 + 0.8);
      } else if (rng() < 0.45) {
        // helipad with crisp white H marking
        const hr = Math.min(tw, td) * 0.35;
        D.geometry(new THREE.CylinderGeometry(hr, hr, 0.3, 16), 0x3a3d42, cx, roofY + 0.2, cz);
        D.box(cx, roofY + 0.38, cz, hr * 0.8, 0.05, hr * 0.18, 0xf8fafc);
        D.box(cx - hr * 0.35, roofY + 0.38, cz, hr * 0.18, 0.05, hr * 0.9, 0xf8fafc);
        D.box(cx + hr * 0.35, roofY + 0.38, cz, hr * 0.18, 0.05, hr * 0.9, 0xf8fafc);
        roofType = 'helipad';
        this.addBeacons(cx, cz, tw, td, roofY);
      } else {
        for (let i = 0; i < 3; i++) {
          D.box(cx + (rng() - 0.5) * tw * 0.6, roofY + 1, cz + (rng() - 0.5) * td * 0.6, 3, 2, 3, 0x9fa3a8);
        }
        this.addBeacons(cx, cz, tw, td, roofY);
      }
      this.recordFeature({ kind: 'building', cx, cz, w: tw, d: td, h: podH + h, color, roof: 0x6b6e73, roofType });
    }
  }

  genMidtown(block, r, W, D) {
    const rng = this.rng;
    const cols = 3, rows = 3;
    const cw = (r.x1 - r.x0) / cols, rd = (r.z1 - r.z0) / rows;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        // Reserve South-center lot of Block [1, 3] for Pay'n'Spray Auto Body
        if (block.bx === PAY_N_SPRAY.bx && block.bz === PAY_N_SPRAY.bz && i === 1 && j === 2) {
          continue;
        }
        const cx = r.x0 + cw * (i + 0.5), cz = r.z0 + rd * (j + 0.5);
        if (i === 1 && j === 1) {
          // inner courtyard: small car park / trees
          this.props.add('tree', cx - 5, CURB_H, cz, rng() * 6, 0.8);
          this.props.add('tree', cx + 5, CURB_H, cz + 3, rng() * 6, 0.8);
          continue;
        }
        const w = cw - 0.6, d = rd - 0.6;
        const h = rng.range(9, block.ring < 3 ? 38 : 22);
        const color = rng.pick(MID);
        this.building(W, D, cx, cz, w, d, h, color, { windows: { u: 3.2, v: 3.4 } });
        // storefront band + awning on the road-facing sides
        const faces = [];
        if (i === 0) faces.push('w');
        if (i === cols - 1) faces.push('e');
        if (j === 0) faces.push('n');
        if (j === rows - 1) faces.push('s');
        const aw = rng.pick(AWNING);
        for (const f of faces) {
          const y = CURB_H + 1.6;
          if (f === 'w') { D.box(cx - w / 2 - 0.05, y, cz, 0.1, 3.2, d * 0.9, 0x2b3440); D.box(cx - w / 2 - 0.8, CURB_H + 3.5, cz, 1.6, 0.15, d * 0.85, aw); }
          if (f === 'e') { D.box(cx + w / 2 + 0.05, y, cz, 0.1, 3.2, d * 0.9, 0x2b3440); D.box(cx + w / 2 + 0.8, CURB_H + 3.5, cz, 1.6, 0.15, d * 0.85, aw); }
          if (f === 'n') { D.box(cx, y, cz - d / 2 - 0.05, w * 0.9, 3.2, 0.1, 0x2b3440); D.box(cx, CURB_H + 3.5, cz - d / 2 - 0.8, w * 0.85, 0.15, 1.6, aw); }
          if (f === 's') { D.box(cx, y, cz + d / 2 + 0.05, w * 0.9, 3.2, 0.1, 0x2b3440); D.box(cx, CURB_H + 3.5, cz + d / 2 + 0.8, w * 0.85, 0.15, 1.6, aw); }
        }
        if (h > 20 && rng() < 0.3) {
          // water tower
          D.geometry(new THREE.CylinderGeometry(1.4, 1.4, 2.4, 8), 0x7a5a3a, cx, CURB_H + h + 3.2, cz);
          D.geometry(new THREE.ConeGeometry(1.6, 1, 8), 0x5a4030, cx, CURB_H + h + 4.9, cz);
        }
      }
    }
  }

  genResidential(block, r, W, D) {
    const rng = this.rng;
    const isLamarLot = block.bx === LAMAR_HOUSE.bx && block.bz === LAMAR_HOUSE.bz;
    const isPlayerLot = block.bx === PLAYER_HOUSE.bx && block.bz === PLAYER_HOUSE.bz;

    // Suburban Cul-de-Sac variant on alternating outer residential blocks (skipping story house blocks)
    if (!isLamarLot && !isPlayerLot && (block.bx + block.bz) % 2 === 0 && (block.bx === 0 || block.bx === GRID - 1)) {
      const cx = block.cx, cz = block.cz;
      const enterFromWest = block.bx === 0;
      const roadCol = 0x3f434a;
      const stemLen = (r.x1 - r.x0) * 0.5;
      const stemCx = enterFromWest ? r.x0 + stemLen * 0.5 - 1.5 : r.x1 - stemLen * 0.5 + 1.5;
      // Paved access stem + circular turning bulb
      D.box(stemCx, CURB_H + 0.03, cz, stemLen + 3, 0.05, 8.5, roadCol);
      D.geometry(new THREE.CylinderGeometry(12.5, 12.5, 0.06, 20), roadCol, cx, CURB_H + 0.03, cz);
      D.geometry(new THREE.CylinderGeometry(4.2, 4.2, 0.14, 16), 0x6ea84c, cx, CURB_H + 0.07, cz);
      this.props.add('tree', cx, CURB_H, cz, rng() * 6, 1.0);
      this.recordFeature({ kind: 'culdesac', cx, cz, stemCx, stemLen: stemLen + 3, bulbR: 12.5 });

      // Houses arranged neatly around the cul-de-sac perimeter
      const houseSpots = [
        [r.x0 + 10, r.z0 + 9], [cx, r.z0 + 9], [r.x1 - 10, r.z0 + 9],
        [r.x0 + 10, r.z1 - 9], [cx, r.z1 - 9], [r.x1 - 10, r.z1 - 9],
        [enterFromWest ? r.x1 - 9 : r.x0 + 9, cz - 14],
        [enterFromWest ? r.x1 - 9 : r.x0 + 9, cz + 14],
      ];
      for (const [hx, hz] of houseSpots) {
        const hw = rng.range(8.5, 11), hd = rng.range(8, 10);
        const h = rng.range(3.6, 6.2);
        const color = rng.pick(PASTEL);
        const roofCol = rng.pick(ROOF);
        this.building(W, D, hx, hz, hw, hd, h, color, { windows: { u: 3, v: 3 }, parapet: false, clutter: false, roof: roofCol, roofType: 'pitched' });
        const roofH = rng.range(1.8, 3);
        const cone = new THREE.ConeGeometry(0.7071, 1, 4);
        cone.rotateY(Math.PI / 4);
        D.geometry(cone, roofCol, hx, CURB_H + h + roofH / 2, hz, 0, 0, 0, hw * 1.12, roofH, hd * 1.12);
        if (rng() < 0.7) this.props.add(rng() < 0.25 ? 'palm' : 'tree', hx + rng.range(-7, 7), CURB_H, hz + rng.range(-7, 7), rng() * 6, rng.range(0.75, 1.1));
      }
      return;
    }

    const n = 4;
    const lw = (r.x1 - r.x0) / n, ld = (r.z1 - r.z0) / n;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        // Reserve North-center 2-lot frontage for Lamar's House [4, 5] & Main Character's House [4, 7]
        if ((isLamarLot || isPlayerLot) && j === 0 && (i === 1 || i === 2)) {
          continue;
        }
        const cx = r.x0 + lw * (i + 0.5), cz = r.z0 + ld * (j + 0.5);
        const edge = i === 0 || j === 0 || i === n - 1 || j === n - 1;
        if (!edge) {
          // shared back garden
          if (i === 1 && j === 1) {
            D.box(cx + lw / 2, CURB_H + 0.05, cz + ld / 2, 10, 0.1, 6, 0x41b8e0); // pool
            D.box(cx + lw / 2, CURB_H + 0.03, cz + ld / 2, 11.5, 0.06, 7.5, 0xe8e2d6);
            this.recordFeature({ kind: 'pool', cx: cx + lw / 2, cz: cz + ld / 2, w: 10, d: 6 });
          }
          if (rng() < 0.7) this.props.add('tree', cx + rng.range(-3, 3), CURB_H, cz + rng.range(-3, 3), rng() * 6, rng.range(0.8, 1.2));
          continue;
        }
        const hw = rng.range(8, 11), hd = rng.range(8, 10);
        const h = rng.range(3.5, 6.5);
        const color = rng.pick(PASTEL);
        const roofCol = rng.pick(ROOF);
        // push house slightly away from the street (front yard)
        let ox = 0, oz = 0;
        if (i === 0) ox = 1.5; if (i === n - 1) ox = -1.5;
        if (j === 0) oz = 1.5; if (j === n - 1) oz = -1.5;
        const hx = cx + ox, hz = cz + oz;
        this.building(W, D, hx, hz, hw, hd, h, color, { windows: { u: 3, v: 3 }, parapet: false, clutter: false, roof: roofCol, roofType: 'pitched' });
        // hip roof
        const roofH = rng.range(1.8, 3);
        const cone = new THREE.ConeGeometry(0.7071, 1, 4);
        cone.rotateY(Math.PI / 4); // square base aligned with the axes before scaling
        D.geometry(cone, roofCol, hx, CURB_H + h + roofH / 2, hz, 0, 0, 0, hw * 1.12, roofH, hd * 1.12);
        // door facing the street
        const doorCol = 0x5a3b28;
        if (j === 0) D.box(hx, CURB_H + 1.1, hz - hd / 2 - 0.05, 1.2, 2.2, 0.1, doorCol);
        else if (j === n - 1) D.box(hx, CURB_H + 1.1, hz + hd / 2 + 0.05, 1.2, 2.2, 0.1, doorCol);
        else if (i === 0) D.box(hx - hw / 2 - 0.05, CURB_H + 1.1, hz, 0.1, 2.2, 1.2, doorCol);
        else D.box(hx + hw / 2 + 0.05, CURB_H + 1.1, hz, 0.1, 2.2, 1.2, doorCol);
        // yard vegetation
        if (rng() < 0.6) this.props.add(rng() < 0.3 ? 'palm' : 'tree', cx - ox * 2.2 + rng.range(-2, 2), CURB_H, cz - oz * 2.2 + rng.range(-2, 2), rng() * 6, rng.range(0.7, 1));
        if (rng() < 0.5) this.props.add('bush', cx + rng.range(-5, 5), CURB_H, cz + rng.range(-5, 5), rng() * 6, 1);
      }
    }
  }

  genPark(block, r, W, D) {
    const rng = this.rng;
    const cx = block.cx, cz = block.cz;
    const path = 0xd9cfb4;
    D.box(cx, CURB_H + 0.03, cz, r.x1 - r.x0, 0.05, 4, path);
    D.box(cx, CURB_H + 0.03, cz, 4, 0.05, r.z1 - r.z0, path);
    this.props.add('fountain', cx, CURB_H, cz, 0, 1);
    for (let k = 0; k < 26; k++) {
      const x = rng.range(r.x0 + 2, r.x1 - 2), z = rng.range(r.z0 + 2, r.z1 - 2);
      if (Math.abs(x - cx) < 4.5 || Math.abs(z - cz) < 4.5) continue;
      this.props.add(rng() < 0.25 ? 'palm' : 'tree', x, CURB_H, z, rng() * 6, rng.range(0.8, 1.3));
    }
    for (let k = 0; k < 10; k++) {
      const x = rng.range(r.x0 + 2, r.x1 - 2), z = rng.range(r.z0 + 2, r.z1 - 2);
      if (Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4) continue;
      this.props.add('bush', x, CURB_H, z, rng() * 6, rng.range(0.8, 1.4));
    }
    for (const [bx, bz, rot] of [[cx + 12, cz - 3, 0], [cx - 12, cz + 3, Math.PI], [cx - 3, cz - 12, Math.PI / 2], [cx + 3, cz + 12, -Math.PI / 2]]) {
      this.props.add('bench', bx, CURB_H, bz, rot);
    }
    this.zones.park = this.zones.park || [];
    this.zones.park.push({ x: cx, z: cz });
  }

  /**
   * Unified 2x2 Grand Central Park superblock (x: 98..262, z: -262..-98).
   * Features a kidney-shaped blue pond, curved walking trails, tennis courts,
   * mini soccer pitch, and dense organic tree groves.
   */
  buildGrandCentralPark() {
    const rng = this.rng;
    const D = new GeoBuilder();
    const { minX, maxX, minZ, maxZ, cx, cz } = GRAND_PARK_BOUNDS;
    const w = maxX - minX, d = maxZ - minZ;
    const s = SIDEWALK_W;

    // Unified sidewalk slab & lush park turf
    D.box(cx, CURB_H / 2, cz, w, CURB_H, d, 0xb9b4aa);
    D.quad(
      [minX + s, CURB_H + 0.012, maxZ - s],
      [maxX - s, CURB_H + 0.012, maxZ - s],
      [maxX - s, CURB_H + 0.012, minZ + s],
      [minX + s, CURB_H + 0.012, minZ + s],
      0x68a848
    );

    // 1. Organic kidney-shaped pond (center-west)
    const pondX = cx - 16, pondZ = cz + 6;
    const pondPts = [];
    const pondSteps = 28;
    for (let i = 0; i < pondSteps; i++) {
      const a = (i / pondSteps) * Math.PI * 2;
      const rx = 25 + 6 * Math.sin(2 * a) + 3 * Math.cos(3 * a);
      const rz = 20 + 5 * Math.cos(2 * a - 0.5);
      pondPts.push([pondX + Math.cos(a) * rx, pondZ + Math.sin(a) * rz]);
    }
    const shoreShape = new THREE.Shape(pondPts.map(([px, pz]) => new THREE.Vector2(px * 1.0 - pondX, -(pz - pondZ))));
    const shoreGeo = new THREE.ShapeGeometry(shoreShape);
    shoreGeo.rotateX(-Math.PI / 2);
    D.geometry(shoreGeo, 0xd8c89c, pondX, CURB_H + 0.03, pondZ, 0, 0, 0, 1.12, 1, 1.12);
    const waterGeo = new THREE.ShapeGeometry(shoreShape);
    waterGeo.rotateX(-Math.PI / 2);
    D.geometry(waterGeo, 0x3b8ec2, pondX, CURB_H + 0.05, pondZ);
    this.recordFeature({ kind: 'pond', pts: pondPts });

    // 2. Curved gravel walking trails looping around pond & to entrances
    const pathCol = 0xd9cfb4;
    const addTrail = (pts) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
        const dx = x1 - x0, dz = z1 - z0;
        const len = Math.hypot(dx, dz);
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
        const ang = Math.atan2(dx, dz);
        D.geometry(new THREE.BoxGeometry(3.8, 0.05, len + 1.2), pathCol, mx, CURB_H + 0.035, mz, 0, ang, 0);
      }
      this.recordFeature({ kind: 'trail', pts });
    };
    const sampleBezier = (p0, p1, p2, steps = 12) => {
      const out = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps, u = 1 - t;
        out.push([
          u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
          u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]
        ]);
      }
      return out;
    };
    // West-to-East winding main trail
    addTrail(sampleBezier([minX + s, cz - 24], [cx - 10, cz - 46], [maxX - s, cz + 14], 14));
    // North-to-South winding trail east of pond
    addTrail(sampleBezier([cx - 24, minZ + s], [cx + 26, cz - 4], [cx - 8, maxZ - s], 14));
    // Southern lakeside loop
    addTrail(sampleBezier([minX + s, cz + 38], [cx - 34, cz + 44], [cx + 18, cz + 26], 10));

    // 3. Sports Complex (Northeast quadrant: 2 Tennis Courts + Mini Soccer Pitch)
    // Tennis courts
    const tcZ = minZ + 28;
    for (const tcX of [cx + 12, cx + 32]) {
      D.box(tcX, CURB_H + 0.04, tcZ, 16, 0.06, 30, 0x3b7a4a);
      // White court boundary lines + net
      D.box(tcX, CURB_H + 0.08, tcZ - 13, 14, 0.03, 0.35, 0xf8fafc);
      D.box(tcX, CURB_H + 0.08, tcZ + 13, 14, 0.03, 0.35, 0xf8fafc);
      D.box(tcX - 7, CURB_H + 0.08, tcZ, 0.35, 0.03, 26, 0xf8fafc);
      D.box(tcX + 7, CURB_H + 0.08, tcZ, 0.35, 0.03, 26, 0xf8fafc);
      D.box(tcX, CURB_H + 0.55, tcZ, 14.5, 0.9, 0.12, 0xe2e8f0);
      this.recordFeature({ kind: 'tennis', cx: tcX, cz: tcZ, w: 16, d: 30 });
    }
    // Mini soccer pitch
    const scX = maxX - 24, scZ = minZ + 28;
    D.box(scX, CURB_H + 0.04, scZ, 26, 0.06, 34, 0x4ca64c);
    D.box(scX, CURB_H + 0.08, scZ, 24, 0.03, 0.35, 0xf8fafc); // midfield line
    D.box(scX, CURB_H + 0.08, scZ - 15.5, 24, 0.03, 0.35, 0xf8fafc);
    D.box(scX, CURB_H + 0.08, scZ + 15.5, 24, 0.03, 0.35, 0xf8fafc);
    D.box(scX - 12, CURB_H + 0.08, scZ, 0.35, 0.03, 31, 0xf8fafc);
    D.box(scX + 12, CURB_H + 0.08, scZ, 0.35, 0.03, 31, 0xf8fafc);
    this.recordFeature({ kind: 'soccer', cx: scX, cz: scZ, w: 26, d: 34 });

    // 4. Central park fountain plaza (NW corner) & dense organic tree groves
    const fx = minX + 26, fz = minZ + 26;
    D.geometry(new THREE.CylinderGeometry(8.5, 8.5, 0.08, 18), 0xd9cfb4, fx, CURB_H + 0.04, fz);
    this.props.add('fountain', fx, CURB_H, fz, 0, 1.15);

    const isClearForTree = (x, z) => {
      if (Math.hypot(x - pondX, z - pondZ) < 33) return false; // stay out of pond
      if (x > cx + 1 && z < minZ + 48) return false;           // stay off sports courts
      if (Math.hypot(x - fx, z - fz) < 11) return false;       // stay out of fountain plaza
      return true;
    };
    for (let k = 0; k < 115; k++) {
      const tx = rng.range(minX + s + 3, maxX - s - 3);
      const tz = rng.range(minZ + s + 3, maxZ - s - 3);
      if (!isClearForTree(tx, tz)) continue;
      this.props.add(rng() < 0.2 ? 'palm' : 'tree', tx, CURB_H, tz, rng() * 6, rng.range(0.85, 1.45));
    }
    for (let k = 0; k < 32; k++) {
      const bx = rng.range(minX + s + 3, maxX - s - 3);
      const bz = rng.range(minZ + s + 3, maxZ - s - 3);
      if (!isClearForTree(bx, bz)) continue;
      this.props.add('bush', bx, CURB_H, bz, rng() * 6, rng.range(0.8, 1.4));
    }

    this.addMesh(D.build(), this.detailMat, true);
    this.zones.park = this.zones.park || [];
    this.zones.park.push({ x: cx, z: cz });
  }

  /**
   * Vice-Dale Metro Mule Central Bus Depot & Corporate HQ (Block [7, 5]).
   * Features an open asphalt turnaround yard, 3-bay steel maintenance canopy,
   * dispatch office building, and glowing cyan/magenta transit fascia.
   */
  genTransitDepot(block, r, W, D) {
    const cx = block.cx, cz = block.cz;
    // Paved asphalt transit apron
    D.box(cx, CURB_H + 0.03, cz, r.x1 - r.x0, 0.06, r.z1 - r.z0, 0x3b4048);
    // Yellow bus bay striping on the west yard (clear for 2 parked driveable buses!)
    for (const bzOff of [-14, -4, 6]) {
      D.box(cx - 12, CURB_H + 0.07, cz + bzOff, 14, 0.03, 0.35, 0xfacc15);
    }

    // Eastside 3-Bay Steel Maintenance Canopy (open front so buses can drive through)
    const canX = cx + 14;
    const canW = 24, canD = 42, canH = 6.2;
    D.box(canX, CURB_H + canH, cz, canW, 0.45, canD, 0x334155);
    // Neon cyan & magenta transit trim along roof fascia
    D.box(canX - canW / 2 - 0.06, CURB_H + canH, cz, 0.14, 0.52, canD, 0x00e5ff);
    D.box(canX - canW / 2 - 0.06, CURB_H + canH - 0.32, cz, 0.14, 0.16, canD, 0xff2a85);
    // Support columns (back wall + spaced front pillars)
    for (const pz of [cz - 19, cz - 6, cz + 7, cz + 19]) {
      D.box(canX - canW / 2 + 0.5, CURB_H + canH / 2, pz, 0.65, canH, 0.65, 0x475569);
      this.addCollider(canX - canW / 2 + 0.5, pz, 0.75, 0.75, canH, CURB_H, 'prop');
    }
    D.box(canX + canW / 2 - 0.5, CURB_H + canH / 2, cz, 0.8, canH, canD, 0x475569);
    this.addCollider(canX + canW / 2 - 0.5, cz, 1.0, canD, canH, CURB_H, 'building');

    // South-West Dispatch Office HQ building
    const offX = cx - 16, offZ = cz + 22;
    this.building(W, D, offX, offZ, 22, 14, 8.0, 0x475569, {
      windows: { u: 3.0, v: 3.0 },
      roof: 0x334155,
      clutter: false
    });
    // Rooftop sign board
    const signTex = makeTextTexture('METRO MULE TRANSIT HQ', {
      bg: '#0f172a',
      color: '#00e5ff',
      border: '#ff2a85',
      size: 40,
      w: 512,
      h: 96
    });
    const signMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 3.0),
      new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide })
    );
    signMesh.position.set(offX, CURB_H + 9.8, offZ - 7.1);
    signMesh.rotation.y = Math.PI;
    this.scene.add(signMesh);

    this.zones.transitDepot = { x: METRO_DEPOT_BOUNDS.hqPos.x, z: METRO_DEPOT_BOUNDS.hqPos.z };
  }

  /** Place instanced Metro Mule bus shelters, route totems, and painted curb bus bays. */
  buildBusStops(islandId, targetProps, targetGroup) {
    const g = new GeoBuilder();
    const y = 0.02;
    for (const stop of BUS_STOPS) {
      if (stop.island !== islandId) continue;
      targetProps.add('busShelter', stop.shelterX, CURB_H, stop.shelterZ, stop.shelterRotY, 1.0);
      targetProps.add('busSignTotem', stop.signX, CURB_H, stop.signZ, stop.shelterRotY, 1.0);

      // Painted yellow & cyan bus-bay rectangle on the road surface
      const isNS = Math.abs(Math.cos(stop.heading)) > 0.5;
      const bw = isNS ? 3.2 : 12.6;
      const bd = isNS ? 12.6 : 3.2;
      g.box(stop.x, y, stop.z, bw, 0.012, bd, 0x2a313a);
      // Outer yellow curb border stripes
      if (isNS) {
        g.box(stop.x, y + 0.008, stop.z - bd * 0.5, bw, 0.012, 0.28, 0xfacc15);
        g.box(stop.x, y + 0.008, stop.z + bd * 0.5, bw, 0.012, 0.28, 0xfacc15);
        g.box(stop.x - bw * 0.5, y + 0.008, stop.z, 0.24, 0.012, bd, 0x00e5ff);
      } else {
        g.box(stop.x - bw * 0.5, y + 0.008, stop.z, 0.28, 0.012, bd, 0xfacc15);
        g.box(stop.x + bw * 0.5, y + 0.008, stop.z, 0.28, 0.012, bd, 0xfacc15);
        g.box(stop.x, y + 0.008, stop.z - bd * 0.5, bw, 0.012, 0.24, 0x00e5ff);
      }
    }
    if (g.vertexCount) {
      const m = new THREE.Mesh(g.build(), this.groundMat);
      m.receiveShadow = true;
      targetGroup.add(m);
    }
  }

  /**
   * Industrial & Logistics Depot block: long corrugated warehouses,
   * semi-truck loading docks, and striped asphalt aprons.
   */
  genIndustrial(block, r, W, D) {
    if (block.bx === METRO_DEPOT_BOUNDS.bx && block.bz === METRO_DEPOT_BOUNDS.bz) {
      this.genTransitDepot(block, r, W, D);
      return;
    }
    const rng = this.rng;
    const isEast = block.bx === 7;
    // Two long warehouses per block
    const whW = isEast ? 22 : 52;
    const whD = isEast ? 48 : 20;
    const positions = isEast
      ? [[r.x0 + 14, block.cz - 8], [r.x1 - 14, block.cz - 8]]
      : [[block.cx, r.z0 + 13], [block.cx, r.z1 - 16]];

    for (const [wx, wz] of positions) {
      const h = rng.range(8.5, 12);
      const col = rng.pick([0x7c8691, 0x6b7580, 0x8b95a0]);
      this.building(W, D, wx, wz, whW, whD, h, col, {
        windows: { u: 6, v: 6 },
        roof: 0x9aa5b1,
        roofType: 'warehouse',
        clutter: false
      });
      // Corrugated roof ribs
      const ribCount = 4;
      for (let i = 0; i < ribCount; i++) {
        const t = -0.35 + (i / (ribCount - 1)) * 0.7;
        if (isEast) D.box(wx + t * whW, CURB_H + h + 0.35, wz, 0.5, 0.5, whD - 2, 0x64748b);
        else D.box(wx, CURB_H + h + 0.35, wz + t * whD, whW - 2, 0.5, 0.5, 0x64748b);
      }
      // Loading dock trailers parked along the warehouse edge
      const trailerCols = [0xd97706, 0xdc2626, 0x2563eb, 0xe2e8f0];
      for (let k = -1; k <= 1; k++) {
        if (isEast) {
          const tx = wx + (wx < block.cx ? whW / 2 + 2.2 : -whW / 2 - 2.2);
          const tz = wz + k * 12;
          D.box(tx, CURB_H + 1.8, tz, 2.8, 3.2, 8.5, rng.pick(trailerCols));
        } else {
          const tx = wx + k * 14;
          const tz = wz + (wz < block.cz ? whD / 2 + 2.2 : -whD / 2 - 2.2);
          D.box(tx, CURB_H + 1.8, tz, 8.5, 3.2, 2.8, rng.pick(trailerCols));
        }
      }
    }
    // Parking stall markings in the remaining yard space
    for (let x = r.x0 + 5; x < r.x1 - 5; x += 4.2) {
      D.box(x, CURB_H + 0.02, r.z1 - 4, 0.15, 0.03, 5.2, 0xe2e8f0);
      if (this.parkingSpots.length < 360) {
        this.parkingSpots.push({ x: x + 2, z: r.z1 - 4, heading: 0, kind: 'industrial' });
      }
    }
  }

  genParking(block, r, W, D, kind) {
    const lineCol = 0xe8e8e8;
    const rows = [r.z0 + 7, r.z0 + 24, r.z1 - 24, r.z1 - 7];
    rows.forEach((rz, ri) => {
      const facing = ri % 2 === 0 ? 0 : Math.PI; // cars nose -z or +z
      for (let x = r.x0 + 4; x < r.x1 - 4; x += 3.6) {
        D.box(x - 1.8, CURB_H + 0.02, rz, 0.15, 0.03, 5.2, lineCol);
        this.parkingSpots.push({ x: x, z: rz, heading: facing, kind });
      }
    });
    // ticket booth
    D.box(r.x0 + 3, CURB_H + 1.3, block.cz, 2.4, 2.6, 2.4, 0xd6d0c4);
    this.addCollider(r.x0 + 3, block.cz, 2.4, 2.4, 3);
  }

  sign(text, x, y, z, rotY, w, h, opts) {
    const tex = makeTextTexture(text, opts);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    this.scene.add(m);
    return m;
  }

  genPolice(block, r, W, D) {
    const cx = block.cx, cz = r.z0 + 14;
    const frontZ = cz - 11.0; // -165.5
    this.building(W, D, cx, cz, 50, 22, 14, 0x9aa7b8, { windows: { u: 3, v: 3.5 }, trim: 0x2c3e66, clutter: false });
    D.box(cx, CURB_H + 4.2, frontZ - 0.1, 50.2, 0.8, 0.2, 0x2c3e66);
    this.sign('POLICE', cx, CURB_H + 10.2, frontZ - 0.15, Math.PI, 16, 3.2, { bg: '#1f3a72', color: '#ffffff', border: '#ffffff' });
    this.sign('PRECINCT 04 — DETENTION & RELEASE', cx, CURB_H + 5.6, frontZ - 0.15, Math.PI, 15, 1.3, { bg: '#141c2b', color: '#f1c40f', border: '#2c3e66' });

    // Security Release Gate archway & dark recessed prison vestibule
    D.box(cx, CURB_H + 2.1, frontZ - 0.12, 5.6, 4.2, 0.35, 0x2c3e66); // Steel frame
    D.box(cx, CURB_H + 1.85, frontZ - 0.22, 4.4, 3.7, 0.2, 0x0d121a); // Dark interior recess
    D.box(cx, CURB_H + 3.9, frontZ - 1.2, 6.4, 0.35, 2.4, 0x1f3a72);  // Release canopy overhang

    // Vertical prison steel bars across the entrance recess
    for (let bx = -1.8; bx <= 1.8; bx += 0.45) {
      // Leave center gap slightly parted where the player steps out
      if (Math.abs(bx) < 0.35) continue;
      D.box(cx + bx, CURB_H + 1.85, frontZ - 0.28, 0.08, 3.6, 0.08, 0x7f8c8d);
    }
    // Horizontal cross-bars
    D.box(cx, CURB_H + 3.1, frontZ - 0.28, 4.4, 0.1, 0.1, 0x7f8c8d);

    // Concrete release walkway to the sidewalk & yellow/black security bollards
    D.box(cx, CURB_H + 0.03, frontZ - 3.2, 5.2, 0.06, 6.4, 0x6c727a);
    for (const side of [-3.2, 3.2]) {
      D.box(cx + side, CURB_H + 0.55, frontZ - 2.2, 0.32, 1.1, 0.32, 0xf1c40f);
      D.box(cx + side, CURB_H + 0.55, frontZ - 4.8, 0.32, 1.1, 0.32, 0xf1c40f);
    }

    // --- LSPD ROOFTOP HELIPAD (y = 14.45) ---
    const padY = POLICE_HELIPAD.roofY;
    D.geometry(new THREE.CylinderGeometry(8.8, 9.2, 0.32, 16), 0x2c3038, cx, padY - 0.16, cz);
    // Yellow circular helipad ring
    D.geometry(new THREE.RingGeometry(6.9, 7.6, 24), 0xfacc15, cx, padY + 0.02, cz, -Math.PI / 2, 0, 0);
    // Crisp white 'H' emblem
    D.box(cx, padY + 0.03, cz, 5.6, 0.04, 1.25, 0xf8fafc);
    D.box(cx - 2.4, padY + 0.03, cz, 1.25, 0.04, 6.4, 0xf8fafc);
    D.box(cx + 2.4, padY + 0.03, cz, 1.25, 0.04, 6.4, 0xf8fafc);
    // 4 Corner aviation beacons around the helipad
    for (const [bx, bz] of [[cx - 8.5, cz - 8.5], [cx + 8.5, cz - 8.5], [cx - 8.5, cz + 8.5], [cx + 8.5, cz + 8.5]]) {
      D.box(bx, padY + 0.25, bz, 0.45, 0.5, 0.45, 0x1e293b);
      this.beaconSpots.push({ x: bx, y: padY + 0.58, z: bz });
    }
    this.recordFeature({ kind: 'helipad', cx, cz, r: 8.8 });

    // --- WALKABLE EXTERIOR STEEL STAIRCASE / RAMP TO ROOFTOP HELIPAD ---
    const pr = POLICE_HELIPAD.ramp;
    const rampCx = (pr.x0 + pr.x1) * 0.5;
    const rampW = pr.x1 - pr.x0;
    const rampDz = pr.zStart - pr.zEnd; // 24m
    const rampDy = pr.yEnd - pr.yStart; // 14.3m
    const rampLen = Math.hypot(rampDz, rampDy);
    const rampPitch = Math.atan2(rampDy, rampDz);
    const rampMidZ = (pr.zStart + pr.zEnd) * 0.5;
    const rampMidY = (pr.yStart + pr.yEnd) * 0.5;

    // Sloped steel deck + side safety guardrails
    D.geometry(new THREE.BoxGeometry(rampW, 0.35, rampLen), 0x475569, rampCx, rampMidY - 0.18, rampMidZ, rampPitch, 0, 0);
    D.geometry(new THREE.BoxGeometry(0.18, 1.05, rampLen), 0xfacc15, pr.x0 + 0.1, rampMidY + 0.45, rampMidZ, rampPitch, 0, 0);
    D.geometry(new THREE.BoxGeometry(0.18, 1.05, rampLen), 0xfacc15, pr.x1 - 0.1, rampMidY + 0.45, rampMidZ, rampPitch, 0, 0);
    // Support columns under the ramp
    for (const frac of [0.33, 0.66, 0.96]) {
      const colZ = pr.zStart - frac * rampDz;
      const colH = pr.yStart + frac * rampDy;
      D.box(pr.x0 + 0.3, CURB_H + colH * 0.5, colZ, 0.45, colH, 0.45, 0x334155);
      D.box(pr.x1 - 0.3, CURB_H + colH * 0.5, colZ, 0.45, colH, 0.45, 0x334155);
    }

    // Express Rooftop Helipad Elevator Door at courtyard base & roof landing
    const eb = POLICE_HELIPAD.elevatorBase;
    D.box(eb.x, CURB_H + 1.5, cz + 11.15, 2.4, 3.0, 0.25, 0x1f3a72);
    this.sign('HELIPAD ACCESS [E]', eb.x, CURB_H + 3.4, cz + 11.25, 0, 4.2, 0.9, { bg: '#0f172a', color: '#facc15', border: '#facc15', size: 44 });
    this.zones.policeHelipadElevator = {
      base: POLICE_HELIPAD.elevatorBase,
      roof: POLICE_HELIPAD.elevatorRoof
    };

    // lot for cruisers
    for (let x = r.x0 + 6; x < r.x1 - 6; x += 4) {
      D.box(x - 2, CURB_H + 0.02, r.z1 - 12, 0.15, 0.03, 5.2, 0xe8e8e8);
      this.policeSpots.push({ x, z: r.z1 - 12, heading: 0 });
    }
    D.quad([r.x0, CURB_H + 0.015, r.z1], [r.x1, CURB_H + 0.015, r.z1], [r.x1, CURB_H + 0.015, cz + 12], [r.x0, CURB_H + 0.015, cz + 12], 0x45484d);
    this.zones.police = { x: cx, z: r.z0 - 2 };
  }

  genHospital(block, r, W, D) {
    const cx = block.cx, cz = block.cz;
    this.building(W, D, cx, cz, 44, 34, 22, 0xeeeeea, { windows: { u: 3, v: 3.6 }, trim: 0xc0392b, clutter: false });
    D.geometry(new THREE.CylinderGeometry(9, 9, 0.3, 16), 0x3a3d42, cx, CURB_H + 22.6, cz);
    D.box(cx, CURB_H + 22.8, cz, 8, 0.05, 1.6, 0xffffff);
    D.box(cx - 3.2, CURB_H + 22.8, cz, 1.6, 0.05, 7, 0xffffff);
    D.box(cx + 3.2, CURB_H + 22.8, cz, 1.6, 0.05, 7, 0xffffff);
    this.sign('✚ HOSPITAL', cx, CURB_H + 17, cz + 17.05, 0, 18, 3.6, { bg: '#ffffff', color: '#c0392b' });
    this.sign('✚ HOSPITAL', cx, CURB_H + 17, cz - 17.05, Math.PI, 18, 3.6, { bg: '#ffffff', color: '#c0392b' });
    for (const [px, pz] of [[r.x0 + 4, r.z0 + 4], [r.x1 - 4, r.z0 + 4], [r.x0 + 4, r.z1 - 4], [r.x1 - 4, r.z1 - 4]]) {
      this.props.add('palm', px, CURB_H, pz, 0, 1);
    }
    this.zones.hospital = { x: cx, z: block.z1 - 1.5 };
  }

  genAmmu(block, r, W, D) {
    // half the block is regular midtown, the north side has the gun shop
    const cx = block.cx, cz = r.z0 + 9;
    this.building(W, D, cx, cz, 26, 16, 7, 0x6d6a62, { windows: { u: 4, v: 7 }, clutter: false });
    this.sign('AMMU-NATION', cx, CURB_H + 5.2, cz - 8.06, Math.PI, 14, 2.4, { bg: '#111111', color: '#e74c3c', border: '#e74c3c' });
    for (let i = 0; i < 3; i++) {
      const bx = r.x0 + 11 + i * 23;
      this.building(W, D, bx, r.z1 - 14, 20, 26, 10 + this.rng() * 18, this.rng.pick(MID));
    }
    this.zones.ammu = { x: cx, z: block.z0 + 1.5 };
  }

  genMall(block, r, W, D) {
    this.mallBuilder = new MallBuilder(this);
    this.mallBuilder.build(block, r, W, D);
  }

  genNightclub(block, r, W, D) {
    const cx = block.cx;
    const clubCz = block.cz - 5; // z in [-71, -29], leaving spacious South VIP forecourt
    const clubW = 46, clubD = 42, clubH = 14.5;
    this.building(W, D, cx, clubCz, clubW, clubD, clubH, 0x1d1633, {
      windows: { u: 4, v: 4 },
      roof: 0x140e24,
      trim: 0xff2a85,
      clutter: false
    });

    // Neon magenta + cyan Art Deco trim bands (emissive meshes)
    const pinkNeon = new THREE.MeshStandardMaterial({
      color: 0xff2a85, emissive: 0xff2a85, emissiveIntensity: 1.3, roughness: 0.25
    });
    const cyanNeon = new THREE.MeshStandardMaterial({
      color: 0x00e5ff, emissive: 0x00e5ff, emissiveIntensity: 1.2, roughness: 0.25
    });
    const frontZ = clubCz + clubD / 2; // -29
    const band1 = new THREE.Mesh(new THREE.BoxGeometry(clubW + 0.5, 0.35, clubD + 0.5), pinkNeon);
    band1.position.set(cx, CURB_H + 5.2, clubCz);
    const band2 = new THREE.Mesh(new THREE.BoxGeometry(clubW + 0.4, 0.3, clubD + 0.4), cyanNeon);
    band2.position.set(cx, CURB_H + clubH - 0.6, clubCz);
    this.scene.add(band1, band2);

    // Entrance canopy & glowing doorway recess
    D.box(cx, CURB_H + 4.3, frontZ + 2.2, 11.5, 0.4, 4.4, 0x160f28);
    D.box(cx, CURB_H + 2.0, frontZ + 0.1, 6.2, 4.0, 0.25, 0x3b124d);
    this.sign('MALIBU CLUB', cx, CURB_H + 9.2, frontZ + 0.15, 0, 18, 3.4, {
      bg: '#160926', color: '#ff40a6', border: '#00e5ff', size: 46
    });
    this.sign('VIP LOUNGE • OPEN LATE', cx, CURB_H + 5.4, frontZ + 4.45, 0, 10.5, 1.0, {
      bg: '#11071e', color: '#00e5ff', border: '#ff2a85', size: 28
    });

    // Red-carpet VIP forecourt + gold stanchion posts (walkable, no collider!)
    D.box(cx, CURB_H + 0.025, frontZ + 9.5, 6.4, 0.04, 19.0, 0xb91c1c);
    for (let zOff = 3.5; zOff <= 16.5; zOff += 3.2) {
      for (const side of [-3.4, 3.4]) {
        D.box(cx + side, CURB_H + 0.5, frontZ + zOff, 0.16, 1.0, 0.16, 0xfacc15);
      }
    }
    // Decorative palms flanking the club courtyard
    for (const [px, pz] of [[r.x0 + 4.5, r.z1 - 4.5], [r.x1 - 4.5, r.z1 - 4.5], [r.x0 + 4.5, r.z0 + 4.5], [r.x1 - 4.5, r.z0 + 4.5]]) {
      this.props.add('palm', px, CURB_H, pz, 0, 1.05);
    }
    const clubLight = new THREE.PointLight(0xff2a85, 2.8, 36, 1.6);
    clubLight.position.set(cx, CURB_H + 5.2, frontZ + 5.5);
    this.scene.add(clubLight);
  }

  genBar(block, r, W, D) {
    const cx = block.cx;
    const barCz = block.cz + 5; // z in [120, 160], leaving open North patio facing z=90
    const barW = 44, barD = 40, barH = 11.5;
    this.building(W, D, cx, barCz, barW, barD, barH, 0x3a2628, {
      windows: { u: 3.5, v: 3.5 },
      roof: 0x261719,
      trim: 0xf59e0b,
      clutter: false
    });

    const frontZ = barCz - barD / 2; // 120
    const amberNeon = new THREE.MeshStandardMaterial({
      color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 1.15, roughness: 0.3
    });
    const pinkNeon = new THREE.MeshStandardMaterial({
      color: 0xf43f5e, emissive: 0xf43f5e, emissiveIntensity: 1.1, roughness: 0.3
    });
    const trimBand = new THREE.Mesh(new THREE.BoxGeometry(barW + 0.4, 0.3, barD + 0.4), amberNeon);
    trimBand.position.set(cx, CURB_H + 4.8, barCz);
    const roofBand = new THREE.Mesh(new THREE.BoxGeometry(barW + 0.4, 0.25, barD + 0.4), pinkNeon);
    roofBand.position.set(cx, CURB_H + barH - 0.4, barCz);
    this.scene.add(trimBand, roofBand);

    // Patio awning + warm bar facade facing North (-Z)
    D.box(cx, CURB_H + 3.8, frontZ - 2.0, 14.0, 0.35, 4.0, 0x7f1d1d);
    D.box(cx, CURB_H + 1.9, frontZ - 0.1, 5.4, 3.8, 0.22, 0x451a03);
    this.sign('VICE ROXY BAR', cx, CURB_H + 7.6, frontZ - 0.15, Math.PI, 16, 3.0, {
      bg: '#1c0f13', color: '#fbbf24', border: '#f43f5e', size: 42
    });
    this.sign('DRINKS • MUSIC • COCKTAILS', cx, CURB_H + 4.7, frontZ - 4.05, Math.PI, 12, 0.95, {
      bg: '#140b0e', color: '#fb7185', border: '#fbbf24', size: 24
    });

    // Warm patio floor paving + cocktail planters (walkable, no collider!)
    D.box(cx, CURB_H + 0.02, frontZ - 9.5, 28.0, 0.03, 18.0, 0x573b36);
    for (const [px, pz] of [[cx - 16, frontZ - 4], [cx + 16, frontZ - 4], [r.x0 + 4.5, r.z0 + 4.5], [r.x1 - 4.5, r.z0 + 4.5]]) {
      this.props.add('palm', px, CURB_H, pz, 0, 0.95);
    }
    const barLight = new THREE.PointLight(0xf59e0b, 2.5, 34, 1.6);
    barLight.position.set(cx, CURB_H + 4.5, frontZ - 5.5);
    this.scene.add(barLight);
  }

  // ------------------------------------------------------------ props
  buildStreetProps() {
    const rng = this.rng;
    const off = ROAD_HALF + 0.7;
    for (let i = 0; i <= GRID; i++) {
      const r = ROADS[i];
      for (let j = 0; j < GRID; j++) {
        const a = ROADS[j] + ROAD_HALF + 6, b = ROADS[j + 1] - ROAD_HALF - 6;
        const skipNS = i === 6 && (j === 1 || j === 2);
        const skipEW = i === 2 && (j === 5 || j === 6);
        for (let t = a + 6; t < b; t += 30) {
          // NS road lamps (both sides; Sakura Avenue i=3, j=4 uses vintage lanterns)
          if (!skipNS && !(i === 3 && j === 4)) {
            this.props.add('lamp', r + off, CURB_H, t, Math.PI / 2);
            this.props.add('lamp', r - off, CURB_H, t + 15, -Math.PI / 2);
          }
          // EW road lamps
          if (!skipEW) {
            this.props.add('lamp', t, CURB_H, r + off, 0);
            this.props.add('lamp', t + 15, CURB_H, r - off, Math.PI);
          }
        }
        if (!skipNS && rng() < 0.4) this.props.add('hydrant', r + off, CURB_H, a + rng.range(5, 50), 0);
        if (!skipEW && rng() < 0.4) this.props.add('bin', a + rng.range(5, 50), CURB_H, r - off, 0);
        // boulevard palms on the central avenues
        if (i === 4) {
          for (let t = a + 2; t < b; t += 15) {
            this.props.add('palm', r + off, CURB_H, t + 7, rng() * 6, rng.range(0.9, 1.1));
            this.props.add('palm', r - off, CURB_H, t, rng() * 6, rng.range(0.9, 1.1));
          }
        }
      }
    }
    // Curb-side street trees with iron grates on downtown / midtown sidewalks.
    // Placed in the gaps between lamps; deterministic hash (no rng) keeps the city identical.
    this.buildStreetTrees();

    // Traffic lights at every intersection corner (skipping internal Grand Central Park intersection)
    const c = ROAD_HALF + 0.6;
    for (const x of ROADS) {
      for (const z of ROADS) {
        if (x === 180 && z === -180) continue;
        this.props.addTrafficLight(x + c, CURB_H, z + c, Math.PI, 'z');   // faces +z (northbound)
        this.props.addTrafficLight(x - c, CURB_H, z - c, 0, 'z');         // faces -z (southbound)
        this.props.addTrafficLight(x - c, CURB_H, z + c, Math.PI / 2, 'x');  // faces -x (eastbound)
        this.props.addTrafficLight(x + c, CURB_H, z - c, -Math.PI / 2, 'x'); // faces +x (westbound)
      }
    }
  }

  buildStreetTrees() {
    const urban = (blk) => blk && (blk.type === DISTRICT.DOWNTOWN || blk.type === DISTRICT.MIDTOWN);
    const off = ROAD_HALF + 0.9; // trunk collider stays clear of the 9.5m pedestrian walk line
    const blockers = [...(this.props.items.hydrant || []), ...(this.props.items.bin || [])];
    const clear = (x, z) => blockers.every((p) => (p.x - x) ** 2 + (p.z - z) ** 2 > 2.5 * 2.5);
    const yaw = (x, z) => {
      const s = Math.sin(x * 3.17 + z * 1.91) * 43758.5453;
      return (s - Math.floor(s)) * Math.PI * 2;
    };
    const plant = (x, z) => { if (clear(x, z)) this.props.add('streetTree', x, CURB_H, z, yaw(x, z), 1); };

    for (let i = 0; i <= GRID; i++) {
      const r = ROADS[i];
      for (let j = 0; j < GRID; j++) {
        const base = ROADS[j];
        // Lamps: +side at base+20/+50, -side at base+35/+65 -> trees fill the opposite gaps
        const plusT = [base + 35, base + 65], minusT = [base + 20, base + 50];
        // NS road at x = r (skip the palm boulevard at i === 4 and Sakura Avenue at i=3,j=4)
        if (i !== 4 && !(i === 3 && j === 4)) {
          if (urban(this.layout.getBlock(i, j))) plusT.forEach((t) => plant(r + off, t));
          if (urban(this.layout.getBlock(i - 1, j))) minusT.forEach((t) => plant(r - off, t));
        }
        // EW road at z = r
        if (urban(this.layout.getBlock(j, i))) plusT.forEach((t) => plant(t, r + off));
        if (urban(this.layout.getBlock(j, i - 1))) minusT.forEach((t) => plant(t, r - off));
      }
    }
  }

  buildOuterRing() {
    const rng = this.rng;
    // Palms on the beach edge and trees in the green belt
    for (let t = -LAND_HALF + 10; t < LAND_HALF - 10; t += 18) {
      const bridgeGap = Math.abs(t) < 16;
      const edgeSpots = [[t, LAND_HALF - 4], [t, -LAND_HALF + 4], [LAND_HALF - 4, t]];
      if (!bridgeGap) edgeSpots.push([-LAND_HALF + 4, t]);
      for (const [x, z] of edgeSpots) {
        const px = x + rng.range(-2, 2);
        const pz = z + rng.range(-1, 1);
        const rot = rng() * 6;
        const sc = rng.range(0.9, 1.2);
        if (!this.layout.isNearRailTrack(px, pz, 6.0)) {
          this.props.add('palm', px, CURB_H, pz, rot, sc);
        }
      }
      const beltSpots = [[t + 9, ROAD_EXTENT + 20], [t + 9, -ROAD_EXTENT - 20], [ROAD_EXTENT + 20, t + 9]];
      if (!bridgeGap) beltSpots.push([-ROAD_EXTENT - 20, t + 9]);
      for (const [x, z] of beltSpots) {
        if (rng() < 0.6) {
          const tx = x + rng.range(-6, 6);
          const tz = z + rng.range(-6, 6);
          const rot = rng() * 6;
          const sc = rng.range(0.9, 1.4);
          if (!this.layout.isNearRailTrack(tx, tz, 6.0)) {
            this.props.add('tree', tx, CURB_H, tz, rot, sc);
          }
        }
      }
    }
    // A few beach umbrellas & sunbathing towels
    const g = new GeoBuilder();
    const cols = [0xe74c3c, 0x3498db, 0xf1c40f, 0x2ecc71, 0xffffff];
    for (let z = -380; z < 380; z += 26) {
      const x = LAND_HALF + 10 + rng.range(-3, 5);
      const y = -((x - LAND_HALF) / 50) * 0.82;
      g.geometry(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 4), 0xdddddd, x, y + 1.3, z);
      g.geometry(new THREE.ConeGeometry(1.6, 0.7, 8), rng.pick(cols), x, y + 2.6, z);
      g.box(x + 1.4, y + 0.2, z, 0.8, 0.12, 1.9, rng.pick(cols));
      this.beachSpots.push({
        x: x + 1.4,
        y: y + 0.26,
        z: z,
        umbrellaX: x,
        umbrellaZ: z,
        occupiedBy: null
      });
    }
    this.addMesh(g.build(), this.detailMat, true);
    this.buildMarinaPier();
  }

  /**
   * Wooden Vespucci South Marina boardwalk, finger piers & moored boats
   * jutting out into the southern bay (z: 412..486, x: -75..75).
   */
  buildMarinaPier() {
    const g = new GeoBuilder();
    const wood = 0xa87948, post = 0x6b4c2e;
    const deckY = 0.55;
    // Main coastal boardwalk spine along z = 448
    g.box(0, deckY, 448, 150, 0.35, 6.5, wood);
    // Access ramp from southern edge of island (z = 410 -> 448)
    g.box(0, deckY, 429, 9, 0.35, 38, wood);
    const pierXs = [-60, -24, 24, 60];
    const boats = [];
    for (const px of pierXs) {
      // Finger pier jutting south into ocean
      g.box(px, deckY, 468, 4.2, 0.35, 36, wood);
      for (let pz = 452; pz <= 484; pz += 10) {
        g.box(px - 1.8, -0.3, pz, 0.45, 2.2, 0.45, post);
        g.box(px + 1.8, -0.3, pz, 0.45, 2.2, 0.45, post);
      }
      // Moored low-poly speedboats alongside each pier
      for (const [side, bz, col] of [[-1, 462, 0xf8fafc], [1, 474, 0xef4444]]) {
        const bx = px + side * 6.2;
        g.box(bx, -0.25, bz, 3.6, 0.85, 9.5, col);
        g.box(bx, 0.35, bz - 1.0, 2.4, 0.65, 4.2, 0x38bdf8);
        boats.push({ x: bx, z: bz, w: 3.6, d: 9.5, color: col });
      }
    }
    this.addMesh(g.build(), this.detailMat, true);
    this.recordFeature({ kind: 'marina', pierXs, spineZ: 448, boats });
  }

  // ------------------------------------------------------------ Island 2 (Vice Island)
  buildIsland2() {
    const rng = this.rng;
    const cx = ISLAND2_CX, cz = ISLAND2_CZ;
    const EX = ISLAND2_ROAD_EXTENT_X, EZ = ISLAND2_ROAD_EXTENT_Z;
    const L = ISLAND2_LAND_HALF, h = CURB_H;

    // 1. Ground + Sand Beach (always visible across the bay as 2 merged meshes)
    const a2 = new GeoBuilder();
    const rep2X = (EX * 2) / 18, rep2Z = (EZ * 2) / 18;
    a2.quad([cx - EX, 0, cz + EZ], [cx + EX, 0, cz + EZ], [cx + EX, 0, cz - EZ], [cx - EX, 0, cz - EZ], 0xffffff, [
      [0, 0], [rep2X, 0], [rep2X, rep2Z], [0, rep2Z]
    ]);
    const a2Mesh = new THREE.Mesh(a2.build(), this.asphaltMat);
    a2Mesh.receiveShadow = true;
    this.island2SkylineGroup.add(a2Mesh);

    const g = new GeoBuilder();
    const ring = (x0, z0, x1, z1, col) => g.box((x0 + x1) / 2, h / 2, (z0 + z1) / 2, x1 - x0, h, z1 - z0, col);
    ring(cx - L, cz - L, cx + L, cz - EZ, 0x6f9a4a);
    ring(cx - L, cz + EZ, cx + L, cz + L, 0x6f9a4a);
    ring(cx - L, cz - EZ, cx - EX, cz + EZ, 0x6f9a4a);
    // East side split around z = [-ROAD_HALF, ROAD_HALF] for the Ocean Bay Bridge approach
    ring(cx + EX, cz - EZ, cx + L, -ROAD_HALF, 0x6f9a4a);
    ring(cx + EX, ROAD_HALF, cx + L, cz + EZ, 0x6f9a4a);

    const gMesh = new THREE.Mesh(g.build(), this.groundMat);
    gMesh.receiveShadow = true;
    this.island2SkylineGroup.add(gMesh);

    // Sloped sandy Vice Beach
    const b = new GeoBuilder();
    const B = ISLAND2_BEACH_HALF, O = B + 85;
    const sand = 0xe8d5a7, wet = 0xc8b27e;
    const sides = [
      [[cx - L, cz - L], [cx + L, cz - L], [cx + B, cz - B], [cx - B, cz - B]],
      [[cx + L, cz + L], [cx - L, cz + L], [cx - B, cz + B], [cx + B, cz + B]],
      [[cx - L, cz + L], [cx - L, cz - L], [cx - B, cz - B], [cx - B, cz + B]],
      [[cx + L, cz - L], [cx + L, cz + L], [cx + B, cz + B], [cx + B, cz - B]]
    ];
    for (const [a, c, d, e] of sides) {
      b.quad([a[0], 0, a[1]], [c[0], 0, c[1]], [d[0], -0.82, d[1]], [e[0], -0.82, e[1]], sand);
      const dx1 = d[0] - cx, dz1 = d[1] - cz;
      const ex1 = e[0] - cx, ez1 = e[1] - cz;
      const k = O / B;
      b.quad([e[0], -0.82, e[1]], [d[0], -0.82, d[1]], [cx + dx1 * k, -2.5, cz + dz1 * k], [cx + ex1 * k, -2.5, cz + ez1 * k], wet);
    }
    const beachMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
    const bMesh = new THREE.Mesh(b.build(), beachMat);
    bMesh.receiveShadow = true;
    this.island2SkylineGroup.add(bMesh);

    // 2. Road Markings (detail group — culled when far on Island 1)
    const rm = new GeoBuilder();
    const my = 0.015;
    const yellow = 0xf2c230, white = 0xf2f2f2;
    const rect = (x0, z0, x1, z1, col) => rm.quad([x0, my, z1], [x1, my, z1], [x1, my, z0], [x0, my, z0], col);
    for (let i = 0; i <= ISLAND2_GRID; i++) {
      const rx = ISLAND2_ROADS_X[i];
      const rz = ISLAND2_ROADS_Z[i];
      for (let j = 0; j < ISLAND2_GRID; j++) {
        // Skip NS road segments absorbed into Airport (i=5, j>=3) or Sandy Shores Desert (i<=1, j<=1)
        if (!(i === 5 && j >= 3) && !(i <= 1 && j <= 1)) {
          const z0 = ISLAND2_ROADS_Z[j] + ROAD_HALF, z1 = ISLAND2_ROADS_Z[j + 1] - ROAD_HALF;
          rect(rx - 0.28, z0 + 3.5, rx - 0.12, z1 - 3.5, yellow);
          rect(rx + 0.12, z0 + 3.5, rx + 0.28, z1 - 3.5, yellow);
          for (let z = z0 + 5; z < z1 - 5; z += 9) {
            rect(rx - 3.9, z, rx - 3.7, z + 3, white);
            rect(rx + 3.7, z, rx + 3.9, z + 3, white);
          }
        }

        // Skip EW road segments absorbed into Airport (i in [4,5], j>=4) or Sandy Shores Desert (i<=1, j<=1)
        if (!((i === 4 || i === 5) && j >= 4) && !(i <= 1 && j <= 1)) {
          const x0 = ISLAND2_ROADS_X[j] + ROAD_HALF, x1 = ISLAND2_ROADS_X[j + 1] - ROAD_HALF;
          rect(x0 + 3.5, rz - 0.28, x1 - 3.5, rz - 0.12, yellow);
          rect(x0 + 3.5, rz + 0.12, x1 - 3.5, rz + 0.28, yellow);
          for (let x = x0 + 5; x < x1 - 5; x += 9) {
            rect(x, rz - 3.9, x + 3, rz - 3.7, white);
            rect(x, rz + 3.7, x + 3, rz + 3.9, white);
          }
        }
      }
    }
    const rmMesh = new THREE.Mesh(rm.build(), this.groundMat);
    rmMesh.receiveShadow = true;
    this.island2DetailGroup.add(rmMesh);

    // 3. Vice Island Districts (Skyline towers go to island2SkylineGroup, low blocks to island2DetailGroup)
    const skyW = new GeoBuilder(); // skyline windowed walls
    const skyD = new GeoBuilder(); // skyline parapets, spires, Art Deco crowns & neon trims
    const detW = new GeoBuilder(); // low-rise windowed walls
    const detD = new GeoBuilder(); // sidewalks, lot grounds, roofs, awnings, pools & clutter

    for (const block of this.layout.island2Blocks) {
      const { x0, x1, z0, z1, type } = block;
      if (type === DISTRICT.VICE_AIRPORT || type === DISTRICT.VICE_DESERT) continue; // Built as unified zones below
      const w = x1 - x0, d = z1 - z0;
      const bcx = (x0 + x1) / 2, bcz = (z0 + z1) / 2;

      // Sidewalk slab
      detD.box(bcx, h / 2, bcz, w, h, d, 0xbcb7ad);
      const s = SIDEWALK_W;
      const lotColor = {
        [DISTRICT.VICE_PARK]: 0x4b8f44,
        [DISTRICT.VICE_DOWNTOWN]: 0xcfc8bb,
        [DISTRICT.VICE_STRIP]: 0xd8d0c3,
        [DISTRICT.VICE_MARINA]: 0x9da3a8,
        [DISTRICT.VICE_RESIDENTIAL]: 0x72a854,
        [DISTRICT.VICE_DEALERSHIP]: 0x262a32
      }[type] || 0xa9a49a;
      detD.quad([x0 + s, h + 0.01, z1 - s], [x1 - s, h + 0.01, z1 - s], [x1 - s, h + 0.01, z0 + s], [x0 + s, h + 0.01, z0 + s], lotColor);

      const inner = { x0: x0 + s + 0.5, x1: x1 - s - 0.5, z0: z0 + s + 0.5, z1: z1 - s - 0.5 };
      if (type === DISTRICT.VICE_PARK) {
        this.genVicePark(inner, bcx, bcz, detD);
      } else if (type === DISTRICT.VICE_DEALERSHIP) {
        this.genViceDealership(inner, bcx, bcz, skyD, detD);
      } else if (type === DISTRICT.VICE_DOWNTOWN) {
        this.genViceDowntown(inner, skyW, skyD, detW, detD);
      } else if (type === DISTRICT.VICE_STRIP) {
        this.genViceStrip(inner, skyW, skyD, detD);
      } else if (type === DISTRICT.VICE_MARINA) {
        this.genViceMarina(inner, detW, detD);
      } else {
        this.genViceResidential(inner, detW, detD);
      }
    }

    // Build Escobar International Airport (SE 2x3) & Sandy Shores Desert (NW 2x2) on Vice Island
    this.genViceAirport(skyW, skyD, detW, detD);
    this.genViceDesert(skyD, detD);

    if (skyW.vertexCount) {
      const skyWMesh = new THREE.Mesh(skyW.build(), this.buildingMat);
      skyWMesh.castShadow = true;
      skyWMesh.receiveShadow = true;
      this.island2SkylineGroup.add(skyWMesh);
    }
    if (skyD.vertexCount) {
      const skyDMesh = new THREE.Mesh(skyD.build(), this.detailMat);
      skyDMesh.castShadow = true;
      skyDMesh.receiveShadow = true;
      this.island2SkylineGroup.add(skyDMesh);
    }
    if (detW.vertexCount) {
      const detWMesh = new THREE.Mesh(detW.build(), this.buildingMat);
      detWMesh.castShadow = true;
      detWMesh.receiveShadow = true;
      this.island2DetailGroup.add(detWMesh);
    }
    if (detD.vertexCount) {
      const detDMesh = new THREE.Mesh(detD.build(), this.detailMat);
      detDMesh.castShadow = true;
      detDMesh.receiveShadow = true;
      this.island2DetailGroup.add(detDMesh);
    }

    // 4. Street lamps & beachfront palms on Island 2 (only active when player is near Island 2)
    for (let i = 0; i <= ISLAND2_GRID; i++) {
      const rx = ISLAND2_ROADS_X[i];
      for (let j = 0; j < ISLAND2_GRID; j++) {
        if (i === 5 && j >= 3) continue; // No street lamps inside Airport runway/tarmac
        if (i <= 1 && j <= 1) continue; // No street lamps inside Sandy Shores Desert
        const zBase = ISLAND2_ROADS_Z[j];
        // On perimeter roads bordering the airport/desert, only place lamps on the city side
        const isAirportWestEdge = i === 4 && j >= 3;
        const isAirportEastEdge = i === 6 && j >= 3;
        const isDesertEastEdge = i === 2 && j <= 1;
        if (!isAirportWestEdge) {
          this.propsIsland2.add('lamp', rx + ROAD_HALF + 0.5, h, zBase + 25, Math.PI / 2, 1);
        }
        if (!isAirportEastEdge && !isDesertEastEdge) {
          this.propsIsland2.add('lamp', rx - ROAD_HALF - 0.5, h, zBase + 65, -Math.PI / 2, 1);
        }
      }
    }
    for (let t = -ISLAND2_LAND_HALF + 16; t <= ISLAND2_LAND_HALF - 16; t += 24) {
      // Skip tropical perimeter palms along the NW Sandy Shores Desert edges & rail corridor
      if (cz + t >= -90) {
        const px = cx - ISLAND2_LAND_HALF + 5, pz = cz + t, rot = rng() * 6;
        if (!this.layout.isNearRailTrack(px, pz, 6.0)) {
          this.propsIsland2.add('palm', px, h, pz, rot, 1.15);
        }
      }
      if (cx + t >= -1080) {
        const px = cx + t, pz = cz - ISLAND2_LAND_HALF + 5, rot = rng() * 6;
        if (!this.layout.isNearRailTrack(px, pz, 6.0)) {
          this.propsIsland2.add('palm', px, h, pz, rot, 1.1);
        }
      }
      const px = cx + t, pz = cz + ISLAND2_LAND_HALF - 5, rot = rng() * 6;
      if (!this.layout.isNearRailTrack(px, pz, 6.0)) {
        this.propsIsland2.add('palm', px, h, pz, rot, 1.1);
      }
    }
  }

  /** Shared roof parapet + rooftop HVAC clutter for Vice Island buildings. */
  _addViceRoofDetails(D, cx, cz, w, d, roofY, opts = {}) {
    const rng = this.rng;
    if (opts.parapet !== false) {
      const pc = opts.trim || 0x9aa0a6;
      D.box(cx, roofY + 0.4, cz - d / 2 + 0.2, w, 0.8, 0.4, pc);
      D.box(cx, roofY + 0.4, cz + d / 2 - 0.2, w, 0.8, 0.4, pc);
      D.box(cx - w / 2 + 0.2, roofY + 0.4, cz, 0.4, 0.8, d, pc);
      D.box(cx + w / 2 - 0.2, roofY + 0.4, cz, 0.4, 0.8, d, pc);
    }
    if (opts.clutter !== false && w > 8 && d > 8) {
      const n = 1 + Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) {
        const bw = 1.6 + rng() * 2.6, bd = 1.6 + rng() * 2.6;
        const bx = cx + (rng() - 0.5) * Math.max(1, w - bw - 3);
        const bz = cz + (rng() - 0.5) * Math.max(1, d - bd - 3);
        D.box(bx, roofY + 0.7, bz, bw, 1.4, bd, 0x9fa3a8);
      }
    }
  }

  genVicePark(r, bcx, bcz, detD) {
    const rng = this.rng;
    const h = CURB_H;
    const pw = r.x1 - r.x0, pd = r.z1 - r.z0;
    // Paved cross pathways + central plaza
    detD.box(bcx, h + 0.03, bcz, pw, 0.05, 5.5, 0xcbc5b9);
    detD.box(bcx, h + 0.03, bcz, 5.5, 0.05, pd, 0xcbc5b9);
    detD.geometry(new THREE.CylinderGeometry(8, 8, 0.08, 16), 0xcbc5b9, bcx, h + 0.04, bcz);
    // Tiered stone fountain
    detD.geometry(new THREE.CylinderGeometry(4.8, 5.2, 0.8, 12), 0xd4cfc4, bcx, h + 0.4, bcz);
    detD.geometry(new THREE.CylinderGeometry(4.0, 4.0, 0.2, 12), 0x39a7d6, bcx, h + 0.8, bcz);
    detD.geometry(new THREE.CylinderGeometry(1.4, 1.8, 1.6, 10), 0xe2ddd2, bcx, h + 1.2, bcz);
    this.addCollider(bcx, bcz, 9.6, 9.6, 1.8, h, 'prop');
    for (const [px, pz] of [[-21, -21], [21, -21], [-21, 21], [21, 21]]) {
      this.propsIsland2.add('palm', bcx + px, h, bcz + pz, rng() * 6, rng.range(0.95, 1.25));
    }
    this.propsIsland2.add('bench', bcx - 7, h, bcz + 4, Math.PI / 2);
    this.propsIsland2.add('bench', bcx + 7, h, bcz - 4, -Math.PI / 2);
  }

  /**
   * Builds the luxury glass-walled Lamborghini Supercar Dealership & Showroom
   * replacing Block [4, 2] on Vice Island (facing South onto z = 0 Vice Boulevard).
   */
  genViceDealership(inner, bcx, bcz, skyD, detD) {
    const h = CURB_H;
    const { x0, x1, z0, z1, doorX0, doorX1, height } = LAMBO_DEALERSHIP;
    const bw = x1 - x0;        // 48m
    const bd = z1 - z0;        // 34m
    const cx = (x0 + x1) / 2;  // -855
    const cz = (z0 + z1) / 2;  // -51
    const wallT = 0.65;
    const roofY = h + height;

    // 1. Exterior Forecourt Plaza, Driveway & Palm Landscaping
    // Smooth dark basalt forecourt in front of the showroom
    detD.box(cx, h + 0.02, z1 + 12.5, bw + 12, 0.04, 25, 0x2b303a);
    // Asphalt test-drive apron connecting open 12m entrance to South z = 0 street
    detD.box(cx, h + 0.025, z1 + 13.5, 13.5, 0.04, 27, 0x1f232b);
    // Gold architectural inlay stripes flanking the driveway
    for (const sx of [doorX0 - 0.4, doorX1 + 0.4]) {
      detD.box(sx, h + 0.032, z1 + 12.5, 0.35, 0.03, 24, 0xffbe00);
    }
    // Glowing stainless bollards along front forecourt curb (leaving driveway open)
    for (let bx = x0 - 4; bx <= x1 + 4; bx += 5.5) {
      if (bx > doorX0 - 1.2 && bx < doorX1 + 1.2) continue;
      detD.box(bx, h + 0.45, z1 + 21.5, 0.24, 0.90, 0.24, 0x334155);
      detD.box(bx, h + 0.88, z1 + 21.5, 0.28, 0.14, 0.28, 0xffbe00);
    }
    // Corner luxury palm planters around the block
    for (const [px, pz] of [
      [inner.x0 + 4.5, inner.z0 + 4.5],
      [inner.x1 - 4.5, inner.z0 + 4.5],
      [inner.x0 + 4.5, inner.z1 - 4.5],
      [inner.x1 - 4.5, inner.z1 - 4.5]
    ]) {
      detD.box(px, h + 0.35, pz, 3.6, 0.7, 3.6, 0x1e222a);
      detD.box(px, h + 0.72, pz, 3.7, 0.08, 3.7, 0xffbe00);
      this.propsIsland2.add('palm', px, h + 0.4, pz, 0.4, 1.15);
    }

    // 2. Polished Interior Showroom Floor & Elevated Supercar Podiums
    // Light travertine marble interior floor
    detD.box(cx, h + 0.04, cz, bw - 0.6, 0.08, bd - 0.6, 0xd9dde2);
    // Dark obsidian center carpet runner from grand entrance to reception desk
    detD.box(cx, h + 0.055, cz + 1.0, 9.5, 0.04, bd - 3.0, 0x1d2129);
    // 3 Circular Gold-Rimmed Showcase Podiums inside behind the glass
    const podiums = [
      { x: cx,      z: cz + 2.5, r: 3.9 }, // Center Hero Turntable
      { x: cx - 14, z: cz + 7.0, r: 3.3 }, // West Front Glass Showcase
      { x: cx + 14, z: cz + 7.0, r: 3.3 }  // East Front Glass Showcase
    ];
    for (const p of podiums) {
      detD.geometry(new THREE.CylinderGeometry(p.r + 0.18, p.r + 0.28, 0.14, 24), 0xffbe00, p.x, h + 0.11, p.z);
      detD.geometry(new THREE.CylinderGeometry(p.r, p.r, 0.16, 24), 0x181b22, p.x, h + 0.12, p.z);
    }

    // 3. Solid Back Wall (North) + Stealth Architectural Roof & Cantilever Canopy
    // Back obsidian wall
    detD.box(cx, h + height / 2, z0 + wallT / 2, bw, height, wallT, 0x181c22);
    // Gold horizontal feature accents on interior back wall
    detD.box(cx, h + 6.4, z0 + wallT + 0.06, bw - 8, 0.18, 0.10, 0xffbe00);
    detD.box(cx, h + 2.4, z0 + wallT + 0.06, bw - 8, 0.14, 0.10, 0xffbe00);
    this.addCollider(cx, z0 + wallT / 2, bw, wallT + 0.4, height, h);

    // Cantilevered stealth roof deck (overhangs front entrance by 3.5m)
    skyD.box(cx, roofY + 0.75, cz + 1.4, bw + 3.2, 1.5, bd + 4.8, 0x171a20);
    // Lamborghini Gold LED perimeter fascia band wrapping roof overhang
    skyD.box(cx, roofY + 1.52, cz + 1.4, bw + 3.5, 0.28, bd + 5.1, 0xffbe00);
    // Skylight roof parapet rim
    skyD.box(cx, roofY + 1.95, cz + 1.4, bw * 0.76, 0.65, bd * 0.62, 0x242a34);

    // 4. Structural Steel Columns & Mullions Framing the Floor-to-Ceiling Glass Walls
    const colColor = 0x181c22;
    // South facade columns (leaving 12m wide open grand entrance doorX0..doorX1)
    const southCols = [x0 + 0.35, x0 + 9.0, doorX0 - 0.3, doorX1 + 0.3, x1 - 9.0, x1 - 0.35];
    for (const sx of southCols) {
      detD.box(sx, h + height / 2, z1, 0.7, height, 0.7, colColor);
    }
    // Portal header beam over the 12m grand entrance
    detD.box(cx, h + 5.2, z1, (doorX1 - doorX0) + 1.2, 0.55, 0.8, colColor);
    detD.box(cx, h + 4.92, z1 + 0.38, (doorX1 - doorX0) + 0.4, 0.12, 0.12, 0xffbe00);

    // West & East side facade columns
    for (let sz = z0 + 6.8; sz < z1 - 1; sz += 6.8) {
      detD.box(x0 + 0.3, h + height / 2, sz, 0.6, height, 0.6, colColor);
      detD.box(x1 - 0.3, h + height / 2, sz, 0.6, height, 0.6, colColor);
    }
    // Low knee-wall kickplate along bottom of glass panels (not blocking the 12m door)
    const leftFrontW = doorX0 - x0;
    const rightFrontW = x1 - doorX1;
    detD.box(x0 + leftFrontW / 2, h + 0.22, z1, leftFrontW, 0.44, 0.45, colColor);
    detD.box(doorX1 + rightFrontW / 2, h + 0.22, z1, rightFrontW, 0.44, 0.45, colColor);
    detD.box(x0 + 0.22, h + 0.22, cz, 0.45, 0.44, bd, colColor);
    detD.box(x1 - 0.22, h + 0.22, cz, 0.45, 0.44, bd, colColor);

    // Colliders for Glass Walls (leaving South entrance doorX0..doorX1 completely open!)
    this.addCollider(x0 + leftFrontW / 2, z1, leftFrontW, 0.8, height, h);
    this.addCollider(doorX1 + rightFrontW / 2, z1, rightFrontW, 0.8, height, h);
    this.addCollider(x0 + 0.3, cz, 0.8, bd, height, h);
    this.addCollider(x1 - 0.3, cz, 0.8, bd, height, h);

    // 5. Crystal-Clear Floor-to-Ceiling Transparent Glass Curtain Walls
    // depthWrite: false ensures showcase Lamborghinis behind the glass render cleanly!
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xbce8ff,
      transparent: true,
      opacity: 0.22,
      roughness: 0.08,
      metalness: 0.68,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const addGlassPane = (gx, gy, gz, gw, gh, gd) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(gw, gh, gd), glassMat);
      m.position.set(gx, gy, gz);
      m.renderOrder = 2;
      this.island2DetailGroup.add(m);
    };
    const glassH = height - 0.6;
    const glassY = h + 0.44 + glassH / 2;
    // South front glass windows (left & right of the open 12m entrance)
    addGlassPane(x0 + leftFrontW / 2, glassY, z1, leftFrontW - 0.6, glassH, 0.10);
    addGlassPane(doorX1 + rightFrontW / 2, glassY, z1, rightFrontW - 0.6, glassH, 0.10);
    // Transom glass above the 5m grand entrance portal
    const transomH = height - 5.45;
    addGlassPane(cx, h + 5.45 + transomH / 2, z1, (doorX1 - doorX0) - 0.4, transomH, 0.10);
    // Full-length West & East glass side walls
    addGlassPane(x0 + 0.25, glassY, cz, 0.10, glassH, bd - 0.8);
    addGlassPane(x1 - 0.25, glassY, cz, 0.10, glassH, bd - 0.8);

    // 6. Luxury Interior Studio Ceiling Lights, Reception Desk & VIP Lounge
    const lightBarMat = new THREE.MeshBasicMaterial({ color: 0xfff8e1 });
    for (const lx of [cx - 14, cx, cx + 14]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.12, 18.0), lightBarMat);
      bar.position.set(lx, roofY - 0.12, cz + 1.5);
      this.island2DetailGroup.add(bar);
    }
    // Warm showroom interior PointLight so the Lamborghinis gleam day and night
    const showroomLight = new THREE.PointLight(0xfff4d6, 55, 44, 1.3);
    showroomLight.position.set(cx, roofY - 1.2, cz + 2.5);
    this.island2DetailGroup.add(showroomLight);

    // Reception / Car Sales Desk near back wall
    const deskZ = z0 + 4.8;
    detD.box(cx, h + 0.58, deskZ, 6.2, 1.15, 1.4, 0x161920);
    detD.box(cx, h + 1.18, deskZ, 6.3, 0.08, 1.5, 0xffbe00);
    detD.box(cx - 1.2, h + 1.48, deskZ - 0.15, 0.9, 0.55, 0.12, 0x38bdf8); // Sales monitor 1
    detD.box(cx + 1.2, h + 1.48, deskZ - 0.15, 0.9, 0.55, 0.12, 0x38bdf8); // Sales monitor 2
    this.addCollider(cx, deskZ, 6.2, 1.4, 1.2, h, 'prop');

    // 7. Illuminated Exterior & Interior Lamborghini Dealership Signage
    const frontRoofSign = this.sign(
      'LAMBORGHINI  VICE  SHOWROOM',
      cx, roofY + 2.55, z1 + 3.9,
      0, 26, 2.4,
      { bg: '#11141a', color: '#ffbe00', border: '#ffbe00', size: 46 }
    );
    this.island2SkylineGroup.add(frontRoofSign);

    const eastRoofSign = this.sign(
      'SUPERCAR  CAR  SALE',
      x1 + 1.75, roofY + 2.35, cz + 1.4,
      Math.PI / 2, 18, 2.1,
      { bg: '#11141a', color: '#ffbe00', border: '#ffbe00', size: 48 }
    );
    this.island2SkylineGroup.add(eastRoofSign);

    const backWallSign = this.sign(
      'AUTOMOBILI LAMBORGHINI  •  VICE CITY',
      cx, h + 4.4, z0 + wallT + 0.16,
      0, 18, 2.2,
      { bg: '#12151c', color: '#ffbe00', border: '#ffbe00', size: 38 }
    );
    this.island2DetailGroup.add(backWallSign);

    const portalSign = this.sign(
      'TEST DRIVE & SALES  •  OPEN',
      cx, h + 5.25, z1 + 0.48,
      0, 10.5, 0.65,
      { bg: '#11141a', color: '#f8fafc', border: '#ffbe00', size: 36 }
    );
    this.island2DetailGroup.add(portalSign);
  }

  genViceDowntown(r, skyW, skyD, detW, detD) {
    const rng = this.rng;
    const h = CURB_H;
    const mx = (r.x0 + r.x1) / 2, mz = (r.z0 + r.z1) / 2;
    const lots = rng() < 0.32
      ? [{ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, big: true }]
      : [
          { x0: r.x0, x1: mx - 1, z0: r.z0, z1: mz - 1 },
          { x0: mx + 1, x1: r.x1, z0: r.z0, z1: mz - 1 },
          { x0: r.x0, x1: mx - 1, z0: mz + 1, z1: r.z1 },
          { x0: mx + 1, x1: r.x1, z0: mz + 1, z1: r.z1 }
        ];

    for (const lot of lots) {
      const lw = lot.x1 - lot.x0, ld = lot.z1 - lot.z0;
      const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2;
      const glass = rng() < 0.7;
      const col = glass ? rng.pick(GLASS) : rng.pick(CONCRETE);

      if (lot.big) {
        const tw = lw * 0.54, td = ld * 0.54;
        const bh = rng.range(92, 148);
        skyW.box(cx, h + bh / 2, cz, tw, bh, td, col, { windows: { u: 2.6, v: 3.6 }, topColor: 0x6b6e73 });
        this.addCollider(cx, cz, tw, td, bh, h);
        // Setback crown + spire
        const bh2 = bh * 0.18;
        skyW.box(cx, h + bh + bh2 / 2, cz, tw * 0.62, bh2, td * 0.62, col, { windows: { u: 2.6, v: 3.6 }, topColor: 0x6b6e73 });
        this._addViceRoofDetails(skyD, cx, cz, tw, td, h + bh, { clutter: false });
        skyD.geometry(new THREE.CylinderGeometry(0.16, 0.38, 16, 6), 0xe2e8f0, cx, h + bh + bh2 + 8, cz);
        this.addBeacons(cx, cz, tw, td, h + bh, h + bh + bh2 + 16.2);
        // Plaza palms & planters
        for (const [px, pz] of [[lot.x0 + 5, lot.z0 + 5], [lot.x1 - 5, lot.z0 + 5], [lot.x0 + 5, lot.z1 - 5], [lot.x1 - 5, lot.z1 - 5]]) {
          this.propsIsland2.add('palm', px, h, pz, rng() * 6, 0.95);
          detD.box(px, h + 0.3, pz, 3.2, 0.6, 3.2, 0x8d8f93);
        }
        this.propsIsland2.add('bench', cx, h, lot.z1 - 4, 0);
        this.propsIsland2.add('bench', cx, h, lot.z0 + 4, Math.PI);
        continue;
      }

      // Podium + tower
      const podH = rng.range(5, 8.5);
      detW.box(cx, h + podH / 2, cz, lw - 1, podH, ld - 1, rng.pick(CONCRETE), { windows: { u: 3.4, v: 3.2 }, topColor: 0x6b6e73 });
      this.addCollider(cx, cz, lw - 1, ld - 1, podH, h);
      // Ground-floor dark storefront band
      detD.box(cx, h + 1.5, cz, lw - 0.7, 3.0, ld - 0.7, 0x26313d);

      const tw = Math.max(13, lw - rng.range(5, 10)), td = Math.max(13, ld - rng.range(5, 10));
      const bh = rng.range(48, 118);
      skyW.box(cx, h + podH + bh / 2, cz, tw, bh, td, col, { windows: { u: glass ? 2.6 : 3.2, v: 3.5 }, topColor: 0x6b6e73 });
      this.addCollider(cx, cz, tw, td, podH + bh, h);

      const roofY = h + podH + bh;
      if (rng() < 0.5) {
        const h2 = bh * rng.range(0.14, 0.28);
        skyW.box(cx, roofY + h2 / 2, cz, tw * 0.68, h2, td * 0.68, col, { windows: { u: 2.6, v: 3.5 }, topColor: 0x6b6e73 });
        this._addViceRoofDetails(skyD, cx, cz, tw * 0.68, td * 0.68, roofY + h2, { clutter: false });
        const hasSpire = rng() < 0.55;
        if (hasSpire) skyD.geometry(new THREE.CylinderGeometry(0.12, 0.26, 11, 5), 0xdbe2ea, cx, roofY + h2 + 5.5, cz);
        this.addBeacons(cx, cz, tw, td, roofY, hasSpire ? roofY + h2 + 11.2 : roofY + h2 + 0.8);
      } else if (rng() < 0.45) {
        skyD.geometry(new THREE.CylinderGeometry(Math.min(tw, td) * 0.34, Math.min(tw, td) * 0.34, 0.3, 12), 0x3a3d42, cx, roofY + 0.2, cz);
        this._addViceRoofDetails(skyD, cx, cz, tw, td, roofY, { clutter: false });
        this.addBeacons(cx, cz, tw, td, roofY);
      } else {
        this._addViceRoofDetails(skyD, cx, cz, tw, td, roofY);
        this.addBeacons(cx, cz, tw, td, roofY);
      }
    }
  }

  genViceStrip(r, skyW, skyD, detD) {
    const rng = this.rng;
    const h = CURB_H;
    const artDecoCols = [0xffb3c6, 0x8be9fd, 0xffe599, 0xb9fbc0, 0xf8bbd0, 0xfff5e4];
    const neonCols = [0x00e5ff, 0xff4081, 0xffeb3b, 0x69f0ae];
    const awnings = [0xff5c8d, 0x26c6da, 0xffca28, 0x66bb6a, 0xab47bc];
    const mz = (r.z0 + r.z1) / 2;
    const bw = Math.min(48, r.x1 - r.x0 - 4);
    const bd = 26;

    for (const cz of [(r.z0 + mz) / 2, (mz + r.z1) / 2]) {
      const cx = (r.x0 + r.x1) / 2;
      const bh = rng.range(22, 42);
      const col = rng.pick(artDecoCols);
      const neon = rng.pick(neonCols);

      // Main Art Deco hotel body with crisp windows
      skyW.box(cx, h + bh / 2, cz, bw, bh, bd, col, { windows: { u: 3.0, v: 3.3 }, topColor: 0x6b6e73 });
      this.addCollider(cx, cz, bw, bd, bh, h);

      // Stepped Art Deco center crown + neon trim band
      const crownW = bw * 0.42, crownH = rng.range(4, 7.5);
      skyW.box(cx, h + bh + crownH / 2, cz, crownW, crownH, bd * 0.72, col, { windows: { u: 3.0, v: 3.3 }, topColor: 0xffffff });
      skyD.box(cx, h + bh + 0.55, cz, bw + 0.9, 1.1, bd + 0.9, neon);
      skyD.box(cx, h + bh + crownH + 0.45, cz, crownW + 0.6, 0.9, bd * 0.72 + 0.6, neon);

      // Vertical Art Deco facade fins along front & back
      for (const fx of [-bw * 0.34, 0, bw * 0.34]) {
        skyD.box(cx + fx, h + bh / 2 + 1.5, cz - bd / 2 - 0.18, 0.85, bh + 2, 0.36, 0xffffff);
        skyD.box(cx + fx, h + bh / 2 + 1.5, cz + bd / 2 + 0.18, 0.85, bh + 2, 0.36, 0xffffff);
      }

      // Ground-floor lobby storefront + pastel/striped awnings
      const awCol = rng.pick(awnings);
      for (const side of [-1, 1]) {
        const zEdge = cz + side * (bd / 2);
        detD.box(cx, h + 1.7, zEdge + side * 0.06, bw * 0.86, 3.4, 0.12, 0x1e293b);
        detD.box(cx, h + 3.6, zEdge + side * 1.1, bw * 0.78, 0.22, 2.2, awCol);
        detD.box(cx, h + 3.8, zEdge + side * 1.15, bw * 0.78, 0.12, 2.25, neon);
      }
      this._addViceRoofDetails(skyD, cx, cz, bw, bd, h + bh, { parapet: false });
      this.propsIsland2.add('palm', cx - bw / 2 - 2.5, h, cz, rng() * 6, 1.05);
      this.propsIsland2.add('palm', cx + bw / 2 + 2.5, h, cz, rng() * 6, 1.05);
    }
  }

  genViceMarina(r, detW, detD) {
    const rng = this.rng;
    const h = CURB_H;
    const cols = 2, rows = 2;
    const cw = (r.x1 - r.x0) / cols, rd = (r.z1 - r.z0) / rows;
    const marinaCols = [0xe2e8f0, 0xd4eef7, 0xf5e6cc, 0xcbd5e1, 0xffe8cc];

    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const cx = r.x0 + cw * (i + 0.5), cz = r.z0 + rd * (j + 0.5);
        const bw = cw - 4.5, bd = rd - 4.5;
        const bh = rng.range(9, 20);
        const col = rng.pick(marinaCols);

        detW.box(cx, h + bh / 2, cz, bw, bh, bd, col, { windows: { u: 3.4, v: 3.3 }, topColor: 0x6b6e73 });
        this.addCollider(cx, cz, bw, bd, bh, h);
        this._addViceRoofDetails(detD, cx, cz, bw, bd, h + bh, { trim: 0x3b82f6 });

        // Storefront & coastal awning facing outer street
        const aw = rng.pick(AWNING);
        const zFace = j === 0 ? cz - bd / 2 : cz + bd / 2;
        const zDir = j === 0 ? -1 : 1;
        detD.box(cx, h + 1.6, zFace + zDir * 0.06, bw * 0.85, 3.2, 0.12, 0x26313d);
        detD.box(cx, h + 3.4, zFace + zDir * 0.95, bw * 0.8, 0.2, 1.9, aw);
      }
    }
    this.propsIsland2.add('palm', (r.x0 + r.x1) / 2, h, (r.z0 + r.z1) / 2, rng() * 6, 1.0);
  }

  genViceResidential(r, detW, detD) {
    const rng = this.rng;
    const h = CURB_H;
    const n = 3;
    const lw = (r.x1 - r.x0) / n, ld = (r.z1 - r.z0) / n;
    const villaCols = [0xf5e6cc, 0xf7d6d0, 0xd4eef7, 0xe8f5e9, 0xfff3e0];

    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const cx = r.x0 + lw * (i + 0.5), cz = r.z0 + ld * (j + 0.5);
        if (i === 1 && j === 1) {
          // Shared courtyard swimming pool + patio
          detD.box(cx, h + 0.04, cz, 12.5, 0.08, 8.5, 0xe8e2d6);
          detD.box(cx, h + 0.06, cz, 10.5, 0.1, 6.5, 0x38bdf8);
          this.propsIsland2.add('palm', cx - 8, h, cz - 6, rng() * 6, 1.0);
          this.propsIsland2.add('palm', cx + 8, h, cz + 6, rng() * 6, 1.05);
          continue;
        }
        const bw = rng.range(12, 15.5), bd = rng.range(11, 14.5), bh = rng.range(5.2, 8.5);
        const col = rng.pick(villaCols);
        detW.box(cx, h + bh / 2, cz, bw, bh, bd, col, { windows: { u: 3.0, v: 3.0 }, topColor: 0x6b6e73 });
        this.addCollider(cx, cz, bw, bd, bh, h);

        // Spanish tile hip roof (matching Los Santos villas)
        const roofH = rng.range(2.0, 3.2);
        const cone = new THREE.ConeGeometry(0.7071, 1, 4);
        cone.rotateY(Math.PI / 4);
        detD.geometry(cone, rng.pick(ROOF), cx, h + bh + roofH / 2, cz, 0, 0, 0, bw * 1.12, roofH, bd * 1.12);
      }
    }
  }

  /**
   * Escobar International Airport (Phase 1):
   * Replaces the southeast 2x3 block sector of Vice Island (x in [-892, -728], z in [8, 262])
   * with a full-scale airport compound:
   * - Airport Access Road & North Security Checkpoint Gate at (-810, 8)
   * - Perimeter security fence with steel posts, concrete jersey base & barbed wire top rail
   * - Passenger Terminal & VIP Departure Drop-off Loop Road
   * - ATC Air Traffic Control Tower with rotating radar & aviation beacon
   * - Dual Hangar Bays (doors closed for Phase 1; Phase 2 will add aircraft)
   * - 230m North-South Runway 18/36 + Yellow Taxiways + Approach Lights
   */
  genViceAirport(skyW, skyD, detW, detD) {
    const h = CURB_H;
    const { minX, maxX, minZ, maxZ, gateX } = AIRPORT_BOUNDS;
    const compW = maxX - minX; // 164m
    const compD = maxZ - minZ; // 254m
    const compCX = (minX + maxX) / 2; // -810
    const compCZ = (minZ + maxZ) / 2; // 135

    // 1. Unified Airport Ground Slab + Outer Sidewalk Apron
    skyD.box(compCX, h / 2, compCZ, compW, h, compD, 0xbcb7ad);
    const s = SIDEWALK_W;
    // Inner airfield turf base
    skyD.quad(
      [minX + s, h + 0.01, maxZ - s],
      [maxX - s, h + 0.01, maxZ - s],
      [maxX - s, h + 0.01, minZ + s],
      [minX + s, h + 0.01, minZ + s],
      0x4d7c3f
    );
    // Concrete Tarmac & Apron (covers western & central operational area)
    detD.quad(
      [-886, h + 0.02, 256],
      [-790, h + 0.02, 256],
      [-790, h + 0.02, 12],
      [-886, h + 0.02, 12],
      0x585d63
    );

    // 2. Internal Airport Access Road, Terminal Drop-Off Loop & Service Road
    const roadY = h + 0.028;
    const roadAsphalt = 0x35383d;
    const yellow = 0xf2c230, white = 0xf2f2f2;
    const flatQuad = (x0, z0, x1, z1, y, col) =>
      detD.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], col);

    // Entry road from North Gate (-810, 8) south to z = 148
    flatQuad(gateX - 6.5, minZ, gateX + 6.5, 148, roadY, roadAsphalt);
    // Terminal drop-off loop branch (westward at z = 34 and z = 88, connected along x = -834)
    flatQuad(-838, 28, gateX - 6.5, 40, roadY, roadAsphalt);
    flatQuad(-838, 82, gateX - 6.5, 94, roadY, roadAsphalt);
    flatQuad(-840, 28, -828, 94, roadY, roadAsphalt);
    // Center dashed yellow line on Airport Access Road
    for (let z = minZ + 4; z < 142; z += 9) {
      flatQuad(gateX - 0.15, z, gateX + 0.15, z + 4.5, roadY + 0.005, yellow);
    }
    // Crosswalk at Terminal drop-off
    for (let x = -839; x <= -829; x += 1.4) {
      flatQuad(x, 59, x + 0.7, 63, roadY + 0.005, white);
    }

    // 3. Runway 18/36 (North-South along East Sector: x in [-786, -740], z in [16, 254])
    const rwX0 = -786, rwX1 = -740, rwCX = (rwX0 + rwX1) / 2; // -763 (width 46m)
    const rwZ0 = 16, rwZ1 = 254;
    const rwY = h + 0.025;
    skyD.quad([rwX0, rwY, rwZ1], [rwX1, rwY, rwZ1], [rwX1, rwY, rwZ0], [rwX0, rwY, rwZ0], 0x2b2e33);

    // Runway white edge lines
    const mY = rwY + 0.01;
    skyD.quad([rwX0 + 1.2, mY, rwZ1 - 2], [rwX0 + 2.0, mY, rwZ1 - 2], [rwX0 + 2.0, mY, rwZ0 + 2], [rwX0 + 1.2, mY, rwZ0 + 2], white);
    skyD.quad([rwX1 - 2.0, mY, rwZ1 - 2], [rwX1 - 1.2, mY, rwZ1 - 2], [rwX1 - 1.2, mY, rwZ0 + 2], [rwX1 - 2.0, mY, rwZ0 + 2], white);

    // Runway dashed centerline
    for (let z = rwZ0 + 22; z < rwZ1 - 22; z += 14) {
      skyD.quad([rwCX - 0.45, mY, z + 7.5], [rwCX + 0.45, mY, z + 7.5], [rwCX + 0.45, mY, z], [rwCX - 0.45, mY, z], white);
    }

    // Runway threshold piano keys (North & South ends)
    for (let k = -16; k <= 16; k += 3.2) {
      if (Math.abs(k) < 1.5) continue;
      skyD.quad([rwCX + k - 0.9, mY, rwZ0 + 12], [rwCX + k + 0.9, mY, rwZ0 + 12], [rwCX + k + 0.9, mY, rwZ0 + 3], [rwCX + k - 0.9, mY, rwZ0 + 3], white);
      skyD.quad([rwCX + k - 0.9, mY, rwZ1 - 3], [rwCX + k + 0.9, mY, rwZ1 - 3], [rwCX + k + 0.9, mY, rwZ1 - 12], [rwCX + k - 0.9, mY, rwZ1 - 12], white);
    }

    // Touchdown zone blocks
    for (const side of [-9, 9]) {
      skyD.quad([rwCX + side - 2.2, mY, rwZ0 + 38], [rwCX + side + 2.2, mY, rwZ0 + 38], [rwCX + side + 2.2, mY, rwZ0 + 26], [rwCX + side - 2.2, mY, rwZ0 + 26], white);
      skyD.quad([rwCX + side - 2.2, mY, rwZ1 - 26], [rwCX + side + 2.2, mY, rwZ1 - 26], [rwCX + side + 2.2, mY, rwZ1 - 38], [rwCX + side - 2.2, mY, rwZ1 - 38], white);
    }

    // Parallel Taxiway & 3 Connector Aprons linking Tarmac to Runway
    const txX0 = -808, txX1 = -794, txCX = -801;
    flatQuad(txX0, 28, txX1, 242, rwY, 0x3b3f46);
    flatQuad(txCX - 0.2, 30, txCX + 0.2, 240, mY, yellow);
    for (const cz of [48, 135, 222]) {
      flatQuad(txX1, cz - 7, rwX0, cz + 7, rwY, 0x3b3f46);
      flatQuad(txCX, cz - 0.25, rwX0 + 2, cz + 0.25, mY, yellow);
      // Hold-short bars
      flatQuad(rwX0 - 2.2, cz - 6, rwX0 - 1.4, cz + 6, mY, yellow);
    }

    // Runway Edge Lights along both sides
    for (let z = rwZ0 + 6; z <= rwZ1 - 6; z += 18) {
      detD.box(rwX0 - 0.8, h + 0.25, z, 0.35, 0.5, 0.35, 0xfef08a);
      detD.box(rwX1 + 0.8, h + 0.25, z, 0.35, 0.5, 0.35, 0xfef08a);
    }

    // 4. Passenger Terminal Building (West-North Apron: x = -862, z = 61)
    const termX = -862, termZ = 61, termW = 34, termD = 72, termH = 14.5;
    skyW.box(termX, h + termH / 2, termZ, termW, termH, termD, 0xdbeafe, {
      windows: { u: 3.0, v: 3.5 },
      topColor: 0x64748b
    });
    this.addCollider(termX, termZ, termW, termD, termH, h);
    // Curved/stepped modern terminal roof overhang & cyan neon fascia
    skyD.box(termX + 2, h + termH + 0.9, termZ, termW + 6, 1.8, termD + 4, 0xf8fafc);
    skyD.box(termX + 2, h + termH + 1.9, termZ, termW + 6.4, 0.45, termD + 4.4, 0x00e5ff);
    // Departure drop-off canopy facing East access loop (x = -841)
    const frontX = termX + termW / 2; // -845
    detD.box(frontX + 3.5, h + 4.6, termZ, 7.0, 0.6, 52, 0x1e293b);
    detD.box(frontX + 3.5, h + 5.0, termZ, 7.2, 0.25, 52.4, 0x00e5ff);
    // Canopy pillars symmetrically framing the crosswalk & main entrance (no pillar blocking z = 61!)
    for (const dz of [-24, -14, -5.5, 5.5, 14, 24]) {
      detD.box(frontX + 6.2, h + 2.3, termZ + dz, 0.6, 4.6, 0.6, 0x94a3b8);
    }

    // --- Grand Main Terminal Entrance Portal (aligned with crosswalk at z = 61) ---
    // Recessed warm-lit terminal lobby backdrop (visible behind automatic sliding glass doors)
    detD.box(frontX + 0.08, h + 1.85, termZ, 0.16, 3.7, 7.8, 0x0f172a);
    detD.box(frontX + 0.15, h + 1.95, termZ, 0.05, 3.1, 6.4, 0xfef3c7); // Warm lobby interior glow
    detD.box(frontX + 0.17, h + 3.35, termZ, 0.06, 0.16, 6.0, 0xffffff); // Interior ceiling light bar
    detD.box(frontX + 0.18, h + 0.52, termZ, 0.08, 1.04, 5.0, 0x334155); // Check-in counter silhouette
    // Brushed-slate architectural portal frame & cyan LED accent strip
    detD.box(frontX + 0.28, h + 2.0, termZ - 4.1, 0.56, 4.0, 0.45, 0x1e293b);
    detD.box(frontX + 0.28, h + 2.0, termZ + 4.1, 0.56, 4.0, 0.45, 0x1e293b);
    detD.box(frontX + 0.32, h + 3.92, termZ, 0.64, 0.48, 8.65, 0x1e293b);
    detD.box(frontX + 0.60, h + 3.66, termZ, 0.10, 0.08, 8.2, 0x00e5ff);
    // Fixed tinted glass sidelights flanking the 4m sliding doorway (z in [59, 63])
    detD.box(frontX + 0.26, h + 1.8, termZ - 2.95, 0.08, 3.55, 1.9, 0x0f2942);
    detD.box(frontX + 0.26, h + 1.8, termZ + 2.95, 0.08, 3.55, 1.9, 0x0f2942);
    // Vertical chrome door jamb mullions framing the sliding opening
    detD.box(frontX + 0.29, h + 1.8, termZ - 2.0, 0.14, 3.6, 0.14, 0x94a3b8);
    detD.box(frontX + 0.29, h + 1.8, termZ + 2.0, 0.14, 3.6, 0.14, 0x94a3b8);
    // Entrance welcome mat & stainless safety bollards flanking crosswalk
    detD.box(frontX + 1.05, h + 0.032, termZ, 1.7, 0.025, 4.4, 0x1e293b);
    detD.box(frontX + 1.88, h + 0.036, termZ, 0.08, 0.025, 4.4, 0x00e5ff);
    for (const bz of [-3.2, -4.3, 3.2, 4.3]) {
      detD.box(frontX + 6.2, h + 0.48, termZ + bz, 0.24, 0.96, 0.24, 0xcbd5e1);
      detD.box(frontX + 6.2, h + 0.80, termZ + bz, 0.26, 0.14, 0.26, 0xfacc15);
    }

    // Main Entrance & Canopy Marquee Signs
    const mainDoorSign = this.sign(
      'TERMINAL 1 — MAIN ENTRANCE',
      frontX + 0.66, h + 4.02, termZ,
      Math.PI / 2, 7.6, 0.72,
      { bg: '#0f172a', color: '#f8fafc', border: '#00e5ff', size: 38 }
    );
    this.island2DetailGroup.add(mainDoorSign);

    const canopySign = this.sign(
      'DEPARTURES  |  ARRIVALS',
      frontX + 7.12, h + 4.78, termZ,
      Math.PI / 2, 9.6, 0.88,
      { bg: '#0f172a', color: '#38bdf8', border: '#00e5ff', size: 42 }
    );
    this.island2DetailGroup.add(canopySign);

    // Flanking Secondary Terminal Doors (North: DEPARTURES, South: ARRIVALS)
    for (const side of [{ dz: -17, label: 'DEPARTURES' }, { dz: 17, label: 'ARRIVALS' }]) {
      const sz = termZ + side.dz;
      // Steel frame
      detD.box(frontX + 0.22, h + 1.75, sz - 2.35, 0.44, 3.5, 0.35, 0x1e293b);
      detD.box(frontX + 0.22, h + 1.75, sz + 2.35, 0.44, 3.5, 0.35, 0x1e293b);
      detD.box(frontX + 0.24, h + 3.45, sz, 0.48, 0.36, 5.05, 0x1e293b);
      // Double tinted glass doors with chrome center mullion & horizontal push-bars
      detD.box(frontX + 0.20, h + 1.65, sz, 0.10, 3.25, 4.35, 0x0c2d48);
      detD.box(frontX + 0.27, h + 1.65, sz, 0.12, 3.28, 0.12, 0x94a3b8);
      detD.box(frontX + 0.28, h + 1.25, sz - 1.05, 0.10, 0.08, 1.35, 0xe2e8f0);
      detD.box(frontX + 0.28, h + 1.25, sz + 1.05, 0.10, 0.08, 1.35, 0xe2e8f0);
      // Welcome mat
      detD.box(frontX + 0.9, h + 0.032, sz, 1.4, 0.025, 3.8, 0x1e293b);
      const sideSign = this.sign(
        side.label,
        frontX + 0.50, h + 3.58, sz,
        Math.PI / 2, 4.6, 0.62,
        { bg: '#0f172a', color: '#38bdf8', border: '#00e5ff', size: 40 }
      );
      this.island2DetailGroup.add(sideSign);
    }

    // Terminal Signage
    const termSign = this.sign(
      '✈️ ESCOBAR INTERNATIONAL AIRPORT',
      termX + termW / 2 + 0.2,
      h + termH - 2.2,
      termZ,
      Math.PI / 2,
      26,
      3.4,
      { bg: '#0f172a', color: '#38bdf8', border: '#00e5ff', size: 42 }
    );
    this.island2SkylineGroup.add(termSign);

    // 5. Air Traffic Control (ATC) Tower (x = -828, z = 128)
    const atcX = -828, atcZ = 128;
    // Base operations building
    detW.box(atcX, h + 4.5, atcZ, 16, 9, 16, 0xcbd5e1, { windows: { u: 3.2, v: 3.2 }, topColor: 0x64748b });
    this.addCollider(atcX, atcZ, 16, 16, 9, h);
    // Concrete shaft
    skyW.box(atcX, h + 24, atcZ, 7.5, 34, 7.5, 0xe2e8f0, { windows: { u: 3.8, v: 4.5 }, topColor: 0x475569 });
    this.addCollider(atcX, atcZ, 7.5, 7.5, 44, h);
    // Observation cab (glass control room)
    skyD.box(atcX, h + 42.5, atcZ, 12.0, 4.2, 12.0, 0x38bdf8);
    skyD.box(atcX, h + 45.0, atcZ, 13.2, 1.0, 13.2, 0xf8fafc);
    // Radar dish + tall aviation spire
    skyD.box(atcX, h + 46.8, atcZ, 4.2, 1.2, 1.0, 0xe2e8f0);
    skyD.geometry(new THREE.CylinderGeometry(0.15, 0.35, 11, 6), 0xf8fafc, atcX, h + 51.0, atcZ);
    this.addBeacons(atcX, atcZ, 12, 12, h + 45.5, h + 56.8);

    // 6. Dual Aircraft Hangars (South-West Apron: z = 178 & z = 228)
    for (const hz of [178, 228]) {
      const hx = -858, hw = 38, hd = 34, hh = 12.5;
      skyD.box(hx, h + hh / 2, hz, hw, hh, hd, 0x94a3b8);
      // Arched/tiered hangar roof cap
      skyD.box(hx, h + hh + 1.2, hz, hw - 3, 2.4, hd + 0.6, 0x475569);
      // Closed corrugated steel hangar doors facing East toward the taxiway/runway
      detD.box(hx + hw / 2 + 0.15, h + 5.2, hz, 0.3, 10.4, hd - 5, 0x334155);
      // Yellow/black hazard stripe above hangar bay
      detD.box(hx + hw / 2 + 0.2, h + 10.8, hz, 0.35, 0.7, hd - 4, 0xfacc15);
      // Apron guide lines leading out of hangar
      flatQuad(hx + hw / 2, hz - 0.2, txCX, hz + 0.2, mY, yellow);
      this.addCollider(hx, hz, hw, hd, hh + 2, h);
    }

    // 7. North Security Gatehouse, Guard Booths & Retracted Entry Barriers at (gateX = -810, minZ = 8)
    const boothW = 3.8, boothD = 4.6, boothH = 3.4;
    for (const side of [-1, 1]) {
      const bx = gateX + side * 9.2;
      const bz = minZ + 3.2;
      detD.box(bx, h + boothH / 2, bz, boothW, boothH, boothD, 0xe2e8f0);
      detD.box(bx, h + boothH + 0.25, bz, boothW + 0.8, 0.5, boothD + 0.8, 0x1e3a8a);
      // Tinted guard booth window band
      detD.box(bx, h + 2.0, bz, boothW + 0.1, 1.1, boothD - 0.6, 0x1e293b);
      // Yellow security bollards protecting booth
      detD.box(bx - side * 2.2, h + 0.6, bz - 2.2, 0.35, 1.2, 0.35, 0xfacc15);
      detD.box(bx - side * 2.2, h + 0.6, bz + 2.2, 0.35, 1.2, 0.35, 0xfacc15);
      this.addCollider(bx, bz, boothW, boothD, boothH, h);
    }
    // Overhead Security Checkpoint Archway spanning the gate
    skyD.box(gateX, h + 6.4, minZ + 1.2, 22.5, 1.4, 1.8, 0x1e293b);
    skyD.box(gateX, h + 7.2, minZ + 1.2, 22.8, 0.35, 2.0, 0xfacc15);
    const gateSign = this.sign(
      'AIRPORT SECURITY CHECKPOINT — AUTHORIZED ACCESS',
      gateX,
      h + 6.4,
      minZ + 0.2,
      Math.PI,
      18,
      1.2,
      { bg: '#0f172a', color: '#facc15', border: '#38bdf8', size: 32 }
    );
    this.island2DetailGroup.add(gateSign);

    // 8. Full Perimeter Security Fence with Concrete Base, Steel Posts & Barbed Top Rail
    const fY = h;
    const fenceH = 2.8;
    const buildFenceSegment = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 1) return;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      const isX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
      const w = isX ? len : 0.35;
      const d = isX ? 0.35 : len;

      // Low concrete jersey base
      detD.box(cx, fY + 0.35, cz, isX ? len : 0.45, 0.7, isX ? 0.45 : len, 0x94a3b8);
      // Mid and upper steel fence rails
      detD.box(cx, fY + 1.45, cz, isX ? len : 0.14, 0.12, isX ? 0.14 : len, 0x64748b);
      detD.box(cx, fY + 2.45, cz, isX ? len : 0.16, 0.14, isX ? 0.16 : len, 0x475569);
      // High-security concertina / barbed wire top bar
      detD.box(cx, fY + 2.85, cz, isX ? len : 0.28, 0.16, isX ? 0.28 : len, 0xcbd5e1);

      // Vertical steel posts every 6m
      const steps = Math.max(2, Math.floor(len / 6));
      for (let sIdx = 0; sIdx <= steps; sIdx++) {
        const t = sIdx / steps;
        const px = x0 + (x1 - x0) * t;
        const pz = z0 + (z1 - z0) * t;
        detD.box(px, fY + fenceH / 2, pz, 0.24, fenceH, 0.24, 0x475569);
      }

      // Register solid physics collider along the fence segment
      this.addCollider(cx, cz, Math.max(0.6, w), Math.max(0.6, d), fenceH, fY);
    };

    const fInset = 2.2;
    const fx0 = minX + fInset, fx1 = maxX - fInset;
    const fz0 = minZ + fInset, fz1 = maxZ - fInset;
    const gateHalf = 7.4; // 14.8m wide opening at North Gate (gateX = -810)

    // North Fence (split around the Main Security Gate at x = -810)
    buildFenceSegment(fx0, fz0, gateX - gateHalf, fz0);
    buildFenceSegment(gateX + gateHalf, fz0, fx1, fz0);
    // South Fence (full span)
    buildFenceSegment(fx0, fz1, fx1, fz1);
    // West Fence (full span along x = -892 + 2.2)
    buildFenceSegment(fx0, fz0, fx0, fz1);
    // East Fence (full span along x = -728 - 2.2)
    buildFenceSegment(fx1, fz0, fx1, fz1);

    // Register Airport Parking Spots along Terminal Loop so vehicles spawn here
    for (let pz = 38; pz <= 82; pz += 7.5) {
      this.parkingSpots.push({ x: -820, z: pz, heading: 0, kind: 'airport' });
    }
    this.zones.airport = { x: gateX, z: minZ - 2 };
  }

  /**
   * Unified 2x2 Sandy Shores Desert zone in Northwest Vice Island
   * (bx in [0, 1], bz in [0, 1], x: -1252..-1088, z: -262..-98).
   * Features warm desert dunes, sculpted red-rock mesas, sandstone boulders,
   * dusty off-road trail, and low-poly saguaro cacti.
   */
  genViceDesert(skyD, detD) {
    const rng = this.rng;
    const h = CURB_H;
    const { minX, maxX, minZ, maxZ, cx, cz } = DESERT_BOUNDS;
    const w = maxX - minX, d = maxZ - minZ;

    // 1. Unified golden desert sand slab covering the 2x2 zone
    detD.box(cx, h / 2, cz, w, h, d, 0xd9b372);
    // Warm sand overlay extending over the NW green belt so it blends into Vice Beach
    // Stops cleanly at maxX (-1088) and maxZ (-98) so bordering roads (x=-1080, z=-90) keep all lanes clear
    detD.quad(
      [ISLAND2_CX - ISLAND2_LAND_HALF, h + 0.02, maxZ],
      [maxX, h + 0.02, maxZ],
      [maxX, h + 0.02, ISLAND2_CZ - ISLAND2_LAND_HALF],
      [ISLAND2_CX - ISLAND2_LAND_HALF, h + 0.02, ISLAND2_CZ - ISLAND2_LAND_HALF],
      0xd9b372
    );

    // 2. Winding dusty off-road dirt track connecting South road (-1170, -98) to East road (-1088, -180)
    const sampleBezier = (p0, p1, p2, steps = 14) => {
      const out = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps, u = 1 - t;
        out.push([
          u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
          u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]
        ]);
      }
      return out;
    };
    const trailPts = sampleBezier([-1170, maxZ], [-1195, cz - 18], [maxX, -180], 14);
    for (let i = 0; i < trailPts.length - 1; i++) {
      const [x0, z0] = trailPts[i], [x1, z1] = trailPts[i + 1];
      const dx = x1 - x0, dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      const ang = Math.atan2(dx, dz);
      detD.geometry(new THREE.BoxGeometry(6.5, 0.05, len + 1.5), 0xb88b52, mx, h + 0.04, mz, 0, ang, 0);
    }
    this.recordFeature({ kind: 'desert_trail', pts: trailPts });

    // 3. Rolling low sand dunes (flattened smooth mounds — drivable!)
    const dunes = [
      { x: minX + 34, z: maxZ - 32, rx: 26, rz: 18, mh: 1.4, col: 0xe3c284 },
      { x: maxX - 38, z: minZ + 32, rx: 28, rz: 20, mh: 1.5, col: 0xe3c284 },
      { x: cx + 10,   z: cz + 42,   rx: 24, rz: 16, mh: 1.2, col: 0xd4ac68 },
      { x: minX + 44, z: cz - 10,   rx: 22, rz: 15, mh: 1.3, col: 0xe3c284 }
    ];
    for (const dn of dunes) {
      detD.geometry(new THREE.CylinderGeometry(dn.rx * 0.45, dn.rx, dn.mh, 12), dn.col, dn.x, h + dn.mh / 2, dn.z, 0, 0, 0, 1, 1, dn.rz / dn.rx);
      this.recordFeature({ kind: 'dune', x: dn.x, z: dn.z, rx: dn.rx, rz: dn.rz });
    }

    // 4. Sculpted Red-Rock Desert Mesas / Buttes (added to skyD so visible across the bay!)
    const mesas = [
      { x: minX + 40, z: minZ + 40, r: 22, mh: 14.0, col: 0xb8643c, cap: 0xc97b4b },
      { x: maxX - 36, z: maxZ - 34, r: 17, mh: 10.5, col: 0xa85834, cap: 0xc27246 },
      { x: cx + 22,   z: minZ + 58, r: 13, mh: 8.2,  col: 0xb8643c, cap: 0xd18654 }
    ];
    for (const m of mesas) {
      // Lower stepped rock base
      skyD.geometry(new THREE.CylinderGeometry(m.r * 0.72, m.r, m.mh * 0.55, 7), m.col, m.x, h + m.mh * 0.275, m.z);
      // Upper flat-topped mesa cap
      skyD.geometry(new THREE.CylinderGeometry(m.r * 0.52, m.r * 0.7, m.mh * 0.45, 7), m.cap, m.x, h + m.mh * 0.775, m.z);
      this.addCollider(m.x, m.z, m.r * 1.45, m.r * 1.45, m.mh, h, 'building');
      this.recordFeature({ kind: 'mesa', x: m.x, z: m.z, r: m.r, h: m.mh });
    }

    // 5. Saguaro Cacti & Desert Boulders scattered across open sand
    const isClear = (x, z) => {
      for (const m of mesas) {
        if (Math.hypot(x - m.x, z - m.z) < m.r + 5) return false;
      }
      for (const [tx, tz] of trailPts) {
        if (Math.hypot(x - tx, z - tz) < 7.5) return false;
      }
      return true;
    };

    const cactusCol = 0x3b7a42;
    for (let k = 0; k < 42; k++) {
      const sx = rng.range(minX + 8, maxX - 8);
      const sz = rng.range(minZ + 8, maxZ - 8);
      if (!isClear(sx, sz)) continue;
      const ch = rng.range(3.2, 5.4);
      // Main saguaro trunk
      detD.geometry(new THREE.CylinderGeometry(0.32, 0.38, ch, 6), cactusCol, sx, h + ch / 2, sz);
      // Left & right classic bent arms
      detD.box(sx - 0.65, h + ch * 0.55, sz, 0.9, 0.35, 0.35, cactusCol);
      detD.box(sx - 0.95, h + ch * 0.55 + 0.65, sz, 0.35, 1.3, 0.35, cactusCol);
      detD.box(sx + 0.65, h + ch * 0.42, sz, 0.9, 0.35, 0.35, cactusCol);
      detD.box(sx + 0.95, h + ch * 0.42 + 0.55, sz, 0.35, 1.1, 0.35, cactusCol);
      this.addCollider(sx, sz, 1.1, 1.1, ch, h, 'prop');
      this.recordFeature({ kind: 'cactus', x: sx, z: sz });
    }

    // Small sandstone boulders
    for (let k = 0; k < 22; k++) {
      const bx = rng.range(minX + 10, maxX - 10);
      const bz = rng.range(minZ + 10, maxZ - 10);
      if (!isClear(bx, bz)) continue;
      const br = rng.range(1.2, 2.8);
      detD.geometry(new THREE.DodecahedronGeometry(br, 0), 0xb8764a, bx, h + br * 0.55, bz);
    }

    this.zones.desert = { x: cx, z: cz };
  }

  getNearestFreeBeachSpot(x, z, maxDist = 90) {
    if (!this.beachSpots || this.beachSpots.length === 0) return null;
    let best = null, bestDist = maxDist * maxDist;
    for (let i = 0; i < this.beachSpots.length; i++) {
      const b = this.beachSpots[i];
      if (b.occupiedBy && b.occupiedBy.state !== 'DEAD') continue;
      const d = (b.x - x) ** 2 + (b.z - z) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }
}
