import * as THREE from 'three';
import { CURB_H } from './CityLayout.js';
import { GeoBuilder } from './GeoBuilder.js';

/**
 * Single source of truth for story & player landmark coordinates.
 */
export const LAMAR_HOUSE = {
  bx: 7,
  bz: 7,
  x: 315.0,
  z: 294.5,
  drivewayX: 315.0,
  drivewayZ: 284.0,
  garageDoorX: 324.0,
  garageDoorZ: 289.5
};

export const PLAYER_HOUSE = {
  bx: 0,
  bz: 7,
  x: -315.0,
  z: 294.5,
  drivewayX: -306.0,
  drivewayZ: 284.0,
  garageDoorX: -306.0,
  garageDoorZ: 289.2,
  garageBayZ: 293.5
};

export const PAY_N_SPRAY = {
  bx: 1,
  bz: 3,
  x: -225.0,
  z: -21.6,
  doorZ: -15.6,
  bayX: -225.0,
  bayZ: -21.0
};

function makeSignTexture(text, opts = {}) {
  const w = opts.w || 512;
  const h = opts.h || 96;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = opts.bg || '#120c24';
  g.fillRect(0, 0, w, h);
  if (opts.border) {
    g.strokeStyle = opts.border;
    g.lineWidth = 6;
    g.strokeRect(4, 4, w - 8, h - 8);
  }
  g.fillStyle = opts.color || '#00ffff';
  g.font = `900 ${opts.size || 34}px Montserrat, Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Animated garage door with dynamic StaticColliders management.
 */
class AnimatedGarageDoor {
  constructor(scene, colliders, opts) {
    this.colliders = colliders;
    this.tag = `garage_door_${opts.id}`;
    this.cx = opts.cx;
    this.cz = opts.cz;
    this.baseY = opts.baseY;
    this.width = opts.width;
    this.height = opts.height;
    this.mode = opts.mode || 'tilt'; // 'tilt' (residential) | 'rollup' (Vice City Pay'n'Spray)
    this.facingZ = opts.facingZ ?? -1; // -1 = faces North (-Z), +1 = faces South (+Z)
    this.openRadius = opts.openRadius ?? 12.5;
    this.closeRadius = opts.closeRadius ?? 15.5;
    this.bayCenter = opts.bayCenter || { x: opts.cx, z: opts.cz - this.facingZ * 4.0 };
    this.bayHalfW = (opts.width * 0.55);
    this.bayHalfD = 4.6;

    this.openAmount = 0; // 0 = closed, 1 = open
    this.colliderActive = false;
    this.forceCloseTimer = 0;

    // Build segmented door mesh pivoted near the top header
    this.pivot = new THREE.Group();
    const hingeY = this.baseY + this.height;
    this.pivot.position.set(this.cx, hingeY, this.cz);
    scene.add(this.pivot);

    const doorGroup = new THREE.Group();
    const panelCount = 4;
    const panelH = this.height / panelCount;
    const panelMat = new THREE.MeshStandardMaterial({
      color: opts.color ?? 0xdcdde1,
      roughness: 0.45,
      metalness: opts.mode === 'rollup' ? 0.55 : 0.2
    });
    const ribMat = new THREE.MeshStandardMaterial({
      color: opts.ribColor ?? 0x7f8c8d,
      roughness: 0.5,
      metalness: 0.4
    });

    for (let i = 0; i < panelCount; i++) {
      const py = -panelH * (i + 0.5);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(this.width, panelH - 0.05, 0.14), panelMat);
      panel.position.set(0, py, 0);
      panel.castShadow = true;
      panel.receiveShadow = true;
      doorGroup.add(panel);

      // Horizontal seam / rib
      const rib = new THREE.Mesh(new THREE.BoxGeometry(this.width + 0.04, 0.06, 0.17), ribMat);
      rib.position.set(0, -panelH * (i + 1) + 0.03, 0);
      doorGroup.add(rib);
    }

    // Optional handle / bottom rubber seal
    const seal = new THREE.Mesh(new THREE.BoxGeometry(this.width, 0.08, 0.16), ribMat);
    seal.position.set(0, -this.height + 0.04, 0);
    doorGroup.add(seal);

    this.doorGroup = doorGroup;
    this.pivot.add(doorGroup);

    this.syncCollider();
  }

  syncCollider() {
    const shouldBlock = this.openAmount < 0.65;
    if (shouldBlock && !this.colliderActive) {
      this.colliders.addBox(
        this.cx - this.width / 2,
        this.baseY,
        this.cz - 0.25,
        this.cx + this.width / 2,
        this.baseY + this.height,
        this.cz + 0.25,
        this.tag
      );
      this.colliderActive = true;
    } else if (!shouldBlock && this.colliderActive) {
      this.colliders.removeByTag(this.tag);
      this.colliderActive = false;
    }
  }

  triggerSprayCycle(duration = 1.35) {
    this.forceCloseTimer = duration;
  }

  update(dt, playerPos) {
    if (this.forceCloseTimer > 0) {
      this.forceCloseTimer = Math.max(0, this.forceCloseTimer - dt);
    }

    let target = this.openAmount > 0.5 ? 1 : 0;
    if (this.forceCloseTimer > 0) {
      target = 0;
    } else if (playerPos) {
      const dist = Math.hypot(playerPos.x - this.cx, playerPos.z - this.cz);
      const insideBay =
        Math.abs(playerPos.x - this.bayCenter.x) < this.bayHalfW &&
        Math.abs(playerPos.z - this.bayCenter.z) < this.bayHalfD;

      if (dist < this.openRadius || insideBay) {
        target = 1;
      } else if (dist > this.closeRadius) {
        target = 0;
      }
    }

    const speed = this.mode === 'rollup' ? 2.6 : 2.1;
    if (this.openAmount < target) {
      this.openAmount = Math.min(target, this.openAmount + dt * speed);
    } else if (this.openAmount > target) {
      this.openAmount = Math.max(target, this.openAmount - dt * speed);
    }

    // Smooth ease
    const t = this.openAmount * this.openAmount * (3 - 2 * this.openAmount);
    if (this.mode === 'rollup') {
      // Vice City roll-up shutter: slides vertically up into the header box
      this.doorGroup.position.set(0, t * (this.height - 0.15), 0);
      this.doorGroup.scale.y = Math.max(0.08, 1 - t * 0.88);
      this.pivot.rotation.x = 0;
    } else {
      // Residential overhead tilt-up & tuck-in door
      this.pivot.rotation.x = this.facingZ * t * (Math.PI * 0.48);
      this.doorGroup.position.set(0, t * 0.15, -this.facingZ * t * 0.35);
    }

    this.syncCollider();
  }
}

/**
 * Builds and animates the 3 signature architectural landmarks:
 *  1. Lamar's House (Block [4, 5]) — distinct 2-story street-luxury villa + garage (no sign board)
 *  2. Main Character's House (Block [4, 7]) — modern white/terracotta villa + balcony + working garage (no sign board)
 *  3. Pay'n'Spray Auto Body (Block [1, 3]) — Vice City-style enclosed shop + roll-up garage door
 */
export class SpecialBuildings {
  constructor(scene, colliders, props, buildingMat, detailMat) {
    this.scene = scene;
    this.colliders = colliders;
    this.props = props;
    this.buildingMat = buildingMat;
    this.detailMat = detailMat;
    this.garages = [];
    this.payNSprayDoor = null;

    this.W = new GeoBuilder();
    this.D = new GeoBuilder();

    this.buildLamarHouse();
    this.buildPlayerHouse();
    this.buildPayNSpray();

    const wGeo = this.W.build();
    if (wGeo) {
      const m = new THREE.Mesh(wGeo, this.buildingMat);
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
    }
    const dGeo = this.D.build();
    if (dGeo) {
      const m = new THREE.Mesh(dGeo, this.detailMat);
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
    }
  }

  /** Helper to add a windowed building box + static collider */
  addWindowedBox(cx, cz, w, d, h, baseColor, baseY = CURB_H, opts = {}) {
    this.W.box(cx, baseY + h / 2, cz, w, h, d, baseColor, opts.windows || { u: 3, v: 3 });
    if (opts.collide !== false) {
      this.colliders.addBox(cx - w / 2, baseY, cz - d / 2, cx + w / 2, baseY + h, cz + d / 2);
    }
  }

  /** Helper to add a 4-sided hipped roof */
  addHipRoof(cx, baseY, cz, w, d, roofH, color) {
    const cone = new THREE.ConeGeometry(0.7071, 1, 4);
    cone.rotateY(Math.PI / 4);
    this.D.geometry(cone, color, cx, baseY + roofH / 2, cz, 0, 0, 0, w * 1.1, roofH, d * 1.1);
  }

  /** Helper to build an enclosed 3-wall garage bay + roof + interior light + animated door */
  buildEnclosedGarage(opts) {
    const { id, cx, cz, w, d, h, wallColor, roofColor, trimColor, facingZ, doorMode, doorColor, ribColor } = opts;
    const wallT = 0.35;
    const bayW = w - wallT * 2;
    const bayD = d - wallT;

    // Concrete floor slab
    this.D.box(cx, CURB_H + 0.03, cz, w + 0.2, 0.06, d + 0.2, 0x8b9098);

    // Side walls
    this.D.box(cx - w / 2 + wallT / 2, CURB_H + h / 2, cz, wallT, h, d, wallColor);
    this.colliders.addBox(cx - w / 2, CURB_H, cz - d / 2, cx - w / 2 + wallT, CURB_H + h, cz + d / 2);

    this.D.box(cx + w / 2 - wallT / 2, CURB_H + h / 2, cz, wallT, h, d, wallColor);
    this.colliders.addBox(cx + w / 2 - wallT, CURB_H, cz - d / 2, cx + w / 2, CURB_H + h, cz + d / 2);

    // Back wall (opposite facingZ)
    const backZ = cz - facingZ * (d / 2 - wallT / 2);
    this.D.box(cx, CURB_H + h / 2, backZ, w, h, wallT, wallColor);
    this.colliders.addBox(cx - w / 2, CURB_H, backZ - wallT / 2, cx + w / 2, CURB_H + h, backZ + wallT / 2);

    // Dark interior ceiling + warm overhead light strip
    this.D.box(cx, CURB_H + h - 0.15, cz, w + 0.3, 0.3, d + 0.3, roofColor);
    if (trimColor) {
      this.D.box(cx, CURB_H + h + 0.05, cz, w + 0.45, 0.14, d + 0.45, trimColor);
    }

    // Header lintel above garage door
    const doorH = h - 0.65;
    const frontZ = cz + facingZ * (d / 2 - 0.15);
    this.D.box(cx, CURB_H + doorH + 0.32, frontZ, w, 0.65, 0.35, wallColor);

    // Warm interior light bar
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
    const lightBar = new THREE.Mesh(new THREE.BoxGeometry(bayW * 0.55, 0.08, 0.35), lightMat);
    lightBar.position.set(cx, CURB_H + h - 0.33, cz);
    this.scene.add(lightBar);

    const door = new AnimatedGarageDoor(this.scene, this.colliders, {
      id,
      cx,
      cz: frontZ,
      baseY: CURB_H,
      width: bayW - 0.1,
      height: doorH,
      mode: doorMode,
      facingZ,
      color: doorColor,
      ribColor,
      bayCenter: { x: cx, z: cz },
      openRadius: opts.openRadius ?? 12.5,
      closeRadius: opts.closeRadius ?? 15.5
    });
    this.garages.push(door);
    return door;
  }

  // -------------------------------------------------------------------------
  // 1. LAMAR'S HOUSE — Block [7, 7] (SE corner), facing North (-Z) toward z = 270 road
  // -------------------------------------------------------------------------
  buildLamarHouse() {
    const ox = LAMAR_HOUSE.x - 45.0; // +270
    const oz = LAMAR_HOUSE.z - 114.5; // +180
    const houseX = 42.5 + ox;
    const houseZ = 115.0 + oz; // front wall at z = 290.0, porch at z = 288.4

    // Paved walkway & driveway apron from curb (z=278)
    this.D.box(44.5 + ox, CURB_H + 0.02, 103.5 + oz, 4.2, 0.04, 11.0, 0x9aa0a6); // front walkway
    this.D.box(LAMAR_HOUSE.garageDoorX, CURB_H + 0.02, 103.8 + oz, 7.2, 0.04, 11.6, 0x7f858d); // garage driveway

    // Two-tone distinct street-luxury villa (no sign board!)
    // Ground floor: rich charcoal-slate; Upper floor: warm sand/cream
    this.addWindowedBox(houseX, houseZ, 13.0, 10.0, 3.6, 0x363d44, CURB_H, { windows: { u: 3.2, v: 3.4 } });
    this.addWindowedBox(houseX, houseZ, 12.6, 9.6, 3.5, 0xe3d8c3, CURB_H + 3.6, { windows: { u: 3.2, v: 3.4 }, collide: false });

    // Emerald-green hipped roof & subtle fascia trim (Lamar's signature color without a sign)
    this.D.box(houseX, CURB_H + 7.15, houseZ, 13.4, 0.18, 10.4, 0x1e6b43);
    this.addHipRoof(houseX, CURB_H + 7.2, houseZ, 12.8, 9.8, 2.5, 0x1a5c39);

    // Front covered porch + columns (facing North -Z)
    this.D.box(houseX, CURB_H + 0.18, 109.1 + oz, 6.2, 0.36, 2.0, 0x525860); // porch deck
    this.D.box(houseX, CURB_H + 3.55, 109.1 + oz, 6.4, 0.25, 2.2, 0x1e6b43); // porch canopy
    this.D.box(houseX - 2.6, CURB_H + 1.85, 108.3 + oz, 0.32, 3.3, 0.32, 0xe3d8c3);
    this.D.box(houseX + 2.6, CURB_H + 1.85, 108.3 + oz, 0.32, 3.3, 0.32, 0xe3d8c3);
    // Front door
    this.D.box(houseX, CURB_H + 1.45, 109.95 + oz, 1.5, 2.4, 0.14, 0x2c1e16);

    // Warm porch sconces
    const sconceMat = new THREE.MeshBasicMaterial({ color: 0xffd27d });
    for (const sx of [houseX - 1.5, houseX + 1.5]) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.35, 0.14), sconceMat);
      s.position.set(sx, CURB_H + 2.3, 109.92 + oz);
      this.scene.add(s);
    }

    // Low perimeter garden hedge/wall on West & East edges
    this.D.box(29.0 + ox, CURB_H + 0.45, 109.0 + oz, 0.6, 0.9, 18.0, 0x2d5a36);
    this.D.box(61.0 + ox, CURB_H + 0.45, 109.0 + oz, 0.6, 0.9, 18.0, 0x2d5a36);

    // Attached East-wing garage with animated door
    this.buildEnclosedGarage({
      id: 'lamar',
      cx: LAMAR_HOUSE.garageDoorX,
      cz: 113.8 + oz,
      w: 7.2,
      d: 8.6,
      h: 3.8,
      wallColor: 0x363d44,
      roofColor: 0x1a5c39,
      trimColor: 0x2ecc71,
      facingZ: -1,
      doorMode: 'tilt',
      doorColor: 0x2f3640,
      ribColor: 0x1e6b43
    });
  }

  // -------------------------------------------------------------------------
  // 2. MAIN CHARACTER'S HOUSE — Block [0, 7] (SW corner), facing North (-Z) toward z = 270
  // -------------------------------------------------------------------------
  buildPlayerHouse() {
    const ox = PLAYER_HOUSE.x - 45.0; // -360
    const houseX = 42.0 + ox;
    const houseZ = 295.0;

    // Paved walkway & wide garage driveway from curb (z=278)
    this.D.box(42.0 + ox, CURB_H + 0.02, 283.5, 4.0, 0.04, 11.0, 0xd5d0c5);
    this.D.box(PLAYER_HOUSE.garageDoorX, CURB_H + 0.02, 283.6, 7.6, 0.04, 11.2, 0x9aa0a6);

    // Luxury 2-story white stucco villa (distinct from standard pastel boxes, NO sign board!)
    this.addWindowedBox(houseX, houseZ, 14.0, 10.0, 3.8, 0xf4f5f7, CURB_H, { windows: { u: 3.4, v: 3.6 } });
    this.addWindowedBox(houseX, houseZ, 13.6, 9.6, 3.6, 0xffffff, CURB_H + 3.8, { windows: { u: 3.4, v: 3.6 }, collide: false });

    // Terracotta / burnt-orange hipped roof & dark bronze fascia
    this.D.box(houseX, CURB_H + 7.45, houseZ, 14.4, 0.18, 10.4, 0x3d3530);
    this.addHipRoof(houseX, CURB_H + 7.5, houseZ, 13.8, 9.8, 2.7, 0xb84a32);

    // Grand double-height front porch + second-floor balcony with glass balustrade
    this.D.box(houseX, CURB_H + 0.18, 288.9, 7.4, 0.36, 2.4, 0xdcd6cb); // porch floor
    this.D.box(houseX, CURB_H + 3.82, 288.9, 7.6, 0.24, 2.5, 0xf0ede6); // 2F balcony slab
    this.D.box(houseX - 3.3, CURB_H + 1.9, 287.9, 0.36, 3.6, 0.36, 0xffffff);
    this.D.box(houseX + 3.3, CURB_H + 1.9, 287.9, 0.36, 3.6, 0.36, 0xffffff);

    // Translucent glass balcony railing
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x8be9fd,
      transparent: true,
      opacity: 0.38,
      roughness: 0.1,
      metalness: 0.2
    });
    const rail = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.95, 0.08), glassMat);
    rail.position.set(houseX, CURB_H + 4.42, 287.7);
    this.scene.add(rail);
    this.D.box(houseX, CURB_H + 4.92, 287.7, 7.5, 0.08, 0.12, 0x3d3530);

    // Double front door + warm porch sconces
    this.D.box(houseX, CURB_H + 1.5, 289.95, 1.9, 2.5, 0.15, 0x4a2e1f);
    const sconceMat = new THREE.MeshBasicMaterial({ color: 0xffe49e });
    for (const sx of [houseX - 1.6, houseX + 1.6]) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.38, 0.14), sconceMat);
      s.position.set(sx, CURB_H + 2.35, 289.92);
      this.scene.add(s);
    }

    // Palm trees flanking the villa front yard
    this.props.add('palm', 31.0 + ox, CURB_H, 284.0, 0.6, 1.05);
    this.props.add('palm', 59.8 + ox, CURB_H, 284.0, 2.4, 1.05);

    // Attached 2-car East-wing garage with animated overhead door
    this.buildEnclosedGarage({
      id: 'player_house',
      cx: PLAYER_HOUSE.garageDoorX,
      cz: PLAYER_HOUSE.garageBayZ,
      w: 7.6,
      d: 8.6,
      h: 4.0,
      wallColor: 0xf4f5f7,
      roofColor: 0xb84a32,
      trimColor: 0x3d3530,
      facingZ: -1,
      doorMode: 'tilt',
      doorColor: 0xe6e4de,
      ribColor: 0x8a7968,
      openRadius: 12.5,
      closeRadius: 15.5
    });
  }

  // -------------------------------------------------------------------------
  // 3. PAY 'N' SPRAY — Block [1, 3], facing South (+Z) onto z = 0 boulevard
  // -------------------------------------------------------------------------
  buildPayNSpray() {
    const cx = PAY_N_SPRAY.x;
    const cz = PAY_N_SPRAY.z;

    // Paved commercial apron from z = -8 road edge to the garage bay
    this.D.box(cx, CURB_H + 0.02, -12.0, 14.5, 0.04, 8.2, 0x555961);

    // Enclosed Vice City-style Auto Body building (facing +Z South)
    const door = this.buildEnclosedGarage({
      id: 'pay_n_spray',
      cx,
      cz,
      w: 12.8,
      d: 11.8,
      h: 5.0,
      wallColor: 0xe8dfd1,
      roofColor: 0x2c3e50,
      trimColor: 0x00e5ff,
      facingZ: 1,
      doorMode: 'rollup',
      doorColor: 0x95a5a6,
      ribColor: 0x5d6d7e,
      openRadius: 13.5,
      closeRadius: 16.5
    });
    this.payNSprayDoor = door;

    // Vice City horizontal neon coral/pink accent stripe around the facade
    const pinkMat = new THREE.MeshStandardMaterial({
      color: 0xff2a85,
      emissive: 0xff2a85,
      emissiveIntensity: 0.75,
      roughness: 0.3
    });
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(13.0, 0.24, 12.0), pinkMat);
    stripe.position.set(cx, CURB_H + 4.45, cz);
    this.scene.add(stripe);

    // Yellow/black floor guide lines leading into the spray bay
    this.D.box(cx - 3.2, CURB_H + 0.07, cz + 1.0, 0.25, 0.02, 10.5, 0xf1c40f);
    this.D.box(cx + 3.2, CURB_H + 0.07, cz + 1.0, 0.25, 0.02, 10.5, 0xf1c40f);

    // Iconic PAY 'N' SPRAY sign mounted on the South-facing facade above the roll-up door
    const signTex = makeSignTexture("PAY 'N' SPRAY", {
      bg: '#140b29',
      color: '#00ffff',
      border: '#ff2a85',
      w: 512,
      h: 96,
      size: 46
    });
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(8.2, 1.35),
      new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false })
    );
    sign.position.set(cx, CURB_H + 5.75, PAY_N_SPRAY.doorZ + 0.12);
    this.scene.add(sign);
  }

  triggerPayNSpray() {
    if (this.payNSprayDoor) {
      this.payNSprayDoor.triggerSprayCycle(1.35);
    }
  }

  update(dt, playerPos) {
    for (const garage of this.garages) {
      garage.update(dt, playerPos);
    }
  }
}
