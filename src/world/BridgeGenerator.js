import * as THREE from 'three';
import { GeoBuilder } from './GeoBuilder.js';
import { makeTextTexture } from './CityGenerator.js';
import {
  BRIDGE_X_MIN, BRIDGE_X_MAX, ROAD_HALF, SIDEWALK_W, CURB_H
} from './CityLayout.js';

/**
 * Builds the Ocean Bay Suspension Bridge connecting Los Santos (x = -368)
 * to Vice Island (x = -712) along z = 0, plus the toggleable DOT/LSPD
 * barricade gate that locks Vice Island until the initial mission is cleared.
 */
export class BridgeGenerator {
  constructor(scene, layout, colliders) {
    this.scene = scene;
    this.layout = layout;
    this.colliders = colliders;
    this.beaconSpots = [];
    this.hazardBulbs = [];
    this.barrierOpen = false;

    this.group = new THREE.Group();
    this.barrierGroup = new THREE.Group();
    this.scene.add(this.group);
    this.scene.add(this.barrierGroup);

    this.buildBridgeStructure();
    this.buildBarricadeGate();
    this.setBridgeOpen(layout.bridgeOpen);
  }

  buildBridgeStructure() {
    const g = new GeoBuilder();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.85,
      flatShading: true
    });

    const SEGMENTS = 28;
    const xStart = BRIDGE_X_MIN;
    const xEnd = BRIDGE_X_MAX;
    const dx = (xEnd - xStart) / SEGMENTS;
    const wRoad = ROAD_HALF;          // 8m
    const wSide = ROAD_HALF + SIDEWALK_W; // 11m

    const asphalt = 0x35383e;
    const concrete = 0xb9b4aa;
    const deckUnder = 0x565c64;
    const railCol = 0xcfd6de;
    const towerRed = 0xc0392b;
    const pierCol = 0x7d848c;
    const yellow = 0xf2c230;
    const white = 0xf2f2f2;

    // 1. Arched roadway, sidewalks, underside girders & lane markings
    for (let i = 0; i < SEGMENTS; i++) {
      const x0 = xStart + i * dx;
      const x1 = x0 + dx;
      const y0 = this.layout.getBridgeHeight(x0);
      const y1 = this.layout.getBridgeHeight(x1);
      const sy0 = y0 + CURB_H;
      const sy1 = y1 + CURB_H;

      // Roadway top quad
      g.quad([x0, y0, wRoad], [x1, y1, wRoad], [x1, y1, -wRoad], [x0, y0, -wRoad], asphalt);

      // Sidewalk strips (north & south)
      g.quad([x0, sy0, -wRoad], [x1, sy1, -wRoad], [x1, sy1, -wSide], [x0, sy0, -wSide], concrete);
      g.quad([x0, sy0, wSide], [x1, sy1, wSide], [x1, sy1, wRoad], [x0, sy0, wRoad], concrete);

      // Curb faces
      g.quad([x0, y0, -wRoad], [x1, y1, -wRoad], [x1, sy1, -wRoad], [x0, sy0, -wRoad], 0x99958c);
      g.quad([x0, sy0, wRoad], [x1, sy1, wRoad], [x1, y1, wRoad], [x0, y0, wRoad], 0x99958c);

      // Side girders / bridge fascia (down 1.8m)
      g.quad([x0, sy0 - 1.8, -wSide], [x1, sy1 - 1.8, -wSide], [x1, sy1, -wSide], [x0, sy0, -wSide], deckUnder);
      g.quad([x0, sy0, wSide], [x1, sy1, wSide], [x1, sy1 - 1.8, wSide], [x0, sy0 - 1.8, wSide], deckUnder);

      // Guardrails along outer edge (height 1.1m)
      g.quad([x0, sy0 + 0.1, -wSide], [x1, sy1 + 0.1, -wSide], [x1, sy1 + 1.05, -wSide], [x0, sy0 + 1.05, -wSide], railCol);
      g.quad([x0, sy0 + 1.05, wSide], [x1, sy1 + 1.05, wSide], [x1, sy1 + 0.1, wSide], [x0, sy0 + 0.1, wSide], railCol);

      // Yellow double center lines
      const ym0 = y0 + 0.02, ym1 = y1 + 0.02;
      g.quad([x0, ym0, -0.12], [x1, ym1, -0.12], [x1, ym1, -0.28], [x0, ym0, -0.28], yellow);
      g.quad([x0, ym0, 0.28], [x1, ym1, 0.28], [x1, ym1, 0.12], [x0, ym0, 0.12], yellow);

      // Dashed white lane dividers every other segment
      if (i % 2 === 0) {
        g.quad([x0 + 1.5, ym0, -3.7], [x1 - 1.5, ym1, -3.7], [x1 - 1.5, ym1, -3.9], [x0 + 1.5, ym0, -3.9], white);
        g.quad([x0 + 1.5, ym0, 3.9], [x1 - 1.5, ym1, 3.9], [x1 - 1.5, ym1, 3.7], [x0 + 1.5, ym0, 3.7], white);
      }
    }

    // Approach asphalt aprons cutting through outer grass/beach (y = 0.01)
    g.quad([-412, 0.01, wRoad], [-368, 0.01, wRoad], [-368, 0.01, -wRoad], [-412, 0.01, -wRoad], asphalt);
    g.quad([-712, 0.01, wRoad], [-668, 0.01, wRoad], [-668, 0.01, -wRoad], [-712, 0.01, -wRoad], asphalt);

    // Register bridge guardrail colliders so cars & players stay on the bridge deck
    this.colliders.addBox(xStart, -2, -wSide - 0.8, xEnd, 14, -wSide + 0.2, 'bridge_rail');
    this.colliders.addBox(xStart, -2, wSide - 0.2, xEnd, 14, wSide + 0.8, 'bridge_rail');

    // 2. Twin Suspension Towers at quarter-span positions
    const towerXs = [-626, -454];
    const towerH = 54;
    const colZ = wSide + 0.4;

    for (const tx of towerXs) {
      const deckY = this.layout.getBridgeHeight(tx);
      // Concrete foundation pier in the water
      g.box(tx, -3.0, 0, 8.5, 10.0, 27.0, pierCol);

      // Twin red steel pylons (north & south)
      g.box(tx, towerH / 2 - 2, -colZ, 2.8, towerH, 2.8, towerRed);
      g.box(tx, towerH / 2 - 2, colZ, 2.8, towerH, 2.8, towerRed);

      // Cross-bracing portals above the roadway
      g.box(tx, deckY + 13.5, 0, 2.0, 2.4, colZ * 2 - 1.5, towerRed);
      g.box(tx, towerH - 6.0, 0, 2.2, 3.0, colZ * 2 - 1.5, towerRed);

      // Register pylon colliders on the bridge edges
      this.colliders.addBox(tx - 1.5, 0, -colZ - 1.5, tx + 1.5, 20, -colZ + 1.5, 'bridge_tower');
      this.colliders.addBox(tx - 1.5, 0, colZ - 1.5, tx + 1.5, 20, colZ + 1.5, 'bridge_tower');

      // Aviation beacons at tower peaks
      this.beaconSpots.push({ x: tx, y: towerH - 1.5, z: -colZ, group: 900 });
      this.beaconSpots.push({ x: tx, y: towerH - 1.5, z: colZ, group: 901 });
    }

    // 3. Parabolic Suspension Cables & Vertical Hangers
    const cableY = (x) => {
      // Main span between the two towers (-626 .. -454)
      if (x >= towerXs[0] && x <= towerXs[1]) {
        const u = (x - (-540)) / 86; // -1..1
        return 14 + (towerH - 16) * (u * u);
      }
      // Side spans down to anchorages
      if (x < towerXs[0]) {
        const t = (x - xStart) / (towerXs[0] - xStart);
        return 3 + (towerH - 5) * (t * t);
      }
      const t = (xEnd - x) / (xEnd - towerXs[1]);
      return 3 + (towerH - 5) * (t * t);
    };

    const cableCol = 0xdfe6ee;
    for (const cz of [-colZ, colZ]) {
      for (let i = 0; i < SEGMENTS; i++) {
        const x0 = xStart + i * dx;
        const x1 = x0 + dx;
        const cy0 = cableY(x0);
        const cy1 = cableY(x1);
        const cxm = (x0 + x1) * 0.5;
        const cym = (cy0 + cy1) * 0.5;
        const len = Math.hypot(dx, cy1 - cy0);
        const ang = Math.atan2(cy1 - cy0, dx);
        g.geometry(new THREE.BoxGeometry(len + 0.3, 0.42, 0.42), cableCol, cxm, cym, cz, 0, 0, ang);

        // Vertical suspender cable every segment
        const deckY = this.layout.getBridgeHeight(x0);
        const hLen = cy0 - deckY;
        if (hLen > 1.5) {
          g.box(x0, deckY + hLen * 0.5, cz, 0.14, hLen, 0.14, 0x9aa3ad);
        }
      }
    }

    const mesh = new THREE.Mesh(g.build(), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  buildBarricadeGate() {
    // Positioned at the Los Santos entrance to the bridge (x = -371, z = 0)
    const bx = -371;
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xf39c12, roughness: 0.6 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf5f6fa, roughness: 0.6 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.8 });

    // Striped concrete Jersey barriers across the 4-lane roadway
    for (let z = -9.5; z <= 9.5; z += 3.8) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.35, 3.2), (Math.round(z) % 2 === 0) ? orangeMat : whiteMat);
      m.position.set(bx, 0.68, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.barrierGroup.add(m);
    }

    // Overhead warning gantry & "BRIDGE CLOSED" sign
    const postGeo = new THREE.BoxGeometry(0.45, 5.2, 0.45);
    for (const pz of [-10.5, 10.5]) {
      const post = new THREE.Mesh(postGeo, darkMat);
      post.position.set(bx, 2.6, pz);
      this.barrierGroup.add(post);
    }

    const signTex = makeTextTexture('BRIDGE CLOSED — STORM LOCKDOWN', {
      w: 1024, h: 160, bg: '#f1c40f', color: '#111111', border: '#111111', size: 52
    });
    const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.4 });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.1, 13.5), signMat);
    sign.position.set(bx, 4.6, 0);
    this.barrierGroup.add(sign);

    // Pulsing amber hazard beacons on top of the sign
    const bulbGeo = new THREE.SphereGeometry(0.32, 8, 6);
    for (const bz of [-5.8, 0, 5.8]) {
      const bMat = new THREE.MeshBasicMaterial({ color: 0xff9f1a });
      const bulb = new THREE.Mesh(bulbGeo, bMat);
      bulb.position.set(bx, 5.9, bz);
      this.barrierGroup.add(bulb);
      this.hazardBulbs.push(bulb);
    }
  }

  setBridgeOpen(open) {
    this.barrierOpen = !!open;
    this.barrierGroup.visible = !this.barrierOpen;
    this.colliders.removeByTag('bridge_barrier');
    if (!this.barrierOpen) {
      // Solid barrier across the bridge approach (x = -371, z in [-11.5, 11.5])
      this.colliders.addBox(-372.5, 0, -11.5, -369.5, 4.5, 11.5, 'bridge_barrier');
    }
  }

  update(time) {
    if (this.barrierOpen) return;
    const pulse = Math.sin(time * 6.0) > 0;
    for (let i = 0; i < this.hazardBulbs.length; i++) {
      this.hazardBulbs[i].material.color.setHex(pulse ? 0xff9f1a : 0x5a3200);
    }
  }
}
