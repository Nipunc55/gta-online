import * as THREE from 'three';
import { Vehicle } from '../entities/Vehicle.js';
import { createHumanoid, animateHumanoid } from '../entities/HumanoidModel.js';
import { BUS_STOPS, BUS_ROUTES, METRO_DEPOT_BOUNDS, CURB_H } from './CityLayout.js';
import { clamp, wrapAngle, yawFromDir } from '../core/MathUtils.js';

/**
 * BusTransitSystem.js
 * Vice-Dale Metro Mule & Dashound Express Public Bus Network (GTA VI / GTA V inspired):
 * - Runs scheduled AI buses across 3 routes (M1 Los Santos Loop, M2 Vice Strip Loop, X3 Airport Express)
 * - Populates all 14 bus stops (bus halts) with animated waiting NPC commuters sitting on benches & queuing
 * - Physical walking boarding (shelter -> Door_Front -> visible window seat) & alighting (Door_Rear -> sidewalk)
 * - Exact stop-distance fare calculation when passengers alight:
 *     Metro Mule City Bus (M1/M2): $4 base + $3 per stop traveled
 *     Dashound Express Coach (X3): $8 base + $5 per stop traveled
 * - Bus company earnings (Metro Mule Transit HQ safe & City Hall) scale strictly from real passengers carried & stops traveled
 * - Player [E] Passenger Ride + [Space] Stop Bell + [Tab] Fast-Travel + [G] Bus Driver Shift using real stop commuters
 */

const PASSENGER_SEAT_OFFSETS = [
  { x: -0.82, y: 0.92, z: -2.4 },
  { x:  0.82, y: 0.92, z: -2.4 },
  { x: -0.82, y: 0.92, z: -1.1 },
  { x:  0.82, y: 0.92, z: -1.1 },
  { x: -0.82, y: 0.92, z:  0.2 },
  { x: -0.82, y: 0.92, z:  1.6 },
  { x:  0.82, y: 0.92, z:  2.2 },
  { x: -0.82, y: 0.92, z:  2.8 },
  { x:  0.82, y: 0.92, z:  3.4 },
  { x: -0.82, y: 0.92, z:  3.4 }
];

export const FARE_RATES = {
  metro_bus: { base: 4, perStop: 3 },
  coach_bus: { base: 8, perStop: 5 }
};

export function calculateTransitFare(typeKey, stopsTraveled) {
  const rate = FARE_RATES[typeKey] || FARE_RATES.metro_bus;
  const stops = Math.max(1, Math.round(stopsTraveled || 1));
  return rate.base + stops * rate.perStop;
}

export class BusTransitSystem {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.layout = game.layout;
    this.colliders = game.colliders;
    this.audio = game.audio;
    this.events = game.events;

    this.stopsById = new Map();
    for (const s of BUS_STOPS) {
      for (const slot of s.queueSlots) slot.occupiedBy = null;
      this.stopsById.set(s.id, s);
    }

    this.units = [];      // Scheduled AI bus units
    this.depotBuses = []; // Parked legal driveable buses at Metro Mule Depot [7, 5]
    this.vehicles = [];   // All bus Vehicle instances

    // Dedicated animated bus-stop commuters & boarding/alighting walkers
    // Each commuter: { rig, mesh, pos, rotY, state: 'WAIT'|'BOARDING'|'RIDING'|'ALIGHTING', stopId, slot, unit, seatIdx, targetStopId, stopsTraveled, walkTarget, walkTimer }
    this.commuters = [];
    this._replenishTimer = 0.5;

    // Live Bus Company Revenue & Ridership Ledger (calculated strictly from actual passengers & stops traveled)
    this.companyStats = {
      totalPassengersCarried: 0,
      totalFaresEarned: 0,
      cycleFaresEarned: 0,
      cyclePassengers: 0,
      lastStopReceipt: ''
    };

    // Player passenger ride state
    this.playerRide = null; // { unit, bus, stopRequested, seatIdx, boardingStopId, stopsTraveled }

    // Player Bus Driver Side-Job state ([G] when driving any bus)
    this.driverShift = null;

    // 3D Driver Navigation helpers (floating roof arrow + curb beacon for next bus halt)
    this.navArrow = this.createNavArrow();
    this.navArrow.visible = false;
    this.freeNavBeacon = this.createStopBeacon();
    this.freeNavBeacon.visible = false;

    this._lastBridgeOpen = !!this.layout.bridgeOpen;

    this.spawnDepotBuses();
    this.spawnScheduledFleet();
    this.populateAllBusStopsInitial();
  }

  /** Returns active service schedule profile based on 24h SkyAndLighting clock. */
  getServiceProfile() {
    const t = this.game.skyAndLighting ? this.game.skyAndLighting.timeOfDay : 12;
    if ((t >= 6.5 && t < 9.5) || (t >= 16.5 && t < 19.5)) {
      return { id: 'RUSH', label: 'PEAK RUSH', cruiseSpeed: 15.5, dwellSec: 9.5, minWait: 3, maxWait: 5 };
    }
    if (t >= 19.5 || t < 6.5) {
      return { id: 'OWL', label: 'NIGHT OWL', cruiseSpeed: 17.5, dwellSec: 6.5, minWait: 1, maxWait: 2 };
    }
    return { id: 'MIDDAY', label: 'STANDARD', cruiseSpeed: 16.5, dwellSec: 8.0, minWait: 2, maxWait: 4 };
  }

  /** Format in-game ETA clock string (4 game minutes = 1 real second). */
  formatClockOffset(realSeconds) {
    const baseHours = this.game.skyAndLighting ? this.game.skyAndLighting.timeOfDay : 12;
    const totalMins = Math.floor((baseHours * 60 + realSeconds * 4) % 1440);
    const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
    const mm = String(totalMins % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  isDepotOwned() {
    const biz = this.game.economy?.businesses?.businesses?.find((b) => b.id === 'metro_mule_transit');
    return !!(biz && biz.owned);
  }

  /**
   * Credit exact passenger fare to Vice-Dale Metro Mule Transit Corp.
   * Revenue is driven strictly by passenger count and stops traveled.
   */
  recordCompanyFare(fareAmount, passengerCount = 1, stopsTraveled = 1) {
    const amt = Math.max(0, Math.round(fareAmount));
    this.companyStats.totalPassengersCarried += passengerCount;
    this.companyStats.totalFaresEarned += amt;
    this.companyStats.cycleFaresEarned += amt;
    this.companyStats.cyclePassengers += passengerCount;

    const econ = this.game.economy;
    if (!econ) return;
    const depotBiz = econ.businesses?.businesses?.find((b) => b.id === 'metro_mule_transit');
    if (depotBiz) {
      depotBiz.livePassengerRevenue = (depotBiz.livePassengerRevenue || 0) + amt;
      depotBiz.livePassengersCarried = (depotBiz.livePassengersCarried || 0) + passengerCount;
      if (depotBiz.owned) {
        depotBiz.safeBalance = (depotBiz.safeBalance || 0) + amt;
        depotBiz.totalEarned = (depotBiz.totalEarned || 0) + amt;
      } else if (econ.government && typeof econ.government.collectTax === 'function') {
        econ.government.collectTax(amt, 'Metro Mule Fare');
      }
    }
  }

  getActiveOnboardTotal() {
    let sum = 0;
    for (const u of this.units) sum += u.passengers.length;
    if (this.driverShift) sum += this.driverShift.passengers.length;
    return sum;
  }

  getWaitingCountAtStop(stopId) {
    let count = 0;
    for (let i = 0; i < this.commuters.length; i++) {
      const c = this.commuters[i];
      if (c.stopId === stopId && (c.state === 'WAIT' || c.state === 'BOARDING')) count++;
    }
    const peds = this.game.pedestrians?.pedestrians;
    if (peds) {
      for (let i = 0; i < peds.length; i++) {
        if (peds[i] && peds[i].state === 'WAIT_BUS' && peds[i].busStopId === stopId) count++;
      }
    }
    return count;
  }

  // =========================================================================
  // Dedicated Bus Stop Commuter Spawning & Physical Boarding/Alighting
  // =========================================================================
  spawnCommuterAtStop(stop) {
    const freeSlot = stop.queueSlots.find((sl) => !sl.occupiedBy);
    if (!freeSlot) return null;

    const isBiz = Math.random() < 0.28;
    const isFemale = isBiz ? false : Math.random() < 0.52;
    const rig = createHumanoid({
      role: isBiz ? 'businessman' : 'civilian',
      gender: isFemale ? 'female' : 'male'
    });
    const y = this.layout.getGroundHeight(freeSlot.x, freeSlot.z);
    rig.root.position.set(freeSlot.x, y, freeSlot.z);
    rig.root.rotation.set(0, freeSlot.yaw, 0);
    this.scene.add(rig.root);

    const commuter = {
      rig,
      mesh: rig.root,
      pos: new THREE.Vector3(freeSlot.x, y, freeSlot.z),
      rotY: freeSlot.yaw,
      state: 'WAIT', // 'WAIT' | 'BOARDING' | 'RIDING' | 'ALIGHTING'
      stopId: stop.id,
      slot: freeSlot,
      unit: null,
      shiftBus: null,
      seatIdx: -1,
      boardingStopId: stop.id,
      targetStopId: null,
      stopsTraveled: 0,
      walkTarget: new THREE.Vector3(),
      walkTimer: 0,
      phonePhase: Math.random() * 12,
      speed: 1.85 + Math.random() * 0.45
    };

    freeSlot.occupiedBy = commuter;
    this.commuters.push(commuter);
    return commuter;
  }

  populateAllBusStopsInitial() {
    const profile = this.getServiceProfile();
    for (const stop of BUS_STOPS) {
      const target = profile.minWait + Math.floor(Math.random() * (profile.maxWait - profile.minWait + 1));
      for (let i = 0; i < target; i++) {
        this.spawnCommuterAtStop(stop);
      }
    }
  }

  replenishBusStops(dt) {
    this._replenishTimer -= dt;
    if (this._replenishTimer > 0) return;
    this._replenishTimer = 2.5;

    const profile = this.getServiceProfile();
    // Cap total dedicated commuters for locked 60 FPS across 14 stops
    if (this.commuters.length >= 62) return;

    for (const stop of BUS_STOPS) {
      const cur = this.getWaitingCountAtStop(stop.id);
      if (cur < profile.minWait) {
        this.spawnCommuterAtStop(stop);
      } else if (cur < profile.maxWait && Math.random() < 0.35) {
        this.spawnCommuterAtStop(stop);
      }
    }
  }

  getBusDoorWorldPos(bus, isFront = true, outwardOffset = 1.65) {
    const rightX = Math.cos(bus.rotationY);
    const rightZ = -Math.sin(bus.rotationY);
    const fwdX = -Math.sin(bus.rotationY);
    const fwdZ = -Math.cos(bus.rotationY);
    const doorZ = isFront ? (bus.spec.doorFrontZ ?? -4.15) : (bus.spec.doorRearZ ?? 0.85);
    // Note: in Three.js vehicle local space, -Z is forward, so local doorZ (-4.15) is forward along -fwd? No:
    // Vehicle forward is (-sin, -cos) which matches local -Z! So local (x, 0, z) -> world: right * x - fwd * z
    return new THREE.Vector3(
      bus.position.x + rightX * outwardOffset - fwdX * doorZ,
      Math.max(CURB_H, bus.position.y),
      bus.position.z + rightZ * outwardOffset - fwdZ * doorZ
    );
  }

  /** Begin walking a waiting commuter from their bus-halt queue slot to Door_Front. */
  startCommuterBoarding(commuter, bus, unitOrNull, routeStopIds, currentStopIdx, isShift = false) {
    if (commuter.slot && commuter.slot.occupiedBy === commuter) {
      commuter.slot.occupiedBy = null;
    }
    commuter.slot = null;
    commuter.state = 'BOARDING';
    commuter.unit = unitOrNull;
    commuter.shiftBus = isShift ? bus : null;
    commuter.boardingStopId = routeStopIds[currentStopIdx];
    commuter.stopsTraveled = 0;

    // Assign destination stop 1..4 stops ahead along the route
    const n = routeStopIds.length;
    const maxHops = Math.min(4, Math.max(1, n - 1));
    const hops = 1 + Math.floor(Math.random() * maxHops);
    commuter.targetStopId = routeStopIds[(currentStopIdx + hops) % n];
    commuter.stopsPlanned = hops;
    commuter.walkTimer = 5.5;
  }

  /** Complete boarding when commuter reaches Door_Front -> place visibly inside window seat. */
  seatCommuterOnBus(commuter, passengerList, bus) {
    const usedSeats = new Set(passengerList.map((p) => p.seatIdx));
    let seatIdx = 0;
    while (usedSeats.has(seatIdx) && seatIdx < PASSENGER_SEAT_OFFSETS.length) seatIdx++;
    if (seatIdx >= PASSENGER_SEAT_OFFSETS.length) {
      // Bus full -> walk away
      this.startCommuterWalkAway(commuter, bus);
      return false;
    }
    commuter.state = 'RIDING';
    commuter.seatIdx = seatIdx;
    commuter.stopId = null;
    passengerList.push(commuter);
    bus.busPassengers = passengerList;
    return true;
  }

  /** Step a riding commuter out Door_Rear onto the sidewalk and calculate their exact stop-distance fare! */
  alightCommuterFromBus(commuter, bus, stop, typeKey) {
    const doorOut = this.getBusDoorWorldPos(bus, false, 1.95);
    commuter.pos.copy(doorOut);
    commuter.mesh.position.copy(doorOut);
    commuter.mesh.visible = true;
    commuter.unit = null;
    commuter.shiftBus = null;
    commuter.seatIdx = -1;

    // Calculate exact fare based on actual stops traveled!
    const stops = Math.max(1, commuter.stopsTraveled || commuter.stopsPlanned || 1);
    const fare = calculateTransitFare(typeKey, stops);

    this.startCommuterWalkAway(commuter, bus);
    return { fare, stops };
  }

  startCommuterWalkAway(commuter, bus) {
    const rightX = Math.cos(bus.rotationY);
    const rightZ = -Math.sin(bus.rotationY);
    const fwdX = -Math.sin(bus.rotationY);
    const fwdZ = -Math.cos(bus.rotationY);
    const dir = Math.random() < 0.5 ? 1 : -1;
    commuter.state = 'ALIGHTING';
    commuter.walkTarget.set(
      commuter.pos.x + rightX * 1.4 + fwdX * dir * (11 + Math.random() * 7),
      CURB_H,
      commuter.pos.z + rightZ * 1.4 + fwdZ * dir * (11 + Math.random() * 7)
    );
    commuter.walkTimer = 7.0;
  }

  removeCommuter(idx) {
    const c = this.commuters[idx];
    if (!c) return;
    if (c.slot && c.slot.occupiedBy === c) c.slot.occupiedBy = null;
    if (c.mesh && c.mesh.parent) c.mesh.parent.remove(c.mesh);
    this.commuters.splice(idx, 1);
  }

  updateCommuters(dt) {
    for (let i = this.commuters.length - 1; i >= 0; i--) {
      const c = this.commuters[i];

      if (c.state === 'WAIT') {
        c.phonePhase += dt;
        const isBench = !!(c.slot && c.slot.isBench);
        // Glance toward any approaching bus within 30m
        let lookYaw = c.slot ? c.slot.yaw : c.rotY;
        for (let u = 0; u < this.units.length; u++) {
          const b = this.units[u].vehicle;
          if (!b || b.isDestroyed) continue;
          const dx = b.position.x - c.pos.x;
          const dz = b.position.z - c.pos.z;
          if (dx * dx + dz * dz < 28 * 28) {
            lookYaw = yawFromDir(dx, dz);
            break;
          }
        }
        c.rotY = lookYaw;
        c.mesh.rotation.set(0, c.rotY, 0);
        animateHumanoid(c.rig, dt, {
          sitting: isBench,
          checkingPhone: !isBench && ((c.phonePhase % 12) < 4.5)
        });
        continue;
      }

      if (c.state === 'BOARDING') {
        const bus = c.unit ? c.unit.vehicle : c.shiftBus;
        c.walkTimer -= dt;
        if (!bus || bus.isDestroyed || Math.abs(bus.speed) > 2.2 || c.walkTimer <= 0) {
          // Bus pulled away -> return to sidewalk walk-away
          if (bus) this.startCommuterWalkAway(c, bus);
          else this.removeCommuter(i);
          continue;
        }
        const doorPos = this.getBusDoorWorldPos(bus, true, 1.45);
        const dx = doorPos.x - c.pos.x;
        const dz = doorPos.z - c.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.65) {
          const list = c.unit ? c.unit.passengers : (this.driverShift ? this.driverShift.passengers : null);
          if (list) {
            const seated = this.seatCommuterOnBus(c, list, bus);
            if (seated && this.driverShift && c.shiftBus === this.driverShift.bus) {
              this.driverShift.boardedAtCurrentStop++;
            }
          } else {
            this.removeCommuter(i);
          }
        } else {
          const step = Math.min(dist, (c.speed * 1.15) * dt);
          c.pos.x += (dx / dist) * step;
          c.pos.z += (dz / dist) * step;
          c.pos.y = this.layout.getGroundHeight(c.pos.x, c.pos.z);
          c.rotY = yawFromDir(dx, dz);
          c.mesh.position.copy(c.pos);
          c.mesh.rotation.set(0, c.rotY, 0);
          animateHumanoid(c.rig, dt, { moving: true, speed: c.speed * 1.15 });
        }
        continue;
      }

      if (c.state === 'RIDING') {
        const bus = c.unit ? c.unit.vehicle : c.shiftBus;
        if (!bus || bus.isDestroyed) {
          this.removeCommuter(i);
          continue;
        }
        const rightX = Math.cos(bus.rotationY);
        const rightZ = -Math.sin(bus.rotationY);
        const fwdX = -Math.sin(bus.rotationY);
        const fwdZ = -Math.cos(bus.rotationY);
        const seat = PASSENGER_SEAT_OFFSETS[c.seatIdx] || PASSENGER_SEAT_OFFSETS[0];
        c.pos.set(
          bus.position.x + rightX * seat.x - fwdX * seat.z,
          bus.position.y + seat.y - bus.kneelProgress * 0.07,
          bus.position.z + rightZ * seat.x - fwdZ * seat.z
        );
        c.rotY = bus.rotationY;
        c.mesh.position.copy(c.pos);
        c.mesh.rotation.set(0, c.rotY, 0);
        c.mesh.visible = true;
        animateHumanoid(c.rig, dt, { sitting: true });
        continue;
      }

      if (c.state === 'ALIGHTING') {
        c.walkTimer -= dt;
        const dx = c.walkTarget.x - c.pos.x;
        const dz = c.walkTarget.z - c.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.6 || c.walkTimer <= 0) {
          this.removeCommuter(i);
          continue;
        }
        const step = Math.min(dist, c.speed * dt);
        c.pos.x += (dx / dist) * step;
        c.pos.z += (dz / dist) * step;
        c.pos.y = this.layout.getGroundHeight(c.pos.x, c.pos.z);
        c.rotY = yawFromDir(dx, dz);
        c.mesh.position.copy(c.pos);
        c.mesh.rotation.set(0, c.rotY, 0);
        animateHumanoid(c.rig, dt, { moving: true, speed: c.speed });
      }
    }
  }

  // =========================================================================
  // Fleet Spawning & Route Navigation
  // =========================================================================
  spawnDepotBuses() {
    const cx = METRO_DEPOT_BOUNDS.cx;
    const cz = METRO_DEPOT_BOUNDS.cz;
    const specs = [
      { type: 'metro_bus', x: cx - 12, z: cz - 9, heading: Math.PI / 2, color: 0x00e5ff },
      { type: 'coach_bus', x: cx - 12, z: cz + 1, heading: Math.PI / 2, color: 0xf59e0b }
    ];
    for (const s of specs) {
      const bus = new Vehicle(this.scene, this.layout, this.colliders, this.audio, s.type, s.x, s.z, s.heading, s.color);
      bus.isOccupied = false;
      bus.driver = null;
      bus.isLegalDepotBus = true;
      bus.useSpotLight = false;
      bus.autoHeadlightEligible = false;
      this.depotBuses.push(bus);
      this.vehicles.push(bus);
    }
  }

  spawnScheduledFleet() {
    for (const route of BUS_ROUTES) {
      const stopIds = (route.crossBay && !this.layout.bridgeOpen) ? route.lockedBridgeStops : route.stops;
      const count = route.fleetCount || 1;
      for (let i = 0; i < count; i++) {
        const startStopIdx = Math.floor((i * stopIds.length) / count) % stopIds.length;
        const startStop = this.stopsById.get(stopIds[startStopIdx]);
        if (!startStop) continue;

        const bus = new Vehicle(
          this.scene,
          this.layout,
          this.colliders,
          this.audio,
          route.typeKey,
          startStop.x,
          startStop.z,
          startStop.heading,
          route.color
        );
        bus.isOccupied = true;
        bus.driver = 'bus_ai';
        bus.busRouteId = route.id;
        bus.useSpotLight = false;
        bus.autoHeadlightEligible = true;
        bus.setHeadlights(false);

        const unit = {
          id: `${route.id}_${i + 1}`,
          route,
          vehicle: bus,
          stopIds: [...stopIds],
          currentStopIdx: startStopIdx,
          nextStopIdx: (startStopIdx + 1) % stopIds.length,
          state: 'DWELL',
          dwellTimer: 5.5 + i * 2.0,
          waypoints: [],
          wpIdx: 0,
          passengers: [], // seated commuters & ambient NPCs
          boardCooldown: 0.4,
          alightCooldown: 0.3,
          stuckTimer: 0,
          lastPos: new THREE.Vector2(startStop.x, startStop.z),
          respawnTimer: 0,
          destroyedNotified: false
        };

        this.buildLegWaypoints(unit, startStopIdx, unit.nextStopIdx);
        this.units.push(unit);
        this.vehicles.push(bus);
      }
    }
  }

  buildLegWaypoints(unit, fromIdx, toIdx) {
    const stopA = this.stopsById.get(unit.stopIds[fromIdx]);
    const stopB = this.stopsById.get(unit.stopIds[toIdx]);
    if (!stopA || !stopB) {
      unit.waypoints = [];
      unit.wpIdx = 0;
      return;
    }

    const fwdAx = -Math.sin(stopA.heading);
    const fwdAz = -Math.cos(stopA.heading);
    const fwdBx = -Math.sin(stopB.heading);
    const fwdBz = -Math.cos(stopB.heading);

    // Pick the intersection node AHEAD of stopA (along bus heading) and BEFORE stopB
    const startNode = this.layout.nearestNode(stopA.roadX + fwdAx * 45, stopA.roadZ + fwdAz * 45);
    const endNode = this.layout.nearestNode(stopB.roadX - fwdBx * 45, stopB.roadZ - fwdBz * 45);
    const nodeIds = (startNode && endNode) ? this.layout.findPath(startNode.id, endNode.id) : [];

    const wps = [];
    // Depart stopA straight along its road lane up to startNode
    if (startNode) {
      const rightAx = Math.cos(stopA.heading);
      const rightAz = -Math.sin(stopA.heading);
      wps.push({ x: stopA.x + fwdAx * 14, z: stopA.z + fwdAz * 14, checkLight: false });
      const axisA = Math.abs(fwdAz) > Math.abs(fwdAx) ? 'z' : 'x';
      wps.push({ x: startNode.x + rightAx * 5.6 - fwdAx * 13, z: startNode.z + rightAz * 5.6 - fwdAz * 13, axis: axisA, checkLight: true });
      wps.push({ x: startNode.x + rightAx * 5.6 - fwdAx * 1.0, z: startNode.z + rightAz * 5.6 - fwdAz * 1.0, checkLight: false, isPivot: true });
    }

    if (nodeIds.length >= 2) {
      for (let i = 0; i < nodeIds.length - 1; i++) {
        const n0 = this.layout.getNode(nodeIds[i]);
        const n1 = this.layout.getNode(nodeIds[i + 1]);
        if (!n0 || !n1) continue;
        const entry = this.layout.lanePoint(n0, n1, 1, 0.16);
        const mid = this.layout.lanePoint(n0, n1, 1, 0.52);
        const end = this.layout.lanePoint(n0, n1, 1, 0.85);
        const pivot = this.layout.lanePoint(n0, n1, 1, 0.99);
        const axis = Math.abs(n1.z - n0.z) > Math.abs(n1.x - n0.x) ? 'z' : 'x';
        wps.push({ x: entry.x, z: entry.z, checkLight: false });
        wps.push({ x: mid.x, z: mid.z, checkLight: false });
        wps.push({ x: end.x, z: end.z, axis, checkLight: true });
        wps.push({ x: pivot.x, z: pivot.z, checkLight: false, isPivot: true });
      }
    }

    // Approach stopB cleanly along stopB's road lane from endNode
    wps.push({ x: stopB.x - fwdBx * 26, z: stopB.z - fwdBz * 26, checkLight: false, isApproach: true });
    wps.push({ x: stopB.x - fwdBx * 12, z: stopB.z - fwdBz * 12, checkLight: false, isApproach: true });
    wps.push({ x: stopB.x, z: stopB.z, heading: stopB.heading, checkLight: false, isStop: true, stop: stopB });

    unit.waypoints = wps;
    unit.wpIdx = 0;
  }

  syncBridgeState() {
    const isOpen = !!this.layout.bridgeOpen;
    if (isOpen === this._lastBridgeOpen) return;
    this._lastBridgeOpen = isOpen;
    for (const unit of this.units) {
      if (!unit.route.crossBay) continue;
      unit.stopIds = isOpen ? [...unit.route.stops] : [...unit.route.lockedBridgeStops];
      unit.currentStopIdx = 0;
      unit.nextStopIdx = 1 % unit.stopIds.length;
      if (unit.state === 'DRIVING' || unit.state === 'APPROACHING_STOP') {
        this.buildLegWaypoints(unit, unit.currentStopIdx, unit.nextStopIdx);
      }
    }
  }

  getNearestStop(x, z, maxDist = Infinity, islandFilter = null) {
    let best = null;
    let bd = maxDist * maxDist;
    for (const s of BUS_STOPS) {
      if (islandFilter && s.island !== islandFilter) continue;
      const d = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  getStopStatus(stopId) {
    const stop = this.stopsById.get(stopId);
    if (!stop) return null;
    let bestUnit = null;
    let bestEta = Infinity;

    for (const unit of this.units) {
      if (unit.state === 'HIJACKED' || unit.state === 'DESTROYED' || unit.vehicle.isDestroyed) continue;
      const idx = unit.stopIds.indexOf(stopId);
      if (idx === -1) continue;

      if (unit.state === 'DWELL' && unit.currentStopIdx === idx) {
        return {
          stop,
          unit,
          route: unit.route,
          etaSec: 0,
          clockStr: this.formatClockOffset(0),
          arrived: true,
          onboardCount: unit.passengers.length,
          waitingCount: this.getWaitingCountAtStop(stopId)
        };
      }

      const n = unit.stopIds.length;
      const stopsAhead = (idx - unit.nextStopIdx + n) % n;
      const nextStop = this.stopsById.get(unit.stopIds[unit.nextStopIdx]);
      const legDist = nextStop
        ? Math.hypot(nextStop.x - unit.vehicle.position.x, nextStop.z - unit.vehicle.position.z)
        : 120;
      const estDist = legDist + stopsAhead * 185;
      const etaSec = Math.max(2, Math.round(estDist / 13.5 + stopsAhead * 7));
      if (etaSec < bestEta) {
        bestEta = etaSec;
        bestUnit = unit;
      }
    }

    if (!bestUnit) return null;
    return {
      stop,
      unit: bestUnit,
      route: bestUnit.route,
      etaSec: bestEta,
      clockStr: this.formatClockOffset(bestEta),
      arrived: false,
      onboardCount: bestUnit.passengers.length,
      waitingCount: this.getWaitingCountAtStop(stopId)
    };
  }

  getBoardableBus(pos, maxDist = 6.2) {
    let best = null;
    let bd = maxDist;
    for (const unit of this.units) {
      const bus = unit.vehicle;
      if (!bus || bus.isDestroyed || bus.driver !== 'bus_ai') continue;
      if (Math.abs(bus.speed) > 4.0) continue;
      const d = Math.hypot(pos.x - bus.position.x, pos.z - bus.position.z);
      if (d < bd) {
        bd = d;
        best = unit;
      }
    }
    return best;
  }

  onBusHijacked(bus) {
    const unit = this.units.find((u) => u.vehicle === bus);
    if (!unit || unit.state === 'HIJACKED') return;
    unit.state = 'HIJACKED';
    unit.respawnTimer = 45;
    bus.setDoorsOpen(true, true);

    this.evacuateUnitPassengers(unit, true);

    if (this.game.police) this.game.police.addCrime(1.0);
    if (this.events) this.events.emit('bus:hijacked', { routeId: unit.route.id });
    if (this.game.hud) {
      this.game.hud.showToast(`HIJACKED ${unit.route.shortLabel}! PASSENGERS EVACUATING — PRESS [G] FOR BUS DRIVER SHIFT`);
    }
  }

  evacuateUnitPassengers(unit, panic = true) {
    const bus = unit.vehicle;
    let idx = 0;
    while (unit.passengers.length > 0) {
      const p = unit.passengers.pop();
      if (!p) continue;
      const outPos = this.getBusDoorWorldPos(bus, idx % 2 === 0, 2.1 + (idx % 3) * 0.55);
      if (p.rig && p.pos) {
        // Dedicated commuter
        p.pos.copy(outPos);
        p.mesh.position.copy(outPos);
        p.mesh.visible = true;
        p.unit = null;
        p.shiftBus = null;
        this.startCommuterWalkAway(p, bus);
      } else if (p.position && p.state !== 'DEAD') {
        // Ambient PedestrianSystem NPC
        p.position.copy(outPos);
        p.mesh.position.copy(outPos);
        p.mesh.visible = true;
        p.ridingBusUnit = null;
        p.busSeatIdx = -1;
        p.state = panic ? 'FLEE' : 'WALK';
        p.stateTimer = panic ? (8 + Math.random() * 5) : 0;
        if (panic && this.game.player) p.fleeOrigin = this.game.player.position.clone();
      }
      idx++;
    }
    bus.busPassengers = [];
  }

  // =========================================================================
  // Player Mode A: Fare-Paying Transit Passenger ([E] / [Space] / [Tab])
  // =========================================================================
  boardBusAsPassenger(player, unit) {
    if (!player || !unit || unit.vehicle.isDestroyed || this.playerRide) return false;
    const isOwner = this.isDepotOwned();
    const minFare = calculateTransitFare(unit.route.typeKey, 1);
    if (!isOwner && player.cash < minFare) {
      this.game.hud?.showToast(`NEED AT LEAST $${minFare} CASH TO RIDE ${unit.route.shortLabel}`);
      return false;
    }
    this.audio?.play('busDoor', 0.6);

    player.ridingBus = unit.vehicle;
    player.inVehicle = false;
    player.velocity.set(0, 0, 0);
    unit.vehicle.setDoorsOpen(true, false);

    this.playerRide = {
      unit,
      bus: unit.vehicle,
      stopRequested: false,
      seatIdx: 1,
      boardingStopId: unit.stopIds[unit.currentStopIdx],
      stopsTraveled: 0
    };

    if (this.game.cameraController) {
      this.game.cameraController.setMode('VEHICLE', unit.vehicle.rotationY);
    }
    this.game.hud?.showToast(
      isOwner
        ? `BOARDED ${unit.route.shortLabel} (FREE OWNER PASS)`
        : `BOARDED ${unit.route.shortLabel} — FARE CHARGED ON ALIGHT ($${FARE_RATES[unit.route.typeKey].base} + $${FARE_RATES[unit.route.typeKey].perStop}/STOP)`
    );
    return true;
  }

  requestNextStop() {
    if (!this.playerRide) return;
    this.playerRide.stopRequested = true;
    this.audio?.play('stopBell', 0.75);
    const nextStop = this.stopsById.get(this.playerRide.unit.stopIds[this.playerRide.unit.nextStopIdx]);
    this.game.hud?.showToast(`🔔 STOP REQUESTED: ${nextStop ? nextStop.name.toUpperCase() : 'NEXT STOP'}`);
  }

  fastTravelToNextStop() {
    if (!this.playerRide) return;
    const { unit, bus } = this.playerRide;
    const targetIdx = unit.nextStopIdx;
    const targetStop = this.stopsById.get(unit.stopIds[targetIdx]);
    if (!targetStop) return;

    this.playerRide.stopsTraveled = Math.max(1, this.playerRide.stopsTraveled + 1);

    bus.position.set(targetStop.x, this.layout.getGroundHeight(targetStop.x, targetStop.z), targetStop.z);
    bus.rotationY = targetStop.heading;
    bus.velocity.set(0, 0);
    bus.speed = 0;
    bus.mesh.position.copy(bus.position);
    bus.mesh.rotation.y = bus.rotationY;
    bus.setDoorsOpen(true, true);

    unit.currentStopIdx = targetIdx;
    unit.nextStopIdx = (targetIdx + 1) % unit.stopIds.length;
    unit.state = 'DWELL';
    unit.dwellTimer = 9.0;
    this.buildLegWaypoints(unit, unit.currentStopIdx, unit.nextStopIdx);

    if (this.game.skyAndLighting) {
      this.game.skyAndLighting.timeOfDay = (this.game.skyAndLighting.timeOfDay + 0.2) % 24;
    }

    this.alightPlayerFromBus(targetStop.name);
  }

  alightPlayerFromBus(stopNameOverride = null) {
    if (!this.playerRide) return;
    const { unit, bus, stopsTraveled } = this.playerRide;
    const player = this.game.player;

    // Charge exact stop-distance fare upon alighting
    const stops = Math.max(1, stopsTraveled);
    const isOwner = this.isDepotOwned();
    const fare = isOwner ? 0 : calculateTransitFare(unit.route.typeKey, stops);
    if (fare > 0 && player.cash >= fare) {
      player.addCash(-fare);
      this.recordCompanyFare(fare, 1, stops);
    }

    const outPos = this.getBusDoorWorldPos(bus, false, 2.25);
    player.position.set(outPos.x, Math.max(CURB_H, this.layout.getGroundHeight(outPos.x, outPos.z)), outPos.z);
    player.velocity.set(0, 0, 0);
    player.mesh.position.copy(player.position);
    player.mesh.visible = true;
    player.ridingBus = null;

    this.playerRide = null;
    if (this.game.cameraController) {
      this.game.cameraController.setMode('FOOT', player.rotationY);
    }
    this.audio?.play('busDoor', 0.45);
    const stopLabel = stopNameOverride ? ` AT ${stopNameOverride.toUpperCase()}` : '';
    this.game.hud?.showToast(
      isOwner
        ? `🚌 ALIGHTED${stopLabel} (${stops} STOP${stops > 1 ? 'S' : ''} — FREE OWNER PASS)`
        : `🚌 ALIGHTED${stopLabel}: PAID $${fare} (${stops} STOP${stops > 1 ? 'S' : ''} TRAVELED)`
    );
  }

  // =========================================================================
  // Player Mode B: Classic GTA [G] "Metro Mule Shift" Bus Driver Side-Job
  // =========================================================================
  startDriverShift(bus) {
    if (!bus || !bus.isBus || this.driverShift) return;
    const islandId = this.layout.getIslandAt(bus.position.x, bus.position.z) === 2 ? 2 : 1;
    const route = BUS_ROUTES.find((r) => r.island === islandId) || BUS_ROUTES[0];
    const stopIds = [...route.stops];

    let bestIdx = 0, bestD = Infinity;
    for (let i = 0; i < stopIds.length; i++) {
      const s = this.stopsById.get(stopIds[i]);
      if (!s) continue;
      const d = (s.x - bus.position.x) ** 2 + (s.z - bus.position.z) ** 2;
      if (d < bestD) { bestD = d; bestIdx = i; }
    }

    const beacon = this.createStopBeacon();
    this.driverShift = {
      bus,
      route,
      stopIds,
      currentIdx: bestIdx,
      stopsDone: 0,
      earned: 0,
      totalCarried: 0,
      passengers: [], // real commuters visibly seated inside player's bus!
      busHealthAtLastStop: bus.health,
      beacon,
      dwellTimer: 0,
      boardCooldown: 0,
      boardedAtCurrentStop: 0,
      alightedAtCurrentStop: 0,
      faresAtCurrentStop: 0,
      isBoarding: false
    };
    this.positionShiftBeacon();
    this.audio?.play('missionStart', 0.75);
    this.game.hud?.showToast(`🚌 DRIVER SHIFT STARTED! PICK UP WAITING NPCS AT BUS HALTS — FARES SCALE BY STOPS TRAVELED`);
  }

  stopDriverShift(reason = 'SHIFT ENDED') {
    if (!this.driverShift) return;
    const sh = this.driverShift;
    while (sh.passengers.length > 0) {
      const c = sh.passengers.pop();
      this.startCommuterWalkAway(c, sh.bus);
    }
    if (sh.beacon && sh.beacon.parent) sh.beacon.parent.remove(sh.beacon);
    const total = sh.earned;
    const carried = sh.totalCarried;
    this.driverShift = null;
    this.game.hud?.showToast(`🚌 ${reason} — ${carried} PAX CARRIED • EARNED: $${total.toLocaleString()}`);
  }

  createNavArrow() {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, side: THREE.DoubleSide });
    // Sleek 3D pointer cone + shaft pointing along -Z (standard forward)
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.05, 4), mat);
    cone.rotation.x = -Math.PI / 2;
    cone.position.z = -0.55;
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.72), new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
    shaft.position.z = 0.25;
    group.add(cone, shaft);
    this.scene.add(group);
    return group;
  }

  /**
   * Returns active next bus-halt navigation target when the player is driving any bus.
   * Uses the active [G] Driver Shift stop if on duty, otherwise the nearest bus halt on the current island.
   */
  getDriverNavTarget(bus) {
    if (!bus || !bus.isBus || bus.isDestroyed) return null;
    let stop = null;
    if (this.driverShift && this.driverShift.bus === bus) {
      stop = this.stopsById.get(this.driverShift.stopIds[this.driverShift.currentIdx]);
    } else {
      const islandId = this.layout.getIslandAt(bus.position.x, bus.position.z) === 2 ? 2 : 1;
      let best = null, bestD = Infinity;
      for (const s of BUS_STOPS) {
        if (s.island !== islandId) continue;
        const d = Math.hypot(s.x - bus.position.x, s.z - bus.position.z);
        if (d < bestD) { bestD = d; best = s; }
      }
      stop = best;
    }
    if (!stop) return null;
    const dist = Math.round(Math.hypot(stop.x - bus.position.x, stop.z - bus.position.z));
    return {
      stop,
      x: stop.x,
      z: stop.z,
      color: 0x00e5ff,
      label: stop.name,
      dist,
      waitingCount: this.getWaitingCountAtStop(stop.id)
    };
  }

  updateDriverNavigationVisuals(dt) {
    const player = this.game.player;
    const drivingBus = !!(player && player.isAlive && player.inVehicle && player.currentVehicle?.isBus);
    if (!drivingBus) {
      this.navArrow.visible = false;
      this.freeNavBeacon.visible = false;
      return;
    }
    const bus = player.currentVehicle;
    const nav = this.getDriverNavTarget(bus);
    if (!nav) {
      this.navArrow.visible = false;
      this.freeNavBeacon.visible = false;
      return;
    }

    // Floating 3D chevron above bus roof pointing straight toward the next bus halt
    const dx = nav.x - bus.position.x;
    const dz = nav.z - bus.position.z;
    const bob = Math.sin(performance.now() * 0.005) * 0.16;
    this.navArrow.visible = true;
    this.navArrow.position.set(bus.position.x, bus.position.y + 4.25 + bob, bus.position.z);
    this.navArrow.rotation.y = yawFromDir(dx, dz);

    // Show free-roam curb beacon when not already displaying the shift beacon
    const hasShiftBeacon = !!(this.driverShift && this.driverShift.bus === bus);
    this.freeNavBeacon.visible = !hasShiftBeacon;
    if (!hasShiftBeacon) {
      this.freeNavBeacon.position.set(nav.x, 0.02, nav.z);
      this.freeNavBeacon.rotation.y += dt * 1.4;
    }
  }

  createStopBeacon() {
    const group = new THREE.Group();
    const cylMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 5.5, 20, 1, true), cylMat);
    cyl.position.y = 2.75;
    group.add(cyl);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.8, 3.6, 24),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    group.add(ring);

    this.scene.add(group);
    return group;
  }

  positionShiftBeacon() {
    if (!this.driverShift) return;
    const stop = this.stopsById.get(this.driverShift.stopIds[this.driverShift.currentIdx]);
    if (!stop) return;
    this.driverShift.beacon.position.set(stop.x, 0.02, stop.z);
  }

  updateDriverShift(dt) {
    const sh = this.driverShift;
    if (!sh) return;
    const player = this.game.player;
    if (!player.inVehicle || player.currentVehicle !== sh.bus || sh.bus.isDestroyed) {
      this.stopDriverShift('LEFT BUS — SHIFT ENDED');
      return;
    }

    const stop = this.stopsById.get(sh.stopIds[sh.currentIdx]);
    if (!stop) return;

    sh.beacon.rotation.y += dt * 1.6;

    const dist = Math.hypot(sh.bus.position.x - stop.x, sh.bus.position.z - stop.z);
    if (dist < 7.0 && Math.abs(sh.bus.speed) < 1.2) {
      if (!sh.isBoarding) {
        sh.isBoarding = true;
        sh.dwellTimer = 4.2;
        sh.boardCooldown = 0.25;
        sh.boardedAtCurrentStop = 0;
        sh.alightedAtCurrentStop = 0;
        sh.faresAtCurrentStop = 0;
        sh.bus.setDoorsOpen(true, true);

        // Ensure waiting commuters exist at this bus halt
        const curWait = this.getWaitingCountAtStop(stop.id);
        if (curWait < 2) {
          for (let k = curWait; k < 3; k++) this.spawnCommuterAtStop(stop);
        }

        // Increment stopsTraveled for everyone onboard & alight passengers reaching their destination stop!
        const ownerMult = this.isDepotOwned() ? 1.25 : 1.0;
        for (let i = sh.passengers.length - 1; i >= 0; i--) {
          const pax = sh.passengers[i];
          pax.stopsTraveled = (pax.stopsTraveled || 0) + 1;
          if (pax.targetStopId === stop.id) {
            sh.passengers.splice(i, 1);
            const { fare, stops } = this.alightCommuterFromBus(pax, sh.bus, stop, sh.bus.typeKey);
            const driverCut = Math.round(fare * 3.5 * ownerMult); // driver shift bonus multiplier over base ticket
            sh.faresAtCurrentStop += driverCut;
            sh.alightedAtCurrentStop++;
            sh.totalCarried++;
            this.recordCompanyFare(fare, 1, stops);
          }
        }
      }

      // Walk waiting commuters from shelter into Door_Front
      sh.boardCooldown -= dt;
      if (sh.boardCooldown <= 0 && sh.passengers.length < PASSENGER_SEAT_OFFSETS.length) {
        const nextWaiter = this.commuters.find((c) => c.state === 'WAIT' && c.stopId === stop.id);
        if (nextWaiter) {
          this.startCommuterBoarding(nextWaiter, sh.bus, null, sh.stopIds, sh.currentIdx, true);
          sh.boardCooldown = 0.55;
        }
      }

      sh.dwellTimer -= dt;
      if (sh.dwellTimer <= 0) {
        const smoothBonus = (sh.bus.health >= sh.busHealthAtLastStop - 5) ? 50 : 0;
        const boardingBonus = sh.boardedAtCurrentStop * 15;
        const totalPayout = sh.faresAtCurrentStop + boardingBonus + smoothBonus;

        if (totalPayout > 0) player.addCash(totalPayout);
        sh.earned += totalPayout;
        sh.stopsDone++;
        sh.busHealthAtLastStop = sh.bus.health;
        sh.isBoarding = false;
        sh.bus.setDoorsOpen(false, true);
        this.audio?.play('pickup', 0.85);

        if (sh.stopsDone >= sh.stopIds.length) {
          const circuitBonus = this.isDepotOwned() ? 2000 : 1500;
          player.addCash(circuitBonus);
          sh.earned += circuitBonus;
          if (this.events) this.events.emit('bus:circuit_completed', { routeId: sh.route.id });
          this.audio?.play('missionPassed', 0.85);
          this.game.hud?.showToast(`🏆 CIRCUIT COMPLETE! +$${circuitBonus.toLocaleString()} BONUS (MULE STOCK UP!)`);
          sh.stopsDone = 0;
        } else {
          this.game.hud?.showToast(
            `🚌 ${stop.name.toUpperCase()}: +${sh.boardedAtCurrentStop} BOARDED • ${sh.alightedAtCurrentStop} DROPPED (+$${totalPayout}) • ONBOARD: ${sh.passengers.length}/${PASSENGER_SEAT_OFFSETS.length}`
          );
        }

        sh.currentIdx = (sh.currentIdx + 1) % sh.stopIds.length;
        this.positionShiftBeacon();
      }
    } else if (sh.isBoarding && Math.abs(sh.bus.speed) > 2.0) {
      sh.isBoarding = false;
      sh.bus.setDoorsOpen(false, false);
    }
  }

  // =========================================================================
  // Main Per-Frame Simulation Update
  // =========================================================================
  update(dt, playerPos, allCars, effects) {
    this.syncBridgeState();
    this.replenishBusStops(dt);
    this.updateCommuters(dt);

    const profile = this.getServiceProfile();
    const isNight = this.game.skyAndLighting ? !!this.game.skyAndLighting.isNight : false;

    for (const db of this.depotBuses) {
      if (db.driver !== 'player') {
        db.stepPhysics(dt, null, effects);
      }
    }

    for (const unit of this.units) {
      const bus = unit.vehicle;
      if (!bus) continue;

      bus.updateAutoHeadlights(isNight);

      if (bus.isDestroyed) {
        if (!unit.destroyedNotified) {
          unit.destroyedNotified = true;
          unit.state = 'DESTROYED';
          unit.respawnTimer = 35;
          this.evacuateUnitPassengers(unit, true);
          if (this.playerRide && this.playerRide.unit === unit) {
            this.alightPlayerFromBus();
          }
          if (this.events) this.events.emit('bus:destroyed', { routeId: unit.route.id });
        }
        bus.stepPhysics(dt, null, effects);
        unit.respawnTimer -= dt;
        if (unit.respawnTimer <= 0) {
          this.respawnUnit(unit);
        }
        continue;
      }

      if (bus.driver === 'player') {
        if (unit.state !== 'HIJACKED') this.onBusHijacked(bus);
        continue;
      }
      if (unit.state === 'HIJACKED') {
        bus.stepPhysics(dt, null, effects);
        unit.respawnTimer -= dt;
        if (unit.respawnTimer <= 0 && playerPos && bus.position.distanceTo(playerPos) > 130) {
          this.respawnUnit(unit);
        }
        continue;
      }

      if (unit.state === 'DWELL') {
        this.updateUnitDwell(unit, dt, profile, effects);
      } else {
        this.updateUnitDriving(unit, dt, profile, playerPos, allCars, effects);
      }

      // Sync any ambient PedestrianSystem NPCs seated inside this bus
      this.syncAmbientSeatedPassengers(unit);
    }

    this.updatePlayerPassengerRide(dt);
    this.updateDriverShift(dt);
    this.updateDriverNavigationVisuals(dt);
  }

  updateUnitDwell(unit, dt, profile, effects) {
    const bus = unit.vehicle;
    bus.setDoorsOpen(true, true);
    bus.stepPhysics(dt, { throttle: bus.speed > 0.3 ? -0.8 : 0, steer: 0, handbrake: true }, effects);

    const currentStop = this.stopsById.get(unit.stopIds[unit.currentStopIdx]);

    // 1. Alight passengers whose destination is this stop & calculate exact stop-distance fare!
    if (unit.alightCooldown > 0) unit.alightCooldown -= dt;
    if (currentStop && unit.alightCooldown <= 0) {
      const idx = unit.passengers.findIndex((p) => p.targetStopId === currentStop.id);
      if (idx !== -1) {
        const [p] = unit.passengers.splice(idx, 1);
        bus.busPassengers = unit.passengers;
        if (p.rig && p.pos) {
          const { fare, stops } = this.alightCommuterFromBus(p, bus, currentStop, unit.route.typeKey);
          this.recordCompanyFare(fare, 1, stops);
          this.companyStats.lastStopReceipt = `${currentStop.name}: +$${fare} (${stops} stop${stops > 1 ? 's' : ''})`;
        } else {
          const stops = Math.max(1, p.stopsTraveled || 1);
          const fare = calculateTransitFare(unit.route.typeKey, stops);
          this.recordCompanyFare(fare, 1, stops);
          this.alightAmbientNpcAtStop(p, bus, currentStop);
        }
        unit.alightCooldown = 0.50;
      }
    }

    // 2. Walk waiting bus-halt commuters to Door_Front to board!
    if (unit.boardCooldown > 0) unit.boardCooldown -= dt;
    if (currentStop && unit.boardCooldown <= 0 && unit.passengers.length < PASSENGER_SEAT_OFFSETS.length) {
      const waitingCommuter = this.commuters.find((c) => c.state === 'WAIT' && c.stopId === currentStop.id);
      if (waitingCommuter) {
        this.startCommuterBoarding(waitingCommuter, bus, unit, unit.stopIds, unit.currentStopIdx, false);
        unit.boardCooldown = 0.65;
      } else {
        const waitingNpc = this.findNextQueuedAmbientNpcAtStop(currentStop);
        if (waitingNpc) {
          this.boardAmbientNpcOntoUnit(waitingNpc, unit, currentStop);
          unit.boardCooldown = 0.65;
        }
      }
    }

    unit.dwellTimer -= dt;
    if (unit.dwellTimer <= 0) {
      bus.setDoorsOpen(false, true);
      unit.state = 'DRIVING';
      unit.stuckTimer = 0;
      unit.lastPos.set(bus.position.x, bus.position.z);
    }
  }

  updateUnitDriving(unit, dt, profile, playerPos, allCars, effects) {
    const bus = unit.vehicle;
    bus.setDoorsOpen(false, false);

    if (!unit.waypoints.length || unit.wpIdx >= unit.waypoints.length) {
      this.arriveAtNextStop(unit, profile);
      return;
    }

    const wp = unit.waypoints[unit.wpIdx];
    const dx = wp.x - bus.position.x;
    const dz = wp.z - bus.position.z;
    const dist = Math.hypot(dx, dz);

    const reachDist = wp.isStop ? 3.2 : (wp.isPivot ? 4.8 : (wp.checkLight ? 5.0 : (wp.isApproach ? 5.2 : 5.8)));
    if (dist < reachDist) {
      if (wp.isStop) {
        this.arriveAtNextStop(unit, profile);
        return;
      }
      unit.wpIdx++;
      if (unit.wpIdx >= unit.waypoints.length) {
        this.arriveAtNextStop(unit, profile);
        return;
      }
    }

    let mustStop = false;
    if (wp.checkLight && wp.axis && dist > 2.2 && dist < 14.5) {
      const light = this.layout.getLightState(wp.axis);
      if (light !== 'green') mustStop = true;
    }

    const fwdX = -Math.sin(bus.rotationY);
    const fwdZ = -Math.cos(bus.rotationY);
    const followDist = 15.5;

    if (!mustStop && playerPos && !this.playerRide && Math.abs(playerPos.y - bus.position.y) < 3.0) {
      const px = playerPos.x - bus.position.x;
      const pz = playerPos.z - bus.position.z;
      const ahead = px * fwdX + pz * fwdZ;
      const lat = Math.abs(px * (-fwdZ) + pz * fwdX);
      if (ahead > 4.5 && ahead < followDist && lat < 2.6) mustStop = true;
    }

    if (!mustStop && allCars) {
      for (let i = 0; i < allCars.length; i++) {
        const other = allCars[i];
        if (!other || other === bus || Math.abs(other.position.y - bus.position.y) > 3.0) continue;
        const ox = other.position.x - bus.position.x;
        const oz = other.position.z - bus.position.z;
        const ahead = ox * fwdX + oz * fwdZ;
        const lat = Math.abs(ox * (-fwdZ) + oz * fwdX);
        if (ahead > 4.5 && ahead < followDist + (other.isBus ? 3.5 : 0) && lat < 2.5) {
          mustStop = true;
          break;
        }
      }
    }

    const desiredYaw = yawFromDir(dx, dz);
    const angleDiff = wrapAngle(desiredYaw - bus.rotationY);
    const steer = clamp(angleDiff * 2.1, -1, 1);

    let throttle = 0;
    if (mustStop) {
      throttle = bus.speed > 0.6 ? -0.95 : 0;
    } else {
      const turnSlow = Math.abs(angleDiff) > 0.30 ? 0.42 : 1.0;
      const stopSlow = wp.isStop ? clamp(dist / 16, 0.25, 1.0) : 1.0;
      const targetSpeed = profile.cruiseSpeed * turnSlow * stopSlow;
      throttle = bus.speed < targetSpeed ? 0.72 : -0.25;
    }

    bus.stepPhysics(dt, { throttle, steer, handbrake: false }, effects);

    const moved = Math.hypot(bus.position.x - unit.lastPos.x, bus.position.z - unit.lastPos.z);
    if (moved > 1.2) {
      unit.stuckTimer = 0;
      unit.lastPos.set(bus.position.x, bus.position.z);
    } else if (!mustStop) {
      unit.stuckTimer += dt;
      if (unit.stuckTimer > 9.0) {
        unit.stuckTimer = 0;
        const nextWp = unit.waypoints[Math.min(unit.wpIdx, unit.waypoints.length - 1)];
        if (nextWp) {
          bus.position.set(nextWp.x, this.layout.getGroundHeight(nextWp.x, nextWp.z), nextWp.z);
          bus.velocity.set(0, 0);
          bus.speed = 4;
          bus.mesh.position.copy(bus.position);
        }
      }
    }
  }

  arriveAtNextStop(unit, profile) {
    const bus = unit.vehicle;
    const prevIdx = unit.currentStopIdx;
    unit.currentStopIdx = unit.nextStopIdx;
    unit.nextStopIdx = (unit.currentStopIdx + 1) % unit.stopIds.length;
    unit.state = 'DWELL';

    // Increment stopsTraveled for every passenger currently onboard this bus!
    for (let i = 0; i < unit.passengers.length; i++) {
      unit.passengers[i].stopsTraveled = (unit.passengers[i].stopsTraveled || 0) + 1;
    }
    if (this.playerRide && this.playerRide.unit === unit) {
      this.playerRide.stopsTraveled++;
    }

    const playerRequestedHere = this.playerRide && this.playerRide.unit === unit && this.playerRide.stopRequested;
    unit.dwellTimer = playerRequestedHere ? 11.0 : profile.dwellSec;
    if (playerRequestedHere) {
      this.playerRide.stopRequested = false;
      const stop = this.stopsById.get(unit.stopIds[unit.currentStopIdx]);
      const estFare = calculateTransitFare(unit.route.typeKey, Math.max(1, this.playerRide.stopsTraveled));
      this.game.hud?.showToast(
        `🚌 ARRIVED: ${stop ? stop.name.toUpperCase() : 'BUS STOP'} — PRESS [F] TO ALIGHT (${this.isDepotOwned() ? 'FREE' : `$${estFare}`})`
      );
    }

    if (unit.currentStopIdx === 0 && prevIdx !== 0 && this.events) {
      this.events.emit('bus:circuit_completed', { routeId: unit.route.id });
    }

    this.buildLegWaypoints(unit, unit.currentStopIdx, unit.nextStopIdx);
    bus.setDoorsOpen(true, true);
  }

  findNextQueuedAmbientNpcAtStop(stop) {
    const peds = this.game.pedestrians?.pedestrians;
    if (!peds) return null;
    for (let i = 0; i < peds.length; i++) {
      const npc = peds[i];
      if (!npc || npc.state !== 'WAIT_BUS') continue;
      if (npc.busStopId === stop.id) return npc;
    }
    return null;
  }

  boardAmbientNpcOntoUnit(npc, unit, currentStop) {
    if (npc.busQueueSlot) {
      npc.busQueueSlot.occupiedBy = null;
      npc.busQueueSlot = null;
    }
    const usedSeats = new Set(unit.passengers.map((p) => p.seatIdx));
    let seatIdx = 0;
    while (usedSeats.has(seatIdx) && seatIdx < PASSENGER_SEAT_OFFSETS.length) seatIdx++;
    if (seatIdx >= PASSENGER_SEAT_OFFSETS.length) return;

    const n = unit.stopIds.length;
    const hops = 1 + Math.floor(Math.random() * Math.min(4, Math.max(1, n - 1)));
    const targetStopId = unit.stopIds[(unit.currentStopIdx + hops) % n];

    npc.state = 'RIDING_BUS';
    npc.ridingBusUnit = unit;
    npc.busSeatIdx = seatIdx;
    npc.seatIdx = seatIdx;
    npc.targetStopId = targetStopId;
    npc.stopsTraveled = 0;
    npc.busStopId = null;
    unit.passengers.push(npc);
    unit.vehicle.busPassengers = unit.passengers;
  }

  alightAmbientNpcAtStop(npc, bus, stop) {
    if (!npc || npc.state === 'DEAD') return;
    const outPos = this.getBusDoorWorldPos(bus, false, 2.15);
    npc.position.copy(outPos);
    npc.mesh.position.copy(outPos);
    npc.mesh.visible = true;
    npc.ridingBusUnit = null;
    npc.busSeatIdx = -1;
    npc.state = 'WALK';
    npc.stateTimer = 0;
    if (npc.brain) {
      npc.brain.currentGoal = null;
      npc.brain.path = [];
      npc.brain.tickCooldown = 0.1;
    }
  }

  syncAmbientSeatedPassengers(unit) {
    const bus = unit.vehicle;
    const rightX = Math.cos(bus.rotationY);
    const rightZ = -Math.sin(bus.rotationY);
    const fwdX = -Math.sin(bus.rotationY);
    const fwdZ = -Math.cos(bus.rotationY);

    for (let i = unit.passengers.length - 1; i >= 0; i--) {
      const p = unit.passengers[i];
      if (p.rig && p.pos) continue; // dedicated commuters synced in updateCommuters()
      if (!p || p.state !== 'RIDING_BUS') {
        unit.passengers.splice(i, 1);
        continue;
      }
      const seat = PASSENGER_SEAT_OFFSETS[p.busSeatIdx] || PASSENGER_SEAT_OFFSETS[0];
      p.position.set(
        bus.position.x + rightX * seat.x - fwdX * seat.z,
        bus.position.y + seat.y - bus.kneelProgress * 0.07,
        bus.position.z + rightZ * seat.x - fwdZ * seat.z
      );
      p.rotationY = bus.rotationY;
      p.mesh.position.copy(p.position);
      p.mesh.rotation.y = bus.rotationY;
      p.mesh.visible = true;
    }
  }

  updatePlayerPassengerRide(dt) {
    if (!this.playerRide) return;
    const { unit, bus, stopsTraveled } = this.playerRide;
    const player = this.game.player;
    if (!player.isAlive || bus.isDestroyed) {
      this.alightPlayerFromBus();
      return;
    }

    const rightX = Math.cos(bus.rotationY);
    const rightZ = -Math.sin(bus.rotationY);
    const fwdX = -Math.sin(bus.rotationY);
    const fwdZ = -Math.cos(bus.rotationY);
    const seat = PASSENGER_SEAT_OFFSETS[this.playerRide.seatIdx];

    player.position.set(
      bus.position.x + rightX * seat.x - fwdX * seat.z,
      bus.position.y + seat.y - bus.kneelProgress * 0.07,
      bus.position.z + rightZ * seat.x - fwdZ * seat.z
    );
    player.rotationY = bus.rotationY;
    player.mesh.position.copy(player.position);
    player.mesh.rotation.y = bus.rotationY;
    player.mesh.visible = false;

    const nextStop = this.stopsById.get(unit.stopIds[unit.nextStopIdx]);
    const dist = nextStop ? Math.hypot(nextStop.x - bus.position.x, nextStop.z - bus.position.z) : 0;
    const eta = Math.max(1, Math.round(dist / 13.5));
    const curFare = this.isDepotOwned() ? 0 : calculateTransitFare(unit.route.typeKey, Math.max(1, stopsTraveled));
    const reqTag = this.playerRide.stopRequested ? ' • 🔔 STOP REQUESTED' : ' • [SPACE] BELL';
    this.game.hud?.showActionPrompt(
      `🚌 ${unit.route.shortLabel} (${unit.passengers.length}/10 PAX) → ${nextStop ? nextStop.name.toUpperCase() : 'NEXT'} (${eta}s) • FARE: $${curFare}${reqTag} • [TAB] SKIP • [F] ALIGHT`
    );
  }

  respawnUnit(unit) {
    const startStop = this.stopsById.get(unit.stopIds[0]);
    if (!startStop) return;
    const oldBus = unit.vehicle;
    const vIdx = this.vehicles.indexOf(oldBus);
    if (vIdx !== -1) this.vehicles.splice(vIdx, 1);
    oldBus.destroy();

    const bus = new Vehicle(
      this.scene,
      this.layout,
      this.colliders,
      this.audio,
      unit.route.typeKey,
      startStop.x,
      startStop.z,
      startStop.heading,
      unit.route.color
    );
    bus.isOccupied = true;
    bus.driver = 'bus_ai';
    bus.busRouteId = unit.route.id;
    bus.useSpotLight = false;
    bus.autoHeadlightEligible = true;

    unit.vehicle = bus;
    unit.currentStopIdx = 0;
    unit.nextStopIdx = 1 % unit.stopIds.length;
    unit.state = 'DWELL';
    unit.dwellTimer = 6.0;
    unit.destroyedNotified = false;
    unit.passengers = [];
    this.buildLegWaypoints(unit, 0, unit.nextStopIdx);
    this.vehicles.push(bus);
  }
}
