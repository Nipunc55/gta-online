import * as THREE from 'three';
import { buildHelicopterModel, HELICOPTER_TYPES } from './HelicopterModels.js';
import { clamp, lerp, damp } from '../core/MathUtils.js';
import { WORLD_BOUNDS } from '../world/CityLayout.js';

/**
 * Flyable VTOL Helicopter entity (LSPD Tactical Gunship, FH-1 Hunter, Buckingham Maverick).
 * Implements the Vehicle/Aircraft interface with vertical takeoff/landing, hover hold,
 * lateral strafing, and optional twin rapid-fire machine guns.
 */
export class Helicopter {
  constructor(scene, layout, colliders, audio, typeKey = 'maverick', x = 0, z = 0, heading = 0, colorHex = null, initialY = null) {
    this.scene = scene;
    this.layout = layout;
    this.colliders = colliders;
    this.audio = audio;
    this.typeKey = typeKey;
    this.spec = HELICOPTER_TYPES[typeKey] || HELICOPTER_TYPES.maverick;
    this.isAircraft = true;
    this.isHelicopter = true;
    this.isPolice = !!this.spec.isPolice;
    this.isMedevac = !!this.spec.isMedevac;
    this.hasMachineGuns = !!this.spec.hasMachineGuns;
    this.modelName = this.spec.name;

    this.model = buildHelicopterModel(typeKey, colorHex);
    this.mesh = this.model.root;
    this.bodyGroup = this.model.bodyGroup;

    const startY = initialY !== null ? initialY : layout.getGroundHeight(x, z, 0);
    this.position = new THREE.Vector3(x, startY, z);
    this.velocity = new THREE.Vector2(0, 0);
    this.rotationY = heading;
    this.pitchAngle = 0; // tilt forward/backward
    this.rollAngle = 0;  // tilt left/right
    this.speed = 0;
    this.verticalVelocity = 0;
    this.isAirborne = false;
    this.rotorSpeed = 0; // 0..1 normalized spool
    this.rotorAngle = 0;

    // Drivetrain / HUD compatibility
    this.rpm = 850;
    this.gear = 'PAD';
    this.altitude = 0;

    // Health & states
    this.maxHealth = this.spec.maxHealth;
    this.health = this.maxHealth;
    this.isDestroyed = false;
    this.justExploded = false;
    this.lastHitNormal = { nx: 0, nz: 0 };
    this.isOccupied = false;
    this.driver = null;
    this.sirenOn = false;
    this.headlightsOn = false;
    this.useSpotLight = true;
    this.autoHeadlightEligible = true;
    this._lastAutoNight = null;
    this.weatherGrip = 1.0;
    this.crashCooldown = 0;

    // Twin Machine Gun state
    this.gunCooldown = 0;
    this.gunSideIndex = 0;
    this.muzzleFlashTimers = [0, 0];

    // Collision footprint
    this.radius = this.spec.length * 0.42;
    this.halfW = 2.1;
    this.halfL = this.spec.length * 0.5;

    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.rotationY;
    this.scene.add(this.mesh);
    this.setHeadlights(false);
  }

  setHeadlights(enabled) {
    this.headlightsOn = !!enabled && !this.isDestroyed;
    if (this.model.headlightMat) {
      this.model.headlightMat.color.setHex(this.headlightsOn ? 0xfff8d6 : 0x2c3038);
    }
    if (this.model.spotLight) {
      this.model.spotLight.visible = this.headlightsOn && (this.useSpotLight || this.driver === 'player');
    }
  }

  toggleHeadlights() {
    this.setHeadlights(!this.headlightsOn);
    return this.headlightsOn;
  }

  updateAutoHeadlights(isNight) {
    if (this.isDestroyed) return;
    if (this._lastAutoNight !== isNight) {
      this._lastAutoNight = isNight;
      this.setHeadlights(isNight);
    }
  }

  takeDamage(amount, effects = null, onExplode = null) {
    if (this.isDestroyed) return;
    this.health = Math.max(0, this.health - amount);
    if (this.health <= 0) {
      this.explode(effects, onExplode);
    }
  }

  explode(effects = null, onExplode = null) {
    if (this.isDestroyed) return;
    this.isDestroyed = true;
    this.justExploded = true;
    this.health = 0;
    this.sirenOn = false;
    this.setHeadlights(false);
    this.model.bodyMat.color.setHex(0x1f1f1f);
    this.model.bodyMat.roughness = 0.95;
    this.model.bodyMat.metalness = 0.1;
    this.verticalVelocity = Math.max(this.verticalVelocity, 7.0);
    this.isAirborne = true;
    if (this.audio) {
      this.audio.play('explosion', 1.3, 0.75);
      setTimeout(() => {
        if (this.audio) this.audio.play('explosion', 1.0, 0.95);
      }, 110);
    }
    if (effects) {
      if (typeof effects.spawnAircraftExplosion === 'function') {
        effects.spawnAircraftExplosion(this.position, this.spec.sizeClass || 'MEDIUM');
      } else {
        effects.spawnExplosion(this.position);
      }
    }
    if (typeof onExplode === 'function') onExplode(this);
  }

  updatePlayer(dt, input, effects = null, combatCtx = null) {
    let forward = 0;
    let yaw = 0;
    let strafe = 0;
    let lift = 0;
    let firing = false;

    if (input) {
      if (input.isKeyDown('KeyW')) forward += 1;
      if (input.isKeyDown('KeyS')) forward -= 1;
      if (input.isKeyDown('KeyA') || input.isKeyDown('ArrowLeft')) yaw += 1;
      if (input.isKeyDown('KeyD') || input.isKeyDown('ArrowRight')) yaw -= 1;
      if (input.isKeyDown('KeyZ')) strafe -= 1;
      if (input.isKeyDown('KeyX')) strafe += 1;
      if (input.isKeyDown('Space') || input.isKeyDown('ArrowUp')) lift += 1;
      if (input.isKeyDown('ShiftLeft') || input.isKeyDown('ShiftRight') || input.isKeyDown('ArrowDown')) lift -= 1;
      if (input.isMouseButtonDown(0) || input.isKeyDown('KeyV')) firing = true;
    }

    this.stepPhysics(dt, { forward, yaw, strafe, lift }, effects);

    // Onboard Twin Machine Guns
    if (this.hasMachineGuns && !this.isDestroyed && firing && combatCtx) {
      this._handleMachineGuns(dt, combatCtx);
    }
  }

  _handleMachineGuns(dt, combatCtx) {
    if (this.gunCooldown > 0) return;
    const muzzles = this.model.gunMuzzles;
    if (!muzzles || muzzles.length === 0) return;

    this.gunCooldown = this.spec.fireRate || 0.072;
    const idx = this.gunSideIndex % muzzles.length;
    this.gunSideIndex++;

    // Ensure world matrices are fresh before sampling muzzle world position
    this.mesh.updateMatrixWorld(true);
    const muzzle = muzzles[idx];
    const origin = muzzle.localOffset.clone();
    this.bodyGroup.localToWorld(origin);

    // Flash visual on active gun pod
    if (muzzle.flashMesh) {
      muzzle.flashMesh.visible = true;
      muzzle.flashMesh.rotation.z = Math.random() * Math.PI * 2;
      this.muzzleFlashTimers[idx] = 0.048;
    }

    // Aim direction: converge twin gun pods onto the camera crosshair focal point (eliminating parallax)
    const fwdX = -Math.sin(this.rotationY);
    const fwdZ = -Math.cos(this.rotationY);
    const heliFwd = new THREE.Vector3(fwdX, Math.sin(this.pitchAngle) - 0.12, fwdZ).normalize();
    let aimDir = heliFwd.clone();

    if (combatCtx.camera) {
      const camPos = combatCtx.camera.position;
      const camDir = new THREE.Vector3();
      combatCtx.camera.getWorldDirection(camDir);
      camDir.normalize();

      // Allow wide forward cone aiming with mouse while keeping guns pointed forward
      if (camDir.dot(heliFwd) > 0.2) {
        let focalDist = 150;
        if (this.colliders) {
          const hit = this.colliders.raycast(camPos.x, camPos.y, camPos.z, camDir.x, camDir.y, camDir.z, 220);
          if (hit && hit.t > 6) focalDist = Math.min(focalDist, hit.t);
        }
        if (camDir.y < -0.02) {
          const tGround = (0.75 - camPos.y) / camDir.y;
          if (tGround > 6 && tGround < focalDist) focalDist = tGround;
        }
        const focalPt = camPos.clone().addScaledVector(camDir, focalDist);
        const converged = focalPt.sub(origin).normalize();
        if (converged.dot(heliFwd) > 0.15) {
          aimDir = converged;
        } else {
          aimDir = camDir.clone();
        }
      }
    }

    // Soft chin-turret gimbal assist toward vehicles inside the forward aim cone (~9° normal, ~12° mission target)
    if (combatCtx.allCars && combatCtx.allCars.length > 0) {
      let bestScore = 0;
      let bestTargetDir = null;
      for (let i = 0; i < combatCtx.allCars.length; i++) {
        const car = combatCtx.allCars[i];
        if (!car || car === this || car.isDestroyed || car.driver === 'player') continue;
        const dx = car.position.x - origin.x;
        const dy = (car.position.y + 0.9) - origin.y;
        const dz = car.position.z - origin.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 8 || dist > 225) continue;
        const inv = 1 / dist;
        const dot = (dx * aimDir.x + dy * aimDir.y + dz * aimDir.z) * inv;
        const minDot = car.isMissionTarget ? 0.978 : 0.987; // ~12° for mission targets, ~9° for other vehicles
        if (dot >= minDot && dot > bestScore) {
          bestScore = dot;
          bestTargetDir = new THREE.Vector3(dx * inv, dy * inv, dz * inv);
        }
      }
      if (bestTargetDir) {
        aimDir.lerp(bestTargetDir, 0.72).normalize();
      }
    }

    // Slight realistic rotary gun spread
    aimDir.x += (Math.random() - 0.5) * 0.018;
    aimDir.y += (Math.random() - 0.5) * 0.018;
    aimDir.z += (Math.random() - 0.5) * 0.018;
    aimDir.normalize();

    if (this.audio) {
      this.audio.play('gunshot', 0.85, this.typeKey === 'hunter' ? 0.72 : 0.88);
    }
    if (combatCtx.cameraController) {
      combatCtx.cameraController.addShake(0.055);
    }
    if (combatCtx.weapons && typeof combatCtx.weapons.fireExternalBullet === 'function') {
      combatCtx.weapons.fireExternalBullet(origin, aimDir, this.spec.gunDamage || 34, combatCtx.allCars || [], this);
    }
  }

  stepPhysics(dt, controls = null, effects = null) {
    if (this.crashCooldown > 0) this.crashCooldown -= dt;
    if (this.gunCooldown > 0) this.gunCooldown = Math.max(0, this.gunCooldown - dt);

    // Update muzzle flash visibility timers
    if (this.model.gunMuzzles) {
      for (let i = 0; i < this.model.gunMuzzles.length; i++) {
        if (this.muzzleFlashTimers[i] > 0) {
          this.muzzleFlashTimers[i] -= dt;
          if (this.muzzleFlashTimers[i] <= 0 && this.model.gunMuzzles[i].flashMesh) {
            this.model.gunMuzzles[i].flashMesh.visible = false;
          }
        }
      }
    }

    let forward = 0;
    let yaw = 0;
    let strafe = 0;
    let lift = 0;

    if (!this.isDestroyed && controls) {
      forward = clamp(controls.forward || 0, -1, 1);
      yaw = clamp(controls.yaw || 0, -1, 1);
      strafe = clamp(controls.strafe || 0, -1, 1);
      lift = clamp(controls.lift || 0, -1, 1);
    }

    // Rotor spool-up / spool-down
    const targetRotor = this.isDestroyed ? 0 : (this.driver === 'player' ? 1.0 : 0.0);
    this.rotorSpeed = lerp(this.rotorSpeed, targetRotor, damp(targetRotor > this.rotorSpeed ? 2.6 : 1.4, dt));
    this.rotorAngle += (2.5 + this.rotorSpeed * 32.0) * dt;
    if (this.model.mainRotor) this.model.mainRotor.rotation.y = this.rotorAngle;
    if (this.model.tailRotor) this.model.tailRotor.rotation.x = this.rotorAngle * 1.85;

    const groundY = Math.max(-0.4, this.layout ? this.layout.getGroundHeight(this.position.x, this.position.z, this.position.y) : 0);

    const fwdX = -Math.sin(this.rotationY);
    const fwdZ = -Math.cos(this.rotationY);
    const rightX = Math.cos(this.rotationY);
    const rightZ = -Math.sin(this.rotationY);

    if (this.isDestroyed) {
      // Uncontrolled spinning crash plummet
      this.rotationY += 3.2 * dt;
      this.pitchAngle = lerp(this.pitchAngle, -0.45, damp(2, dt));
      this.rollAngle = lerp(this.rollAngle, 0.65, damp(2, dt));
      this.verticalVelocity -= 21.0 * dt;
      this.velocity.multiplyScalar(Math.exp(-0.8 * dt));
    } else if (this.driver === 'player') {
      // --- VTOL HELICOPTER CONTROLS ---
      const canFly = this.rotorSpeed > 0.35;

      // Vertical collective lift with smooth auto-hover hold
      if (lift > 0 && canFly) {
        this.isAirborne = true;
        this.verticalVelocity = lerp(this.verticalVelocity, this.spec.climbSpeed * lift, damp(4.5, dt));
      } else if (lift < 0 && this.isAirborne) {
        this.verticalVelocity = lerp(this.verticalVelocity, this.spec.descendSpeed * lift, damp(5.0, dt));
      } else if (this.isAirborne) {
        // Automatic hover altitude stabilization
        this.verticalVelocity = lerp(this.verticalVelocity, 0, damp(4.2, dt));
      } else {
        this.verticalVelocity = 0;
      }

      // Soft flight ceiling
      if (this.position.y > 260 && this.verticalVelocity > 0) {
        this.verticalVelocity *= 0.2;
      }

      // 360-degree tail-rotor yaw authority (works even at 0 speed hover)
      if (this.isAirborne || canFly) {
        this.rotationY += yaw * this.spec.turnSpeed * dt;
      }

      // Horizontal cyclic thrust & lateral strafing when airborne
      if (this.isAirborne) {
        const accelX = (fwdX * forward * this.spec.acceleration) + (rightX * strafe * this.spec.strafeSpeed);
        const accelZ = (fwdZ * forward * this.spec.acceleration) + (rightZ * strafe * this.spec.strafeSpeed);
        this.velocity.x += accelX * dt;
        this.velocity.y += accelZ * dt;

        // Air drag & max speed clamp
        const drag = (forward === 0 && strafe === 0) ? 1.85 : 0.45;
        this.velocity.multiplyScalar(Math.exp(-drag * dt));
        const curSpd = this.velocity.length();
        if (curSpd > this.spec.maxSpeed) {
          this.velocity.multiplyScalar(this.spec.maxSpeed / curSpd);
        }

        // Visual cyclic tilt (nose dips forward when accelerating, banks when strafing/turning)
        const targetPitch = -forward * 0.28;
        const targetRoll = -strafe * 0.32 + yaw * 0.16;
        this.pitchAngle = lerp(this.pitchAngle, targetPitch, damp(5.5, dt));
        this.rollAngle = lerp(this.rollAngle, targetRoll, damp(5.5, dt));
      } else {
        this.velocity.multiplyScalar(Math.exp(-6.0 * dt));
        this.pitchAngle = lerp(this.pitchAngle, 0, damp(8, dt));
        this.rollAngle = lerp(this.rollAngle, 0, damp(8, dt));
      }
    } else {
      // Unoccupied helicopter settles gently to pad/ground
      this.velocity.multiplyScalar(Math.exp(-2.2 * dt));
      if (this.isAirborne) {
        this.verticalVelocity = Math.max(-14, this.verticalVelocity - 11.0 * dt);
      }
      this.pitchAngle = lerp(this.pitchAngle, 0, damp(5, dt));
      this.rollAngle = lerp(this.rollAngle, 0, damp(5, dt));
    }

    this.speed = this.velocity.length();

    // Advance XZ within expanded world bounds
    this.position.x = clamp(this.position.x + this.velocity.x * dt, WORLD_BOUNDS.minX - 60, WORLD_BOUNDS.maxX + 60);
    this.position.z = clamp(this.position.z + this.velocity.y * dt, WORLD_BOUNDS.minZ - 60, WORLD_BOUNDS.maxZ + 60);

    // Advance Y & handle rooftop / helipad / ground touchdown
    if (this.isAirborne || this.position.y > groundY + 0.08) {
      this.isAirborne = true;
      this.position.y += this.verticalVelocity * dt;
      if (this.position.y <= groundY) {
        const impactVy = -this.verticalVelocity;
        this.position.y = groundY;
        this.verticalVelocity = 0;
        this.isAirborne = false;
        this.pitchAngle = 0;
        this.rollAngle = 0;
        if (impactVy > 15.5 && !this.isDestroyed) {
          this.lastHitNormal = { nx: -fwdX, nz: -fwdZ };
          this.explode(effects);
        }
      }
    } else {
      this.position.y = lerp(this.position.y, groundY, damp(18, dt));
    }

    // Building / obstacle collision check at current altitude (Normal vs Glancing Impact Analysis)
    if (this.colliders && !this.isDestroyed) {
      const origX = this.position.x;
      const origZ = this.position.z;
      const hit = this.colliders.resolveCircle(this.position, this.halfW, 2.6);
      if (hit.hit) {
        const box = hit.box;
        // Rooftop / helipad top-edge skim: resolve vertically rather than as a wall impact
        if (box && this.position.y >= box.maxY - 1.15 && this.verticalVelocity <= 2.5) {
          this.position.x = origX;
          this.position.z = origZ;
          const impactVy = Math.max(0, -this.verticalVelocity);
          this.position.y = Math.max(this.position.y, box.maxY);
          if (this.verticalVelocity < 0) this.verticalVelocity = 0;
          if (impactVy > 16.5) {
            this.lastHitNormal = { nx: 0, nz: 0 };
            this.explode(effects);
          }
        } else {
          const vn = this.velocity.x * hit.nx + this.velocity.y * hit.nz;
          const normalImpactSpeed = Math.max(0, -vn);
          const cosTheta = this.speed > 0.5 ? clamp(normalImpactSpeed / this.speed, 0, 1) : 0;
          const isProp = !!(box && box.tag === 'prop');
          this.lastHitNormal = { nx: hit.nx, nz: hit.nz };

          if (this.isAirborne && !isProp && ((normalImpactSpeed > 16.5 && cosTheta >= 0.48) || normalImpactSpeed > 22.0)) {
            // Direct high-speed building collision -> BIG EXPLOSION + EJECTION!
            this.explode(effects);
          } else if (vn < 0) {
            this.velocity.x -= 1.25 * vn * hit.nx;
            this.velocity.y -= 1.25 * vn * hit.nz;
            const effectiveImpact = Math.max(normalImpactSpeed, this.speed * 0.2);
            if (effectiveImpact > 4.5 && this.crashCooldown <= 0) {
              this.crashCooldown = 0.35;
              const dmgMult = isProp ? 0.45 : (0.85 + 1.25 * cosTheta);
              this.takeDamage((effectiveImpact - 3.5) * dmgMult, effects);
              if (this.audio && this.driver === 'player') {
                this.audio.play('crash', clamp(effectiveImpact / 20, 0.3, 1.0), 0.9);
              }
              if (effects) {
                effects.createImpactSparks(new THREE.Vector3(
                  this.position.x - hit.nx * this.halfW,
                  this.position.y + 1.5,
                  this.position.z - hit.nz * this.halfW
                ));
              }
            }
          }
        }
      }
    }

    // Police strobe lights flash when siren is active (or while flying LSPD gunship)
    if (this.isPolice && this.model.policeRed && this.model.policeBlue) {
      const flashActive = this.sirenOn || (this.driver === 'player' && this.isAirborne && !this.isDestroyed);
      if (flashActive) {
        const f = Math.floor(performance.now() * 0.012) % 2 === 0;
        this.model.policeRed.material.color.setHex(f ? 0xff1122 : 0x2a0005);
        this.model.policeBlue.material.color.setHex(f ? 0x05152a : 0x1188ff);
      } else {
        this.model.policeRed.material.color.setHex(0x440008);
        this.model.policeBlue.material.color.setHex(0x081844);
      }
    }

    // EMS Air Ambulance strobes flash when airborne, siren active, or player-piloted
    if (this.isMedevac && this.model.emsStrobeA && this.model.emsStrobeB) {
      const flashActive = this.sirenOn || (this.driver === 'player' && !this.isDestroyed) || (this.isAirborne && !this.isDestroyed);
      if (flashActive) {
        const f = Math.floor(performance.now() * 0.011) % 2 === 0;
        this.model.emsStrobeA.material.color.setHex(f ? 0xff1e27 : 0x3b080a);
        this.model.emsStrobeB.material.color.setHex(f ? 0x2a2f36 : 0xf8fafc);
      } else {
        this.model.emsStrobeA.material.color.setHex(0x3b080a);
        this.model.emsStrobeB.material.color.setHex(0x2a2f36);
      }
    }

    // Smoke & fire trails when damaged or plummeting
    if (effects) {
      if (this.isDestroyed && this.isAirborne && Math.random() < 0.75) {
        effects.createTireSmoke(new THREE.Vector3(
          this.position.x + (Math.random() - 0.5) * 1.8,
          this.position.y + 1.5,
          this.position.z + (Math.random() - 0.5) * 1.8
        ));
        if (Math.random() < 0.45 && typeof effects.createRocketTrailFire === 'function') {
          effects.createRocketTrailFire(this.position, new THREE.Vector3(0, 1, 0));
        }
      } else if (!this.isDestroyed && this.health < this.maxHealth * 0.45 && Math.random() < 0.4) {
        effects.createTireSmoke(new THREE.Vector3(
          this.position.x,
          this.position.y + 2.4,
          this.position.z
        ));
      }
    }

    // Engine RPM & audio
    this.rpm = 850 + this.rotorSpeed * 5800 + clamp(this.speed / this.spec.maxSpeed, 0, 1) * 900;
    this.gear = this.isAirborne ? 'VTOL' : 'PAD';
    if (this.driver === 'player' && this.audio) {
      this.audio.updateEngine((this.rpm - 800) / 6700, Math.max(0.35, this.rotorSpeed), true);
      this.audio.updateTires(0);
    }

    // Sync 3D transforms
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.rotationY;
    this.bodyGroup.rotation.x = this.pitchAngle;
    this.bodyGroup.rotation.z = this.rollAngle;
    this.altitude = Math.max(0, Math.round(this.position.y));
  }

  getSpeedMPH() {
    return Math.round(Math.abs(this.speed) * 2.237);
  }
}
