/**
 * EconomyModal.js
 * Press [B] in-game to open the VICE EMPIRE OS dashboard:
 * - Tab 1: MAZE BANK (Wallet vs Bank, Deposit/Withdraw, Laundering, Net Worth)
 * - Tab 2: BUSINESSES (Buy Licensed/Unlicensed, Resupply, Collect Safes)
 * - Tab 3: CITY HALL & GOV (Economic State, Treasury, Tax Rate, IRS Heat & Bribes)
 * - Tab 4: BAWSAQ STOCKS (Live 5-ticker exchange with SVG sparklines & trading)
 */

export class EconomyModal {
  constructor(game) {
    this.game = game;
    this.isOpen = false;
    this.activeTab = 'bank'; // 'bank' | 'businesses' | 'gov' | 'stocks'
    this.rootEl = null;
    this.statusEl = null;
    this.bodyEl = null;

    this.injectStyles();
    this.buildDOM();
  }

  injectStyles() {
    if (document.getElementById('economy-modal-styles')) return;
    const style = document.createElement('style');
    style.id = 'economy-modal-styles';
    style.textContent = `
      #economy-modal {
        position: fixed;
        inset: 0;
        background: rgba(5, 10, 20, 0.78);
        backdrop-filter: blur(10px);
        z-index: 2600;
        display: none;
        align-items: center;
        justify-content: center;
        font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
        color: #f1f5f9;
      }
      #economy-modal.open { display: flex; }
      .econ-shell {
        width: min(980px, 94vw);
        max-height: 86vh;
        background: linear-gradient(155deg, #0d1626 0%, #090f1a 100%);
        border: 1px solid rgba(56, 189, 248, 0.35);
        border-radius: 14px;
        box-shadow: 0 24px 70px rgba(0, 0, 0, 0.72), 0 0 28px rgba(56, 189, 248, 0.14);
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .econ-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 20px;
        background: rgba(15, 23, 42, 0.9);
        border-bottom: 1px solid rgba(148, 163, 184, 0.18);
      }
      .econ-title {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 17px;
        font-weight: 800;
        letter-spacing: 1.4px;
        color: #38bdf8;
      }
      .econ-header-stats {
        display: flex;
        align-items: center;
        gap: 16px;
        font-size: 13px;
        font-weight: 700;
      }
      .econ-pill {
        padding: 5px 11px;
        border-radius: 999px;
        background: rgba(30, 41, 59, 0.9);
        border: 1px solid rgba(148, 163, 184, 0.25);
      }
      .econ-pill.cash { color: #4ade80; border-color: rgba(74, 222, 128, 0.35); }
      .econ-pill.bank { color: #38bdf8; border-color: rgba(56, 189, 248, 0.35); }
      .econ-close {
        background: rgba(239, 68, 68, 0.18);
        color: #fca5a5;
        border: 1px solid rgba(239, 68, 68, 0.4);
        border-radius: 8px;
        padding: 6px 12px;
        cursor: pointer;
        font-weight: 700;
        font-size: 12px;
      }
      .econ-close:hover { background: rgba(239, 68, 68, 0.35); }
      .econ-tabs {
        display: flex;
        gap: 6px;
        padding: 10px 20px;
        background: rgba(15, 23, 42, 0.55);
        border-bottom: 1px solid rgba(148, 163, 184, 0.14);
      }
      .econ-tab {
        padding: 8px 16px;
        border-radius: 8px;
        border: 1px solid transparent;
        background: transparent;
        color: #94a3b8;
        font-weight: 700;
        font-size: 12px;
        letter-spacing: 0.8px;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .econ-tab:hover { color: #f8fafc; background: rgba(51, 65, 85, 0.45); }
      .econ-tab.active {
        background: rgba(56, 189, 248, 0.16);
        color: #38bdf8;
        border-color: rgba(56, 189, 248, 0.45);
      }
      .econ-body {
        padding: 18px 20px;
        overflow-y: auto;
        flex: 1;
      }
      .econ-grid-2 {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
        gap: 14px;
      }
      .econ-card {
        background: rgba(15, 23, 42, 0.72);
        border: 1px solid rgba(148, 163, 184, 0.18);
        border-radius: 10px;
        padding: 14px 16px;
      }
      .econ-card h3 {
        margin: 0 0 8px 0;
        font-size: 14px;
        letter-spacing: 0.6px;
        color: #e2e8f0;
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .econ-sub {
        font-size: 12px;
        color: #94a3b8;
        margin-bottom: 10px;
      }
      .econ-big-num {
        font-size: 26px;
        font-weight: 800;
        margin: 4px 0 10px 0;
      }
      .econ-btn-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 10px;
      }
      .econ-btn {
        padding: 7px 12px;
        border-radius: 7px;
        border: 1px solid rgba(148, 163, 184, 0.28);
        background: rgba(30, 41, 59, 0.9);
        color: #f8fafc;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        transition: transform 0.1s ease, background 0.15s ease;
      }
      .econ-btn:hover { background: rgba(51, 65, 85, 0.95); transform: translateY(-1px); }
      .econ-btn.primary { background: #0284c7; border-color: #38bdf8; }
      .econ-btn.primary:hover { background: #0369a1; }
      .econ-btn.green { background: #15803d; border-color: #4ade80; }
      .econ-btn.green:hover { background: #166534; }
      .econ-btn.amber { background: #b45309; border-color: #fbbf24; }
      .econ-btn.amber:hover { background: #92400e; }
      .econ-btn.red { background: #b91c1c; border-color: #f87171; }
      .econ-btn.red:hover { background: #991b1b; }
      .econ-badge {
        font-size: 10px;
        font-weight: 800;
        padding: 3px 7px;
        border-radius: 5px;
        letter-spacing: 0.6px;
      }
      .econ-bar-track {
        width: 100%;
        height: 7px;
        background: rgba(51, 65, 85, 0.8);
        border-radius: 99px;
        overflow: hidden;
        margin: 6px 0;
      }
      .econ-bar-fill {
        height: 100%;
        border-radius: 99px;
        transition: width 0.25s ease;
      }
      .econ-status {
        padding: 8px 20px;
        font-size: 12px;
        font-weight: 600;
        color: #cbd5e1;
        background: rgba(15, 23, 42, 0.88);
        border-top: 1px solid rgba(148, 163, 184, 0.15);
        display: flex;
        justify-content: space-between;
      }
      .stock-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 13px;
      }
      .stock-table th, .stock-table td {
        padding: 10px 8px;
        text-align: left;
        border-bottom: 1px solid rgba(148, 163, 184, 0.14);
      }
      .stock-table th {
        color: #94a3b8;
        font-size: 11px;
        letter-spacing: 0.8px;
        text-transform: uppercase;
      }
    `;
    document.head.appendChild(style);
  }

  buildDOM() {
    const el = document.createElement('div');
    el.id = 'economy-modal';
    el.innerHTML = `
      <div class="econ-shell">
        <div class="econ-header">
          <div class="econ-title">VICE EMPIRE OS <span style="font-size:11px;color:#94a3b8;font-weight:600;">[B] TOGGLE</span></div>
          <div class="econ-header-stats">
            <span class="econ-pill cash" id="econ-hdr-cash">WALLET: $0</span>
            <span class="econ-pill bank" id="econ-hdr-bank">MAZE BANK: $0</span>
            <button class="econ-close" id="econ-close-btn">CLOSE [ESC]</button>
          </div>
        </div>
        <div class="econ-tabs">
          <button class="econ-tab active" data-tab="bank">MAZE BANK</button>
          <button class="econ-tab" data-tab="businesses">BUSINESSES &amp; REAL ESTATE</button>
          <button class="econ-tab" data-tab="gov">CITY HALL &amp; GOV</button>
          <button class="econ-tab" data-tab="stocks">BAWSAQ STOCKS</button>
        </div>
        <div class="econ-body" id="econ-body"></div>
        <div class="econ-status">
          <span id="econ-status-msg">Tip: Aim or walk up to suited Businessmen on Downtown sidewalks and press [E] to extort their briefcase!</span>
          <span id="econ-cycle-timer">NEXT PAYOUT: 45s</span>
        </div>
      </div>
    `;
    document.body.appendChild(el);
    this.rootEl = el;
    this.bodyEl = el.querySelector('#econ-body');
    this.statusEl = el.querySelector('#econ-status-msg');

    el.querySelector('#econ-close-btn').addEventListener('click', () => this.close());
    el.querySelectorAll('.econ-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.tab;
        el.querySelectorAll('.econ-tab').forEach((b) => b.classList.toggle('active', b === btn));
        this.render();
      });
    });

    // Event delegation for dynamic buttons inside econ-body
    this.bodyEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      this.handleAction(btn.dataset.action, btn.dataset.id, btn.dataset.extra);
    });
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  open() {
    if (!this.game?.economy) return;
    this.isOpen = true;
    this.rootEl.classList.add('open');
    this.game.input.exitPointerLock();
    this.render();
  }

  close() {
    this.isOpen = false;
    this.rootEl.classList.remove('open');
    if (this.game?.isRunning && !this.game.isPaused) {
      this.game.input.requestPointerLock();
    }
  }

  setStatus(msg) {
    if (this.statusEl) this.statusEl.innerText = msg;
  }

  updateLiveHeader() {
    if (!this.isOpen || !this.game?.economy) return;
    const econ = this.game.economy;
    const cashEl = this.rootEl.querySelector('#econ-hdr-cash');
    const bankEl = this.rootEl.querySelector('#econ-hdr-bank');
    const timerEl = this.rootEl.querySelector('#econ-cycle-timer');
    if (cashEl) cashEl.innerText = `WALLET: $${Math.round(this.game.player.cash).toLocaleString()}`;
    if (bankEl) bankEl.innerText = `MAZE BANK: $${Math.round(econ.bankBalance).toLocaleString()}`;
    if (timerEl) timerEl.innerText = `DAY ${econ.dayNumber} • NEXT PAYOUT: ${Math.ceil(econ.cycleTimer)}s`;
  }

  handleAction(action, id, extra) {
    const econ = this.game.economy;
    if (!econ) return;

    if (action === 'deposit') {
      const amt = id === 'all' ? this.game.player.cash : Number(id);
      const res = econ.deposit(amt);
      this.setStatus(res.ok ? `Deposited $${res.amount.toLocaleString()} into Maze Bank.` : res.reason);
    } else if (action === 'withdraw') {
      const amt = id === 'all' ? econ.bankBalance : Number(id);
      const res = econ.withdraw(amt);
      this.setStatus(res.ok ? `Withdrew $${res.amount.toLocaleString()} to Street Wallet.` : res.reason);
    } else if (action === 'advance_cycle') {
      const sum = econ.runBusinessCycle(true);
      this.setStatus(
        `Day ${sum.day} processed: +$${sum.grossRevenue.toLocaleString()} revenue, -$${sum.taxPaid.toLocaleString()} tax, $${sum.laundered.toLocaleString()} laundered.`
      );
    } else if (action === 'buy_biz') {
      const licensed = extra === 'licensed';
      const res = econ.businesses.purchase(id, licensed, econ);
      if (res.ok) {
        this.game.audio?.play?.('pickup', 1.0);
        this.setStatus(`Purchased ${res.biz.name} (${res.biz.licensed ? 'Licensed' : 'Unlicensed'}) for $${res.totalCost.toLocaleString()}!`);
      } else {
        this.setStatus(`Purchase failed: ${res.reason}`);
      }
    } else if (action === 'resupply_biz') {
      const res = econ.businesses.resupply(id, econ);
      this.setStatus(res.ok ? `Resupplied business for $${res.cost.toLocaleString()}.` : res.reason);
    } else if (action === 'collect_biz') {
      const amt = econ.businesses.collectSafe(id, econ);
      this.setStatus(amt > 0 ? `Collected $${amt.toLocaleString()} from safe.` : 'Safe is empty.');
    } else if (action === 'collect_all') {
      const res = econ.businesses.collectAllSafes(econ);
      this.setStatus(
        res.total > 0
          ? `Collected $${res.total.toLocaleString()} ($${res.totalClean.toLocaleString()} Bank, $${res.totalDirty.toLocaleString()} Wallet).`
          : 'No cash waiting in safes.'
      );
    } else if (action === 'toggle_license') {
      const res = econ.businesses.toggleLicense(id, econ);
      this.setStatus(res.ok ? `Business is now ${res.licensed ? 'LICENSED (Legal)' : 'UNLICENSED (Tax-Free)'}.` : res.reason);
    } else if (action === 'bribe_police') {
      const res = econ.government.bribePoliceCommissioner(econ);
      this.setStatus(res.ok ? 'LSPD Commissioner bribed: 3 minutes of Police Blind-Eye active!' : res.reason);
    } else if (action === 'bribe_tax') {
      const res = econ.government.bribeTaxAssessor(econ);
      this.setStatus(res.ok ? 'Tax Assessor bribed: 50% tax cut for 3 cycles & IRS heat cleared!' : res.reason);
    } else if (action === 'lobby_bridge') {
      const res = econ.government.lobbyBridgePermit(econ);
      this.setStatus(res.ok ? 'Mayor signed Ocean Bay Bridge Transit Permit!' : res.reason);
    } else if (action === 'buy_stock') {
      const res = econ.stocks.buyShares(id, Number(extra) || 1, econ);
      this.setStatus(res.ok ? `Bought ${res.qty} ${res.ticker} for $${res.totalCost.toLocaleString()}.` : res.reason);
    } else if (action === 'sell_stock') {
      const qty = extra === 'all' ? 999999 : Number(extra) || 1;
      const res = econ.stocks.sellShares(id, qty, econ);
      this.setStatus(res.ok ? `Sold ${res.qty} ${res.ticker} for $${res.proceeds.toLocaleString()} (Maze Bank).` : res.reason);
    }

    this.render();
  }

  render() {
    if (!this.isOpen || !this.game?.economy) return;
    this.updateLiveHeader();

    if (this.activeTab === 'bank') this.renderBankTab();
    else if (this.activeTab === 'businesses') this.renderBusinessesTab();
    else if (this.activeTab === 'gov') this.renderGovTab();
    else if (this.activeTab === 'stocks') this.renderStocksTab();
  }

  renderBankTab() {
    const econ = this.game.economy;
    const cash = Math.round(this.game.player.cash);
    const bank = Math.round(econ.bankBalance);
    const netWorth = Math.round(econ.getNetWorth());
    const launderCap = econ.businesses.getTotalLaunderCapacity();
    const safeTotal = econ.businesses.getTotalSafeBalance();
    const ownedCount = econ.businesses.getOwnedBusinesses().length;

    this.bodyEl.innerHTML = `
      <div class="econ-grid-2">
        <div class="econ-card">
          <h3>STREET WALLET <span class="econ-badge" style="background:#14532d;color:#4ade80;">DIRTY / LIQUID</span></h3>
          <div class="econ-big-num" style="color:#4ade80;">$${cash.toLocaleString()}</div>
          <div class="econ-sub">10% confiscated by Pillbox Hospital / LSPD if WASTED. Deposit or launder through fronts!</div>
          <div class="econ-btn-row">
            <button class="econ-btn primary" data-action="deposit" data-id="1000">DEPOSIT $1,000</button>
            <button class="econ-btn primary" data-action="deposit" data-id="5000">DEPOSIT $5,000</button>
            <button class="econ-btn green" data-action="deposit" data-id="all">DEPOSIT ALL</button>
          </div>
        </div>

        <div class="econ-card">
          <h3>MAZE BANK ACCOUNT <span class="econ-badge" style="background:#0c4a6e;color:#38bdf8;">100% PROTECTED</span></h3>
          <div class="econ-big-num" style="color:#38bdf8;">$${bank.toLocaleString()}</div>
          <div class="econ-sub">Safe from hospital bills. Used automatically for Businesses, Bribes &amp; BAWSAQ Stocks.</div>
          <div class="econ-btn-row">
            <button class="econ-btn" data-action="withdraw" data-id="1000">WITHDRAW $1,000</button>
            <button class="econ-btn" data-action="withdraw" data-id="5000">WITHDRAW $5,000</button>
            <button class="econ-btn" data-action="withdraw" data-id="all">WITHDRAW ALL</button>
          </div>
        </div>

        <div class="econ-card">
          <h3>EMPIRE NET WORTH</h3>
          <div class="econ-big-num" style="color:#fbbf24;">$${netWorth.toLocaleString()}</div>
          <div class="econ-sub">
            Owned Properties: <b>${ownedCount} / ${econ.businesses.businesses.length}</b> •
            Uncollected Safes: <b>$${safeTotal.toLocaleString()}</b> •
            Stock Portfolio: <b>$${econ.stocks.getPortfolioValue().toLocaleString()}</b>
          </div>
          <div class="econ-btn-row">
            <button class="econ-btn amber" data-action="collect_all">COLLECT ALL SAFES ($${safeTotal.toLocaleString()})</button>
            <button class="econ-btn primary" data-action="advance_cycle">SIMULATE NEXT BUSINESS DAY</button>
          </div>
        </div>

        <div class="econ-card">
          <h3>MONEY LAUNDERING CAPACITY</h3>
          <div class="econ-big-num" style="color:#c084fc;">$${launderCap.toLocaleString()} <span style="font-size:13px;color:#94a3b8;">/ cycle</span></div>
          <div class="econ-sub">Licensed fronts automatically clean your Street Wallet cash into Maze Bank every 45s business cycle without triggering IRS suspicion.</div>
        </div>
      </div>
    `;
  }

  renderBusinessesTab() {
    const econ = this.game.economy;
    const safeTotal = econ.businesses.getTotalSafeBalance();
    const cards = econ.businesses.businesses.map((b) => {
      if (b.owned) {
        const badgeBg = b.licensed ? '#0c4a6e' : '#7f1d1d';
        const badgeCol = b.licensed ? '#38bdf8' : '#fca5a5';
        const badgeText = b.licensed ? 'LICENSED FRONT' : 'UNLICENSED (+25%)';
        const supplyColor = b.supplies > 40 ? '#22c55e' : (b.supplies > 0 ? '#f59e0b' : '#ef4444');
        const heatColor = b.heat < 50 ? '#38bdf8' : (b.heat < 80 ? '#f59e0b' : '#ef4444');
        return `
          <div class="econ-card" style="border-color:rgba(56,189,248,0.45);">
            <h3>${b.name} <span class="econ-badge" style="background:${badgeBg};color:${badgeCol};">${badgeText}</span></h3>
            <div class="econ-sub">${b.district} • Base Rev: <b>$${b.baseRevenue.toLocaleString()}/day</b> • Safe: <b style="color:#fbbf24;">$${b.safeBalance.toLocaleString()}</b></div>
            <div style="font-size:11px;color:#cbd5e1;display:flex;justify-content:space-between;">
              <span>SUPPLIES: ${b.supplies}%</span>
              <span>POLICE/IRS HEAT: ${b.heat}%</span>
            </div>
            <div class="econ-bar-track"><div class="econ-bar-fill" style="width:${b.supplies}%;background:${supplyColor};"></div></div>
            <div class="econ-bar-track"><div class="econ-bar-fill" style="width:${b.heat}%;background:${heatColor};"></div></div>
            <div class="econ-btn-row">
              <button class="econ-btn amber" data-action="collect_biz" data-id="${b.id}">COLLECT ($${b.safeBalance.toLocaleString()})</button>
              <button class="econ-btn primary" data-action="resupply_biz" data-id="${b.id}">RESUPPLY</button>
              ${b.licenseFee > 0 ? `<button class="econ-btn" data-action="toggle_license" data-id="${b.id}">${b.licensed ? 'GO UNLICENSED' : `BUY PERMIT ($${b.licenseFee.toLocaleString()})`}</button>` : ''}
            </div>
          </div>
        `;
      } else {
        const licCost = b.price + b.licenseFee;
        return `
          <div class="econ-card">
            <h3>${b.name} <span class="econ-badge" style="background:#1e293b;color:#94a3b8;">${b.category}</span></h3>
            <div class="econ-sub">${b.district}</div>
            <div style="font-size:12px;color:#cbd5e1;margin-bottom:6px;">
              Revenue: <b style="color:#4ade80;">$${b.baseRevenue.toLocaleString()}/day</b> • ${b.perk}
            </div>
            <div class="econ-btn-row">
              ${b.licenseFee > 0
                ? `<button class="econ-btn green" data-action="buy_biz" data-id="${b.id}" data-extra="licensed">BUY LICENSED ($${licCost.toLocaleString()})</button>`
                : ''
              }
              <button class="econ-btn amber" data-action="buy_biz" data-id="${b.id}" data-extra="unlicensed">BUY UNLICENSED ($${b.price.toLocaleString()})</button>
            </div>
          </div>
        `;
      }
    }).join('');

    this.bodyEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <div style="font-size:12px;color:#94a3b8;">Walk up to any glowing 3D property beacon in the city or buy remotely here.</div>
        <button class="econ-btn amber" data-action="collect_all">COLLECT ALL SAFES ($${safeTotal.toLocaleString()})</button>
      </div>
      <div class="econ-grid-2">${cards}</div>
    `;
  }

  renderGovTab() {
    const gov = this.game.economy.government;
    const state = gov.getState();
    const taxPct = Math.round(gov.getEffectiveTaxRate() * 100);
    const blindMin = Math.ceil(gov.blindEyeTimer);

    this.bodyEl.innerHTML = `
      <div class="econ-grid-2">
        <div class="econ-card">
          <h3>CITY ECONOMIC STATE <span class="econ-badge" style="background:rgba(255,255,255,0.1);color:${state.color};">${state.label}</span></h3>
          <div class="econ-big-num" style="color:${state.color};">${Math.round(state.revenueMultiplier * 100)}% <span style="font-size:13px;color:#94a3b8;">REVENUE MULT</span></div>
          <div class="econ-sub">${state.desc}</div>
          <div style="font-size:12px;color:#cbd5e1;margin-top:8px;">
            <b>Latest Bulletin:</b> ${gov.lastEventNote}
          </div>
        </div>

        <div class="econ-card">
          <h3>CITY HALL TREASURY &amp; IRS</h3>
          <div class="econ-big-num" style="color:#fbbf24;">$${gov.cityTreasury.toLocaleString()}</div>
          <div class="econ-sub">
            Effective Corporate Tax: <b>${taxPct}%</b> ${gov.taxBreakCycles > 0 ? `(${gov.taxBreakCycles} cycles cut)` : ''} •
            Total Taxes Paid: <b>$${gov.totalTaxesPaid.toLocaleString()}</b>
          </div>
          <div style="font-size:11px;color:#cbd5e1;">IRS AUDIT SUSPICION: ${gov.irsSuspicion}%</div>
          <div class="econ-bar-track">
            <div class="econ-bar-fill" style="width:${gov.irsSuspicion}%;background:${gov.irsSuspicion > 65 ? '#ef4444' : '#f59e0b'};"></div>
          </div>
        </div>
      </div>

      <div class="econ-card" style="margin-top:14px;">
        <h3>CORRUPTION, BRIBES &amp; CITY HALL LOBBYING</h3>
        <div class="econ-sub">Pay off corrupt Vice City officials to bend the law in your favor.</div>
        <div class="econ-grid-2">
          <div class="econ-card" style="background:rgba(30,41,59,0.5);">
            <h3>LSPD POLICE COMMISSIONER</h3>
            <div class="econ-sub">Instantly clears all Wanted Stars &amp; grants 3 minutes of police immunity. ${blindMin > 0 ? `<b style="color:#4ade80;">ACTIVE (${blindMin}s)</b>` : ''}</div>
            <button class="econ-btn primary" data-action="bribe_police">BRIBE COMMISSIONER ($5,000)</button>
          </div>
          <div class="econ-card" style="background:rgba(30,41,59,0.5);">
            <h3>CITY HALL TAX ASSESSOR</h3>
            <div class="econ-sub">Cuts corporate property tax in half for 3 business cycles &amp; wipes IRS audit suspicion to 0%.</div>
            <button class="econ-btn amber" data-action="bribe_tax">BRIBE ASSESSOR ($8,000)</button>
          </div>
          <div class="econ-card" style="background:rgba(30,41,59,0.5);">
            <h3>MAYOR'S BRIDGE TRANSIT PERMIT</h3>
            <div class="econ-sub">Unlocks the Ocean Bay Suspension Bridge barricade immediately &amp; lifts Martial Law lockdowns.</div>
            <button class="econ-btn green" data-action="lobby_bridge">LOBBY PERMIT ($12,000)</button>
          </div>
        </div>
      </div>
    `;
  }

  buildSparklineSVG(history, isUp) {
    if (!history || history.length < 2) return '';
    const min = Math.min(...history);
    const max = Math.max(...history);
    const span = Math.max(0.01, max - min);
    const w = 96;
    const h = 26;
    const pts = history.map((v, i) => {
      const x = (i / (history.length - 1)) * w;
      const y = h - ((v - min) / span) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    const stroke = isUp ? '#4ade80' : '#f87171';
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="${stroke}" stroke-width="2" points="${pts}" /></svg>`;
  }

  renderStocksTab() {
    const stocks = this.game.economy.stocks.stocks;
    const rows = stocks.map((s) => {
      const diff = s.price - s.prevPrice;
      const pct = s.prevPrice > 0 ? (diff / s.prevPrice) * 100 : 0;
      const isUp = diff >= 0;
      const color = isUp ? '#4ade80' : '#f87171';
      const pnl = s.shares > 0 ? Math.round((s.price - s.avgCost) * s.shares) : 0;
      const pnlColor = pnl >= 0 ? '#4ade80' : '#f87171';
      return `
        <tr>
          <td><b style="color:#38bdf8;">${s.ticker}</b><div style="font-size:11px;color:#94a3b8;">${s.name}</div></td>
          <td><b>$${s.price.toFixed(2)}</b><div style="font-size:11px;color:${color};">${isUp ? '+' : ''}${pct.toFixed(1)}%</div></td>
          <td>${this.buildSparklineSVG(s.history, isUp)}</td>
          <td><b>${s.shares}</b>${s.shares > 0 ? `<div style="font-size:11px;color:${pnlColor};">${pnl >= 0 ? '+' : ''}$${pnl.toLocaleString()}</div>` : ''}</td>
          <td>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button class="econ-btn green" data-action="buy_stock" data-id="${s.ticker}" data-extra="1">BUY 1</button>
              <button class="econ-btn green" data-action="buy_stock" data-id="${s.ticker}" data-extra="10">BUY 10</button>
              <button class="econ-btn red" data-action="sell_stock" data-id="${s.ticker}" data-extra="all">SELL ALL</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    this.bodyEl.innerHTML = `
      <div class="econ-sub">BAWSAQ reacts live to your actions: crime boosts <b>AMMU</b> &amp; <b>PILL</b>, while buying businesses boosts <b>VGAL</b> &amp; <b>MORT</b>.</div>
      <table class="stock-table">
        <thead>
          <tr>
            <th>CORPORATION</th>
            <th>PRICE</th>
            <th>TREND</th>
            <th>OWNED / P&amp;L</th>
            <th>TRADE</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }
}
