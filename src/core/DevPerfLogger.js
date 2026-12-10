import { DEV_CONFIG } from './DevConfig.js';

const FLUSH_INTERVAL_MS = 5000;
const MAX_PENDING_EVENTS = 12;
const HITCH_THRESHOLD_MS = 50;
const HITCH_COOLDOWN_MS = 500;
const DC_JUMP_THRESHOLD = 200;
const TEX_JUMP_THRESHOLD = 20;
const MAX_TOP_HITCHES = 8;
const MAX_BOOKMARKS = 15;
const MPH_PER_MPS = 2.23694;

/**
 * Format a Date into a filesystem-safe session ID (YYYY-MM-DD_HH-mm-ss).
 * @param {Date} date
 * @returns {string}
 */
function formatSessionId(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_` +
    `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`
  );
}

/**
 * Compute percentile from a sorted numeric array.
 * @param {number[]} sorted
 * @param {number} p Fraction in [0, 1]
 * @returns {number}
 */
function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

/**
 * Count triangles rendered by a Three.js Mesh / InstancedMesh safely.
 * @param {import('three').Object3D} obj
 * @returns {number}
 */
function estimateMeshTriangles(obj) {
  const geo = obj?.geometry;
  if (!geo) return 0;
  let baseTris = 0;
  if (geo.index) {
    baseTris = geo.index.count / 3;
  } else if (geo.attributes?.position) {
    baseTris = geo.attributes.position.count / 3;
  }
  if (obj.isInstancedMesh) {
    return Math.round(baseTris * (obj.count ?? 0));
  }
  return Math.round(baseTris);
}

/**
 * Collect texture references from a Three.js material (without allocating per frame).
 * @param {any} mat
 * @param {Set<any>} outSet
 */
function collectMaterialTextures(mat, outSet) {
  if (!mat) return;
  const slots = [
    'map',
    'emissiveMap',
    'roughnessMap',
    'metalnessMap',
    'normalMap',
    'alphaMap',
    'aoMap',
    'bumpMap',
    'lightMap'
  ];
  for (let i = 0; i < slots.length; i++) {
    const tex = mat[slots[i]];
    if (tex && tex.isTexture) outSet.add(tex);
  }
}

/**
 * Dev-only performance telemetry aggregator.
 * Aggregates per-frame metrics into 1-second buckets, detects hitches and resource jumps,
 * captures one-shot subsystem draw-call breakdowns, and flushes asynchronously to `/__dev-perf-log`.
 */
export class DevPerfLogger {
  /**
   * @param {import('../main.js').Game} game
   */
  constructor(game) {
    this.game = game;
    this.feature = DEV_CONFIG.perfFeature || 'default';
    this.sessionId = formatSessionId(new Date());
    this.startedAt = new Date().toISOString();
    this.sessionStartMs = performance.now();
    this.onBookmarkCallback = null;

    // 1-second bucket accumulators (primitives only, zero per-frame allocations)
    this._bucketStartMs = this.sessionStartMs;
    this._bucketFrames = 0;
    this._bucketFrameMsSum = 0;
    this._bucketFrameMsMax = 0;
    this._bucketSimMsSum = 0;
    this._bucketRenderMsSum = 0;
    this._bucketDcSum = 0;
    this._bucketTrisSum = 0;

    // Session totals
    this._allBucketFps = [];
    this._totalFrames = 0;
    this._totalFrameMs = 0;
    this._totalSimMs = 0;
    this._totalRenderMs = 0;
    this._totalDc = 0;
    this._maxDc = 0;
    this._peakTris = 0;
    this._minFps = Infinity;

    this._geoStart = null;
    this._geoEnd = 0;
    this._texStart = null;
    this._texEnd = 0;
    this._heapStart = null;
    this._heapEnd = null;

    this._prevDc = null;
    this._prevTex = null;
    this._lastHitchTs = 0;
    this._lastFrameTs = 0;
    this._lastFlushTs = this.sessionStartMs;

    this._latestFps = 0;
    this._latestSimMs = 0;
    this._latestRenderMs = 0;
    this._latestDc = 0;
    this._latestTris = 0;
    this._latestGeo = 0;
    this._latestTex = 0;
    this._latestHeapMb = null;

    this._byDistrict = new Map();
    this._byState = new Map();
    this._topHitches = [];
    this._bookmarks = [];
    this._sceneBreakdown = null;
    this._pendingEvents = [];

    this._bindEvents();
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      if (e.code !== 'F4') return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
        return;
      }
      e.preventDefault();
      this.captureBookmark('manual_f4');
    };

    this._onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        this.flush(true);
      }
    };

    this._onPageHide = () => {
      this.flush(true);
    };

    window.addEventListener('keydown', this._onKeyDown);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    window.addEventListener('pagehide', this._onPageHide);
  }

  /**
   * Reset frame-interval tracking and flush buffered telemetry on pause.
   */
  onPaused() {
    this._lastFrameTs = 0;
    this.flush(false);
  }

  /**
   * Record per-frame timing right after `renderer.render(...)`.
   * @param {number} frameStartMs
   * @param {number} simMs
   * @param {number} renderMs
   * @param {number|null} activeVehiclesCount
   */
  recordFrame(frameStartMs, simMs, renderMs, activeVehiclesCount = null) {
    const now = performance.now();
    const frameIntervalMs =
      this._lastFrameTs > 0
        ? Math.min(250, Math.max(1, now - this._lastFrameTs))
        : 16.67;
    this._lastFrameTs = now;

    const renderer = this.game?.renderer?.renderer;
    const renderInfo = renderer?.info?.render;
    const memoryInfo = renderer?.info?.memory;
    const dc = renderInfo ? renderInfo.calls : 0;
    const tris = renderInfo ? renderInfo.triangles : 0;
    const geo = memoryInfo ? memoryInfo.geometries : 0;
    const tex = memoryInfo ? memoryInfo.textures : 0;

    this._latestSimMs = simMs;
    this._latestRenderMs = renderMs;
    this._latestDc = dc;
    this._latestTris = tris;
    this._latestGeo = geo;
    this._latestTex = tex;

    this._bucketFrames++;
    this._bucketFrameMsSum += frameIntervalMs;
    if (frameIntervalMs > this._bucketFrameMsMax) this._bucketFrameMsMax = frameIntervalMs;
    this._bucketSimMsSum += simMs;
    this._bucketRenderMsSum += renderMs;
    this._bucketDcSum += dc;
    this._bucketTrisSum += tris;

    this._totalFrames++;
    this._totalFrameMs += frameIntervalMs;
    this._totalSimMs += simMs;
    this._totalRenderMs += renderMs;
    this._totalDc += dc;
    if (dc > this._maxDc) this._maxDc = dc;
    if (tris > this._peakTris) this._peakTris = tris;

    // Hitch / sudden resource spike detection (skip initial 30 startup frames)
    if (this._totalFrames > 30 && now - this._lastHitchTs >= HITCH_COOLDOWN_MS) {
      let reason = null;
      if (frameIntervalMs > HITCH_THRESHOLD_MS) reason = 'frame_hitch';
      else if (this._prevDc !== null && dc - this._prevDc > DC_JUMP_THRESHOLD) reason = 'dc_jump';
      else if (this._prevTex !== null && tex - this._prevTex > TEX_JUMP_THRESHOLD) reason = 'tex_jump';

      if (reason) {
        this._lastHitchTs = now;
        const ctx = this._readContext();
        const hitch = {
          type: 'hitch',
          t: Number(((now - this.sessionStartMs) / 1000).toFixed(2)),
          reason,
          frameMs: Number(frameIntervalMs.toFixed(1)),
          simMs: Number(simMs.toFixed(1)),
          renderMs: Number(renderMs.toFixed(1)),
          dc,
          prevDc: this._prevDc,
          tris,
          tex,
          prevTex: this._prevTex,
          area: ctx.area,
          state: ctx.state,
          x: ctx.x,
          z: ctx.z
        };
        this._recordHitch(hitch);
      }
    }

    this._prevDc = dc;
    this._prevTex = tex;

    // 1-second bucket rollup
    if (now - this._bucketStartMs >= 1000 && this._bucketFrames > 0) {
      this._commitBucket(now, geo, tex, activeVehiclesCount);
    }

    if (
      now - this._lastFlushTs >= FLUSH_INTERVAL_MS ||
      this._pendingEvents.length >= MAX_PENDING_EVENTS
    ) {
      this.flush(false);
    }
  }

  _commitBucket(now, geo, tex, activeVehiclesCount) {
    const n = this._bucketFrames;
    const avgFrameMs = this._bucketFrameMsSum / n;
    const fps = Number(Math.min(240, 1000 / avgFrameMs).toFixed(1));
    const minFps = Number(Math.min(240, 1000 / Math.max(1, this._bucketFrameMsMax)).toFixed(1));
    const maxMs = Number(this._bucketFrameMsMax.toFixed(1));
    const avgSimMs = Number((this._bucketSimMsSum / n).toFixed(2));
    const avgRenderMs = Number((this._bucketRenderMsSum / n).toFixed(2));
    const avgDc = Math.round(this._bucketDcSum / n);
    const avgTris = Math.round(this._bucketTrisSum / n);

    const mem = performance.memory;
    const heapMb =
      mem && typeof mem.usedJSHeapSize === 'number'
        ? Math.round(mem.usedJSHeapSize / 1048576)
        : null;

    this._latestFps = fps;
    this._latestHeapMb = heapMb;

    if (this._geoStart === null) this._geoStart = geo;
    this._geoEnd = geo;
    if (this._texStart === null) this._texStart = tex;
    this._texEnd = tex;
    if (heapMb !== null) {
      if (this._heapStart === null) this._heapStart = heapMb;
      this._heapEnd = heapMb;
    }

    this._allBucketFps.push(fps);
    if (minFps < this._minFps) this._minFps = minFps;

    const ctx = this._readContext();
    const veh =
      typeof activeVehiclesCount === 'number'
        ? activeVehiclesCount
        : this._countActiveVehicles();
    const npc = this.game?.pedestrians?.pedestrians?.length ?? 0;

    const sample = {
      type: 'sample',
      t: Math.round((now - this.sessionStartMs) / 1000),
      fps,
      minFps,
      maxMs,
      simMs: avgSimMs,
      renderMs: avgRenderMs,
      dc: avgDc,
      tris: avgTris,
      geo,
      tex,
      heapMb,
      veh,
      npc,
      state: ctx.state,
      area: ctx.area,
      x: ctx.x,
      z: ctx.z
    };
    this._pendingEvents.push(sample);

    this._accumulateGroup(this._byDistrict, ctx.area, fps, avgSimMs, avgRenderMs, avgDc, avgTris);
    this._accumulateGroup(this._byState, ctx.state, fps, avgSimMs, avgRenderMs, avgDc, avgTris);

    // Reset 1-second bucket
    this._bucketStartMs = now;
    this._bucketFrames = 0;
    this._bucketFrameMsSum = 0;
    this._bucketFrameMsMax = 0;
    this._bucketSimMsSum = 0;
    this._bucketRenderMsSum = 0;
    this._bucketDcSum = 0;
    this._bucketTrisSum = 0;

    // One-shot scene breakdown after initial 2 seconds of live frames
    if (this._allBucketFps.length === 2 && !this._sceneBreakdown) {
      this.captureSceneBreakdown();
    }
  }

  _accumulateGroup(map, key, fps, simMs, renderMs, dc, tris) {
    let entry = map.get(key);
    if (!entry) {
      entry = {
        samples: 0,
        fpsSum: 0,
        minFps: Infinity,
        simMsSum: 0,
        renderMsSum: 0,
        dcSum: 0,
        maxDc: 0,
        trisSum: 0
      };
      map.set(key, entry);
    }
    entry.samples++;
    entry.fpsSum += fps;
    if (fps < entry.minFps) entry.minFps = fps;
    entry.simMsSum += simMs;
    entry.renderMsSum += renderMs;
    entry.dcSum += dc;
    if (dc > entry.maxDc) entry.maxDc = dc;
    entry.trisSum += tris;
  }

  _recordHitch(hitch) {
    this._pendingEvents.push(hitch);
    this._topHitches.push(hitch);
    this._topHitches.sort((a, b) => b.frameMs - a.frameMs);
    if (this._topHitches.length > MAX_TOP_HITCHES) {
      this._topHitches.length = MAX_TOP_HITCHES;
    }
  }

  _readContext() {
    const game = this.game;
    const player = game?.player;
    const activeVehicle = player?.inVehicle ? player.currentVehicle : null;
    const pos = activeVehicle?.position || player?.position;
    const x = pos ? Number(pos.x.toFixed(1)) : 0;
    const z = pos ? Number(pos.z.toFixed(1)) : 0;
    const area =
      pos && game?.layout?.getAreaName
        ? game.layout.getAreaName(pos.x, pos.z)
        : 'Unknown';

    let state = 'FOOT';
    if (!game?.isRunning) state = 'MENU';
    else if (game?.isPaused) state = 'PAUSED';
    else if (game?.cutscene?.isPlaying) state = 'CUTSCENE';
    else if (activeVehicle?.isHelicopter) state = 'HELI';
    else if (activeVehicle?.isAircraft) state = 'FLY';
    else if (activeVehicle?.isBus || game?.busTransit?.playerRide) state = 'BUS';
    else if (activeVehicle) state = 'DRIVE';

    return { area, state, x, z };
  }

  _countActiveVehicles() {
    const game = this.game;
    if (!game) return 0;
    let total = game.playerCar ? 1 : 0;
    total += game.aircrafts?.length ?? 0;
    total += game.missions?.missionVehicles?.length ?? 0;
    total += game.busTransit?.vehicles?.length ?? 0;
    total += game.traffic?.vehicles?.length ?? 0;
    total += game.police?.policeCars?.length ?? 0;
    total += game.remotePlayers?.getRemoteVehicles?.().length ?? 0;
    return total;
  }

  /**
   * One-shot walk of `game.scene` attributing meshes, draw calls, triangles,
   * geometries, and textures to each game subsystem.
   */
  captureSceneBreakdown() {
    const game = this.game;
    const scene = game?.scene;
    if (!scene) return null;

    const rootBucketMap = new Map();
    const tagRoot = (obj, bucket) => {
      if (obj) rootBucketMap.set(obj, bucket);
    };

    if (game.pedestrians?.pedestrians) {
      for (const p of game.pedestrians.pedestrians) tagRoot(p?.mesh, 'Pedestrians');
    }
    if (game.traffic?.vehicles) {
      for (const v of game.traffic.vehicles) tagRoot(v?.mesh, 'TrafficVehicles');
    }
    if (game.police?.policeCars) {
      for (const v of game.police.policeCars) tagRoot(v?.mesh, 'PoliceVehicles');
    }
    if (game.busTransit?.vehicles) {
      for (const v of game.busTransit.vehicles) tagRoot(v?.mesh, 'BusTransit');
    }
    if (game.aircrafts) {
      for (const ac of game.aircrafts) tagRoot(ac?.mesh, 'Aircraft');
    }
    tagRoot(game.player?.mesh, 'PlayerAndCar');
    tagRoot(game.playerCar?.mesh, 'PlayerAndCar');
    if (game.showroomCars) {
      for (const sc of game.showroomCars) tagRoot(sc?.mesh, 'ShowroomCars');
    }
    if (game.remotePlayers?.getRemotePlayersList) {
      for (const rp of game.remotePlayers.getRemotePlayersList()) tagRoot(rp?.mesh, 'RemotePlayers');
    }
    if (game.remotePlayers?.getRemoteVehicles) {
      for (const rv of game.remotePlayers.getRemoteVehicles()) tagRoot(rv?.mesh, 'RemotePlayers');
    }
    if (game.missions?.missionVehicles) {
      for (const mv of game.missions.missionVehicles) tagRoot(mv?.mesh, 'Missions');
    }

    tagRoot(game.bridge?.group, 'Bridge');
    tagRoot(game.bridge?.barrierGroup, 'Bridge');

    const addPropsRoots = (propsObj) => {
      if (!propsObj) return;
      tagRoot(propsObj.lampMesh, 'Props');
      tagRoot(propsObj.streetLampBulbMesh, 'Props');
      tagRoot(propsObj.streetLampBeamMesh, 'Props');
      tagRoot(propsObj.streetLampPoolMesh, 'Props');
    };
    addPropsRoots(game.props);
    addPropsRoots(game.cityGen?.propsIsland2);

    tagRoot(game.skyAndLighting?.skyDome, 'SkyAndLighting');
    tagRoot(game.skyAndLighting?.ocean, 'SkyAndLighting');
    tagRoot(game.skyAndLighting?.rainMesh, 'SkyAndLighting');

    tagRoot(game.cityGen?.island2SkylineGroup, 'CityWorld');
    tagRoot(game.cityGen?.island2DetailGroup, 'CityWorld');

    const propsMaterials = new Set();
    if (game.props?.material) propsMaterials.add(game.props.material);
    if (game.cityGen?.propsIsland2?.material) propsMaterials.add(game.cityGen.propsIsland2.material);

    const bucketStats = new Map();
    const globalTextures = new Set();

    const getBucketEntry = (name) => {
      let entry = bucketStats.get(name);
      if (!entry) {
        entry = {
          subsystem: name,
          meshes: 0,
          visibleMeshes: 0,
          shadowCasters: 0,
          estDrawCalls: 0,
          triangles: 0,
          geos: new Set(),
          textures: new Set()
        };
        bucketStats.set(name, entry);
      }
      return entry;
    };

    const resolveBucket = (node) => {
      let cur = node;
      while (cur && cur !== scene) {
        const hit = rootBucketMap.get(cur);
        if (hit) return hit;
        cur = cur.parent;
      }
      if (node.isInstancedMesh && propsMaterials.has(node.material)) {
        return 'Props';
      }
      if (node.parent === scene && node.isMesh) {
        return 'CityWorld';
      }
      return 'Other';
    };

    const isEffectivelyVisible = (node) => {
      let cur = node;
      while (cur) {
        if (!cur.visible) return false;
        cur = cur.parent;
      }
      return true;
    };

    scene.traverse((node) => {
      if (!node || (!node.isMesh && !node.isPoints && !node.isLine)) return;

      const bucketName = resolveBucket(node);
      const entry = getBucketEntry(bucketName);
      entry.meshes++;

      const visible = isEffectivelyVisible(node);
      if (visible) entry.visibleMeshes++;
      if (node.castShadow && visible) entry.shadowCasters++;

      const matCount = Array.isArray(node.material) ? Math.max(1, node.material.length) : 1;
      if (visible) {
        entry.estDrawCalls += node.isInstancedMesh ? 1 : matCount;
      }

      if (node.isMesh) {
        entry.triangles += estimateMeshTriangles(node);
      }
      if (node.geometry) entry.geos.add(node.geometry);

      if (Array.isArray(node.material)) {
        for (let i = 0; i < node.material.length; i++) {
          collectMaterialTextures(node.material[i], entry.textures);
          collectMaterialTextures(node.material[i], globalTextures);
        }
      } else if (node.material) {
        collectMaterialTextures(node.material, entry.textures);
        collectMaterialTextures(node.material, globalTextures);
      }
    });

    let canvasTextures = 0;
    let otherTextures = 0;
    for (const tex of globalTextures) {
      if (tex.isCanvasTexture) canvasTextures++;
      else otherTextures++;
    }

    const subsystems = Array.from(bucketStats.values())
      .map((b) => ({
        subsystem: b.subsystem,
        meshes: b.meshes,
        visibleMeshes: b.visibleMeshes,
        shadowCasters: b.shadowCasters,
        estDrawCalls: b.estDrawCalls,
        triangles: b.triangles,
        uniqueGeos: b.geos.size,
        uniqueTextures: b.textures.size
      }))
      .sort((a, b) => b.estDrawCalls - a.estDrawCalls);

    const breakdown = {
      capturedAtSec: Number(((performance.now() - this.sessionStartMs) / 1000).toFixed(1)),
      totalUniqueTextures: globalTextures.size,
      canvasTextures,
      otherTextures,
      subsystems
    };

    const isFirst = !this._sceneBreakdown;
    this._sceneBreakdown = breakdown;
    if (isFirst) {
      this._pendingEvents.push({
        type: 'scene_breakdown',
        t: breakdown.capturedAtSec,
        breakdown
      });
    }
    return breakdown;
  }

  /**
   * Capture a manual performance snapshot bookmark (`[F4]` or panel click) and flush immediately.
   * @param {string} label
   */
  captureBookmark(label = 'manual_f4') {
    const now = performance.now();
    const ctx = this._readContext();
    const player = this.game?.player;
    const activeVehicle = player?.inVehicle ? player.currentVehicle : null;
    const speedMps = activeVehicle
      ? Math.abs(activeVehicle.speed || 0)
      : Math.hypot(player?.velocity?.x || 0, player?.velocity?.z || 0);

    const breakdown = this.captureSceneBreakdown();
    const bookmark = {
      type: 'bookmark',
      t: Number(((now - this.sessionStartMs) / 1000).toFixed(2)),
      label,
      fps: this._latestFps,
      simMs: Number(this._latestSimMs.toFixed(2)),
      renderMs: Number(this._latestRenderMs.toFixed(2)),
      dc: this._latestDc,
      tris: this._latestTris,
      geo: this._latestGeo,
      tex: this._latestTex,
      heapMb: this._latestHeapMb,
      area: ctx.area,
      state: ctx.state,
      speedMph: Math.round(speedMps * MPH_PER_MPS),
      x: ctx.x,
      z: ctx.z,
      topSubsystems: breakdown?.subsystems?.slice(0, 5) || []
    };

    this._bookmarks.push(bookmark);
    if (this._bookmarks.length > MAX_BOOKMARKS) {
      this._bookmarks.shift();
    }
    this._pendingEvents.push(bookmark);

    if (typeof this.onBookmarkCallback === 'function') {
      this.onBookmarkCallback(bookmark);
    }
    this.flush(false);
    return bookmark;
  }

  /**
   * Build compact JSON summary for `latest-summary.json`.
   */
  buildSummary() {
    const now = performance.now();
    const renderer = this.game?.renderer?.renderer;
    const dpr = renderer ? renderer.getPixelRatio() : window.devicePixelRatio || 1;
    const sortedFps = [...this._allBucketFps].sort((a, b) => a - b);

    const avgFps =
      this._totalFrameMs > 0
        ? Number(Math.min(240, (this._totalFrames * 1000) / this._totalFrameMs).toFixed(1))
        : 0;
    const p50Fps = Number(percentile(sortedFps, 0.5).toFixed(1));
    const p10Fps = Number(percentile(sortedFps, 0.1).toFixed(1));
    const minFps = this._minFps === Infinity ? 0 : Number(this._minFps.toFixed(1));

    const avgFrameMs =
      this._totalFrames > 0 ? Number((this._totalFrameMs / this._totalFrames).toFixed(2)) : 0;
    const avgSimMs =
      this._totalFrames > 0 ? Number((this._totalSimMs / this._totalFrames).toFixed(2)) : 0;
    const avgRenderMs =
      this._totalFrames > 0 ? Number((this._totalRenderMs / this._totalFrames).toFixed(2)) : 0;
    const avgDrawCalls =
      this._totalFrames > 0 ? Math.round(this._totalDc / this._totalFrames) : 0;

    const byDistrict = Array.from(this._byDistrict.entries())
      .map(([district, g]) => ({
        district,
        samples: g.samples,
        avgFps: Number((g.fpsSum / g.samples).toFixed(1)),
        minFps: Number(g.minFps.toFixed(1)),
        avgSimMs: Number((g.simMsSum / g.samples).toFixed(2)),
        avgRenderMs: Number((g.renderMsSum / g.samples).toFixed(2)),
        avgDrawCalls: Math.round(g.dcSum / g.samples),
        maxDrawCalls: g.maxDc,
        avgTriangles: Math.round(g.trisSum / g.samples)
      }))
      .sort((a, b) => a.avgFps - b.avgFps);

    const byState = {};
    for (const [state, g] of this._byState.entries()) {
      byState[state] = {
        samples: g.samples,
        avgFps: Number((g.fpsSum / g.samples).toFixed(1)),
        minFps: Number(g.minFps.toFixed(1)),
        avgSimMs: Number((g.simMsSum / g.samples).toFixed(2)),
        avgRenderMs: Number((g.renderMsSum / g.samples).toFixed(2)),
        avgDrawCalls: Math.round(g.dcSum / g.samples),
        maxDrawCalls: g.maxDc
      };
    }

    return {
      feature: this.feature,
      sessionId: this.sessionId,
      startedAt: this.startedAt,
      updatedAt: new Date().toISOString(),
      durationSec: Math.round((now - this.sessionStartMs) / 1000),
      quality: this.game?.renderer?.quality || 'high',
      dpr: Number(dpr.toFixed(2)),
      viewport: { width: window.innerWidth, height: window.innerHeight },
      gameMode: this.game?.gameMode || 'story',
      overall: {
        totalFrames: this._totalFrames,
        sampledSeconds: this._allBucketFps.length,
        avgFps,
        p50Fps,
        p10Fps,
        minFps,
        avgFrameMs,
        avgSimMs,
        avgRenderMs,
        avgDrawCalls,
        maxDrawCalls: this._maxDc,
        peakTriangles: this._peakTris
      },
      resources: {
        geoStart: this._geoStart,
        geoEnd: this._geoEnd,
        geoDelta: this._geoStart !== null ? this._geoEnd - this._geoStart : 0,
        texStart: this._texStart,
        texEnd: this._texEnd,
        texDelta: this._texStart !== null ? this._texEnd - this._texStart : 0,
        heapStartMb: this._heapStart,
        heapEndMb: this._heapEnd,
        heapDeltaMb:
          this._heapStart !== null && this._heapEnd !== null
            ? this._heapEnd - this._heapStart
            : null
      },
      byDistrict,
      byState,
      topHitches: this._topHitches,
      bookmarks: this._bookmarks,
      sceneBreakdown: this._sceneBreakdown
    };
  }

  /**
   * Flush pending events and summary to the Vite dev middleware.
   * @param {boolean} useBeacon
   */
  flush(useBeacon = false) {
    if (this._pendingEvents.length === 0 && this._allBucketFps.length === 0) return;

    this._lastFlushTs = performance.now();
    const events = this._pendingEvents;
    this._pendingEvents = [];

    const payload = {
      feature: this.feature,
      sessionId: this.sessionId,
      events,
      summary: this.buildSummary()
    };

    const body = JSON.stringify(payload);
    if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        const blob = new Blob([body], { type: 'application/json' });
        navigator.sendBeacon('/__dev-perf-log', blob);
        return;
      } catch {
        // Fallback to fetch below
      }
    }

    fetch('/__dev-perf-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true
    }).catch(() => {});
  }

  destroy() {
    this.flush(true);
    window.removeEventListener('keydown', this._onKeyDown);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    window.removeEventListener('pagehide', this._onPageHide);
  }
}
