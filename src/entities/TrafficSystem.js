import { Vehicle } from './Vehicle.js';
import { clamp, wrapAngle, yawFromDir } from '../core/MathUtils.js';

// Ambient city traffic + parked cars.
// - AI cars follow right-hand lanes between intersection nodes (CityLayout.nodes)
// - Obeys traffic lights at intersections (stops on red/yellow)
// - Brakes behind slower vehicles or the player
// - Hijackable by the player; abandoned hijacked cars remain parked where left

const TRAFFIC_TYPES = ['sedan', 'sedan', 'suv', 'pickup', 'sport', 'muscle', 'sedan', 'suv'];

const DRIVER_PROFILES = {
  CAUTIOUS: {
    name: 'CAUTIOUS',
    speedMult: 0.78,
    followDist: 16.0,
    runYellow: false,
    honkChance: 0.15,
    gunshotReaction: 'BRAKE'
  },
  NORMAL: {
    name: 'NORMAL',
    speedMult: 1.0,
    followDist: 12.0,
    runYellow: false,
    honkChance: 0.35,
    gunshotReaction: 'BRAKE'
  },
  AGGRESSIVE: {
    name: 'AGGRESSIVE',
    speedMult: 1.28,
    followDist: 8.5,
    runYellow: true,
    honkChance: 0.75,
    gunshotReaction: 'FLOOR_IT'
  }
};

function pickDriverProfile() {
  const r = Math.random();
  if (r < 0.30) return DRIVER_PROFILES.CAUTIOUS;
  if (r < 0.75) return DRIVER_PROFILES.NORMAL;
  return DRIVER_PROFILES.AGGRESSIVE;
}

export class TrafficSystem {
  constructor(scene, layout, colliders, audio, parkingSpots = []) {
    this.scene = scene;
    this.layout = layout;
    this.colliders = colliders;
    this.audio = audio;

    this.vehicles = [];
    this.aiMeta = new Map(); // Vehicle -> { fromNode, toNode, lane, progress, cruiseSpeed }

    this.spawnTraffic(24);
    this.spawnParked(parkingSpots, 14);
  }

  spawnTraffic(count) {
    const nodes = this.layout.getNodesForIsland(1);
    for (let i = 0; i < count; i++) {
      const from = nodes[Math.floor(Math.random() * nodes.length)];
      const nbId = from.neighbors[Math.floor(Math.random() * from.neighbors.length)];
      const to = this.layout.getNode(nbId);
      const lane = i % 2; // 0 = inner, 1 = outer
      const t = 0.2 + Math.random() * 0.6;
      const pt = this.layout.lanePoint(from, to, lane, t);
      const heading = yawFromDir(pt.dx, pt.dz);
      const typeKey = TRAFFIC_TYPES[i % TRAFFIC_TYPES.length];

      const car = new Vehicle(this.scene, this.layout, this.colliders, this.audio, typeKey, pt.x, pt.z, heading);
      car.isOccupied = true;
      car.driver = 'traffic';
      car.useSpotLight = false;
      car.autoHeadlightEligible = true;
      car.setHeadlights(false);
      this.vehicles.push(car);
      const profile = pickDriverProfile();
      this.aiMeta.set(car, {
        fromNode: from,
        toNode: to,
        lane,
        phase: 'CRUISE',
        cruiseSpeed: (12 + Math.random() * 6) * profile.speedMult,
        profile,
        panicTimer: 0,
        honkCooldown: Math.random() * 3
      });
    }
  }

  spawnParked(spots, maxCount) {
    if (!spots || !spots.length) return;
    const step = Math.max(1, Math.floor(spots.length / maxCount));
    for (let i = 0; i < spots.length && this.vehicles.length < 40; i += step) {
      const sp = spots[i];
      if (this.layout.isInsideDesert(sp.x, sp.z)) continue;
      const typeKey = TRAFFIC_TYPES[(i * 3) % TRAFFIC_TYPES.length];
      const car = new Vehicle(this.scene, this.layout, this.colliders, this.audio, typeKey, sp.x, sp.z, sp.heading);
      car.isOccupied = false;
      car.driver = null;
      car.useSpotLight = false;
      car.autoHeadlightEligible = false;
      car.setHeadlights(false);
      this.vehicles.push(car);
    }
  }

  getNearestVehicle(pos, maxDist = 4.6) {
    let best = null, bd = maxDist;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.isDestroyed) continue;
      const d = pos.distanceTo(v.position);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  /** Alert nearby traffic drivers to gunfire or explosions. */
  alertGunshot(origin, radius = 42) {
    if (!origin) return;
    for (const [car, meta] of this.aiMeta.entries()) {
      if (car.isDestroyed || car.driver !== 'traffic') continue;
      const d = car.position.distanceTo(origin);
      if (d <= radius) {
        meta.panicTimer = 2.5 + Math.random() * 2.0;
      }
    }
  }

  update(dt, playerPos, allCars, effects) {
    for (let i = 0; i < this.vehicles.length; i++) {
      const car = this.vehicles[i];
      if (car.driver === 'player') {
        // Once player takes a traffic car, remove its AI route so it stays parked when exited
        if (this.aiMeta.has(car)) this.aiMeta.delete(car);
        continue;
      }
      if (car.isDestroyed || car.driver !== 'traffic' || !this.aiMeta.has(car)) {
        car.stepPhysics(dt, null, effects);
        continue;
      }

      const meta = this.aiMeta.get(car);
      const { fromNode, toNode, lane } = meta;
      const profile = meta.profile || DRIVER_PROFILES.NORMAL;
      if (meta.panicTimer > 0) meta.panicTimer = Math.max(0, meta.panicTimer - dt);
      if (meta.honkCooldown > 0) meta.honkCooldown = Math.max(0, meta.honkCooldown - dt);
      const isPanicking = meta.panicTimer > 0;

      // Two-phase road-hugging navigation:
      // 1) 'ENTRY': align onto the new segment's right-hand lane entry (t = 0.20) after a turn
      // 2) 'CRUISE': follow the lane all the way into the intersection pivot (t = 0.99) before turning
      const entryPt = this.layout.lanePoint(fromNode, toNode, lane, 0.20);
      const stopPt = this.layout.lanePoint(fromNode, toNode, lane, 0.84);
      const turnPt = this.layout.lanePoint(fromNode, toNode, lane, 0.99);

      if (meta.phase === 'ENTRY') {
        const dEntry = Math.hypot(entryPt.x - car.position.x, entryPt.z - car.position.z);
        const segDot = (car.position.x - entryPt.x) * entryPt.dx + (car.position.z - entryPt.z) * entryPt.dz;
        if (dEntry < 5.5 || segDot > 0) {
          meta.phase = 'CRUISE';
        }
      }

      const activeTarget = meta.phase === 'ENTRY' ? entryPt : turnPt;
      const dx = activeTarget.x - car.position.x;
      const dz = activeTarget.z - car.position.z;
      const distToTurn = Math.hypot(turnPt.x - car.position.x, turnPt.z - car.position.z);
      const distToStop = Math.hypot(stopPt.x - car.position.x, stopPt.z - car.position.z);
      const pastStopLine = ((car.position.x - stopPt.x) * stopPt.dx + (car.position.z - stopPt.z) * stopPt.dz) > 1.0;

      // Advance to next road segment ONLY after entering the intersection (prevents corner-cutting!)
      if (meta.phase === 'CRUISE' && distToTurn < 5.2) {
        const candidates = toNode.neighbors.filter((id) => id !== fromNode.id);
        const nextId = candidates.length
          ? candidates[Math.floor(Math.random() * candidates.length)]
          : fromNode.id;
        meta.fromNode = toNode;
        meta.toNode = this.layout.getNode(nextId);
        meta.phase = 'ENTRY';
      }

      // Respawn far-away traffic cars onto a road closer to the player
      if (playerPos) {
        const dp = Math.hypot(car.position.x - playerPos.x, car.position.z - playerPos.z);
        if (dp > 260) {
          this.repositionNearPlayer(car, meta, playerPos);
          continue;
        }
      }

      // Traffic light check when approaching stop line (aggressive or panicking drivers may run yellow/red)
      const axis = Math.abs(toNode.z - fromNode.z) > Math.abs(toNode.x - fromNode.x) ? 'z' : 'x';
      const light = this.layout.getLightState(axis);
      let mustStop = false;
      let blockedByObstacle = false;
      if (!isPanicking) {
        const lightBlocks = profile.runYellow ? light === 'red' : light !== 'green';
        if (meta.phase === 'CRUISE' && !pastStopLine && lightBlocks && distToStop > 1.2 && distToStop < 14.5) {
          mustStop = true;
        }
      } else if (profile.gunshotReaction === 'BRAKE') {
        mustStop = true;
      }

      // Obstacle / lead-car spacing check
      const followDist = profile.followDist || 12;
      const fwdX = -Math.sin(car.rotationY), fwdZ = -Math.cos(car.rotationY);
      if (playerPos && Math.abs(playerPos.y - car.position.y) < 3.0) {
        const px = playerPos.x - car.position.x, pz = playerPos.z - car.position.z;
        const ahead = px * fwdX + pz * fwdZ;
        const lat = Math.abs(px * (-fwdZ) + pz * fwdX);
        if (ahead > 1 && ahead < followDist + 1 && lat < 2.6) {
          mustStop = true;
          blockedByObstacle = true;
        }
      }
      if (!mustStop && allCars) {
        for (let j = 0; j < allCars.length; j++) {
          const other = allCars[j];
          if (other === car || Math.abs(other.position.y - car.position.y) > 3.0) continue;
          const ox = other.position.x - car.position.x, oz = other.position.z - car.position.z;
          const ahead = ox * fwdX + oz * fwdZ;
          const lat = Math.abs(ox * (-fwdZ) + oz * fwdX);
          if (ahead > 1.5 && ahead < followDist && lat < 2.3) {
            mustStop = true;
            blockedByObstacle = true;
            break;
          }
        }
      }

      // Impatient / road-rage honking when blocked near the player
      if (
        blockedByObstacle &&
        meta.honkCooldown <= 0 &&
        this.audio &&
        playerPos &&
        car.position.distanceToSquared(playerPos) < 34 * 34
      ) {
        meta.honkCooldown = 3.5 + Math.random() * 4.5;
        if (Math.random() < profile.honkChance) {
          this.audio.play('horn', 0.22, 0.92 + Math.random() * 0.18);
        }
      }

      // Steer smoothly toward the lane target point
      const desiredYaw = yawFromDir(dx, dz);
      const angleDiff = wrapAngle(desiredYaw - car.rotationY);
      const steer = clamp(angleDiff * 2.2, -1, 1);

      let throttle = 0;
      if (mustStop) {
        throttle = car.speed > 0.6 ? -0.9 : 0;
      } else {
        const panicBoost = isPanicking && profile.gunshotReaction === 'FLOOR_IT' ? 1.45 : 1.0;
        const targetSpeed = (Math.abs(angleDiff) > 0.35 ? meta.cruiseSpeed * 0.45 : meta.cruiseSpeed) * panicBoost;
        throttle = car.speed < targetSpeed ? (panicBoost > 1 ? 0.95 : 0.65) : -0.2;
      }

      car.stepPhysics(dt, { throttle, steer, handbrake: false }, effects);
    }
  }

  repositionNearPlayer(car, meta, playerPos) {
    const islandId = this.layout.getIslandAt(playerPos.x, playerPos.z) === 2 ? 2 : 1;
    const nodes = this.layout.getNodesForIsland(islandId);
    for (let attempt = 0; attempt < 20; attempt++) {
      const from = nodes[Math.floor(Math.random() * nodes.length)];
      const d = Math.hypot(from.x - playerPos.x, from.z - playerPos.z);
      if (attempt < 14 && (d < 85 || d > 220)) continue;
      if (!from.neighbors.length) continue;
      const nbId = from.neighbors[Math.floor(Math.random() * from.neighbors.length)];
      const to = this.layout.getNode(nbId);
      const pt = this.layout.lanePoint(from, to, meta.lane, 0.35);
      // Never spawn ambient road traffic inside the off-road desert or airport compound
      if (this.layout.isInsideDesert(pt.x, pt.z) || this.layout.isInsideAirport(pt.x, pt.z)) continue;
      car.position.set(pt.x, this.layout.getGroundHeight(pt.x, pt.z), pt.z);
      car.rotationY = yawFromDir(pt.dx, pt.dz);
      car.velocity.set(0, 0);
      car.speed = 8;
      car.mesh.position.copy(car.position);
      car.mesh.rotation.y = car.rotationY;
      meta.fromNode = from;
      meta.toNode = to;
      meta.phase = 'CRUISE';
      return;
    }
  }
}
