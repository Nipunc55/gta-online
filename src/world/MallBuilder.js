import * as THREE from 'three';
import { CURB_H, MALL_BOUNDS, MALL_ESCALATORS, MALL_LANDINGS } from './CityLayout.js';

const STEP_COUNT = 26;

/**
 * Builds the 3-story Central Plaza Shopping Mall in Block [4, 4] with:
 * - 4 grand open entrances & exterior plaza
 * - 3 walkable stories + open central skylight atrium
 * - 12 distinct themed shops across 3 floors (with interactive counters)
 * - 4 animated rolling staircases (escalators) using InstancedMesh steps
 */
export class MallBuilder {
  constructor(cityGen) {
    this.cityGen = cityGen;
    this.scene = cityGen.scene;
    this.colliders = cityGen.colliders;
    this.escalatorTracks = [];
    this.stepInstanced = null;
    this._dummy = new THREE.Object3D();
    this._stepTime = 0;
  }

  build(block, inner, W, D) {
    const { cx, cz, x0, x1, z0, z1, atrX0, atrX1, atrZ0, atrZ1, floorH } = MALL_BOUNDS;

    // 1. Exterior landscaped plaza (palms & benches around the mall)
    this.buildPlaza(inner, D);

    // 2. Outer shell with 4 open grand entrances on 1F + glass curtain walls on 2F/3F
    this.buildExteriorShell(W, D);

    // 3. 3-Story interior floors, landings, atrium fountain & glass railings
    this.buildFloorsAndAtrium(W, D);

    // 4. Skylight roof & steel trusses over the central atrium
    this.buildSkylightRoof(D);

    // 5. 4 Animated Rolling Staircases (Escalators)
    this.buildEscalators(D);

    // 6. 12 Themed Shops across 3 stories + 3F Food Court seating
    this.buildAllShops(W, D);
  }

  addBoxCollider(minX, minY, minZ, maxX, maxY, maxZ, tag = 'building') {
    if (this.colliders) {
      this.colliders.addBox(minX, minY, minZ, maxX, maxY, maxZ, tag);
    }
  }

  buildPlaza(inner, D) {
    const { x0, x1, z0, z1, cx, cz } = MALL_BOUNDS;
    // Decorative stone plaza pavers around the mall
    D.box(cx, CURB_H + 0.015, cz, (x1 - x0) + 10, 0.03, (z1 - z0) + 10, 0xd8d2c6);
    // Corner palm trees & plaza benches
    const corners = [
      [x0 - 3, z0 - 3], [x1 + 3, z0 - 3],
      [x0 - 3, z1 + 3], [x1 + 3, z1 + 3]
    ];
    for (const [px, pz] of corners) {
      this.cityGen.props.add('palm', px, CURB_H, pz, 0, 1.05);
      D.box(px, CURB_H + 0.25, pz, 2.8, 0.5, 2.8, 0xa89f91);
    }
    this.cityGen.props.add('bench', cx - 9, CURB_H, z1 + 3.2, 0);
    this.cityGen.props.add('bench', cx + 9, CURB_H, z1 + 3.2, 0);
    this.cityGen.props.add('bench', cx - 9, CURB_H, z0 - 3.2, Math.PI);
    this.cityGen.props.add('bench', cx + 9, CURB_H, z0 - 3.2, Math.PI);
  }

  buildExteriorShell(W, D) {
    const { x0, x1, z0, z1, cx, cz, floorH } = MALL_BOUNDS;
    const totalH = floorH * 3;
    const wallT = 0.6;
    const facadeColor = 0xe8dfd1;
    const accentColor = 0x2c3e50;

    // --- 1F Walls with 4 wide open entrances ---
    const y1Min = CURB_H;
    const y1Mid = y1Min + floorH / 2;
    const y1Max = y1Min + floorH;

    // South wall (z = z1), open x in [40, 50]
    this.wallSegment(D, x0, 40, z1 - wallT / 2, z1 + wallT / 2, y1Min, y1Max, facadeColor);
    this.wallSegment(D, 50, x1, z1 - wallT / 2, z1 + wallT / 2, y1Min, y1Max, facadeColor);
    // North wall (z = z0), open x in [40, 50]
    this.wallSegment(D, x0, 40, z0 - wallT / 2, z0 + wallT / 2, y1Min, y1Max, facadeColor);
    this.wallSegment(D, 50, x1, z0 - wallT / 2, z0 + wallT / 2, y1Min, y1Max, facadeColor);
    // West wall (x = x0), open z in [41, 49]
    this.wallSegment(D, x0 - wallT / 2, x0 + wallT / 2, z0, 41, y1Min, y1Max, facadeColor);
    this.wallSegment(D, x0 - wallT / 2, x0 + wallT / 2, 49, z1, y1Min, y1Max, facadeColor);
    // East wall (x = x1), open z in [41, 49]
    this.wallSegment(D, x1 - wallT / 2, x1 + wallT / 2, z0, 41, y1Min, y1Max, facadeColor);
    this.wallSegment(D, x1 - wallT / 2, x1 + wallT / 2, 49, z1, y1Min, y1Max, facadeColor);

    // --- 2F & 3F Outer Curtain Walls (y: CURB_H + 5 -> CURB_H + 15) ---
    const yUpperMin = CURB_H + floorH;
    const yUpperMax = CURB_H + totalH;
    const upperH = floorH * 2;
    const upperMid = yUpperMin + upperH / 2;

    // North & South upper walls
    W.box(cx, upperMid, z0, x1 - x0, upperH, wallT, facadeColor, { windows: { u: 3.2, v: 3.5 } });
    this.addBoxCollider(x0, yUpperMin, z0 - wallT / 2, x1, yUpperMax, z0 + wallT / 2);

    W.box(cx, upperMid, z1, x1 - x0, upperH, wallT, facadeColor, { windows: { u: 3.2, v: 3.5 } });
    this.addBoxCollider(x0, yUpperMin, z1 - wallT / 2, x1, yUpperMax, z1 + wallT / 2);

    // West & East upper walls
    W.box(x0, upperMid, cz, wallT, upperH, z1 - z0, facadeColor, { windows: { u: 3.2, v: 3.5 } });
    this.addBoxCollider(x0 - wallT / 2, yUpperMin, z0, x0 + wallT / 2, yUpperMax, z1);

    W.box(x1, upperMid, cz, wallT, upperH, z1 - z0, facadeColor, { windows: { u: 3.2, v: 3.5 } });
    this.addBoxCollider(x1 - wallT / 2, yUpperMin, z0, x1 + wallT / 2, yUpperMax, z1);

    // --- Grand Entrance Canopies & Exterior Marquee Signs ---
    // South Main Entrance
    D.box(cx, CURB_H + 4.3, z1 + 1.8, 12, 0.35, 3.6, accentColor);
    this.cityGen.sign('CENTRAL PLAZA MALL', cx, CURB_H + 7.2, z1 + 0.45, 0, 22, 3.2, {
      bg: '#162032', color: '#f1c40f', border: '#f1c40f'
    });
    // North Entrance
    D.box(cx, CURB_H + 4.3, z0 - 1.8, 12, 0.35, 3.6, accentColor);
    this.cityGen.sign('CENTRAL PLAZA MALL', cx, CURB_H + 7.2, z0 - 0.45, Math.PI, 22, 3.2, {
      bg: '#162032', color: '#f1c40f', border: '#f1c40f'
    });
    // West Entrance
    D.box(x0 - 1.8, CURB_H + 4.3, cz, 3.6, 0.35, 10, accentColor);
    this.cityGen.sign('MALL ENTRANCE', x0 - 0.45, CURB_H + 6.8, cz, -Math.PI / 2, 16, 2.4, {
      bg: '#162032', color: '#2ecc71', border: '#2ecc71'
    });
    // East Entrance
    D.box(x1 + 1.8, CURB_H + 4.3, cz, 3.6, 0.35, 10, accentColor);
    this.cityGen.sign('MALL ENTRANCE', x1 + 0.45, CURB_H + 6.8, cz, Math.PI / 2, 16, 2.4, {
      bg: '#162032', color: '#2ecc71', border: '#2ecc71'
    });

    // Architectural corner pilasters
    for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
      D.box(px, CURB_H + totalH / 2, pz, 1.4, totalH + 0.6, 1.4, accentColor);
    }
  }

  wallSegment(D, minX, maxX, minZ, maxZ, minY, maxY, color) {
    const w = maxX - minX, d = maxZ - minZ, h = maxY - minY;
    D.box((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2, w, h, d, color);
    this.addBoxCollider(minX, minY, minZ, maxX, maxY, maxZ);
  }

  buildFloorsAndAtrium(W, D) {
    const { x0, x1, z0, z1, atrX0, atrX1, atrZ0, atrZ1, cx, cz, floorH } = MALL_BOUNDS;

    // 1F Polished Marble / Terrazzo Floor
    D.box(cx, CURB_H + 0.02, cz, x1 - x0 - 0.6, 0.04, z1 - z0 - 0.6, 0xf2ece1);
    D.box(cx, CURB_H + 0.045, cz, 26, 0.02, 26, 0xd8cfc0); // Central atrium medallion

    // Central Atrium Fountain at (45, 45)
    D.geometry(new THREE.CylinderGeometry(3.8, 4.1, 0.65, 18), 0xd4cdc0, cx, CURB_H + 0.33, cz);
    D.geometry(new THREE.CylinderGeometry(3.2, 3.2, 0.45, 18), 0x29b6f6, cx, CURB_H + 0.48, cz);
    D.geometry(new THREE.CylinderGeometry(0.7, 0.9, 1.6, 12), 0xe8e2d6, cx, CURB_H + 1.0, cz);
    D.geometry(new THREE.CylinderGeometry(1.6, 0.4, 0.3, 12), 0xe8e2d6, cx, CURB_H + 1.75, cz);
    this.addBoxCollider(cx - 3.9, CURB_H, cz - 3.9, cx + 3.9, CURB_H + 1.4, cz + 3.9, 'prop');

    // Atrium indoor palms & benches
    for (const [px, pz] of [[36, 34], [54, 34], [36, 56], [54, 56]]) {
      this.cityGen.props.add('palm', px, CURB_H, pz, 0, 0.85);
      D.box(px, CURB_H + 0.25, pz, 2.2, 0.5, 2.2, 0xb8afa0);
    }
    this.cityGen.props.add('bench', cx - 6.5, CURB_H, cz, Math.PI / 2);
    this.cityGen.props.add('bench', cx + 6.5, CURB_H, cz, -Math.PI / 2);

    // 2F & 3F Walkway Rings
    const slabMatColor = 0xe6dfd3;
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x8ad8f0,
      transparent: true,
      opacity: 0.32,
      roughness: 0.15,
      metalness: 0.2,
      side: THREE.DoubleSide
    });

    for (let floor = 1; floor <= 2; floor++) {
      const topY = CURB_H + floor * floorH;
      const slabMidY = topY - 0.15;

      // 4 perimeter walkway slabs around the central atrium
      // North wing
      this.floorSlab(D, x0 + 0.3, x1 - 0.3, z0 + 0.3, atrZ0, slabMidY, slabMatColor);
      // South wing
      this.floorSlab(D, x0 + 0.3, x1 - 0.3, atrZ1, z1 - 0.3, slabMidY, slabMatColor);
      // West wing
      this.floorSlab(D, x0 + 0.3, atrX0, atrZ0, atrZ1, slabMidY, slabMatColor);
      // East wing
      this.floorSlab(D, atrX1, x1 - 0.3, atrZ0, atrZ1, slabMidY, slabMatColor);

      // Atrium Glass Railings (1.1m tall) with openings at escalator landings
      const railY0 = topY;
      const railY1 = topY + 1.1;

      // North & South railings (continuous)
      this.railingSegment(D, glassMat, atrX0, atrX1, atrZ0, atrZ0 + 0.2, railY0, railY1);
      this.railingSegment(D, glassMat, atrX0, atrX1, atrZ1 - 0.2, atrZ1, railY0, railY1);

      if (floor === 1) {
        // 2F West railing: open at z in [35, 39] for West escalator landing
        this.railingSegment(D, glassMat, atrX0, atrX0 + 0.2, atrZ0, 35, railY0, railY1);
        this.railingSegment(D, glassMat, atrX0, atrX0 + 0.2, 39, atrZ1, railY0, railY1);
        // 2F East railing: open at z in [33, 37] for East escalator landing
        this.railingSegment(D, glassMat, atrX1 - 0.2, atrX1, atrZ0, 33, railY0, railY1);
        this.railingSegment(D, glassMat, atrX1 - 0.2, atrX1, 37, atrZ1, railY0, railY1);
      } else {
        // 3F West railing: continuous
        this.railingSegment(D, glassMat, atrX0, atrX0 + 0.2, atrZ0, atrZ1, railY0, railY1);
        // 3F East railing: open at z in [51, 55] for 3F East escalator landing
        this.railingSegment(D, glassMat, atrX1 - 0.2, atrX1, atrZ0, 51, railY0, railY1);
        this.railingSegment(D, glassMat, atrX1 - 0.2, atrX1, 55, atrZ1, railY0, railY1);
      }
    }

    // Escalator Landings
    for (const l of MALL_LANDINGS) {
      this.floorSlab(D, l.x0, l.x1, l.z0, l.z1, l.y - 0.15, 0xd8cfc0);
    }
  }

  floorSlab(D, minX, maxX, minZ, maxZ, midY, color) {
    const w = maxX - minX, d = maxZ - minZ;
    D.box((minX + maxX) / 2, midY, (minZ + maxZ) / 2, w, 0.3, d, color);
    this.addBoxCollider(minX, midY - 0.15, minZ, maxX, midY + 0.15, maxZ);
  }

  railingSegment(D, glassMat, minX, maxX, minZ, maxZ, minY, maxY) {
    const w = maxX - minX, d = maxZ - minZ, h = maxY - minY;
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    // Top metal handrail
    D.box(cx, maxY - 0.05, cz, Math.max(w, 0.14), 0.1, Math.max(d, 0.14), 0x455a64);
    // Glass panel
    const geo = new THREE.BoxGeometry(Math.max(w, 0.08), h - 0.1, Math.max(d, 0.08));
    const mesh = new THREE.Mesh(geo, glassMat);
    mesh.position.set(cx, minY + (h - 0.1) / 2, cz);
    this.scene.add(mesh);
    this.addBoxCollider(minX - 0.05, minY, minZ - 0.05, maxX + 0.05, maxY, maxZ + 0.05);
  }

  buildSkylightRoof(D) {
    const { x0, x1, z0, z1, atrX0, atrX1, atrZ0, atrZ1, cx, cz, floorH } = MALL_BOUNDS;
    const roofY = CURB_H + floorH * 3;
    const roofColor = 0x5c636e;

    // Solid roof perimeter around the central atrium skylight
    this.floorSlab(D, x0 - 0.4, x1 + 0.4, z0 - 0.4, atrZ0 + 2, roofY + 0.15, roofColor);
    this.floorSlab(D, x0 - 0.4, x1 + 0.4, atrZ1 - 2, z1 + 0.4, roofY + 0.15, roofColor);
    this.floorSlab(D, x0 - 0.4, atrX0 + 2, atrZ0 + 2, atrZ1 - 2, roofY + 0.15, roofColor);
    this.floorSlab(D, atrX1 - 2, x1 + 0.4, atrZ0 + 2, atrZ1 - 2, roofY + 0.15, roofColor);

    // Steel truss beams spanning the atrium skylight
    for (let z = atrZ0 + 6; z <= atrZ1 - 6; z += 7.5) {
      D.box(cx, roofY + 0.35, z, atrX1 - atrX0, 0.4, 0.35, 0x37474f);
    }
    for (let x = atrX0 + 6; x <= atrX1 - 6; x += 7.5) {
      D.box(x, roofY + 0.35, cz, 0.35, 0.4, atrZ1 - atrZ0, 0x37474f);
    }

    // Translucent glass skylight dome/panel
    const skyGlassMat = new THREE.MeshStandardMaterial({
      color: 0xb3e5fc,
      transparent: true,
      opacity: 0.28,
      roughness: 0.1,
      metalness: 0.15,
      side: THREE.DoubleSide
    });
    const glassMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(atrX1 - atrX0 - 3, atrZ1 - atrZ0 - 3),
      skyGlassMat
    );
    glassMesh.rotation.x = -Math.PI / 2;
    glassMesh.position.set(cx, roofY + 0.55, cz);
    this.scene.add(glassMesh);
  }

  buildEscalators(D) {
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x80deea,
      transparent: true,
      opacity: 0.35,
      roughness: 0.15,
      side: THREE.DoubleSide
    });

    // InstancedMesh for all animated rolling stair steps (4 escalators * 26 steps = 104 instances, 1 draw call)
    const stepGeo = new THREE.BoxGeometry(1.95, 0.18, 0.56);
    const stepMat = new THREE.MeshStandardMaterial({ color: 0x90a4ae, roughness: 0.55, metalness: 0.45 });
    const totalSteps = MALL_ESCALATORS.length * STEP_COUNT;
    this.stepInstanced = new THREE.InstancedMesh(stepGeo, stepMat, totalSteps);
    this.stepInstanced.castShadow = true;
    this.stepInstanced.receiveShadow = true;
    this.scene.add(this.stepInstanced);

    MALL_ESCALATORS.forEach((esc, idx) => {
      const midX = (esc.x0 + esc.x1) / 2;
      const dz = esc.zEnd - esc.zStart;
      const dy = esc.yEnd - esc.yStart;
      const len = Math.hypot(dz, dy);
      const slopeAngle = Math.atan2(dy, Math.abs(dz));
      const midZ = (esc.zStart + esc.zEnd) / 2;
      const midY = (esc.yStart + esc.yEnd) / 2;

      // Inclined steel stringer bed underneath the moving steps
      const bedGeo = new THREE.BoxGeometry(2.15, 0.35, len);
      const bedMat = new THREE.MeshStandardMaterial({ color: 0x263238, roughness: 0.7, metalness: 0.3 });
      const bed = new THREE.Mesh(bedGeo, bedMat);
      bed.position.set(midX, midY - 0.25, midZ);
      bed.rotation.x = esc.zEnd < esc.zStart ? slopeAngle : -slopeAngle;
      this.scene.add(bed);

      // Left & right glass balustrades + black rubber handrails
      for (const sideX of [esc.x0 - 0.06, esc.x1 + 0.06]) {
        const railGlass = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.95, len), glassMat);
        railGlass.position.set(sideX, midY + 0.45, midZ);
        railGlass.rotation.x = bed.rotation.x;
        this.scene.add(railGlass);

        const handrail = new THREE.Mesh(
          new THREE.BoxGeometry(0.14, 0.1, len + 0.4),
          new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4 })
        );
        handrail.position.set(sideX, midY + 0.95, midZ);
        handrail.rotation.x = bed.rotation.x;
        this.scene.add(handrail);
      }

      // Glowing green/amber direction arrow plate at entry
      const arrowColor = esc.yEnd > esc.yStart ? 0x2ecc71 : 0xf39c12;
      D.box(midX, esc.yStart + 0.04, esc.zStart, 1.4, 0.04, 0.6, arrowColor);

      this.escalatorTracks.push({
        esc,
        baseIndex: idx * STEP_COUNT,
        midX
      });
    });

    // Side balustrade colliders for West pair (x: 28.9 & 33.9) and East pair (x: 56.1 & 61.1)
    // Using stepped boxes so the player stays inside the escalator track
    this.addEscalatorSideColliders(28.85, 39, 53, CURB_H, CURB_H + 5.0);
    this.addEscalatorSideColliders(33.95, 39, 53, CURB_H, CURB_H + 5.0);
    this.addEscalatorSideColliders(56.05, 37, 51, CURB_H + 5.0, CURB_H + 10.0);
    this.addEscalatorSideColliders(61.15, 37, 51, CURB_H + 5.0, CURB_H + 10.0);

    // Initialize step matrices at t=0
    this.update(0);
  }

  addEscalatorSideColliders(x, minZ, maxZ, minY, maxY) {
    const segs = 4;
    const dz = (maxZ - minZ) / segs;
    for (let i = 0; i < segs; i++) {
      this.addBoxCollider(x - 0.12, minY, minZ + i * dz, x + 0.12, maxY + 1.1, minZ + (i + 1) * dz);
    }
  }

  update(dt) {
    if (!this.stepInstanced) return;
    this._stepTime += dt * 0.18;
    const dummy = this._dummy;

    for (const track of this.escalatorTracks) {
      const { esc, baseIndex, midX } = track;
      for (let i = 0; i < STEP_COUNT; i++) {
        // Phase cycles smoothly from 0 -> 1 along the escalator direction
        const t = ((i / STEP_COUNT) + this._stepTime) % 1;
        const z = esc.zStart + t * (esc.zEnd - esc.zStart);
        const y = esc.yStart + t * (esc.yEnd - esc.yStart);
        dummy.position.set(midX, y - 0.08, z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        this.stepInstanced.setMatrixAt(baseIndex + i, dummy.matrix);
      }
    }
    this.stepInstanced.instanceMatrix.needsUpdate = true;
  }

  buildAllShops(W, D) {
    const { floorH } = MALL_BOUNDS;
    const shops = [
      // --- FLOOR 1 (Fashion & Tech) ---
      {
        floor: 0, bay: 'nw', name: 'BINCO', sub: 'STREETWEAR',
        bg: '#d35400', fg: '#ffffff', wall: 0xf5e6d3, accent: 0xe67e22, props: 'clothing'
      },
      {
        floor: 0, bay: 'ne', name: 'iFRUIT STORE', sub: 'TECH & PHONES',
        bg: '#ecf0f1', fg: '#2c3e50', wall: 0xfafafa, accent: 0x3498db, props: 'tech'
      },
      {
        floor: 0, bay: 'sw', name: 'SUB URBAN', sub: 'SNEAKERS & SKATE',
        bg: '#00695c', fg: '#80cbc4', wall: 0xe0f2f1, accent: 0x00897b, props: 'shoes'
      },
      {
        floor: 0, bay: 'se', name: '24/7 MARKET', sub: 'SNACKS & DRINKS',
        bg: '#1b5e20', fg: '#ffeb3b', wall: 0xf1f8e9, accent: 0xe53935, props: 'market',
        interactive: { type: 'snack', cost: 10, heal: 35, label: '24/7 MARKET: PRESS [E] TO BUY SNACK & SODA ($10 • +35 HP)' }
      },

      // --- FLOOR 2 (Luxury, Audio & Gear) ---
      {
        floor: 1, bay: 'nw', name: 'PONSONBYS', sub: 'LUXURY SUITS',
        bg: '#1c1c1c', fg: '#f1c40f', wall: 0xede7dc, accent: 0xd4af37, props: 'luxury'
      },
      {
        floor: 1, bay: 'ne', name: 'AMMU-NATION', sub: 'MALL OUTLET',
        bg: '#111111', fg: '#e74c3c', wall: 0x424242, accent: 0xc0392b, props: 'ammu',
        interactive: { type: 'ammu', cost: 0, label: 'AMMU-NATION EXPRESS: AMMO & ARMOR REFILLED!' }
      },
      {
        floor: 1, bay: 'sw', name: 'VINYL & AUDIO', sub: 'RECORDS & DJ',
        bg: '#4a148c', fg: '#ea80fc', wall: 0xf3e5f5, accent: 0x8e24aa, props: 'music'
      },
      {
        floor: 1, bay: 'se', name: 'LS SPORTS', sub: 'FITNESS & GEAR',
        bg: '#0d47a1', fg: '#ffeb3b', wall: 0xe3f2fd, accent: 0x1976d2, props: 'sports'
      },

      // --- FLOOR 3 (Food Court, Coffee, Arcade & Cinema) ---
      {
        floor: 2, bay: 'nw', name: 'BURGER SHOT', sub: 'FOOD COURT',
        bg: '#b71c1c', fg: '#ffeb3b', wall: 0xfff8e1, accent: 0xe53935, props: 'burger',
        interactive: { type: 'burger', cost: 15, heal: 50, label: 'BURGER SHOT: PRESS [E] TO BUY BLEEDER BURGER ($15 • +50 HP)' }
      },
      {
        floor: 2, bay: 'ne', name: 'BEAN MACHINE', sub: 'ARTISAN COFFEE',
        bg: '#3e2723', fg: '#ffe0b2', wall: 0xefebe9, accent: 0x6d4c41, props: 'coffee',
        interactive: { type: 'coffee', cost: 8, heal: 20, label: 'BEAN MACHINE: PRESS [E] TO BUY ESPRESSO ($8 • +20 HP & STAMINA)' }
      },
      {
        floor: 2, bay: 'sw', name: 'PIXELATED', sub: 'RETRO ARCADE',
        bg: '#1a237e', fg: '#00e5ff', wall: 0x212121, accent: 0x00bcd4, props: 'arcade',
        interactive: { type: 'arcade', cost: 5, label: 'PIXELATED ARCADE: PRESS [E] TO PLAY RETRO GAME ($5)' }
      },
      {
        floor: 2, bay: 'se', name: 'VINEWOOD', sub: 'CINEMA',
        bg: '#880e4f', fg: '#ffd54f', wall: 0x2c1b22, accent: 0xc2185b, props: 'cinema'
      }
    ];

    this.cityGen.zones.mallShops = [];

    for (const s of shops) {
      const y0 = CURB_H + s.floor * floorH;
      const y1 = y0 + floorH;
      const isNorth = s.bay.startsWith('n');
      const isWest = s.bay.endsWith('w');

      const sx0 = isWest ? 16 : 58;
      const sx1 = isWest ? 32 : 74;
      const sz0 = isNorth ? 14.4 : 68.6;
      const sz1 = isNorth ? 21.4 : 75.6;
      const scx = (sx0 + sx1) / 2;
      const scz = (sz0 + sz1) / 2;
      const frontZ = isNorth ? sz1 : sz0;
      const signYaw = isNorth ? 0 : Math.PI;
      const signZ = isNorth ? frontZ + 0.28 : frontZ - 0.28;

      // Side partition walls
      this.wallSegment(D, sx0, sx0 + 0.3, sz0, sz1, y0, y1, s.wall);
      this.wallSegment(D, sx1 - 0.3, sx1, sz0, sz1, y0, y1, s.wall);

      // Front storefront piers leaving a 9m wide open entrance in the center
      this.wallSegment(D, sx0, sx0 + 3.5, frontZ - 0.2, frontZ + 0.2, y0, y1, s.accent);
      this.wallSegment(D, sx1 - 3.5, sx1, frontZ - 0.2, frontZ + 0.2, y0, y1, s.accent);
      // Header fascia above doorway
      D.box(scx, y0 + 4.15, frontZ, 9.0, 1.4, 0.45, s.accent);

      // Illuminated shop sign
      this.cityGen.sign(`${s.name} • ${s.sub}`, scx, y0 + 4.15, signZ, signYaw, 10.5, 1.25, {
        bg: s.bg, color: s.fg, border: s.fg
      });

      // Interior shop floor accent & counter
      D.box(scx, y0 + 0.03, scz, 15.2, 0.05, 6.4, s.wall);
      const counterZ = isNorth ? sz0 + 1.8 : sz1 - 1.8;
      D.box(scx, y0 + 0.55, counterZ, 5.2, 1.1, 1.1, s.accent);
      D.box(scx, y0 + 1.12, counterZ, 5.4, 0.08, 1.25, 0xffffff);
      this.addBoxCollider(scx - 2.6, y0, counterZ - 0.55, scx + 2.6, y0 + 1.2, counterZ + 0.55, 'prop');

      // Shop-specific interior props
      this.buildShopProps(D, s.props, scx, scz, y0, isNorth, s.accent);

      if (s.interactive) {
        this.cityGen.zones.mallShops.push({
          ...s.interactive,
          name: s.name,
          x: scx,
          y: y0,
          z: isNorth ? counterZ + 1.6 : counterZ - 1.6,
          radius: 3.4
        });
      }
    }

    // 3F Food Court Terrace Tables in North-Central Promenade
    const y3 = CURB_H + floorH * 2;
    for (const tx of [36, 42, 48, 54]) {
      D.geometry(new THREE.CylinderGeometry(0.9, 0.9, 0.08, 12), 0xffffff, tx, y3 + 0.85, 24.5);
      D.geometry(new THREE.CylinderGeometry(0.1, 0.1, 0.85, 8), 0x455a64, tx, y3 + 0.42, 24.5);
      this.addBoxCollider(tx - 0.9, y3, 23.6, tx + 0.9, y3 + 1.0, 25.4, 'prop');
    }
  }

  buildShopProps(D, type, cx, cz, y0, isNorth, accent) {
    const dir = isNorth ? 1 : -1;
    if (type === 'clothing' || type === 'luxury') {
      for (const dx of [-5.2, 5.2]) {
        D.box(cx + dx, y0 + 0.9, cz, 2.2, 1.8, 0.5, accent);
        D.box(cx + dx, y0 + 1.2, cz, 2.0, 0.8, 0.6, type === 'luxury' ? 0x2c3e50 : 0xe74c3c);
      }
    } else if (type === 'tech') {
      for (const dx of [-4.5, 4.5]) {
        D.box(cx + dx, y0 + 0.45, cz + dir * 0.4, 2.4, 0.9, 1.2, 0xffffff);
        D.box(cx + dx, y0 + 0.95, cz + dir * 0.4, 0.5, 0.06, 0.35, 0x29b6f6);
      }
    } else if (type === 'shoes' || type === 'sports') {
      for (const dx of [-5.0, 5.0]) {
        D.box(cx + dx, y0 + 0.75, cz, 1.8, 1.5, 1.0, 0x37474f);
        D.box(cx + dx, y0 + 1.55, cz, 0.8, 0.3, 0.5, accent);
      }
    } else if (type === 'market') {
      for (const dx of [-5.0, 5.0]) {
        D.box(cx + dx, y0 + 1.0, cz, 2.6, 2.0, 0.8, 0x689f38);
      }
    } else if (type === 'ammu') {
      D.box(cx, y0 + 1.8, cz - dir * 2.5, 8.0, 2.4, 0.3, 0x212121);
      D.box(cx, y0 + 1.8, cz - dir * 2.3, 6.0, 0.3, 0.1, 0xe74c3c);
    } else if (type === 'music') {
      for (const dx of [-5.0, 5.0]) {
        D.box(cx + dx, y0 + 1.1, cz, 1.4, 2.2, 1.4, 0x111111);
        D.box(cx + dx, y0 + 1.4, cz + dir * 0.72, 0.9, 0.9, 0.08, 0xea80fc);
      }
    } else if (type === 'arcade') {
      for (const dx of [-5.5, -3.8, 3.8, 5.5]) {
        D.box(cx + dx, y0 + 1.0, cz, 0.9, 2.0, 0.9, 0x1a237e);
        D.box(cx + dx, y0 + 1.35, cz + dir * 0.46, 0.7, 0.55, 0.08, 0x00e5ff);
      }
    } else if (type === 'cinema') {
      for (const dx of [-5.0, 5.0]) {
        D.box(cx + dx, y0 + 1.6, cz, 1.6, 2.2, 0.25, 0xffd54f);
        D.box(cx + dx, y0 + 1.6, cz + dir * 0.14, 1.2, 1.8, 0.08, 0xc2185b);
      }
    }
  }
}
