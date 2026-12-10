import * as THREE from 'three';
import { createHumanoid, animateHumanoid, swapHumanoidGLB, PLAYER_CHARACTERS } from './HumanoidModel.js';
import { clamp, lerpAngle, damp, yawFromDir } from '../core/MathUtils.js';
import { WORLD_BOUNDS } from '../world/CityLayout.js';

export class Player {
  constructor(scene, layout, colliders, events) {
    this.scene = scene;
    this.layout = layout;
    this.colliders = colliders;
    this.events = events;

    // Spawn on central sidewalk near Legion Square
    this.position = new THREE.Vector3(9.5, layout.getGroundHeight(9.5, 20), 20);
    this.velocity = new THREE.Vector3();
    this.rotationY = 0; // 0 = facing -Z
    this.radius = 0.42;

    this.walkSpeed = 4.8;
    this.runSpeed = 8.8;
    this.aimSpeed = 3.2;
    this.jumpSpeed = 7.4;
    this.gravity = -22.0;
    this.isGrounded = true;

    // Vitals & economy
    this.health = 100;
    this.maxHealth = 100;
    this.armor = 100;
    this.maxArmor = 100;
    this.stamina = 100;
    this.maxStamina = 100;
    this.cash = 2500;
    this.flyingStat = 0; // 0..100 Flight School skill stat
    this.flightSchoolMedal = null; // 'BRONZE' | 'SILVER' | 'GOLD' | null

    // States
    this.isAlive = true;
    this.inVehicle = false;
    this.currentVehicle = null;
    this.isAiming = false;
    this.isFiring = false;
    this.isMoving = false;
    this.isSprinting = false;
    this.isFreefalling = false;
    this.knockdownTimer = 0;
    this.tumblePhase = 0;
    this.punchTimer = 0;
    this.pickupTimer = 0;
    this.hurtFlash = 0;
    this.vehicleHitCooldown = 0;
    this.carriedCorpse = null;
    this.isKissing = false;
    this.kissProgress = 0;
    this.isFlirting = false;

    this.characterIndex = 0;
    this.rig = createHumanoid({ role: 'player', glbUrl: PLAYER_CHARACTERS[this.characterIndex].url });
    this.mesh = this.rig.root;
    this.weaponSocket = this.rig.weaponSocket;
    this.mesh.position.copy(this.position);
    this.scene.add(this.mesh);
  }

  toggleCharacter() {
    this.characterIndex = (this.characterIndex + 1) % PLAYER_CHARACTERS.length;
    const chosen = PLAYER_CHARACTERS[this.characterIndex];
    swapHumanoidGLB(this.rig, chosen.url);
    if (this.events) {
      this.events.emit('player:character_changed', chosen);
    }
    return chosen;
  }

  get inCombatStance() {
    return this.isAiming || this.isFiring;
  }

  get isCarryingBody() {
    return !!this.carriedCorpse;
  }

  /**
   * Release any currently carried NPC body cleanly onto the ground beside the player
   * (used on death, knockdown, vehicle entry, or manual drop).
   */
  dropCarriedCorpse() {
    const body = this.carriedCorpse;
    if (!body) return null;
    this.carriedCorpse = null;
    const fwdX = -Math.sin(this.rotationY);
    const fwdZ = -Math.cos(this.rotationY);
    const dropX = this.position.x + fwdX * 0.9;
    const dropZ = this.position.z + fwdZ * 0.9;
    const dropY = this.layout ? this.layout.getGroundHeight(dropX, dropZ, this.position.y) : this.position.y;
    body.state = 'DEAD';
    body.stateTimer = Math.max(body.stateTimer || 0, 30.0);
    body.carriedBy = null;
    body.trunkVehicle = null;
    body.position.set(dropX, dropY, dropZ);
    body.velocity.set(0, 0, 0);
    body.mesh.visible = true;
    body.mesh.rotation.order = 'XYZ';
    body.mesh.position.set(dropX, dropY + 0.15, dropZ);
    body.mesh.rotation.set(-Math.PI / 2, this.rotationY, 0);
    return body;
  }

  triggerPunch() {
    this.punchTimer = 1.0;
  }

  addCash(amount) {
    this.cash = Math.max(0, this.cash + Math.round(amount));
    if (this.events) this.events.emit('player:cash_changed', { cash: this.cash, delta: amount });
  }

  setCash(amount) {
    this.cash = Math.max(0, Math.round(amount));
    if (this.events) this.events.emit('player:cash_changed', { cash: this.cash, delta: 0 });
  }

  addFlyingStat(amount) {
    this.flyingStat = clamp(Math.round(this.flyingStat + amount), 0, 100);
    if (this.events) {
      this.events.emit('player:flying_stat_changed', { flyingStat: this.flyingStat });
    }
    return this.flyingStat;
  }

  takeDamage(amount, source = 'unknown') {
    if (!this.isAlive) return;
    this.hurtFlash = 1.0;
    if (this.armor > 0) {
      const absorb = Math.min(this.armor, amount * 0.7);
      this.armor -= absorb;
      amount -= absorb;
    }
    this.health = Math.max(0, this.health - amount);
    if (this.events) this.events.emit('player:damaged', { amount, source });
    if (this.health <= 0) this.die();
  }

  die() {
    if (!this.isAlive) return;
    this.isKissing = false;
    this.kissProgress = 0;
    this.isFlirting = false;
    this.isAlive = false;
    if (this.carriedCorpse) this.dropCarriedCorpse();
    if (this.inVehicle && this.currentVehicle) {
      this.currentVehicle.isOccupied = false;
      this.currentVehicle.driver = null;
      this.inVehicle = false;
      this.currentVehicle = null;
    }
    this.mesh.visible = true;
    this.mesh.rotation.x = -Math.PI / 2;
    if (this.events) this.events.emit('player:wasted');
  }

  respawn(spawnPos) {
    this.health = 100;
    this.armor = 50;
    this.stamina = 100;
    this.isAlive = true;
    this.inVehicle = false;
    this.currentVehicle = null;
    this.isFreefalling = false;
    this.knockdownTimer = 0;
    this.tumblePhase = 0;
    this.isKissing = false;
    this.kissProgress = 0;
    this.isFlirting = false;
    this.isGrounded = true;
    this.mesh.rotation.set(0, this.rotationY, 0);
    this.mesh.visible = true;
    const x = spawnPos ? spawnPos.x : 9.5;
    const z = spawnPos ? spawnPos.z : 20;
    const y = this.layout.getGroundHeight(x, z);
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.mesh.position.copy(this.position);
  }

  enterVehicle(vehicle, isNight = false) {
    if (this.carriedCorpse) this.dropCarriedCorpse();
    this.isKissing = false;
    this.kissProgress = 0;
    this.isFlirting = false;
    this.inVehicle = true;
    this.currentVehicle = vehicle;
    this.isFreefalling = false;
    this.knockdownTimer = 0;
    this.tumblePhase = 0;
    this.mesh.rotation.set(0, this.rotationY, 0);
    vehicle.isOccupied = true;
    vehicle.driver = 'player';
    vehicle.useSpotLight = true;
    vehicle.autoHeadlightEligible = true;
    vehicle._lastAutoNight = isNight;
    if (isNight && !vehicle.headlightsOn) {
      vehicle.setHeadlights(true);
    } else {
      vehicle.setHeadlights(vehicle.headlightsOn);
    }
    this.mesh.visible = false;
    this.position.copy(vehicle.position);
    this.velocity.set(0, 0, 0);
  }

  /**
   * Eject the player out of an aircraft/vehicle into the air (e.g. mid-air explosion or bailout),
   * launching them clear of obstacles to fall back to the ground under gravity.
   */
  ejectFromVehicle(vehicle = null, opts = {}) {
    const v = vehicle || this.currentVehicle;
    if (!v) return;
    v.isOccupied = false;
    v.driver = null;
    this.inVehicle = false;
    this.currentVehicle = null;

    const fromExplosion = !!opts.fromExplosion;
    const hitNormal = opts.hitNormal || v.lastHitNormal;
    let dirX = hitNormal && Number.isFinite(hitNormal.nx) ? hitNormal.nx : 0;
    let dirZ = hitNormal && Number.isFinite(hitNormal.nz) ? hitNormal.nz : 0;
    const nLen = Math.hypot(dirX, dirZ);
    if (nLen > 0.1) {
      dirX /= nLen;
      dirZ /= nLen;
    } else {
      // Default eject outward to left of aircraft
      dirX = -Math.cos(v.rotationY);
      dirZ = Math.sin(v.rotationY);
    }

    const offsetDist = fromExplosion ? 2.8 : 2.3;
    const ex = clamp(v.position.x + dirX * offsetDist, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
    const ez = clamp(v.position.z + dirZ * offsetDist, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);
    const groundY = Math.max(-0.35, this.layout.getGroundHeight(ex, ez));
    const ey = Math.max(groundY + 1.2, v.position.y + 1.9);

    this.position.set(ex, ey, ez);
    if (this.colliders) {
      this.colliders.resolveCircle(this.position, this.radius + 0.25, 1.8);
    }

    if (fromExplosion) {
      // Violent upward + outward cockpit ejection away from the building fireball
      this.velocity.set(dirX * 13.5, 16.0, dirZ * 13.5);
    } else {
      // Mid-air manual bailout inheriting partial plane velocity + gentle upward hop
      const vx = (v.velocity ? v.velocity.x * 0.45 : 0) + dirX * 5.2;
      const vz = (v.velocity ? v.velocity.y * 0.45 : 0) + dirZ * 5.2;
      this.velocity.set(vx, 6.8, vz);
    }

    this.isGrounded = false;
    this.isFreefalling = true;
    this.knockdownTimer = 0;
    this.tumblePhase = 0;
    this.rotationY = v.rotationY;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.set(0, this.rotationY, 0);
    this.mesh.visible = true;
  }

  exitVehicle() {
    const v = this.currentVehicle;
    if (!v) return;

    // If exiting an airborne aircraft, eject at current altitude and fall with gravity
    const groundAtPlane = this.layout.getGroundHeight(v.position.x, v.position.z, v.position.y);
    if (v.isAircraft && (v.isAirborne || v.position.y > groundAtPlane + 1.5)) {
      this.ejectFromVehicle(v, { fromExplosion: false });
      return;
    }

    v.isOccupied = false;
    v.driver = null;
    this.inVehicle = false;
    this.currentVehicle = null;

    // Exit to left door (local -X of vehicle), falling back to right door if blocked by a wall
    const leftX = -Math.cos(v.rotationY);
    const leftZ = Math.sin(v.rotationY);
    const exitOffset = Math.max(2.1, (v.halfW || 1.0) + this.radius + 0.55);
    let ex = clamp(v.position.x + leftX * exitOffset, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
    let ez = clamp(v.position.z + leftZ * exitOffset, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);
    let ey = this.layout.getGroundHeight(ex, ez, v.position.y);
    this.position.set(ex, ey, ez);
    if (this.colliders) {
      const leftHit = this.colliders.resolveCircle(this.position, this.radius, 1.8);
      if (leftHit.hit) {
        // Try right door if left side is pinched against a wall
        const rx = clamp(v.position.x - leftX * exitOffset, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
        const rz = clamp(v.position.z - leftZ * exitOffset, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);
        const ry = this.layout.getGroundHeight(rx, rz, v.position.y);
        const rightProbe = new THREE.Vector3(rx, ry, rz);
        const rightHit = this.colliders.resolveCircle(rightProbe, this.radius, 1.8);
        if (!rightHit.hit) {
          this.position.copy(rightProbe);
        }
      }
    }
    this.rotationY = v.rotationY;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.set(0, this.rotationY, 0);
    this.mesh.visible = true;
    this.velocity.set(0, 0, 0);
  }

  /**
   * Resolve solid 2D oriented bounding box (OBB) collisions between the on-foot player
   * and all active vehicles (parked, traffic, police, buses, aircraft, helicopters).
   * Prevents walking through cars while allowing smooth sliding and moving-car knockback.
   */
  resolveVehicleCollisions(vehicles, audio = null) {
    if (!this.isAlive || this.inVehicle || !vehicles || !vehicles.length) return;

    const r = this.radius || 0.42;
    let pushed = false;

    for (let i = 0; i < vehicles.length; i++) {
      const car = vehicles[i];
      if (!car || !car.position || (car.mesh && !car.mesh.visible)) continue;

      // Vertical clearance check (ignore airborne aircraft above head or player jumping over roof)
      const carHeight = car.isBus
        ? 3.2
        : (car.isAircraft
          ? 4.4
          : (car.spec
            ? (car.spec.wheelRadius || 0.36) + (car.spec.chassisH || 0.5) + (car.spec.cabinH || 0.45) + 0.25
            : 1.65));
      if (this.position.y >= car.position.y + carHeight - 0.12) continue;
      if (this.position.y + 1.8 <= car.position.y + 0.05) continue;

      const halfW = (car.halfW || 1.0) + 0.04;
      const halfL = (car.halfL || 2.3) + 0.04;

      const dx = this.position.x - car.position.x;
      const dz = this.position.z - car.position.z;
      const broadR = Math.hypot(halfW, halfL) + r + 0.15;
      if (dx * dx + dz * dz > broadR * broadR) continue;

      // Project into vehicle local XZ coordinates (right = +X, forward = +Z along heading)
      const yaw = car.rotationY || 0;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);

      const localX = dx * rightX + dz * rightZ;
      const localZ = dx * fwdX + dz * fwdZ;

      const clampedX = clamp(localX, -halfW, halfW);
      const clampedZ = clamp(localZ, -halfL, halfL);
      const diffX = localX - clampedX;
      const diffZ = localZ - clampedZ;
      const distSq = diffX * diffX + diffZ * diffZ;

      if (distSq >= r * r) continue;

      let pushLX = 0;
      let pushLZ = 0;
      let nLX = 0;
      let nLZ = 1;

      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const overlap = r - dist;
        nLX = diffX / dist;
        nLZ = diffZ / dist;
        pushLX = nLX * overlap;
        pushLZ = nLZ * overlap;
      } else {
        // Player center is inside the vehicle OBB — push out along shallowest axis
        const penX = halfW - Math.abs(localX);
        const penZ = halfL - Math.abs(localZ);
        if (penX <= penZ) {
          nLX = localX >= 0 ? 1 : -1;
          nLZ = 0;
          pushLX = nLX * (penX + r);
        } else {
          nLX = 0;
          nLZ = localZ >= 0 ? 1 : -1;
          pushLZ = nLZ * (penZ + r);
        }
      }

      const pushWX = pushLX * rightX + pushLZ * fwdX;
      const pushWZ = pushLX * rightZ + pushLZ * fwdZ;
      const nx = nLX * rightX + nLZ * fwdX;
      const nz = nLX * rightZ + nLZ * fwdZ;

      this.position.x = clamp(this.position.x + pushWX, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
      this.position.z = clamp(this.position.z + pushWZ, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);
      pushed = true;

      // Cancel inward player velocity along contact normal for smooth sliding
      const playerVn = this.velocity.x * nx + this.velocity.z * nz;
      if (playerVn < 0) {
        this.velocity.x -= playerVn * nx;
        this.velocity.z -= playerVn * nz;
      }

      // Moving vehicle impact: knock back and lightly damage player if struck at speed
      const carVx = car.velocity ? car.velocity.x : 0;
      const carVz = car.velocity ? car.velocity.y : 0;
      const carImpactSpeed = carVx * nx + carVz * nz;
      if (carImpactSpeed > 4.8 && this.vehicleHitCooldown <= 0) {
        this.vehicleHitCooldown = 0.75;
        const knock = clamp(carImpactSpeed * 0.75, 4.5, 13.5);
        this.velocity.x = nx * knock;
        this.velocity.z = nz * knock;
        this.velocity.y = Math.max(this.velocity.y, 2.8);
        this.isGrounded = false;
        if (carImpactSpeed > 7.5) {
          this.knockdownTimer = Math.max(this.knockdownTimer, 0.55);
          this.takeDamage(clamp((carImpactSpeed - 5.5) * 2.2, 6, 32), 'vehicle');
        }
        if (audio) {
          audio.play('crash', clamp(carImpactSpeed / 22, 0.25, 0.75), 0.7);
        }
      }
    }

    if (pushed) {
      if (this.colliders) {
        this.colliders.resolveCircle(this.position, r, 1.8);
      }
      this.mesh.position.copy(this.position);
    }
  }

  update(dt, input, cameraYaw, cameraPitch) {
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.5);
    if (this.vehicleHitCooldown > 0) this.vehicleHitCooldown = Math.max(0, this.vehicleHitCooldown - dt);
    if (!this.isAlive) return;
    if (this.inVehicle && this.currentVehicle) {
      this.mesh.visible = false;
      this.position.copy(this.currentVehicle.position);
      return;
    }
    this.mesh.visible = true;

    if (this.isKissing) {
      this.isMoving = false;
      this.isSprinting = false;
      this.isAiming = false;
      this.isFiring = false;
      this.velocity.set(0, 0, 0);
      if (this.weaponSocket) this.weaponSocket.visible = false;
      this.mesh.position.copy(this.position);
      this.mesh.rotation.set(0, this.rotationY, 0);
      animateHumanoid(this.rig, dt, {
        kissing: true,
        kissRole: 'initiator',
        kissProgress: this.kissProgress || 0
      });
      return;
    }

    let fwd = 0, right = 0;
    let axisMag = 0;
    if (this.knockdownTimer <= 0) {
      if (input.isKeyDown('KeyW') || input.isKeyDown('ArrowUp')) fwd += 1;
      if (input.isKeyDown('KeyS') || input.isKeyDown('ArrowDown')) fwd -= 1;
      if (input.isKeyDown('KeyD') || input.isKeyDown('ArrowRight')) right += 1;
      if (input.isKeyDown('KeyA') || input.isKeyDown('ArrowLeft')) right -= 1;
      if (input.moveAxis && (input.moveAxis.x !== 0 || input.moveAxis.y !== 0)) {
        fwd += input.moveAxis.y;
        right += input.moveAxis.x;
        axisMag = Math.hypot(input.moveAxis.x, input.moveAxis.y);
      }
    } else {
      this.knockdownTimer = Math.max(0, this.knockdownTimer - dt);
    }

    const hasInput = fwd !== 0 || right !== 0;
    this.isMoving = hasInput && !this.isFreefalling && this.knockdownTimer <= 0;

    const wantSprint = (input.isKeyDown('ShiftLeft') || input.isKeyDown('ShiftRight') || axisMag > 0.88) && !this.inCombatStance;
    this.isSprinting = wantSprint && this.isMoving && this.stamina > 4;

    const carrying = this.isCarryingBody;
    if (this.isSprinting) {
      this.stamina = Math.max(0, this.stamina - dt * (carrying ? 18 : 14));
    } else {
      this.stamina = Math.min(this.maxStamina, this.stamina + dt * 18);
    }

    const walkSpd = carrying ? 3.9 : this.walkSpeed;
    const runSpd = carrying ? 6.2 : this.runSpeed;
    const aimSpd = carrying ? 2.8 : this.aimSpeed;
    const baseSpeed = this.inCombatStance ? aimSpd : (this.isSprinting ? runSpd : walkSpd);
    const moveScale = hasInput ? Math.min(1, Math.hypot(fwd, right)) : 0;
    const speed = baseSpeed * (this.isSprinting || this.inCombatStance ? 1 : moveScale);

    if (this.isFreefalling) {
      // Preserve ejection momentum with light aerodynamic drag + subtle mid-air directional control
      const airDrag = Math.exp(-0.42 * dt);
      this.velocity.x *= airDrag;
      this.velocity.z *= airDrag;
      if (hasInput) {
        const len = Math.hypot(fwd, right);
        const nf = fwd / len, nr = right / len;
        const camFwdX = -Math.sin(cameraYaw), camFwdZ = -Math.cos(cameraYaw);
        const camRightX = Math.cos(cameraYaw), camRightZ = -Math.sin(cameraYaw);
        const mx = camFwdX * nf + camRightX * nr;
        const mz = camFwdZ * nf + camRightZ * nr;
        const airControl = 7.5 * dt;
        this.velocity.x = clamp(this.velocity.x + mx * airControl, -18, 18);
        this.velocity.z = clamp(this.velocity.z + mz * airControl, -18, 18);
      }
      this.tumblePhase += dt * 7.5;
    } else if (hasInput) {
      const len = Math.hypot(fwd, right);
      const nf = fwd / len, nr = right / len;
      const camFwdX = -Math.sin(cameraYaw), camFwdZ = -Math.cos(cameraYaw);
      const camRightX = Math.cos(cameraYaw), camRightZ = -Math.sin(cameraYaw);
      const mx = camFwdX * nf + camRightX * nr;
      const mz = camFwdZ * nf + camRightZ * nr;
      this.velocity.x = mx * speed;
      this.velocity.z = mz * speed;

      if (!this.inCombatStance) {
        const targetYaw = yawFromDir(mx, mz);
        this.rotationY = lerpAngle(this.rotationY, targetYaw, damp(14, dt));
      }
    } else {
      const k = damp(this.knockdownTimer > 0 ? 8 : 14, dt);
      this.velocity.x *= (1 - k);
      this.velocity.z *= (1 - k);
    }

    if (this.inCombatStance && !this.isFreefalling && this.knockdownTimer <= 0) {
      this.rotationY = cameraYaw;
    }

    if (input.wasKeyJustPressed('KeyC') && this.knockdownTimer <= 0) {
      this.toggleCharacter();
    }

    if (input.wasKeyJustPressed('Space') && this.isGrounded && this.knockdownTimer <= 0) {
      this.velocity.y = this.isCarryingBody ? 5.2 : this.jumpSpeed;
      this.isGrounded = false;
    }

    // Apply horizontal motion + escalator conveyor + smooth collision slide
    let escVx = 0, escVz = 0;
    if (this.isGrounded && this.layout.getMallEscalatorVelocity) {
      const esc = this.layout.getMallEscalatorVelocity(this.position.x, this.position.z, this.position.y);
      if (esc) { escVx = esc.vx; escVz = esc.vz; }
    }
    this.position.x = clamp(this.position.x + (this.velocity.x + escVx) * dt, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
    this.position.z = clamp(this.position.z + (this.velocity.z + escVz) * dt, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);

    if (this.colliders) {
      this.colliders.resolveCircle(this.position, this.radius, 1.8);
    }

    // Vertical physics + gravity freefall + curb/escalator step-up
    const groundY = Math.max(-0.35, this.layout.getGroundHeight(this.position.x, this.position.z, this.position.y));
    this.velocity.y = Math.max(-48.0, this.velocity.y + this.gravity * dt);
    this.position.y += this.velocity.y * dt;

    if (this.position.y <= groundY) {
      const impactSpeed = -this.velocity.y;
      const wasFreefalling = this.isFreefalling;
      this.position.y = groundY;
      this.velocity.y = 0;
      this.isGrounded = true;
      this.isFreefalling = false;
      this.mesh.rotation.x = 0;
      this.mesh.rotation.z = 0;

      if (wasFreefalling && impactSpeed > 11.5) {
        // Survivable heavy crash landing damage + knockdown recovery
        const rawDmg = clamp((impactSpeed - 10) * 1.85, 18, 65);
        const maxSafeDmg = Math.max(0, (this.health - 15) + this.armor * 0.7);
        const appliedDmg = this.health > 20 ? Math.min(rawDmg, maxSafeDmg) : rawDmg;
        if (appliedDmg > 0) this.takeDamage(appliedDmg, 'fall');
        this.knockdownTimer = 0.85;
        this.velocity.x *= 0.35;
        this.velocity.z *= 0.35;
        if (this.events) {
          this.events.emit('player:hard_landing', {
            position: this.position.clone(),
            impactSpeed
          });
        }
      }
    } else if (this.isGrounded && groundY - this.position.y > -0.25 && this.velocity.y <= 0) {
      this.position.y = groundY;
      this.velocity.y = 0;
    } else if (this.position.y > groundY + 0.3) {
      this.isGrounded = false;
    }

    if (this.punchTimer > 0) this.punchTimer = Math.max(0, this.punchTimer - dt * 4.2);
    if (this.pickupTimer > 0) this.pickupTimer = Math.max(0, this.pickupTimer - dt * 1.65);

    // Holster equipped weapon while carrying a body so hands look natural
    if (this.weaponSocket) {
      this.weaponSocket.visible = !this.isCarryingBody;
    }

    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.rotationY;
    if (this.isFreefalling) {
      // Dramatic tumbling tilt while falling through the air
      this.mesh.rotation.x = Math.sin(this.tumblePhase * 0.65) * 0.55 + 0.35;
      this.mesh.rotation.z = Math.cos(this.tumblePhase * 0.55) * 0.45;
    } else if (this.knockdownTimer > 0) {
      // Prone impact pose smoothly rising back to upright
      const kPose = clamp(this.knockdownTimer / 0.85, 0, 1);
      this.mesh.rotation.x = -Math.PI * 0.44 * kPose;
      this.mesh.rotation.z = 0;
    } else {
      this.mesh.rotation.x = 0;
      this.mesh.rotation.z = 0;
    }

    animateHumanoid(this.rig, dt, {
      moving: this.isMoving && this.isGrounded,
      sprinting: this.isSprinting,
      aiming: this.inCombatStance && !this.isFreefalling && this.knockdownTimer <= 0,
      aimPitch: cameraPitch,
      punchTimer: this.punchTimer,
      pickupTimer: this.pickupTimer,
      freefalling: this.isFreefalling,
      airborne: !this.isGrounded && !this.isFreefalling,
      carryingBody: this.isCarryingBody,
      flirting: this.isFlirting
    });
  }
}
