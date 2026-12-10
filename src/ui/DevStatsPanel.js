import { DEV_CONFIG } from '../core/DevConfig.js';

const HISTORY_LEN = 60;
const UI_UPDATE_INTERVAL_MS = 250;
const MPH_PER_MPS = 2.23694;

/**
 * Format large integer counts compactly (e.g. 142800 -> "142.8k", 1240000 -> "1.24M").
 * @param {number} value
 * @returns {string}
 */
function formatCompactCount(value) {
  const n = Math.max(0, Math.round(value || 0));
  if (n >= 1000000) return `${(n / 1000000).toFixed(2)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

/**
 * Format elapsed milliseconds as MM:SS (or HH:MM:SS past 1h).
 * @param {number} elapsedMs
 * @returns {string}
 */
function formatUptime(elapsedMs) {
  const totalSec = Math.max(0, Math.floor(elapsedMs / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Dev-only top-right telemetry HUD panel showing live FPS, sparkline, WebGL stats,
 * JS heap memory, entity counts, quality/DPR, session mode/ping, and coordinates.
 */
export class DevStatsPanel {
  /**
   * @param {import('../main.js').Game} game
   */
  constructor(game) {
    this.game = game;
    this.sessionStartMs = performance.now();
    this.isCollapsed = false;
    this.isVisible = true;

    // Pre-allocated rolling buffers to avoid per-frame GC allocations
    this._frameIntervals = new Float32Array(HISTORY_LEN);
    this._frameIndex = 0;
    this._frameCount = 0;

    this._fpsHistory = new Float32Array(HISTORY_LEN);
    this._historyIndex = 0;
    this._historyCount = 0;

    this._lastFrameTs = 0;
    this._lastUiUpdateTs = 0;
    this._simMsAccum = 0;
    this._renderMsAccum = 0;
    this._cpuSamples = 0;
    this._latestFrameMs = 16.67;
    this._latestSimMs = 0;
    this._latestRenderMs = 0;
    this._snapFlashTimer = null;

    this._buildDOM();
    this._bindEvents();
    this._syncHudOffset();
  }

  _buildDOM() {
    const container = document.getElementById('game-container') || document.body;
    const panel = document.createElement('aside');
    panel.id = 'dev-stats-panel';
    panel.className = 'dev-stats-panel';
    panel.setAttribute('aria-label', 'Developer Session Statistics');

    const recRowHtml = DEV_CONFIG.perfLog
      ? `
          <div class="dev-stats-rec-row">
            <span class="dev-stats-rec-badge" title="Recording perf telemetry to logs/perf/${DEV_CONFIG.perfFeature}/">
              <span class="dev-stats-rec-dot"></span>
              <span>REC</span>
              <span class="dev-stats-feature-tag" data-ref="perfFeature">${DEV_CONFIG.perfFeature}</span>
            </span>
            <button type="button" class="dev-stats-snap-btn" data-ref="snapBtn" title="Save performance snapshot bookmark [F4]">[F4] SNAP</button>
          </div>`
      : '';

    panel.innerHTML = `
      <div class="dev-stats-header" title="Click or press [F3] to collapse • [Shift+F3] to hide">
        <div class="dev-stats-title-group">
          <span class="dev-stats-dot"></span>
          <span class="dev-stats-title">DEV STATS</span>
          <span class="dev-stats-compact-summary" data-ref="compactSummary"></span>
        </div>
        <div class="dev-stats-header-right">
          <span class="dev-stats-uptime" data-ref="uptime">00:00</span>
          <span class="dev-stats-toggle" data-ref="collapseIcon">[F3] ▾</span>
        </div>
      </div>

      <div class="dev-stats-body">
        <div class="dev-stats-hero">
          <div class="dev-stats-fps-wrap">
            <span class="dev-stats-fps-val" data-ref="fps">--</span>
            <span class="dev-stats-fps-unit">FPS</span>
          </div>
          <div class="dev-stats-timings">
            <div><span>FRAME</span> <b data-ref="frameMs">--.-ms</b></div>
            <div><span>SIM / RND</span> <b data-ref="simRndMs">-- / --</b></div>
            <div><span>LOW</span> <b data-ref="lowFps">--</b></div>
          </div>
        </div>

        <canvas class="dev-stats-sparkline" data-ref="sparkline" width="218" height="28"></canvas>

        <div class="dev-stats-grid">
          <div class="dev-stats-cell">
            <span class="dev-stats-label">DRAW CALLS</span>
            <span class="dev-stats-value" data-ref="calls">0</span>
          </div>
          <div class="dev-stats-cell">
            <span class="dev-stats-label">TRIANGLES</span>
            <span class="dev-stats-value" data-ref="tris">0</span>
          </div>
          <div class="dev-stats-cell">
            <span class="dev-stats-label">GEO / TEX</span>
            <span class="dev-stats-value" data-ref="geoTex">0 / 0</span>
          </div>
          <div class="dev-stats-cell">
            <span class="dev-stats-label">JS HEAP</span>
            <span class="dev-stats-value" data-ref="heap">N/A</span>
          </div>
          <div class="dev-stats-cell">
            <span class="dev-stats-label">VEHICLES</span>
            <span class="dev-stats-value" data-ref="vehicles">0</span>
          </div>
          <div class="dev-stats-cell">
            <span class="dev-stats-label">NPCS</span>
            <span class="dev-stats-value" data-ref="npcs">0</span>
          </div>
          <div class="dev-stats-cell">
            <span class="dev-stats-label">QUALITY</span>
            <span class="dev-stats-value" data-ref="quality">HIGH</span>
          </div>
          <div class="dev-stats-cell">
            <span class="dev-stats-label">SESSION</span>
            <span class="dev-stats-value" data-ref="mode">SOLO</span>
          </div>
        </div>

        <div class="dev-stats-footer">
          <div class="dev-stats-pos" data-ref="pos">X 0.0  Y 0.0  Z 0.0</div>
          <div class="dev-stats-state" data-ref="state">MENU • 0 MPH • 0°</div>
          ${recRowHtml}
        </div>
      </div>
    `;

    container.appendChild(panel);
    this.el = panel;
    this.headerEl = panel.querySelector('.dev-stats-header');

    const ref = (name) => panel.querySelector(`[data-ref="${name}"]`);
    this.fpsEl = ref('fps');
    this.frameMsEl = ref('frameMs');
    this.simRndMsEl = ref('simRndMs');
    this.lowFpsEl = ref('lowFps');
    this.compactSummaryEl = ref('compactSummary');
    this.uptimeEl = ref('uptime');
    this.collapseIconEl = ref('collapseIcon');
    this.callsEl = ref('calls');
    this.trisEl = ref('tris');
    this.geoTexEl = ref('geoTex');
    this.heapEl = ref('heap');
    this.vehiclesEl = ref('vehicles');
    this.npcsEl = ref('npcs');
    this.qualityEl = ref('quality');
    this.modeEl = ref('mode');
    this.posEl = ref('pos');
    this.stateEl = ref('state');
    this.snapBtnEl = ref('snapBtn');
    this.sparkCanvas = ref('sparkline');
    this.sparkCtx = this.sparkCanvas ? this.sparkCanvas.getContext('2d') : null;
  }

  _bindEvents() {
    if (this.headerEl) {
      this.headerEl.addEventListener('click', () => {
        this.toggleCollapsed();
      });
    }

    if (this.snapBtnEl) {
      this.snapBtnEl.addEventListener('click', (e) => {
        e.stopPropagation();
        this.game?.perfLogger?.captureBookmark('ui_click');
      });
    }

    this._onKeyDown = (e) => {
      if (e.code !== 'F3') return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
        return;
      }
      e.preventDefault();
      if (e.shiftKey) {
        this.toggleVisible();
      } else {
        this.toggleCollapsed();
      }
    };

    this._onResize = () => this._syncHudOffset();

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('resize', this._onResize);
  }

  toggleCollapsed() {
    this.isCollapsed = !this.isCollapsed;
    this.el.classList.toggle('is-collapsed', this.isCollapsed);
    if (this.collapseIconEl) {
      this.collapseIconEl.textContent = this.isCollapsed ? '[F3] ▸' : '[F3] ▾';
    }
    this._syncHudOffset();
    requestAnimationFrame(() => this._syncHudOffset());
  }

  toggleVisible() {
    this.isVisible = !this.isVisible;
    this.el.classList.toggle('is-hidden', !this.isVisible);
    this._syncHudOffset();
    if (this.isVisible) {
      requestAnimationFrame(() => this._syncHudOffset());
    }
  }

  _syncHudOffset() {
    const target = document.getElementById('hud-overlay') || document.documentElement;
    if (!target) return;
    if (!this.isVisible) {
      target.style.setProperty('--dev-stats-offset-y', '0px');
      return;
    }
    const height = this.el.getBoundingClientRect().height;
    const offsetPx = height > 0 ? Math.ceil(height + 6) : 0;
    target.style.setProperty('--dev-stats-offset-y', `${offsetPx}px`);
  }

  /**
   * Reset frame interval tracking when pausing so resume never injects a multi-second spike.
   */
  onPaused() {
    this._lastFrameTs = 0;
    this.updateSnapshot(null, 'PAUSED');
  }

  /**
   * Flash brief confirmation on the `[F4] SNAP` button when a bookmark is captured.
   */
  flashSnapSaved() {
    if (!this.snapBtnEl) return;
    this.snapBtnEl.textContent = 'SAVED';
    this.snapBtnEl.classList.add('is-saved');
    if (this._snapFlashTimer) clearTimeout(this._snapFlashTimer);
    this._snapFlashTimer = setTimeout(() => {
      if (this.snapBtnEl) {
        this.snapBtnEl.textContent = '[F4] SNAP';
        this.snapBtnEl.classList.remove('is-saved');
      }
      this._snapFlashTimer = null;
    }, 1200);
  }

  /**
   * Record timing for the just-rendered frame and refresh the panel at a throttled cadence.
   * Must be called immediately after `renderer.render()` so `renderer.info.render` is current.
   * @param {number} frameStartMs
   * @param {number|null} activeVehiclesCount
   * @param {number|null} simMs
   * @param {number|null} renderMs
   */
  recordFrame(frameStartMs, activeVehiclesCount = null, simMs = null, renderMs = null) {
    const now = performance.now();
    const totalCpuMs = frameStartMs > 0 ? Math.max(0, now - frameStartMs) : 0;
    const frameSimMs = typeof simMs === 'number' ? simMs : totalCpuMs;
    const frameRenderMs = typeof renderMs === 'number' ? renderMs : 0;
    const frameIntervalMs =
      this._lastFrameTs > 0
        ? Math.min(250, Math.max(1, now - this._lastFrameTs))
        : 16.67;

    this._lastFrameTs = now;
    this._latestFrameMs = frameIntervalMs;
    this._latestSimMs = frameSimMs;
    this._latestRenderMs = frameRenderMs;

    this._frameIntervals[this._frameIndex] = frameIntervalMs;
    this._frameIndex = (this._frameIndex + 1) % HISTORY_LEN;
    if (this._frameCount < HISTORY_LEN) this._frameCount++;

    this._simMsAccum += frameSimMs;
    this._renderMsAccum += frameRenderMs;
    this._cpuSamples++;

    if (now - this._lastUiUpdateTs < UI_UPDATE_INTERVAL_MS) return;
    this._lastUiUpdateTs = now;

    this.updateSnapshot(activeVehiclesCount, null, now);
  }

  /**
   * Refresh DOM telemetry values and sparkline graph.
   * @param {number|null} activeVehiclesCount
   * @param {string|null} forcedStateLabel
   * @param {number} now
   */
  updateSnapshot(activeVehiclesCount = null, forcedStateLabel = null, now = performance.now()) {
    const game = this.game;
    const { avgFps, avgFrameMs, lowFps } = this._computeFrameMetrics();
    const avgSimMs = this._cpuSamples > 0 ? this._simMsAccum / this._cpuSamples : this._latestSimMs;
    const avgRenderMs =
      this._cpuSamples > 0 ? this._renderMsAccum / this._cpuSamples : this._latestRenderMs;
    this._simMsAccum = 0;
    this._renderMsAccum = 0;
    this._cpuSamples = 0;

    if (this._frameCount > 0) {
      this._fpsHistory[this._historyIndex] = avgFps;
      this._historyIndex = (this._historyIndex + 1) % HISTORY_LEN;
      if (this._historyCount < HISTORY_LEN) this._historyCount++;
    }

    const fpsRounded = this._frameCount > 0 ? Math.round(avgFps) : null;
    const fpsColor =
      fpsRounded === null
        ? '#38bdf8'
        : fpsRounded >= 55
          ? '#22c55e'
          : fpsRounded >= 30
            ? '#f59e0b'
            : '#ef4444';

    if (this.fpsEl) {
      this.fpsEl.textContent = fpsRounded !== null ? String(fpsRounded) : '--';
      this.fpsEl.style.color = fpsColor;
    }
    if (this.frameMsEl) {
      this.frameMsEl.textContent = this._frameCount > 0 ? `${avgFrameMs.toFixed(1)}ms` : '--.-ms';
    }
    if (this.simRndMsEl) {
      this.simRndMsEl.textContent =
        this._frameCount > 0 ? `${avgSimMs.toFixed(1)} / ${avgRenderMs.toFixed(1)}` : '-- / --';
    }
    if (this.lowFpsEl) {
      this.lowFpsEl.textContent = this._frameCount > 0 ? String(Math.round(lowFps)) : '--';
    }
    if (this.uptimeEl) {
      this.uptimeEl.textContent = formatUptime(now - this.sessionStartMs);
    }

    const renderer = game?.renderer?.renderer;
    const renderInfo = renderer?.info?.render;
    const memoryInfo = renderer?.info?.memory;
    const drawCalls = renderInfo ? renderInfo.calls : 0;
    const triangles = renderInfo ? renderInfo.triangles : 0;

    if (this.compactSummaryEl) {
      const fpsLabel = fpsRounded !== null ? `${fpsRounded} FPS` : '-- FPS';
      const msLabel = this._frameCount > 0 ? `${avgFrameMs.toFixed(1)}ms` : '--ms';
      this.compactSummaryEl.textContent = `${fpsLabel} • ${msLabel} • ${drawCalls} DC`;
    }

    if (this.callsEl) {
      this.callsEl.textContent = String(drawCalls);
      this.callsEl.style.color =
        drawCalls > 1000 ? '#ef4444' : drawCalls > 400 ? '#f59e0b' : '#f1f5f9';
    }
    if (this.trisEl) this.trisEl.textContent = formatCompactCount(triangles);
    if (this.geoTexEl) {
      this.geoTexEl.textContent = memoryInfo
        ? `${memoryInfo.geometries} / ${memoryInfo.textures}`
        : '0 / 0';
    }

    if (this.heapEl) {
      const mem = performance.memory;
      if (mem && typeof mem.usedJSHeapSize === 'number') {
        this.heapEl.textContent = `${Math.round(mem.usedJSHeapSize / 1048576)} MB`;
      } else {
        this.heapEl.textContent = 'N/A';
      }
    }

    const vehicleCount =
      typeof activeVehiclesCount === 'number'
        ? activeVehiclesCount
        : this._countActiveVehicles();
    if (this.vehiclesEl) this.vehiclesEl.textContent = String(vehicleCount);

    const npcCount = game?.pedestrians?.pedestrians?.length ?? 0;
    if (this.npcsEl) this.npcsEl.textContent = String(npcCount);

    if (this.qualityEl) {
      const quality = (game?.renderer?.quality || 'high').toUpperCase();
      const dpr = renderer ? renderer.getPixelRatio() : Math.min(window.devicePixelRatio || 1, 1.75);
      const dprLabel = dpr.toFixed(2).replace(/\.?0+$/, '');
      this.qualityEl.textContent = `${quality} ${dprLabel}x`;
    }

    if (this.modeEl) {
      if (game?.gameMode === 'multiplayer' && game?.network) {
        const remoteCount = game.remotePlayers?.getRemotePlayersList?.().length ?? 0;
        const ping = game.network.getAveragePing?.() ?? 0;
        this.modeEl.textContent = remoteCount > 0 ? `MP ${1 + remoteCount} • ${ping}ms` : `MP ${1 + remoteCount}`;
      } else {
        this.modeEl.textContent = `SOLO • ${DEV_CONFIG.mode.toUpperCase()}`;
      }
    }

    this._updateSpatialFooter(forcedStateLabel);
    this._drawSparkline();
  }

  _computeFrameMetrics() {
    if (this._frameCount === 0) {
      return { avgFps: 0, avgFrameMs: 0, lowFps: 0 };
    }
    let sumMs = 0;
    let maxMs = 0;
    for (let i = 0; i < this._frameCount; i++) {
      const v = this._frameIntervals[i];
      sumMs += v;
      if (v > maxMs) maxMs = v;
    }
    const avgFrameMs = sumMs / this._frameCount;
    const avgFps = avgFrameMs > 0 ? Math.min(240, 1000 / avgFrameMs) : 0;
    const lowFps = maxMs > 0 ? Math.min(240, 1000 / maxMs) : 0;
    return { avgFps, avgFrameMs, lowFps };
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

  _updateSpatialFooter(forcedStateLabel) {
    const game = this.game;
    const player = game?.player;
    if (!player) return;

    const activeVehicle = player.inVehicle ? player.currentVehicle : null;
    const pos = activeVehicle?.position || player.position;
    if (this.posEl && pos) {
      this.posEl.textContent = `X ${pos.x.toFixed(1)}  Y ${pos.y.toFixed(1)}  Z ${pos.z.toFixed(1)}`;
    }

    let stateLabel = forcedStateLabel;
    if (!stateLabel) {
      if (!game.isRunning) stateLabel = 'MENU';
      else if (game.isPaused) stateLabel = 'PAUSED';
      else if (game.cutscene?.isPlaying) stateLabel = 'CUTSCENE';
      else if (activeVehicle?.isHelicopter) stateLabel = 'HELI';
      else if (activeVehicle?.isAircraft) stateLabel = 'FLY';
      else if (activeVehicle?.isBus || game.busTransit?.playerRide) stateLabel = 'BUS';
      else if (activeVehicle) stateLabel = 'DRIVE';
      else stateLabel = 'FOOT';
    }

    let speedMph = 0;
    let headingDeg = 0;
    if (activeVehicle) {
      speedMph = Math.round(Math.abs(activeVehicle.speed || 0) * MPH_PER_MPS);
      headingDeg = Math.round((((activeVehicle.rotationY || 0) * 180) / Math.PI) % 360);
    } else {
      const vx = player.velocity?.x || 0;
      const vz = player.velocity?.z || 0;
      speedMph = Math.round(Math.hypot(vx, vz) * MPH_PER_MPS);
      headingDeg = Math.round((((player.rotationY || 0) * 180) / Math.PI) % 360);
    }
    if (headingDeg < 0) headingDeg += 360;

    if (this.stateEl) {
      this.stateEl.textContent = `${stateLabel} • ${speedMph} MPH • ${headingDeg}°`;
    }
  }

  _drawSparkline() {
    const ctx = this.sparkCtx;
    const canvas = this.sparkCanvas;
    if (!ctx || !canvas || this.isCollapsed || !this.isVisible) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Reference lines at 60 FPS and 30 FPS (scale 0..90 FPS)
    const maxScaleFps = 90;
    const y60 = h - (60 / maxScaleFps) * (h - 4) - 2;
    const y30 = h - (30 / maxScaleFps) * (h - 4) - 2;

    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(0, y60);
    ctx.lineTo(w, y60);
    ctx.moveTo(0, y30);
    ctx.lineTo(w, y30);
    ctx.stroke();
    ctx.restore();

    if (this._historyCount === 0) return;

    const stepX = w / HISTORY_LEN;
    const startOffset = HISTORY_LEN - this._historyCount;

    for (let i = 0; i < this._historyCount; i++) {
      const idx = (this._historyIndex - this._historyCount + i + HISTORY_LEN) % HISTORY_LEN;
      const fps = Math.min(maxScaleFps, Math.max(0, this._fpsHistory[idx]));
      const barH = Math.max(2, (fps / maxScaleFps) * (h - 4));
      const x = (startOffset + i) * stepX;
      const y = h - barH - 1;

      ctx.fillStyle =
        fps >= 55
          ? 'rgba(34, 197, 94, 0.78)'
          : fps >= 30
            ? 'rgba(245, 158, 11, 0.82)'
            : 'rgba(239, 68, 68, 0.88)';
      ctx.fillRect(x, y, Math.max(2, stepX - 1), barH);
    }
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('resize', this._onResize);
    const target = document.getElementById('hud-overlay') || document.documentElement;
    if (target) target.style.removeProperty('--dev-stats-offset-y');
    if (this.el && this.el.parentNode) {
      this.el.parentNode.removeChild(this.el);
    }
  }
}
