import * as THREE from 'three';

/**
 * BusinessSystem.js
 * Purchasable businesses & real estate empire across Los Santos & Vice Island.
 * Spawns 3D floating property markers at iconic landmarks, tracks supply meters,
 * licensed vs. unlicensed status, safe balances, and dirty cash laundering capacity.
 */

export const BUSINESS_CATALOG = [
  {
    id: 'mall_kiosk',
    name: 'Central Plaza Luxury Boutique',
    district: 'Midtown • Central Plaza Mall',
    category: 'RETAIL FRONT',
    x: 45,
    z: 45,
    price: 8000,
    licenseFee: 1500,
    baseRevenue: 1600,
    launderCapacity: 2500,
    supplyCost: 450,
    perk: 'Launders $2,500 dirty cash/cycle into Maze Bank'
  },
  {
    id: 'pay_n_spray',
    name: "Westside Pay'n'Spray Customs",
    district: 'Westside • Block [1, 2]',
    category: 'AUTO SHOP',
    x: -225,
    z: -163.5,
    price: 22000,
    licenseFee: 3500,
    baseRevenue: 3400,
    launderCapacity: 4500,
    supplyCost: 850,
    perk: 'Free vehicle repairs + $4,500 laundering/cycle'
  },
  {
    id: 'ammu_nation',
    name: 'Ammu-Nation Franchise Stake',
    district: 'Midtown • Block [4, 2]',
    category: 'ARMS RETAIL',
    x: 9.5,
    z: -72,
    price: 40000,
    licenseFee: 6000,
    baseRevenue: 5600,
    launderCapacity: 6000,
    supplyCost: 1300,
    perk: 'Revenue surges +30% during high-crime waves'
  },
  {
    id: 'downtown_suite',
    name: 'Maze Financial Executive Suite',
    district: 'Downtown • Financial Core',
    category: 'CORPORATE HQ',
    x: -45,
    z: -45,
    price: 55000,
    licenseFee: 8000,
    baseRevenue: 7800,
    launderCapacity: 10000,
    supplyCost: 1600,
    perk: 'Boosts BAWSAQ dividends & launders $10,000/cycle'
  },
  {
    id: 'cypress_depot',
    name: 'Cypress Flats Logistics Depot',
    district: 'East Industrial • Block [6, 4]',
    category: 'WAREHOUSE',
    x: 225,
    z: 45,
    price: 68000,
    licenseFee: 9000,
    baseRevenue: 9800,
    launderCapacity: 8000,
    supplyCost: 2200,
    perk: 'High-margin contraband storage & supply hub'
  },
  {
    id: 'vespucci_marina',
    name: 'Vespucci Marina Charter Pier',
    district: 'South Shoreline • Marina',
    category: 'MARITIME',
    x: 0,
    z: 422,
    price: 85000,
    licenseFee: 11000,
    baseRevenue: 12500,
    launderCapacity: 14000,
    supplyCost: 2800,
    perk: 'Massive $14,000/cycle offshore cash laundering'
  },
  {
    id: 'metro_mule_transit',
    name: 'Vice-Dale Metro Mule Transit HQ',
    district: 'Cypress Flats • Block [7, 5]',
    category: 'PUBLIC TRANSIT',
    x: 290,
    z: 135,
    price: 95000,
    licenseFee: 12000,
    baseRevenue: 0,
    dynamicFareDriven: true,
    launderCapacity: 18000,
    supplyCost: 2600,
    perk: 'Earns live distance-based NPC fares ($4+$3/stop City, $8+$5/stop Express), free rides & $18K laundering'
  },
  {
    id: 'sandy_shores_lab',
    name: 'Sandy Shores Desert Compound',
    district: 'Vice Island • NW Desert',
    category: 'OFF-GRID LAB',
    x: -1160,
    z: -180,
    price: 115000,
    licenseFee: 0,
    baseRevenue: 17500,
    launderCapacity: 5000,
    supplyCost: 3600,
    perk: 'Zero government tax jurisdiction (high profit)'
  },
  {
    id: 'escobar_hangar',
    name: 'Escobar Executive Air Hangar',
    district: 'Vice Island • Escobar Airport',
    category: 'AIR FREIGHT',
    x: -822,
    z: 185,
    price: 175000,
    licenseFee: 20000,
    baseRevenue: 26000,
    launderCapacity: 25000,
    supplyCost: 5500,
    perk: 'Top-tier international freight & $25K laundering'
  }
];

export class BusinessSystem {
  constructor(scene, layout, events) {
    this.scene = scene;
    this.layout = layout;
    this.events = events;

    this.businesses = BUSINESS_CATALOG.map((cfg) => ({
      ...cfg,
      owned: false,
      licensed: true,
      supplies: 100,
      safeBalance: 0,
      heat: 0,
      totalEarned: 0
    }));

    this.markers = [];
    this.animTime = 0;
    this.buildWorldMarkers();
  }

  buildWorldMarkers() {
    if (!this.scene) return;
    const diamondGeo = new THREE.OctahedronGeometry(0.65, 0);
    const ringGeo = new THREE.RingGeometry(1.15, 1.55, 24);
    ringGeo.rotateX(-Math.PI / 2);

    for (const biz of this.businesses) {
      const y = this.layout ? this.layout.getGroundHeight(biz.x, biz.z) : 0.15;
      const group = new THREE.Group();
      group.position.set(biz.x, y, biz.z);

      const mat = new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: 0x15803d,
        emissiveIntensity: 0.65,
        roughness: 0.25,
        metalness: 0.4,
        flatShading: true
      });
      const diamond = new THREE.Mesh(diamondGeo, mat);
      diamond.position.y = 2.0;
      group.add(diamond);

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x22c55e,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.08;
      group.add(ring);

      this.scene.add(group);
      this.markers.push({ biz, group, diamond, ring, mat, ringMat });
    }
  }

  update(dt) {
    this.animTime += dt;
    for (const m of this.markers) {
      m.diamond.rotation.y = this.animTime * 1.9;
      m.diamond.position.y = 2.0 + Math.sin(this.animTime * 3.0) * 0.25;

      // Color code: Gold when owned with cash in safe, Cyan when owned & clean, Green when for sale
      if (m.biz.owned) {
        const hasCash = m.biz.safeBalance >= 500;
        const hex = hasCash ? 0xf59e0b : 0x38bdf8;
        m.mat.color.setHex(hex);
        m.mat.emissive.setHex(hasCash ? 0xb45309 : 0x0284c7);
        m.ringMat.color.setHex(hex);
      } else {
        m.mat.color.setHex(0x22c55e);
        m.mat.emissive.setHex(0x15803d);
        m.ringMat.color.setHex(0x22c55e);
      }
    }
  }

  getById(id) {
    return this.businesses.find((b) => b.id === id) || null;
  }

  getNearbyBusiness(pos, maxDist = 5.0) {
    for (const b of this.businesses) {
      const d = Math.hypot(pos.x - b.x, pos.z - b.z);
      if (d < maxDist) return b;
    }
    return null;
  }

  getOwnedBusinesses() {
    return this.businesses.filter((b) => b.owned);
  }

  getTotalLaunderCapacity() {
    let cap = 0;
    for (const b of this.businesses) {
      if (b.owned && b.licensed) cap += b.launderCapacity;
    }
    return cap;
  }

  getTotalSafeBalance() {
    return this.businesses.reduce((sum, b) => sum + (b.owned ? b.safeBalance : 0), 0);
  }

  purchase(id, licensed, economy) {
    const biz = this.getById(id);
    if (!biz || biz.owned) return { ok: false, reason: 'Already owned' };

    const totalCost = biz.price + (licensed ? biz.licenseFee : 0);
    if (!economy.spendFromAny(totalCost)) {
      return { ok: false, reason: `Need $${totalCost.toLocaleString()}` };
    }

    biz.owned = true;
    biz.licensed = biz.licenseFee === 0 ? false : !!licensed;
    biz.supplies = 100;
    biz.safeBalance = 0;
    biz.heat = biz.licensed ? 0 : 15;

    if (licensed && biz.licenseFee > 0) {
      economy.government.collectTax(biz.licenseFee, 'Business Permit');
    }

    if (this.events) {
      this.events.emit('business:purchased', { id: biz.id, name: biz.name, price: totalCost, licensed: biz.licensed });
    }
    return { ok: true, biz, totalCost };
  }

  resupply(id, economy) {
    const biz = this.getById(id);
    if (!biz || !biz.owned) return { ok: false, reason: 'Not owned' };
    if (biz.supplies >= 100) return { ok: false, reason: 'Supplies already full' };

    const neededFrac = (100 - biz.supplies) / 100;
    const cost = Math.max(100, Math.round(biz.supplyCost * neededFrac));
    if (!economy.spendFromAny(cost)) {
      return { ok: false, reason: `Need $${cost.toLocaleString()}` };
    }
    biz.supplies = 100;
    return { ok: true, cost };
  }

  toggleLicense(id, economy) {
    const biz = this.getById(id);
    if (!biz || !biz.owned) return { ok: false, reason: 'Not owned' };
    if (biz.licenseFee === 0) return { ok: false, reason: 'Off-grid property cannot be licensed' };

    if (!biz.licensed) {
      if (!economy.spendFromAny(biz.licenseFee)) {
        return { ok: false, reason: `Need $${biz.licenseFee.toLocaleString()} for City Hall permit` };
      }
      biz.licensed = true;
      biz.heat = Math.max(0, biz.heat - 30);
      economy.government.collectTax(biz.licenseFee, 'License Upgrade');
      return { ok: true, licensed: true };
    } else {
      biz.licensed = false;
      biz.heat = Math.min(100, biz.heat + 15);
      return { ok: true, licensed: false };
    }
  }

  collectSafe(id, economy) {
    const biz = this.getById(id);
    if (!biz || !biz.owned || biz.safeBalance <= 0) return 0;
    const amount = biz.safeBalance;
    biz.safeBalance = 0;
    if (biz.licensed) {
      economy.addBankBalance(amount);
    } else {
      economy.player.addCash(amount);
    }
    return amount;
  }

  collectAllSafes(economy) {
    let totalClean = 0;
    let totalDirty = 0;
    for (const b of this.businesses) {
      if (!b.owned || b.safeBalance <= 0) continue;
      if (b.licensed) {
        totalClean += b.safeBalance;
      } else {
        totalDirty += b.safeBalance;
      }
      b.safeBalance = 0;
    }
    if (totalClean > 0) economy.addBankBalance(totalClean);
    if (totalDirty > 0) economy.player.addCash(totalDirty);
    return { totalClean, totalDirty, total: totalClean + totalDirty };
  }

  /**
   * Runs once per business day cycle.
   */
  tickCycle(govMultiplier, taxRate, wantedLevel = 0) {
    let grossRevenue = 0;
    let taxPaid = 0;
    let raidTriggered = null;

    for (const b of this.businesses) {
      if (!b.owned) continue;
      if (b.supplies <= 0) continue;

      const supplyFactor = Math.min(1, b.supplies / 20);
      let rev = b.baseRevenue * govMultiplier * supplyFactor;

      // Dynamic passenger-driven transit company: revenue comes strictly from real NPC & player fares
      if (b.dynamicFareDriven) {
        const cycleFares = Math.round(b.livePassengerRevenue || 0);
        b.livePassengerRevenue = 0;
        const tax = b.licensed ? Math.round(cycleFares * taxRate) : 0;
        if (tax > 0) b.safeBalance = Math.max(0, b.safeBalance - tax);
        b.supplies = Math.max(0, b.supplies - 10);
        grossRevenue += cycleFares;
        taxPaid += tax;
        continue;
      }

      // Special perks
      if (b.id === 'ammu_nation' && wantedLevel >= 2) {
        rev *= 1.3;
      }
      if (!b.licensed) {
        rev *= 1.25; // Black-market tax-free bonus
        b.heat = Math.min(100, b.heat + 12);
      } else {
        b.heat = Math.max(0, b.heat - 8);
      }

      rev = Math.round(rev);
      const tax = b.licensed ? Math.round(rev * taxRate) : 0;
      const net = Math.max(0, rev - tax);

      b.safeBalance += net;
      b.totalEarned += net;
      b.supplies = Math.max(0, b.supplies - 20);

      grossRevenue += rev;
      taxPaid += tax;

      // Check unlicensed heat raid
      if (!b.licensed && b.heat >= 100) {
        const seized = Math.round(b.safeBalance * 0.45);
        b.safeBalance = Math.max(0, b.safeBalance - seized);
        b.heat = 25;
        raidTriggered = { business: b.name, seized };
      }
    }

    return { grossRevenue, taxPaid, raidTriggered };
  }

  serialize() {
    return this.businesses
      .filter((b) => b.owned)
      .map((b) => ({
        id: b.id,
        licensed: b.licensed,
        supplies: b.supplies,
        safeBalance: b.safeBalance,
        heat: b.heat,
        totalEarned: b.totalEarned
      }));
  }

  deserialize(savedList) {
    for (const b of this.businesses) {
      b.owned = false;
      b.licensed = true;
      b.supplies = 100;
      b.safeBalance = 0;
      b.heat = 0;
      b.totalEarned = 0;
    }
    if (!Array.isArray(savedList)) return;
    for (const item of savedList) {
      const b = this.getById(item.id);
      if (!b) continue;
      b.owned = true;
      b.licensed = !!item.licensed;
      b.supplies = typeof item.supplies === 'number' ? item.supplies : 100;
      b.safeBalance = typeof item.safeBalance === 'number' ? item.safeBalance : 0;
      b.heat = typeof item.heat === 'number' ? item.heat : 0;
      b.totalEarned = typeof item.totalEarned === 'number' ? item.totalEarned : 0;
    }
  }
}
