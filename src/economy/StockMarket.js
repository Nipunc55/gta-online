/**
 * StockMarket.js
 * BAWSAQ Live Stock Exchange with 5 Vice City corporations whose prices react to
 * world events (gunfights, business purchases, extortions, hospital visits) + market cycles.
 */

const INITIAL_STOCKS = [
  { ticker: 'FLYU', name: 'FlyUS Airlines', sector: 'Aviation', basePrice: 142.0, price: 142.0 },
  { ticker: 'AMMU', name: 'Ammu-Nation Corp', sector: 'Defense', basePrice: 96.5, price: 96.5 },
  { ticker: 'VGAL', name: 'Vice Galleria Retail', sector: 'Retail', basePrice: 68.0, price: 68.0 },
  { ticker: 'MORT', name: 'Moretti Construction', sector: 'Real Estate', basePrice: 215.0, price: 215.0 },
  { ticker: 'PILL', name: 'Pillbox Medical Group', sector: 'Healthcare', basePrice: 118.0, price: 118.0 },
  { ticker: 'MULE', name: 'Vice-Dale Metro Mule', sector: 'Transit', basePrice: 84.0, price: 84.0 }
];

export class StockMarket {
  constructor(events) {
    this.events = events;
    this.stocks = INITIAL_STOCKS.map((s) => ({
      ...s,
      prevPrice: s.price,
      history: Array.from({ length: 14 }, (_, i) => +(s.price * (0.96 + Math.sin(i * 0.7) * 0.04)).toFixed(2)),
      shares: 0,
      avgCost: 0
    }));

    this.bindWorldEvents();
  }

  bindWorldEvents() {
    if (!this.events) return;

    this.events.on('business:purchased', () => {
      this.nudgeStock('VGAL', 0.06);
      this.nudgeStock('MORT', 0.04);
    });

    this.events.on('economy:extortion', () => {
      this.nudgeStock('AMMU', 0.045);
      this.nudgeStock('VGAL', -0.035);
    });

    this.events.on('player:wasted', () => {
      this.nudgeStock('PILL', 0.075);
      this.nudgeStock('FLYU', -0.02);
    });

    this.events.on('player:damaged', () => {
      this.nudgeStock('PILL', 0.008);
      this.nudgeStock('AMMU', 0.006);
    });

    this.events.on('bus:circuit_completed', () => {
      this.nudgeStock('MULE', 0.05);
    });

    this.events.on('bus:hijacked', () => {
      this.nudgeStock('MULE', -0.035);
    });

    this.events.on('bus:destroyed', () => {
      this.nudgeStock('MULE', -0.075);
    });
  }

  getStock(ticker) {
    return this.stocks.find((s) => s.ticker === ticker) || null;
  }

  nudgeStock(ticker, pctDelta) {
    const s = this.getStock(ticker);
    if (!s) return;
    const minP = s.basePrice * 0.35;
    const maxP = s.basePrice * 2.8;
    s.price = +Math.max(minP, Math.min(maxP, s.price * (1 + pctDelta))).toFixed(2);
  }

  tickCycle(govStateKey = 'NORMAL', wantedLevel = 0) {
    const macroBias =
      govStateKey === 'BOOM' ? 0.025 :
      govStateKey === 'RECESSION' ? -0.025 :
      govStateKey === 'MARTIAL_LAW' ? -0.035 : 0.004;

    for (const s of this.stocks) {
      s.prevPrice = s.price;
      let drift = macroBias + (Math.random() - 0.48) * 0.09;

      // Mean reversion toward basePrice so prices stay playable
      const ratio = s.price / s.basePrice;
      if (ratio > 1.6) drift -= 0.03;
      if (ratio < 0.65) drift += 0.035;

      // Crime correlation
      if (wantedLevel >= 2) {
        if (s.ticker === 'AMMU' || s.ticker === 'PILL') drift += 0.04;
        if (s.ticker === 'VGAL' || s.ticker === 'FLYU') drift -= 0.03;
      }

      const minP = s.basePrice * 0.35;
      const maxP = s.basePrice * 2.8;
      s.price = +Math.max(minP, Math.min(maxP, s.price * (1 + drift))).toFixed(2);
      s.history.push(s.price);
      if (s.history.length > 16) s.history.shift();
    }
  }

  buyShares(ticker, qty, economy) {
    const s = this.getStock(ticker);
    if (!s || qty <= 0) return { ok: false, reason: 'Invalid order' };
    const totalCost = Math.round(s.price * qty);
    if (!economy.spendFromAny(totalCost)) {
      return { ok: false, reason: `Need $${totalCost.toLocaleString()}` };
    }
    const prevValue = s.shares * s.avgCost;
    s.shares += qty;
    s.avgCost = +((prevValue + totalCost) / s.shares).toFixed(2);
    return { ok: true, ticker, qty, totalCost };
  }

  sellShares(ticker, qty, economy) {
    const s = this.getStock(ticker);
    if (!s || s.shares <= 0) return { ok: false, reason: 'No shares owned' };
    const sellQty = Math.min(qty, s.shares);
    const proceeds = Math.round(s.price * sellQty);
    s.shares -= sellQty;
    if (s.shares === 0) s.avgCost = 0;
    economy.addBankBalance(proceeds);
    return { ok: true, ticker, qty: sellQty, proceeds };
  }

  getPortfolioValue() {
    return Math.round(this.stocks.reduce((sum, s) => sum + s.shares * s.price, 0));
  }

  serialize() {
    return this.stocks.map((s) => ({
      ticker: s.ticker,
      price: s.price,
      prevPrice: s.prevPrice,
      shares: s.shares,
      avgCost: s.avgCost,
      history: s.history.slice(-16)
    }));
  }

  deserialize(savedList) {
    if (!Array.isArray(savedList)) return;
    for (const item of savedList) {
      const s = this.getStock(item.ticker);
      if (!s) continue;
      if (typeof item.price === 'number' && item.price > 0) s.price = item.price;
      if (typeof item.prevPrice === 'number' && item.prevPrice > 0) s.prevPrice = item.prevPrice;
      if (typeof item.shares === 'number' && item.shares >= 0) s.shares = Math.floor(item.shares);
      if (typeof item.avgCost === 'number' && item.avgCost >= 0) s.avgCost = item.avgCost;
      if (Array.isArray(item.history) && item.history.length > 0) s.history = item.history.slice(-16);
    }
  }
}
