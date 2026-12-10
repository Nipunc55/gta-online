import * as THREE from 'three';
import { buildAircraftModel, AIRCRAFT_TYPES } from './AircraftModels.js';
import { clamp, lerp, damp } from '../core/MathUtils.js';
import { WORLD_BOUNDS } from '../world/CityLayout.js';

/**
 * Flyable Aircraft entity (Mammatus Dodo prop plane & Buckingham Shamal Jet).
 * Implements the Vehicle interface so Player, CameraController, Speedometer, and HUD
 * work seamlessly for both ground taxiing and 3D flight.
 */
export class Aircraft {
  constructor(scene, layout, colliders, audio, typeKey = 'dodo', x = 0, z = 0, heading = 0, colorHex = null) {
    this.scene = scene;
    this.layout = layout;
    this.colliders = colliders;
    this.audio = audio;
    this.typeKey = typeKey;
    this.spec = AIRCRAFT_TYPES[typeKey] || AIRCRAFT_TYPES.dodo;
    this.isAircraft = true;
    this.isPolice = false;
    this.modelName = this.spec.name;

    this.model = buildAircraftModel(typeKey, colorHex);
    this.mesh = this.model.root;
    this.bodyGroup = this.model.bodyGroup;

    this.position = new THREE.Vector3(x, layout.getGroundHeight(x, z), z);
    this.velocity = new THREE.Vector2(0, 0);
    this.rotationY = heading;
    this.pitchAngle = 0; // + = nose up (climb), - = nose down (dive)
    this.rollAngle = 0;  // + = bank left, - = bank right
    this.speed = 0;
    this.verticalVelocity = 0;
    this.isAirborne = false;
    this.throttlePower = 0; // 0..1

    // Drivetrain / HUD compatibility
    this.rpm = 850;
    this.gear = 1;

    // Health & states
    this.maxHealth = this.spec.maxHealth;
    this.health = this.maxHealth;
    this.isDestroyed = false;
    this.isOccupied = false;
    this.driver = null;
    this.headlightsOn = false;
    this.useSpotLight = true;
    this.autoHeadlightEligible = true;
    this._lastAutoNight = null;
    this.weatherGrip = 1.0;
    this.crashCooldown = 0;
    this.propSpin = 0;
    this.stuntType = null;
    this.stuntTime = 0;
    this.stuntDuration = 0;
    this.stuntRollOffset = 0;
    this.lastHitNormal = { nx: 0, nz: 0 };
    this.justExploded = false;
    this._probePos = new THREE.Vector3();

    // Collision footprint
    this.radius = this.spec.length * 0.45;
    this.halfW = typeKey === 'airliner' ? 3.8 : 2.0; // Fuselage collision half-width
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
    if (this.model.headlightGroup) {
      this.model.headlightGroup.visible = this.headlightsOn;
    }
    if (this.model.spotLight) {
      this.model.spotLight.visible = this.headlightsOn && (this.useSpotLight || this.driver === 'player');
    }
  }

  toggleHeadlights() {
    this.setHeadlights(!this.headlightsOn);
    return this.headlightsOn;
  }

  triggerStunt(type = 'barrel_roll') {
    this.stuntType = type;
    this.stuntTime = 0;
    this.stuntDuration = type === 'inverted' ? 1.5 : 1.15;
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
    this.speed *= 0.25;
    this.setHeadlights(false);
    this.model.bodyMat.color.setHex(0x1f1f1f);
    this.model.bodyMat.roughness = 0.95;
    this.model.bodyMat.metalness = 0.1;
    this.verticalVelocity = Math.max(this.verticalVelocity, 7.5);
    this.isAirborne = true;
    if (this.audio) {
      this.audio.play('explosion', 1.3, 0.72);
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

  updatePlayer(dt, input, effects = null) {
    let throttle = 0;
    let turn = 0;
    let pitch = 0;
    let roll = 0;
    let climbHeld = false;

    if (input) {
      if (input.isKeyDown('KeyW')) throttle += 1;
      if (input.isKeyDown('KeyS')) throttle -= 1;
      if (input.isKeyDown('KeyA') || input.isKeyDown('ArrowLeft')) turn += 1;
      if (input.isKeyDown('KeyD') || input.isKeyDown('ArrowRight')) turn -= 1;
      if (input.isKeyDown('KeyZ')) roll += 1;
      if (input.isKeyDown('KeyX')) roll -= 1;
      if (input.isKeyDown('Space') || input.isKeyDown('ArrowDown')) {
        pitch += 1;
        climbHeld = true;
      }
      if (input.isKeyDown('ShiftLeft') || input.isKeyDown('ShiftRight') || input.isKeyDown('ArrowUp')) {
        pitch -= 1;
      }
    }

    this.stepPhysics(dt, { throttle, turn, pitch, roll, climbHeld }, effects);
  }

  stepPhysics(dt, controls = null, effects = null) {
    if (this.crashCooldown > 0) this.crashCooldown -= dt;

    let throttle = 0;
    let turnInput = 0;
    let pitchInput = 0;
    let rollInput = 0;
    let climbHeld = false;

    if (!this.isDestroyed && controls) {
      throttle = clamp(controls.throttle || 0, -1, 1);
      turnInput = clamp(controls.turn || 0, -1, 1);
      pitchInput = clamp(controls.pitch || 0, -1, 1);
      rollInput = clamp(controls.roll || 0, -1, 1);
      climbHeld = !!controls.climbHeld;
    }

    const groundY = Math.max(-0.4, this.layout ? this.layout.getGroundHeight(this.position.x, this.position.z) : 0);
    const altAboveGround = this.position.y - groundY;

    if (!this.isAirborne) {
      // --- GROUND TAXI & TAKEOFF ROLL ---
      if (throttle > 0) {
        this.speed = Math.min(this.spec.maxSpeed, this.speed + this.spec.acceleration * throttle * dt);
        this.throttlePower = lerp(this.throttlePower, 1.0, damp(5, dt));
      } else if (throttle < 0) {
        if (this.speed > 0.5) {
          this.speed = Math.max(0, this.speed - this.spec.braking * Math.abs(throttle) * dt);
        } else {
          this.speed = Math.max(-10, this.speed + 8 * throttle * dt);
        }
        this.throttlePower = lerp(this.throttlePower, 0.15, damp(5, dt));
      } else {
        const drag = 2.4 + Math.abs(this.speed) * 0.03;
        if (Math.abs(this.speed) <= drag * dt) this.speed = 0;
        else this.speed -= Math.sign(this.speed) * drag * dt;
        this.throttlePower = lerp(this.throttlePower, this.driver ? 0.2 : 0.0, damp(4, dt));
      }

      // Ground steering (heavier planes turn wider on tarmac)
      const groundSteerRate = this.typeKey === 'airliner' ? 0.65 : 1.15;
      const turnAuth = clamp(Math.abs(this.speed) / 3.0, 0, 1) * (this.speed >= 0 ? 1 : -1);
      this.rotationY += turnInput * groundSteerRate * turnAuth * dt;
      this.rollAngle = lerp(this.rollAngle, 0, damp(10, dt));

      // Takeoff rotation when above takeoffSpeed (heavy planes need a longer runway roll!)
      if (this.speed >= this.spec.takeoffSpeed && (climbHeld || this.speed > this.spec.maxSpeed * 0.92)) {
        this.isAirborne = true;
        this.pitchAngle = this.typeKey === 'airliner' ? 0.14 : 0.22;
        this.verticalVelocity = Math.max(3.5, this.speed * (this.typeKey === 'airliner' ? 0.16 : 0.26));
      } else {
        // Subtle nose-up rotation preview as heavy plane approaches Vr (90% takeoffSpeed)
        const vrRatio = clamp((this.speed - this.spec.takeoffSpeed * 0.85) / (this.spec.takeoffSpeed * 0.15), 0, 1);
        const targetGroundPitch = climbHeld && vrRatio > 0 ? vrRatio * 0.08 : 0;
        this.pitchAngle = lerp(this.pitchAngle, targetGroundPitch, damp(8, dt));
      }
    } else {
      // --- 3D FLIGHT PHYSICS ---
      if (this.isDestroyed) {
        this.throttlePower = 0;
        this.pitchAngle = lerp(this.pitchAngle, -0.7, damp(2, dt));
        this.rollAngle += 2.2 * dt;
        this.verticalVelocity -= 20.0 * dt;
      } else {
        // Airspeed throttle control
        if (throttle > 0) {
          this.speed = Math.min(this.spec.maxSpeed, this.speed + this.spec.acceleration * 0.9 * throttle * dt);
          this.throttlePower = lerp(this.throttlePower, 1.0, damp(6, dt));
        } else if (throttle < 0) {
          this.speed = Math.max(this.spec.stallSpeed * 0.75, this.speed - this.spec.braking * 0.75 * dt);
          this.throttlePower = lerp(this.throttlePower, 0.25, damp(6, dt));
        } else {
          // Cruise speed settles gently toward ~68% max speed
          const cruise = this.spec.maxSpeed * 0.68;
          this.speed = lerp(this.speed, Math.max(this.spec.stallSpeed, cruise), damp(0.35, dt));
          this.throttlePower = lerp(this.throttlePower, 0.6, damp(4, dt));
        }

        // Pitch (Climb / Dive) with weight-scaled authority & gentle auto-level
        const pitchRate = this.spec.pitchRate || 2.2;
        if (pitchInput !== 0) {
          this.pitchAngle = clamp(this.pitchAngle + pitchInput * this.spec.pitchSpeed * dt, -0.68, 0.72);
        } else {
          this.pitchAngle = lerp(this.pitchAngle, 0, damp(pitchRate, dt));
        }

        // Bank, Aerobatic Roll [Z/X] & Turn (Yaw coupled with sin(roll))
        const rollRate = this.spec.rollRate || 5.0;
        const maxBank = this.typeKey === 'airliner' ? 0.42 : 0.65;
        if (rollInput !== 0) {
          const aeroSpeed = this.typeKey === 'airliner' ? 1.5 : 3.4;
          this.rollAngle += rollInput * aeroSpeed * dt;
        } else {
          // Wrap rollAngle to [-PI, PI] for smooth attitude hold or auto-level
          const wrapped = Math.atan2(Math.sin(this.rollAngle), Math.cos(this.rollAngle));
          this.rollAngle = wrapped;
          if (Math.abs(wrapped) > 2.35) {
            // Hold inverted attitude smoothly until player rolls out
            const targetInv = Math.sign(wrapped || 1) * Math.PI;
            this.rollAngle = lerp(this.rollAngle, targetInv, damp(4.5, dt));
          } else if (Math.abs(Math.abs(wrapped) - Math.PI / 2) < 0.35) {
            // Hold 90-degree knife-edge attitude smoothly until player rolls out
            const targetKnife = Math.sign(wrapped || 1) * (Math.PI / 2);
            this.rollAngle = lerp(this.rollAngle, targetKnife, damp(4.5, dt));
          } else {
            const targetRoll = turnInput * maxBank;
            this.rollAngle = lerp(this.rollAngle, targetRoll, damp(rollRate, dt));
          }
        }
        this.rotationY += (turnInput * this.spec.turnSpeed + Math.sin(this.rollAngle) * 0.52) * dt;

        // Vertical velocity from pitch & speed, with stall sink if too slow
        const liftFactor = clamp(this.speed / this.spec.stallSpeed, 0.3, 1.0);
        const targetVy = Math.sin(this.pitchAngle) * this.speed * liftFactor - (1 - liftFactor) * 8.5;
        this.verticalVelocity = lerp(this.verticalVelocity, targetVy, damp(6, dt));

        // Soft ceiling at 280m
        if (this.position.y > 280 && this.verticalVelocity > 0) {
          this.verticalVelocity *= 0.2;
          this.pitchAngle = Math.min(this.pitchAngle, 0);
        }
      }
    }

    // Horizontal velocity along heading
    const horizSpeed = this.isAirborne ? this.speed * Math.cos(this.pitchAngle * 0.5) : this.speed;
    const fwdX = -Math.sin(this.rotationY);
    const fwdZ = -Math.cos(this.rotationY);
    this.velocity.x = fwdX * horizSpeed;
    this.velocity.y = fwdZ * horizSpeed;

    // Advance XZ within expanded flight bounds
    this.position.x = clamp(this.position.x + this.velocity.x * dt, WORLD_BOUNDS.minX - 60, WORLD_BOUNDS.maxX + 60);
    this.position.z = clamp(this.position.z + this.velocity.y * dt, WORLD_BOUNDS.minZ - 60, WORLD_BOUNDS.maxZ + 60);

    // Advance Y & handle ground contact / landing
    if (this.isAirborne) {
      this.position.y += this.verticalVelocity * dt;
      if (this.position.y <= groundY) {
        const impactVy = -this.verticalVelocity;
        const isNoseDiveCrash = this.pitchAngle < -0.42 && impactVy > 13.0;
        this.position.y = groundY;
        this.verticalVelocity = 0;
        this.isAirborne = false;
        this.pitchAngle = 0;
        this.rollAngle = 0;
        if ((impactVy > 17.5 || isNoseDiveCrash) && !this.isDestroyed) {
          // Catastrophic vertical slam or steep nose-dive into ground -> explosion
          this.lastHitNormal = { nx: -fwdX, nz: -fwdZ };
          this.explode(effects);
        } else if (impactVy > 9.0 && !this.isDestroyed) {
          // Hard landing gear impact -> sparks & proportional structural stress damage
          this.takeDamage((impactVy - 8.5) * 4.5, effects);
          if (this.audio && this.driver === 'player') {
            this.audio.play('crash', clamp(impactVy / 18, 0.35, 0.9), 0.85);
          }
          if (effects) {
            effects.createImpactSparks(new THREE.Vector3(this.position.x, this.position.y + 0.5, this.position.z));
          }
        }
      }
    } else {
      this.position.y = lerp(this.position.y, groundY, damp(20, dt));
    }

    // Realistic 3D Multi-Zone Impact Analysis (Fuselage, Nose & Attitude-Aware Wingtips)
    if (this.colliders && !this.isDestroyed) {
      this._resolveObstacleImpacts(fwdX, fwdZ, effects);
    }

    // Propeller & Afterburner visual animations
    if (this.model.propeller) {
      const propRate = this.driver ? (12 + this.throttlePower * 42) : (Math.abs(this.speed) * 2.5);
      this.propSpin += propRate * dt;
      this.model.propeller.rotation.z = this.propSpin;
    }
    if (this.model.afterburners && this.model.afterburners.length) {
      const active = this.driver && !this.isDestroyed;
      for (const ab of this.model.afterburners) {
        ab.visible = active && this.throttlePower > 0.2;
        const s = 0.7 + this.throttlePower * 0.9 + Math.sin(performance.now() * 0.04) * 0.12;
        ab.scale.set(1, s, 1);
      }
    }

    // Damage smoke when low health, or heavy fire/smoke trail from plummeting destroyed wreckage
    if (effects) {
      if (this.isDestroyed && this.isAirborne && Math.random() < 0.75) {
        effects.createTireSmoke(new THREE.Vector3(
          this.position.x + (Math.random() - 0.5) * 2.0,
          this.position.y + 1.0,
          this.position.z + (Math.random() - 0.5) * 2.0
        ));
        if (Math.random() < 0.45 && typeof effects.createRocketTrailFire === 'function') {
          effects.createRocketTrailFire(this.position, new THREE.Vector3(0, 1, 0));
        }
      } else if (!this.isDestroyed && this.health < this.maxHealth * 0.45 && Math.random() < 0.4) {
        effects.createTireSmoke(new THREE.Vector3(
          this.position.x - fwdX * 1.5,
          this.position.y + 1.2,
          this.position.z - fwdZ * 1.5
        ));
      }
    }

    // Engine RPM & audio
    const r = clamp(Math.abs(this.speed) / this.spec.maxSpeed, 0, 1);
    this.rpm = 900 + r * 6400;
    this.gear = this.isAirborne ? 'AIR' : 'TAXI';
    if (this.driver === 'player' && this.audio) {
      this.audio.updateEngine((this.rpm - 800) / 6700, this.throttlePower, true);
      this.audio.updateTires(0);
    }

    // Update automated Flight School stunt animation offset
    if (this.stuntType && this.stuntDuration > 0) {
      this.stuntTime += dt;
      const t = clamp(this.stuntTime / this.stuntDuration, 0, 1);
      const smooth = t * t * (3 - 2 * t);
      if (this.stuntType === 'barrel_roll') {
        this.stuntRollOffset = smooth * Math.PI * 2;
      } else if (this.stuntType === 'inverted') {
        this.stuntRollOffset = Math.sin(t * Math.PI) * Math.PI;
      } else if (this.stuntType === 'knife_edge') {
        this.stuntRollOffset = Math.sin(t * Math.PI) * (Math.PI * 0.5);
      }
      if (t >= 1) {
        this.stuntType = null;
        this.stuntRollOffset = 0;
      }
    } else {
      this.stuntRollOffset = 0;
    }

    // Sync 3D transform
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.rotationY;
    this.bodyGroup.rotation.x = this.pitchAngle;
    this.bodyGroup.rotation.z = this.rollAngle + this.stuntRollOffset;

    // Altitude cache for HUD
    this.altitude = Math.max(0, Math.round(altAboveGround));
  }

  /**
   * Multi-Zone 3D Impact Analysis:
   * Distinguishes direct high-energy head-on crashes into buildings/obstacles
   * from shallow-angle edging scrapes, wingtip clips, rooftop skims, and street props.
   */
  _resolveObstacleImpacts(fwdX, fwdZ, effects = null) {
    const origX = this.position.x;
    const origZ = this.position.z;

    let hit = this.colliders.resolveCircle(this.position, this.halfW * 0.95, 2.2);
    let hitZone = 'fuselage';
    let contactX = this.position.x;
    let contactY = this.position.y + 1.1;
    let contactZ = this.position.z;

    // Also test nose and 3D attitude-rotated left/right wingtips when airborne
    if (!hit.hit && this.isAirborne) {
      const rightX = Math.cos(this.rotationY);
      const rightZ = -Math.sin(this.rotationY);
      const totalRoll = this.rollAngle + this.stuntRollOffset;
      const cosRoll = Math.cos(totalRoll);
      const sinRoll = Math.sin(totalRoll);
      const cosPitch = Math.cos(this.pitchAngle);
      const sinPitch = Math.sin(this.pitchAngle);

      const wingReach = this.spec.width * 0.36;
      const noseReach = this.halfL * 0.65;

      const probes = [
        {
          zone: 'nose',
          dx: fwdX * noseReach * cosPitch,
          dy: Math.max(-0.8, sinPitch * noseReach),
          dz: fwdZ * noseReach * cosPitch,
          r: 1.15,
          h: 1.8
        },
        {
          zone: 'right_wing',
          dx: rightX * wingReach * cosRoll,
          dy: -sinRoll * wingReach,
          dz: rightZ * wingReach * cosRoll,
          r: 0.95,
          h: 1.4
        },
        {
          zone: 'left_wing',
          dx: -rightX * wingReach * cosRoll,
          dy: sinRoll * wingReach,
          dz: -rightZ * wingReach * cosRoll,
          r: 0.95,
          h: 1.4
        }
      ];

      for (let i = 0; i < probes.length; i++) {
        const p = probes[i];
        this._probePos.set(
          this.position.x + p.dx,
          Math.max(0, this.position.y + p.dy),
          this.position.z + p.dz
        );
        const pHit = this.colliders.resolveCircle(this._probePos, p.r, p.h);
        if (pHit.hit) {
          hit = pHit;
          hitZone = p.zone;
          contactX = this._probePos.x - pHit.nx * p.r;
          contactY = Math.max(0.4, this.position.y + p.dy + 0.8);
          contactZ = this._probePos.z - pHit.nz * p.r;
          this.position.x += pHit.nx * pHit.depth;
          this.position.z += pHit.nz * pHit.depth;
          break;
        }
      }
    } else if (hit.hit) {
      contactX = this.position.x - hit.nx * (this.halfW * 0.9);
      contactZ = this.position.z - hit.nz * (this.halfW * 0.9);
    }

    if (!hit.hit) return;

    const box = hit.box;

    // 1. Rooftop / Top-Deck Touchdown or Skim Check:
    // If the aircraft is at or near the top surface of a building/structure, resolve vertically
    // instead of treating a roof touch as a horizontal wall crash.
    if (box && this.position.y >= box.maxY - 1.25 && this.verticalVelocity <= 2.5) {
      this.position.x = origX;
      this.position.z = origZ;
      const impactVy = Math.max(0, -this.verticalVelocity);
      this.position.y = Math.max(this.position.y, box.maxY);
      if (this.verticalVelocity < 0) this.verticalVelocity = 0;

      if (impactVy > 17.5) {
        this.lastHitNormal = { nx: 0, nz: 0 };
        this.explode(effects);
      } else if (impactVy > 6.5 && this.crashCooldown <= 0) {
        this.crashCooldown = 0.3;
        this.takeDamage((impactVy - 5.5) * 3.5, effects);
        if (this.audio && this.driver === 'player') {
          this.audio.play('crash', clamp(impactVy / 18, 0.3, 0.85), 0.9);
        }
        if (effects) {
          effects.createImpactSparks(new THREE.Vector3(this.position.x, box.maxY + 0.3, this.position.z));
        }
      }
      return;
    }

    // 2. Decompose Velocity into Normal (Into Wall) vs Tangential (Parallel Scrape) Components
    const vn = this.velocity.x * hit.nx + this.velocity.y * hit.nz;
    const normalImpactSpeed = Math.max(0, -vn);
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.y);
    // cosTheta: 1.0 = direct 90-deg head-on impact, ~0.0 = parallel edging/grazing scrape
    const cosTheta = horizSpeed > 0.5 ? clamp(normalImpactSpeed / horizSpeed, 0, 1) : 0;
    // How directly the nose is aimed into the obstacle surface normal
    const headingIntoWall = clamp(-(fwdX * hit.nx + fwdZ * hit.nz), 0, 1);

    const isWingClip = hitZone === 'left_wing' || hitZone === 'right_wing';
    const isProp = !!(box && box.tag === 'prop');

    this.lastHitNormal = { nx: hit.nx, nz: hit.nz };

    // 3. Thin Street Props (Lampposts, Traffic Lights, Hydrants):
    // Planes shear past light street furniture with sparks & minor chip damage rather than exploding.
    if (isProp) {
      this.position.x = lerp(this.position.x, origX, 0.75);
      this.position.z = lerp(this.position.z, origZ, 0.75);
      this.speed *= 0.94;
      if (this.crashCooldown <= 0 && horizSpeed > 5) {
        this.crashCooldown = 0.25;
        this.takeDamage(Math.min(18, 4 + normalImpactSpeed * 0.45), effects);
        if (this.audio && this.driver === 'player') {
          this.audio.play('crash', clamp(horizSpeed / 35, 0.25, 0.65), 1.1);
        }
        if (effects) {
          effects.createImpactSparks(new THREE.Vector3(contactX, contactY, contactZ));
        }
      }
      return;
    }

    // 4. Determine Catastrophic Direct Impact vs Non-Fatal Glancing / Edging / Wingtip Scrape:
    // Instant detonation ONLY occurs when the core airframe (nose or fuselage, never a wingtip edge)
    // slams directly into a solid building/obstacle at high normal velocity and steep incidence angle.
    const isDirectHeadOnCrash =
      !isWingClip &&
      ((cosTheta >= 0.52 && headingIntoWall >= 0.45 && normalImpactSpeed >= 16.5) ||
        normalImpactSpeed >= 24.0);

    if (isDirectHeadOnCrash) {
      this.explode(effects);
      return;
    }

    // 5. Non-Fatal Edging / Glancing Scrape / Wingtip Clip / Low-Speed Bump:
    // Push slightly clear of wall normal so the airframe slides smoothly without snagging
    this.position.x += hit.nx * 0.14;
    this.position.z += hit.nz * 0.14;

    if (vn < 0) {
      // Compute tangent vector along the obstacle wall aligned with current travel
      const tx = this.velocity.x - vn * hit.nx;
      const tz = this.velocity.y - vn * hit.nz;
      const tLen = Math.hypot(tx, tz);

      if (tLen > 1.0) {
        // Deflect aircraft heading smoothly toward the wall tangent so it glances off
        const tangentYaw = Math.atan2(-tx / tLen, -tz / tLen);
        let yawDiff = tangentYaw - this.rotationY;
        yawDiff = Math.atan2(Math.sin(yawDiff), Math.cos(yawDiff));
        const deflectStrength = isWingClip
          ? clamp(0.22 + cosTheta * 0.35, 0.2, 0.55)
          : clamp(0.28 + cosTheta * 0.5, 0.25, 0.72);
        this.rotationY += yawDiff * deflectStrength;
      }

      // Wingtip clips induce a physical roll jolt away from the obstacle
      if (this.isAirborne && isWingClip) {
        const rollKick = hitZone === 'left_wing' ? -0.26 : 0.26;
        this.rollAngle = clamp(this.rollAngle + rollKick, -1.25, 1.25);
      }

      // Scrub speed proportionally to normal incidence (shallow scrapes keep most momentum)
      const speedRetention = isWingClip
        ? clamp(0.93 - cosTheta * 0.28, 0.62, 0.93)
        : clamp(0.88 - cosTheta * 0.52, 0.35, 0.88);
      this.speed *= speedRetention;

      // Apply structural damage scaled by true normal impact speed & zone multiplier
      const effectiveImpact = Math.max(normalImpactSpeed, horizSpeed * 0.22);
      if (effectiveImpact > 3.5 && this.crashCooldown <= 0) {
        this.crashCooldown = 0.28;
        const zoneMult = isWingClip ? 0.32 : (hitZone === 'nose' ? 1.0 : 0.72);
        const damage = Math.max(2, (effectiveImpact - 3.0) * (0.95 + 1.35 * cosTheta) * zoneMult);
        this.takeDamage(damage, effects);

        if (this.audio && this.driver === 'player') {
          this.audio.play('crash', clamp(effectiveImpact / 22, 0.25, 0.95), isWingClip ? 1.08 : 0.9);
        }
        if (effects) {
          effects.createImpactSparks(new THREE.Vector3(contactX, contactY, contactZ));
        }
      }
    }
  }

  getSpeedMPH() {
    return Math.round(Math.abs(this.speed) * 2.237);
  }
}
