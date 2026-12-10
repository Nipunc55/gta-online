import * as THREE from 'three';
import { createHumanoid, animateHumanoid } from './HumanoidModel.js';
import { Vehicle } from './Vehicle.js';
import { CARTEL_ISLAND } from '../world/CityLayout.js';
import { clamp, lerpAngle, wrapAngle, damp, yawFromDir } from '../core/MathUtils.js';

const BOSS_PALETTE = {
  skin: 0xc68652,
  hair: 0x1c1512,
  top: 0xf8fafc,
  jacket: 0x1c1917,
  trim: 0xfacc15,
  bottom: 0x1c1917,
  shoes: 0x14161a
};

const BODYGUARD_PALETTE = {
  skin: 0x9b684b,
  hair: 0x181412,
  top: 0xe2e8f0,
  jacket: 0x1e293b,
  trim: 0xdc2626,
  bottom: 0x0f172a,
  shoes: 0x14161a
};

const CARTEL_GUARD_PALETTE_A = {
  skin: 0xc68652,
  hair: 0x1c1512,
  top: 0x3f4f36,
  jacket: 0x2f3b28,
  trim: 0xb91c1c,
  bottom: 0x1f2421,
  shoes: 0x18181b
};

const CARTEL_GUARD_PALETTE_B = {
  skin: 0xd8a382,
  hair: 0x2c1b18,
  top: 0x292524,
  jacket: 0x363b2d,
  trim: 0x991b1b,
  bottom: 0x262626,
  shoes: 0x14161a
};

const ESCORT_OUTFITS = [
  0x9b111e,
  0x4a148c,
  0xc2185b,
  0xd4af37,
  0x0d47a1
];

/**
 * Isla Perdida Cartel Drug Empire AI & Raid Controller:
 * - Lazy-spawns only while CartelIsland detail is loaded; despawns cleanly on departure.
 * - Roster: El Patron (3F Boss) + 2 Elite Bodyguards, 5 VIP Lounge Escorts (2F/3F),
 *   5 Static Compound/Airstrip Guards, 4 Watchtower Snipers, 4 Foot Patrol Guards,
 *   and 2 Autonomous Off-Road Patrol Jeeps that dismount reinforcements on contact.
 * - Includes 3F Open Steel Vault ($25,000 raid loot once El Patron is eliminated).
 */
export class CartelSystem {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.layout = game.layout;
    this.colliders = game.colliders;
    this.audio = game.audio;
    this.pedestrians = game.pedestrians;
    this.effects = game.effects;

    this.isActive = false;
    this.npcs = [];
    this.patrolJeeps = [];
    this.boss = null;
    this.bossKilled = false;
    this.vaultLooted = false;
    this.vaultBeacon = null;
    this.raidCooldown = 0;
    this.introCutscenePlayed = false;
  }

  replayIntroCutscene() {
    if (!this.isActive || !this.game?.cutscene) return false;
    this.introCutscenePlayed = true;
    this.game.cutscene.playIslaPerdidaIntro();
    return true;
  }

  getActiveVehicles() {
    const out = [];
    for (let i = 0; i < this.patrolJeeps.length; i++) {
      const v = this.patrolJeeps[i]?.vehicle;
      if (v) out.push(v);
    }
    return out;
  }

  update(dt, allCars = []) {
    const island = this.game?.cartelIsland;
    if (!island) return;

    const ready =
      island.detailState === 'loaded' &&
      island.manifest &&
      island.hqManifest &&
      island.jungleManifest;

    if (!this.isActive) {
      if (this.raidCooldown > 0) {
        this.raidCooldown = Math.max(0, this.raidCooldown - dt);
      }
      if (ready && this.raidCooldown <= 0) {
        this.spawnCartel();
      }
      return;
    }

    if (island.detailState !== 'loaded') {
      this.despawnCartel();
      return;
    }

    const player = this.game.player;
    if (!player) return;

    // 0. Trigger first-approach Isla Perdida recon cutscene (< 420m) in Story Mode
    if (!this.introCutscenePlayed) {
      if (this.game.saveManager?.hasDiscoveredIslaPerdida?.()) {
        this.introCutscenePlayed = true;
      } else if (
        this.game.gameMode === 'story' &&
        player.isAlive &&
        this.game.cutscene &&
        !this.game.cutscene.isPlaying
      ) {
        const distToIsland = Math.hypot(
          player.position.x - CARTEL_ISLAND.cx,
          player.position.z - CARTEL_ISLAND.cz
        );
        if (distToIsland < 420) {
          this.introCutscenePlayed = true;
          this.game.saveManager?.markIslaPerdidaDiscovered?.();
          this.game.cutscene.playIslaPerdidaIntro();
          return;
        }
      }
    }

    // 1. Update Vault Beacon spin & glow
    if (this.vaultBeacon && !this.vaultLooted) {
      this.vaultBeacon.rotation.y += dt * (this.bossKilled ? 2.8 : 1.1);
      this.vaultBeacon.position.y = this._vaultBeaconBaseY + Math.sin(performance.now() * 0.004) * 0.12;
      if (this.vaultBeacon.material) {
        this.vaultBeacon.material.color.setHex(this.bossKilled ? 0xfacc15 : 0xd97706);
        this.vaultBeacon.material.emissive.setHex(this.bossKilled ? 0xca8a04 : 0x78350f);
      }
    }

    // 2. Update Off-Road Patrol Jeeps along manifest.roadLoop
    this._updatePatrolJeeps(dt, player);

    // 3. Update Cartel NPCs (Guards, Snipers, Patrols, Escorts, Boss)
    for (let i = 0; i < this.npcs.length; i++) {
      const p = this.npcs[i];
      if (!p || p.state === 'DEAD' || p.state === 'RAGDOLL' || p.state === 'CARRIED' || p.state === 'IN_TRUNK') {
        continue;
      }
      this._updateNPC(p, dt, player, allCars);
    }
  }

  spawnCartel() {
    if (this.isActive) return;
    const island = this.game.cartelIsland;
    const manifest = island?.manifest;
    const hq = island?.hqManifest;
    const jungle = island?.jungleManifest;
    if (!manifest || !hq || !jungle) return;

    this.isActive = true;
    this.bossKilled = false;
    this.vaultLooted = false;
    this.boss = null;

    const cx = CARTEL_ISLAND.cx;
    const cz = CARTEL_ISLAND.cz;

    // 1. El Patron (3F Drug Lord Boss) + 2 Elite Bodyguards
    const bossAnchor = hq.anchors?.bossOffice || { x: 0, y: 18.15, z: 7.4, rotY: Math.PI };
    this.boss = this._spawnCartelNPC({
      x: cx + bossAnchor.x,
      y: bossAnchor.y,
      z: cz + bossAnchor.z,
      yaw: bossAnchor.rotY ?? Math.PI,
      role: 'gang',
      humanoidOpts: { gender: 'male', palette: BOSS_PALETTE },
      cartelRole: 'boss',
      health: 350,
      customCashDrop: 15000,
      weaponType: 'rifle',
      stayOnPost: false,
      aggroRange: 26,
      shootRange: 30
    });

    for (const [bx, bz] of [[-3.2, 5.2], [3.2, 5.2]]) {
      this._spawnCartelNPC({
        x: cx + bx,
        y: bossAnchor.y,
        z: cz + bz,
        yaw: Math.PI,
        role: 'bodyguard',
        humanoidOpts: { gender: 'male', palette: BODYGUARD_PALETTE },
        cartelRole: 'bodyguard',
        health: 160,
        customCashDrop: 600,
        weaponType: 'smg',
        stayOnPost: false,
        aggroRange: 24,
        shootRange: 28
      });
    }

    // 2. 5 VIP Lounge Companions / Escorts (2F Bar, Lounge, Suites & 3F Terrace)
    const loungeSpots = hq.anchors?.loungeSpots || [];
    for (let i = 0; i < loungeSpots.length; i++) {
      const s = loungeSpots[i];
      this._spawnCartelNPC({
        x: cx + s.x,
        y: s.y,
        z: cz + s.z,
        yaw: s.rotY ?? 0,
        role: 'nightwalker',
        humanoidOpts: { gender: 'female', outfit: 'night_hooker', shirtColor: ESCORT_OUTFITS[i % ESCORT_OUTFITS.length] },
        cartelRole: 'escort',
        health: 75,
        customCashDrop: 80,
        weaponType: null,
        stayOnPost: true
      });
    }
    // 5th Escort on 3F North Lookout Terrace
    this._spawnCartelNPC({
      x: cx - 4.0,
      y: 18.15,
      z: cz - 14.5,
      yaw: Math.PI,
      role: 'nightwalker',
      humanoidOpts: { gender: 'female', outfit: 'night_hooker', shirtColor: ESCORT_OUTFITS[4] },
      cartelRole: 'escort',
      health: 75,
      customCashDrop: 80,
      weaponType: null,
      stayOnPost: true
    });

    // 3. 5 Static Compound & Airstrip Guards
    const guardPosts = [
      ...(hq.anchors?.guardPosts || []),
      { x: -146.0, y: 2.2, z: -3.5, rotY: -Math.PI / 2 } // Airstrip Hangar Guard
    ];
    guardPosts.forEach((gp, idx) => {
      this._spawnCartelNPC({
        x: cx + gp.x,
        y: gp.y,
        z: cz + gp.z,
        yaw: gp.rotY ?? Math.PI,
        role: 'gang',
        humanoidOpts: { gender: 'male', palette: idx % 2 === 0 ? CARTEL_GUARD_PALETTE_A : CARTEL_GUARD_PALETTE_B },
        cartelRole: 'guard',
        health: 125,
        customCashDrop: 450,
        weaponType: idx % 2 === 0 ? 'smg' : 'rifle',
        stayOnPost: false,
        aggroRange: 28,
        shootRange: 34
      });
    });

    // 4. 4 Elevated Watchtower Sniper / Lookout Guards
    const towers = jungle.watchtowerPlatforms || [];
    towers.forEach((wt, idx) => {
      this._spawnCartelNPC({
        x: cx + wt.x,
        y: wt.y,
        z: cz + wt.z,
        yaw: wt.rotY ?? 0,
        role: 'gang',
        humanoidOpts: { gender: 'male', palette: idx % 2 === 0 ? CARTEL_GUARD_PALETTE_B : CARTEL_GUARD_PALETTE_A },
        cartelRole: 'watchtower',
        health: 115,
        customCashDrop: 500,
        weaponType: 'rifle',
        stayOnPost: true,
        aggroRange: 58,
        shootRange: 62
      });
    });

    // 5. 4 Closed-Loop Foot Patrol Guards
    const footLoops = [
      [[-142, -36], [-142, 22], [-139, 70], [-139, -36]],           // Airstrip perimeter
      [[-18, -20], [18, -20], [18, 16], [-18, 16]],                 // HQ courtyard
      [[152, -70], [190, -70], [162, -70], [148, -62]],             // Smuggling dock
      [[0, -82], [0, -56], [0, -34], [-22, -46], [0, -64]]          // HQ north approach ramp
    ];
    footLoops.forEach((loop, idx) => {
      const worldLoop = loop.map(([lx, lz]) => ({ x: cx + lx, z: cz + lz }));
      const start = worldLoop[0];
      const gy = this.layout.getGroundHeight(start.x, start.z, 10.0);
      this._spawnCartelNPC({
        x: start.x,
        y: gy,
        z: start.z,
        yaw: 0,
        role: 'gang',
        humanoidOpts: { gender: 'male', palette: idx % 2 === 0 ? CARTEL_GUARD_PALETTE_A : CARTEL_GUARD_PALETTE_B },
        cartelRole: 'patrol',
        health: 120,
        customCashDrop: 450,
        weaponType: 'smg',
        stayOnPost: false,
        patrolLoop: worldLoop,
        aggroRange: 30,
        shootRange: 34
      });
    });

    // 6. 2 Off-Road Patrol Jeeps cruising manifest.roadLoop
    const roadLoop = manifest.roadLoop || [];
    if (roadLoop.length >= 6) {
      this._spawnPatrolJeep(roadLoop, 1, 0x262c30);
      this._spawnPatrolJeep(roadLoop, Math.floor(roadLoop.length / 2), 0x7c3a27);
    }

    // 7. 3F Steel Vault Loot Beacon
    const vault = hq.anchors?.vaultSafe || { x: -11.2, y: 18.15, z: 9.2 };
    const beaconGeo = new THREE.OctahedronGeometry(0.42, 0);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      emissive: 0x78350f,
      roughness: 0.25,
      metalness: 0.7
    });
    this.vaultBeacon = new THREE.Mesh(beaconGeo, beaconMat);
    this._vaultBeaconBaseY = vault.y + 1.35;
    this.vaultBeacon.position.set(cx + vault.x, this._vaultBeaconBaseY, cz + vault.z);
    this.scene.add(this.vaultBeacon);
  }

  _spawnCartelNPC(cfg) {
    const rig = createHumanoid({ role: cfg.role, ...cfg.humanoidOpts });

    if (cfg.weaponType) {
      const isRifle = cfg.weaponType === 'rifle';
      const isSmg = cfg.weaponType === 'smg';
      const gunGeo = isRifle
        ? new THREE.BoxGeometry(0.065, 0.16, 0.56)
        : (isSmg ? new THREE.BoxGeometry(0.065, 0.16, 0.34) : new THREE.BoxGeometry(0.06, 0.11, 0.24));
      const gun = new THREE.Mesh(
        gunGeo,
        new THREE.MeshStandardMaterial({ color: 0x1e2428, metalness: 0.8, roughness: 0.3 })
      );
      gun.position.set(0, -0.02, isRifle ? -0.22 : (isSmg ? -0.12 : -0.10));
      rig.weaponSocket.add(gun);
    }

    const pos = new THREE.Vector3(cfg.x, cfg.y, cfg.z);
    rig.root.position.copy(pos);
    rig.root.rotation.set(0, cfg.yaw, 0);
    this.scene.add(rig.root);

    const npc = {
      rig,
      rigOpts: { role: cfg.role, ...cfg.humanoidOpts },
      mesh: rig.root,
      role: cfg.role,
      weaponType: cfg.weaponType,
      position: pos,
      velocity: new THREE.Vector3(),
      rotationY: cfg.yaw,
      health: cfg.health,
      maxHealth: cfg.health,
      state: cfg.cartelRole === 'escort' ? 'IDLE' : 'GUARD',
      walkSpeed: 1.85,
      runSpeed: 4.8,
      stateTimer: 0,
      shootCooldown: 0.45 + Math.random() * 0.55,
      punchCooldown: 0,
      punchTimer: 0,
      dodgeTimer: 0,
      burstCount: 0,
      isMissionActor: true,
      isCartelNPC: true,
      isCartelHostile: cfg.cartelRole !== 'escort',
      isCartelBoss: cfg.cartelRole === 'boss',
      cartelRole: cfg.cartelRole,
      homePos: pos.clone(),
      homeYaw: cfg.yaw,
      fixedY: cfg.cartelRole === 'watchtower' ? cfg.y : null,
      stayOnPost: !!cfg.stayOnPost,
      patrolLoop: cfg.patrolLoop || null,
      patrolIdx: 1,
      patrolPause: 0,
      aggroRange: cfg.aggroRange ?? 28,
      shootRange: cfg.shootRange ?? 34,
      customCashDrop: cfg.customCashDrop ?? 400,
      alerted: false,
      cowerTimer: 0,
      onDamaged: (self) => {
        if (self.isCartelHostile) {
          self.alerted = true;
          self.state = 'COMBAT';
          this._alertNearby(self.position, 34);
        } else {
          self.alerted = true;
          self.cowerTimer = 16;
        }
      },
      onGunshotHeard: (self, origin) => {
        if (self.isCartelHostile) {
          if (Math.abs(origin.y - self.position.y) < 12) {
            self.alerted = true;
            self.state = 'COMBAT';
          }
        } else {
          self.alerted = true;
          self.cowerTimer = 14;
        }
      },
      onKilled: (self) => {
        if (self.isCartelBoss && !this.bossKilled) {
          this.bossKilled = true;
          this.game.audio?.play?.('pickup', 1.0);
          this.game.hud?.showToast('EL PATRON ELIMINATED! LOOT THE 3F STEEL VAULT ($25,000)!', 4500);
        }
      }
    };

    this.npcs.push(npc);
    if (this.pedestrians?.pedestrians) {
      this.pedestrians.pedestrians.push(npc);
    }
    return npc;
  }

  _spawnPatrolJeep(roadLoop, startIdx, colorHex) {
    const cx = CARTEL_ISLAND.cx;
    const cz = CARTEL_ISLAND.cz;
    const wp = roadLoop[startIdx];
    const nextWp = roadLoop[(startIdx + 1) % roadLoop.length];
    const wx = cx + wp[0];
    const wz = cz + wp[1];
    const heading = yawFromDir(nextWp[0] - wp[0], nextWp[1] - wp[1]);

    const vehicle = new Vehicle(
      this.scene,
      this.layout,
      this.colliders,
      this.audio,
      'jeep',
      wx,
      wz,
      heading,
      colorHex
    );
    vehicle.isCartelPatrol = true;
    vehicle.driver = 'cartel';

    this.patrolJeeps.push({
      vehicle,
      roadLoop,
      wpIdx: (startIdx + 1) % roadLoop.length,
      alerted: false,
      dismounted: false
    });
  }

  _alertNearby(origin, radius = 32) {
    for (let i = 0; i < this.npcs.length; i++) {
      const other = this.npcs[i];
      if (!other || other.state === 'DEAD' || other.state === 'RAGDOLL') continue;
      const d = other.position.distanceTo(origin);
      if (d > radius) continue;
      if (other.isCartelHostile) {
        if (Math.abs(other.position.y - origin.y) < 12) {
          other.alerted = true;
          other.state = 'COMBAT';
        }
      } else {
        other.alerted = true;
        other.cowerTimer = 14;
      }
    }
  }

  _updatePatrolJeeps(dt, player) {
    const cx = CARTEL_ISLAND.cx;
    const cz = CARTEL_ISLAND.cz;

    for (let i = 0; i < this.patrolJeeps.length; i++) {
      const p = this.patrolJeeps[i];
      const v = p.vehicle;
      if (!v || v.isDestroyed) continue;

      // If player commandeered the patrol Jeep, release AI control
      if (v.driver === 'player') {
        p.dismounted = true;
        continue;
      }

      if (p.dismounted) {
        v.stepPhysics(dt, null, this.effects);
        continue;
      }

      const distToPlayer = Math.hypot(v.position.x - player.position.x, v.position.z - player.position.z);
      const damaged = v.health < v.maxHealth - 10;
      const playerFiringNear = player.isAiming && distToPlayer < 26;
      const spotPlayer = distToPlayer < 30 && player.isAlive && (
        !this.colliders || this.colliders.hasLineOfSight(
          v.position.x, v.position.y + 1.5, v.position.z,
          player.position.x, player.position.y + 1.2, player.position.z
        )
      );

      if (!p.alerted && (damaged || playerFiringNear || spotPlayer)) {
        p.alerted = true;
      }

      if (p.alerted) {
        v.stepPhysics(dt, { throttle: 0, steer: 0, handbrake: true }, this.effects);
        if (Math.abs(v.speed) < 3.5) {
          p.dismounted = true;
          v.driver = null;
          this._dismountJeepGuards(v);
        }
        continue;
      }

      // Autonomous dirt-loop steering
      const wp = p.roadLoop[p.wpIdx];
      const tx = cx + wp[0];
      const tz = cz + wp[1];
      const dx = tx - v.position.x;
      const dz = tz - v.position.z;
      if (Math.hypot(dx, dz) < 10.5) {
        p.wpIdx = (p.wpIdx + 1) % p.roadLoop.length;
      }
      const targetYaw = yawFromDir(dx, dz);
      const diff = wrapAngle(targetYaw - v.rotationY);
      const steer = clamp(diff * 1.8, -1, 1);
      const targetSpeed = Math.abs(diff) > 0.65 ? 5.8 : 9.2;
      const throttle = v.speed < targetSpeed ? 0.55 : 0.0;
      v.stepPhysics(dt, { throttle, steer, handbrake: false }, this.effects);
    }
  }

  _dismountJeepGuards(vehicle) {
    const rightX = Math.cos(vehicle.rotationY);
    const rightZ = -Math.sin(vehicle.rotationY);
    for (const side of [-1.75, 1.75]) {
      const gx = vehicle.position.x + rightX * side;
      const gz = vehicle.position.z + rightZ * side;
      const gy = this.layout.getGroundHeight(gx, gz, vehicle.position.y);
      const guard = this._spawnCartelNPC({
        x: gx,
        y: gy,
        z: gz,
        yaw: vehicle.rotationY,
        role: 'gang',
        humanoidOpts: { gender: 'male', palette: side < 0 ? CARTEL_GUARD_PALETTE_A : CARTEL_GUARD_PALETTE_B },
        cartelRole: 'patrol',
        health: 120,
        customCashDrop: 450,
        weaponType: 'smg',
        stayOnPost: false,
        aggroRange: 42,
        shootRange: 38
      });
      guard.alerted = true;
      guard.state = 'COMBAT';
    }
    this.game.hud?.showToast('CARTEL PATROL JEEP DISMOUNTED!', 2400);
  }

  _updateNPC(p, dt, player, allCars) {
    const playerPos = player.position;
    const dx = playerPos.x - p.position.x;
    const dz = playerPos.z - p.position.z;
    const distXZ = Math.hypot(dx, dz);
    const dyAbs = Math.abs(playerPos.y - p.position.y);

    // VIP Lounge Escorts (unarmed, cower when danger happens nearby)
    if (!p.isCartelHostile) {
      if (p.alerted) {
        p.cowerTimer -= dt;
        if (p.cowerTimer <= 0) p.alerted = false;
      } else if (player.isAiming && distXZ < 12 && dyAbs < 3.0 && player.isAlive) {
        p.alerted = true;
        p.cowerTimer = 8;
      }

      if (p.alerted) {
        p.rotationY = lerpAngle(p.rotationY, yawFromDir(-dx, -dz), damp(6, dt));
        p.mesh.position.copy(p.position);
        p.mesh.rotation.set(0, p.rotationY, 0);
        animateHumanoid(p.rig, dt, { handsUp: true, moving: false });
      } else {
        p.rotationY = lerpAngle(p.rotationY, p.homeYaw, damp(4, dt));
        p.mesh.position.copy(p.position);
        p.mesh.rotation.set(0, p.rotationY, 0);
        animateHumanoid(p.rig, dt, {
          sassyIdle: true,
          moving: false,
          lookYaw: Math.sin(performance.now() * 0.0014 + p.homePos.x) * 0.25
        });
      }
      return;
    }

    // Hostile Vision & Aggro Detection
    if (!p.alerted && player.isAlive && distXZ < p.aggroRange) {
      const yLimit = p.cartelRole === 'watchtower' ? 20.0 : 5.5;
      if (dyAbs < yLimit) {
        const fwdX = -Math.sin(p.rotationY);
        const fwdZ = -Math.cos(p.rotationY);
        const dot = distXZ > 0.01 ? (dx * fwdX + dz * fwdZ) / distXZ : 1.0;
        if (distXZ < 9.5 || dot > 0.40) {
          const hasLOS = !this.colliders || this.colliders.hasLineOfSight(
            p.position.x, p.position.y + 1.4, p.position.z,
            playerPos.x, playerPos.y + 1.25, playerPos.z
          );
          if (hasLOS) {
            p.alerted = true;
            p.state = 'COMBAT';
            this._alertNearby(p.position, 26);
          }
        }
      }
    }

    let moving = false;
    let sprinting = false;
    let aiming = false;
    let aimPitch = 0;

    if (p.alerted && player.isAlive) {
      p.state = 'COMBAT';
      aiming = true;
      p.rotationY = lerpAngle(p.rotationY, yawFromDir(dx, dz), damp(10, dt));
      aimPitch = clamp(Math.atan2(playerPos.y - p.position.y, Math.max(1.0, distXZ)), -0.65, 0.65);

      const fx = -Math.sin(p.rotationY);
      const fz = -Math.cos(p.rotationY);
      const rx = Math.cos(p.rotationY);
      const rz = -Math.sin(p.rotationY);

      if (!p.stayOnPost && dyAbs < 3.5) {
        let stepX = 0;
        let stepZ = 0;
        if (distXZ > 14.5) {
          moving = true;
          sprinting = distXZ > 24.0;
          const spd = sprinting ? p.runSpeed * 0.85 : p.walkSpeed * 1.25;
          stepX = fx * spd * dt;
          stepZ = fz * spd * dt;
        } else if (distXZ < 7.0) {
          moving = true;
          stepX = -fx * p.walkSpeed * dt;
          stepZ = -fz * p.walkSpeed * dt;
        } else {
          const strafe = Math.sin(performance.now() * 0.0016 + p.homePos.x);
          if (Math.abs(strafe) > 0.55) {
            moving = true;
            stepX = rx * Math.sign(strafe) * (p.walkSpeed * 0.65) * dt;
            stepZ = rz * Math.sign(strafe) * (p.walkSpeed * 0.65) * dt;
          }
        }

        if (moving) {
          const candX = p.position.x + stepX;
          const candZ = p.position.z + stepZ;
          const nextGround = this.layout.getGroundHeight(candX, candZ, p.position.y);
          // Prevent guards on 2F/3F balconies/atriums from walking off ledges
          if (Math.abs(nextGround - p.position.y) < 1.2) {
            p.position.x = candX;
            p.position.z = candZ;
            if (this.colliders) this.colliders.resolveCircle(p.position, 0.38, 1.8);
            p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z, p.position.y);
          } else {
            moving = false;
          }
        }
      }

      // Firing bursts
      p.shootCooldown -= dt;
      const dist3D = Math.hypot(dx, playerPos.y - p.position.y, dz);
      if (p.shootCooldown <= 0 && dist3D < p.shootRange) {
        const isRifle = p.weaponType === 'rifle';
        p.shootCooldown = (p.isCartelBoss ? 0.38 : (isRifle ? 0.68 : 0.52)) + Math.random() * 0.38;
        const hasLOS = !this.colliders || this.colliders.hasLineOfSight(
          p.position.x, p.position.y + 1.38, p.position.z,
          playerPos.x, playerPos.y + 1.20, playerPos.z
        );
        if (hasLOS) {
          const vol = clamp(1 - dist3D / 55, 0.15, 0.85);
          this.audio?.play?.('gunshot', vol, false);
          if (this.effects) {
            const muzzle = new THREE.Vector3(p.position.x + fx * 0.65, p.position.y + 1.38, p.position.z + fz * 0.65);
            this.effects.spawnTracer(muzzle, new THREE.Vector3(
              playerPos.x + (Math.random() - 0.5) * 1.1,
              playerPos.y + 1.1 + (Math.random() - 0.5) * 0.5,
              playerPos.z + (Math.random() - 0.5) * 1.1
            ));
          }
          const baseAcc = p.isCartelBoss ? 0.68 : (isRifle ? 0.60 : 0.52);
          const hitChance = clamp(baseAcc - dist3D * 0.009, 0.14, 0.64);
          if (Math.random() < hitChance) {
            const dmg = p.isCartelBoss ? 9 : (isRifle ? 8 : 6);
            if (player.inVehicle && player.currentVehicle) {
              player.currentVehicle.takeDamage(dmg, this.effects);
            } else {
              player.takeDamage(dmg, 'cartel');
            }
          }
        }
      }
    } else if (p.patrolLoop && p.patrolLoop.length > 1) {
      // Closed-loop patrol walking with waypoint scans
      if (p.patrolPause > 0) {
        p.patrolPause -= dt;
      } else {
        const wp = p.patrolLoop[p.patrolIdx];
        const wdx = wp.x - p.position.x;
        const wdz = wp.z - p.position.z;
        const wd = Math.hypot(wdx, wdz);
        if (wd < 1.2) {
          p.patrolIdx = (p.patrolIdx + 1) % p.patrolLoop.length;
          p.patrolPause = 2.0;
        } else {
          moving = true;
          p.rotationY = lerpAngle(p.rotationY, yawFromDir(wdx, wdz), damp(7, dt));
          p.position.x += (-Math.sin(p.rotationY)) * p.walkSpeed * dt;
          p.position.z += (-Math.cos(p.rotationY)) * p.walkSpeed * dt;
          if (this.colliders) this.colliders.resolveCircle(p.position, 0.38, 1.8);
          p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z, p.position.y);
        }
      }
    } else {
      // Static guard / watchtower lookout scan
      p.rotationY = lerpAngle(p.rotationY, p.homeYaw, damp(4, dt));
      if (p.fixedY !== null) {
        p.position.y = p.fixedY;
      } else {
        p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z, p.position.y);
      }
    }

    // Avoid being run over silently by checking nearby moving vehicles
    if (allCars && p.fixedY === null) {
      for (let c = 0; c < allCars.length; c++) {
        const car = allCars[c];
        if (!car || car.isDestroyed || Math.abs(car.speed) < 5) continue;
        if (Math.abs(car.position.y - p.position.y) > 2.0) continue;
        const cdx = p.position.x - car.position.x;
        const cdz = p.position.z - car.position.z;
        if (cdx * cdx + cdz * cdz < 6.0 && !p.alerted) {
          p.alerted = true;
          p.state = 'COMBAT';
        }
      }
    }

    p.mesh.position.copy(p.position);
    p.mesh.rotation.set(0, p.rotationY, 0);
    animateHumanoid(p.rig, dt, {
      moving,
      sprinting,
      aiming,
      aimPitch,
      speed: moving ? (sprinting ? p.runSpeed : p.walkSpeed) : 0,
      lookYaw: (!moving && !aiming) ? Math.sin(performance.now() * 0.0012 + p.homePos.z) * 0.35 : 0
    });
  }

  handleInteraction() {
    if (!this.isActive || this.vaultLooted) return false;
    const vault = this.game?.cartelIsland?.hqManifest?.anchors?.vaultSafe;
    const player = this.game?.player;
    if (!vault || !player || player.inVehicle) return false;

    const vx = CARTEL_ISLAND.cx + vault.x;
    const vz = CARTEL_ISLAND.cz + vault.z;
    const dXZ = Math.hypot(player.position.x - vx, player.position.z - vz);
    const dY = Math.abs(player.position.y - vault.y);
    if (dXZ > 3.5 || dY > 2.0) return false;

    if (!this.bossKilled) {
      this.game.hud?.showActionPrompt('VAULT LOCKED — ELIMINATE EL PATRON IN THE 3F BOSS OFFICE FIRST!');
      return true;
    }

    this.game.hud?.showActionPrompt('PRESS [E] TO LOOT CARTEL VAULT ($25,000 CASH & GOLD)');
    if (this.game.input?.wasKeyJustPressed('KeyE')) {
      this.vaultLooted = true;
      player.addCash(25000);
      this.audio?.play?.('pickup', 1.0);
      if (this.vaultBeacon) {
        this.vaultBeacon.visible = false;
      }
      this.game.hud?.showToast('CARTEL VAULT LOOTED! +$25,000 — ESCAPE VIA ROOFTOP HELIPAD!', 4500);
      this.game.saveManager?.save?.();
    }
    return true;
  }

  despawnCartel() {
    if (!this.isActive) return;

    const pedArr = this.pedestrians?.pedestrians;
    for (let i = 0; i < this.npcs.length; i++) {
      const p = this.npcs[i];
      if (!p) continue;
      if (p.mesh && p.mesh.parent) {
        this.scene.remove(p.mesh);
      }
      if (pedArr) {
        const idx = pedArr.indexOf(p);
        if (idx !== -1) pedArr.splice(idx, 1);
      }
    }
    this.npcs = [];
    this.boss = null;

    for (let i = 0; i < this.patrolJeeps.length; i++) {
      const v = this.patrolJeeps[i]?.vehicle;
      if (!v) continue;
      if (v.driver !== 'player' && !v.isOccupied) {
        if (v.mesh && v.mesh.parent) {
          this.scene.remove(v.mesh);
        }
      }
    }
    this.patrolJeeps = [];

    if (this.vaultBeacon) {
      if (this.vaultBeacon.parent) this.scene.remove(this.vaultBeacon);
      this.vaultBeacon.geometry?.dispose?.();
      this.vaultBeacon.material?.dispose?.();
      this.vaultBeacon = null;
    }

    this.isActive = false;
    if (this.vaultLooted) {
      this.raidCooldown = 60.0;
    }
  }
}
