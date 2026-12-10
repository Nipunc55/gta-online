/**
 * GovernmentSystem.js
 * Simulates City Hall, City Treasury, Dynamic Economic Cycles (Boom / Normal / Recession / Martial Law),
 * Corporate Taxation, IRS Suspicion, and Political Bribe / Lobbying mechanics.
 */

export const ECON_STATES = {
  BOOM: {
    id: 'BOOM',
    label: 'ECONOMIC BOOM',
    color: '#22c55e',
    revenueMultiplier: 1.30,
    baseTaxRate: 0.08,
    desc: '+30% Business Revenue • High Retail Traffic'
  },
  NORMAL: {
    id: 'NORMAL',
    label: 'STABLE MARKET',
    color: '#38bdf8',
    revenueMultiplier: 1.00,
    baseTaxRate: 0.08,
    desc: 'Standard Tax Rate (8%) • Balanced Growth'
  },
  RECESSION: {
    id: 'RECESSION',
    label: 'RECESSION',
    color: '#f59e0b',
    revenueMultiplier: 0.78,
    baseTaxRate: 0.06,
    desc: '-22% Business Income • Lower 6% Tax Rate'
  },
  MARTIAL_LAW: {
    id: 'MARTIAL_LAW',
    label: 'MARTIAL LAW',
    color: '#ef4444',
    revenueMultiplier: 0.65,
    baseTaxRate: 0.14,
    desc: '14% Emergency Tax • Aggressive LSPD Crackdown'
  }
};

export class GovernmentSystem {
  constructor(game) {
    this.game = game;
    this.cityTreasury = 250000;
    this.stateKey = 'NORMAL';
    this.irsSuspicion = 0; // 0..100
    this.taxBreakCycles = 0; // Remaining cycles with 50% tax discount from Tax Assessor bribe
    this.blindEyeTimer = 0;  // Seconds remaining of Police Commissioner "Blind Eye" immunity
    this.totalTaxesPaid = 0;
    this.cycleCount = 0;
    this.lastEventNote = 'City Hall operating normally.';
  }

  getState() {
    return ECON_STATES[this.stateKey] || ECON_STATES.NORMAL;
  }

  getEffectiveTaxRate() {
    const base = this.getState().baseTaxRate;
    return this.taxBreakCycles > 0 ? base * 0.5 : base;
  }

  collectTax(amount, reason = 'Tax') {
    const clean = Math.max(0, Math.round(amount));
    if (clean <= 0) return;
    this.cityTreasury += clean;
    this.totalTaxesPaid += clean;
    this.lastEventNote = `City Hall collected $${clean.toLocaleString()} (${reason}).`;
  }

  addSuspicion(delta) {
    this.irsSuspicion = Math.max(0, Math.min(100, this.irsSuspicion + delta));
  }

  update(dt) {
    if (this.blindEyeTimer > 0) {
      this.blindEyeTimer = Math.max(0, this.blindEyeTimer - dt);
      // Keep wanted level suppressed while Police Commissioner is bribed
      if (this.game?.police && this.game.police.wantedLevel > 0) {
        this.game.police.clearWanted();
      }
    }
  }

  tickCycle(wantedLevel = 0, ownedCount = 0) {
    this.cycleCount++;
    if (this.taxBreakCycles > 0) this.taxBreakCycles--;

    // Slowly decay IRS suspicion if player is clean
    if (wantedLevel === 0) {
      this.irsSuspicion = Math.max(0, this.irsSuspicion - 6);
    } else {
      this.irsSuspicion = Math.min(100, this.irsSuspicion + wantedLevel * 4);
    }

    // Economic state transitions
    if (wantedLevel >= 4) {
      this.stateKey = 'MARTIAL_LAW';
      this.lastEventNote = 'Mayor declared MARTIAL LAW due to extreme street violence!';
    } else if (this.cycleCount % 3 === 0) {
      const r = Math.random();
      if (ownedCount >= 2 && r < 0.45) {
        this.stateKey = 'BOOM';
        this.lastEventNote = 'Local business investments sparked an ECONOMIC BOOM (+30% revenue)!';
      } else if (r < 0.78) {
        this.stateKey = 'NORMAL';
        this.lastEventNote = 'Vice City economy stabilized at normal growth.';
      } else {
        this.stateKey = 'RECESSION';
        this.lastEventNote = 'Market dip: Vice City entered a short RECESSION.';
      }
    }
  }

  /**
   * Corruption Action 1: Bribe LSPD Police Commissioner ($5,000)
   */
  bribePoliceCommissioner(economy) {
    const cost = 5000;
    if (!economy.spendFromAny(cost)) {
      return { ok: false, reason: 'Need $5,000' };
    }
    this.blindEyeTimer = 180; // 3 minutes of police immunity
    if (this.game?.police) {
      this.game.police.clearWanted();
    }
    this.cityTreasury += Math.round(cost * 0.4);
    this.lastEventNote = 'LSPD Commissioner bribed: 3 min Police Blind-Eye active.';
    return { ok: true, duration: 180 };
  }

  /**
   * Corruption Action 2: Bribe City Hall Tax Assessor ($8,000)
   */
  bribeTaxAssessor(economy) {
    const cost = 8000;
    if (!economy.spendFromAny(cost)) {
      return { ok: false, reason: 'Need $8,000' };
    }
    this.taxBreakCycles = 3;
    this.irsSuspicion = 0;
    this.lastEventNote = 'Tax Assessor bribed: 50% tax cut for 3 cycles & IRS heat cleared.';
    return { ok: true, cycles: 3 };
  }

  /**
   * Corruption Action 3: Lobby Ocean Bay Bridge Permit ($12,000)
   */
  lobbyBridgePermit(economy) {
    const cost = 12000;
    if (!economy.spendFromAny(cost)) {
      return { ok: false, reason: 'Need $12,000' };
    }
    if (this.game?.bridge && typeof this.game.bridge.unlock === 'function') {
      this.game.bridge.unlock();
    }
    if (this.stateKey === 'MARTIAL_LAW') {
      this.stateKey = 'NORMAL';
    }
    this.cityTreasury += cost;
    this.lastEventNote = 'Mayor signed Emergency Bridge Transit Permit (Ocean Bay Bridge Open).';
    return { ok: true };
  }

  /**
   * Called on player:wasted — Pillbox Hospital / LSPD confiscates 10% of unbanked Street Wallet cash.
   * Maze Bank funds remain 100% protected.
   */
  onPlayerWasted(player) {
    if (!player || player.cash <= 0) return 0;
    const fee = Math.min(5000, Math.round(player.cash * 0.10));
    if (fee > 0) {
      player.addCash(-fee);
      this.collectTax(fee, 'Hospital & Bail Fee');
    }
    return fee;
  }

  serialize() {
    return {
      cityTreasury: this.cityTreasury,
      stateKey: this.stateKey,
      irsSuspicion: this.irsSuspicion,
      taxBreakCycles: this.taxBreakCycles,
      totalTaxesPaid: this.totalTaxesPaid,
      cycleCount: this.cycleCount
    };
  }

  deserialize(data) {
    if (!data || typeof data !== 'object') return;
    if (typeof data.cityTreasury === 'number') this.cityTreasury = data.cityTreasury;
    if (data.stateKey && ECON_STATES[data.stateKey]) this.stateKey = data.stateKey;
    if (typeof data.irsSuspicion === 'number') this.irsSuspicion = data.irsSuspicion;
    if (typeof data.taxBreakCycles === 'number') this.taxBreakCycles = data.taxBreakCycles;
    if (typeof data.totalTaxesPaid === 'number') this.totalTaxesPaid = data.totalTaxesPaid;
    if (typeof data.cycleCount === 'number') this.cycleCount = data.cycleCount;
  }
}
