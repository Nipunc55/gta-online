import * as THREE from 'three';
import { DEV_CONFIG } from './DevConfig.js';
import { ROADS, ISLAND2_ROADS_X, ISLAND2_ROADS_Z, BRIDGE_X_MIN, BRIDGE_X_MAX } from '../world/CityLayout.js';

const SAMPLE_INTERVAL_S = 0.5;
const FLUSH_INTERVAL_MS = 5000;
const ANOMALY_COOLDOWN_S = 15.0;
const MAX_RECENT_ANOMALIES = 25;

/**
 * Point-to-segment distance in 2D XZ plane.
 */
function distToSegmentXZ(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-4) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  return Math.hypot(px - (ax + t * abx), pz - (az + t * abz));
}

/**
 * Dev-only automated QA monitor for Traffic Vehicles, Buses, and Pedestrians.
 * Samples entity invariants at 2 Hz, exposes live status for the 2D Map AI Debug layer,
 * and persists compact reports to `logs/qa/<feature>/latest-qa.json`.
 */
export class DevAIQALogger {
  /**
   * @param {import('../main.js').Game} game
   */
  constructor(game) {
    this.game = game;
    this.feature = DEV_CONFIG.perfFeature || 'default';
    this.startedAt = new Date().toISOString();
    this.startMs = performance.now();
    this.elapsedSimSec = 0;

    this._sampleAccum = 0;
    this._lastFlushMs = this.startMs;
    this._flushInFlight = false;
    this._disposed = false;
    this._tmpVec = new THREE.Vector3();

    this._carTrack = new WeakMap();
    this._pedTrack = new WeakMap();

    this.anomalyCounts = {
      STUCK_TRAFFIC: 0,
      CAR_OVERLAP: 0,
      OFF_ROAD_CAR: 0,
      FLOATING_OR_NAN_CAR: 0,
      STUCK_BUS: 0,
      OFF_ROAD_BUS: 0,
      STUCK_PED: 0,
      FLOATING_OR_NAN_PED: 0,
      RIG_NOT_LOADED: 0,
      WALL_CLIP_PED: 0
    };
    this.anomalyTotal = 0;
    this.recentAnomalies = [];
    this.lastCounts = {
      trafficTotal: 0,
      trafficMoving: 0,
      trafficStopped: 0,
      trafficParked: 0,
      busesActive: 0,
      pedTotal: 0,
      pedByState: {},
      pedGlbLoaded: 0,
      pedGlbTotal: 0
    };

    if (DEV_CONFIG.qaLog) {
      this._onVisibility = () => {
        if (document.visibilityState === 'hidden') this.flush(true);
      };
      this._onPageHide = () => this.flush(true);
      window.addEventListener('visibilitychange', this._onVisibility);
      window.addEventListener('pagehide', this._onPageHide);
    }
  }

  onPaused() {
    if (DEV_CONFIG.qaLog) this.flush(true);
  }

  getCarStatus(car) {
    return this._carTrack.get(car) || null;
  }

  getPedStatus(ped) {
    return this._pedTrack.get(ped) || null;
  }

  getVerdict() {
    const critical =
      this.anomalyCounts.FLOATING_OR_NAN_CAR +
      this.anomalyCounts.FLOATING_OR_NAN_PED +
      this.anomalyCounts.RIG_NOT_LOADED;
    if (critical > 0 || this.anomalyTotal >= 10) return 'FAIL';
    if (this.anomalyTotal > 0) return 'WARN';
    return 'PASS';
  }

  getSummary() {
    return {
      feature: this.feature,
      startedAt: this.startedAt,
      updatedAt: new Date().toISOString(),
      durationSec: Math.round(this.elapsedSimSec),
      verdict: this.getVerdict(),
      anomalyTotal: this.anomalyTotal,
      counts: this.lastCounts,
      anomalyCounts: { ...this.anomalyCounts },
      recentAnomalies: this.recentAnomalies.slice(-MAX_RECENT_ANOMALIES)
    };
  }

  _recordAnomaly(tracker, code, entityType, label, x, z, detail) {
    if (!tracker._cooldowns) tracker._cooldowns = {};
    const lastT = tracker._cooldowns[code] ?? -Infinity;
    if (this.elapsedSimSec - lastT < ANOMALY_COOLDOWN_S) return;
    tracker._cooldowns[code] = this.elapsedSimSec;
    tracker.lastAnomaly = code;
    tracker.lastAnomalyDetail = detail;
    tracker.lastAnomalyT = Math.round(this.elapsedSimSec * 10) / 10;

    if (this.anomalyCounts[code] !== undefined) {
      this.anomalyCounts[code]++;
    }
    this.anomalyTotal++;

    this.recentAnomalies.push({
      t: tracker.lastAnomalyT,
      code,
      entityType,
      label,
      x: Number.isFinite(x) ? Math.round(x * 10) / 10 : null,
      z: Number.isFinite(z) ? Math.round(z * 10) / 10 : null,
      detail
    });
    if (this.recentAnomalies.length > MAX_RECENT_ANOMALIES) {
      this.recentAnomalies.shift();
    }
  }

  update(dt) {
    const safeDt = Math.min(0.25, Math.max(0, dt || 0));
    this.elapsedSimSec += safeDt;
    this._sampleAccum += safeDt;
    if (this._sampleAccum < SAMPLE_INTERVAL_S) return;

    const stepDt = this._sampleAccum;
    this._sampleAccum = 0;
    this._sampleAll(stepDt);

    if (DEV_CONFIG.qaLog) {
      const now = performance.now();
      if (now - this._lastFlushMs >= FLUSH_INTERVAL_MS) {
        this.flush(false);
      }
    }
  }

  _sampleAll(stepDt) {
    const layout = this.game.layout;
    const colliders = this.game.colliders;
    const traffic = this.game.traffic;
    const pedSys = this.game.pedestrians;
    const buses = this.game.busTransit?.units || [];

    // --- 1. Traffic & Bus Checks ---
    const cars = traffic?.vehicles || [];
    const aiMeta = traffic?.aiMeta;
    let moving = 0;
    let stopped = 0;
    let parked = 0;
    const activeAiCars = [];

    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      let tr = this._carTrack.get(car);
      if (!tr) {
        tr = { stuckSec: 0, overlapSec: 0, lastAnomaly: null, lastAnomalyDetail: '', lastAnomalyT: 0 };
        this._carTrack.set(car, tr);
      }

      const pos = car.position;
      const validPos = Number.isFinite(pos.x) && Number.isFinite(pos.y) && Number.isFinite(pos.z);
      if (!validPos) {
        this._recordAnomaly(tr, 'FLOATING_OR_NAN_CAR', 'vehicle', car.spec?.id || 'car', 0, 0, 'NaN/Infinite position');
        continue;
      }

      if (!car.isDestroyed && layout) {
        const groundY = layout.getGroundHeight(pos.x, pos.z);
        if (Math.abs(pos.y - groundY) > 0.65) {
          this._recordAnomaly(tr, 'FLOATING_OR_NAN_CAR', 'vehicle', car.spec?.id || 'car', pos.x, pos.z, `y=${pos.y.toFixed(2)} vs ground=${groundY.toFixed(2)}`);
        }
      }

      if (car.driver !== 'traffic' || car.isDestroyed) {
        parked++;
        tr.stuckSec = 0;
        tr.overlapSec = 0;
        continue;
      }

      activeAiCars.push(car);
      const spd = Math.abs(car.speed || 0);
      if (spd >= 0.35) {
        moving++;
        tr.stuckSec = 0;
      } else {
        stopped++;
        const meta = aiMeta?.get(car);
        let atRedLight = false;
        if (meta?.fromNode && meta?.toNode && layout) {
          const axis = Math.abs(meta.toNode.z - meta.fromNode.z) > Math.abs(meta.toNode.x - meta.fromNode.x) ? 'z' : 'x';
          const light = layout.getLightState(axis);
          const distNode = Math.hypot(meta.toNode.x - pos.x, meta.toNode.z - pos.z);
          if (light !== 'green' && distNode < 32) {
            atRedLight = true;
          }
        }
        if (atRedLight) {
          tr.stuckSec = 0;
        } else {
          tr.stuckSec += stepDt;
          if (tr.stuckSec >= 12.0) {
            this._recordAnomaly(tr, 'STUCK_TRAFFIC', 'vehicle', car.spec?.id || 'car', pos.x, pos.z, `Stopped ${tr.stuckSec.toFixed(1)}s away from red light`);
          }
        }
      }

      // Off-road lane check
      const meta = aiMeta?.get(car);
      if (meta?.fromNode && meta?.toNode && meta.fromNode !== meta.toNode && (meta.panicTimer || 0) <= 0) {
        const segDist = distToSegmentXZ(pos.x, pos.z, meta.fromNode.x, meta.fromNode.z, meta.toNode.x, meta.toNode.z);
        if (segDist > 9.0) {
          this._recordAnomaly(tr, 'OFF_ROAD_CAR', 'vehicle', car.spec?.id || 'car', pos.x, pos.z, `Off road centerline by ${segDist.toFixed(1)}m`);
        }
      }
    }

    // Pairwise overlap check on active AI traffic
    for (let i = 0; i < activeAiCars.length; i++) {
      const a = activeAiCars[i];
      const trA = this._carTrack.get(a);
      let overlapped = false;
      for (let j = i + 1; j < activeAiCars.length; j++) {
        const b = activeAiCars[j];
        if (Math.abs(a.position.y - b.position.y) > 2.0) continue;
        const d2 = (a.position.x - b.position.x) ** 2 + (a.position.z - b.position.z) ** 2;
        if (d2 < 8.4) {
          overlapped = true;
          const trB = this._carTrack.get(b);
          if (trB) trB.overlapSec += stepDt;
          break;
        }
      }
      if (overlapped) {
        trA.overlapSec += stepDt;
        if (trA.overlapSec >= 2.5) {
          this._recordAnomaly(trA, 'CAR_OVERLAP', 'vehicle', a.spec?.id || 'car', a.position.x, a.position.z, `Vehicle pileup/overlap (${trA.overlapSec.toFixed(1)}s)`);
        }
      } else {
        trA.overlapSec = Math.max(0, trA.overlapSec - stepDt);
      }
    }

    // --- 1b. Scheduled Transit Bus Checks ---
    let activeBusCount = 0;
    for (let i = 0; i < buses.length; i++) {
      const unit = buses[i];
      const bus = unit?.vehicle;
      if (!bus || bus.isDestroyed) continue;
      activeBusCount++;
      let tr = this._carTrack.get(bus);
      if (!tr) {
        tr = { stuckSec: 0, overlapSec: 0, lastAnomaly: null, lastAnomalyDetail: '', lastAnomalyT: 0 };
        this._carTrack.set(bus, tr);
      }

      const pos = bus.position;
      if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z)) {
        this._recordAnomaly(tr, 'FLOATING_OR_NAN_CAR', 'bus', unit.id || 'bus', 0, 0, 'NaN/Infinite bus position');
        continue;
      }

      if (unit.state !== 'DRIVING') {
        tr.stuckSec = 0;
        continue;
      }

      // Check distance to nearest road centerline (Island 1, Island 2, or Ocean Bay Bridge)
      let minRoadDist = Infinity;
      if (pos.x >= BRIDGE_X_MIN && pos.x <= BRIDGE_X_MAX) {
        minRoadDist = Math.abs(pos.z);
      } else if (pos.x < BRIDGE_X_MIN) {
        for (let k = 0; k < ISLAND2_ROADS_X.length; k++) minRoadDist = Math.min(minRoadDist, Math.abs(pos.x - ISLAND2_ROADS_X[k]));
        for (let k = 0; k < ISLAND2_ROADS_Z.length; k++) minRoadDist = Math.min(minRoadDist, Math.abs(pos.z - ISLAND2_ROADS_Z[k]));
      } else {
        for (let k = 0; k < ROADS.length; k++) {
          minRoadDist = Math.min(minRoadDist, Math.abs(pos.x - ROADS[k]), Math.abs(pos.z - ROADS[k]));
        }
      }
      if (minRoadDist > 10.5) {
        this._recordAnomaly(tr, 'OFF_ROAD_BUS', 'bus', unit.id || 'bus', pos.x, pos.z, `Bus off road centerline by ${minRoadDist.toFixed(1)}m`);
      }

      if (Math.abs(bus.speed || 0) >= 0.35) {
        tr.stuckSec = 0;
      } else {
        const wp = unit.waypoints?.[unit.wpIdx];
        let atRedLight = false;
        if (wp?.checkLight && wp?.axis && layout && layout.getLightState(wp.axis) !== 'green') {
          if (Math.hypot(wp.x - pos.x, wp.z - pos.z) < 20) atRedLight = true;
        }
        if (atRedLight) {
          tr.stuckSec = 0;
        } else {
          tr.stuckSec += stepDt;
          if (tr.stuckSec >= 15.0) {
            this._recordAnomaly(tr, 'STUCK_BUS', 'bus', unit.id || 'bus', pos.x, pos.z, `Bus stopped ${tr.stuckSec.toFixed(1)}s away from red light`);
          }
        }
      }
    }

    // --- 2. Pedestrian Checks ---
    const peds = pedSys?.pedestrians || [];
    const pedByState = {};
    let pedGlbLoaded = 0;
    let pedGlbTotal = 0;

    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      const st = p.state || 'UNKNOWN';
      pedByState[st] = (pedByState[st] || 0) + 1;

      let tr = this._pedTrack.get(p);
      if (!tr) {
        tr = {
          spawnT: this.elapsedSimSec,
          anchorX: p.position.x,
          anchorZ: p.position.z,
          stillSec: 0,
          clipSec: 0,
          lastAnomaly: null,
          lastAnomalyDetail: '',
          lastAnomalyT: 0
        };
        this._pedTrack.set(p, tr);
      }

      const pos = p.position;
      const validPos = Number.isFinite(pos.x) && Number.isFinite(pos.y) && Number.isFinite(pos.z);
      if (!validPos) {
        this._recordAnomaly(tr, 'FLOATING_OR_NAN_PED', 'pedestrian', p.role || 'ped', 0, 0, 'NaN/Infinite position');
        continue;
      }

      // GLB Rig & Animation health
      if (p.rig?.isGLB) {
        pedGlbTotal++;
        if (p.rig.loaded) {
          pedGlbLoaded++;
          if (!p.rig.activeActionName && this.elapsedSimSec - tr.spawnT > 8.0) {
            this._recordAnomaly(tr, 'RIG_NOT_LOADED', 'pedestrian', p.role || 'ped', pos.x, pos.z, 'GLB loaded without active animation clip');
          }
        } else if (this.elapsedSimSec - tr.spawnT > 8.0) {
          this._recordAnomaly(tr, 'RIG_NOT_LOADED', 'pedestrian', p.role || 'ped', pos.x, pos.z, `GLB not loaded after 8s (${p.rig.url || ''})`);
        }
      }

      const skipHeightCheck =
        st === 'RAGDOLL' ||
        st === 'CARRIED' ||
        st === 'IN_TRUNK' ||
        st === 'RIDING_BUS' ||
        st === 'IN_PLAYER_CAR' ||
        p.brain?.activity === 'SUNBATHE';

      if (!skipHeightCheck && layout) {
        const groundY = layout.getGroundHeight(pos.x, pos.z);
        if (Math.abs(pos.y - groundY) > 0.45) {
          this._recordAnomaly(tr, 'FLOATING_OR_NAN_PED', 'pedestrian', p.role || 'ped', pos.x, pos.z, `state=${st} y=${pos.y.toFixed(2)} vs ground=${groundY.toFixed(2)}`);
        }
      }

      if (st === 'WALK') {
        const moved = Math.hypot(pos.x - tr.anchorX, pos.z - tr.anchorZ);
        if (moved >= 0.55) {
          tr.anchorX = pos.x;
          tr.anchorZ = pos.z;
          tr.stillSec = 0;
        } else {
          tr.stillSec += stepDt;
          if (tr.stillSec >= 8.0) {
            this._recordAnomaly(tr, 'STUCK_PED', 'pedestrian', p.role || 'ped', pos.x, pos.z, `In WALK state but displaced <0.55m for ${tr.stillSec.toFixed(1)}s`);
          }
        }

        if (colliders) {
          this._tmpVec.copy(pos);
          colliders.resolveCircle(this._tmpVec, 0.28, 1.7);
          const push = Math.hypot(this._tmpVec.x - pos.x, this._tmpVec.z - pos.z);
          if (push > 0.14) {
            tr.clipSec += stepDt;
            if (tr.clipSec >= 2.0) {
              this._recordAnomaly(tr, 'WALL_CLIP_PED', 'pedestrian', p.role || 'ped', pos.x, pos.z, `Inside static collider (push=${push.toFixed(2)}m)`);
            }
          } else {
            tr.clipSec = 0;
          }
        }
      } else {
        tr.anchorX = pos.x;
        tr.anchorZ = pos.z;
        tr.stillSec = 0;
        tr.clipSec = 0;
      }
    }

    this.lastCounts = {
      trafficTotal: cars.length,
      trafficMoving: moving,
      trafficStopped: stopped,
      trafficParked: parked,
      busesActive: activeBusCount,
      pedTotal: peds.length,
      pedByState,
      pedGlbLoaded,
      pedGlbTotal
    };
  }

  flush(keepalive = false) {
    if (!DEV_CONFIG.qaLog || this._disposed || this._flushInFlight) return;
    this._lastFlushMs = performance.now();
    this._flushInFlight = true;

    const payload = JSON.stringify(this.getSummary());
    fetch('/__dev-qa-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive
    })
      .catch(() => {})
      .finally(() => {
        this._flushInFlight = false;
      });
  }

  dispose() {
    if (this._disposed) return;
    this.flush(true);
    this._disposed = true;
    if (this._onVisibility) window.removeEventListener('visibilitychange', this._onVisibility);
    if (this._onPageHide) window.removeEventListener('pagehide', this._onPageHide);
  }
}
