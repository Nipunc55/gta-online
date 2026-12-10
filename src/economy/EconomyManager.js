import { BusinessSystem } from './BusinessSystem.js';
import { GovernmentSystem } from './GovernmentSystem.js';
import { StockMarket } from './StockMarket.js';

/**
 * EconomyManager.js
 * Master macroeconomic coordinator managing:
 * - Street Wallet (player.cash - liquid/dirty cash) vs Maze Bank Account (bankBalance - safe/clean)
 * - Automatic Dirty Cash Laundering through owned licensed businesses
 * - 45-second Business Cycle Tick (Passive Revenue, Taxes, Stock Market, Economic States)
 * - 3D World Property & Businessman Extortion interaction hooks
 */

const CYCLE_DURATION_SEC = 45;

export class EconomyManager {
  constructor(game) {
    this.game = game;
    this.player = game.player;
    this.events = game.events;

    this.bankBalance = 5000; // Starting Maze Bank clean reserve
    this.cycleTimer = CYCLE_DURATION_SEC;
    this.cycleDuration = CYCLE_DURATION_SEC;
    this.dayNumber = 1;
    this.lastCycleSummary = null;

    this.businesses = new BusinessSystem(game.scene, game.layout, game.events);
    this.government = new GovernmentSystem(game);
    this.stocks = new StockMarket(game.events);

    this.bindEvents();
  }

  bindEvents() {
    if (!this.events) return;
    this.events.on('player:wasted', () => {
      const fee = this.government.onPlayerWasted(this.player);
      if (fee > 0 && this.game?.hud) {
        this.game.hud.showToast(`PILLBOX HOSPITAL BILL: -$${fee.toLocaleString()} (STREET CASH)`);
      }
      this.emitChanged();
    });
  }

  emitChanged() {
    if (this.events) {
      this.events.emit('economy:changed', {
        bankBalance: this.bankBalance,
        cash: this.player.cash
      });
    }
  }

  getTotalLiquidFunds() {
    return (this.player?.cash || 0) + this.bankBalance;
  }

  getNetWorth() {
    const propVal = this.businesses.businesses.reduce((s, b) => s + (b.owned ? b.price : 0), 0);
    const safeVal = this.businesses.getTotalSafeBalance();
    const stockVal = this.stocks.getPortfolioValue();
    return this.getTotalLiquidFunds() + propVal + safeVal + stockVal;
  }

  addBankBalance(amount) {
    this.bankBalance = Math.max(0, Math.round(this.bankBalance + amount));
    this.emitChanged();
  }

  /**
   * Spends from Maze Bank first, then tops up from Street Wallet if needed.
   */
  spendFromAny(amount) {
    const cost = Math.max(0, Math.round(amount));
    if (this.getTotalLiquidFunds() < cost) return false;
    if (this.bankBalance >= cost) {
      this.bankBalance -= cost;
    } else {
      const rem = cost - this.bankBalance;
      this.bankBalance = 0;
      this.player.addCash(-rem);
    }
    this.emitChanged();
    return true;
  }

  /**
   * Deposit Street Wallet cash into Maze Bank.
   * Large deposits without enough laundering fronts slightly raise IRS suspicion.
   */
  deposit(amount) {
    const amt = Math.min(Math.max(0, Math.round(amount)), this.player.cash);
    if (amt <= 0) return { ok: false, reason: 'No street cash to deposit' };
    this.player.addCash(-amt);
    this.bankBalance += amt;

    const launderCap = Math.max(2000, this.businesses.getTotalLaunderCapacity());
    if (amt > launderCap) {
      this.government.addSuspicion(Math.min(25, Math.round((amt - launderCap) / 400)));
    }
    this.emitChanged();
    return { ok: true, amount: amt };
  }

  withdraw(amount) {
    const amt = Math.min(Math.max(0, Math.round(amount)), this.bankBalance);
    if (amt <= 0) return { ok: false, reason: 'No Maze Bank funds to withdraw' };
    this.bankBalance -= amt;
    this.player.addCash(amt);
    this.emitChanged();
    return { ok: true, amount: amt };
  }

  update(dt) {
    this.businesses.update(dt);
    this.government.update(dt);

    this.cycleTimer -= dt;
    if (this.cycleTimer <= 0) {
      this.cycleTimer = this.cycleDuration;
      this.runBusinessCycle(false);
    }
  }

  runBusinessCycle(isManual = false) {
    this.dayNumber++;
    const wantedLevel = this.game?.police?.wantedLevel || 0;
    const ownedCount = this.businesses.getOwnedBusinesses().length;

    // 1. Government macro tick
    this.government.tickCycle(wantedLevel, ownedCount);
    const govState = this.government.getState();
    const taxRate = this.government.getEffectiveTaxRate();

    // 2. Business revenue & taxes
    const bizRes = this.businesses.tickCycle(govState.revenueMultiplier, taxRate, wantedLevel);
    if (bizRes.taxPaid > 0) {
      this.government.collectTax(bizRes.taxPaid, 'Corporate Tax');
    }

    // 3. Automatic Dirty Cash Laundering via licensed fronts
    let laundered = 0;
    const cap = this.businesses.getTotalLaunderCapacity();
    if (cap > 0 && this.player.cash > 500) {
      laundered = Math.min(cap, this.player.cash - 500);
      if (laundered > 0) {
        this.player.addCash(-laundered);
        this.bankBalance += laundered;
      }
    }

    // 4. BAWSAQ Stock Market tick
    this.stocks.tickCycle(govState.id, wantedLevel);

    this.lastCycleSummary = {
      day: this.dayNumber,
      grossRevenue: bizRes.grossRevenue,
      taxPaid: bizRes.taxPaid,
      laundered,
      raid: bizRes.raidTriggered
    };

    if (this.game?.hud) {
      if (bizRes.raidTriggered) {
        this.game.hud.showToast(
          `LSPD TAX RAID AT ${bizRes.raidTriggered.business.toUpperCase()}! -$${bizRes.raidTriggered.seized.toLocaleString()} SEIZED`,
          4200
        );
      } else if (bizRes.grossRevenue > 0 || isManual) {
        const net = bizRes.grossRevenue - bizRes.taxPaid;
        this.game.hud.showToast(
          `DAY ${this.dayNumber} PAYOUT: +$${net.toLocaleString()} IN SAFES • TAX -$${bizRes.taxPaid.toLocaleString()}`,
          3400
        );
      }
    }

    if (this.events) {
      this.events.emit('economy:dayTick', this.lastCycleSummary);
    }
    this.emitChanged();
    return this.lastCycleSummary;
  }

  /**
   * Called from main.js updateInteractiveZonesAndPrompts() when on foot.
   * Returns true if an economy prompt/action was handled this frame.
   */
  handleWorldInteraction(player, input, hud, audio) {
    if (!player || player.inVehicle) return false;

    // 1. Check nearby Businessman for Street Briefcase Extortion
    const exec = this.game?.pedestrians?.getNearbyExtortableBusinessman(player.position, 4.4);
    if (exec) {
      hud.showActionPrompt('PRESS [E] TO EXTORT BUSINESSMAN BRIEFCASE ($450–$1,600)');
      if (input.wasKeyJustPressed('KeyE')) {
        this.game.pedestrians.extortBusinessman(exec, player, this.game.police, hud);
        this.emitChanged();
      }
      return true;
    }

    // 2. Check nearby Purchasable / Owned Business Marker
    const biz = this.businesses.getNearbyBusiness(player.position, 4.8);
    if (biz) {
      if (!biz.owned) {
        const totalCost = biz.price + biz.licenseFee;
        hud.showActionPrompt(
          `${biz.name.toUpperCase()} • [E] BUY LICENSED ($${totalCost.toLocaleString()}) • [B] EMPIRE MENU`
        );
        if (input.wasKeyJustPressed('KeyE')) {
          const res = this.businesses.purchase(biz.id, true, this);
          if (res.ok) {
            audio?.play?.('pickup', 1.0);
            hud.showToast(`PURCHASED ${biz.name.toUpperCase()}! PASSIVE INCOME ACTIVE`);
          } else {
            hud.showToast(`CANNOT BUY: ${res.reason}`);
          }
        }
      } else if (biz.safeBalance > 0) {
        hud.showActionPrompt(
          `${biz.name.toUpperCase()} • [E] COLLECT SAFE ($${biz.safeBalance.toLocaleString()}) • SUPPLIES ${biz.supplies}%`
        );
        if (input.wasKeyJustPressed('KeyE')) {
          const amt = this.businesses.collectSafe(biz.id, this);
          audio?.play?.('pickup', 1.0);
          hud.showToast(`COLLECTED $${amt.toLocaleString()} FROM ${biz.name.toUpperCase()}`);
        }
      } else {
        hud.showActionPrompt(
          `${biz.name.toUpperCase()} (OWNED) • SUPPLIES ${biz.supplies}% • PRESS [B] TO MANAGE`
        );
      }
      return true;
    }

    return false;
  }

  serialize() {
    return {
      bankBalance: this.bankBalance,
      dayNumber: this.dayNumber,
      businesses: this.businesses.serialize(),
      government: this.government.serialize(),
      stocks: this.stocks.serialize()
    };
  }

  deserialize(data) {
    if (!data || typeof data !== 'object') return;
    if (typeof data.bankBalance === 'number' && !isNaN(data.bankBalance)) {
      this.bankBalance = Math.max(0, Math.round(data.bankBalance));
    }
    if (typeof data.dayNumber === 'number' && data.dayNumber >= 1) {
      this.dayNumber = Math.floor(data.dayNumber);
    }
    if (data.businesses) this.businesses.deserialize(data.businesses);
    if (data.government) this.government.deserialize(data.government);
    if (data.stocks) this.stocks.deserialize(data.stocks);
  }

  reset() {
    this.bankBalance = 5000;
    this.dayNumber = 1;
    this.cycleTimer = this.cycleDuration;
    this.businesses.deserialize([]);
    this.government.deserialize({
      cityTreasury: 250000,
      stateKey: 'NORMAL',
      irsSuspicion: 0,
      taxBreakCycles: 0,
      totalTaxesPaid: 0,
      cycleCount: 0
    });
    this.stocks.deserialize(
      this.stocks.stocks.map((s) => ({
        ticker: s.ticker,
        price: s.basePrice,
        prevPrice: s.basePrice,
        shares: 0,
        avgCost: 0
      }))
    );
    this.emitChanged();
  }
}
