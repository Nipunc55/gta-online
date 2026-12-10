/**
 * SaveManager.js
 * Persistent user progress manager using browser localStorage.
 * Handles player wallet (cash/money), completed story & side missions,
 * current mission index, auto-saving on events, and manual save/reset actions.
 */

const STORAGE_KEY = 'vice_city_save_v1';
const DEFAULT_CASH = 2500;

export class SaveManager {
  constructor(game) {
    this.game = game;
    this.storageKey = STORAGE_KEY;
    this.debounceTimer = null;
    this.indicatorTimer = null;
    this.saveIndicatorEl = null;

    // In-memory state defaults
    this.state = {
      version: 1,
      money: DEFAULT_CASH,
      completedMissions: [], // Array of mission IDs (e.g. 'mission_1_fresh_out')
      currentMissionIndex: 0,
      flyingStat: 0,
      flightSchoolMedal: null,
      totalKisses: 0,
      islaPerdidaDiscovered: false,
      economy: null,
      lastSaved: null
    };

    this.hasExistingSave = false;
    this.load();
    this.buildIndicatorUI();
    this.bindEvents();
  }

  /**
   * Safe check for localStorage availability (handles private browsing / quotas).
   */
  isStorageAvailable() {
    try {
      const testKey = '__vc_test__';
      window.localStorage.setItem(testKey, testKey);
      window.localStorage.removeItem(testKey);
      return true;
    } catch (_err) {
      return false;
    }
  }

  /**
   * Load saved user progress from localStorage.
   */
  load() {
    if (!this.isStorageAvailable()) {
      console.warn('[SaveManager] localStorage is unavailable. Progress will not persist across reloads.');
      return this.state;
    }

    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this.state.money = typeof parsed.money === 'number' && !isNaN(parsed.money)
            ? Math.max(0, Math.round(parsed.money))
            : DEFAULT_CASH;

          this.state.completedMissions = Array.isArray(parsed.completedMissions)
            ? parsed.completedMissions.filter(id => typeof id === 'string')
            : [];

          this.state.currentMissionIndex = typeof parsed.currentMissionIndex === 'number' && !isNaN(parsed.currentMissionIndex)
            ? Math.max(0, parsed.currentMissionIndex)
            : 0;

          this.state.flyingStat = typeof parsed.flyingStat === 'number' && !isNaN(parsed.flyingStat)
            ? Math.max(0, Math.min(100, Math.round(parsed.flyingStat)))
            : 0;

          this.state.flightSchoolMedal = ['BRONZE', 'SILVER', 'GOLD'].includes(parsed.flightSchoolMedal)
            ? parsed.flightSchoolMedal
            : null;

          this.state.totalKisses = typeof parsed.totalKisses === 'number' && !isNaN(parsed.totalKisses)
            ? Math.max(0, Math.round(parsed.totalKisses))
            : 0;

          this.state.islaPerdidaDiscovered = Boolean(parsed.islaPerdidaDiscovered);

          this.state.economy = parsed.economy && typeof parsed.economy === 'object'
            ? parsed.economy
            : null;

          this.state.lastSaved = parsed.lastSaved || null;
          this.hasExistingSave = true;

          console.log(`[SaveManager] Loaded save: $${this.state.money.toLocaleString()} | Completed: [${this.state.completedMissions.join(', ')}] | Mission Index: ${this.state.currentMissionIndex}`);
        }
      }
    } catch (err) {
      console.error('[SaveManager] Error loading save data from localStorage:', err);
    }

    return this.state;
  }

  /**
   * Check whether a valid save exists with non-default progress or explicitly saved.
   */
  hasSave() {
    return this.hasExistingSave;
  }

  /**
   * Returns current saved money.
   */
  getMoney() {
    return this.state.money;
  }

  /**
   * Returns list of completed mission IDs.
   */
  getCompletedMissions() {
    return [...this.state.completedMissions];
  }

  /**
   * Check if a specific mission ID was completed.
   */
  isMissionCompleted(id) {
    return this.state.completedMissions.includes(id);
  }

  /**
   * Get the saved story mission index.
   */
  getCurrentMissionIndex() {
    return this.state.currentMissionIndex;
  }

  hasDiscoveredIslaPerdida() {
    return Boolean(this.state.islaPerdidaDiscovered);
  }

  markIslaPerdidaDiscovered() {
    if (this.state.islaPerdidaDiscovered) return;
    this.state.islaPerdidaDiscovered = true;
    this.save(false);
  }

  /**
   * Debounced save to prevent thrashing localStorage during continuous cash pickups.
   */
  save(showBadge = true) {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.saveImmediate(showBadge);
    }, 400);
  }

  /**
   * Immediate synchronous write to localStorage.
   */
  saveImmediate(showBadge = true) {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (!this.isStorageAvailable()) return false;

    // Sync state with current live game state
    if (this.game && this.game.player) {
      this.state.money = Math.max(0, Math.round(this.game.player.cash));
      this.state.flyingStat = Math.max(0, Math.min(100, Math.round(this.game.player.flyingStat || 0)));
      this.state.flightSchoolMedal = this.game.player.flightSchoolMedal || null;
    }
    if (this.game && this.game.missions) {
      this.state.currentMissionIndex = typeof this.game.missions.getSaveMissionIndex === 'function'
        ? this.game.missions.getSaveMissionIndex()
        : (this.game.missions.currentMissionIndex || 0);
    }
    if (this.game && this.game.economy) {
      this.state.economy = this.game.economy.serialize();
    }
    this.state.lastSaved = Date.now();
    this.hasExistingSave = true;

    try {
      const serialized = JSON.stringify(this.state);
      window.localStorage.setItem(this.storageKey, serialized);
      if (showBadge) {
        this.showSaveIndicator('GAME SAVED');
      }
      if (this.game && this.game.events) {
        this.game.events.emit('save:saved', { state: { ...this.state } });
      }
      return true;
    } catch (err) {
      console.error('[SaveManager] Failed to write save to localStorage:', err);
      return false;
    }
  }

  /**
   * Mark a mission as completed and persist immediately.
   */
  markMissionCompleted(missionId, nextMissionIndex = null) {
    if (!this.state.completedMissions.includes(missionId)) {
      this.state.completedMissions.push(missionId);
    }
    if (typeof nextMissionIndex === 'number') {
      this.state.currentMissionIndex = nextMissionIndex;
    }
    this.saveImmediate(true);
  }

  /**
   * Clear user progress from localStorage and revert to default.
   */
  reset() {
    this.state = {
      version: 1,
      money: DEFAULT_CASH,
      completedMissions: [],
      currentMissionIndex: 0,
      flyingStat: 0,
      flightSchoolMedal: null,
      totalKisses: 0,
      islaPerdidaDiscovered: false,
      economy: null,
      lastSaved: null
    };
    this.hasExistingSave = false;

    if (this.isStorageAvailable()) {
      try {
        window.localStorage.removeItem(this.storageKey);
      } catch (err) {
        console.error('[SaveManager] Error clearing localStorage:', err);
      }
    }

    if (this.game && this.game.player) {
      this.game.player.setCash(DEFAULT_CASH);
      this.game.player.flyingStat = 0;
      this.game.player.flightSchoolMedal = null;
    }

    if (this.game && this.game.missions) {
      this.game.missions.resetProgress();
    }

    if (this.game && this.game.economy) {
      this.game.economy.reset();
    }
    if (this.game?.cartelSystem) {
      this.game.cartelSystem.introCutscenePlayed = false;
    }

    this.showSaveIndicator('PROGRESS RESET');
    if (this.game && this.game.events) {
      this.game.events.emit('save:reset');
    }
  }

  /**
   * Auto-save event bindings (player cash change, mission completion, window unload).
   */
  bindEvents() {
    // Listen for cash & flying stat changes on EventBus
    this.game.events.on('player:cash_changed', ({ cash }) => {
      this.state.money = Math.max(0, Math.round(cash));
      this.save(false); // Debounced save without popping badge for every coin
    });

    this.game.events.on('player:flying_stat_changed', ({ flyingStat }) => {
      this.state.flyingStat = Math.max(0, Math.min(100, Math.round(flyingStat)));
      this.save(false);
    });

    this.game.events.on('economy:changed', () => {
      if (this.game && this.game.economy) {
        this.state.economy = this.game.economy.serialize();
      }
      this.save(false);
    });

    // Listen for mission completions (only when MissionManager isn't already coordinating the next index)
    this.game.events.on('mission:completed', ({ id }) => {
      if (id && !this.game.missions) {
        this.markMissionCompleted(id);
      }
    });

    // Immediate flush on tab close / reload / visibility loss
    window.addEventListener('beforeunload', () => {
      this.saveImmediate(false);
    });
    window.addEventListener('pagehide', () => {
      this.saveImmediate(false);
    });
  }

  /**
   * Creates the subtle GTA HUD auto-save indicator badge.
   */
  buildIndicatorUI() {
    if (typeof document === 'undefined' || !document.getElementById) return;
    let indicator = document.getElementById('save-indicator');
    if (!indicator && document.createElement) {
      indicator = document.createElement('div');
      indicator.id = 'save-indicator';
      indicator.className = 'save-indicator save-indicator-hidden';
      indicator.innerHTML = `
        <span class="save-icon">💾</span>
        <span class="save-label" id="save-indicator-text">GAME SAVED</span>
      `;
      const hud = document.getElementById('hud-overlay') || document.body;
      hud.appendChild(indicator);
    }
    this.saveIndicatorEl = indicator;
  }

  /**
   * Flashes the auto-save indicator badge on screen.
   */
  showSaveIndicator(text = 'GAME SAVED') {
    if (!this.saveIndicatorEl) return;
    const label = document.getElementById('save-indicator-text');
    if (label) label.innerText = text;

    this.saveIndicatorEl.classList.remove('save-indicator-hidden');
    this.saveIndicatorEl.classList.add('save-indicator-visible');

    if (this.indicatorTimer) clearTimeout(this.indicatorTimer);
    this.indicatorTimer = setTimeout(() => {
      if (this.saveIndicatorEl) {
        this.saveIndicatorEl.classList.remove('save-indicator-visible');
        this.saveIndicatorEl.classList.add('save-indicator-hidden');
      }
    }, 2200);
  }
}
