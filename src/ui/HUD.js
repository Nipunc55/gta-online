import {
  ROADS, ROAD_HALF, ROAD_EXTENT, LAND_HALF,
  ISLAND2_CX, ISLAND2_CZ, ISLAND2_ROADS_X, ISLAND2_ROADS_Z,
  ISLAND2_ROAD_EXTENT_X, ISLAND2_ROAD_EXTENT_Z, ISLAND2_LAND_HALF, ISLAND2_BEACH_HALF,
  BRIDGE_X_MIN, BRIDGE_X_MAX, AIRPORT_BOUNDS, BUS_STOPS
} from '../world/CityLayout.js';
import { PLAYER_HOUSE, PAY_N_SPRAY } from '../world/SpecialBuildings.js';
import { MAP_BOUNDS } from '../world/MapRenderer.js';

export class HUD {
  constructor(player, police, weaponSystem, layout) {
    this.player = player;
    this.police = police;
    this.weapons = weaponSystem;
    this.layout = layout;

    this.radarCanvas = document.getElementById('radar-canvas');
    this.radarCtx = this.radarCanvas ? this.radarCanvas.getContext('2d') : null;
    this.healthFill = document.getElementById('health-fill');
    this.armorFill = document.getElementById('armor-fill');
    this.staminaFill = document.getElementById('stamina-fill');
    this.cashDisplay = document.getElementById('cash-display');
    this.locationName = document.getElementById('location-name');
    this.locationSub = document.getElementById('location-sub');
    this.actionPrompt = document.getElementById('action-prompt');
    this.promptText = this.actionPrompt ? this.actionPrompt.querySelector('.prompt-text') : null;
    this.crosshair = document.getElementById('crosshair');
    this.wastedBanner = document.getElementById('wasted-banner');
    this.hurtVignette = document.getElementById('hurt-vignette');

    this.weaponIcon = document.getElementById('weapon-icon');
    this.weaponName = document.getElementById('weapon-name');
    this.weaponAmmo = document.getElementById('weapon-ammo');

    this.stars = document.querySelectorAll('.wanted-star');
    this.playerMarker = document.getElementById('radar-player-marker');

    this.mpOnlineText = document.getElementById('mp-online-text');
    this.mpCallsignTag = document.getElementById('mp-callsign-tag');
    this.mpFeed = document.getElementById('mp-feed');
    this.mapRenderer = null;
    this.train = null;

    this.fpsBadge = document.getElementById('fps-badge');
    this.fpsDot = document.getElementById('fps-dot');
    this.fpsText = document.getElementById('fps-text');
    this._fpsEnabled = this._loadFpsPref();
    this._fpsDetailed = false;
    this._fpsFrames = 0;
    this._fpsLastSampleMs = 0;
    this._fpsLastColor = '';
    this._fpsLastText = '';
    this._lastFpsValue = null;
    this._lastFrameMs = null;
    this._lastDrawCalls = null;

    if (this.fpsBadge) {
      let handledTouch = false;
      const toggleDetail = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._fpsDetailed = !this._fpsDetailed;
        this._renderFpsLabel();
      };
      this.fpsBadge.addEventListener('touchstart', (e) => {
        handledTouch = true;
        toggleDetail(e);
      }, { passive: false });
      this.fpsBadge.addEventListener('click', (e) => {
        if (handledTouch) {
          handledTouch = false;
          return;
        }
        toggleDetail(e);
      });
    }
    this.setFpsVisible(this._fpsEnabled, { skipSave: true });
  }

  _loadFpsPref() {
    try {
      const p = new URLSearchParams(window.location.search).get('fps');
      if (p === '0' || p === 'false' || p === 'off') return false;
      if (p === '1' || p === 'true' || p === 'on') return true;
    } catch {
      // Ignore malformed URL params
    }
    try {
      const saved = localStorage.getItem('gta6_show_fps');
      if (saved === 'off') return false;
      if (saved === 'on') return true;
    } catch {
      // Ignore storage restrictions
    }
    return true;
  }

  setFpsVisible(enabled, { skipSave = false } = {}) {
    this._fpsEnabled = Boolean(enabled);
    if (!skipSave) {
      try {
        localStorage.setItem('gta6_show_fps', this._fpsEnabled ? 'on' : 'off');
      } catch {
        // Ignore storage restrictions
      }
    }
    if (this.fpsBadge) {
      this.fpsBadge.style.display = this._fpsEnabled ? 'inline-flex' : 'none';
    }
    const prefVal = this._fpsEnabled ? 'on' : 'off';
    const startSel = document.getElementById('fps-counter-select');
    const pauseSel = document.getElementById('pause-fps-select');
    if (startSel && startSel.value !== prefVal) startSel.value = prefVal;
    if (pauseSel && pauseSel.value !== prefVal) pauseSel.value = prefVal;

    this._fpsFrames = 0;
    this._fpsLastSampleMs = 0;
  }

  _renderFpsLabel() {
    if (!this.fpsText || this._lastFpsValue === null) return;
    const text = this._fpsDetailed
      ? `${this._lastFpsValue} FPS • ${this._lastFrameMs}ms${this._lastDrawCalls !== null ? ` • ${this._lastDrawCalls} DC` : ''}`
      : `${this._lastFpsValue} FPS`;
    if (text !== this._fpsLastText) {
      this._fpsLastText = text;
      this.fpsText.textContent = text;
    }
  }

  updateFps(nowMs, renderInfo = null) {
    if (!this._fpsEnabled || !this.fpsBadge) return;
    if (this._fpsLastSampleMs === 0) {
      this._fpsLastSampleMs = nowMs;
      this._fpsFrames = 1;
      return;
    }

    const elapsed = nowMs - this._fpsLastSampleMs;
    if (elapsed > 1500) {
      // Reset after pause or background tab resume to avoid bogus spike
      this._fpsLastSampleMs = nowMs;
      this._fpsFrames = 1;
      return;
    }

    this._fpsFrames += 1;
    if (elapsed < 250) return;

    const fps = Math.round((this._fpsFrames * 1000) / elapsed);
    const frameMs = Math.round(elapsed / this._fpsFrames);
    const calls = renderInfo && typeof renderInfo.calls === 'number' ? renderInfo.calls : null;
    const color = fps >= 50 ? '#22c55e' : (fps >= 30 ? '#facc15' : '#ef4444');

    this._lastFpsValue = fps;
    this._lastFrameMs = frameMs;
    this._lastDrawCalls = calls;

    if (color !== this._fpsLastColor && this.fpsDot) {
      this._fpsLastColor = color;
      this.fpsDot.style.backgroundColor = color;
    }
    this._renderFpsLabel();

    this._fpsFrames = 0;
    this._fpsLastSampleMs = nowMs;
  }

  setMapRenderer(mapRenderer) {
    this.mapRenderer = mapRenderer;
  }

  setTrain(train) {
    this.train = train;
  }

  pushMultiplayerFeed(htmlText, borderColor = '#00e5ff') {
    if (!this.mpFeed) return;
    const item = document.createElement('div');
    item.className = 'mp-feed-item';
    item.style.borderLeftColor = borderColor;
    item.innerHTML = htmlText;
    this.mpFeed.appendChild(item);

    while (this.mpFeed.children.length > 5) {
      this.mpFeed.removeChild(this.mpFeed.firstChild);
    }

    setTimeout(() => {
      if (item.parentNode) item.parentNode.removeChild(item);
    }, 5500);
  }

  showActionPrompt(text) {
    if (this.actionPrompt && this.promptText) {
      this.promptText.innerText = text;
      this.actionPrompt.style.display = 'flex';
    }
  }

  showToast(text, duration = 3000) {
    this.showActionPrompt(text);
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.hideActionPrompt();
      this._toastTimer = null;
    }, duration);
  }

  hideActionPrompt() {
    if (this.actionPrompt) {
      this.actionPrompt.style.display = 'none';
    }
  }

  update(
    playerPos,
    playerRotationY,
    cameraYaw,
    trafficCars,
    policeCars,
    pedestrians = [],
    skyAndLighting = null,
    activeWaypoint = null,
    network = null,
    remotePlayers = []
  ) {
    // 0. Multiplayer status badge
    if (network && this.mpOnlineText) {
      const totalPlayers = 1 + remotePlayers.length;
      const ping = network.getAveragePing();
      const pingStr = remotePlayers.length > 0 ? ` • ${ping}ms` : '';
      this.mpOnlineText.innerText = `ONLINE • ${totalPlayers} ${totalPlayers === 1 ? 'PLAYER' : 'PLAYERS'}${pingStr}`;
      if (this.mpCallsignTag) {
        this.mpCallsignTag.innerText = `YOU: ${network.callsign}`;
        this.mpCallsignTag.style.color = network.palette.css;
      }
    }

    // 1. Vitals & Cash
    if (this.healthFill) {
      this.healthFill.style.width = `${(this.player.health / this.player.maxHealth) * 100}%`;
    }
    if (this.armorFill) {
      this.armorFill.style.width = `${(this.player.armor / this.player.maxArmor) * 100}%`;
    }
    if (this.staminaFill) {
      this.staminaFill.style.width = `${(this.player.stamina / this.player.maxStamina) * 100}%`;
    }
    if (this.cashDisplay) {
      this.cashDisplay.innerText = `$${this.player.cash.toLocaleString()}`;
      if (!this.bankDisplay && this.cashDisplay.parentElement) {
        const bankEl = document.createElement('div');
        bankEl.id = 'bank-display';
        bankEl.style.cssText = 'font-size:12px;font-weight:700;color:#38bdf8;letter-spacing:0.6px;margin-top:2px;text-shadow:0 1px 4px rgba(0,0,0,0.85);';
        this.cashDisplay.insertAdjacentElement('afterend', bankEl);
        this.bankDisplay = bankEl;
      }
      if (this.bankDisplay && window.__game?.economy) {
        const bank = Math.round(window.__game.economy.bankBalance);
        this.bankDisplay.innerText = `BANK $${bank.toLocaleString()} • [B] EMPIRE`;
      }
    }

    // Hurt vignette & Wasted overlay
    if (this.hurtVignette) {
      this.hurtVignette.style.opacity = (this.player.hurtFlash * 0.55).toFixed(2);
    }
    if (this.wastedBanner) {
      this.wastedBanner.style.display = this.player.isAlive ? 'none' : 'flex';
    }

    // District title & live time/weather readout
    if (this.locationName && this.layout) {
      this.locationName.innerText = this.layout.getAreaName(playerPos.x, playerPos.z).toUpperCase();
    }
    if (this.locationSub && skyAndLighting) {
      this.locationSub.innerText = `LEONIDA STATE • ${skyAndLighting.getPhaseLabel()}`;
    }

    // 2. Wanted Stars
    const wanted = this.police.wantedLevel;
    const isPursuit = !this.police.isEvading && wanted > 0;
    this.stars.forEach((star, index) => {
      if (index < wanted) {
        star.classList.add('active');
        if (isPursuit) star.classList.add('pursuit');
        else star.classList.remove('pursuit');
      } else {
        star.classList.remove('active', 'pursuit');
      }
    });

    // 3. Weapon & Reload status
    if (this.weapons) {
      const wep = this.weapons.getCurrentWeapon();
      if (this.weaponIcon) this.weaponIcon.innerText = wep.icon;
      if (this.weaponName) {
        this.weaponName.innerText = this.weapons.isReloading ? `${wep.name} (RELOADING...)` : wep.name;
      }
      if (this.weaponAmmo) {
        if (wep.magSize === Infinity) {
          this.weaponAmmo.innerHTML = `<span>∞</span>`;
        } else {
          this.weaponAmmo.innerHTML = `<span>${wep.clip}</span> / ${wep.reserve}`;
        }
      }
      if (this.crosshair) {
        const show = !this.player.inVehicle && this.player.isAlive && (this.player.isAiming || wep.id !== 'fists');
        if (show) this.crosshair.classList.remove('crosshair-hidden');
        else this.crosshair.classList.add('crosshair-hidden');
      }
    }

    // 4. Radar player marker & minimap
    if (this.playerMarker) {
      const deg = (cameraYaw - playerRotationY) * (180 / Math.PI);
      this.playerMarker.style.transform = `translate(-50%, -50%) rotate(${deg}deg)`;
    }
    this.renderRadar(playerPos, cameraYaw, trafficCars, policeCars, pedestrians, activeWaypoint, remotePlayers);
  }

  renderRadar(playerPos, cameraYaw, trafficCars, policeCars, pedestrians, activeWaypoint = null, remotePlayers = []) {
    if (!this.radarCtx) return;
    const ctx = this.radarCtx;
    const size = 200;
    const center = size / 2;
    const scale = 0.42;

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(center, center, center - 2, 0, Math.PI * 2);
    ctx.clip();

    // Ocean background
    ctx.fillStyle = '#0c3b5e';
    ctx.fillRect(0, 0, size, size);

    ctx.translate(center, center);
    ctx.rotate(cameraYaw);
    ctx.translate(-playerPos.x * scale, -playerPos.z * scale);

    const bakedMap = this.mapRenderer ? this.mapRenderer.getActiveCanvas() : null;
    if (bakedMap) {
      // Single-draw-call detailed radar using the active runtime-baked map texture
      ctx.drawImage(
        bakedMap,
        MAP_BOUNDS.minX * scale,
        MAP_BOUNDS.minZ * scale,
        MAP_BOUNDS.width * scale,
        MAP_BOUNDS.height * scale
      );
    } else {
      // Classic lightweight vector radar fallback
      // Sandy beach & landmass (Island 1)
      ctx.fillStyle = '#c8b482';
      ctx.fillRect(-460 * scale, -460 * scale, 920 * scale, 920 * scale);
      ctx.fillStyle = '#2d3a2e';
      ctx.fillRect(-LAND_HALF * scale, -LAND_HALF * scale, LAND_HALF * 2 * scale, LAND_HALF * 2 * scale);

      // Sandy beach & landmass (Island 2 - Vice Island)
      ctx.fillStyle = '#c8b482';
      ctx.fillRect(
        (ISLAND2_CX - ISLAND2_BEACH_HALF) * scale,
        (ISLAND2_CZ - ISLAND2_BEACH_HALF) * scale,
        ISLAND2_BEACH_HALF * 2 * scale,
        ISLAND2_BEACH_HALF * 2 * scale
      );
      ctx.fillStyle = '#2d3a2e';
      ctx.fillRect(
        (ISLAND2_CX - ISLAND2_LAND_HALF) * scale,
        (ISLAND2_CZ - ISLAND2_LAND_HALF) * scale,
        ISLAND2_LAND_HALF * 2 * scale,
        ISLAND2_LAND_HALF * 2 * scale
      );

      // City blocks (Island 1 & Island 2)
      if (this.layout) {
        for (const b of this.layout.blocks) {
          ctx.fillStyle = (b.type === 'park' || b.type === 'grand_park') ? '#2e6b34' : (b.type === 'mall' ? '#8c5a3c' : (b.type === 'downtown' ? '#3a4659' : '#323842'));
          ctx.fillRect(b.x0 * scale, b.z0 * scale, (b.x1 - b.x0) * scale, (b.z1 - b.z0) * scale);
        }
        for (const b of this.layout.island2Blocks) {
          ctx.fillStyle = b.type === 'vice_park' ? '#2e6b34' : (b.type === 'vice_strip' ? '#5e4359' : (b.type === 'vice_downtown' ? '#3a4659' : '#323842'));
          ctx.fillRect(b.x0 * scale, b.z0 * scale, (b.x1 - b.x0) * scale, (b.z1 - b.z0) * scale);
        }
      }

      // Road grid (Island 1)
      ctx.fillStyle = '#1b1f26';
      for (const r of ROADS) {
        ctx.fillRect((r - ROAD_HALF) * scale, -ROAD_EXTENT * scale, ROAD_HALF * 2 * scale, ROAD_EXTENT * 2 * scale);
        ctx.fillRect(-ROAD_EXTENT * scale, (r - ROAD_HALF) * scale, ROAD_EXTENT * 2 * scale, ROAD_HALF * 2 * scale);
      }

      // Road grid (Island 2)
      for (const rx of ISLAND2_ROADS_X) {
        ctx.fillRect((rx - ROAD_HALF) * scale, -ISLAND2_ROAD_EXTENT_Z * scale, ROAD_HALF * 2 * scale, ISLAND2_ROAD_EXTENT_Z * 2 * scale);
      }
      for (const rz of ISLAND2_ROADS_Z) {
        ctx.fillRect((ISLAND2_CX - ISLAND2_ROAD_EXTENT_X) * scale, (rz - ROAD_HALF) * scale, ISLAND2_ROAD_EXTENT_X * 2 * scale, ROAD_HALF * 2 * scale);
      }

      // Escobar International Airport unified compound & Runway 18/36 on radar
      ctx.fillStyle = '#3d4552';
      ctx.fillRect(
        AIRPORT_BOUNDS.minX * scale,
        AIRPORT_BOUNDS.minZ * scale,
        (AIRPORT_BOUNDS.maxX - AIRPORT_BOUNDS.minX) * scale,
        (AIRPORT_BOUNDS.maxZ - AIRPORT_BOUNDS.minZ) * scale
      );
      // Runway strip
      ctx.fillStyle = '#181c22';
      ctx.fillRect(-786 * scale, 16 * scale, 46 * scale, 238 * scale);
      // Runway centerline dashes
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.0;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(-763 * scale, 24 * scale);
      ctx.lineTo(-763 * scale, 246 * scale);
      ctx.stroke();
      ctx.setLineDash([]);
      // Terminal & Hangars on radar
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-879 * scale, 25 * scale, 34 * scale, 72 * scale);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(-877 * scale, 161 * scale, 38 * scale, 34 * scale);
      ctx.fillRect(-877 * scale, 211 * scale, 38 * scale, 34 * scale);

      // Ocean Bay Suspension Bridge corridor
      ctx.fillStyle = '#2c333d';
      ctx.fillRect(-720 * scale, -ROAD_HALF * scale, 360 * scale, ROAD_HALF * 2 * scale);

      // Inter-Island Go Loco Railway loop line on vector radar fallback
      if (this.layout && this.layout.railSamples && this.layout.railSamples.length > 2) {
        ctx.save();
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        const samples = this.layout.railSamples;
        for (let i = 0; i < samples.length; i += 6) {
          const pt = samples[i];
          if (i === 0) ctx.moveTo(pt.x * scale, pt.z * scale);
          else ctx.lineTo(pt.x * scale, pt.z * scale);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // Bridge closed barricade indicator on radar
    if (this.layout && !this.layout.bridgeOpen) {
      ctx.fillStyle = '#ff3b30';
      ctx.fillRect(-374 * scale, -12 * scale, 5 * scale, 24 * scale);
    }

    // GPS Route Line to Active Mission Waypoint (direct air-vector when flying, road path otherwise)
    if (activeWaypoint && this.layout) {
      const hex = activeWaypoint.color
        ? `#${activeWaypoint.color.toString(16).padStart(6, '0')}`
        : '#f1c40f';
      const isFlying = !!(this.player?.inVehicle && this.player.currentVehicle?.isAircraft);

      ctx.save();
      ctx.strokeStyle = hex;
      ctx.lineWidth = isFlying ? 2.4 : 3.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (isFlying) {
        ctx.setLineDash([5, 5]);
      }
      ctx.beginPath();
      ctx.moveTo(playerPos.x * scale, playerPos.z * scale);
      if (!isFlying) {
        const nFrom = this.layout.nearestNode(playerPos.x, playerPos.z);
        const nTo = this.layout.nearestNode(activeWaypoint.x, activeWaypoint.z);
        const path = nFrom && nTo ? this.layout.findPath(nFrom.id, nTo.id) : [];
        for (const nid of path) {
          const node = this.layout.getNode(nid);
          if (node) ctx.lineTo(node.x * scale, node.z * scale);
        }
      }
      ctx.lineTo(activeWaypoint.x * scale, activeWaypoint.z * scale);
      ctx.stroke();
      ctx.restore();
    }

    // Bus Stop Markers on Radar whenever driving a bus
    if (this.player?.inVehicle && this.player.currentVehicle?.isBus) {
      for (const stop of BUS_STOPS) {
        const sx = stop.x * scale;
        const sz = stop.z * scale;
        ctx.fillStyle = '#0891b2';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.1;
        ctx.fillRect(sx - 3.2, sz - 3.2, 6.4, 6.4);
        ctx.strokeRect(sx - 3.2, sz - 3.2, 6.4, 6.4);
      }
    }

    // Traffic & Aircraft blips
    if (trafficCars) {
      for (const car of trafficCars) {
        if (car.isDestroyed) continue;
        if (car.isAircraft) {
          if (car.driver === 'player') continue;
          ctx.save();
          ctx.translate(car.position.x * scale, car.position.z * scale);
          ctx.rotate(-car.rotationY);
          ctx.fillStyle = '#f8fafc';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          ctx.moveTo(0, -5);
          ctx.lineTo(4.5, 3);
          ctx.lineTo(0, 1.2);
          ctx.lineTo(-4.5, 3);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
          continue;
        }
        if (car.driver === 'player') continue;
        if (car.isCartelPatrol) {
          ctx.fillStyle = '#f97316';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          ctx.arc(car.position.x * scale, car.position.z * scale, 3.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          continue;
        }
        ctx.fillStyle = '#4dd0e1';
        ctx.beginPath();
        ctx.arc(car.position.x * scale, car.position.z * scale, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Hostile / combat / cartel / mission target NPC blips
    if (pedestrians) {
      for (const p of pedestrians) {
        if (p.state === 'DEAD') continue;
        if (p.isCartelBoss) {
          const bx = p.position.x * scale;
          const bz = p.position.z * scale;
          ctx.fillStyle = '#ef4444';
          ctx.strokeStyle = '#facc15';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(bx, bz, 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          continue;
        }
        if (p.isCartelHostile) {
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.arc(p.position.x * scale, p.position.z * scale, 2.6, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }
        if (p.state !== 'COMBAT' && !p.isMissionTarget) continue;
        ctx.fillStyle = p.role === 'police' ? '#3399ff' : '#ff1744';
        ctx.beginPath();
        ctx.arc(p.position.x * scale, p.position.z * scale, p.isMissionTarget ? 3.5 : 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Police cruisers
    if (policeCars) {
      const flash = Math.floor(performance.now() * 0.01) % 2 === 0;
      for (const cruiser of policeCars) {
        if (cruiser.isDestroyed) continue;
        ctx.fillStyle = flash ? '#ff1744' : '#2979ff';
        ctx.beginPath();
        ctx.arc(cruiser.position.x * scale, cruiser.position.z * scale, 4.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Go Loco Freight Train articulated 3-car blips
    if (this.train && this.train.cars) {
      const isDerailed = this.train.state === 'DERAILED';
      const flash = Math.floor(performance.now() * 0.008) % 2 === 0;
      for (let i = 0; i < this.train.cars.length; i++) {
        const tc = this.train.cars[i];
        ctx.save();
        ctx.translate(tc.position.x * scale, tc.position.z * scale);
        ctx.rotate(-(tc.rotationY + tc.derailYawOffset));
        ctx.fillStyle = isDerailed ? (flash ? '#ef4444' : '#f97316') : (i === 0 ? '#facc15' : '#eab308');
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.2;
        const w = Math.max(3.6, tc.spec.halfW * 2 * scale);
        const l = Math.max(8.0, tc.spec.halfL * 2 * scale);
        ctx.fillRect(-w * 0.5, -l * 0.5, w, l);
        ctx.strokeRect(-w * 0.5, -l * 0.5, w, l);
        ctx.restore();
      }
    }

    ctx.restore();

    // Edge-clamped Locomotive radar beacon when train is outside radar radius
    if (this.train && this.train.cars && this.train.cars[0]) {
      const loco = this.train.cars[0];
      const rx = (loco.position.x - playerPos.x) * scale;
      const rz = (loco.position.z - playerPos.z) * scale;
      const cosA = Math.cos(cameraYaw);
      const sinA = Math.sin(cameraYaw);
      const sx = center + rx * cosA - rz * sinA;
      const sy = center + rx * sinA + rz * cosA;
      const dx = sx - center;
      const dy = sy - center;
      const dist = Math.hypot(dx, dy);
      const maxR = center - 10;
      if (dist > maxR) {
        const bx = center + (dx / dist) * maxR;
        const by = center + (dy / dist) * maxR;
        ctx.save();
        ctx.translate(bx, by);
        ctx.fillStyle = this.train.state === 'DERAILED' ? '#ef4444' : '#facc15';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.fillRect(-4.5, -4.5, 9, 9);
        ctx.strokeRect(-4.5, -4.5, 9, 9);
        ctx.restore();
      }
    }

    // Permanent Landmark Blips: Main Character's House (green home) & Pay'n'Spray (cyan spray icon)
    const landmarks = [
      { x: PLAYER_HOUSE.garageDoorX, z: PLAYER_HOUSE.garageDoorZ, kind: 'home' },
      { x: PAY_N_SPRAY.bayX, z: PAY_N_SPRAY.bayZ, kind: 'pns' }
    ];
    for (const lm of landmarks) {
      const rx = (lm.x - playerPos.x) * scale;
      const rz = (lm.z - playerPos.z) * scale;
      const cosA = Math.cos(cameraYaw);
      const sinA = Math.sin(cameraYaw);
      const sx = center + rx * cosA - rz * sinA;
      const sy = center + rx * sinA + rz * cosA;
      const dx = sx - center;
      const dy = sy - center;
      const dist = Math.hypot(dx, dy);
      const maxR = center - 10;
      const bx = dist > maxR ? center + (dx / dist) * maxR : sx;
      const by = dist > maxR ? center + (dy / dist) * maxR : sy;

      ctx.save();
      ctx.translate(bx, by);
      if (lm.kind === 'home') {
        // Crisp green house icon
        ctx.fillStyle = '#2ecc71';
        ctx.strokeStyle = '#0b1912';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, -5.5);
        ctx.lineTo(5.5, -0.5);
        ctx.lineTo(3.8, -0.5);
        ctx.lineTo(3.8, 4.8);
        ctx.lineTo(-3.8, 4.8);
        ctx.lineTo(-3.8, -0.5);
        ctx.lineTo(-5.5, -0.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        // Cyan Pay'n'Spray badge
        ctx.fillStyle = '#00e5ff';
        ctx.strokeStyle = '#0a1622';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#0a1622';
        ctx.font = '900 7px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('P', 0, 0.5);
      }
      ctx.restore();
    }

    // Draw Active Mission Waypoint Blip (clamped to radar edge if outside view radius)
    if (activeWaypoint) {
      ctx.save();
      ctx.translate(center, center);
      ctx.rotate(cameraYaw);

      const dx = (activeWaypoint.x - playerPos.x) * scale;
      const dz = (activeWaypoint.z - playerPos.z) * scale;
      const dist = Math.hypot(dx, dz);
      const maxR = center - 10;
      const bx = dist > maxR ? (dx / dist) * maxR : dx;
      const bz = dist > maxR ? (dz / dist) * maxR : dz;

      const hex = activeWaypoint.color
        ? `#${activeWaypoint.color.toString(16).padStart(6, '0')}`
        : '#f1c40f';
      const pulse = 5.2 + Math.sin(performance.now() * 0.008) * 1.4;

      ctx.fillStyle = hex;
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(bx, bz, pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }

    // Draw Remote Multiplayer Player Blips (clamped to radar edge if far away so players can find each other)
    if (remotePlayers && remotePlayers.length > 0) {
      ctx.save();
      ctx.translate(center, center);
      ctx.rotate(cameraYaw);

      for (const rp of remotePlayers) {
        const dx = (rp.position.x - playerPos.x) * scale;
        const dz = (rp.position.z - playerPos.z) * scale;
        const dist = Math.hypot(dx, dz);
        const maxR = center - 11;
        const bx = dist > maxR ? (dx / dist) * maxR : dx;
        const bz = dist > maxR ? (dz / dist) * maxR : dz;

        ctx.fillStyle = rp.colorCss || '#00e5ff';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(bx, bz, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      ctx.restore();
    }
  }
}
