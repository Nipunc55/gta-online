import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CURB_H, SIDEWALK_W } from './CityLayout.js';

/**
 * Sakura Avenue / Little Tokyo Showcase District (Blocks [2,4] & [3,4], centered on x = -90, z = 8..82).
 *
 * Uses 6 Blender 4.4 modular storefront .glb archetypes instanced across ~32 perimeter lots
 * (12 draw calls total via shared VertexColor + 4x4 Bilingual Signage Atlas materials),
 * plus concrete utility poles, 3D catenary power lines, vintage lanterns & sidewalk micro-clutter.
 */

const ARCHETYPES = {
  cafe:      { url: '/models/env/shop_cafe.glb',      w: 11.6, d: 10.0, h: 7.8,  roof: 0x7a6d5e, roofType: 'flat',    color: 0xf2e6d0 },
  ramen:     { url: '/models/env/shop_ramen.glb',     w: 11.2, d: 10.0, h: 8.4,  roof: 0x4f5660, roofType: 'flat',    color: 0xe8dfd1 },
  machiya:   { url: '/models/env/shop_machiya.glb',   w: 10.8, d: 10.0, h: 8.65, roof: 0x333a44, roofType: 'pitched', color: 0xe3d6c2 },
  bakery:    { url: '/models/env/shop_bakery.glb',    w: 11.4, d: 10.0, h: 9.2,  roof: 0x626b75, roofType: 'flat',    color: 0xf5efe2 },
  izakaya:   { url: '/models/env/shop_izakaya.glb',   w: 11.6, d: 10.2, h: 10.4, roof: 0x3d4652, roofType: 'flat',    color: 0xe8d9be },
  apartment: { url: '/models/env/shop_apartment.glb', w: 11.8, d: 10.0, h: 10.8, roof: 0x8f99a6, roofType: 'flat',    color: 0xe4e7eb },
};

function makeSakuraSignAtlas() {
  if (typeof document === 'undefined') {
    return { map: null, emissiveMap: null };
  }
  const size = 2048;
  const cell = size / 4; // 512x512 per cell

  const mc = document.createElement('canvas');
  mc.width = size; mc.height = size;
  const mg = mc.getContext('2d');

  const ec = document.createElement('canvas');
  ec.width = size; ec.height = size;
  const eg = ec.getContext('2d');

  mg.fillStyle = '#222830';
  mg.fillRect(0, 0, size, size);
  eg.fillStyle = '#000000';
  eg.fillRect(0, 0, size, size);

  // Blender UV row (0=bottom..3=top) maps to canvas Y = (3 - row) * cell (when tex.flipY = false)
  const cellRect = (col, row) => ({ x: col * cell, y: (3 - row) * cell, s: cell });

  const drawWoodPlanks = (g, x, y, s, base, grain) => {
    g.fillStyle = base;
    g.fillRect(x, y, s, s);
    g.fillStyle = grain;
    for (let py = y; py < y + s; py += 42) {
      g.fillRect(x, py, s, 4);
    }
  };

  // (0,3) Komorebi Cafe Wood Fascia Sign
  {
    const { x, y, s } = cellRect(0, 3);
    drawWoodPlanks(mg, x, y, s, '#7a5230', '#5a3a1e');
    mg.strokeStyle = '#c89b6e';
    mg.lineWidth = 8;
    mg.strokeRect(x + 18, y + 18, s - 36, s - 36);

    mg.fillStyle = '#fff5e6';
    mg.textAlign = 'center';
    mg.textBaseline = 'middle';
    mg.font = '700 34px "Yu Gothic", "Meiryo", sans-serif';
    mg.fillText('カフェ', x + s * 0.45, y + s * 0.28);
    mg.font = '900 66px "Yu Gothic", "Meiryo", sans-serif';
    mg.fillText('こもれび', x + s * 0.45, y + s * 0.52);
    mg.fillStyle = '#f3d6ad';
    mg.font = '700 28px Montserrat, Arial, sans-serif';
    mg.fillText('COFFEE & CAKE', x + s * 0.50, y + s * 0.76);

    // Coffee cup emblem
    mg.fillStyle = '#fff5e6';
    mg.beginPath();
    mg.arc(x + s * 0.84, y + s * 0.48, 28, 0, Math.PI);
    mg.fill();
    mg.fillRect(x + s * 0.79, y + s * 0.54, 44, 7);

    // Subtle warm sign glow at night
    eg.fillStyle = '#5c3c1c';
    eg.fillRect(x + 24, y + 24, s - 48, s - 48);
    eg.fillStyle = '#ffdca8';
    eg.textAlign = 'center';
    eg.textBaseline = 'middle';
    eg.font = '900 66px "Yu Gothic", "Meiryo", sans-serif';
    eg.fillText('こもれび', x + s * 0.45, y + s * 0.52);
  }

  // (0,2) Warm Lit Cafe Glass Interior + OPEN Plaque
  {
    const { x, y, s } = cellRect(0, 2);
    const grad = mg.createLinearGradient(x, y, x, y + s);
    grad.addColorStop(0, '#4f6270');
    grad.addColorStop(0.45, '#8c6943');
    grad.addColorStop(1, '#5e4026');
    mg.fillStyle = grad;
    mg.fillRect(x, y, s, s);
    // Warm hanging pendant lamps inside
    for (const px of [0.28, 0.72]) {
      mg.fillStyle = '#fff3c4';
      mg.beginPath();
      mg.arc(x + s * px, y + s * 0.25, 22, 0, Math.PI * 2);
      mg.fill();
      eg.fillStyle = '#ffe599';
      eg.beginPath();
      eg.arc(x + s * px, y + s * 0.25, 30, 0, Math.PI * 2);
      eg.fill();
    }
    // Warm interior ambient glow at night
    eg.fillStyle = 'rgba(255, 196, 112, 0.58)';
    eg.fillRect(x + 16, y + 16, s - 32, s - 32);
    // OPEN hanging plaque
    mg.fillStyle = '#1d242b';
    mg.fillRect(x + s * 0.34, y + s * 0.55, s * 0.32, s * 0.16);
    mg.strokeStyle = '#fbbf24';
    mg.lineWidth = 4;
    mg.strokeRect(x + s * 0.34, y + s * 0.55, s * 0.32, s * 0.16);
    mg.fillStyle = '#fef3c7';
    mg.font = '900 32px Montserrat, Arial, sans-serif';
    mg.textAlign = 'center';
    mg.textBaseline = 'middle';
    mg.fillText('OPEN', x + s * 0.5, y + s * 0.63);
  }

  // (1,3) Ramen Horizontal Signboard (Cream + bold black lettering + red stamp)
  {
    const { x, y, s } = cellRect(1, 3);
    mg.fillStyle = '#f8f4ea';
    mg.fillRect(x, y, s, s);
    mg.strokeStyle = '#1b1f24';
    mg.lineWidth = 14;
    mg.strokeRect(x + 16, y + 16, s - 32, s - 32);

    mg.fillStyle = '#c8281e';
    mg.fillRect(x + 36, y + 48, 72, 72);
    mg.fillStyle = '#ffffff';
    mg.font = '900 38px "Yu Gothic", sans-serif';
    mg.textAlign = 'center';
    mg.textBaseline = 'middle';
    mg.fillText('麺', x + 72, y + 86);

    mg.fillStyle = '#14171c';
    mg.font = '900 94px "Yu Gothic", "Meiryo", sans-serif';
    mg.fillText('らーめん', x + s * 0.56, y + s * 0.44);
    mg.fillStyle = '#b91c1c';
    mg.font = '900 36px Montserrat, Arial, sans-serif';
    mg.fillText('ICHIBAN RAMEN', x + s * 0.52, y + s * 0.78);

    eg.fillStyle = '#fff0d4';
    eg.fillRect(x + 22, y + 22, s - 44, s - 44);
    eg.fillStyle = '#241812';
    eg.font = '900 94px "Yu Gothic", "Meiryo", sans-serif';
    eg.textAlign = 'center';
    eg.textBaseline = 'middle';
    eg.fillText('らーめん', x + s * 0.56, y + s * 0.44);
  }

  // (1,2) Vertical Red Blade Sign (らーめん)
  {
    const { x, y, s } = cellRect(1, 2);
    mg.fillStyle = '#b92218';
    mg.fillRect(x, y, s, s);
    mg.strokeStyle = '#fef2f2';
    mg.lineWidth = 10;
    mg.strokeRect(x + 22, y + 18, s - 44, s - 36);
    mg.fillStyle = '#fff9f2';
    mg.textAlign = 'center';
    mg.textBaseline = 'middle';
    mg.font = '900 84px "Yu Gothic", "Meiryo", sans-serif';
    ['ら', 'ー', 'め', 'ん'].forEach((ch, idx) => {
      mg.fillText(ch, x + s * 0.5, y + 92 + idx * 106);
    });

    eg.fillStyle = '#e0422d';
    eg.fillRect(x + 26, y + 22, s - 52, s - 44);
    eg.fillStyle = '#fff7ed';
    eg.textAlign = 'center';
    eg.textBaseline = 'middle';
    eg.font = '900 84px "Yu Gothic", "Meiryo", sans-serif';
    ['ら', 'ー', 'め', 'ん'].forEach((ch, idx) => {
      eg.fillText(ch, x + s * 0.5, y + 92 + idx * 106);
    });
  }

  // (1,1) Noren Doorway Curtain + Warm Lit Interior
  {
    const { x, y, s } = cellRect(1, 1);
    mg.fillStyle = '#47301e';
    mg.fillRect(x, y, s, s);
    eg.fillStyle = 'rgba(255, 198, 108, 0.62)';
    eg.fillRect(x + 12, y + s * 0.45, s - 24, s * 0.50);
    // 3 navy/indigo noren panels across top half
    for (let k = 0; k < 3; k++) {
      const nx = x + 16 + k * 164;
      mg.fillStyle = '#1e3a5f';
      mg.fillRect(nx, y + 12, 152, s * 0.48);
      mg.fillStyle = '#f8fafc';
      mg.font = '900 48px "Yu Gothic", sans-serif';
      mg.textAlign = 'center';
      mg.textBaseline = 'middle';
      mg.fillText(['粋', '桜', '味'][k], nx + 76, y + s * 0.25);
    }
  }

  // (2,3) Sakura Tea & Sweets Signboard
  {
    const { x, y, s } = cellRect(2, 3);
    drawWoodPlanks(mg, x, y, s, '#3f2a1d', '#2b1b11');
    mg.strokeStyle = '#e6c28b';
    mg.lineWidth = 8;
    mg.strokeRect(x + 18, y + 18, s - 36, s - 36);
    mg.fillStyle = '#fff3e0';
    mg.textAlign = 'center';
    mg.textBaseline = 'middle';
    mg.font = '900 72px "Yu Gothic", "Meiryo", sans-serif';
    mg.fillText('さくら茶屋', x + s * 0.5, y + s * 0.42);
    mg.fillStyle = '#f9a8d4';
    mg.font = '800 32px Montserrat, Arial, sans-serif';
    mg.fillText('TEA & SWEETS', x + s * 0.5, y + s * 0.74);

    eg.fillStyle = '#4f331c';
    eg.fillRect(x + 24, y + 24, s - 48, s - 48);
    eg.fillStyle = '#fde68a';
    eg.font = '900 72px "Yu Gothic", "Meiryo", sans-serif';
    eg.textAlign = 'center';
    eg.textBaseline = 'middle';
    eg.fillText('さくら茶屋', x + s * 0.5, y + s * 0.42);
  }

  // (2,2) Shoji Lattice Warm Paper Window
  {
    const { x, y, s } = cellRect(2, 2);
    mg.fillStyle = '#eadfc9';
    mg.fillRect(x, y, s, s);
    mg.strokeStyle = '#5c3d26';
    mg.lineWidth = 10;
    for (let k = 1; k < 4; k++) {
      mg.beginPath();
      mg.moveTo(x + (s * k) / 4, y); mg.lineTo(x + (s * k) / 4, y + s);
      mg.moveTo(x, y + (s * k) / 4); mg.lineTo(x + s, y + (s * k) / 4);
      mg.stroke();
    }
    eg.fillStyle = '#ffcf78';
    eg.fillRect(x + 10, y + 10, s - 20, s - 20);
  }

  // (3,3) Komorebi Bakery & Cafe Sign + Display
  {
    const { x, y, s } = cellRect(3, 3);
    mg.fillStyle = '#1f4d3a';
    mg.fillRect(x, y, s, s);
    mg.strokeStyle = '#f3ebd8';
    mg.lineWidth = 10;
    mg.strokeRect(x + 18, y + 18, s - 36, s - 36);
    mg.fillStyle = '#fff9ed';
    mg.textAlign = 'center';
    mg.textBaseline = 'middle';
    mg.font = '900 74px "Yu Gothic", "Meiryo", sans-serif';
    mg.fillText('ベーカリー', x + s * 0.5, y + s * 0.42);
    mg.fillStyle = '#fde68a';
    mg.font = '800 32px Montserrat, Arial, sans-serif';
    mg.fillText('ARTISAN BAKERY', x + s * 0.5, y + s * 0.74);

    eg.fillStyle = '#365c48';
    eg.fillRect(x + 24, y + 24, s - 48, s - 48);
    eg.fillStyle = '#fef3c7';
    eg.font = '900 74px "Yu Gothic", "Meiryo", sans-serif';
    eg.textAlign = 'center';
    eg.textBaseline = 'middle';
    eg.fillText('ベーカリー', x + s * 0.5, y + s * 0.42);
  }

  // (3,2) Glowing Red Chochin Lantern Texture
  {
    const { x, y, s } = cellRect(3, 2);
    const lg = mg.createLinearGradient(x, y, x, y + s);
    lg.addColorStop(0, '#c82418');
    lg.addColorStop(0.5, '#ff5938');
    lg.addColorStop(1, '#b81d13');
    mg.fillStyle = lg;
    mg.fillRect(x, y, s, s);
    mg.strokeStyle = 'rgba(45, 10, 8, 0.55)';
    mg.lineWidth = 6;
    for (let py = y + 48; py < y + s; py += 56) {
      mg.beginPath(); mg.moveTo(x, py); mg.lineTo(x + s, py); mg.stroke();
    }
    mg.fillStyle = '#1f0b09';
    mg.font = '900 112px "Yu Gothic", sans-serif';
    mg.textAlign = 'center';
    mg.textBaseline = 'middle';
    mg.fillText('酒', x + s * 0.5, y + s * 0.52);

    eg.fillStyle = '#ff5028';
    eg.fillRect(x, y, s, s);
    eg.fillStyle = '#290b08';
    eg.font = '900 112px "Yu Gothic", sans-serif';
    eg.textAlign = 'center';
    eg.textBaseline = 'middle';
    eg.fillText('酒', x + s * 0.5, y + s * 0.52);
  }

  // (3,1) Vertical Cobalt-Blue Street Association Blade Sign (桜並木通り商店会)
  {
    const { x, y, s } = cellRect(3, 1);
    mg.fillStyle = '#1e4a7a';
    mg.fillRect(x, y, s, s);
    mg.fillStyle = '#f8fafc';
    mg.fillRect(x + 36, y + 24, s - 72, s - 48);
    // Pink cherry blossom badge at top
    mg.fillStyle = '#f472b6';
    mg.beginPath();
    mg.arc(x + s * 0.5, y + 72, 26, 0, Math.PI * 2);
    mg.fill();
    mg.fillStyle = '#142d4c';
    mg.font = '900 44px "Yu Gothic", "Meiryo", sans-serif';
    mg.textAlign = 'center';
    mg.textBaseline = 'middle';
    ['桜', '並', '木', '通', 'り', '会'].forEach((ch, idx) => {
      mg.fillText(ch, x + s * 0.5, y + 132 + idx * 58);
    });

    eg.fillStyle = '#e0f2fe';
    eg.fillRect(x + 42, y + 28, s - 84, s - 56);
    eg.fillStyle = '#0f172a';
    eg.font = '900 44px "Yu Gothic", "Meiryo", sans-serif';
    eg.textAlign = 'center';
    eg.textBaseline = 'middle';
    ['桜', '並', '木', '通', 'り', '会'].forEach((ch, idx) => {
      eg.fillText(ch, x + s * 0.5, y + 132 + idx * 58);
    });
  }

  // (0,1) Izakaya & Grill Signboard
  {
    const { x, y, s } = cellRect(0, 1);
    drawWoodPlanks(mg, x, y, s, '#422616', '#2b160c');
    mg.strokeStyle = '#f59e0b';
    mg.lineWidth = 8;
    mg.strokeRect(x + 18, y + 18, s - 36, s - 36);
    mg.fillStyle = '#fef3c7';
    mg.textAlign = 'center';
    mg.textBaseline = 'middle';
    mg.font = '900 70px "Yu Gothic", "Meiryo", sans-serif';
    mg.fillText('居酒屋 さくら', x + s * 0.5, y + s * 0.42);
    mg.fillStyle = '#fb923c';
    mg.font = '800 32px Montserrat, Arial, sans-serif';
    mg.fillText('IZAKAYA & GRILL', x + s * 0.5, y + s * 0.74);

    eg.fillStyle = '#5c3114';
    eg.fillRect(x + 22, y + 22, s - 44, s - 44);
    eg.fillStyle = '#fde68a';
    eg.font = '900 70px "Yu Gothic", "Meiryo", sans-serif';
    eg.textAlign = 'center';
    eg.textBaseline = 'middle';
    eg.fillText('居酒屋 さくら', x + s * 0.5, y + s * 0.42);
  }

  // (2,1) Books & Mart Fascia Sign
  {
    const { x, y, s } = cellRect(2, 1);
    mg.fillStyle = '#1c3b61';
    mg.fillRect(x, y, s, s);
    mg.fillStyle = '#38bdf8';
    mg.fillRect(x, y + s - 28, s, 28);
    mg.fillStyle = '#ffffff';
    mg.textAlign = 'center';
    mg.textBaseline = 'middle';
    mg.font = '900 64px "Yu Gothic", "Meiryo", sans-serif';
    mg.fillText('ブック＆マート', x + s * 0.5, y + s * 0.42);
    mg.fillStyle = '#bae6fd';
    mg.font = '800 30px Montserrat, Arial, sans-serif';
    mg.fillText('SAKURA BOOKS & MART', x + s * 0.5, y + s * 0.72);

    eg.fillStyle = '#1e4e7a';
    eg.fillRect(x + 16, y + 16, s - 32, s - 48);
    eg.fillStyle = '#e0f2fe';
    eg.font = '900 64px "Yu Gothic", "Meiryo", sans-serif';
    eg.textAlign = 'center';
    eg.textBaseline = 'middle';
    eg.fillText('ブック＆マート', x + s * 0.5, y + s * 0.42);
  }

  // (2,0) Bright Mart Interior Glass
  {
    const { x, y, s } = cellRect(2, 0);
    mg.fillStyle = '#7ea6bf';
    mg.fillRect(x, y, s, s);
    mg.fillStyle = '#d8edf7';
    mg.fillRect(x + 28, y + 28, s - 56, s * 0.35);
    eg.fillStyle = '#cbe7f7';
    eg.fillRect(x + 18, y + 18, s - 36, s - 36);
  }

  // (0,0) & (1,0) & (3,0) Apartment upper windows (warm lit vs cozy dark)
  for (const [col, lit] of [[0, true], [1, false], [3, true]]) {
    const { x, y, s } = cellRect(col, 0);
    mg.fillStyle = lit ? '#404b59' : '#263240';
    mg.fillRect(x, y, s, s);
    if (lit) {
      mg.fillStyle = '#ffd584';
      mg.fillRect(x + 24, y + 24, s - 48, s - 48);
      eg.fillStyle = '#ffc966';
      eg.fillRect(x + 24, y + 24, s - 48, s - 48);
    }
  }

  const map = new THREE.CanvasTexture(mc);
  map.flipY = false; // glTF UVs use v=0 at top of texture
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(ec);
  emissiveMap.flipY = false;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;

  return { map, emissiveMap };
}

export class SakuraDistrict {
  constructor(scene, colliders, props) {
    this.scene = scene;
    this.colliders = colliders;
    this.props = props;
    this.placements = []; // { type, x, y, z, rotY }
    this.proxyGroup = new THREE.Group();
    this.scene.add(this.proxyGroup);

    const { map, emissiveMap } = makeSakuraSignAtlas();
    this.bodyMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.04
    });
    this.signMat = new THREE.MeshStandardMaterial({
      map,
      emissiveMap,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.14,
      roughness: 0.45,
      metalness: 0.04
    });

    this._proxyMat = new THREE.MeshStandardMaterial({ vertexColors: false, color: 0xe6dcc8, roughness: 0.85 });
    this.instancedMeshes = [];
  }

  updateNightLights(nightFactor = 0) {
    const nf = Math.max(0, Math.min(1, nightFactor));
    if (this.signMat) {
      this.signMat.emissiveIntensity = 0.14 + nf * 1.05;
    }
  }

  _placeShop(type, cx, cz, rotY, colliders, recordFeature) {
    const arch = ARCHETYPES[type];
    if (!arch) return;
    this.placements.push({ type, x: cx, y: CURB_H, z: cz, rotY });

    const faceZ = Math.abs(Math.cos(rotY)) > 0.5;
    const worldW = faceZ ? arch.w : arch.d;
    const worldD = faceZ ? arch.d : arch.w;
    colliders.addBox(
      cx - worldW * 0.5, 0, cz - worldD * 0.5,
      cx + worldW * 0.5, CURB_H + arch.h, cz + worldD * 0.5,
      'building'
    );
    if (recordFeature) {
      recordFeature({
        kind: 'building',
        cx, cz,
        w: worldW, d: worldD, h: arch.h,
        color: arch.color,
        roof: arch.roof,
        roofType: arch.roofType
      });
    }

    // Lightweight placeholder box until async .glb load completes (~15ms)
    const proxy = new THREE.Mesh(
      new THREE.BoxGeometry(worldW * 0.96, arch.h, worldD * 0.96),
      this._proxyMat
    );
    proxy.position.set(cx, CURB_H + arch.h * 0.5, cz);
    proxy.castShadow = true;
    proxy.receiveShadow = true;
    this.proxyGroup.add(proxy);
  }

  /**
   * Populate Block [2,4] (west of x=-90) and Block [3,4] (east of x=-90) synchronously
   * with colliders, map features, and inner courtyard trees.
   */
  registerBlock(block, r, colliders, recordFeature, props) {
    const isWestBlock = block.bx === 2;
    const zSlots = [18.2, 31.6, 45.0, 58.4, 71.8];
    const xCols = [block.cx - 14.0, block.cx, block.cx + 14.0];

    if (isWestBlock) {
      // Hero Avenue West Face (facing +X onto x = -90)
      const heroW = ['cafe', 'ramen', 'machiya', 'bakery', 'izakaya'];
      zSlots.forEach((z, idx) => this._placeShop(heroW[idx], r.x1 - 5.0, z, Math.PI / 2, colliders, recordFeature));
      // Outer West Face (facing -X onto x = -180)
      const outerW = ['apartment', 'izakaya', 'cafe', 'machiya', 'bakery'];
      zSlots.forEach((z, idx) => this._placeShop(outerW[idx], r.x0 + 5.0, z, -Math.PI / 2, colliders, recordFeature));
      // North & South Faces
      const northW = ['machiya', 'bakery', 'ramen'];
      const southW = ['cafe', 'apartment', 'izakaya'];
      xCols.forEach((x, idx) => this._placeShop(northW[idx], x, r.z0 + 5.0, Math.PI, colliders, recordFeature));
      xCols.forEach((x, idx) => this._placeShop(southW[idx], x, r.z1 - 5.0, 0, colliders, recordFeature));
    } else {
      // Hero Avenue East Face (facing -X onto x = -90)
      const heroE = ['ramen', 'cafe', 'apartment', 'machiya', 'bakery'];
      zSlots.forEach((z, idx) => this._placeShop(heroE[idx], r.x0 + 5.0, z, -Math.PI / 2, colliders, recordFeature));
      // Outer East Face (facing +X onto x = 0, visible right from player spawn!)
      const outerE = ['bakery', 'ramen', 'cafe', 'izakaya', 'apartment'];
      zSlots.forEach((z, idx) => this._placeShop(outerE[idx], r.x1 - 5.0, z, Math.PI / 2, colliders, recordFeature));
      // North & South Faces
      const northE = ['izakaya', 'cafe', 'machiya'];
      const southE = ['ramen', 'bakery', 'apartment'];
      xCols.forEach((x, idx) => this._placeShop(northE[idx], x, r.z0 + 5.0, Math.PI, colliders, recordFeature));
      xCols.forEach((x, idx) => this._placeShop(southE[idx], x, r.z1 - 5.0, 0, colliders, recordFeature));
    }

    // Serene inner courtyard trees & timber cafe benches inside each Sakura block
    const cx = block.cx, cz = block.cz;
    for (const [ox, oz, sc] of [[-12, -10, 1.05], [12, -11, 0.95], [-10, 12, 1.0], [11, 10, 1.1]]) {
      props.add('tree', cx + ox, CURB_H, cz + oz, (ox + oz) * 0.5, sc);
    }
    props.add('cafeBench', cx - 4, CURB_H, cz, 0);
    props.add('cafeBench', cx + 4, CURB_H, cz, Math.PI);
  }

  /**
   * Place concrete utility poles, vintage street lamps, leafy curb trees, regulatory signs,
   * sidewalk micro-clutter (A-frame boards, potted plants, cafe benches), and 3D power lines.
   */
  buildStreetDressing(props) {
    // Sakura Avenue (x = -90, z = 8..82)
    const xWestCurb = -98.75; // sidewalk edge on West side (-101..-98)
    const xEastCurb = -81.25; // sidewalk edge on East side (-82..-79)

    const poleZs = [18, 36, 54, 72];
    for (const pz of poleZs) {
      // rotY = 0 on West curb, PI on East curb so cross-arms span X and wires run clean along Z
      props.add('utilityPole', xWestCurb, CURB_H, pz, 0, 1.0);
      props.add('utilityPole', xEastCurb, CURB_H, pz, Math.PI, 1.0);
    }

    // Vintage wrought-iron street lanterns between utility poles (facing road)
    for (const lz of [27, 45, 63]) {
      props.add('vintageLamp', xWestCurb, CURB_H, lz, -Math.PI / 2, 1.0);
      props.add('vintageLamp', xEastCurb, CURB_H, lz, Math.PI / 2, 1.0);
    }

    // Leafy street trees spaced cleanly between poles/lamps
    for (const tz of [13.5, 40.5, 67.5]) {
      props.add('streetTree', -98.9, CURB_H, tz, tz * 0.7, 1.0);
      props.add('streetTree', -81.1, CURB_H, tz + 4.5, tz * 1.1, 1.0);
    }

    // Circular "No Parking" signs facing road
    props.add('streetSign', xWestCurb, CURB_H, 22.0, -Math.PI / 2, 1.0);
    props.add('streetSign', xWestCurb, CURB_H, 58.5, -Math.PI / 2, 1.0);
    props.add('streetSign', xEastCurb, CURB_H, 68.5, Math.PI / 2, 1.0);

    // Sidewalk micro-clutter hugging shopfronts (keeps pedestrian walk line at -99.5 / -80.5 clear!)
    const xWestShop = -100.85;
    const xEastShop = -79.15;
    for (const az of [17.2, 30.2, 57.5]) {
      props.add('aframeSign', xWestShop, CURB_H, az, -Math.PI / 2 + 0.15, 1.0);
    }
    for (const az of [20.5, 33.2, 69.5]) {
      props.add('aframeSign', xEastShop, CURB_H, az, Math.PI / 2 - 0.12, 1.0);
    }
    for (const pz of [19.8, 33.0, 44.5, 55.5, 70.2]) {
      props.add('pottedPlant', xWestShop, CURB_H, pz, 0.3, 1.0);
      props.add('pottedPlant', xEastShop, CURB_H, pz - 1.2, 1.9, 1.0);
    }
    props.add('cafeBench', xWestShop - 0.1, CURB_H, 23.0, -Math.PI / 2, 1.0);
    props.add('cafeBench', xEastShop + 0.1, CURB_H, 35.6, Math.PI / 2, 1.0);

    // Also sprinkle cozy shopfront micro-props along East face of Block [3,4] (x = -11.5 facing player spawn!)
    for (const sz of [19.5, 32.8, 46.5, 60.0]) {
      props.add('aframeSign', -10.8, CURB_H, sz, -Math.PI / 2 + 0.1, 1.0);
      props.add('pottedPlant', -10.8, CURB_H, sz + 2.4, 0.5, 1.0);
    }
    props.add('cafeBench', -10.85, CURB_H, 42.5, -Math.PI / 2, 1.0);

    // Build 1-draw-call 3D catenary overhead power lines connecting all Sakura utility poles
    this.buildPowerLines(xWestCurb, xEastCurb, poleZs);
  }

  buildPowerLines(xW, xE, poleZs) {
    const pos = [];
    const nor = [];

    // Emit a thin 3-sided prism tube along a catenary curve between p0 and p1
    const addWireSpan = (p0, p1, sag = 0.55, radius = 0.022, segs = 8) => {
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        pts.push(new THREE.Vector3(
          p0.x + (p1.x - p0.x) * t,
          p0.y + (p1.y - p0.y) * t - 4 * sag * t * (1 - t),
          p0.z + (p1.z - p0.z) * t
        ));
      }
      const nSides = 3;
      const up = new THREE.Vector3(0, 1, 0);
      const tangent = new THREE.Vector3();
      const sideA = new THREE.Vector3();
      const sideB = new THREE.Vector3();
      const rings = [];
      for (let i = 0; i <= segs; i++) {
        if (i < segs) tangent.subVectors(pts[i + 1], pts[i]).normalize();
        else tangent.subVectors(pts[i], pts[i - 1]).normalize();
        if (Math.abs(tangent.y) > 0.95) sideA.set(1, 0, 0);
        else sideA.crossVectors(tangent, up).normalize();
        sideB.crossVectors(sideA, tangent).normalize();
        const ring = [];
        for (let k = 0; k < nSides; k++) {
          const ang = (k / nSides) * Math.PI * 2;
          const vx = pts[i].x + (Math.cos(ang) * sideA.x + Math.sin(ang) * sideB.x) * radius;
          const vy = pts[i].y + (Math.cos(ang) * sideA.y + Math.sin(ang) * sideB.y) * radius;
          const vz = pts[i].z + (Math.cos(ang) * sideA.z + Math.sin(ang) * sideB.z) * radius;
          ring.push([vx, vy, vz, Math.cos(ang) * sideA.x + Math.sin(ang) * sideB.x, Math.cos(ang) * sideA.y + Math.sin(ang) * sideB.y, Math.cos(ang) * sideA.z + Math.sin(ang) * sideB.z]);
        }
        rings.push(ring);
      }
      for (let i = 0; i < segs; i++) {
        const r0 = rings[i], r1 = rings[i + 1];
        for (let k = 0; k < nSides; k++) {
          const kn = (k + 1) % nSides;
          const a = r0[k], b = r0[kn], c = r1[kn], d = r1[k];
          for (const v of [a, b, c, a, c, d]) {
            pos.push(v[0], v[1], v[2]);
            nor.push(v[3], v[4], v[5]);
          }
        }
      }
    };

    const yTop = CURB_H + 8.88;
    const yMid = CURB_H + 8.08;
    const yTel = CURB_H + 6.90;

    // Longitudinal pole-to-pole cables on both curbs
    for (const px of [xW, xE]) {
      for (let i = 0; i < poleZs.length - 1; i++) {
        const z0 = poleZs[i], z1 = poleZs[i + 1];
        for (const ox of [-0.78, 0.0, 0.78]) {
          addWireSpan(new THREE.Vector3(px + ox, yTop, z0), new THREE.Vector3(px + ox, yTop, z1), 0.58, 0.022);
          addWireSpan(new THREE.Vector3(px + ox, yMid, z0), new THREE.Vector3(px + ox, yMid, z1), 0.50, 0.020);
        }
        // Lower thick telecom bundle
        addWireSpan(new THREE.Vector3(px, yTel, z0), new THREE.Vector3(px, yTel, z1), 0.42, 0.028);
      }
    }

    // Cross-street feeder spans across Sakura Avenue sky
    for (const pz of [18, 54, 72]) {
      addWireSpan(new THREE.Vector3(xW + 0.78, yTop, pz), new THREE.Vector3(xE - 0.78, yTop, pz), 0.85, 0.022);
      addWireSpan(new THREE.Vector3(xW + 0.78, yMid, pz), new THREE.Vector3(xE - 0.78, yMid, pz), 0.72, 0.020);
    }
    // Service drops from poles to storefront facades
    for (const pz of [18, 36, 54, 72]) {
      addWireSpan(new THREE.Vector3(xW - 0.5, yMid, pz), new THREE.Vector3(-101.6, CURB_H + 5.5, pz + 1.5), 0.25, 0.016, 5);
      addWireSpan(new THREE.Vector3(xE + 0.5, yMid, pz), new THREE.Vector3(-78.4, CURB_H + 5.5, pz - 1.5), 0.25, 0.016, 5);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.computeBoundingSphere();

    const wireMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.75 });
    const mesh = new THREE.Mesh(geo, wireMat);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    this.scene.add(mesh);
  }

  /**
   * Async-load all 6 Blender .glb archetypes and instantiate each submesh as a single InstancedMesh
   * across all placed storefront transforms (~12 draw calls total).
   */
  loadAndBuildInstanced() {
    if (typeof window === 'undefined' || !this.placements.length) return;
    const loader = new GLTFLoader();

    const byType = {};
    for (const p of this.placements) {
      if (!byType[p.type]) byType[p.type] = [];
      byType[p.type].push(p);
    }

    const entries = Object.entries(byType);
    let remaining = entries.length;
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3(1, 1, 1);

    for (const [type, list] of entries) {
      const arch = ARCHETYPES[type];
      loader.load(
        arch.url,
        (gltf) => {
          gltf.scene.updateMatrixWorld(true);
          gltf.scene.traverse((child) => {
            if (!child.isMesh || !child.geometry) return;
            const geo = child.geometry.clone();
            geo.applyMatrix4(child.matrixWorld);
            geo.computeBoundingSphere();
            const matName = child.material?.name || child.name || '';
            const isSign = matName.includes('Signage');
            const mat = isSign ? this.signMat : this.bodyMat;

            const inst = new THREE.InstancedMesh(geo, mat, list.length);
            list.forEach((it, idx) => {
              q.setFromAxisAngle(up, it.rotY);
              pos.set(it.x, it.y, it.z);
              m4.compose(pos, q, scl);
              inst.setMatrixAt(idx, m4);
            });
            inst.castShadow = !isSign;
            inst.receiveShadow = true;
            inst.instanceMatrix.needsUpdate = true;
            inst.computeBoundingSphere();
            this.scene.add(inst);
            this.instancedMeshes.push(inst);
          });

          remaining--;
          if (remaining <= 0 && this.proxyGroup) {
            this.scene.remove(this.proxyGroup);
            this.proxyGroup.traverse((o) => {
              if (o.isMesh && o.geometry) o.geometry.dispose();
            });
            this._proxyMat.dispose();
            this.proxyGroup = null;
          }
        },
        undefined,
        (err) => {
          console.warn(`[SakuraDistrict] Failed to load ${arch.url}:`, err);
        }
      );
    }
  }
}
