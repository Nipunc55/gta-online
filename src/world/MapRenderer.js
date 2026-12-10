import {
  ROADS, ROAD_HALF, ROAD_EXTENT, LAND_HALF, BEACH_HALF, SIDEWALK_W, GRID,
  ISLAND2_CX, ISLAND2_CZ, ISLAND2_ROADS_X, ISLAND2_ROADS_Z,
  ISLAND2_ROAD_EXTENT_X, ISLAND2_ROAD_EXTENT_Z, ISLAND2_LAND_HALF, ISLAND2_BEACH_HALF,
  AIRPORT_BOUNDS, GRAND_PARK_BOUNDS, DESERT_BOUNDS, MALL_BOUNDS, DISTRICT,
  BUS_STOPS, METRO_DEPOT_BOUNDS, NIGHTLIFE_VENUES, CARTEL_ISLAND
} from './CityLayout.js';
import { PLAYER_HOUSE, LAMAR_HOUSE, PAY_N_SPRAY } from './SpecialBuildings.js';
import { DEV_CONFIG } from '../core/DevConfig.js';

export const MAP_BOUNDS = {
  minX: -1420,
  maxX: 520,
  minZ: -520,
  maxZ: 1200,
  width: 1940,
  height: 1720
};

function hexToCss(hex) {
  return `#${(hex & 0xffffff).toString(16).padStart(6, '0')}`;
}

export class MapRenderer {
  constructor(game) {
    this.game = game;
    this.layout = game.layout;
    this.cityGen = game.cityGen;
    this.props = game.props;

    // High-resolution offscreen canvas (exact world aspect ratio 1940:1720)
    this.canvasW = 2400;
    this.canvasH = Math.round(2400 * (MAP_BOUNDS.height / MAP_BOUNDS.width)); // 2128
    this.scale = this.canvasW / MAP_BOUNDS.width;

    this.isOpen = false;
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
    this._dragging = false;
    this._dragMoved = false;
    this._lastMouse = { x: 0, y: 0 };
    this.aiDebugEnabled = false;
    this.selectedEntity = null;
    this._aiRefreshTimer = null;
    this._lastTransform = null;

    // Bake Illustrated 2D Vector Map immediately at startup
    this.illustratedCanvas = this.bakeIllustrated2D();
    // Build interactive [M] full-screen map overlay
    this.buildOverlayUI();
  }

  wx(x) {
    return (x - MAP_BOUNDS.minX) * this.scale;
  }

  wz(z) {
    return (z - MAP_BOUNDS.minZ) * this.scale;
  }

  /** Re-bake illustrated 2D map once async manifests (e.g. Cartel Island) finish loading. */
  rebake() {
    this.illustratedCanvas = this.bakeIllustrated2D();
  }

  /** Returns the baked illustrated 2D map canvas for the HUD radar and full-screen overlay. */
  getActiveCanvas() {
    return this.illustratedCanvas;
  }

  // =========================================================================
  // OPTION 1A: Illustrated 2D Vector Map Bake (GTA 2 / Cities Top-Down Style)
  // =========================================================================
  bakeIllustrated2D() {
    const c = document.createElement('canvas');
    c.width = this.canvasW;
    c.height = this.canvasH;
    const ctx = c.getContext('2d');
    const s = this.scale;
    const wx = (x) => this.wx(x);
    const wz = (z) => this.wz(z);

    // 1. Deep ocean + coastal turquoise contours
    ctx.fillStyle = '#18598a';
    ctx.fillRect(0, 0, this.canvasW, this.canvasH);

    const drawIslandShell = (cx, cz, beachHalf, landHalf) => {
      for (const [pad, col] of [[44, '#1e6b9e'], [24, '#2782b5'], [10, '#44a1c7']]) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.roundRect(wx(cx - beachHalf - pad), wz(cz - beachHalf - pad), (beachHalf + pad) * 2 * s, (beachHalf + pad) * 2 * s, (pad + 16) * s);
        ctx.fill();
      }
      // Sand beach
      ctx.fillStyle = '#dfc896';
      ctx.strokeStyle = '#b59d6b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(wx(cx - beachHalf), wz(cz - beachHalf), beachHalf * 2 * s, beachHalf * 2 * s, 14 * s);
      ctx.fill();
      ctx.stroke();

      // Solid land green belt
      ctx.fillStyle = '#6da64a';
      ctx.strokeStyle = '#4e7c34';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(wx(cx - landHalf), wz(cz - landHalf), landHalf * 2 * s, landHalf * 2 * s, 6 * s);
      ctx.fill();
      ctx.stroke();
    };

    drawIslandShell(0, 0, BEACH_HALF, LAND_HALF);
    drawIslandShell(ISLAND2_CX, ISLAND2_CZ, ISLAND2_BEACH_HALF, ISLAND2_LAND_HALF);
    this._drawCartelIsland2D(ctx, wx, wz, s);

    // 2. Road Asphalt Network (Island 1 & Island 2)
    ctx.fillStyle = '#3b414a';
    for (const r of ROADS) {
      ctx.fillRect(wx(r - ROAD_HALF), wz(-ROAD_EXTENT), ROAD_HALF * 2 * s, ROAD_EXTENT * 2 * s);
      ctx.fillRect(wx(-ROAD_EXTENT), wz(r - ROAD_HALF), ROAD_EXTENT * 2 * s, ROAD_HALF * 2 * s);
    }
    for (const rx of ISLAND2_ROADS_X) {
      ctx.fillRect(wx(rx - ROAD_HALF), wz(-ISLAND2_ROAD_EXTENT_Z), ROAD_HALF * 2 * s, ISLAND2_ROAD_EXTENT_Z * 2 * s);
    }
    for (const rz of ISLAND2_ROADS_Z) {
      ctx.fillRect(wx(ISLAND2_CX - ISLAND2_ROAD_EXTENT_X), wz(rz - ROAD_HALF), ISLAND2_ROAD_EXTENT_X * 2 * s, ROAD_HALF * 2 * s);
    }

    // Road centerlines + zebra crosswalks (Island 1)
    ctx.strokeStyle = '#e0b83e';
    ctx.lineWidth = Math.max(1, 0.7 * s);
    for (let i = 0; i <= GRID; i++) {
      const r = ROADS[i];
      for (let j = 0; j < GRID; j++) {
        const a = ROADS[j] + ROAD_HALF, bEnd = ROADS[j + 1] - ROAD_HALF;
        const skipNS = i === 6 && (j === 1 || j === 2);
        const skipEW = i === 2 && (j === 5 || j === 6);
        if (!skipNS) {
          ctx.beginPath();
          ctx.moveTo(wx(r), wz(a + 3.5));
          ctx.lineTo(wx(r), wz(bEnd - 3.5));
          ctx.stroke();
          // Crosswalks
          ctx.fillStyle = '#e5e7eb';
          for (const zc of [a + 1.6, bEnd - 1.6]) {
            for (let x = r - 6.6; x < r + 6.6; x += 1.8) {
              ctx.fillRect(wx(x), wz(zc - 1.1), 0.9 * s, 2.2 * s);
            }
          }
        }
        if (!skipEW) {
          ctx.beginPath();
          ctx.moveTo(wx(a + 3.5), wz(r));
          ctx.lineTo(wx(bEnd - 3.5), wz(r));
          ctx.stroke();
          ctx.fillStyle = '#e5e7eb';
          for (const xc of [a + 1.6, bEnd - 1.6]) {
            for (let z = r - 6.6; z < r + 6.6; z += 1.8) {
              ctx.fillRect(wx(xc - 1.1), wz(z), 2.2 * s, 0.9 * s);
            }
          }
        }
      }
    }

    // 3. City Block Slabs (Sidewalk + Lot Surface)
    const lotFills = {
      residential: '#73ac52',
      park: '#68a848',
      grand_park: '#68a848',
      parking: '#4c525c',
      industrial: '#525864',
      downtown: '#c8c3b8',
      midtown: '#b4afa4',
      police: '#5a616b',
      hospital: '#cbc6bc',
      ammunation: '#b4afa4',
      mall: '#c8c3b8',
      sakura: '#c9bfb2',
      vice_strip: '#b89cb3',
      vice_downtown: '#c4c0b8',
      vice_marina: '#8eb1bd',
      vice_residential: '#79b05a',
      vice_park: '#68a848'
    };

    const drawBlockSlab = (b) => {
      if (b.type === DISTRICT.GRAND_PARK || b.type === DISTRICT.VICE_AIRPORT || b.type === DISTRICT.VICE_DESERT) return;
      ctx.fillStyle = '#c4bfb6';
      ctx.strokeStyle = '#252b34';
      ctx.lineWidth = 1.2;
      ctx.fillRect(wx(b.x0), wz(b.z0), (b.x1 - b.x0) * s, (b.z1 - b.z0) * s);
      ctx.strokeRect(wx(b.x0), wz(b.z0), (b.x1 - b.x0) * s, (b.z1 - b.z0) * s);

      ctx.fillStyle = lotFills[b.type] || '#b4afa4';
      ctx.fillRect(
        wx(b.x0 + SIDEWALK_W),
        wz(b.z0 + SIDEWALK_W),
        (b.x1 - b.x0 - SIDEWALK_W * 2) * s,
        (b.z1 - b.z0 - SIDEWALK_W * 2) * s
      );

      // Park cross paths & pond
      if (b.type === DISTRICT.PARK || b.type === DISTRICT.VICE_PARK) {
        ctx.fillStyle = '#ddd2b6';
        ctx.fillRect(wx(b.x0 + SIDEWALK_W), wz(b.cz - 2), (b.x1 - b.x0 - SIDEWALK_W * 2) * s, 4 * s);
        ctx.fillRect(wx(b.cx - 2), wz(b.z0 + SIDEWALK_W), 4 * s, (b.z1 - b.z0 - SIDEWALK_W * 2) * s);
        ctx.fillStyle = '#3b92c9';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(wx(b.cx), wz(b.cz), 5.5 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Parking stall lines
      if (b.type === DISTRICT.PARKING) {
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        for (const rz of [b.z0 + 10.5, b.z0 + 27.5, b.z1 - 27.5, b.z1 - 10.5]) {
          for (let px = b.x0 + 7; px < b.x1 - 7; px += 3.6) {
            ctx.beginPath();
            ctx.moveTo(wx(px), wz(rz - 2.6));
            ctx.lineTo(wx(px), wz(rz + 2.6));
            ctx.stroke();
          }
        }
      }
    };

    for (const b of this.layout.blocks) drawBlockSlab(b);
    for (const b of this.layout.island2Blocks) {
      drawBlockSlab(b);
      if (b.type === DISTRICT.VICE_AIRPORT || b.type === DISTRICT.VICE_PARK || b.type === DISTRICT.VICE_DESERT) continue;
      const ix0 = b.x0 + SIDEWALK_W + 2, ix1 = b.x1 - SIDEWALK_W - 2;
      const iz0 = b.z0 + SIDEWALK_W + 2, iz1 = b.z1 - SIDEWALK_W - 2;
      const bw = ix1 - ix0, bd = iz1 - iz0;
      const drawRoofBox = (cx, cz, w, d, fill, sh = 4, ridge = false) => {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
        ctx.fillRect(wx(cx - w / 2) + sh, wz(cz - d / 2) + sh, w * s, d * s);
        ctx.fillStyle = fill;
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.2;
        ctx.fillRect(wx(cx - w / 2), wz(cz - d / 2), w * s, d * s);
        ctx.strokeRect(wx(cx - w / 2), wz(cz - d / 2), w * s, d * s);
        if (ridge) {
          const rx = wx(cx - w / 2), rz = wz(cz - d / 2), rw = w * s, rd = d * s;
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(rx, rz); ctx.lineTo(rx + rw / 2, rz + rd / 2);
          ctx.moveTo(rx + rw, rz); ctx.lineTo(rx + rw / 2, rz + rd / 2);
          ctx.moveTo(rx, rz + rd); ctx.lineTo(rx + rw / 2, rz + rd / 2);
          ctx.moveTo(rx + rw, rz + rd); ctx.lineTo(rx + rw / 2, rz + rd / 2);
          ctx.stroke();
        }
      };

      if (b.type === DISTRICT.VICE_STRIP) {
        // Pastel Art Deco Ocean Drive hotels
        const stripCols = ['#f472b6', '#34d399', '#fbbf24', '#38bdf8', '#fb7185', '#a78bfa'];
        const c1 = stripCols[(b.bz * 2) % stripCols.length];
        const c2 = stripCols[(b.bz * 2 + 1) % stripCols.length];
        drawRoofBox(b.cx, iz0 + bd * 0.24, bw * 0.78, bd * 0.36, c1, 5);
        drawRoofBox(b.cx, iz1 - bd * 0.24, bw * 0.78, bd * 0.36, c2, 5);
      } else if (b.type === DISTRICT.VICE_DOWNTOWN) {
        // High-rise Vice Downtown towers
        for (const ox of [-15, 15]) {
          for (const oz of [-15, 15]) {
            drawRoofBox(b.cx + ox, b.cz + oz, 22, 22, '#64748b', 7);
          }
        }
      } else if (b.type === DISTRICT.VICE_MARINA) {
        // Waterfront marina commercial condos
        for (const ox of [-15, 15]) {
          for (const oz of [-15, 15]) {
            drawRoofBox(b.cx + ox, b.cz + oz, 21, 21, '#7c9eb2', 4);
          }
        }
      } else if (b.type === DISTRICT.VICE_DEALERSHIP) {
        // Lamborghini Luxury Supercar Showroom with Gold Trim
        drawRoofBox(b.cx, b.cz - 6, 48, 34, '#181c22', 5);
        ctx.strokeStyle = '#ffbe00';
        ctx.lineWidth = 2.2;
        ctx.strokeRect(wx(b.cx - 24), wz(b.cz - 23), 48 * s, 34 * s);
        ctx.fillStyle = '#ffbe00';
        ctx.font = `900 ${Math.max(8, Math.round(7.5 * s))}px Montserrat, Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('LAMBO', wx(b.cx), wz(b.cz - 6));
      } else if (b.type === DISTRICT.VICE_RESIDENTIAL) {
        // Starfish Estates tropical villas + central pool
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(wx(b.cx - 5), wz(b.cz - 3.5), 10 * s, 7 * s);
        for (const ox of [-22, 0, 22]) {
          for (const oz of [-22, 22]) {
            drawRoofBox(b.cx + ox, b.cz + oz, 11, 10, '#a8553a', 3, true);
          }
        }
      }
    }

    // 4. Unified 2x2 Grand Central Park Base
    ctx.fillStyle = '#c4bfb6';
    ctx.strokeStyle = '#252b34';
    ctx.lineWidth = 1.5;
    ctx.fillRect(
      wx(GRAND_PARK_BOUNDS.minX),
      wz(GRAND_PARK_BOUNDS.minZ),
      (GRAND_PARK_BOUNDS.maxX - GRAND_PARK_BOUNDS.minX) * s,
      (GRAND_PARK_BOUNDS.maxZ - GRAND_PARK_BOUNDS.minZ) * s
    );
    ctx.strokeRect(
      wx(GRAND_PARK_BOUNDS.minX),
      wz(GRAND_PARK_BOUNDS.minZ),
      (GRAND_PARK_BOUNDS.maxX - GRAND_PARK_BOUNDS.minX) * s,
      (GRAND_PARK_BOUNDS.maxZ - GRAND_PARK_BOUNDS.minZ) * s
    );
    ctx.fillStyle = '#68a848';
    ctx.fillRect(
      wx(GRAND_PARK_BOUNDS.minX + SIDEWALK_W),
      wz(GRAND_PARK_BOUNDS.minZ + SIDEWALK_W),
      (GRAND_PARK_BOUNDS.maxX - GRAND_PARK_BOUNDS.minX - SIDEWALK_W * 2) * s,
      (GRAND_PARK_BOUNDS.maxZ - GRAND_PARK_BOUNDS.minZ - SIDEWALK_W * 2) * s
    );

    // 5. Escobar International Airport Compound
    ctx.fillStyle = '#47505e';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.fillRect(
      wx(AIRPORT_BOUNDS.minX),
      wz(AIRPORT_BOUNDS.minZ),
      (AIRPORT_BOUNDS.maxX - AIRPORT_BOUNDS.minX) * s,
      (AIRPORT_BOUNDS.maxZ - AIRPORT_BOUNDS.minZ) * s
    );
    ctx.strokeRect(
      wx(AIRPORT_BOUNDS.minX),
      wz(AIRPORT_BOUNDS.minZ),
      (AIRPORT_BOUNDS.maxX - AIRPORT_BOUNDS.minX) * s,
      (AIRPORT_BOUNDS.maxZ - AIRPORT_BOUNDS.minZ) * s
    );
    // Runway 18/36
    ctx.fillStyle = '#1e242d';
    ctx.fillRect(wx(-786), wz(16), 46 * s, 238 * s);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(wx(-763), wz(26));
    ctx.lineTo(wx(-763), wz(244));
    ctx.stroke();
    ctx.setLineDash([]);
    // Terminal & Hangars
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.fillRect(wx(-879), wz(25), 34 * s, 72 * s);
    ctx.strokeRect(wx(-879), wz(25), 34 * s, 72 * s);
    ctx.fillStyle = '#94a3b8';
    for (const hz of [161, 211]) {
      ctx.fillRect(wx(-877), wz(hz), 38 * s, 34 * s);
      ctx.strokeRect(wx(-877), wz(hz), 38 * s, 34 * s);
    }

    // 5b. Unified 2x2 Sandy Shores Desert (Northwest Vice Island)
    // Extend warm desert sand smoothly into the NW outer green belt so it flows to Vice Beach
    // Stops cleanly at DESERT_BOUNDS.maxX (-1088) and maxZ (-98) so bordering roads keep all lanes clear
    ctx.fillStyle = '#dcb774';
    ctx.fillRect(
      wx(ISLAND2_CX - ISLAND2_LAND_HALF),
      wz(ISLAND2_CZ - ISLAND2_LAND_HALF),
      (DESERT_BOUNDS.maxX - (ISLAND2_CX - ISLAND2_LAND_HALF)) * s,
      (DESERT_BOUNDS.maxZ - (ISLAND2_CZ - ISLAND2_LAND_HALF)) * s
    );
    // Keep perimeter asphalt roads along the South (z=-90) and East (x=-1080) edges of the desert
    ctx.fillStyle = '#3b414a';
    ctx.fillRect(wx(-1080 - ROAD_HALF), wz(-270 - ROAD_HALF), ROAD_HALF * 2 * s, 180 * s + ROAD_HALF * 2 * s);
    ctx.fillRect(wx(-1260 - ROAD_HALF), wz(-90 - ROAD_HALF), 180 * s + ROAD_HALF * 2 * s, ROAD_HALF * 2 * s);
    // Main desert compound border & inner sand
    ctx.fillStyle = '#d9b372';
    ctx.strokeStyle = '#a88348';
    ctx.lineWidth = 1.5;
    ctx.fillRect(
      wx(DESERT_BOUNDS.minX),
      wz(DESERT_BOUNDS.minZ),
      (DESERT_BOUNDS.maxX - DESERT_BOUNDS.minX) * s,
      (DESERT_BOUNDS.maxZ - DESERT_BOUNDS.minZ) * s
    );
    ctx.strokeRect(
      wx(DESERT_BOUNDS.minX),
      wz(DESERT_BOUNDS.minZ),
      (DESERT_BOUNDS.maxX - DESERT_BOUNDS.minX) * s,
      (DESERT_BOUNDS.maxZ - DESERT_BOUNDS.minZ) * s
    );

    // 6. Ocean Bay Suspension Bridge
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(wx(-720), wz(-(ROAD_HALF + SIDEWALK_W)), 360 * s, (ROAD_HALF + SIDEWALK_W) * 2 * s);
    ctx.fillStyle = '#323842';
    ctx.fillRect(wx(-720), wz(-ROAD_HALF), 360 * s, ROAD_HALF * 2 * s);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(wx(-716), wz(0));
    ctx.lineTo(wx(-364), wz(0));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#dc2626';
    for (const tx of [-625, -455]) {
      ctx.fillRect(wx(tx - 3), wz(-14), 6 * s, 28 * s);
    }

    // 6b. Inter-Island Go Loco Railway Loop & Twin Bay Truss Bridges
    if (this.layout.railSamples && this.layout.railSamples.length > 2) {
      const samples = this.layout.railSamples;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = Math.max(2.2, 4.4 * s);
      ctx.beginPath();
      for (let i = 0; i < samples.length; i += 4) {
        const pt = samples[i];
        if (i === 0) ctx.moveTo(wx(pt.x), wz(pt.z));
        else ctx.lineTo(wx(pt.x), wz(pt.z));
      }
      ctx.closePath();
      ctx.stroke();

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = Math.max(1.0, 1.8 * s);
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 7. Ground-level recorded features (trails, ponds, courts, cul-de-sacs, pools, marina)
    const features = this.cityGen.mapFeatures || [];
    for (const f of features) {
      if (f.kind === 'trail') {
        ctx.strokeStyle = '#dfd2b3';
        ctx.lineWidth = 4.2 * s;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        f.pts.forEach(([px, pz], idx) => (idx === 0 ? ctx.moveTo(wx(px), wz(pz)) : ctx.lineTo(wx(px), wz(pz))));
        ctx.stroke();
      } else if (f.kind === 'pond') {
        ctx.fillStyle = '#d8c89c';
        ctx.beginPath();
        f.pts.forEach(([px, pz], idx) => (idx === 0 ? ctx.moveTo(wx(px), wz(pz)) : ctx.lineTo(wx(px), wz(pz))));
        ctx.closePath();
        ctx.lineWidth = 5 * s;
        ctx.strokeStyle = '#d8c89c';
        ctx.stroke();
        ctx.fillStyle = '#3b92c9';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#1e5c8a';
        ctx.stroke();
      } else if (f.kind === 'tennis' || f.kind === 'soccer') {
        ctx.fillStyle = f.kind === 'tennis' ? '#3d824d' : '#4fa84f';
        ctx.strokeStyle = '#1e3a24';
        ctx.lineWidth = 1.2;
        ctx.fillRect(wx(f.cx - f.w / 2), wz(f.cz - f.d / 2), f.w * s, f.d * s);
        ctx.strokeRect(wx(f.cx - f.w / 2), wz(f.cz - f.d / 2), f.w * s, f.d * s);
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 1;
        ctx.strokeRect(wx(f.cx - f.w / 2 + 1.5), wz(f.cz - f.d / 2 + 1.5), (f.w - 3) * s, (f.d - 3) * s);
        ctx.beginPath();
        ctx.moveTo(wx(f.cx - f.w / 2 + 1.5), wz(f.cz));
        ctx.lineTo(wx(f.cx + f.w / 2 - 1.5), wz(f.cz));
        ctx.stroke();
        if (f.kind === 'soccer') {
          ctx.beginPath();
          ctx.arc(wx(f.cx), wz(f.cz), 4.5 * s, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (f.kind === 'culdesac') {
        ctx.fillStyle = '#3b414a';
        ctx.fillRect(wx(f.stemCx - f.stemLen / 2), wz(f.cz - 4.25), f.stemLen * s, 8.5 * s);
        ctx.beginPath();
        ctx.arc(wx(f.cx), wz(f.cz), f.bulbR * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#68a848';
        ctx.beginPath();
        ctx.arc(wx(f.cx), wz(f.cz), 4.2 * s, 0, Math.PI * 2);
        ctx.fill();
      } else if (f.kind === 'pool') {
        ctx.fillStyle = '#e8e2d6';
        ctx.fillRect(wx(f.cx - f.w / 2 - 1), wz(f.cz - f.d / 2 - 1), (f.w + 2) * s, (f.d + 2) * s);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(wx(f.cx - f.w / 2), wz(f.cz - f.d / 2), f.w * s, f.d * s);
      } else if (f.kind === 'desert_trail') {
        ctx.strokeStyle = '#b88b52';
        ctx.lineWidth = 6.5 * s;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        f.pts.forEach(([px, pz], idx) => (idx === 0 ? ctx.moveTo(wx(px), wz(pz)) : ctx.lineTo(wx(px), wz(pz))));
        ctx.stroke();
        ctx.strokeStyle = '#cbb07c';
        ctx.lineWidth = 2.0 * s;
        ctx.setLineDash([5, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (f.kind === 'dune') {
        ctx.fillStyle = '#e6c88a';
        ctx.strokeStyle = '#c49d5a';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(wx(f.x), wz(f.z), f.rx * s, f.rz * s, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#edd59f';
        ctx.beginPath();
        ctx.ellipse(wx(f.x - f.rx * 0.12), wz(f.z - f.rz * 0.12), f.rx * 0.55 * s, f.rz * 0.55 * s, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (f.kind === 'mesa') {
        const mx = wx(f.x), mz = wz(f.z), mr = f.r * s;
        // Shadow
        ctx.fillStyle = 'rgba(65, 32, 16, 0.34)';
        ctx.beginPath();
        ctx.arc(mx + 6, mz + 6, mr, 0, Math.PI * 2);
        ctx.fill();
        // Lower stepped red-rock base
        ctx.fillStyle = '#b8643c';
        ctx.strokeStyle = '#6b341c';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * Math.PI * 2;
          const px = mx + Math.cos(a) * mr, pz = mz + Math.sin(a) * mr;
          if (k === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Upper flat-topped mesa plateau
        ctx.fillStyle = '#d18654';
        ctx.beginPath();
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * Math.PI * 2;
          const px = mx + Math.cos(a) * mr * 0.62, pz = mz + Math.sin(a) * mr * 0.62;
          if (k === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (f.kind === 'cactus') {
        const cx = wx(f.x), cz = wz(f.z);
        ctx.fillStyle = 'rgba(30, 41, 59, 0.25)';
        ctx.beginPath();
        ctx.arc(cx + 1.5, cz + 1.5, 2.2 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3b7a42';
        ctx.strokeStyle = '#1f4d25';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(cx, cz, 2.0 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (f.kind === 'marina') {
        ctx.fillStyle = '#a87948';
        ctx.strokeStyle = '#4e351d';
        ctx.lineWidth = 1.2;
        ctx.fillRect(wx(-75), wz(f.spineZ - 3.2), 150 * s, 6.4 * s);
        ctx.fillRect(wx(-4.5), wz(410), 9 * s, 38 * s);
        for (const px of f.pierXs) {
          ctx.fillRect(wx(px - 2.1), wz(450), 4.2 * s, 36 * s);
          ctx.strokeRect(wx(px - 2.1), wz(450), 4.2 * s, 36 * s);
        }
        for (const boat of f.boats) {
          ctx.fillStyle = hexToCss(boat.color);
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(wx(boat.x - boat.w / 2), wz(boat.z - boat.d / 2), boat.w * s, boat.d * s, 3);
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    // 8. Central Plaza Shopping Mall + Glass Skylight Atrium
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.fillRect(wx(MALL_BOUNDS.x0) + 5, wz(MALL_BOUNDS.z0) + 5, (MALL_BOUNDS.x1 - MALL_BOUNDS.x0) * s, (MALL_BOUNDS.z1 - MALL_BOUNDS.z0) * s);
    ctx.fillStyle = '#c07a49';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.8;
    ctx.fillRect(wx(MALL_BOUNDS.x0), wz(MALL_BOUNDS.z0), (MALL_BOUNDS.x1 - MALL_BOUNDS.x0) * s, (MALL_BOUNDS.z1 - MALL_BOUNDS.z0) * s);
    ctx.strokeRect(wx(MALL_BOUNDS.x0), wz(MALL_BOUNDS.z0), (MALL_BOUNDS.x1 - MALL_BOUNDS.x0) * s, (MALL_BOUNDS.z1 - MALL_BOUNDS.z0) * s);
    ctx.fillStyle = '#5bc0de';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.fillRect(wx(MALL_BOUNDS.atrX0), wz(MALL_BOUNDS.atrZ0), (MALL_BOUNDS.atrX1 - MALL_BOUNDS.atrX0) * s, (MALL_BOUNDS.atrZ1 - MALL_BOUNDS.atrZ0) * s);
    ctx.strokeRect(wx(MALL_BOUNDS.atrX0), wz(MALL_BOUNDS.atrZ0), (MALL_BOUNDS.atrX1 - MALL_BOUNDS.atrX0) * s, (MALL_BOUNDS.atrZ1 - MALL_BOUNDS.atrZ0) * s);

    // 9. Recorded 3D Buildings (sorted by height so tall towers draw cleanly over podiums)
    const buildings = features.filter((f) => f.kind === 'building').sort((a, b) => a.h - b.h);
    for (const b of buildings) {
      const bx = wx(b.cx - b.w / 2);
      const bz = wz(b.cz - b.d / 2);
      const bw = b.w * s;
      const bd = b.d * s;
      const sh = Math.min(11, Math.max(2, b.h * 0.12));

      // Directional 2D drop shadow (SE)
      ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
      ctx.fillRect(bx + sh, bz + sh, bw, bd);

      // Roof body
      ctx.fillStyle = b.roofType === 'pitched' ? hexToCss(b.roof) : hexToCss(b.roof || 0x8b95a3);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.3;
      ctx.fillRect(bx, bz, bw, bd);
      ctx.strokeRect(bx, bz, bw, bd);

      // Roof architectural details
      if (b.roofType === 'pitched') {
        // Hip roof ridge lines to center peak
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx, bz); ctx.lineTo(bx + bw / 2, bz + bd / 2);
        ctx.moveTo(bx + bw, bz); ctx.lineTo(bx + bw / 2, bz + bd / 2);
        ctx.moveTo(bx, bz + bd); ctx.lineTo(bx + bw / 2, bz + bd / 2);
        ctx.moveTo(bx + bw, bz + bd); ctx.lineTo(bx + bw / 2, bz + bd / 2);
        ctx.stroke();
      } else if (b.roofType === 'helipad') {
        const r = Math.min(bw, bd) * 0.34;
        const cx = bx + bw / 2, cy = bz + bd / 2;
        ctx.fillStyle = '#334155';
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = `bold ${Math.max(8, Math.round(r * 1.2))}px Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('H', cx, cy + 0.5);
      } else if (b.roofType === 'skylight') {
        const sw = bw * 0.52, sd = bd * 0.52;
        const sx = bx + (bw - sw) / 2, sz = bz + (bd - sd) / 2;
        ctx.fillStyle = '#5bc0de';
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 1;
        ctx.fillRect(sx, sz, sw, sd);
        ctx.strokeRect(sx, sz, sw, sd);
        ctx.beginPath();
        ctx.moveTo(sx + sw / 2, sz); ctx.lineTo(sx + sw / 2, sz + sd);
        ctx.moveTo(sx, sz + sd / 2); ctx.lineTo(sx + sw, sz + sd / 2);
        ctx.stroke();
      } else if (b.roofType === 'warehouse') {
        ctx.strokeStyle = 'rgba(30, 41, 59, 0.45)';
        ctx.lineWidth = 1;
        const vertical = bd > bw;
        for (let k = 1; k <= 4; k++) {
          ctx.beginPath();
          if (vertical) {
            const x = bx + (bw * k) / 5;
            ctx.moveTo(x, bz + 2); ctx.lineTo(x, bz + bd - 2);
          } else {
            const y = bz + (bd * k) / 5;
            ctx.moveTo(bx + 2, y); ctx.lineTo(bx + bw - 2, y);
          }
          ctx.stroke();
        }
      } else if (bw > 14 && bd > 14) {
        // Inner roof parapet bevel + HVAC box
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 2.5, bz + 2.5, bw - 5, bd - 5);
      }
    }

    // 10. Layered Green Tree Canopies from Props (Island 1 + Island 2)
    const drawTreesFromProps = (propsObj) => {
      if (!propsObj || !propsObj.items) return;
      for (const kind of ['tree', 'palm', 'streetTree']) {
        const list = propsObj.items[kind] || [];
        for (const t of list) {
          const tx = wx(t.x), tz = wz(t.z);
          const rad = (kind === 'streetTree' ? 2.6 : (kind === 'palm' ? 3.2 : 3.8)) * (t.scale || 1) * s;
          // Ground shadow
          ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
          ctx.beginPath();
          ctx.arc(tx + 2, tz + 2, rad, 0, Math.PI * 2);
          ctx.fill();
          // Outer dark canopy
          ctx.fillStyle = kind === 'palm' ? '#3d8b40' : '#2e7d32';
          ctx.strokeStyle = '#1b4d20';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.arc(tx, tz, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          // Sunlit highlight cluster
          ctx.fillStyle = kind === 'palm' ? '#66bb6a' : '#4caf50';
          ctx.beginPath();
          ctx.arc(tx - rad * 0.28, tz - rad * 0.28, rad * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };
    drawTreesFromProps(this.props);
    drawTreesFromProps(this.cityGen.propsIsland2);

    return c;
  }

  _drawCartelIsland2D(ctx, wx, wz, s) {
    const cx = CARTEL_ISLAND.cx;
    const cz = CARTEL_ISLAND.cz;
    const manifest = this.game?.cartelIsland?.manifest;
    const rawPoly = manifest?.coastline;

    // Build fallback organic coastline if manifest hasn't finished fetching at boot
    const poly = rawPoly && rawPoly.length > 8
      ? rawPoly
      : Array.from({ length: 48 }, (_, i) => {
          const t = (i / 48) * Math.PI * 2;
          const r = 212 + 20 * Math.sin(2 * t + 0.6) + 15 * Math.cos(3 * t - 0.9);
          return [Math.cos(t) * r, Math.sin(t) * r];
        });

    const traceScaledPoly = (scaleFactor, offsetPx = 0) => {
      ctx.beginPath();
      for (let i = 0; i < poly.length; i++) {
        const px = wx(cx + poly[i][0] * scaleFactor) + offsetPx;
        const pz = wz(cz + poly[i][1] * scaleFactor) + offsetPx;
        if (i === 0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      }
      ctx.closePath();
    };

    // Tropical coastal shallows contours
    for (const [mult, col] of [[1.22, '#1e6b9e'], [1.12, '#2782b5'], [1.05, '#44a1c7']]) {
      ctx.fillStyle = col;
      traceScaledPoly(mult);
      ctx.fill();
    }

    // Golden beach ring
    ctx.fillStyle = '#dfc896';
    ctx.strokeStyle = '#b59d6b';
    ctx.lineWidth = 2;
    traceScaledPoly(1.0);
    ctx.fill();
    ctx.stroke();

    // Lush deep jungle interior
    ctx.fillStyle = '#3d6f36';
    ctx.strokeStyle = '#294e24';
    ctx.lineWidth = 2;
    traceScaledPoly(0.93);
    ctx.fill();
    ctx.stroke();

    // Dirt Loop Road
    const roadLoop = manifest?.roadLoop;
    if (roadLoop && roadLoop.length > 2) {
      ctx.save();
      ctx.strokeStyle = '#87603e';
      ctx.lineWidth = Math.max(3, 8.8 * s);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < roadLoop.length; i++) {
        const px = wx(cx + roadLoop[i][0]);
        const pz = wz(cz + roadLoop[i][1]);
        if (i === 0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // Rural Dirt Airstrip + Apron + Hangar + Radio Shack
    const rw = CARTEL_ISLAND.airstrip.runway;
    const ap = CARTEL_ISLAND.airstrip.apron;
    ctx.fillStyle = '#9e6942';
    ctx.fillRect(wx(cx + ap.minX), wz(cz + ap.minZ), (ap.maxX - ap.minX) * s, (ap.maxZ - ap.minZ) * s);
    ctx.fillRect(wx(cx + rw.minX), wz(cz + rw.minZ), (rw.maxX - rw.minX) * s, (rw.maxZ - rw.minZ) * s);
    ctx.strokeStyle = '#70492b';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(wx(cx + rw.minX), wz(cz + rw.minZ), (rw.maxX - rw.minX) * s, (rw.maxZ - rw.minZ) * s);

    // Runway centerline dashes & threshold stripes
    ctx.strokeStyle = '#e2dccb';
    ctx.lineWidth = Math.max(1, 1.2 * s);
    ctx.setLineDash([4 * s, 4 * s]);
    ctx.beginPath();
    ctx.moveTo(wx(cx - 125), wz(cz - 78));
    ctx.lineTo(wx(cx - 125), wz(cz + 88));
    ctx.stroke();
    ctx.setLineDash([]);

    // Hangar & Radio Shack footprints
    ctx.fillStyle = '#6a6e6b';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.2;
    ctx.fillRect(wx(cx - 168), wz(cz - 21), 20 * s, 18 * s);
    ctx.strokeRect(wx(cx - 168), wz(cz - 21), 20 * s, 18 * s);
    ctx.fillStyle = '#85603f';
    ctx.fillRect(wx(cx - 157.5), wz(cz + 11), 7 * s, 6 * s);
    ctx.strokeRect(wx(cx - 157.5), wz(cz + 11), 7 * s, 6 * s);

    // NE Smuggling Wooden Dock
    const dock = CARTEL_ISLAND.dock;
    ctx.fillStyle = '#6e5136';
    ctx.strokeStyle = '#3d2b1b';
    ctx.lineWidth = 1.2;
    ctx.fillRect(wx(cx + dock.minX), wz(cz + dock.minZ), (dock.maxX - dock.minX) * s, (dock.maxZ - dock.minZ) * s);
    ctx.strokeRect(wx(cx + dock.minX), wz(cz + dock.minZ), (dock.maxX - dock.minX) * s, (dock.maxZ - dock.minZ) * s);

    // Central HQ Plateau, 48x48 Ruined Courtyard, 30x26 3-Story Building & Rooftop 'H' Helipad
    ctx.fillStyle = '#7b786d';
    ctx.strokeStyle = '#3f3e38';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(wx(cx), wz(cz), 32 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Outer Courtyard Wall (open North gate [-5..+5])
    ctx.fillStyle = '#6a685e';
    ctx.fillRect(wx(cx - 24), wz(cz - 24), 48 * s, 48 * s);
    ctx.strokeStyle = '#969082';
    ctx.lineWidth = Math.max(1.5, 1.4 * s);
    ctx.beginPath();
    ctx.moveTo(wx(cx - 5), wz(cz - 24));
    ctx.lineTo(wx(cx - 24), wz(cz - 24));
    ctx.lineTo(wx(cx - 24), wz(cz + 24));
    ctx.lineTo(wx(cx + 24), wz(cz + 24));
    ctx.lineTo(wx(cx + 24), wz(cz - 24));
    ctx.lineTo(wx(cx + 5), wz(cz - 24));
    ctx.stroke();

    // HQ Building Drop Shadow & 30x26 Roof
    ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
    ctx.fillRect(wx(cx - 15) + 4, wz(cz - 13) + 4, 30 * s, 26 * s);
    ctx.fillStyle = '#5e5b53';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.4;
    ctx.fillRect(wx(cx - 15), wz(cz - 13), 30 * s, 26 * s);
    ctx.strokeRect(wx(cx - 15), wz(cz - 13), 30 * s, 26 * s);
    // Roof Stair Bulkhead (East side)
    ctx.fillStyle = '#8a8375';
    ctx.fillRect(wx(cx + 9.8), wz(cz - 7), 5.1 * s, 10.2 * s);
    ctx.strokeRect(wx(cx + 9.8), wz(cz - 7), 5.1 * s, 10.2 * s);

    // Rooftop Helipad Circle & 'H' at (cx - 2, cz + 1)
    const hpx = wx(cx - 2), hpz = wz(cz + 1), hpr = 6.8 * s;
    ctx.fillStyle = '#323842';
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(1.2, 1.4 * s);
    ctx.beginPath();
    ctx.arc(hpx, hpz, hpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#facc15';
    ctx.font = `bold ${Math.max(7, Math.round(hpr * 1.15))}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('H', hpx, hpz + 0.5);

    // Jungle Biome Canopy Trees, Palms, Watchtowers & Moored Smuggler Boat
    const jInst = this.game?.cartelIsland?.jungleManifest?.instances;
    if (jInst) {
      // Moored Smuggler Speedboat next to NE dock
      if (jInst.smuggler_boat) {
        for (const [bx, , bz, rotY] of jInst.smuggler_boat) {
          ctx.save();
          ctx.translate(wx(cx + bx), wz(cz + bz));
          ctx.rotate(-rotY);
          ctx.fillStyle = '#1e293b';
          ctx.strokeStyle = '#f1f5f9';
          ctx.lineWidth = 1.1;
          ctx.fillRect(-1.4 * s, -4.6 * s, 2.8 * s, 9.2 * s);
          ctx.strokeRect(-1.4 * s, -4.6 * s, 2.8 * s, 9.2 * s);
          ctx.restore();
        }
      }

      // 4 Tactical Wooden Watchtowers
      if (jInst.watchtower_wood) {
        for (const [tx, , tz] of jInst.watchtower_wood) {
          const px = wx(cx + tx), pz = wz(cz + tz);
          ctx.fillStyle = '#92400e';
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1.2;
          ctx.fillRect(px - 2.2 * s, pz - 2.2 * s, 4.4 * s, 4.4 * s);
          ctx.strokeRect(px - 2.2 * s, pz - 2.2 * s, 4.4 * s, 4.4 * s);
        }
      }

      // Coconut Palms
      if (jInst.coconut_palm) {
        for (const [tx, , tz, , sc] of jInst.coconut_palm) {
          const px = wx(cx + tx), pz = wz(cz + tz);
          const rad = 3.2 * (sc || 1) * s;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
          ctx.beginPath();
          ctx.arc(px + 1.8, pz + 1.8, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#3d8b40';
          ctx.strokeStyle = '#1b4d20';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.arc(px, pz, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#66bb6a';
          ctx.beginPath();
          ctx.arc(px - rad * 0.25, pz - rad * 0.25, rad * 0.52, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Jungle Canopy Trees
      if (jInst.jungle_canopy_tree) {
        for (const [tx, , tz, , sc] of jInst.jungle_canopy_tree) {
          const px = wx(cx + tx), pz = wz(cz + tz);
          const rad = 4.0 * (sc || 1) * s;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
          ctx.beginPath();
          ctx.arc(px + 2, pz + 2, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#235220';
          ctx.strokeStyle = '#153614';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.arc(px, pz, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#3e7d34';
          ctx.beginPath();
          ctx.arc(px - rad * 0.26, pz - rad * 0.26, rad * 0.56, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  /** Export the illustrated map canvas as a high-res PNG download. */
  downloadPNG(filename = 'gta_online_map.png') {
    if (!this.illustratedCanvas) return;
    const link = document.createElement('a');
    link.download = filename;
    link.href = this.illustratedCanvas.toDataURL('image/png');
    link.click();
  }

  // =========================================================================
  // Interactive [M] Full-Screen Map Overlay
  // =========================================================================
  buildOverlayUI() {
    if (typeof document === 'undefined') return;
    const overlay = document.createElement('div');
    overlay.id = 'fullmap-overlay';
    overlay.style.cssText = `
      position: fixed; inset: 0; z-index: 9999; display: none; flex-direction: column;
      background: rgba(6, 12, 22, 0.94); backdrop-filter: blur(8px);
      font-family: 'Montserrat', 'Segoe UI', Arial, sans-serif; color: #f8fafc;
    `;

    const debugControlsHtml = DEV_CONFIG.debugAI
      ? `
        <span id="fullmap-qa-badge" style="display:none; padding:4px 9px; border-radius:999px; font-size:11px; font-weight:800; letter-spacing:0.5px; background:#0f172a; border:1px solid #334155; color:#94a3b8;">QA: PASS</span>
        <button id="fullmap-aidebug-btn" style="padding:7px 13px; border-radius:6px; border:1px solid #38bdf8; background:#0f172a; color:#38bdf8; cursor:pointer; font-weight:700; font-size:12px;">[D] AI Debug: OFF</button>
      `
      : '';

    overlay.innerHTML = `
      <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; padding:10px 16px; background:rgba(15,23,42,0.95); border-bottom:1px solid #334155;">
        <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
          <span style="font-weight:900; font-size:17px; letter-spacing:1.2px; color:#38bdf8;">LEONIDA STATE MAP</span>
          <span style="font-size:11.5px; color:#94a3b8;">Drag to Pan • Scroll / Pinch to Zoom${DEV_CONFIG.debugAI ? ' • [F5]/[D] AI Debug' : ''}</span>
        </div>
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          ${debugControlsHtml}
          <button id="fullmap-zoom-in" style="padding:7px 12px; border-radius:6px; border:1px solid #475569; background:#1e293b; color:#fff; cursor:pointer; font-weight:800; font-size:13px;" title="Zoom In">+</button>
          <button id="fullmap-zoom-out" style="padding:7px 12px; border-radius:6px; border:1px solid #475569; background:#1e293b; color:#fff; cursor:pointer; font-weight:800; font-size:13px;" title="Zoom Out">−</button>
          <button id="fullmap-export-btn" style="padding:7px 13px; border-radius:6px; border:1px solid #16a34a; background:#15803d; color:#fff; cursor:pointer; font-weight:700; font-size:12px;">[P] PNG</button>
          <button id="fullmap-close-btn" style="padding:7px 13px; border-radius:6px; border:1px solid #64748b; background:#1e293b; color:#fff; cursor:pointer; font-weight:700; font-size:12px;">[M] Close</button>
        </div>
      </div>
      <div style="position:relative; flex:1; overflow:hidden; cursor:grab; touch-action:none;" id="fullmap-stage">
        <canvas id="fullmap-canvas" style="width:100%; height:100%; display:block; touch-action:none;"></canvas>
        <div id="fullmap-ai-legend" style="display:none; position:absolute; left:16px; bottom:16px; padding:10px 14px; border-radius:8px; background:rgba(15,23,42,0.92); border:1px solid #334155; font-size:11px; line-height:1.55; color:#e2e8f0; pointer-events:none;"></div>
        <div id="fullmap-ai-inspector" style="display:none; position:absolute; right:16px; bottom:16px; width:290px; padding:12px 14px; border-radius:8px; background:rgba(15,23,42,0.95); border:1px solid #38bdf8; font-size:12px; color:#f8fafc; box-shadow:0 8px 24px rgba(0,0,0,0.45);"></div>
      </div>
    `;

    document.body.appendChild(overlay);
    this.overlay = overlay;
    this.viewCanvas = overlay.querySelector('#fullmap-canvas');
    this.viewCtx = this.viewCanvas.getContext('2d');
    this.aiDebugBtn = overlay.querySelector('#fullmap-aidebug-btn');
    this.qaBadge = overlay.querySelector('#fullmap-qa-badge');
    this.aiLegend = overlay.querySelector('#fullmap-ai-legend');
    this.aiInspector = overlay.querySelector('#fullmap-ai-inspector');

    if (this.aiDebugBtn) {
      this.aiDebugBtn.addEventListener('click', () => this.toggleAIDebugLayer());
    }

    overlay.querySelector('#fullmap-zoom-in').addEventListener('click', () => {
      this.zoom = Math.max(0.85, Math.min(6.0, this.zoom * 1.25));
      this.drawOverlay();
    });
    overlay.querySelector('#fullmap-zoom-out').addEventListener('click', () => {
      this.zoom = Math.max(0.85, Math.min(6.0, this.zoom * 0.8));
      this.drawOverlay();
    });
    overlay.querySelector('#fullmap-export-btn').addEventListener('click', () => this.downloadPNG());
    overlay.querySelector('#fullmap-close-btn').addEventListener('click', () => this.closeOverlay());

    const stage = overlay.querySelector('#fullmap-stage');
    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      this.zoom = Math.max(0.85, Math.min(6.0, this.zoom * factor));
      this.drawOverlay();
    });
    stage.addEventListener('mousedown', (e) => {
      this._dragging = true;
      this._dragMoved = false;
      this._lastMouse = { x: e.clientX, y: e.clientY };
      stage.style.cursor = 'grabbing';
    });
    window.addEventListener('mousemove', (e) => {
      if (!this._dragging || !this.isOpen) return;
      const dx = e.clientX - this._lastMouse.x;
      const dy = e.clientY - this._lastMouse.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) this._dragMoved = true;
      this.panX += dx;
      this.panY += dy;
      this._lastMouse = { x: e.clientX, y: e.clientY };
      this.drawOverlay();
    });
    window.addEventListener('mouseup', (e) => {
      const wasClick = this._dragging && !this._dragMoved && this.isOpen && this.aiDebugEnabled && e.target === this.viewCanvas;
      this._dragging = false;
      stage.style.cursor = 'grab';
      if (wasClick) {
        this._handleDebugClick(e);
      }
    });

    // Touch drag pan & 2-finger pinch-zoom on mobile
    let touchPanLast = null;
    let pinchLastDist = null;
    stage.addEventListener('touchstart', (e) => {
      if (!this.isOpen) return;
      e.preventDefault();
      if (e.touches.length === 1) {
        touchPanLast = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        pinchLastDist = null;
      } else if (e.touches.length >= 2) {
        touchPanLast = null;
        pinchLastDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
      }
    }, { passive: false });

    stage.addEventListener('touchmove', (e) => {
      if (!this.isOpen) return;
      e.preventDefault();
      if (e.touches.length === 1 && touchPanLast) {
        const dx = e.touches[0].clientX - touchPanLast.x;
        const dy = e.touches[0].clientY - touchPanLast.y;
        this.panX += dx;
        this.panY += dy;
        touchPanLast = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        this.drawOverlay();
      } else if (e.touches.length >= 2) {
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        if (pinchLastDist && pinchLastDist > 0) {
          this.zoom = Math.max(0.85, Math.min(6.0, this.zoom * (dist / pinchLastDist)));
          this.drawOverlay();
        }
        pinchLastDist = dist;
      }
    }, { passive: false });

    stage.addEventListener('touchend', (e) => {
      if (e.touches.length === 1) {
        touchPanLast = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        pinchLastDist = null;
      } else if (e.touches.length === 0) {
        touchPanLast = null;
        pinchLastDist = null;
      }
    }, { passive: false });
  }

  toggleAIDebug() {
    if (!DEV_CONFIG.debugAI) return;
    if (!this.isOpen) {
      this.aiDebugEnabled = true;
      this.openOverlay();
    } else {
      this.toggleAIDebugLayer();
    }
  }

  toggleAIDebugLayer() {
    if (!DEV_CONFIG.debugAI) return;
    this.aiDebugEnabled = !this.aiDebugEnabled;
    if (!this.aiDebugEnabled) this.selectedEntity = null;
    this._syncDebugUI();
    this._syncRefreshTimer();
    this.drawOverlay();
  }

  _syncDebugUI() {
    if (!this.aiDebugBtn) return;
    if (this.aiDebugEnabled) {
      this.aiDebugBtn.textContent = '[D] AI Debug: ON';
      this.aiDebugBtn.style.background = '#0284c7';
      this.aiDebugBtn.style.color = '#ffffff';
      if (this.qaBadge) this.qaBadge.style.display = 'inline-block';
      if (this.aiLegend) this.aiLegend.style.display = 'block';
    } else {
      this.aiDebugBtn.textContent = '[D] AI Debug: OFF';
      this.aiDebugBtn.style.background = '#0f172a';
      this.aiDebugBtn.style.color = '#38bdf8';
      if (this.qaBadge) this.qaBadge.style.display = 'none';
      if (this.aiLegend) this.aiLegend.style.display = 'none';
      if (this.aiInspector) this.aiInspector.style.display = 'none';
    }
  }

  _syncRefreshTimer() {
    if (this.isOpen && this.aiDebugEnabled) {
      if (!this._aiRefreshTimer) {
        this._aiRefreshTimer = setInterval(() => {
          if (this.isOpen && this.aiDebugEnabled) this.drawOverlay();
        }, 150);
      }
    } else if (this._aiRefreshTimer) {
      clearInterval(this._aiRefreshTimer);
      this._aiRefreshTimer = null;
    }
  }

  _handleDebugClick(e) {
    if (!this._lastTransform) return;
    const rect = this.viewCanvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const { ox, oy, fitScale } = this._lastTransform;
    const toScreenX = (x) => ox + this.wx(x) * fitScale;
    const toScreenY = (z) => oy + this.wz(z) * fitScale;

    let best = null;
    let bestD = 15; // px hit radius

    const cars = this.game.traffic?.vehicles || [];
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const d = Math.hypot(toScreenX(c.position.x) - sx, toScreenY(c.position.z) - sy);
      if (d < bestD) {
        bestD = d;
        best = { kind: 'vehicle', ref: c };
      }
    }

    const buses = this.game.busTransit?.units || [];
    for (let i = 0; i < buses.length; i++) {
      const b = buses[i]?.vehicle;
      if (!b || b.isDestroyed) continue;
      const d = Math.hypot(toScreenX(b.position.x) - sx, toScreenY(b.position.z) - sy);
      if (d < bestD) {
        bestD = d;
        best = { kind: 'vehicle', ref: b };
      }
    }

    const peds = this.game.pedestrians?.pedestrians || [];
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      const d = Math.hypot(toScreenX(p.position.x) - sx, toScreenY(p.position.z) - sy);
      if (d < bestD) {
        bestD = d;
        best = { kind: 'pedestrian', ref: p };
      }
    }

    this.selectedEntity = best;
    this.drawOverlay();
  }

  _updateDebugHUD() {
    const qa = this.game.qaLogger;
    if (this.qaBadge) {
      if (qa) {
        const verdict = qa.getVerdict();
        const col = verdict === 'PASS' ? '#22c55e' : (verdict === 'WARN' ? '#f59e0b' : '#ef4444');
        const c = qa.lastCounts;
        this.qaBadge.textContent = `QA: ${verdict} • Cars ${c.trafficMoving}/${c.trafficTotal} • Peds ${c.pedTotal} • Anom ${qa.anomalyTotal}`;
        this.qaBadge.style.borderColor = col;
        this.qaBadge.style.color = col;
      } else {
        const cars = this.game.traffic?.vehicles?.length || 0;
        const peds = this.game.pedestrians?.pedestrians?.length || 0;
        this.qaBadge.textContent = `LIVE • Cars ${cars} • Peds ${peds}`;
      }
    }

    if (this.aiLegend) {
      const c = qa?.lastCounts;
      const walkCount = c?.pedByState?.WALK ?? 0;
      const waitCount = (c?.pedByState?.WAIT_CROSS ?? 0) + (c?.pedByState?.WAIT_BUS ?? 0);
      this.aiLegend.innerHTML = `
        <div style="font-weight:800; color:#38bdf8; margin-bottom:4px;">LIVE AI TRAFFIC &amp; NPC DEBUG</div>
        <div><span style="color:#22c55e;">▲</span> Cruising Car &nbsp; <span style="color:#f59e0b;">▲</span> Stopped/Wait &nbsp; <span style="color:#64748b;">▲</span> Parked &nbsp; <span style="color:#ef4444;">◯</span> Anomaly</div>
        <div><span style="color:#38bdf8;">●</span> Walk (${walkCount}) &nbsp; <span style="color:#facc15;">●</span> Cross/Bus (${waitCount}) &nbsp; <span style="color:#c084fc;">●</span> Goal/Club &nbsp; <span style="color:#ef4444;">●</span> Combat/Flee</div>
        <div style="color:#94a3b8; margin-top:3px;">Click any car or NPC dot to inspect &amp; teleport</div>
      `;
    }

    if (!this.aiInspector) return;
    if (!this.selectedEntity) {
      this.aiInspector.style.display = 'none';
      return;
    }

    const { kind, ref } = this.selectedEntity;
    this.aiInspector.style.display = 'block';
    const pos = ref.position;
    let html = '';

    if (kind === 'vehicle') {
      const tr = qa?.getCarStatus(ref);
      const meta = this.game.traffic?.aiMeta?.get(ref);
      const spd = (ref.speed || 0).toFixed(1);
      const anom = tr?.lastAnomaly ? `<div style="color:#f87171; margin-top:4px;">Anomaly: ${tr.lastAnomaly} (${tr.lastAnomalyDetail})</div>` : '<div style="color:#4ade80; margin-top:4px;">QA: Healthy</div>';
      html = `
        <div style="font-weight:800; color:#38bdf8; margin-bottom:4px;">VEHICLE: ${ref.spec?.name || ref.spec?.id || 'Car'}</div>
        <div>Driver: <b>${ref.driver || 'parked'}</b> &bull; Speed: <b>${spd} m/s</b></div>
        <div>HP: <b>${Math.round(ref.health ?? 0)}</b> &bull; Profile: <b>${meta?.profile?.name || '-'}</b></div>
        <div>Pos: (${pos.x.toFixed(1)}, ${pos.y.toFixed(2)}, ${pos.z.toFixed(1)})</div>
        ${anom}
      `;
    } else {
      const tr = qa?.getPedStatus(ref);
      const clip = ref.rig?.isGLB ? (ref.rig.activeActionName || (ref.rig.loaded ? 'none' : 'loading')) : 'procedural';
      const goal = ref.brain?.activity || '-';
      const anom = tr?.lastAnomaly ? `<div style="color:#f87171; margin-top:4px;">Anomaly: ${tr.lastAnomaly} (${tr.lastAnomalyDetail})</div>` : '<div style="color:#4ade80; margin-top:4px;">QA: Healthy</div>';
      html = `
        <div style="font-weight:800; color:#c084fc; margin-bottom:4px;">NPC: ${(ref.role || 'civilian').toUpperCase()}</div>
        <div>State: <b>${ref.state}</b> &bull; Goal: <b>${goal}</b></div>
        <div>Clip: <b>${clip}</b> &bull; HP: <b>${Math.round(ref.health ?? 0)}</b></div>
        <div>Pos: (${pos.x.toFixed(1)}, ${pos.y.toFixed(2)}, ${pos.z.toFixed(1)})</div>
        ${anom}
      `;
    }

    this.aiInspector.innerHTML = `
      ${html}
      <div style="display:flex; gap:8px; margin-top:8px;">
        <button id="fullmap-tp-btn" style="flex:1; padding:5px 8px; border-radius:5px; border:1px solid #38bdf8; background:#0284c7; color:#fff; font-weight:700; font-size:11px; cursor:pointer;">TELEPORT NEAR</button>
        <button id="fullmap-clr-btn" style="padding:5px 8px; border-radius:5px; border:1px solid #64748b; background:#1e293b; color:#cbd5e1; font-weight:700; font-size:11px; cursor:pointer;">CLOSE</button>
      </div>
    `;
    this.aiInspector.querySelector('#fullmap-tp-btn')?.addEventListener('click', () => {
      const player = this.game.player;
      if (player && !player.inVehicle) {
        const tx = pos.x + 2.5;
        const tz = pos.z + 2.5;
        const ty = this.layout.getGroundHeight(tx, tz);
        player.position.set(tx, ty, tz);
        player.velocity.set(0, 0, 0);
        player.mesh.position.copy(player.position);
        this.closeOverlay();
      }
    });
    this.aiInspector.querySelector('#fullmap-clr-btn')?.addEventListener('click', () => {
      this.selectedEntity = null;
      this.drawOverlay();
    });
  }

  openOverlay() {
    if (!this.overlay) return;
    this.isOpen = true;
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
    this.overlay.style.display = 'flex';
    if (document.pointerLockElement) document.exitPointerLock();
    this._syncDebugUI();
    this._syncRefreshTimer();
    this.drawOverlay();
  }

  closeOverlay() {
    if (!this.overlay) return;
    this.isOpen = false;
    this._syncRefreshTimer();
    this.overlay.style.display = 'none';
  }

  toggleOverlay() {
    if (this.isOpen) this.closeOverlay();
    else this.openOverlay();
  }

  drawOverlay() {
    if (!this.viewCanvas || !this.isOpen) return;
    const rect = this.viewCanvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.viewCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
    this.viewCanvas.height = Math.max(1, Math.floor(rect.height * dpr));

    const ctx = this.viewCtx;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#071b2e';
    ctx.fillRect(0, 0, rect.width, rect.height);

    const src = this.illustratedCanvas;
    if (!src) {
      ctx.restore();
      return;
    }

    const fitScale = Math.min((rect.width - 36) / src.width, (rect.height - 36) / src.height) * this.zoom;
    const drawW = src.width * fitScale;
    const drawH = src.height * fitScale;
    const ox = (rect.width - drawW) / 2 + this.panX;
    const oy = (rect.height - drawH) / 2 + this.panY;

    ctx.drawImage(src, ox, oy, drawW, drawH);

    // Landmark pins & live player marker
    this._lastTransform = { ox, oy, fitScale };
    const toScreenX = (x) => ox + this.wx(x) * fitScale;
    const toScreenY = (z) => oy + this.wz(z) * fitScale;

    const pins = [
      { x: PLAYER_HOUSE.x, z: PLAYER_HOUSE.z, code: 'H', label: 'Player House', col: '#16a34a' },
      { x: LAMAR_HOUSE.x, z: LAMAR_HOUSE.z, code: 'L', label: "Lamar's House", col: '#eab308' },
      { x: PAY_N_SPRAY.x, z: PAY_N_SPRAY.z, code: 'S', label: "Pay'n'Spray", col: '#06b6d4' },
      { x: 45, z: 45, code: 'M', label: 'Central Plaza Mall', col: '#ea580c' },
      { x: 180, z: -180, code: 'G', label: 'Grand Central Park', col: '#22c55e' },
      { x: -135, z: -135, code: 'P', label: 'Police Precinct 04', col: '#2563eb' },
      { x: 135, z: 135, code: '+', label: 'Pillbox Medical', col: '#dc2626' },
      { x: -810, z: 135, code: '✈', label: 'Escobar Airport', col: '#0284c7' },
      { x: DESERT_BOUNDS.cx, z: DESERT_BOUNDS.cz, code: 'D', label: 'Sandy Shores Desert', col: '#d97706' },
      { x: METRO_DEPOT_BOUNDS.hqPos.x, z: METRO_DEPOT_BOUNDS.hqPos.z, code: 'B', label: 'Metro Mule Bus Depot', col: '#00bcd4' },
      { x: CARTEL_ISLAND.cx - 125, z: CARTEL_ISLAND.cz + 5, code: '✈', label: 'Isla Perdida Airstrip', col: '#d97706' },
      { x: CARTEL_ISLAND.cx, z: CARTEL_ISLAND.cz, code: '☠', label: 'Cartel HQ Plateau', col: '#dc2626' },
      { x: CARTEL_ISLAND.cx + CARTEL_ISLAND.dock.cx, z: CARTEL_ISLAND.cz + CARTEL_ISLAND.dock.cz, code: '⚓', label: 'Smuggling Dock', col: '#0d9488' },
      ...NIGHTLIFE_VENUES.map((v) => ({
        x: v.entrance.x,
        z: v.entrance.z,
        code: v.type === 'bar' ? '🍸' : '♥',
        label: v.name,
        col: v.type === 'bar' ? '#f59e0b' : '#ec4899'
      }))
    ];

    // Public Bus Stop icons (compact cyan squares)
    for (const stop of BUS_STOPS) {
      const sx = toScreenX(stop.x), sy = toScreenY(stop.z);
      ctx.fillStyle = '#0891b2';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.fillRect(sx - 4.5, sy - 4.5, 9, 9);
      ctx.strokeRect(sx - 4.5, sy - 4.5, 9, 9);
    }

    // Live Moving Transit Buses
    const activeBuses = this.game.busTransit?.units || [];
    const qaForBuses = this.aiDebugEnabled ? this.game.qaLogger : null;
    for (const unit of activeBuses) {
      if (!unit?.vehicle || unit.vehicle.isDestroyed) continue;
      const bx = toScreenX(unit.vehicle.position.x);
      const by = toScreenY(unit.vehicle.position.z);
      ctx.fillStyle = unit.route?.cssColor || '#00e5ff';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, by, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (qaForBuses?.getCarStatus(unit.vehicle)?.lastAnomaly) {
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx, by, 10, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    for (const p of pins) {
      const sx = toScreenX(p.x), sy = toScreenY(p.z);
      ctx.fillStyle = p.col;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.code, sx, sy + 0.5);
    }

    // Live AI Traffic & Pedestrian Debug Layer (Dev-only [F5] / [D])
    if (this.aiDebugEnabled) {
      const qa = this.game.qaLogger;
      const nodes = this.layout.nodes || [];
      const lx = this.layout.getLightState ? this.layout.getLightState('x') : 'green';
      const lz = this.layout.getLightState ? this.layout.getLightState('z') : 'red';
      const colX = lx === 'green' ? '#22c55e' : (lx === 'yellow' ? '#facc15' : '#ef4444');
      const colZ = lz === 'green' ? '#22c55e' : (lz === 'yellow' ? '#facc15' : '#ef4444');

      // Traffic signal phase bars at intersections
      for (let i = 0; i < nodes.length; i++) {
        const nd = nodes[i];
        const sx = toScreenX(nd.x), sy = toScreenY(nd.z);
        ctx.fillStyle = colX;
        ctx.fillRect(sx - 4, sy - 1, 8, 2);
        ctx.fillStyle = colZ;
        ctx.fillRect(sx - 1, sy - 4, 2, 8);
      }

      // Traffic & Parked Vehicles as oriented directional triangles
      const cars = this.game.traffic?.vehicles || [];
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i];
        const cx = toScreenX(c.position.x), cy = toScreenY(c.position.z);
        const tr = qa?.getCarStatus(c);
        const isParked = c.driver !== 'traffic' || c.isDestroyed;
        const col = isParked ? '#64748b' : (Math.abs(c.speed || 0) >= 0.35 ? '#22c55e' : '#f59e0b');
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-c.rotationY);
        ctx.fillStyle = col;
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, -5.5);
        ctx.lineTo(3.8, 4.2);
        ctx.lineTo(-3.8, 4.2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        if (tr?.lastAnomaly) {
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, 8, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Pedestrians as state-colored dots
      const peds = this.game.pedestrians?.pedestrians || [];
      for (let i = 0; i < peds.length; i++) {
        const p = peds[i];
        const px = toScreenX(p.position.x), py = toScreenY(p.position.z);
        const tr = qa?.getPedStatus(p);
        let col = '#38bdf8';
        if (p.state === 'WAIT_CROSS' || p.state === 'WAIT_BUS') col = '#facc15';
        else if (p.state === 'PERFORM_GOAL' || p.state === 'CLUB_HANGOUT' || p.state === 'RIDING_BUS') col = '#c084fc';
        else if (p.state === 'FLEE' || p.state === 'BRAWL') col = '#fb923c';
        else if (p.state === 'COMBAT') col = '#ef4444';
        else if (p.state === 'DEAD' || p.state === 'RAGDOLL') col = '#64748b';

        ctx.fillStyle = col;
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(px, py, 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (tr?.lastAnomaly) {
          ctx.strokeStyle = '#ff00ff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, 6.5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Selected entity target reticle
      if (this.selectedEntity?.ref?.position) {
        const sx = toScreenX(this.selectedEntity.ref.position.x);
        const sy = toScreenY(this.selectedEntity.ref.position.z);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, 10, 0, Math.PI * 2);
        ctx.stroke();
      }
      this._updateDebugHUD();
    }

    // Live Player Position Arrow
    const playerPos = this.game.player?.position;
    if (playerPos) {
      const px = toScreenX(playerPos.x), py = toScreenY(playerPos.z);
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }
}
