import * as THREE from 'three';
import { createHumanoid, animateHumanoid } from '../entities/HumanoidModel.js';
import { Vehicle } from '../entities/Vehicle.js';
import { lerp, lerpAngle, damp, clamp } from '../core/MathUtils.js';

function createWeaponMeshesForSocket(socket) {
  const gunMetal = new THREE.MeshStandardMaterial({ color: 0x22262b, metalness: 0.8, roughness: 0.3 });
  const darkGrip = new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.85 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6e4225, roughness: 0.7 });

  const pistol = new THREE.Group();
  const pSlide = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.08, 0.26), gunMetal);
  pSlide.position.set(0, 0.04, -0.10);
  const pGrip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.07), darkGrip);
  pGrip.position.set(0, -0.04, -0.02);
  pGrip.rotation.x = -0.2;
  pistol.add(pSlide, pGrip);

  const smg = new THREE.Group();
  const sBody = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.10, 0.34), gunMetal);
  sBody.position.set(0, 0.04, -0.12);
  const sMag = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.20, 0.06), darkGrip);
  sMag.position.set(0, -0.09, -0.12);
  smg.add(sBody, sMag);

  const shotgun = new THREE.Group();
  const shBarrel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.68), gunMetal);
  shBarrel.position.set(0, 0.04, -0.28);
  const shPump = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.065, 0.22), woodMat);
  shPump.position.set(0, 0.01, -0.32);
  const shStock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.11, 0.22), woodMat);
  shStock.position.set(0, -0.01, 0.04);
  shotgun.add(shBarrel, shPump, shStock);

  const rifle = new THREE.Group();
  const rBody = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.10, 0.62), gunMetal);
  rBody.position.set(0, 0.04, -0.24);
  const rMag = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.18, 0.075), darkGrip);
  rMag.position.set(0, -0.08, -0.20);
  rMag.rotation.x = 0.2;
  const rStock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.10, 0.20), darkGrip);
  rStock.position.set(0, 0.02, 0.05);
  rifle.add(rBody, rMag, rStock);

  const rpg = new THREE.Group();
  const rpgTubeGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.94, 8);
  rpgTubeGeo.rotateX(Math.PI / 2);
  const rpgTube = new THREE.Mesh(rpgTubeGeo, new THREE.MeshStandardMaterial({ color: 0x2b3824, roughness: 0.6 }));
  rpgTube.position.set(0, 0.04, -0.05);

  const heatShieldGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.32, 8);
  heatShieldGeo.rotateX(Math.PI / 2);
  const heatShield = new THREE.Mesh(heatShieldGeo, woodMat);
  heatShield.position.set(0, 0.04, -0.10);

  const exhaustGeo = new THREE.CylinderGeometry(0.046, 0.082, 0.16, 8);
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaust = new THREE.Mesh(exhaustGeo, gunMetal);
  exhaust.position.set(0, 0.04, 0.44);

  const rGrip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.15, 0.07), darkGrip);
  rGrip.position.set(0, -0.07, -0.06);

  const warhead = new THREE.Group();
  const warheadMat = new THREE.MeshStandardMaterial({ color: 0x3d4f2e, roughness: 0.5 });
  const coneGeo = new THREE.ConeGeometry(0.078, 0.20, 8);
  coneGeo.rotateX(-Math.PI / 2);
  const nose = new THREE.Mesh(coneGeo, warheadMat);
  nose.position.set(0, 0.04, -0.74);
  const bodyGeo = new THREE.CylinderGeometry(0.078, 0.078, 0.16, 8);
  bodyGeo.rotateX(Math.PI / 2);
  const body = new THREE.Mesh(bodyGeo, warheadMat);
  body.position.set(0, 0.04, -0.58);
  warhead.add(nose, body);

  rpg.add(rpgTube, heatShield, exhaust, rGrip, warhead);

  const list = [null, pistol, smg, shotgun, rifle, rpg];
  for (let i = 1; i < list.length; i++) {
    list[i].visible = false;
    socket.add(list[i]);
  }
  return list;
}

function createNameplateSprite(name, colorCss) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.1, 0.6, 1);
  sprite.renderOrder = 999;

  const redraw = (callsign, hp, armor, cCss) => {
    ctx.clearRect(0, 0, 256, 72);

    // Dark pill backdrop
    ctx.fillStyle = 'rgba(10, 14, 22, 0.82)';
    ctx.beginPath();
    ctx.roundRect(18, 6, 220, 56, 10);
    ctx.fill();
    ctx.strokeStyle = cCss || '#00e5ff';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Callsign text
    ctx.font = '900 22px Montserrat, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(callsign, 128, 30);

    // Armor bar (blue)
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(34, 38, 188, 6);
    ctx.fillStyle = '#00d2ff';
    ctx.fillRect(34, 38, 188 * clamp(armor / 100, 0, 1), 6);

    // Health bar (green/red)
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(34, 48, 188, 8);
    ctx.fillStyle = hp > 35 ? '#2ecc71' : '#ff3838';
    ctx.fillRect(34, 48, 188 * clamp(hp / 100, 0, 1), 8);

    tex.needsUpdate = true;
  };

  redraw(name, 100, 100, colorCss);
  return { sprite, redraw, tex, mat };
}

class RemotePeerEntity {
  constructor(peerInfo, scene, layout, colliders, audio) {
    this.sid = peerInfo.sid;
    this.name = peerInfo.name || 'PLAYER';
    this.colorHex = peerInfo.colorHex || 0x00e5ff;
    this.colorCss = peerInfo.colorCss || '#00e5ff';
    this.scene = scene;
    this.layout = layout;
    this.colliders = colliders;
    this.audio = audio;

    // 1. Articulated Humanoid Rig
    this.rig = createHumanoid({
      role: 'remote_player',
      shirtColor: this.colorHex,
      pantsColor: 0x1c2833
    });
    this.mesh = this.rig.root;
    this.weaponMeshes = createWeaponMeshesForSocket(this.rig.weaponSocket);
    this.currentWeaponIdx = 1;
    this.setWeapon(1);

    // 2. Overhead Nameplate & Health/Armor Bar
    this.nameplate = createNameplateSprite(this.name, this.colorCss);
    this.nameplate.sprite.position.set(0, 2.25, 0);
    this.scene.add(this.mesh);
    this.scene.add(this.nameplate.sprite);

    // 3. Player kinematics & Dead-Reckoning state
    this.position = new THREE.Vector3(9.5, 0.15, 20);
    this.targetPos = new THREE.Vector3(9.5, 0.15, 20);
    this.velocity = new THREE.Vector2(0, 0);
    this.rotationY = 0;
    this.targetRotY = 0;
    this.health = 100;
    this.armor = 100;
    this.isAlive = true;
    this.inVehicle = false;
    this.isMoving = false;
    this.isSprinting = false;
    this.isAiming = false;
    this.isFiring = false;
    this.punchTimer = 0;
    this.animPhase = Math.random() * 10;
    this.timeSinceSnapshot = 0;
    this.hasReceivedFirstState = false;

    this._lastDrawnHp = 100;
    this._lastDrawnArmor = 100;
    this._lastDrawnName = this.name;

    // 4. Remote Player's Vehicle
    this.car = null;
    this.carTypeKey = null;
    this.carTargetPos = new THREE.Vector3();
    this.carVelocity = new THREE.Vector2();
    this.carTargetRotY = 0;
    this.carTargetSteer = 0;
  }

  setWeapon(idx) {
    this.currentWeaponIdx = idx;
    for (let i = 1; i < this.weaponMeshes.length; i++) {
      if (this.weaponMeshes[i]) {
        this.weaponMeshes[i].visible = i === idx;
      }
    }
  }

  ensureCar(typeKey, colorHex, x, z, ry) {
    if (this.car && this.carTypeKey === typeKey) {
      if (this.car.model && this.car.model.bodyMat && !this.car.isDestroyed && colorHex) {
        this.car.model.bodyMat.color.setHex(colorHex);
      }
      return;
    }
    if (this.car) {
      this.car.destroy();
    }
    this.carTypeKey = typeKey;
    this.car = new Vehicle(this.scene, this.layout, this.colliders, this.audio, typeKey, x, z, ry, colorHex);
    this.car.driver = `remote_${this.sid}`;
    this.car.remoteOwnerSid = this.sid;
    this.car.useSpotLight = false; // Keep GPU spotlight budget reserved for local player
    this.carTargetPos.set(x, this.car.position.y, z);
    this.carTargetRotY = ry;
  }

  applySnapshot(state) {
    this.timeSinceSnapshot = 0;

    if (state.name && state.name !== this.name) {
      this.name = state.name;
    }
    if (state.colorCss) this.colorCss = state.colorCss;
    if (state.colorHex && state.colorHex !== this.colorHex) {
      this.colorHex = state.colorHex;
    }

    const p = state.p;
    if (p && p.length >= 10) {
      const [px, py, pz, vx, vz, ry, hp, arm, wepIdx, flags] = p;

      if (!this.hasReceivedFirstState) {
        this.hasReceivedFirstState = true;
        this.position.set(px, py, pz);
        this.rotationY = ry;
      }

      this.targetPos.set(px, py, pz);
      this.velocity.set(vx, vz);
      this.targetRotY = ry;
      this.health = hp;
      this.armor = arm;

      if (wepIdx !== this.currentWeaponIdx) {
        this.setWeapon(wepIdx);
      }

      this.isAlive = (flags & 1) !== 0;
      this.inVehicle = (flags & 2) !== 0;
      this.isMoving = (flags & 4) !== 0;
      this.isSprinting = (flags & 8) !== 0;
      this.isAiming = (flags & 16) !== 0;
      this.isFiring = (flags & 32) !== 0;
      if ((flags & 64) !== 0 && this.punchTimer <= 0.05) {
        this.punchTimer = 0.85;
      }

      if (
        this._lastDrawnHp !== this.health ||
        this._lastDrawnArmor !== this.armor ||
        this._lastDrawnName !== this.name
      ) {
        this._lastDrawnHp = this.health;
        this._lastDrawnArmor = this.armor;
        this._lastDrawnName = this.name;
        this.nameplate.redraw(this.name, this.health, this.armor, this.colorCss);
      }
    }

    const c = state.c;
    if (c && c.length >= 12) {
      const [cx, cy, cz, cvx, cvz, cry, cspd, cstr, chp, ctype, ccol, cFlags] = c;
      const isFirstCar = !this.car || this.carTypeKey !== ctype;
      this.ensureCar(ctype, ccol, cx, cz, cry);

      if (isFirstCar || this.car.position.distanceTo(this.carTargetPos) > 25) {
        this.car.position.set(cx, cy, cz);
        this.car.rotationY = cry;
      }

      this.carTargetPos.set(cx, cy, cz);
      this.carVelocity.set(cvx, cvz);
      this.carTargetRotY = cry;
      this.car.speed = cspd;
      this.carTargetSteer = cstr;
      this.car.health = chp;

      const destroyed = (cFlags & 1) !== 0;
      const sirenOn = (cFlags & 2) !== 0;
      const headlightsOn = (cFlags & 4) !== 0;
      const handbraking = (cFlags & 8) !== 0;
      const drivenByOwner = (cFlags & 16) !== 0;

      if (destroyed && !this.car.isDestroyed) {
        this.car.explode();
      } else if (!destroyed && this.car.isDestroyed) {
        this.car.isDestroyed = false;
        if (this.car.model.bodyMat) this.car.model.bodyMat.color.setHex(ccol);
      }

      this.car.sirenOn = sirenOn;
      this.car.setHeadlights(headlightsOn);
      this.car.isHandbraking = handbraking;
      this.car.isOccupied = drivenByOwner;
      this.car.driver = drivenByOwner ? `remote_${this.sid}` : null;
    }
  }

  update(dt, effects) {
    this.timeSinceSnapshot += dt;
    // Cap dead-reckoning extrapolation at 180ms so packet drops don't overshoot
    const extrapActive = this.timeSinceSnapshot < 0.18;

    // 1. Update Remote Vehicle with Dead Reckoning (Velocity Extrapolation + Damping)
    if (this.car) {
      if (extrapActive) {
        this.carTargetPos.x += this.carVelocity.x * dt;
        this.carTargetPos.z += this.carVelocity.y * dt;
      }

      const blend = damp(15, dt);
      this.car.position.x = lerp(this.car.position.x, this.carTargetPos.x, blend);
      this.car.position.y = lerp(this.car.position.y, this.carTargetPos.y, blend);
      this.car.position.z = lerp(this.car.position.z, this.carTargetPos.z, blend);
      this.car.rotationY = lerpAngle(this.car.rotationY, this.carTargetRotY, blend);
      this.car.steerAngle = lerp(this.car.steerAngle, this.carTargetSteer, blend);
      this.car.velocity.copy(this.carVelocity);

      // Update wheel spin & front wheel steering
      const spinDelta = (this.car.speed / this.car.spec.wheelRadius) * dt;
      for (let i = 0; i < this.car.model.wheels.length; i++) {
        const w = this.car.model.wheels[i];
        if (w.spin) w.spin.rotation.x += spinDelta;
        if (w.isFront && w.group) w.group.rotation.y = this.car.steerAngle;
      }

      // Police lightbar flash
      if (this.car.isPolice && this.car.model.policeRed && this.car.model.policeBlue) {
        if (this.car.sirenOn) {
          const f = Math.floor(performance.now() * 0.01) % 2 === 0;
          this.car.model.policeRed.material.color.setHex(f ? 0xff1122 : 0x2a0005);
          this.car.model.policeBlue.material.color.setHex(f ? 0x05152a : 0x1188ff);
        }
      }

      // Low-health engine smoke
      if (effects && !this.car.isDestroyed && this.car.health < this.car.maxHealth * 0.45 && Math.random() < 0.3) {
        effects.createTireSmoke(new THREE.Vector3(this.car.position.x, this.car.position.y + 0.85, this.car.position.z));
      }

      this.car.mesh.position.copy(this.car.position);
      this.car.mesh.rotation.y = this.car.rotationY;
    }

    // 2. Update Remote Player with Dead Reckoning
    if (this.inVehicle && this.car) {
      this.position.copy(this.car.position);
      this.mesh.visible = false;
      this.nameplate.sprite.position.set(this.car.position.x, this.car.position.y + 2.35, this.car.position.z);
    } else {
      if (extrapActive && this.isMoving) {
        this.targetPos.x += this.velocity.x * dt;
        this.targetPos.z += this.velocity.y * dt;
      }

      const pBlend = damp(16, dt);
      if (this.position.distanceTo(this.targetPos) > 20) {
        this.position.copy(this.targetPos);
      } else {
        this.position.lerp(this.targetPos, pBlend);
      }
      this.rotationY = lerpAngle(this.rotationY, this.targetRotY, pBlend);

      this.mesh.visible = true;
      this.mesh.position.copy(this.position);

      if (!this.isAlive) {
        this.mesh.rotation.set(-Math.PI / 2, this.rotationY, 0);
      } else {
        this.mesh.rotation.set(0, this.rotationY, 0);
        if (this.punchTimer > 0) this.punchTimer = Math.max(0, this.punchTimer - dt * 3.0);

        animateHumanoid(this.rig, dt, {
          moving: this.isMoving,
          sprinting: this.isSprinting,
          aiming: this.isAiming || this.isFiring,
          aimPitch: 0,
          punchTimer: this.punchTimer
        });
      }

      this.nameplate.sprite.position.set(this.position.x, this.position.y + 2.25, this.position.z);
    }
  }

  destroy() {
    if (this.mesh && this.mesh.parent) this.mesh.parent.remove(this.mesh);
    if (this.nameplate && this.nameplate.sprite.parent) {
      this.nameplate.sprite.parent.remove(this.nameplate.sprite);
      this.nameplate.tex.dispose();
      this.nameplate.mat.dispose();
    }
    if (this.car) {
      this.car.destroy();
      this.car = null;
    }
  }
}

export class RemotePlayerManager {
  constructor(scene, layout, colliders, audio, effects, events) {
    this.scene = scene;
    this.layout = layout;
    this.colliders = colliders;
    this.audio = audio;
    this.effects = effects;
    this.events = events;

    // sid -> RemotePeerEntity
    this.remotePlayers = new Map();

    this.bindNetworkEvents();
  }

  bindNetworkEvents() {
    if (!this.events) return;

    this.events.on('net:peer_join', (peer) => {
      this.getOrCreate(peer);
    });

    this.events.on('net:peer_leave', (peer) => {
      const ent = this.remotePlayers.get(peer.sid);
      if (ent) {
        ent.destroy();
        this.remotePlayers.delete(peer.sid);
      }
    });

    this.events.on('net:state', ({ peer, state }) => {
      const ent = this.getOrCreate(peer);
      ent.applySnapshot(state);
    });

    this.events.on('net:shoot', ({ data }) => {
      if (!this.effects) return;
      const origin = new THREE.Vector3(data.ox, data.oy, data.oz);
      const hitPos = new THREE.Vector3(data.hx, data.hy, data.hz);
      this.effects.spawnTracer(origin, hitPos);
      if (data.hitWorld) {
        this.effects.createImpactSparks(hitPos);
      }
    });
  }

  getOrCreate(peer) {
    let ent = this.remotePlayers.get(peer.sid);
    if (!ent) {
      ent = new RemotePeerEntity(peer, this.scene, this.layout, this.colliders, this.audio);
      this.remotePlayers.set(peer.sid, ent);
    }
    return ent;
  }

  update(dt) {
    for (const ent of this.remotePlayers.values()) {
      ent.update(dt, this.effects);
    }
  }

  getRemoteVehicles() {
    const cars = [];
    for (const ent of this.remotePlayers.values()) {
      if (ent.car) cars.push(ent.car);
    }
    return cars;
  }

  getRemotePlayersList() {
    return Array.from(this.remotePlayers.values());
  }
}
