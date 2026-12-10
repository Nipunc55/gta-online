import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GeoBuilder } from './GeoBuilder.js';
import {
  RAIL_BRIDGE_Z,
  RAIL_BRIDGE_HALF_W,
  RAIL_BRIDGE_X0,
  RAIL_BRIDGE_X1,
  WORLD_BOUNDS
} from './CityLayout.js';
import { clamp, wrapAngle, yawFromDir } from '../core/MathUtils.js';

/**
 * TrainSystem.js
 * Go Loco Railroad — Heavy Inter-Island Freight Train System:
 * - 1-Draw-Call closed-loop double-track ballasted railway + single wide Bay Steel Pratt Truss Bridge (z = -52)
 * - 3-car articulated Blender .glb consist:
 *     1. Go Loco Diesel Locomotive (/models/vehicles/train_locomotive.glb)
 *     2. 40ft Intermodal Container Flatcar (/models/vehicles/train_flatcar_container.glb)
 *     3. DOT-111 Fuel Tanker Car (/models/vehicles/train_tanker.glb)
 * - Unstoppable Juggernaut vehicle/pedestrian collisions (flings cars clear with zero train slowdown)
 * - Rideable moving flatcars, catwalks & roofs via CityLayout.dynamicHeightProviders
 * - [F] Hijackable Locomotive Cab ([W]/[S] throttle/reverse, [Space] emergency brake, [E] 5-chime horn, [H] headlight)
 * - 3-hit RPG-7 Derailment with jackknife fireball wreck & $15,000 collectible cargo cash crates
 */

const CAR_SPECS = [
  {
    id: 'locomotive',
    name: 'GO LOCO FREIGHT LOCOMOTIVE',
    glbUrl: '/models/vehicles/train_locomotive.glb',
    halfW: 1.56,
    halfL: 8.35,
    height: 4.48,
    bogieOffset: 4.65,
    wheelR: 0.52,
    offsetFromLead: 0.0,
    tintHex: null,
    fallbackColor: 0xeab308,
    decks: [
      { minZ: -8.15, maxZ: -6.15, y: 1.58 },
      { minZ: -6.15, maxZ: -4.40, y: 2.95 },
      { minZ: -4.40, maxZ: 7.00, y: 4.35 },
      { minZ: 7.00, maxZ: 7.95, y: 1.58 }
    ]
  },
  {
    id: 'flatcar',
    name: 'INTERMODAL CONTAINER FLATCAR',
    glbUrl: '/models/vehicles/train_flatcar_container.glb',
    halfW: 1.52,
    halfL: 7.55,
    height: 3.85,
    bogieOffset: 4.92,
    wheelR: 0.44,
    offsetFromLead: 16.30,
    tintHex: 0x127896,
    fallbackColor: 0x127896,
    decks: [
      { minZ: -7.15, maxZ: -6.05, y: 1.25 },
      { minZ: -6.05, maxZ: 6.05, y: 3.86 },
      { minZ: 6.05, maxZ: 7.15, y: 1.25 }
    ]
  },
  {
    id: 'tanker',
    name: 'DOT-111 PETROLEUM TANKER',
    glbUrl: '/models/vehicles/train_tanker.glb',
    halfW: 1.52,
    halfL: 7.15,
    height: 4.05,
    bogieOffset: 4.65,
    wheelR: 0.44,
    offsetFromLead: 31.45,
    tintHex: 0xfacc15,
    fallbackColor: 0xe2e8f0,
    decks: [
      { minZ: -6.75, maxZ: -5.35, y: 1.18 },
      { minZ: -5.35, maxZ: 5.35, y: 3.96 },
      { minZ: 5.35, maxZ: 6.75, y: 1.18 }
    ]
  }
];

const _sampleF = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, isBridge: false };
const _sampleR = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, isBridge: false };
const _smokePos = new THREE.Vector3();
const _sparkPos = new THREE.Vector3();
const _explosionPos = new THREE.Vector3();
const _knockDir = { x: 0, z: 0 };

function tintPaintZoneGeometry(baseGeo, tintHex) {
  const geo = baseGeo.clone();
  if (tintHex === null || tintHex === undefined) return geo;
  const colAttr = geo.attributes.color;
  if (!colAttr) return geo;

  const targetColor = new THREE.Color(tintHex);
  const count = colAttr.count;
  for (let i = 0; i < count; i++) {
    const r = colAttr.getX(i);
    const g = colAttr.getY(i);
    const b = colAttr.getZ(i);
    if (r > 0.50 && g > 0.25 && b < 0.12) {
      const shade = r < 0.88 ? 0.78 : 1.0;
      colAttr.setXYZ(i, targetColor.r * shade, targetColor.g * shade, targetColor.b * shade);
    }
  }
  colAttr.needsUpdate = true;
  return geo;
}

export class TrainSystem {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.layout = game.layout;
    this.colliders = game.colliders;
    this.audio = game.audio;

    this.loader = new GLTFLoader();
    this.sharedMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.24,
      flatShading: true
    });

    // Track & Bridge 1-draw-call mesh
    this.trackMesh = this.buildTrackAndBridges();

    // Consist state
    this.state = 'RUNNING'; // 'RUNNING' | 'DERAILED'
    this.driver = 'ai';     // 'ai' | 'player'
    this.aiCruiseSpeed = 18.0;
    this.aiResumeTimer = 0;
    this.speed = 18.0;
    // Start along South Los Santos coastal mainline near (60, 394.5)
    this.leadDistance = this._findNearestRailDistance(60, 394.5);
    this.maxHealth = 450;
    this.health = this.maxHealth;

    this.headlightsOn = false;
    this._lastAutoNight = null;
    this._exhaustTimer = 0;
    this._bridgeHornCooldown = 0;
    this._hornCooldown = 0;

    // Derailment & Loot state
    this.derailAnimTimer = 0;
    this.respawnTimer = 0;
    this.lootCrates = [];
    this.toastMessage = '';
    this.toastTimer = 0;

    // Build 3-car consist with instant procedural fallbacks + stream GLBs
    this.cars = CAR_SPECS.map((spec, idx) => this._createCarContainer(spec, idx));
    this._attachLocomotiveHeadlights(this.cars[0]);
    this._loadTrainAssets();

    // Player-drivable locomotive adapter compatible with main.js / Speedometer / CameraController
    this.locoAdapter = this._createLocoAdapter();

    // Register dynamic rideable deck provider
    this._deckProvider = (x, z, currentY) => this.getPlayerDeckHeight(x, z, currentY);
    this.layout.dynamicHeightProviders.push(this._deckProvider);

    // Position consist immediately for frame 0
    this.updateConsistTransforms(0);
  }

  _findNearestRailDistance(tx, tz) {
    const samples = this.layout.railSamples;
    if (!samples || samples.length === 0) return 0;
    let bestIdx = 0;
    let bestD2 = Infinity;
    for (let i = 0; i < samples.length; i += 2) {
      const dx = samples[i].x - tx;
      const dz = samples[i].z - tz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    return (bestIdx / samples.length) * this.layout.railTotalLength;
  }

  _showToast(msg, duration = 4.0) {
    this.toastMessage = msg;
    this.toastTimer = duration;
  }

  // ---------------------------------------------------------------------------
  // 1. 1-Draw-Call Double-Track Railway & Single Bay Steel Pratt Truss Bridge
  // ---------------------------------------------------------------------------
  buildTrackAndBridges() {
    const samples = this.layout.railSamples;
    if (!samples || samples.length < 4) return null;

    const g = new GeoBuilder();
    const ballastCol = 0x3b3f46;
    const tieCol = 0x5c3d24;
    const railCol = 0xb8c2cc;
    const deckCol = 0x475569;
    const pierCol = 0x7d848c;
    const trussCol = 0x334155;
    const trussAccent = 0x991b1b;

    const n = samples.length;
    const step = 4; // 4m track segments -> single fast merged mesh

    for (let i = 0; i < n; i += step) {
      const a = samples[i];
      const b = samples[(i + step) % n];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.1) continue;

      const fx = dx / segLen;
      const fz = dz / segLen;
      const rx = -fz;
      const rz = fx;

      const isBridgeSeg = a.isBridge || b.isBridge;
      const ya = a.y;
      const yb = b.y;

      if (!isBridgeSeg) {
        // Crushed granite ballast trapezoid (y = 0.06 to yRail - 0.10)
        const yb0 = 0.06;
        const ytA = ya - 0.10;
        const ytB = yb - 0.10;
        const hwBot = 2.15;
        const hwTop = 1.60;
        g.quad(
          [a.x + rx * hwTop, ytA, a.z + rz * hwTop],
          [b.x + rx * hwTop, ytB, b.z + rz * hwTop],
          [b.x - rx * hwTop, ytB, b.z - rz * hwTop],
          [a.x - rx * hwTop, ytA, a.z - rz * hwTop],
          ballastCol
        );
        g.quad(
          [a.x + rx * hwBot, yb0, a.z + rz * hwBot],
          [b.x + rx * hwBot, yb0, b.z + rz * hwBot],
          [b.x + rx * hwTop, ytB, b.z + rz * hwTop],
          [a.x + rx * hwTop, ytA, a.z + rz * hwTop],
          0x2f3339
        );
        g.quad(
          [a.x - rx * hwTop, ytA, a.z - rz * hwTop],
          [b.x - rx * hwTop, ytB, b.z - rz * hwTop],
          [b.x - rx * hwBot, yb0, b.z - rz * hwBot],
          [a.x - rx * hwBot, yb0, a.z - rz * hwBot],
          0x2f3339
        );
      }

      // Twin polished steel rails (at +/- 0.75m lateral offset)
      for (const side of [-0.75, 0.75]) {
        const ox = rx * side;
        const oz = rz * side;
        const rw = 0.085;
        g.quad(
          [a.x + ox + rx * rw, ya, a.z + oz + rz * rw],
          [b.x + ox + rx * rw, yb, b.z + oz + rz * rw],
          [b.x + ox - rx * rw, yb, b.z + oz - rz * rw],
          [a.x + ox - rx * rw, ya, a.z + oz - rz * rw],
          railCol
        );
        g.quad(
          [a.x + ox + rx * rw, ya - 0.07, a.z + oz + rz * rw],
          [b.x + ox + rx * rw, yb - 0.07, b.z + oz + rz * rw],
          [b.x + ox + rx * rw, yb, b.z + oz + rz * rw],
          [a.x + ox + rx * rw, ya, a.z + oz + rz * rw],
          0x475569
        );
      }
    }

    // Oriented timber crossties along every 2m sample (clean on curves & bulbs!)
    const tieGeo = new THREE.BoxGeometry(2.46, 0.08, 0.24);
    for (let i = 0; i < n; i += 2) {
      const s = samples[i];
      g.geometry(tieGeo, tieCol, s.x, s.y - 0.07, s.z, s.pitch, s.yaw, 0);
    }
    tieGeo.dispose();

    // Single Wide Double-Track Bay Steel Pratt Truss Bridge (z = -52, x in [-655, -433])
    // Carries both Eastbound (z = -54.5) and Westbound (z = -49.5) tracks on one unified deck
    const bz = RAIL_BRIDGE_Z;
    const span = RAIL_BRIDGE_X1 - RAIL_BRIDGE_X0; // 222m
    const bayCount = 12;
    const bayLen = span / bayCount; // 18.5m
    const trussH = 6.4;
    const trussHalfW = RAIL_BRIDGE_HALF_W; // 5.3m -> 10.6m total width

    // Register solid outer guardrails so players on bridge don't step into water
    this.colliders.addBox(RAIL_BRIDGE_X0, -2, bz - trussHalfW - 0.55, RAIL_BRIDGE_X1, 14, bz - trussHalfW + 0.15, 'rail_bridge');
    this.colliders.addBox(RAIL_BRIDGE_X0, -2, bz + trussHalfW - 0.15, RAIL_BRIDGE_X1, 14, bz + trussHalfW + 0.55, 'rail_bridge');

    // Unified arched double-track bridge deck plate + side girders
    const deckSegs = 24;
    const deckDx = span / deckSegs;
    for (let k = 0; k < deckSegs; k++) {
      const x0 = RAIL_BRIDGE_X0 + k * deckDx;
      const x1 = x0 + deckDx;
      const y0 = this.layout.getRailBridgeDeckHeight(x0) + 0.08;
      const y1 = this.layout.getRailBridgeDeckHeight(x1) + 0.08;
      const dBot0 = y0 - 0.68;
      const dBot1 = y1 - 0.68;
      // Top deck slab
      g.quad(
        [x0, y0, bz + trussHalfW],
        [x1, y1, bz + trussHalfW],
        [x1, y1, bz - trussHalfW],
        [x0, y0, bz - trussHalfW],
        deckCol
      );
      // North & South steel fascia plates
      g.quad(
        [x0, dBot0, bz - trussHalfW],
        [x1, dBot1, bz - trussHalfW],
        [x1, y1,    bz - trussHalfW],
        [x0, y0,    bz - trussHalfW],
        trussCol
      );
      g.quad(
        [x0, y0,    bz + trussHalfW],
        [x1, y1,    bz + trussHalfW],
        [x1, dBot1, bz + trussHalfW],
        [x0, dBot0, bz + trussHalfW],
        trussCol
      );
    }

    // Wide concrete bay piers supporting the double-track bridge every 2 bays
    for (let k = 2; k < bayCount; k += 2) {
      const px = RAIL_BRIDGE_X0 + k * bayLen;
      const deckY = this.layout.getRailBridgeDeckHeight(px);
      const pierH = deckY + 4.2;
      g.box(px, deckY - pierH * 0.5 - 0.2, bz, 3.8, pierH, trussHalfW * 2 + 0.8, pierCol);
    }

    // Steel truss bays: verticals, top chords, diagonal X-struts & wide overhead portals
    for (let k = 0; k <= bayCount; k++) {
      const x0 = RAIL_BRIDGE_X0 + k * bayLen;
      const y0 = this.layout.getRailBridgeDeckHeight(x0);
      for (const sz of [-trussHalfW + 0.15, trussHalfW - 0.15]) {
        g.box(x0, y0 + trussH * 0.5, bz + sz, 0.46, trussH, 0.46, trussCol);
      }
      // Overhead portal cross-brace spanning both tracks (clear height 6.2m above deck)
      g.box(x0, y0 + trussH - 0.25, bz, 0.46, 0.46, trussHalfW * 2, k === 0 || k === bayCount ? trussAccent : trussCol);

      if (k < bayCount) {
        const x1 = x0 + bayLen;
        const y1 = this.layout.getRailBridgeDeckHeight(x1);
        const xm = (x0 + x1) * 0.5;
        const ym = (y0 + y1) * 0.5;
        const dy = y1 - y0;
        const segL = Math.hypot(bayLen, dy);
        const pitchZ = Math.atan2(dy, bayLen);
        const diagLen = Math.hypot(bayLen, trussH);
        const diagAng = Math.atan2(trussH, bayLen);

        for (const sz of [-trussHalfW + 0.15, trussHalfW - 0.15]) {
          const beamGeo = new THREE.BoxGeometry(segL + 0.2, 0.46, 0.46);
          g.geometry(beamGeo, trussAccent, xm, ym + trussH - 0.25, bz + sz, 0, 0, pitchZ);
          beamGeo.dispose();

          const diagGeo = new THREE.BoxGeometry(diagLen, 0.28, 0.28);
          g.geometry(diagGeo, trussCol, xm, ym + trussH * 0.5, bz + sz, 0, 0, diagAng);
          g.geometry(diagGeo, trussCol, xm, ym + trussH * 0.5, bz + sz, 0, 0, -diagAng);
          diagGeo.dispose();
        }
      }
    }

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.22,
      flatShading: true
    });
    const mesh = new THREE.Mesh(g.build(), mat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.name = 'GoLoco_DoubleTrack_Railway_And_Bridge';
    this.scene.add(mesh);
    return mesh;
  }

  // ---------------------------------------------------------------------------
  // 2. 3-Car Articulated Blender GLB Consist + Instant Procedural Fallback
  // ---------------------------------------------------------------------------
  _createCarContainer(spec, index) {
    const root = new THREE.Group();
    root.name = `TrainCar_${spec.id}`;
    root.rotation.order = 'YXZ';

    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const fallbackGroup = new THREE.Group();
    const fbMat = new THREE.MeshStandardMaterial({
      color: spec.fallbackColor,
      roughness: 0.55,
      metalness: 0.2,
      flatShading: true
    });
    const fbBody = new THREE.Mesh(
      new THREE.BoxGeometry(spec.halfW * 1.85, spec.height * 0.65, spec.halfL * 1.88),
      fbMat
    );
    fbBody.position.y = spec.height * 0.46;
    fbBody.castShadow = true;
    fbBody.receiveShadow = true;
    fallbackGroup.add(fbBody);
    bodyGroup.add(fallbackGroup);

    const bogieFront = new THREE.Group();
    bogieFront.position.set(0, spec.wheelR, -spec.bogieOffset);
    root.add(bogieFront);

    const bogieRear = new THREE.Group();
    bogieRear.position.set(0, spec.wheelR, spec.bogieOffset);
    root.add(bogieRear);

    this.scene.add(root);

    return {
      index,
      spec,
      id: spec.id,
      name: spec.name,
      root,
      bodyGroup,
      fallbackGroup,
      bogieFront,
      bogieRear,
      wheels: [],
      meshes: [],
      carMat: null,
      position: new THREE.Vector3(),
      prevPosition: new THREE.Vector3(),
      deltaPos: new THREE.Vector3(),
      rotationY: 0,
      prevRotationY: 0,
      deltaYaw: 0,
      pitch: 0,
      derailYawOffset: 0,
      derailRollOffset: 0,
      derailLatOffset: 0,
      derailTargetYaw: 0,
      derailTargetRoll: 0,
      derailTargetLat: 0
    };
  }

  _attachLocomotiveHeadlights(loco) {
    const hlGroup = new THREE.Group();
    const spot = new THREE.SpotLight(0xfff4d4, 52, 85, Math.PI * 0.22, 0.48, 1.4);
    spot.position.set(0, 2.6, -7.2);
    spot.target.position.set(0, 0.3, -38);
    spot.castShadow = false;
    hlGroup.add(spot);
    hlGroup.add(spot.target);

    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff8d6 });
    const bulbGeo = new THREE.BoxGeometry(0.42, 0.18, 0.08);
    const noseBulb = new THREE.Mesh(bulbGeo, bulbMat);
    noseBulb.position.set(0, 2.54, -6.38);
    const browBulb = new THREE.Mesh(bulbGeo, bulbMat);
    browBulb.position.set(0, 4.16, -4.35);
    hlGroup.add(noseBulb, browBulb);

    hlGroup.visible = false;
    loco.bodyGroup.add(hlGroup);
    this.headlightGroup = hlGroup;
    this.headlightSpot = spot;
  }

  _loadTrainAssets() {
    for (const car of this.cars) {
      this.loader.load(
        car.spec.glbUrl,
        (gltf) => {
          const mat = this.sharedMat.clone();
          car.carMat = mat;
          const bogieFrontZ = -car.spec.bogieOffset;
          const bogieRearZ = car.spec.bogieOffset;

          gltf.scene.updateMatrixWorld(true);
          gltf.scene.traverse((node) => {
            if (!node.isMesh || !node.geometry) return;
            let geo = node.geometry.clone();
            geo.rotateY(Math.PI);
            geo.computeVertexNormals();
            geo.computeBoundingBox();

            const tx = -node.position.x;
            const ty = node.position.y;
            const tz = -node.position.z;

            if (node.name === 'Body' || node.name.startsWith('Body')) {
              if (car.spec.tintHex !== null) {
                geo = tintPaintZoneGeometry(geo, car.spec.tintHex);
              }
              const m = new THREE.Mesh(geo, mat);
              m.position.set(tx, ty, tz);
              m.castShadow = true;
              m.receiveShadow = true;
              car.bodyGroup.add(m);
              car.meshes.push(m);
            } else if (node.name.includes('Bogie_Front')) {
              const m = new THREE.Mesh(geo, mat);
              m.castShadow = true;
              m.receiveShadow = true;
              car.bogieFront.add(m);
              car.meshes.push(m);
            } else if (node.name.includes('Bogie_Rear')) {
              const m = new THREE.Mesh(geo, mat);
              m.castShadow = true;
              m.receiveShadow = true;
              car.bogieRear.add(m);
              car.meshes.push(m);
            } else if (node.name.includes('Wheel_F')) {
              const m = new THREE.Mesh(geo, mat);
              m.position.set(tx, ty - car.spec.wheelR, tz - bogieFrontZ);
              m.castShadow = true;
              car.bogieFront.add(m);
              car.wheels.push(m);
              car.meshes.push(m);
            } else if (node.name.includes('Wheel_R')) {
              const m = new THREE.Mesh(geo, mat);
              m.position.set(tx, ty - car.spec.wheelR, tz - bogieRearZ);
              m.castShadow = true;
              car.bogieRear.add(m);
              car.wheels.push(m);
              car.meshes.push(m);
            }
          });

          if (car.fallbackGroup) {
            car.fallbackGroup.visible = false;
          }
        },
        undefined,
        (err) => {
          console.warn(`[TrainSystem] Failed to load ${car.spec.glbUrl}, keeping fallback:`, err);
        }
      );
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Locomotive Cab Hijack Adapter
  // ---------------------------------------------------------------------------
  _createLocoAdapter() {
    const self = this;
    return {
      isTrain: true,
      isTrainLocomotive: true,
      modelName: 'GO LOCO FREIGHT LOCOMOTIVE',
      position: this.cars[0].position,
      velocity: new THREE.Vector2(0, 0),
      rotationY: 0,
      speed: 0,
      gear: 1,
      rpm: 850,
      driver: null,
      isOccupied: false,
      isDestroyed: false,
      halfW: 1.56,
      halfL: 8.35,
      getSpeedMPH() {
        return Math.round(Math.abs(self.speed) * 2.237);
      },
      toggleHeadlights() {
        self.setHeadlights(!self.headlightsOn);
        return self.headlightsOn;
      },
      updatePlayer() {
        // Driven synchronously inside TrainSystem.update() so camera & deck sync on exact frame
      }
    };
  }

  setHeadlights(enabled) {
    this.headlightsOn = !!enabled && this.state === 'RUNNING';
    if (this.headlightGroup) {
      this.headlightGroup.visible = this.headlightsOn;
    }
  }

  canEnterLocomotive(playerPos) {
    if (this.state !== 'RUNNING' || !playerPos) return false;
    const loco = this.cars[0];
    const fwdX = -Math.sin(loco.rotationY);
    const fwdZ = -Math.cos(loco.rotationY);
    // Safety cab center is ~3.2m ahead of locomotive midpoint
    const cabX = loco.position.x + fwdX * 3.2;
    const cabZ = loco.position.z + fwdZ * 3.2;
    const dx = playerPos.x - cabX;
    const dz = playerPos.z - cabZ;
    const dy = Math.abs(playerPos.y - loco.position.y);
    return dx * dx + dz * dz <= 5.8 * 5.8 && dy <= 5.0;
  }

  enterLocomotive(player) {
    if (this.state !== 'RUNNING') return null;
    this.driver = 'player';
    this.aiResumeTimer = 0;
    this.locoAdapter.driver = 'player';
    this.locoAdapter.isOccupied = true;
    player.inVehicle = true;
    player.currentVehicle = this.locoAdapter;
    player.isAiming = false;
    player.isFiring = false;
    player.mesh.visible = false;
    if (player.dropCarriedCorpse) player.dropCarriedCorpse();
    this.setHeadlights(this.game.skyAndLighting?.isNight || this.headlightsOn);
    if (this.game.police) {
      this.game.police.addCrime(2);
    }
    this._showToast('HIJACKED GO LOCO TRAIN — [W/S] THROTTLE | [SPACE] BRAKE | [E] HORN', 4.5);
    return this.locoAdapter;
  }

  exitLocomotive(player) {
    const loco = this.cars[0];
    this.driver = 'ai';
    this.aiResumeTimer = 6.0;
    this.locoAdapter.driver = null;
    this.locoAdapter.isOccupied = false;
    player.inVehicle = false;
    player.currentVehicle = null;

    // Exit onto left trackside catwalk / ground
    const leftX = -Math.cos(loco.rotationY);
    const leftZ = Math.sin(loco.rotationY);
    const ex = clamp(loco.position.x + leftX * 2.8, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
    const ez = clamp(loco.position.z + leftZ * 2.8, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);
    const ey = Math.max(-0.35, this.layout.getGroundHeight(ex, ez, loco.position.y));
    player.position.set(ex, ey, ez);
    if (this.colliders) {
      this.colliders.resolveCircle(player.position, player.radius, 1.8);
    }
    player.rotationY = loco.rotationY;
    player.mesh.position.copy(player.position);
    player.mesh.rotation.set(0, player.rotationY, 0);
    player.mesh.visible = true;
    player.velocity.set(0, 0, 0);
    return true;
  }

  // ---------------------------------------------------------------------------
  // 4. Main Per-Frame Update
  // ---------------------------------------------------------------------------
  update(dt, player, allCars, pedestrians, effects, isNight = false, input = null) {
    if (this.toastTimer > 0) this.toastTimer = Math.max(0, this.toastTimer - dt);
    if (this._bridgeHornCooldown > 0) this._bridgeHornCooldown = Math.max(0, this._bridgeHornCooldown - dt);
    if (this._hornCooldown > 0) this._hornCooldown = Math.max(0, this._hornCooldown - dt);

    if (this._lastAutoNight !== isNight) {
      this._lastAutoNight = isNight;
      if (this.state === 'RUNNING') {
        this.setHeadlights(isNight);
      }
    }

    if (this.state === 'DERAILED') {
      this._updateDerailedState(dt, player, effects);
      return;
    }

    // 1. Speed control (AI engineer vs player hijack)
    if (this.driver === 'player' && input) {
      let throttle = 0;
      if (input.isKeyDown('KeyW') || input.isKeyDown('ArrowUp')) throttle += 1;
      if (input.isKeyDown('KeyS') || input.isKeyDown('ArrowDown')) throttle -= 1;
      const braking = input.isKeyDown('Space');

      if (braking) {
        if (Math.abs(this.speed) < 0.35) {
          this.speed = 0;
        } else {
          this.speed -= Math.sign(this.speed) * 18.0 * dt;
        }
      } else if (throttle !== 0) {
        this.speed = clamp(this.speed + throttle * 9.5 * dt, -12.0, 28.0);
      } else {
        // Heavy momentum coasting
        this.speed *= Math.exp(-0.18 * dt);
        if (Math.abs(this.speed) < 0.05) this.speed = 0;
      }

      if (input.wasKeyJustPressed('KeyE') && this._hornCooldown <= 0) {
        this._hornCooldown = 1.25;
        if (this.audio) this.audio.play('trainHorn', 1.0);
        if (pedestrians) pedestrians.alertGunshot(this.cars[0].position, 55);
      }
    } else {
      if (this.aiResumeTimer > 0) {
        this.aiResumeTimer = Math.max(0, this.aiResumeTimer - dt);
        this.speed *= Math.exp(-0.35 * dt);
      } else {
        const diff = this.aiCruiseSpeed - this.speed;
        this.speed += clamp(diff, -6.0 * dt, 5.5 * dt);
      }
    }

    // 2. Advance spline & articulate all 3 cars
    this.updateConsistTransforms(dt);

    // Sync player-drivable locomotive adapter telemetry
    const loco = this.cars[0];
    this.locoAdapter.position.copy(loco.position);
    this.locoAdapter.rotationY = loco.rotationY;
    this.locoAdapter.speed = this.speed;
    this.locoAdapter.velocity.set(-Math.sin(loco.rotationY) * this.speed, -Math.cos(loco.rotationY) * this.speed);
    const speedRatio = clamp(Math.abs(this.speed) / 28.0, 0, 1);
    this.locoAdapter.gear = Math.max(1, Math.min(8, Math.ceil(speedRatio * 8)));
    this.locoAdapter.rpm = 850 + speedRatio * 5650;

    // 3. Diesel exhaust puffs & bridge crossing horn
    if (effects && Math.abs(this.speed) > 1.0) {
      this._exhaustTimer -= dt;
      if (this._exhaustTimer <= 0) {
        this._exhaustTimer = Math.abs(this.speed) > 16 ? 0.14 : 0.24;
        const fwdX = -Math.sin(loco.rotationY);
        const fwdZ = -Math.cos(loco.rotationY);
        // Turbo exhaust stack is at local +2.15m behind midpoint -> -2.15 * fwd
        _smokePos.set(loco.position.x - fwdX * 2.15, loco.position.y + 4.55, loco.position.z - fwdZ * 2.15);
        effects.createTireSmoke(_smokePos);
      }
    }

    if (this.driver === 'ai' && player && this._bridgeHornCooldown <= 0) {
      this.layout.sampleRail(this.leadDistance, _sampleF);
      if (_sampleF.isBridge && player.position.distanceTo(loco.position) < 150) {
        this._bridgeHornCooldown = 14.0;
        if (this.audio) this.audio.play('trainHorn', 0.65);
      }
    }

    // 4. Rideable moving decks & ground impacts for on-foot player
    if (player && !player.inVehicle && player.isAlive) {
      this._handlePlayerOnTrain(player, effects);
    }

    // 5. Unstoppable Juggernaut collisions against road vehicles & pedestrians
    if (Math.abs(this.speed) > 0.5) {
      this._resolveVehicleAndPedCollisions(allCars, pedestrians, effects);
    }
  }

  updateConsistTransforms(dt) {
    const total = this.layout.railTotalLength;
    if (!total) return;

    this.leadDistance = (this.leadDistance + this.speed * dt) % total;
    if (this.leadDistance < 0) this.leadDistance += total;

    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      car.prevPosition.copy(car.position);
      car.prevRotationY = car.rotationY;

      const sCar = this.leadDistance - car.spec.offsetFromLead;
      this.layout.sampleRail(sCar + car.spec.bogieOffset, _sampleF);
      this.layout.sampleRail(sCar - car.spec.bogieOffset, _sampleR);

      const mx = (_sampleF.x + _sampleR.x) * 0.5;
      const my = (_sampleF.y + _sampleR.y) * 0.5;
      const mz = (_sampleF.z + _sampleR.z) * 0.5;

      const dx = _sampleF.x - _sampleR.x;
      const dy = _sampleF.y - _sampleR.y;
      const dz = _sampleF.z - _sampleR.z;
      const horiz = Math.hypot(dx, dz) || 1e-6;

      car.position.set(mx, my, mz);
      car.rotationY = yawFromDir(dx, dz);
      car.pitch = Math.atan2(dy, horiz);

      if (dt > 0) {
        car.deltaPos.set(mx - car.prevPosition.x, my - car.prevPosition.y, mz - car.prevPosition.z);
        car.deltaYaw = wrapAngle(car.rotationY - car.prevRotationY);
      } else {
        car.deltaPos.set(0, 0, 0);
        car.deltaYaw = 0;
      }

      car.root.position.copy(car.position);
      car.root.rotation.set(car.pitch, car.rotationY, 0);

      // Pivot front & rear bogies smoothly into track tangent on curves
      car.bogieFront.rotation.y = wrapAngle(_sampleF.yaw - car.rotationY);
      car.bogieRear.rotation.y = wrapAngle(_sampleR.yaw - car.rotationY);

      // Spin steel wheels proportionally to track speed
      if (dt > 0 && car.wheels.length > 0) {
        const dAngle = (this.speed * dt) / car.spec.wheelR;
        for (let w = 0; w < car.wheels.length; w++) {
          car.wheels[w].rotation.x -= dAngle;
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 5. Rideable Flatcars & Roofs + Ground Collision
  // ---------------------------------------------------------------------------
  _findCarDeckAt(car, worldX, worldZ) {
    const dx = worldX - car.position.x;
    const dz = worldZ - car.position.z;
    const yaw = car.rotationY + car.derailYawOffset;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    const localX = dx * rightX + dz * rightZ;
    // Note: localZ positive is forward (-Z in model coords), so convert to model Z (-localFwd)
    const modelZ = -(dx * fwdX + dz * fwdZ);

    if (Math.abs(localX) > car.spec.halfW + 0.16 || Math.abs(modelZ) > car.spec.halfL + 0.16) {
      return null;
    }

    const decks = car.spec.decks;
    for (let i = 0; i < decks.length; i++) {
      const d = decks[i];
      if (modelZ >= d.minZ && modelZ <= d.maxZ) {
        return { localX, modelZ, deckY: d.y };
      }
    }
    return { localX, modelZ, deckY: decks[0].y };
  }

  getPlayerDeckHeight(x, z, currentY = 0) {
    let best = null;
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      const hit = this._findCarDeckAt(car, x, z);
      if (!hit) continue;
      const surfaceY = car.position.y + hit.deckY;
      if (surfaceY <= currentY + 1.15 && (best === null || surfaceY > best)) {
        best = surfaceY;
      }
    }
    return best;
  }

  _handlePlayerOnTrain(player, effects) {
    let standingCar = null;
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      const hit = this._findCarDeckAt(car, player.position.x, player.position.z);
      if (!hit) continue;

      const surfaceY = car.position.y + hit.deckY;
      if (player.position.y >= surfaceY - 0.55) {
        // Player is above/on the flatcar, catwalk, or roof!
        if (player.isGrounded && Math.abs(player.position.y - surfaceY) < 0.75) {
          standingCar = car;
        }
        continue;
      }

      // Ground-level horizontal OBB push-out & high-speed cowcatcher knockdown
      const yaw = car.rotationY + car.derailYawOffset;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);

      const padW = car.spec.halfW + player.radius + 0.08;
      const padL = car.spec.halfL + player.radius + 0.08;
      const penX = padW - Math.abs(hit.localX);
      const penZ = padL - Math.abs(hit.modelZ);

      let pushX = 0;
      let pushZ = 0;
      if (penX < penZ) {
        const s = hit.localX >= 0 ? 1 : -1;
        pushX = rightX * s * penX;
        pushZ = rightZ * s * penX;
      } else {
        const s = hit.modelZ >= 0 ? -1 : 1; // model -Z is forward
        pushX = fwdX * s * penZ;
        pushZ = fwdZ * s * penZ;
      }

      player.position.x = clamp(player.position.x + pushX, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
      player.position.z = clamp(player.position.z + pushZ, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);
      player.mesh.position.copy(player.position);

      const absSpd = Math.abs(this.speed);
      if (absSpd > 4.5 && player.vehicleHitCooldown <= 0) {
        player.vehicleHitCooldown = 1.05;
        player.knockdownTimer = 0.85;
        const pLen = Math.hypot(pushX, pushZ) || 1;
        player.velocity.x = (pushX / pLen) * Math.max(9.0, absSpd * 0.75);
        player.velocity.z = (pushZ / pLen) * Math.max(9.0, absSpd * 0.75);
        player.velocity.y = 4.2;
        player.isGrounded = false;
        player.takeDamage(Math.min(55, absSpd * 2.6), 'vehicle');
        if (this.audio) this.audio.play('crash', 0.65, 0.7);
        if (effects) effects.createImpactSparks(player.position);
      }
    }

    // Carry player smoothly with the moving train car
    if (standingCar && (standingCar.deltaPos.x !== 0 || standingCar.deltaPos.z !== 0 || standingCar.deltaPos.y !== 0)) {
      const dx = player.position.x - standingCar.position.x;
      const dz = player.position.z - standingCar.position.z;
      const dyaw = standingCar.deltaYaw;
      if (Math.abs(dyaw) > 1e-6) {
        const cosA = Math.cos(dyaw);
        const sinA = Math.sin(dyaw);
        const rx = dx * cosA + dz * sinA;
        const rz = -dx * sinA + dz * cosA;
        player.position.x = standingCar.position.x + rx + standingCar.deltaPos.x;
        player.position.z = standingCar.position.z + rz + standingCar.deltaPos.z;
        player.rotationY = wrapAngle(player.rotationY + dyaw);
      } else {
        player.position.x += standingCar.deltaPos.x;
        player.position.z += standingCar.deltaPos.z;
      }
      player.position.y += standingCar.deltaPos.y;
      player.position.x = clamp(player.position.x, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
      player.position.z = clamp(player.position.z, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);
      player.mesh.position.copy(player.position);
      player.mesh.rotation.y = player.rotationY;
    }
  }

  // ---------------------------------------------------------------------------
  // 6. Unstoppable Juggernaut Collisions vs Vehicles & Pedestrians
  // ---------------------------------------------------------------------------
  _resolveVehicleAndPedCollisions(allCars, pedestrians, effects) {
    const absSpd = Math.abs(this.speed);
    const dirSign = this.speed >= 0 ? 1 : -1;

    for (let i = 0; i < this.cars.length; i++) {
      const tc = this.cars[i];
      const yaw = tc.rotationY;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);

      // A. Vehicles
      if (allCars) {
        const broadR = tc.spec.halfL + 6.5;
        const broadR2 = broadR * broadR;
        for (let c = 0; c < allCars.length; c++) {
          const v = allCars[c];
          if (!v || !v.mesh || !v.mesh.visible) continue;
          if (Math.abs(v.position.y - tc.position.y) > 3.6) continue;

          const dx = v.position.x - tc.position.x;
          const dz = v.position.z - tc.position.z;
          if (dx * dx + dz * dz > broadR2) continue;

          const lx = dx * rightX + dz * rightZ;
          const lz = dx * fwdX + dz * fwdZ;
          const limW = tc.spec.halfW + (v.halfW || 1.0);
          const limL = tc.spec.halfL + (v.halfL || 2.2);
          if (Math.abs(lx) >= limW || Math.abs(lz) >= limL) continue;

          // Fling struck vehicle sideways & forward clear of the rails
          const sideSign = lx >= 0 ? 1 : -1;
          const penX = limW - Math.abs(lx);
          const penZ = limL - Math.abs(lz);

          let nx, nz, pushDist;
          if (penX < penZ + 1.2) {
            nx = rightX * sideSign;
            nz = rightZ * sideSign;
            pushDist = penX + 0.35;
          } else {
            const fSign = lz >= 0 ? 1 : -1;
            nx = fwdX * fSign * 0.65 + rightX * sideSign * 0.76;
            nz = fwdZ * fSign * 0.65 + rightZ * sideSign * 0.76;
            const nl = Math.hypot(nx, nz) || 1;
            nx /= nl;
            nz /= nl;
            pushDist = penZ + 0.35;
          }

          v.position.x += nx * pushDist;
          v.position.z += nz * pushDist;
          if (v.mesh) v.mesh.position.copy(v.position);

          const impulse = Math.max(18.0, absSpd * 1.4);
          if (v.velocity) {
            v.velocity.x += nx * impulse + fwdX * dirSign * absSpd * 0.45;
            v.velocity.y += nz * impulse + fwdZ * dirSign * absSpd * 0.45;
          }
          v.verticalVelocity = Math.max(v.verticalVelocity || 0, 5.4);
          v.isAirborne = true;

          if (typeof v.takeDamage === 'function') {
            v.takeDamage(Math.max(45, absSpd * 4.2), effects);
          }
          if (effects) {
            _sparkPos.set((tc.position.x + v.position.x) * 0.5, tc.position.y + 1.0, (tc.position.z + v.position.z) * 0.5);
            effects.createImpactSparks(_sparkPos);
          }
          if (this.audio && (!v.crashCooldown || v.crashCooldown <= 0)) {
            v.crashCooldown = 0.25;
            this.audio.play('crash', clamp(absSpd / 18, 0.4, 1.0), 0.75);
          }
          if (v.driver === 'player' && this.game.cameraController) {
            this.game.cameraController.addShake(0.75);
          }
        }
      }

      // B. Pedestrians on tracks
      if (pedestrians && pedestrians.pedestrians) {
        const peds = pedestrians.pedestrians;
        const pBroad = tc.spec.halfL + 2.5;
        const pBroad2 = pBroad * pBroad;
        for (let p = 0; p < peds.length; p++) {
          const ped = peds[p];
          if (!ped || ped.state === 'DEAD') continue;
          if (Math.abs(ped.position.y - tc.position.y) > 2.6) continue;

          const dx = ped.position.x - tc.position.x;
          const dz = ped.position.z - tc.position.z;
          if (dx * dx + dz * dz > pBroad2) continue;

          const lx = dx * rightX + dz * rightZ;
          const lz = dx * fwdX + dz * fwdZ;
          if (Math.abs(lx) < tc.spec.halfW + 0.45 && Math.abs(lz) < tc.spec.halfL + 0.45) {
            const sideSign = lx >= 0 ? 1 : -1;
            _knockDir.x = rightX * sideSign + fwdX * dirSign * 0.5;
            _knockDir.z = rightZ * sideSign + fwdZ * dirSign * 0.5;
            pedestrians.damagePedestrian(ped, 140, _knockDir, effects);
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 7. Combat Hit Detection, RPG-7 Derailment & $15,000 Cargo Loot
  // ---------------------------------------------------------------------------
  testPointHit(pos) {
    if (!pos) return false;
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (pos.y < car.position.y || pos.y > car.position.y + car.spec.height + 0.3) continue;
      const dx = pos.x - car.position.x;
      const dz = pos.z - car.position.z;
      const yaw = car.rotationY + car.derailYawOffset;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      const lx = dx * rightX + dz * rightZ;
      const lz = dx * fwdX + dz * fwdZ;
      if (Math.abs(lx) <= car.spec.halfW + 0.35 && Math.abs(lz) <= car.spec.halfL + 0.35) {
        return true;
      }
    }
    return false;
  }

  raycastBullet(origin, dir, maxDist) {
    let bestT = maxDist;
    let bestCar = null;

    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      const halfW = car.spec.halfW + 0.1;
      const halfL = car.spec.halfL + 0.1;
      const halfH = car.spec.height * 0.5;
      const centerY = car.position.y + halfH;

      const ox = origin.x - car.position.x;
      const oy = origin.y - centerY;
      const oz = origin.z - car.position.z;
      const yaw = car.rotationY + car.derailYawOffset;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);

      const lx = ox * cosY - oz * sinY;
      const lz = ox * sinY + oz * cosY;
      const ldx = dir.x * cosY - dir.z * sinY;
      const ldz = dir.x * sinY + dir.z * cosY;

      let tMin = 1.0;
      let tMax = bestT;

      if (Math.abs(ldx) < 1e-6) {
        if (lx < -halfW || lx > halfW) continue;
      } else {
        let t1 = (-halfW - lx) / ldx;
        let t2 = (halfW - lx) / ldx;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tMin) tMin = t1;
        if (t2 < tMax) tMax = t2;
        if (tMin > tMax) continue;
      }

      if (Math.abs(dir.y) < 1e-6) {
        if (oy < -halfH || oy > halfH) continue;
      } else {
        let t1 = (-halfH - oy) / dir.y;
        let t2 = (halfH - oy) / dir.y;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tMin) tMin = t1;
        if (t2 < tMax) tMax = t2;
        if (tMin > tMax) continue;
      }

      if (Math.abs(ldz) < 1e-6) {
        if (lz < -halfL || lz > halfL) continue;
      } else {
        let t1 = (-halfL - lz) / ldz;
        let t2 = (halfL - lz) / ldz;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tMin) tMin = t1;
        if (t2 < tMax) tMax = t2;
        if (tMin > tMax) continue;
      }

      if (tMin >= 1.0 && tMin < bestT) {
        bestT = tMin;
        bestCar = car;
      }
    }

    return bestCar ? { t: bestT, car: bestCar } : null;
  }

  applyExplosionDamage(center, maxDamage, blastRadius, effects, police) {
    let hitAny = false;
    let bestFrac = 0;

    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      const dx = center.x - car.position.x;
      const dz = center.z - car.position.z;
      const yaw = car.rotationY + car.derailYawOffset;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      const lx = dx * rightX + dz * rightZ;
      const lz = dx * fwdX + dz * fwdZ;

      const clampedX = clamp(lx, -car.spec.halfW, car.spec.halfW);
      const clampedZ = clamp(lz, -car.spec.halfL, car.spec.halfL);
      const distXZ = Math.hypot(lx - clampedX, lz - clampedZ);
      const distY = Math.max(0, Math.abs(center.y - (car.position.y + car.spec.height * 0.45)) - car.spec.height * 0.45);
      const dist = Math.hypot(distXZ, distY);

      if (dist < blastRadius) {
        const frac = (blastRadius - dist) / blastRadius;
        if (frac > bestFrac) bestFrac = frac;
        hitAny = true;
      }
    }

    if (hitAny && this.state === 'RUNNING') {
      const dmg = Math.max(85, maxDamage * bestFrac * 1.15);
      this.applyDamage(dmg, center, true, effects, police);
    }
    return hitAny;
  }

  applyDamage(amount, hitPos, isExplosion, effects, police) {
    if (this.state !== 'RUNNING') return;
    const effective = isExplosion ? amount : amount * 0.12;
    this.health = Math.max(0, this.health - effective);

    if (this.health > 0) {
      if (isExplosion) {
        this._showToast(`GO LOCO TRAIN ARMOR: ${Math.ceil((this.health / this.maxHealth) * 100)}%`, 2.2);
      }
      return;
    }

    this._derail(effects, police);
  }

  _derail(effects, police) {
    if (this.state === 'DERAILED') return;
    const player = this.game.player;
    if (this.driver === 'player' && player && player.inVehicle && player.currentVehicle === this.locoAdapter) {
      this.exitLocomotive(player);
      if (this.game.cameraController) {
        this.game.cameraController.setMode('FOOT', player.rotationY);
      }
      if (this.game.speedometer) {
        this.game.speedometer.hide();
      }
    }

    this.state = 'DERAILED';
    this.driver = 'ai';
    this.speed = 0;
    this.setHeadlights(false);
    this.derailAnimTimer = 1.4;
    this.respawnTimer = 75.0;

    if (this.audio) this.audio.play('trainDerail', 1.0);
    if (police) police.addCrime(3);
    if (this.game.cameraController) this.game.cameraController.addShake(1.3);

    const jackknife = [
      { yaw: 0.34, roll: -0.22, lat: 1.5 },
      { yaw: -0.42, roll: 0.28, lat: -1.8 },
      { yaw: 0.30, roll: -0.32, lat: 1.4 }
    ];

    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      const jk = jackknife[i];
      car.derailTargetYaw = jk.yaw;
      car.derailTargetRoll = jk.roll;
      car.derailTargetLat = jk.lat;

      if (car.carMat) {
        car.carMat.color.setHex(0x262626);
        car.carMat.roughness = 0.94;
      }
      if (effects) {
        _explosionPos.set(car.position.x, car.position.y + 1.4, car.position.z);
        effects.spawnRocketExplosion(_explosionPos);
      }
    }

    this._spawnDerailLoot();
    this._showToast('TRAIN DERAILED! GRAB $15,000 IN SCATTERED CARGO LOOT!', 6.0);
  }

  _spawnDerailLoot() {
    this._clearLootCrates();
    const amounts = [2500, 2000, 2500, 2000, 2000, 2000, 2000]; // Total = $15,000
    const crateGeo = new THREE.BoxGeometry(0.95, 0.62, 0.65);
    const crateMat = new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      emissive: 0x15803d,
      emissiveIntensity: 0.55,
      roughness: 0.35,
      metalness: 0.25
    });
    const bandGeo = new THREE.BoxGeometry(0.99, 0.14, 0.69);
    const bandMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

    for (let i = 0; i < amounts.length; i++) {
      const anchorCar = this.cars[i < 4 ? 1 : 2];
      const angle = (i / amounts.length) * Math.PI * 2 + 0.4;
      const dist = 3.8 + (i % 3) * 1.3;
      const cx = clamp(anchorCar.position.x + Math.cos(angle) * dist, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
      const cz = clamp(anchorCar.position.z + Math.sin(angle) * dist, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);
      const cy = Math.max(0.1, this.layout.getGroundHeight(cx, cz, anchorCar.position.y)) + 0.48;

      const mesh = new THREE.Group();
      const box = new THREE.Mesh(crateGeo, crateMat);
      box.castShadow = true;
      const band = new THREE.Mesh(bandGeo, bandMat);
      mesh.add(box, band);
      mesh.position.set(cx, cy, cz);
      this.scene.add(mesh);

      this.lootCrates.push({
        mesh,
        baseY: cy,
        x: cx,
        z: cz,
        amount: amounts[i],
        collected: false,
        phase: i * 0.9
      });
    }
    crateGeo.dispose();
    bandGeo.dispose();
  }

  _clearLootCrates() {
    for (let i = 0; i < this.lootCrates.length; i++) {
      this.scene.remove(this.lootCrates[i].mesh);
    }
    this.lootCrates.length = 0;
  }

  _updateDerailedState(dt, player, effects) {
    if (this.derailAnimTimer > 0) {
      this.derailAnimTimer = Math.max(0, this.derailAnimTimer - dt);
      const k = 1 - Math.exp(-3.4 * dt);
      for (let i = 0; i < this.cars.length; i++) {
        const car = this.cars[i];
        car.derailYawOffset += (car.derailTargetYaw - car.derailYawOffset) * k;
        car.derailRollOffset += (car.derailTargetRoll - car.derailRollOffset) * k;
        const prevLat = car.derailLatOffset;
        car.derailLatOffset += (car.derailTargetLat - car.derailLatOffset) * k;
        const dLat = car.derailLatOffset - prevLat;
        const rightX = Math.cos(car.rotationY);
        const rightZ = -Math.sin(car.rotationY);
        car.position.x += rightX * dLat;
        car.position.z += rightZ * dLat;
        car.root.position.copy(car.position);
        car.root.rotation.set(car.pitch, car.rotationY + car.derailYawOffset, car.derailRollOffset);
      }
    }

    // Keep derailed cars solid for on-foot player (cannot walk through wrecked train)
    if (player && !player.inVehicle && player.isAlive) {
      this._handlePlayerOnTrain(player, effects);
    }

    // Wreck smoke plumes
    if (effects && Math.random() < 0.28) {
      const c = this.cars[Math.floor(Math.random() * this.cars.length)];
      _smokePos.set(c.position.x, c.position.y + 1.8, c.position.z);
      effects.createTireSmoke(_smokePos);
    }

    // Spin & collect cargo cash crates
    for (let i = 0; i < this.lootCrates.length; i++) {
      const crate = this.lootCrates[i];
      if (crate.collected) continue;
      crate.phase += dt * 2.4;
      crate.mesh.rotation.y += dt * 1.9;
      crate.mesh.position.y = crate.baseY + Math.sin(crate.phase) * 0.14;

      if (player && player.isAlive && !player.inVehicle) {
        const dx = player.position.x - crate.x;
        const dz = player.position.z - crate.z;
        const dy = Math.abs(player.position.y - crate.baseY);
        if (dx * dx + dz * dz <= 2.4 * 2.4 && dy <= 2.5) {
          crate.collected = true;
          crate.mesh.visible = false;
          player.addCash(crate.amount);
          if (this.audio) this.audio.play('cratePickup', 0.9);
          this._showToast(`+$${crate.amount.toLocaleString()} GO LOCO CARGO LOOT!`, 2.6);
        }
      }
    }

    // Respawn intact consist after 75s (wait until player moves away, or hard cap at 120s)
    this.respawnTimer -= dt;
    const playerDist = player ? player.position.distanceTo(this.cars[0].position) : 999;
    if ((this.respawnTimer <= 0 && playerDist > 90) || this.respawnTimer <= -45) {
      this._respawnConsist();
    }
  }

  _respawnConsist() {
    this._clearLootCrates();
    this.state = 'RUNNING';
    this.driver = 'ai';
    this.health = this.maxHealth;
    this.speed = 14.0;
    this.aiResumeTimer = 0;
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      car.derailYawOffset = 0;
      car.derailRollOffset = 0;
      car.derailLatOffset = 0;
      if (car.carMat) {
        car.carMat.color.setHex(0xffffff);
        car.carMat.roughness = 0.42;
      }
    }
    this.setHeadlights(!!this.game.skyAndLighting?.isNight);
    this.updateConsistTransforms(0);
  }
}
