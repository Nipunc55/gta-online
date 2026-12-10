import * as THREE from 'three';
import { Mission } from './Mission.js';

/**
 * Side Mission: Flight School at Escobar International Airport.
 * Triggered when boarding an aircraft at the airport (press [G]) or via [M].
 * Features a 6-Gate Aerial Sky-Ring Circuit over Runway 18/36 and Ocean Bay:
 *  1. Runway Takeoff & Climb Ring
 *  2. 360° Barrel Roll Sky-Ring
 *  3. Inverted Flight Sky-Ring
 *  4. 90° Knife-Edge Maneuver Sky-Ring
 *  5. Low-Altitude Harbor Obstacle Sky-Ring
 *  6. Final Approach Runway Finish Sky-Ring
 * Every ring triggers reliably on fly-through, executes/validates the stunt,
 * boosts the player's Flying Stat (0-100), and awards a Gold/Silver/Bronze Medal.
 */
export class FlightSchoolMission extends Mission {
  constructor(game) {
    super(game, {
      id: 'side_flight_school',
      chapter: 'SIDE MISSION • ESCOBAR INTL AIRPORT',
      title: 'FLIGHT SCHOOL',
      reward: 10000
    });

    this.aircraft = null;
    this.elapsedTime = 0;
    this.ringIndex = 0;
    this.activeRingGroup = null;
    this.nextRingGroup = null;
    this.prevAircraftPos = new THREE.Vector3();
    this.earnedMedal = 'BRONZE';

    // 6-Ring oval circuit starting down Runway 18/36 (South), looping over open Ocean Bay,
    // and returning straight onto Runway 18/36. Zero buildings in the flight corridor.
    this.courseRings = [
      {
        x: -763,
        y: 20,
        z: 215,
        color: 0x00e5ff,
        title: 'LESSON 1/6: RUNWAY TAKEOFF & CLIMB',
        sub: 'Hold [W] to accelerate down Runway 18/36, press [SPACE] to lift off through Ring 1!',
        toast: 'LESSON 1 PASSED: TAKEOFF & CLIMB! (+15 FLYING STAT)',
        comms: 'Great takeoff! Keep climbing South toward Ring 2 for the 360° Barrel Roll gate!',
        statGain: 15,
        stunt: null
      },
      {
        x: -763,
        y: 32,
        z: 345,
        color: 0x00e5ff,
        title: 'LESSON 2/6: 360° BARREL ROLL GATE',
        sub: 'Fly straight ahead through Ring 2 (or hold [Z]/[X]) to execute a 360° Barrel Roll!',
        toast: 'LESSON 2 PASSED: 360° BARREL ROLL! (+15 FLYING STAT)',
        comms: 'Clean 360° Barrel Roll! Now bank East [D] over Ocean Bay toward Ring 3 for Inverted Flight!',
        statGain: 15,
        stunt: 'barrel_roll'
      },
      {
        x: -635,
        y: 36,
        z: 375,
        color: 0xe056fd,
        title: 'LESSON 3/6: INVERTED FLIGHT GATE',
        sub: 'Bank East [D] and fly through the Magenta Ring 3 for an Inverted Flight pass!',
        toast: 'LESSON 3 PASSED: INVERTED FLIGHT! (+15 FLYING STAT)',
        comms: 'Inverted pass nailed! Turn North [A] over the bay toward Ring 4 for the Knife-Edge maneuver!',
        statGain: 15,
        stunt: 'inverted'
      },
      {
        x: -575,
        y: 32,
        z: 245,
        color: 0x00e5ff,
        title: 'LESSON 4/6: KNIFE-EDGE MANEUVER GATE',
        sub: 'Fly North through Ring 4 to slice through on a 90° Knife-Edge bank!',
        toast: 'LESSON 4 PASSED: KNIFE-EDGE MANEUVER! (+15 FLYING STAT)',
        comms: 'Sharp Knife-Edge! Now descend slightly toward Ring 5 for the Low-Altitude Harbor pass!',
        statGain: 15,
        stunt: 'knife_edge'
      },
      {
        x: -645,
        y: 24,
        z: 125,
        color: 0x00e5ff,
        title: 'LESSON 5/6: LOW-ALTITUDE OBSTACLE GATE',
        sub: 'Bank West [A] through the Low-Altitude Harbor Ring 5 heading back to the airport!',
        toast: 'LESSON 5 PASSED: LOW-ALTITUDE COURSE! (+15 FLYING STAT)',
        comms: 'Almost done! Line up with the Golden Final Approach Ring 6 over Runway 18/36!',
        statGain: 15,
        stunt: null
      },
      {
        x: -763,
        y: 18,
        z: 175,
        color: 0xf1c40f,
        title: 'LESSON 6/6: FINAL RUNWAY FINISH GATE',
        sub: 'Fly through the Golden Finish Ring over Runway 18/36 to complete Flight School!',
        toast: 'LESSON 6 PASSED: FLIGHT SCHOOL COMPLETE!',
        comms: null,
        statGain: 25,
        stunt: null
      }
    ];
  }

  onStart() {
    this.elapsedTime = 0;
    this.ringIndex = 0;
    this.activeRingGroup = null;
    this.nextRingGroup = null;

    const { player } = this.game;
    if (player.inVehicle && player.currentVehicle && player.currentVehicle.isAircraft) {
      this.aircraft = player.currentVehicle;
      this.beginAerialCourse();
    } else {
      this.stepIndex = 0;
      const targetPlane = this.findNearestAirportAircraft();
      const wx = targetPlane ? targetPlane.position.x : -822;
      const wz = targetPlane ? targetPlane.position.z : 228;
      this.setObjective(
        'BOARD AN AIRCRAFT AT ESCOBAR INTL AIRPORT',
        'Walk to the Mammatus Dodo (-822, 228) or Shamal Jet (-822, 168) and press [F]',
        { x: wx, z: wz, radius: 5.5, color: 0x00e5ff, label: 'FLIGHT SCHOOL AIRCRAFT' }
      );
      this.game.missions.showComms(
        'FLIGHT INSTRUCTOR',
        '#00e5ff',
        'Welcome to Escobar Flight School! Hop into any plane on the tarmac to start the 6-Ring Certification Course!'
      );
    }
  }

  findNearestAirportAircraft() {
    const planes = this.game.aircrafts || [];
    let best = null;
    let bestD = Infinity;
    for (const ac of planes) {
      if (!ac || ac.isDestroyed) continue;
      const d = this.game.player.position.distanceTo(ac.position);
      if (d < bestD) {
        bestD = d;
        best = ac;
      }
    }
    return best;
  }

  /**
   * If the aircraft is on the ground inside Escobar Airport when Flight School starts,
   * line it up cleanly at the North end of Runway 18/36 facing South so Ring 1 & Ring 2
   * are straight ahead down the runway.
   */
  alignAircraftOnRunway(ac) {
    if (!ac || ac.isAirborne) return;
    const gx = -763;
    const gz = 42;
    const gy = this.game.layout.getGroundHeight(gx, gz);
    ac.position.set(gx, gy, gz);
    ac.velocity.set(0, 0);
    ac.speed = 0;
    ac.verticalVelocity = 0;
    ac.rotationY = Math.PI; // Facing South (+Z) straight down Runway 18/36
    ac.pitchAngle = 0;
    ac.rollAngle = 0;
    ac.mesh.position.copy(ac.position);
    ac.mesh.rotation.y = ac.rotationY;
    if (this.game.player) {
      this.game.player.position.copy(ac.position);
      this.game.player.rotationY = ac.rotationY;
    }
    if (this.game.cameraController) {
      this.game.cameraController.setMode('AIRCRAFT', ac.rotationY);
    }
  }

  beginAerialCourse() {
    this.stepIndex = 1;
    this.ringIndex = 0;
    this.elapsedTime = 0;
    this.alignAircraftOnRunway(this.aircraft);
    if (this.aircraft) {
      this.prevAircraftPos.copy(this.aircraft.position);
    }
    this.syncActiveRing();
    this.game.missions.showComms(
      'FLIGHT INSTRUCTOR',
      '#00e5ff',
      'Lined up on Runway 18! Hold [W] to throttle up, press [SPACE] to lift off, and fly through Ring 1!'
    );
  }

  buildRingMesh(ring, prevX, prevZ, isPreview = false) {
    const group = new THREE.Group();
    group.position.set(ring.x, ring.y, ring.z);

    // Orient ring plane perpendicular to the incoming flight direction
    const dx = ring.x - prevX;
    const dz = ring.z - prevZ;
    if (Math.hypot(dx, dz) > 1) {
      group.rotation.y = Math.atan2(dx, dz);
    }

    const outerMat = new THREE.MeshStandardMaterial({
      color: ring.color,
      emissive: ring.color,
      emissiveIntensity: isPreview ? 0.55 : 1.7,
      roughness: 0.2,
      metalness: 0.4,
      transparent: isPreview,
      opacity: isPreview ? 0.45 : 1.0
    });
    const outerTorus = new THREE.Mesh(new THREE.TorusGeometry(13.5, isPreview ? 0.45 : 0.75, 12, 40), outerMat);
    group.add(outerTorus);

    if (!isPreview) {
      const innerMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.75
      });
      const innerTorus = new THREE.Mesh(new THREE.TorusGeometry(9.8, 0.28, 8, 32), innerMat);
      group.add(innerTorus);

      const discMat = new THREE.MeshBasicMaterial({
        color: ring.color,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(13.1, 32), discMat);
      group.add(disc);
    }

    this.addTempMesh(group);
    return group;
  }

  syncActiveRing() {
    this.clearTempMeshes();
    this.activeRingGroup = null;
    this.nextRingGroup = null;

    const ring = this.courseRings[this.ringIndex];
    if (!ring) return;

    const prev = this.ringIndex > 0
      ? this.courseRings[this.ringIndex - 1]
      : { x: -763, z: 42 };

    this.activeRingGroup = this.buildRingMesh(ring, prev.x, prev.z, false);

    // Also spawn a translucent preview of the next ring so the pilot sees the turn ahead
    const nextRing = this.courseRings[this.ringIndex + 1];
    if (nextRing) {
      this.nextRingGroup = this.buildRingMesh(nextRing, ring.x, ring.z, true);
    }

    this.setObjective(
      ring.title,
      `${ring.sub} • Rings: ${this.ringIndex} / ${this.courseRings.length}`,
      {
        x: ring.x,
        z: ring.z,
        radius: 13.5,
        color: ring.color,
        label: `RING ${this.ringIndex + 1}/${this.courseRings.length}`,
        hideMarker: true
      }
    );
  }

  /**
   * Checks if the aircraft (or the segment between its previous frame and current frame)
   * passed through the active sky-ring with generous 3D + cylindrical bounds.
   */
  didPassRing(ac, ring) {
    const cur = ac.position;
    const prev = this.prevAircraftPos;

    // Check 5 sample points along the frame movement vector so fast jets never skip a ring
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const sx = prev.x + (cur.x - prev.x) * t;
      const sy = prev.y + (cur.y - prev.y) * t;
      const sz = prev.z + (cur.z - prev.z) * t;

      const dXZ = Math.hypot(sx - ring.x, sz - ring.z);
      const dY = Math.abs(sy - ring.y);
      const d3 = Math.hypot(dXZ, dY);

      if (d3 < 26.0 || (dXZ < 25.0 && dY < 22.0)) {
        return true;
      }
    }
    return false;
  }

  finishWithMedal() {
    if (this.elapsedTime <= 95) {
      this.earnedMedal = 'GOLD';
      this.reward = 15000;
    } else if (this.elapsedTime <= 140) {
      this.earnedMedal = 'SILVER';
      this.reward = 10000;
    } else {
      this.earnedMedal = 'BRONZE';
      this.reward = 6000;
    }

    const rank = { BRONZE: 1, SILVER: 2, GOLD: 3 };
    const prev = this.game.player.flightSchoolMedal;
    if (!prev || rank[this.earnedMedal] > rank[prev]) {
      this.game.player.flightSchoolMedal = this.earnedMedal;
    }

    if (this.game.saveManager) {
      this.game.saveManager.saveImmediate(true);
    }

    this.title = `FLIGHT SCHOOL • ${this.earnedMedal} MEDAL`;
    this.complete();

    const stat = this.game.player.flyingStat;
    this.game.missions.showComms(
      'FLIGHT INSTRUCTOR',
      '#f1c40f',
      `Certified! ${this.earnedMedal} MEDAL in ${this.elapsedTime.toFixed(1)}s! Flying Stat: ${stat}/100 (+$${this.reward.toLocaleString()})`
    );
  }

  onUpdate(dt) {
    const { player } = this.game;

    // Step 0: Waiting for player to board an aircraft
    if (this.stepIndex === 0) {
      if (player.inVehicle && player.currentVehicle && player.currentVehicle.isAircraft) {
        this.aircraft = player.currentVehicle;
        this.beginAerialCourse();
      }
      return;
    }

    this.elapsedTime += dt;

    // Animate active sky-ring pulse
    if (this.activeRingGroup) {
      const pulse = 1 + Math.sin(performance.now() * 0.006) * 0.06;
      this.activeRingGroup.scale.set(pulse, pulse, 1);
    }

    const ac = this.aircraft;
    if (!ac || ac.isDestroyed) {
      this.fail('AIRCRAFT DESTROYED');
      return;
    }

    if (!player.inVehicle || player.currentVehicle !== ac) {
      this.setObjective(
        'RETURN TO YOUR AIRCRAFT',
        'Press [F] to get back into your Flight School plane',
        { x: ac.position.x, z: ac.position.z, radius: 5.5, color: 0xf1c40f, label: 'AIRCRAFT' }
      );
      return;
    }

    const ring = this.courseRings[this.ringIndex];
    if (ring && this.didPassRing(ac, ring)) {
      this.game.audio.play('pickup', 1.0);
      this.game.player.addFlyingStat(ring.statGain);
      if (ring.stunt && typeof ac.triggerStunt === 'function') {
        ac.triggerStunt(ring.stunt);
      }
      if (ring.toast) {
        this.game.hud.showToast(ring.toast, 2800);
      }
      if (ring.comms) {
        this.game.missions.showComms('FLIGHT INSTRUCTOR', '#00e5ff', ring.comms);
      }

      this.ringIndex++;
      if (this.ringIndex >= this.courseRings.length) {
        this.finishWithMedal();
        return;
      } else {
        this.syncActiveRing();
      }
    }

    this.prevAircraftPos.copy(ac.position);
  }
}
