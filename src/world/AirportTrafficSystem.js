import * as THREE from 'three';
import { buildAircraftModel } from '../entities/AircraftModels.js';
import { createHumanoid, animateHumanoid } from '../entities/HumanoidModel.js';
import { lerpAngle, damp, yawFromDir, clamp } from '../core/MathUtils.js';

/**
 * AirportTrafficSystem.js
 * Brings Escobar International Airport (Vice Island) to life:
 * - Scheduled AI commercial flights (FlyUS Widebody Airliner & Buckingham Shamal Executive Jet)
 *   flying in on approach, landing on Runway 36, taxiing to Passenger Terminal Gate 1,
 *   deploying mobile boarding stairs, disembarking & boarding animated NPC passengers
 *   (including suited Businessmen with briefcases & tourists), and taking off over the ocean.
 * - Generates live Landing & Passenger Gate Fees for City Hall Treasury and the player's
 *   Escobar Executive Air Hangar (when owned), plus boosts FlyUS (FLYU) stock.
 */

const GROUND_Y = 0.16;
const RUNWAY_X = -763;
const TAXIWAY_X = -801;
const GATE_X = -813;
const GATE_Z = 61;
const TERMINAL_DOOR_X = -844.5;
const TERMINAL_DOOR_Z = 61;

const FLIGHT_SCHEDULE = [
  { flightNo: 'FL-402', typeKey: 'airliner', color: 0xf8fafc, paxCount: 8, fee: 3200, label: 'FLYUS WIDEBODY FL-402' },
  { flightNo: 'EX-088', typeKey: 'jet',      color: 0xe2e8f0, paxCount: 5, fee: 1850, label: 'EXECUTIVE CHARTER EX-088' },
  { flightNo: 'FL-715', typeKey: 'airliner', color: 0xe0f2fe, paxCount: 9, fee: 3500, label: 'FLYUS EXPRESS FL-715' },
  { flightNo: 'VC-219', typeKey: 'jet',      color: 0xf1f5f9, paxCount: 6, fee: 2100, label: 'VICE VIP JET VC-219' }
];

export class AirportTrafficSystem {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.economy = game.economy || null;

    this.flightIndex = 0;
    this.activeFlight = null;
    this.phase = 'APPROACH'; // 'APPROACH' | 'LANDING_ROLL' | 'TAXI_TO_GATE' | 'BOARDING' | 'TAXI_TO_RUNWAY' | 'TAKEOFF_CLIMB'
    this.phaseTimer = 0;
    this.speed = 0;

    // Aircraft visual container
    this.planeGroup = null;
    this.planeModel = null;
    this.position = new THREE.Vector3();
    this.rotationY = 0;
    this.pitch = 0;

    // Taxiway waypoint cursor
    this.waypoints = [];
    this.wpIndex = 0;

    // 3D Mobile Boarding Stairway at Gate 1
    this.stairsGroup = this.buildBoardingStairs();
    this.stairsGroup.visible = false;
    this.scene.add(this.stairsGroup);

    // Automatic Sliding Glass Entrance Doors at Terminal 1 (z = 61)
    this.doorOpen = 0;
    const doors = this.buildTerminalDoors();
    this.doorGroup = doors.group;
    this.leftDoor = doors.leftDoor;
    this.rightDoor = doors.rightDoor;
    this.scene.add(this.doorGroup);

    // Active boarding/deboarding passengers
    this.passengers = [];
    this.boardingSubPhase = 'DEBOARD'; // 'DEBOARD' | 'BOARD' | 'DONE'
    this.spawnCooldown = 0;
    this.spawnedCount = 0;
    this.feesPaidForFlight = false;

    // Ambient travelers strolling outside the terminal entrance
    this.ambientTravelers = [];
    this.spawnAmbientTravelers();

    // Start first incoming flight right away (mid-approach so player sees it fast!)
    this.startNextFlight(true);
  }

  buildTerminalDoors() {
    const group = new THREE.Group();
    group.position.set(-844.62, GROUND_Y, TERMINAL_DOOR_Z);

    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.44,
      roughness: 0.15,
      metalness: 0.45
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.35,
      metalness: 0.6,
      flatShading: true
    });
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });

    const makeLeaf = () => {
      const leaf = new THREE.Group();
      const w = 1.96, h = 3.52, t = 0.08;
      // Glass pane
      const glass = new THREE.Mesh(new THREE.BoxGeometry(t * 0.6, h - 0.18, w - 0.14), glassMat);
      glass.position.set(0, h / 2, 0);
      leaf.add(glass);
      // Aluminum perimeter frame (top, bottom, left, right)
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(t, 0.10, w), frameMat);
      topBar.position.set(0, h - 0.05, 0);
      leaf.add(topBar);
      const botBar = new THREE.Mesh(new THREE.BoxGeometry(t, 0.16, w), frameMat);
      botBar.position.set(0, 0.08, 0);
      leaf.add(botBar);
      for (const side of [-1, 1]) {
        const stile = new THREE.Mesh(new THREE.BoxGeometry(t, h, 0.08), frameMat);
        stile.position.set(0, h / 2, side * (w / 2 - 0.04));
        leaf.add(stile);
      }
      // Eye-level frosted safety stripe & horizontal handle bar
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(t + 0.015, 0.06, w - 0.16), stripeMat);
      stripe.position.set(0, 1.48, 0);
      leaf.add(stripe);
      return leaf;
    };

    const leftDoor = makeLeaf();
    leftDoor.position.set(0, 0, -0.98);
    const rightDoor = makeLeaf();
    rightDoor.position.set(0, 0, 0.98);
    group.add(leftDoor, rightDoor);

    return { group, leftDoor, rightDoor };
  }

  updateTerminalDoors(dt) {
    let shouldOpen = false;

    // Trigger when player approaches main entrance
    const player = this.game?.player;
    if (player && player.pos) {
      const dx = player.pos.x - TERMINAL_DOOR_X;
      const dz = player.pos.z - TERMINAL_DOOR_Z;
      if (dx * dx + dz * dz < 5.8 * 5.8) shouldOpen = true;
    }

    // Trigger when boarding/deboarding passengers pass through
    if (!shouldOpen) {
      for (const p of this.passengers) {
        const dx = p.pos.x - TERMINAL_DOOR_X;
        const dz = p.pos.z - TERMINAL_DOOR_Z;
        if (dx * dx + dz * dz < 4.8 * 4.8) {
          shouldOpen = true;
          break;
        }
      }
    }

    // Trigger when ambient travelers stroll directly in front of the door
    if (!shouldOpen) {
      for (const t of this.ambientTravelers) {
        const dx = t.x - TERMINAL_DOOR_X;
        const dz = t.z - TERMINAL_DOOR_Z;
        if (dx * dx + dz * dz < 3.4 * 3.4) {
          shouldOpen = true;
          break;
        }
      }
    }

    const target = shouldOpen ? 1 : 0;
    this.doorOpen += (target - this.doorOpen) * damp(6.5, dt);
    const slide = this.doorOpen * 1.72;
    this.leftDoor.position.z = -0.98 - slide;
    this.rightDoor.position.z = 0.98 + slide;
  }

  buildBoardingStairs() {
    const g = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55, flatShading: true });
    const stepMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75, flatShading: true });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4, flatShading: true });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85, flatShading: true });

    // 8 ascending steps leading from ground (-X) up to cabin door (+X)
    const steps = 8;
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const sx = -2.4 + t * 3.8;
      const sy = 0.22 + t * 1.95;
      const step = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 1.35), stepMat);
      step.position.set(sx, sy, 0);
      step.castShadow = true;
      g.add(step);
    }

    // Side safety rails
    for (const side of [-0.68, 0.68]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.12, 0.08), railMat);
      rail.position.set(-0.5, 1.85, side);
      rail.rotation.z = 0.46;
      g.add(rail);
    }

    // Top boarding platform
    const plat = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.18, 1.45), frameMat);
    plat.position.set(1.85, 2.20, 0);
    g.add(plat);

    // Support chassis & wheels
    const base = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.25, 1.35), frameMat);
    base.position.set(-0.2, 0.28, 0);
    g.add(base);
    for (const wx of [-1.6, 1.2]) {
      for (const wz of [-0.65, 0.65]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.18, 8), wheelMat);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(wx, 0.22, wz);
        g.add(wheel);
      }
    }

    return g;
  }

  spawnAmbientTravelers() {
    const spots = [
      { x: -841.5, z: 45, zMin: 40, zMax: 56, role: 'businessman' },
      { x: -840.2, z: 58, zMin: 48, zMax: 72, role: 'civilian' },
      { x: -841.8, z: 68, zMin: 56, zMax: 78, role: 'businessman' },
      { x: -839.5, z: 75, zMin: 64, zMax: 84, role: 'civilian' }
    ];
    for (const s of spots) {
      const isFemale = s.role === 'civilian' ? Math.random() < 0.55 : false;
      const rig = createHumanoid({
        role: s.role,
        gender: isFemale ? 'female' : 'male'
      });
      rig.root.position.set(s.x, GROUND_Y, s.z);
      this.scene.add(rig.root);
      this.ambientTravelers.push({
        rig,
        x: s.x,
        z: s.z,
        zMin: s.zMin,
        zMax: s.zMax,
        dir: Math.random() < 0.5 ? 1 : -1,
        speed: 1.25 + Math.random() * 0.45,
        pauseTimer: Math.random() * 4.0
      });
    }
  }

  clearActivePassengers() {
    for (const p of this.passengers) {
      if (p.rig && p.rig.root) {
        this.scene.remove(p.rig.root);
      }
    }
    this.passengers = [];
  }

  startNextFlight(startClose = false) {
    // Clean up previous aircraft mesh
    if (this.planeModel && this.planeModel.root) {
      this.scene.remove(this.planeModel.root);
    }
    this.clearActivePassengers();
    this.stairsGroup.visible = false;

    const spec = FLIGHT_SCHEDULE[this.flightIndex % FLIGHT_SCHEDULE.length];
    this.flightIndex++;
    this.activeFlight = spec;
    this.feesPaidForFlight = false;

    this.planeModel = buildAircraftModel(spec.typeKey, spec.color);
    this.planeGroup = this.planeModel.root;
    this.scene.add(this.planeGroup);

    // Spawn on Southern Approach gliding North (-Z, yaw = 0) toward Runway 36
    const startZ = startClose ? 430 : 590;
    const startY = startClose ? 46 : 92;
    this.position.set(RUNWAY_X, startY, startZ);
    this.rotationY = 0; // Facing North (-Z)
    this.pitch = -0.08;
    this.speed = spec.typeKey === 'airliner' ? 42 : 38;
    this.phase = 'APPROACH';
    this.phaseTimer = 0;

    this.syncPlaneTransform();
  }

  syncPlaneTransform() {
    if (!this.planeGroup) return;
    this.planeGroup.position.copy(this.position);
    this.planeGroup.rotation.set(this.pitch, this.rotationY, 0, 'YXZ');

    // Toggle jet afterburner glow on takeoff/approach
    if (this.planeModel && this.planeModel.afterburners) {
      const showThrust = this.phase === 'TAKEOFF_CLIMB' || this.phase === 'APPROACH';
      for (const ab of this.planeModel.afterburners) {
        ab.visible = showThrust;
      }
    }
  }

  spawnPassenger(mode) {
    // Mix of suited Businessmen (35%) and regular male/female travelers (65%)
    const isExec = Math.random() < 0.35;
    const isFemale = !isExec && Math.random() < 0.5;
    const rig = createHumanoid({
      role: isExec ? 'businessman' : 'civilian',
      gender: isFemale ? 'female' : 'male'
    });

    const isAirliner = this.activeFlight.typeKey === 'airliner';
    const doorX = GATE_X - (isAirliner ? 5.2 : 3.4);
    const doorZ = GATE_Z + (isAirliner ? 2.4 : 1.6);
    const doorY = GROUND_Y + (isAirliner ? 2.25 : 1.55);
    const stairFootX = doorX - 4.4;
    const laneOffsetZ = (Math.random() - 0.5) * 3.6;

    const p = {
      rig,
      mode, // 'DEBOARD' | 'BOARD'
      stage: 0,
      pos: new THREE.Vector3(),
      yaw: 0,
      speed: 1.75 + Math.random() * 0.55,
      waypoints: []
    };

    if (mode === 'DEBOARD') {
      p.pos.set(doorX, doorY, doorZ);
      p.waypoints = [
        new THREE.Vector3(stairFootX, GROUND_Y, doorZ),
        new THREE.Vector3(stairFootX - 6, GROUND_Y, doorZ + laneOffsetZ),
        new THREE.Vector3(TERMINAL_DOOR_X, GROUND_Y, TERMINAL_DOOR_Z + laneOffsetZ * 0.6)
      ];
    } else {
      p.pos.set(TERMINAL_DOOR_X, GROUND_Y, TERMINAL_DOOR_Z + laneOffsetZ * 0.6);
      p.waypoints = [
        new THREE.Vector3(stairFootX - 4, GROUND_Y, doorZ + laneOffsetZ * 0.5),
        new THREE.Vector3(stairFootX, GROUND_Y, doorZ),
        new THREE.Vector3(doorX, doorY, doorZ)
      ];
    }

    rig.root.position.copy(p.pos);
    this.scene.add(rig.root);
    this.passengers.push(p);
  }

  payFlightFees() {
    if (this.feesPaidForFlight || !this.activeFlight) return;
    this.feesPaidForFlight = true;

    const econ = this.game?.economy;
    if (!econ) return;

    const fee = this.activeFlight.fee;
    const hangar = econ.businesses?.getById('escobar_hangar');
    const playerNearAirport = this.game?.player && this.game.layout?.isInsideAirport(
      this.game.player.position.x,
      this.game.player.position.z
    );

    if (hangar && hangar.owned) {
      const ownerCut = Math.round(fee * 0.65);
      const govCut = fee - ownerCut;
      hangar.safeBalance += ownerCut;
      hangar.totalEarned += ownerCut;
      econ.government.collectTax(govCut, `Airport Landing Fee (${this.activeFlight.flightNo})`);
      econ.stocks?.nudgeStock('FLYU', 0.015);
      econ.emitChanged();
      if (playerNearAirport && this.game?.hud) {
        this.game.hud.showToast(
          `${this.activeFlight.label} LANDED • +$${ownerCut.toLocaleString()} GATE FEES TO HANGAR SAFE`,
          3600
        );
      }
    } else {
      econ.government.collectTax(fee, `Airport Landing Fee (${this.activeFlight.flightNo})`);
      econ.stocks?.nudgeStock('FLYU', 0.012);
      if (playerNearAirport && this.game?.hud) {
        this.game.hud.showToast(
          `${this.activeFlight.label} ARRIVED AT GATE 1 • PASSENGERS DISEMBARKING`,
          3200
        );
      }
    }
  }

  stepAlongWaypoints(dt, targetSpeed, turnRate = 3.2) {
    if (this.wpIndex >= this.waypoints.length) return true;
    const wp = this.waypoints[this.wpIndex];
    const dx = wp.x - this.position.x;
    const dz = wp.z - this.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 2.2) {
      this.wpIndex++;
      return this.wpIndex >= this.waypoints.length;
    }

    const desiredYaw = yawFromDir(dx, dz);
    this.rotationY = lerpAngle(this.rotationY, desiredYaw, damp(turnRate, dt));
    this.speed += (targetSpeed - this.speed) * damp(3.5, dt);

    const step = Math.min(dist, this.speed * dt);
    this.position.x += (dx / dist) * step;
    this.position.z += (dz / dist) * step;
    this.position.y = GROUND_Y;
    return false;
  }

  updatePassengers(dt) {
    for (let i = this.passengers.length - 1; i >= 0; i--) {
      const p = this.passengers[i];
      const wp = p.waypoints[p.stage];
      if (!wp) {
        this.scene.remove(p.rig.root);
        this.passengers.splice(i, 1);
        continue;
      }

      const dx = wp.x - p.pos.x;
      const dy = wp.y - p.pos.y;
      const dz = wp.z - p.pos.z;
      const dist = Math.hypot(dx, dy, dz);

      if (dist < 0.35) {
        p.stage++;
        if (p.stage >= p.waypoints.length) {
          this.scene.remove(p.rig.root);
          this.passengers.splice(i, 1);
          continue;
        }
      } else {
        const step = Math.min(dist, p.speed * dt);
        p.pos.x += (dx / dist) * step;
        p.pos.y += (dy / dist) * step;
        p.pos.z += (dz / dist) * step;
        const hDist = Math.hypot(dx, dz);
        if (hDist > 0.05) {
          p.yaw = lerpAngle(p.yaw, yawFromDir(dx, dz), damp(10, dt));
        }
      }

      p.rig.root.position.copy(p.pos);
      p.rig.root.rotation.y = p.yaw;
      animateHumanoid(p.rig, dt, { moving: true, sprinting: false, aiming: false });
    }
  }

  updateAmbientTravelers(dt) {
    for (const t of this.ambientTravelers) {
      if (t.pauseTimer > 0) {
        t.pauseTimer -= dt;
        animateHumanoid(t.rig, dt, { moving: false, sprinting: false, aiming: false, checkingPhone: true });
        continue;
      }
      t.z += t.dir * t.speed * dt;
      if (t.z >= t.zMax) {
        t.z = t.zMax;
        t.dir = -1;
        t.pauseTimer = 2.0 + Math.random() * 3.5;
      } else if (t.z <= t.zMin) {
        t.z = t.zMin;
        t.dir = 1;
        t.pauseTimer = 2.0 + Math.random() * 3.5;
      }
      t.rig.root.position.set(t.x, GROUND_Y, t.z);
      t.rig.root.rotation.y = t.dir > 0 ? Math.PI : 0;
      animateHumanoid(t.rig, dt, { moving: true, sprinting: false, aiming: false });
    }
  }

  update(dt) {
    this.phaseTimer += dt;
    this.updateAmbientTravelers(dt);
    this.updatePassengers(dt);
    this.updateTerminalDoors(dt);

    if (!this.activeFlight) return;

    if (this.phase === 'APPROACH') {
      // Smooth glide down toward Runway 36 threshold (z = 240, y = GROUND_Y)
      const targetZ = 238;
      this.position.z -= this.speed * dt;
      const progress = clamp((590 - this.position.z) / (590 - targetZ), 0, 1);
      this.position.y = Math.max(GROUND_Y, 92 * Math.pow(1 - progress, 1.35) + GROUND_Y);
      // Flare nose gently right before touchdown
      this.pitch = progress > 0.85 ? 0.06 : -0.07;
      this.rotationY = 0;

      if (this.position.z <= targetZ) {
        this.position.y = GROUND_Y;
        this.pitch = 0;
        this.phase = 'LANDING_ROLL';
        this.phaseTimer = 0;
        // Subtle touchdown puff if effects available
        if (this.game?.effects?.createImpactSparks) {
          this.game.effects.createImpactSparks(this.position.clone());
        }
      }
    } else if (this.phase === 'LANDING_ROLL') {
      // Decelerate along Runway 36 from z = 238 to z = 112
      this.speed = Math.max(10, this.speed - 14.5 * dt);
      this.position.z -= this.speed * dt;
      this.position.y = GROUND_Y;
      this.pitch = 0;

      if (this.position.z <= 112) {
        this.phase = 'TAXI_TO_GATE';
        this.waypoints = [
          new THREE.Vector3(TAXIWAY_X, GROUND_Y, 112),
          new THREE.Vector3(TAXIWAY_X, GROUND_Y, GATE_Z),
          new THREE.Vector3(GATE_X, GROUND_Y, GATE_Z)
        ];
        this.wpIndex = 0;
      }
    } else if (this.phase === 'TAXI_TO_GATE') {
      const arrived = this.stepAlongWaypoints(dt, 9.5, 3.6);
      if (arrived) {
        this.phase = 'BOARDING';
        this.phaseTimer = 0;
        this.speed = 0;
        this.rotationY = Math.PI / 2; // Nose facing West (-X) toward Terminal
        this.boardingSubPhase = 'DEBOARD';
        this.spawnedCount = 0;
        this.spawnCooldown = 0.6;

        // Position mobile boarding stairs next to aircraft cabin door
        const isAirliner = this.activeFlight.typeKey === 'airliner';
        const doorX = GATE_X - (isAirliner ? 5.2 : 3.4);
        const doorZ = GATE_Z + (isAirliner ? 2.4 : 1.6);
        this.stairsGroup.position.set(doorX - 1.9, GROUND_Y, doorZ);
        this.stairsGroup.scale.setScalar(isAirliner ? 1.0 : 0.75);
        this.stairsGroup.visible = true;

        this.payFlightFees();
      }
    } else if (this.phase === 'BOARDING') {
      this.rotationY = lerpAngle(this.rotationY, Math.PI / 2, damp(5, dt));
      this.spawnCooldown -= dt;

      if (this.boardingSubPhase === 'DEBOARD') {
        if (this.spawnedCount < this.activeFlight.paxCount && this.spawnCooldown <= 0) {
          this.spawnPassenger('DEBOARD');
          this.spawnedCount++;
          this.spawnCooldown = 0.75 + Math.random() * 0.45;
        }
        if (this.spawnedCount >= this.activeFlight.paxCount && this.passengers.length === 0) {
          this.boardingSubPhase = 'BOARD';
          this.spawnedCount = 0;
          this.spawnCooldown = 0.8;
        }
      } else if (this.boardingSubPhase === 'BOARD') {
        if (this.spawnedCount < this.activeFlight.paxCount && this.spawnCooldown <= 0) {
          this.spawnPassenger('BOARD');
          this.spawnedCount++;
          this.spawnCooldown = 0.75 + Math.random() * 0.45;
        }
        if (this.spawnedCount >= this.activeFlight.paxCount && this.passengers.length === 0) {
          this.boardingSubPhase = 'DONE';
          this.phaseTimer = 0;
        }
      } else if (this.boardingSubPhase === 'DONE' && this.phaseTimer > 1.4) {
        // Retract boarding stairs and taxi out to Runway 18 for southbound takeoff
        this.stairsGroup.visible = false;
        this.phase = 'TAXI_TO_RUNWAY';
        this.waypoints = [
          new THREE.Vector3(TAXIWAY_X, GROUND_Y, GATE_Z),
          new THREE.Vector3(TAXIWAY_X, GROUND_Y, 108),
          new THREE.Vector3(RUNWAY_X, GROUND_Y, 108),
          new THREE.Vector3(RUNWAY_X, GROUND_Y, 118)
        ];
        this.wpIndex = 0;
      }
    } else if (this.phase === 'TAXI_TO_RUNWAY') {
      const arrived = this.stepAlongWaypoints(dt, 9.5, 3.6);
      if (arrived) {
        this.phase = 'TAKEOFF_CLIMB';
        this.phaseTimer = 0;
        this.rotationY = Math.PI; // Facing South (+Z) down Runway 18
        this.speed = 10;
      }
    } else if (this.phase === 'TAKEOFF_CLIMB') {
      this.rotationY = lerpAngle(this.rotationY, Math.PI, damp(6, dt));
      const maxSpd = this.activeFlight.typeKey === 'airliner' ? 56 : 62;
      this.speed = Math.min(maxSpd, this.speed + 13.5 * dt);
      this.position.z += this.speed * dt;

      if (this.position.z > 218) {
        // Rotate nose up and climb out smoothly over southern ocean
        this.pitch = Math.min(0.24, this.pitch + 0.20 * dt);
        this.position.y += this.speed * Math.sin(this.pitch) * dt;
      } else {
        this.position.y = GROUND_Y;
        this.pitch = 0;
      }

      if (this.position.z > 640 || this.position.y > 145) {
        this.startNextFlight(false);
      }
    }

    this.syncPlaneTransform();
  }
}
