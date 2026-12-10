const STORAGE_KEY_TOUCH_PREF = 'gta6_touch_controls';

/**
 * Detects whether the current browser/device should use touch controls by default.
 * Also supports `?mobile=1` or `?touch=1` query params for desktop testing.
 */
export function isTouchDevice() {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mobile') === '1' || params.get('touch') === '1') return true;
  } catch {
    // Ignore malformed query strings
  }
  return (
    Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
    ('ontouchstart' in window && navigator.maxTouchPoints > 0)
  );
}

/**
 * Full multi-touch on-screen controllers, touch camera look, tappable HUD shortcuts,
 * and portrait-to-landscape orientation prompt manager.
 */
export class MobileControls {
  constructor(game) {
    this.game = game;
    this.preference = this._loadInitialPreference();
    this.enabled = this._computeEnabled();
    this.dismissedPortrait = false;
    this.isPortrait = false;

    this.isAimToggled = false;
    this.isSprintToggled = false;
    this.isVehMoreOpen = false;

    this._lookTouchId = null;
    this._lookLastX = 0;
    this._lookLastY = 0;

    this._joyTouchId = null;
    this._joyCenterX = 0;
    this._joyCenterY = 0;
    this._joyMaxR = 44;

    this._steerTouchId = null;
    this._steerKey = null;

    this._fireTouchId = null;
    this._fireLastX = 0;
    this._fireLastY = 0;

    this._cache = {
      visible: null,
      mode: null,
      showEnter: null,
      enterText: null,
      showReload: null,
      showInteract: null,
      showKiss: null,
      showChat: null
    };

    this._buildDOM();
    this._bindTouchControls();
    this._bindHudShortcuts();
    this._bindOrientationOverlay();

    this.setPreference(this.preference, { skipSave: true });
  }

  _loadInitialPreference() {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('mobile') === '1' || params.get('touch') === '1') return 'on';
      if (params.get('mobile') === '0' || params.get('touch') === '0') return 'off';
    } catch {
      // Ignore query errors
    }
    try {
      const saved = localStorage.getItem(STORAGE_KEY_TOUCH_PREF);
      if (saved === 'auto' || saved === 'on' || saved === 'off') return saved;
    } catch {
      // Ignore storage errors
    }
    return 'auto';
  }

  _computeEnabled() {
    if (this.preference === 'on') return true;
    if (this.preference === 'off') return false;
    return isTouchDevice();
  }

  vibrate(ms = 10) {
    try {
      if (this.enabled && navigator.vibrate) navigator.vibrate(ms);
    } catch {
      // Ignore unsupported vibration APIs
    }
  }

  _buildDOM() {
    const container = document.getElementById('game-container') || document.body;

    const lookZone = document.createElement('div');
    lookZone.id = 'touch-look-zone';
    lookZone.className = 'touch-look-zone';
    lookZone.style.display = 'none';
    container.appendChild(lookZone);

    const root = document.createElement('div');
    root.id = 'mobile-controls';
    root.className = 'mobile-controls';
    root.style.display = 'none';
    root.innerHTML = `
      <!-- Top Utility Bar -->
      <div class="mobile-top-bar">
        <button type="button" id="mc-btn-pause" class="mc-util-btn" aria-label="Pause Game">⏸</button>
        <button type="button" id="mc-btn-fullscreen" class="mc-util-btn" aria-label="Toggle Fullscreen">⛶</button>
        <button type="button" id="mc-btn-weather" class="mc-util-btn" aria-label="Cycle Time and Weather">🌤</button>
        <button type="button" id="mc-btn-chat" class="mc-util-btn" aria-label="Lobby Chat" style="display:none;">💬</button>
      </div>

      <!-- Dynamic Context Action Pills (Enter Vehicle / Talk / Kiss) -->
      <div class="mobile-context-actions">
        <button type="button" id="mc-btn-enter" class="mc-pill-btn mc-btn-enter" style="display:none;">🚗 ENTER</button>
        <button type="button" id="mc-btn-interact" class="mc-pill-btn mc-btn-interact" style="display:none;">💬 TALK</button>
        <button type="button" id="mc-btn-kiss" class="mc-pill-btn mc-btn-kiss" style="display:none;">💋 KISS</button>
      </div>

      <!-- On-Foot Layout -->
      <div id="mobile-foot-controls" class="mobile-foot-controls">
        <div id="mc-joystick-zone" class="mobile-joystick-zone">
          <div id="mc-joystick-base" class="mc-joystick-base">
            <div class="mc-joy-ticks">
              <span class="tick-n"></span>
              <span class="tick-s"></span>
              <span class="tick-w"></span>
              <span class="tick-e"></span>
            </div>
            <div id="mc-joystick-knob" class="mc-joystick-knob"></div>
          </div>
        </div>

        <div class="mobile-foot-actions">
          <button type="button" id="mc-btn-char" class="mc-act-btn mc-btn-char" aria-label="Swap Character">👤<span>SWAP</span></button>
          <button type="button" id="mc-btn-reload" class="mc-act-btn mc-btn-reload" aria-label="Reload">↻<span>RELOAD</span></button>
          <button type="button" id="mc-btn-sprint" class="mc-act-btn mc-btn-sprint" aria-label="Sprint">⚡<span>RUN</span></button>
          <button type="button" id="mc-btn-aim" class="mc-act-btn mc-btn-aim" aria-label="Aim Down Sights">🎯<span>AIM</span></button>
          <button type="button" id="mc-btn-jump" class="mc-act-btn mc-btn-jump" aria-label="Jump">⬆<span>JUMP</span></button>
          <button type="button" id="mc-btn-fire" class="mc-act-btn mc-btn-fire" aria-label="Fire Weapon">🔥<span>FIRE</span></button>
        </div>
      </div>

      <!-- Vehicle / Train Driving Layout -->
      <div id="mobile-vehicle-controls" class="mobile-vehicle-controls" style="display:none;">
        <div id="mc-steer-pad" class="mobile-steer-pad">
          <button type="button" id="mc-steer-left" class="mc-steer-btn" aria-label="Steer Left">◀</button>
          <button type="button" id="mc-steer-right" class="mc-steer-btn" aria-label="Steer Right">▶</button>
        </div>

        <div id="mc-veh-more-tray" class="mobile-vehicle-more-tray">
          <button type="button" id="mc-btn-radio" class="mc-mini-btn mc-btn-radio" aria-label="Radio Station">📻 RADIO</button>
          <button type="button" id="mc-btn-lights" class="mc-mini-btn mc-btn-lights" aria-label="Headlights">💡 LIGHT</button>
        </div>

        <div class="mobile-vehicle-extras">
          <button type="button" id="mc-btn-cam" class="mc-mini-btn mc-btn-cam" aria-label="Camera View">📷 CAM</button>
          <button type="button" id="mc-btn-horn" class="mc-mini-btn mc-btn-horn" aria-label="Horn or Siren">📢 HORN</button>
          <button type="button" id="mc-btn-veh-more" class="mc-mini-btn mc-btn-more" aria-label="More Vehicle Controls">⋯</button>
          <button type="button" id="mc-btn-exit" class="mc-mini-btn mc-btn-exit" aria-label="Exit Vehicle">🚪 EXIT</button>
        </div>

        <div class="mobile-pedals">
          <button type="button" id="mc-btn-drift" class="mc-pedal-btn mc-btn-drift" aria-label="Handbrake Drift">DRIFT</button>
          <button type="button" id="mc-pedal-brake" class="mc-pedal-btn mc-pedal-brake" aria-label="Brake or Reverse">BRAKE</button>
          <button type="button" id="mc-pedal-gas" class="mc-pedal-btn mc-pedal-gas" aria-label="Accelerate">GAS</button>
        </div>
      </div>
    `;

    container.appendChild(root);

    this.root = root;
    this.lookZone = lookZone;
    this.footControlsEl = root.querySelector('#mobile-foot-controls');
    this.vehicleControlsEl = root.querySelector('#mobile-vehicle-controls');
    this.steerPadEl = root.querySelector('#mc-steer-pad');
    this.steerLeftBtn = root.querySelector('#mc-steer-left');
    this.steerRightBtn = root.querySelector('#mc-steer-right');

    this.joyZone = root.querySelector('#mc-joystick-zone');
    this.joyBase = root.querySelector('#mc-joystick-base');
    this.joyKnob = root.querySelector('#mc-joystick-knob');

    this.fireBtn = root.querySelector('#mc-btn-fire');
    this.aimBtn = root.querySelector('#mc-btn-aim');
    this.jumpBtn = root.querySelector('#mc-btn-jump');
    this.sprintBtn = root.querySelector('#mc-btn-sprint');
    this.reloadBtn = root.querySelector('#mc-btn-reload');
    this.charBtn = root.querySelector('#mc-btn-char');

    this.enterBtn = root.querySelector('#mc-btn-enter');
    this.interactBtn = root.querySelector('#mc-btn-interact');
    this.kissBtn = root.querySelector('#mc-btn-kiss');
    this.chatBtn = root.querySelector('#mc-btn-chat');

    this.radioBtn = root.querySelector('#mc-btn-radio');
    this.hornBtn = root.querySelector('#mc-btn-horn');
    this.vehMoreTray = root.querySelector('#mc-veh-more-tray');
    this.vehMoreBtn = root.querySelector('#mc-btn-veh-more');

    this.rotateOverlay = document.getElementById('rotate-overlay');
    this.rotateFullscreenBtn = document.getElementById('rotate-fullscreen-btn');
    this.rotateDismissBtn = document.getElementById('rotate-dismiss-btn');
    this.rotateHint = document.getElementById('rotate-hint');
  }

  _bindTouchControls() {
    const input = this.game.input;

    // 1. Drag-anywhere camera look zone
    if (this.lookZone) {
      this.lookZone.addEventListener('touchstart', (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        if (this._lookTouchId === null && e.changedTouches.length > 0) {
          const t = e.changedTouches[0];
          this._lookTouchId = t.identifier;
          this._lookLastX = t.clientX;
          this._lookLastY = t.clientY;
        }
      }, { passive: false });

      this.lookZone.addEventListener('touchmove', (e) => {
        if (!this.enabled || this._lookTouchId === null) return;
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this._lookTouchId) {
            const dx = t.clientX - this._lookLastX;
            const dy = t.clientY - this._lookLastY;
            this._lookLastX = t.clientX;
            this._lookLastY = t.clientY;
            input.addLookDelta(dx * 1.45, dy * 1.15);
            break;
          }
        }
      }, { passive: false });

      const endLook = (e) => {
        if (this._lookTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          if (e.changedTouches[i].identifier === this._lookTouchId) {
            this._lookTouchId = null;
            break;
          }
        }
      };
      this.lookZone.addEventListener('touchend', endLook, { passive: false });
      this.lookZone.addEventListener('touchcancel', endLook, { passive: false });
    }

    // 2. Virtual Analog Joystick (On-Foot)
    if (this.joyZone && this.joyBase && this.joyKnob) {
      const updateJoystick = (touch) => {
        const dx = touch.clientX - this._joyCenterX;
        const dy = touch.clientY - this._joyCenterY;
        const dist = Math.hypot(dx, dy);
        const maxR = this._joyMaxR;
        const clamped = Math.min(dist, maxR);
        const angle = Math.atan2(dy, dx);
        const kx = dist > 0.5 ? Math.cos(angle) * clamped : 0;
        const ky = dist > 0.5 ? Math.sin(angle) * clamped : 0;

        this.joyKnob.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;

        const norm = dist / maxR;
        if (norm < 0.12) {
          input.setMoveAxis(0, 0);
          this.joyBase.classList.remove('is-sprinting');
        } else {
          const scaled = Math.min(1, (norm - 0.12) / 0.88);
          const nx = (dx / dist) * scaled;
          const ny = (dy / dist) * scaled;
          input.setMoveAxis(nx, -ny);
          this.joyBase.classList.toggle('is-sprinting', scaled > 0.88);
        }
      };

      this.joyZone.addEventListener('touchstart', (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        if (this._joyTouchId === null && e.changedTouches.length > 0) {
          const t = e.changedTouches[0];
          this._joyTouchId = t.identifier;
          const rect = this.joyBase.getBoundingClientRect();
          this._joyCenterX = rect.left + rect.width / 2;
          this._joyCenterY = rect.top + rect.height / 2;
          this._joyMaxR = Math.max(34, rect.width * 0.36);
          this.joyBase.classList.add('active');
          updateJoystick(t);
        }
      }, { passive: false });

      this.joyZone.addEventListener('touchmove', (e) => {
        if (!this.enabled || this._joyTouchId === null) return;
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          if (e.changedTouches[i].identifier === this._joyTouchId) {
            updateJoystick(e.changedTouches[i]);
            break;
          }
        }
      }, { passive: false });

      const endJoystick = (e) => {
        if (this._joyTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          if (e.changedTouches[i].identifier === this._joyTouchId) {
            this._joyTouchId = null;
            this.joyBase.classList.remove('active', 'is-sprinting');
            this.joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
            input.setMoveAxis(0, 0);
            break;
          }
        }
      };
      this.joyZone.addEventListener('touchend', endJoystick, { passive: false });
      this.joyZone.addEventListener('touchcancel', endJoystick, { passive: false });
    }

    // 3. Fire Button (Hold to fire + drag finger to aim/track target)
    if (this.fireBtn) {
      this.fireBtn.addEventListener('touchstart', (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        if (this._fireTouchId === null && e.changedTouches.length > 0) {
          const t = e.changedTouches[0];
          this._fireTouchId = t.identifier;
          this._fireLastX = t.clientX;
          this._fireLastY = t.clientY;
          this.fireBtn.classList.add('is-pressed');
          input.setVirtualMouseButton(0, true);
          this.vibrate(10);
        }
      }, { passive: false });

      this.fireBtn.addEventListener('touchmove', (e) => {
        if (!this.enabled || this._fireTouchId === null) return;
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this._fireTouchId) {
            const dx = t.clientX - this._fireLastX;
            const dy = t.clientY - this._fireLastY;
            this._fireLastX = t.clientX;
            this._fireLastY = t.clientY;
            input.addLookDelta(dx * 1.35, dy * 1.1);
            break;
          }
        }
      }, { passive: false });

      const endFire = (e) => {
        if (this._fireTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          if (e.changedTouches[i].identifier === this._fireTouchId) {
            this._fireTouchId = null;
            this.fireBtn.classList.remove('is-pressed');
            input.setVirtualMouseButton(0, false);
            break;
          }
        }
      };
      this.fireBtn.addEventListener('touchend', endFire, { passive: false });
      this.fireBtn.addEventListener('touchcancel', endFire, { passive: false });
    }

    // 4. Toggle Aim Down Sights (ADS)
    if (this.aimBtn) {
      const toggleAim = (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        this.isAimToggled = !this.isAimToggled;
        this.aimBtn.classList.toggle('active', this.isAimToggled);
        input.setVirtualMouseButton(2, this.isAimToggled);
        this.vibrate(8);
      };
      this.aimBtn.addEventListener('touchstart', toggleAim, { passive: false });
    }

    // 5. Toggle Sprint Button
    if (this.sprintBtn) {
      const toggleSprint = (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        this.isSprintToggled = !this.isSprintToggled;
        this.sprintBtn.classList.toggle('active', this.isSprintToggled);
        input.setVirtualKey('ShiftLeft', this.isSprintToggled);
        this.vibrate(8);
      };
      this.sprintBtn.addEventListener('touchstart', toggleSprint, { passive: false });
    }

    // 6. Tap-Action Buttons (Jump, Reload, Swap Character, Context Pills)
    this._bindTapButton(this.jumpBtn, () => {
      input.tapVirtualKey('Space');
      this.vibrate(10);
    });
    this._bindTapButton(this.reloadBtn, () => {
      input.tapVirtualKey('KeyR');
      this.vibrate(10);
    });
    this._bindTapButton(this.charBtn, () => {
      input.tapVirtualKey('KeyC');
      this.vibrate(10);
    });
    this._bindTapButton(this.enterBtn, () => {
      input.tapVirtualKey('KeyF');
      this.vibrate(12);
    });
    this._bindTapButton(this.interactBtn, () => {
      input.tapVirtualKey('KeyE');
      this.vibrate(10);
    });
    this._bindTapButton(this.kissBtn, () => {
      input.tapVirtualKey('KeyQ');
      this.vibrate(10);
    });

    // 7. Top Utility Bar Buttons
    this._bindTapButton(this.root.querySelector('#mc-btn-pause'), () => {
      this.game.togglePause?.();
      this.vibrate(10);
    }, true);
    this._bindTapButton(this.root.querySelector('#mc-btn-fullscreen'), () => {
      this._toggleFullscreen();
      this.vibrate(10);
    }, true);
    this._bindTapButton(this.root.querySelector('#mc-btn-weather'), () => {
      input.tapVirtualKey('KeyT');
      this.vibrate(10);
    });
    this._bindTapButton(this.chatBtn, () => {
      const chatModal = document.getElementById('mp-chat-modal');
      const chatInput = document.getElementById('mp-chat-input');
      if (chatModal && chatInput) {
        chatModal.style.display = 'flex';
        setTimeout(() => chatInput.focus(), 15);
      }
    }, true);

    // 8. Vehicle Steering Pad (supports sliding thumb seamlessly between Left and Right)
    if (this.steerPadEl && this.steerLeftBtn && this.steerRightBtn) {
      const applySteerAt = (touch) => {
        const rect = this.steerPadEl.getBoundingClientRect();
        const midX = rect.left + rect.width / 2;
        const nextKey = touch.clientX < midX ? 'KeyA' : 'KeyD';
        if (this._steerKey !== nextKey) {
          if (this._steerKey) input.setVirtualKey(this._steerKey, false);
          this._steerKey = nextKey;
          input.setVirtualKey(nextKey, true);
          this.steerLeftBtn.classList.toggle('is-pressed', nextKey === 'KeyA');
          this.steerRightBtn.classList.toggle('is-pressed', nextKey === 'KeyD');
        }
      };

      this.steerPadEl.addEventListener('touchstart', (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        if (this._steerTouchId === null && e.changedTouches.length > 0) {
          this._steerTouchId = e.changedTouches[0].identifier;
          applySteerAt(e.changedTouches[0]);
          this.vibrate(8);
        }
      }, { passive: false });

      this.steerPadEl.addEventListener('touchmove', (e) => {
        if (!this.enabled || this._steerTouchId === null) return;
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          if (e.changedTouches[i].identifier === this._steerTouchId) {
            applySteerAt(e.changedTouches[i]);
            break;
          }
        }
      }, { passive: false });

      const endSteer = (e) => {
        if (this._steerTouchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          if (e.changedTouches[i].identifier === this._steerTouchId) {
            this._steerTouchId = null;
            if (this._steerKey) input.setVirtualKey(this._steerKey, false);
            this._steerKey = null;
            this.steerLeftBtn.classList.remove('is-pressed');
            this.steerRightBtn.classList.remove('is-pressed');
            break;
          }
        }
      };
      this.steerPadEl.addEventListener('touchend', endSteer, { passive: false });
      this.steerPadEl.addEventListener('touchcancel', endSteer, { passive: false });
    }

    // 9. Vehicle Pedals (Hold keys) & Extras (Tap keys)
    this._bindHoldKeyButton(this.root.querySelector('#mc-pedal-gas'), 'KeyW');
    this._bindHoldKeyButton(this.root.querySelector('#mc-pedal-brake'), 'KeyS');
    this._bindHoldKeyButton(this.root.querySelector('#mc-btn-drift'), 'Space');

    this._bindTapButton(this.root.querySelector('#mc-btn-exit'), () => {
      input.tapVirtualKey('KeyF');
      this.vibrate(12);
    });
    this._bindTapButton(this.root.querySelector('#mc-btn-cam'), () => {
      input.tapVirtualKey('KeyC');
      this.vibrate(8);
    });
    this._bindTapButton(this.hornBtn, () => {
      input.tapVirtualKey('KeyE');
      this.vibrate(10);
    });
    this._bindTapButton(this.vehMoreBtn, () => {
      this.isVehMoreOpen = !this.isVehMoreOpen;
      this.vehMoreTray?.classList.toggle('is-open', this.isVehMoreOpen);
      this.vehMoreBtn?.classList.toggle('active', this.isVehMoreOpen);
      this.vibrate(8);
    }, true);
    this._bindTapButton(this.radioBtn, () => {
      input.tapVirtualKey('KeyQ');
      this.isVehMoreOpen = false;
      this.vehMoreTray?.classList.remove('is-open');
      this.vehMoreBtn?.classList.remove('active');
      this.vibrate(8);
    }, true);
    this._bindTapButton(this.root.querySelector('#mc-btn-lights'), () => {
      input.tapVirtualKey('KeyH');
      this.isVehMoreOpen = false;
      this.vehMoreTray?.classList.remove('is-open');
      this.vehMoreBtn?.classList.remove('active');
      this.vibrate(8);
    }, true);
  }

  _bindTapButton(btn, action, allowClickFallback = false) {
    if (!btn) return;
    let handledTouch = false;
    btn.addEventListener('touchstart', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      handledTouch = true;
      btn.classList.add('is-pressed');
      action();
    }, { passive: false });

    const release = (e) => {
      if (e.type !== 'click') e.preventDefault();
      btn.classList.remove('is-pressed');
    };
    btn.addEventListener('touchend', release, { passive: false });
    btn.addEventListener('touchcancel', release, { passive: false });

    if (allowClickFallback) {
      btn.addEventListener('click', (e) => {
        if (handledTouch) {
          handledTouch = false;
          return;
        }
        if (!this.enabled) return;
        e.preventDefault();
        action();
      });
    }
  }

  _bindHoldKeyButton(btn, keyCode) {
    if (!btn) return;
    let activeTouchId = null;
    btn.addEventListener('touchstart', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      if (activeTouchId === null && e.changedTouches.length > 0) {
        activeTouchId = e.changedTouches[0].identifier;
        btn.classList.add('is-pressed');
        this.game.input.setVirtualKey(keyCode, true);
        this.vibrate(8);
      }
    }, { passive: false });

    const release = (e) => {
      if (activeTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === activeTouchId) {
          activeTouchId = null;
          btn.classList.remove('is-pressed');
          this.game.input.setVirtualKey(keyCode, false);
          break;
        }
      }
    };
    btn.addEventListener('touchend', release, { passive: false });
    btn.addEventListener('touchcancel', release, { passive: false });
  }

  _bindHudShortcuts() {
    const weaponHud = document.getElementById('weapon-hud');
    if (weaponHud) {
      weaponHud.addEventListener('click', () => {
        if (!this.enabled || !this.game.isRunning || this.game.isPaused) return;
        this.game.input.addWheelDelta(1);
        this.vibrate(10);
      });
    }

    const radarFrame = document.querySelector('.radar-frame');
    if (radarFrame) {
      radarFrame.addEventListener('click', () => {
        if (!this.enabled || !this.game.isRunning || this.game.isPaused) return;
        this.game.mapRenderer?.toggleOverlay();
        this.vibrate(10);
      });
    }

    const actionPrompt = document.getElementById('action-prompt');
    if (actionPrompt) {
      actionPrompt.addEventListener('click', () => {
        if (!this.enabled || !this.game.isRunning || this.game.isPaused) return;
        const txt = actionPrompt.innerText || '';
        if (txt.includes('[E]') && !txt.includes('[F]')) {
          this.game.input.tapVirtualKey('KeyE');
        } else {
          this.game.input.tapVirtualKey('KeyF');
        }
        this.vibrate(10);
      });
    }
  }

  async _toggleFullscreen() {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        if (screen.orientation?.lock) {
          await screen.orientation.lock('landscape').catch(() => {});
        }
      } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be blocked on some iOS Safari views
    }
  }

  _bindOrientationOverlay() {
    const check = () => {
      const vw = window.visualViewport?.width || window.innerWidth;
      const vh = window.visualViewport?.height || window.innerHeight;
      const portrait = vh > vw;
      this.isPortrait = portrait;

      const shouldShow = (this.enabled || isTouchDevice()) && portrait && !this.dismissedPortrait;
      if (this.rotateOverlay) {
        this.rotateOverlay.style.display = shouldShow ? 'flex' : 'none';
      }

      if (!portrait) {
        this.dismissedPortrait = false;
        this.game.setOrientationPause?.(false);
      } else if ((this.enabled || isTouchDevice()) && !this.dismissedPortrait) {
        this.resetTouchState();
        this.game.setOrientationPause?.(true);
      }

      this.game.renderer?.onWindowResize();
      if (this.game.mapRenderer?.isOpen) {
        this.game.mapRenderer.drawOverlay();
      }
      setTimeout(() => {
        this.game.renderer?.onWindowResize();
        if (this.game.mapRenderer?.isOpen) {
          this.game.mapRenderer.drawOverlay();
        }
      }, 180);
    };

    this._checkOrientation = check;
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    screen.orientation?.addEventListener?.('change', check);

    if (this.rotateFullscreenBtn) {
      this.rotateFullscreenBtn.addEventListener('click', async () => {
        try {
          if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
            await document.documentElement.requestFullscreen();
          }
          if (screen.orientation?.lock) {
            await screen.orientation.lock('landscape');
          }
        } catch {
          if (this.rotateHint) {
            this.rotateHint.textContent = 'Browser blocked auto-rotate — please physically turn your phone sideways.';
          }
        }
        check();
      });
    }

    if (this.rotateDismissBtn) {
      this.rotateDismissBtn.addEventListener('click', () => {
        this.dismissedPortrait = true;
        if (this.rotateOverlay) this.rotateOverlay.style.display = 'none';
        this.game.setOrientationPause?.(false);
      });
    }

    check();
  }

  setPreference(pref, { skipSave = false } = {}) {
    if (pref !== 'auto' && pref !== 'on' && pref !== 'off') pref = 'auto';
    this.preference = pref;
    if (!skipSave) {
      try {
        localStorage.setItem(STORAGE_KEY_TOUCH_PREF, pref);
      } catch {
        // Ignore storage errors
      }
    }

    this.enabled = this._computeEnabled();
    document.body.classList.toggle('mobile-mode', this.enabled);
    this.game.input.setTouchMode(this.enabled);

    if (!this.enabled) {
      document.body.classList.remove('mobile-in-vehicle');
      this.resetTouchState();
    }

    const startSelect = document.getElementById('touch-controls-select');
    const pauseSelect = document.getElementById('pause-touch-select');
    if (startSelect && startSelect.value !== pref) startSelect.value = pref;
    if (pauseSelect && pauseSelect.value !== pref) pauseSelect.value = pref;

    this._cache.visible = null;
    this._checkOrientation?.();
    this.update();
  }

  resetTouchState() {
    this._lookTouchId = null;
    this._joyTouchId = null;
    this._steerTouchId = null;
    this._steerKey = null;
    this._fireTouchId = null;
    this.isAimToggled = false;
    this.isSprintToggled = false;
    this.isVehMoreOpen = false;

    this.joyBase?.classList.remove('active', 'is-sprinting');
    if (this.joyKnob) this.joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
    this.aimBtn?.classList.remove('active');
    this.sprintBtn?.classList.remove('active');
    this.vehMoreTray?.classList.remove('is-open');
    this.vehMoreBtn?.classList.remove('active');
    this.fireBtn?.classList.remove('is-pressed');
    this.steerLeftBtn?.classList.remove('is-pressed');
    this.steerRightBtn?.classList.remove('is-pressed');

    this.root?.querySelectorAll('.is-pressed').forEach((el) => el.classList.remove('is-pressed'));
    this.game.input.clearVirtualInputs();
  }

  update() {
    if (!this.root) return;
    const g = this.game;
    const shouldShow = Boolean(
      this.enabled &&
      g.isRunning &&
      !g.isPaused &&
      !g.isOrientationPaused &&
      !g.cutscene?.isPlaying &&
      !g.mapRenderer?.isOpen &&
      g.player?.isAlive
    );

    if (this._cache.visible !== shouldShow) {
      this._cache.visible = shouldShow;
      this.root.style.display = shouldShow ? 'block' : 'none';
      if (this.lookZone) this.lookZone.style.display = shouldShow ? 'block' : 'none';
      if (!shouldShow) {
        document.body.classList.remove('mobile-in-vehicle');
        this.resetTouchState();
      }
    }

    if (!shouldShow) return;

    const inVehicle = Boolean(g.player.inVehicle && g.player.currentVehicle);
    const isTrain = Boolean(inVehicle && g.player.currentVehicle.isTrain);
    const mode = inVehicle ? (isTrain ? 'train' : 'vehicle') : 'foot';

    if (this._cache.mode !== mode) {
      this._cache.mode = mode;
      document.body.classList.toggle('mobile-in-vehicle', mode !== 'foot');
      if (this.footControlsEl) this.footControlsEl.style.display = mode === 'foot' ? 'block' : 'none';
      if (this.vehicleControlsEl) this.vehicleControlsEl.style.display = mode === 'foot' ? 'none' : 'block';
      if (this.steerPadEl) this.steerPadEl.style.display = mode === 'vehicle' ? 'flex' : 'none';
      if (this.radioBtn) this.radioBtn.style.display = mode === 'vehicle' ? 'flex' : 'none';
      if (mode !== 'foot' && this.isAimToggled) {
        this.isAimToggled = false;
        this.aimBtn?.classList.remove('active');
        g.input.setVirtualMouseButton(2, false);
      }
      this.resetTouchState();
    }

    // Multiplayer chat button visibility
    const showChat = g.gameMode === 'multiplayer';
    if (this._cache.showChat !== showChat) {
      this._cache.showChat = showChat;
      if (this.chatBtn) this.chatBtn.style.display = showChat ? 'flex' : 'none';
    }

    // On-foot contextual pills & reload visibility
    let showEnter = false;
    let enterText = '🚗 ENTER';
    let showReload = false;
    let showInteract = false;
    let showKiss = false;

    if (mode === 'foot') {
      const canTrain = g.train?.canEnterLocomotive?.(g.player.position);
      const nearestCar = !canTrain ? g.findClosestEnterableVehicle?.(4.8) : null;
      if (canTrain) {
        showEnter = true;
        enterText = '🚂 HIJACK';
      } else if (nearestCar) {
        showEnter = true;
        enterText = nearestCar.driver ? '🚗 HIJACK' : '🚗 ENTER';
      }

      const curWep = g.weapons?.getCurrentWeapon?.();
      showReload = Boolean(curWep && curWep.magSize !== Infinity);

      const promptEl = document.getElementById('action-prompt');
      const promptVisible = promptEl && promptEl.style.display !== 'none';
      const promptStr = promptVisible ? (promptEl.innerText || '') : '';
      const romState = g.romance?.state;
      showInteract = Boolean(promptStr.includes('[E]') || (romState && romState !== 'IDLE'));
      showKiss = Boolean(promptStr.includes('[Q]') || romState === 'FLIRTING' || romState === 'GREETED');
    }

    if (this._cache.showEnter !== showEnter || this._cache.enterText !== enterText) {
      this._cache.showEnter = showEnter;
      this._cache.enterText = enterText;
      if (this.enterBtn) {
        this.enterBtn.style.display = showEnter ? 'inline-flex' : 'none';
        if (showEnter) this.enterBtn.textContent = enterText;
      }
    }

    if (this._cache.showReload !== showReload) {
      this._cache.showReload = showReload;
      if (this.reloadBtn) this.reloadBtn.style.display = showReload ? 'flex' : 'none';
    }

    if (this._cache.showInteract !== showInteract) {
      this._cache.showInteract = showInteract;
      if (this.interactBtn) this.interactBtn.style.display = showInteract ? 'inline-flex' : 'none';
    }

    if (this._cache.showKiss !== showKiss) {
      this._cache.showKiss = showKiss;
      if (this.kissBtn) this.kissBtn.style.display = showKiss ? 'inline-flex' : 'none';
    }
  }
}
