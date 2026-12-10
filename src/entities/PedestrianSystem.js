import * as THREE from 'three';
import { createHumanoid, animateHumanoid, PLAYER_FEMALE_GLB_URL, ASSET_PACK_VERSION, setHumanoidShadowCasting } from './HumanoidModel.js';
import { clamp, lerpAngle, damp, yawFromDir } from '../core/MathUtils.js';
import { WORLD_BOUNDS, ISLAND2_ROADS_X, ISLAND2_ROADS_Z, SIDEWALK_OFFSET, NIGHTLIFE_VENUES } from '../world/CityLayout.js';
import { NPCBrain, ARCHETYPES, GOALS } from './NPCBrain.js';
import { VoiceClipManager, triggerPedestrianBumpReaction } from './PedestrianVoices.js';

// Living city NPC system:
// - Roles: 'civilian' (~80%), 'gang' (~20%, armed with pistol/SMG, fights back when provoked)
// - Police System can also spawn 'police' foot officers via spawnOfficer()
// - Goal-Oriented NPC Brains (Commuters, Shoppers, Joggers, Hotheads, Gangsters, Beat Cops)
// - Multi-block sidewalk pathfinding, bench sitting, phone checks, social conversations
// - States: WALK, WAIT_CROSS, PERFORM_GOAL, HANDS_UP, BRAWL, FLEE, COMBAT, GUARD, RAGDOLL, DEAD
// - Drops cash pickups when eliminated

export class PedestrianSystem {
  constructor(scene, layout, colliders, audio, events) {
    this.scene = scene;
    this.layout = layout;
    this.colliders = colliders;
    this.audio = audio;
    this.events = events;

    this.pedestrians = [];
    this.pickups = []; // floating cash bundles { mesh, position, amount, ttl }
    this.isMultiplayer = false;
    this.voiceManager = new VoiceClipManager(this.audio);
    this.globalVoiceCooldown = 0;
    this.onWitnessReport = null; // Optional callback(ped) when a 911 call completes
    this.spawnInitial(44);
  }

  /**
   * Toggle Multiplayer Freemode NPC rules:
   * - Greatly reduces ambient street gang population (~5% vs ~20% in story mode)
   * - Calms ambient gang members so they flee ambient gunfire instead of swarm-shooting players
   * - Only retaliate if directly injured by the player
   */
  setMultiplayerMode(enabled) {
    this.isMultiplayer = enabled;
    let gangCounter = 0;
    for (const p of this.pedestrians) {
      if (p.isMissionActor || p.role === 'police') continue;
      if (enabled && p.role === 'gang') {
        gangCounter++;
        // Keep only 1 in 4 ambient gang NPCs in multiplayer; calm all of them out of combat
        if (p.state === 'COMBAT') p.state = 'WALK';
        if (gangCounter % 4 !== 0) {
          p.role = 'civilian';
          p.health = 75;
          p.maxHealth = 75;
          if (p.rig && p.rig.weaponSocket) p.rig.weaponSocket.visible = false;
        }
      } else if (!enabled && p.rig && p.rig.weaponSocket) {
        p.rig.weaponSocket.visible = true;
      }
    }
  }

  spawnInitial(count) {
    const n = this.layout.walkCoords.length;
    // 1. Spawn bikini beachgoers on Vespucci Beach (x ≈ 416..432, z ∈ [-340..340])
    const beachCount = 8;
    for (let i = 0; i < beachCount; i++) {
      const bz = -320 + i * 85 + (Math.random() - 0.5) * 35;
      const bx = 416 + (Math.random() - 0.5) * 12;
      const ix = n - 1;
      const iz = this.layout.nearestWalkIndex(bz);
      this.createNPC(ix, iz, 'beachgoer', { x: bx, z: bz }, { gender: 'female', outfit: 'bikini' });
    }

    // 2. Spawn nighttime streetwalkers with thigh-high boots & mini-dresses
    const nightwalkerCount = 4;
    for (let i = 0; i < nightwalkerCount; i++) {
      const ix = Math.floor(Math.random() * n);
      const iz = Math.floor(Math.random() * n);
      this.createNPC(ix, iz, 'nightwalker', null, { gender: 'female', outfit: 'night_hooker' });
    }

    // 2.5 Spawn Businessmen & Corporate Bodyguards around Downtown Financial District & Central Plaza Mall
    const execCount = 6;
    const downtownRange = [Math.max(2, Math.floor(n * 0.32)), Math.min(n - 3, Math.floor(n * 0.68))];
    for (let i = 0; i < execCount; i++) {
      const ix = downtownRange[0] + Math.floor(Math.random() * (downtownRange[1] - downtownRange[0] + 1));
      const iz = downtownRange[0] + Math.floor(Math.random() * (downtownRange[1] - downtownRange[0] + 1));
      const exec = this.createNPC(ix, iz, 'businessman', null, { gender: 'male' });
      exec.hasBriefcaseCash = true;
      // Pair the first 2 high-value CEOs with an armed Corporate Bodyguard
      if (i < 2) {
        const bgPos = { x: exec.position.x + 1.6, z: exec.position.z + 1.2 };
        const bg = this.createNPC(ix, iz, 'bodyguard', bgPos, { gender: 'male' });
        bg.vipOwner = exec;
        exec.bodyguard = bg;
      }
    }

    // 3. Spawn city pedestrians with GTA wardrobe & dresses (~8 everyday women use Blender woman_lowpoly.glb)
    const casualPalettes = [
      { top: 0xf8fafc, jacket: 0x3b82f6, trim: 0x1d4ed8, bottom: 0x475569, hair: 0x2c1b18, lips: 0xd946ef, shoes: 0xffffff },
      { top: 0xfef08a, jacket: 0xec4899, trim: 0xbe185d, bottom: 0x1e293b, hair: 0xd4a373, lips: 0xe11d48, shoes: 0xfef2f2 },
      { top: 0x67e8f9, jacket: 0x0f172a, trim: 0x38bdf8, bottom: 0x64748b, hair: 0x5c3317, lips: 0xf43f5e, shoes: 0xf8fafc },
      { top: 0xfda4af, jacket: 0x7c3aed, trim: 0xc4b5fd, bottom: 0x334155, hair: 0x1c1917, lips: 0xbe123c, shoes: 0xfde047 },
    ];
    let glbWomanCount = 0;
    for (let i = beachCount + nightwalkerCount + execCount; i < count; i++) {
      const ix = Math.floor(Math.random() * n);
      const iz = Math.floor(Math.random() * n);
      const role = i % 5 === 0 ? 'gang' : 'civilian';
      const isFemale = role === 'civilian' ? Math.random() < 0.50 : false;
      const outfit = isFemale
        ? (['sundress', 'crop_shorts', 'office_skirt'][Math.floor(Math.random() * 3)])
        : null;
      const useGlbWoman = ASSET_PACK_VERSION === 1 && isFemale && glbWomanCount < 8;
      const opts = { gender: isFemale ? 'female' : 'male', outfit };
      if (useGlbWoman) {
        opts.glbUrl = PLAYER_FEMALE_GLB_URL;
        opts.palette = casualPalettes[glbWomanCount % casualPalettes.length];
        glbWomanCount++;
      } else if (isFemale) {
        opts.palette = casualPalettes[glbWomanCount % casualPalettes.length];
        glbWomanCount++;
      }
      this.createNPC(ix, iz, role, null, opts);
    }

    // 4. Spawn Escobar International Airport Security Guards on Vice Island
    this.spawnAirportGuards();

    // 5. Spawn Nightlife Club & Bar Women (Blender woman_lowpoly.glb, tipsy/party mood)
    this.spawnNightlifeClubWomen();
  }

  /**
   * Spawn glamorous Blender-rigged party/tipsy women outside Nightclubs & Bars.
   */
  spawnNightlifeClubWomen() {
    const clubPalettes = [
      { top: 0xff2a85, jacket: 0x1e1b4b, trim: 0xf472b6, bottom: 0x111827, hair: 0x1a1412, lips: 0xe11d48, shoes: 0xf43f5e },
      { top: 0xfef08a, jacket: 0x831843, trim: 0xfbbf24, bottom: 0x312e81, hair: 0xeab308, lips: 0xdc2626, shoes: 0xfacc15 },
      { top: 0x22d3ee, jacket: 0x3b0764, trim: 0xe879f9, bottom: 0x1e293b, hair: 0x7c2d12, lips: 0xf43f5e, shoes: 0x06b6d4 },
      { top: 0xfb7185, jacket: 0x0f172a, trim: 0xf43f5e, bottom: 0x334155, hair: 0x451a03, lips: 0xbe123c, shoes: 0xf8fafc },
      { top: 0xc084fc, jacket: 0x500724, trim: 0x38bdf8, bottom: 0x18181b, hair: 0x09090b, lips: 0xec4899, shoes: 0xf472b6 },
    ];
    let idx = 0;
    for (const venue of NIGHTLIFE_VENUES) {
      for (const spot of venue.hangoutSpots) {
        const ix = this.layout.nearestWalkIndex(spot.x);
        const iz = this.layout.nearestWalkIndex(spot.z);
        const pal = clubPalettes[idx % clubPalettes.length];
        idx++;
        const girl = this.createNPC(ix, iz, 'club_girl', { x: spot.x, z: spot.z }, {
          gender: 'female',
          glbUrl: ASSET_PACK_VERSION === 1 ? PLAYER_FEMALE_GLB_URL : undefined,
          palette: pal
        });
        girl.isClubRegular = true;
        girl.isTipsy = true;
        girl.homeVenue = venue;
        girl.homeSpot = { ...spot };
        girl.isMissionActor = true; // Keep stationed at club/bar without despawning
        girl.state = 'CLUB_HANGOUT';
        girl.rotationY = spot.yaw ?? 0;
        girl.mesh.rotation.y = girl.rotationY;
        girl._swayPhase = Math.random() * Math.PI * 2;
      }
    }
  }

  /**
   * Spawn dedicated Airport Security Guards stationed at the North Security Gatehouse,
   * Passenger Terminal drop-off, ATC Tower base, and Hangar apron.
   */
  spawnAirportGuards() {
    const guardPosts = [
      // North Security Gatehouse Checkpoint (-810, 8)
      { x: -816.5, z: 6.2, yaw: Math.PI },
      { x: -803.5, z: 6.2, yaw: Math.PI },
      // Passenger Terminal Entrance (-841, 61)
      { x: -841.5, z: 54.0, yaw: -Math.PI / 2 },
      { x: -841.5, z: 68.0, yaw: -Math.PI / 2 },
      // ATC Control Tower & Tarmac Apron (-820, 128)
      { x: -817.0, z: 128.0, yaw: -Math.PI / 2 },
      // Aircraft Hangar Bay Apron (-836, 198)
      { x: -836.0, z: 198.0, yaw: -Math.PI / 2 }
    ];

    for (const post of guardPosts) {
      const ix = this.layout.nearestWalkIndex(post.x);
      const iz = this.layout.nearestWalkIndex(post.z);
      const guard = this.createNPC(ix, iz, 'police', { x: post.x, z: post.z }, { gender: 'male' });
      guard.rotationY = post.yaw;
      guard.mesh.rotation.y = post.yaw;
      guard.state = 'AIRPORT_GUARD';
      guard.isAirportGuard = true;
      guard.isMissionActor = true; // Never recycle away when player is on Island 1
      guard.guardPost = { x: post.x, z: post.z, yaw: post.yaw };
    }
  }

  createNPC(ix, iz, role = 'civilian', explicitPos = null, humanoidOpts = {}) {
    let rigOpts = { role, ...humanoidOpts };
    if (role === 'beachgoer' || role === 'bikini') {
      rigOpts.gender = 'female';
      rigOpts.outfit = 'bikini';
    } else if (role === 'nightwalker' || role === 'hooker') {
      rigOpts.gender = 'female';
      rigOpts.outfit = 'night_hooker';
    }
    const rig = createHumanoid(rigOpts);
    const pt = explicitPos || this.layout.walkPoint(ix, iz);
    const y = this.layout.getGroundHeight(pt.x, pt.z);
    const pos = new THREE.Vector3(pt.x, y, pt.z);

    // Attach weapon to armed NPCs (gang / police / bodyguard)
    let weaponType = null;
    if (role === 'gang' || role === 'police' || role === 'bodyguard') {
      const isSmg = role === 'gang' && Math.random() < 0.45;
      weaponType = isSmg ? 'smg' : 'pistol';
      const gunGeo = isSmg
        ? new THREE.BoxGeometry(0.065, 0.16, 0.32)
        : new THREE.BoxGeometry(0.06, 0.11, 0.24);
      const gun = new THREE.Mesh(
        gunGeo,
        new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.8, roughness: 0.3 })
      );
      gun.position.set(0, -0.02, isSmg ? -0.12 : -0.10);
      rig.weaponSocket.add(gun);
    }

    rig.root.position.copy(pos);
    this.scene.add(rig.root);

    const nbs = this.layout.walkNeighbors(ix, iz);
    const next = nbs[Math.floor(Math.random() * nbs.length)] || [ix, iz];

    const npc = {
      rig,
      rigOpts,
      mesh: rig.root,
      role,
      weaponType,
      position: pos,
      velocity: new THREE.Vector3(),
      rotationY: Math.random() * Math.PI * 2,
      health: role === 'police' ? 120 : (role === 'bodyguard' ? 115 : (role === 'gang' ? 100 : 75)),
      maxHealth: role === 'police' ? 120 : (role === 'bodyguard' ? 115 : 100),
      state: role === 'police' ? 'COMBAT' : 'WALK',
      ix,
      iz,
      targetIx: next[0],
      targetIz: next[1],
      walkSpeed: 1.7 + Math.random() * 0.7,
      runSpeed: role === 'police' ? 5.8 : 5.2,
      stateTimer: 0,
      shootCooldown: 0.6 + Math.random() * 0.6,
      punchCooldown: 0,
      punchTimer: 0,
      dodgeTimer: 0,
      burstCount: 0
    };
    npc.brain = new NPCBrain(npc, role, this.layout);
    this.pedestrians.push(npc);
    return npc;
  }

  getNearbyExtortableBusinessman(playerPos, maxDist = 4.5) {
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (
        p.role === 'businessman' &&
        p.hasBriefcaseCash !== false &&
        p.health > 0 &&
        p.state !== 'DEAD' &&
        p.state !== 'RAGDOLL'
      ) {
        const d = p.position.distanceTo(playerPos);
        if (d < maxDist) return p;
      }
    }
    return null;
  }

  extortBusinessman(p, player, police, hud) {
    if (!p || p.role !== 'businessman' || p.hasBriefcaseCash === false || p.health <= 0) return 0;
    p.hasBriefcaseCash = false;
    if (p.rig && p.rig.briefcaseMesh) {
      p.rig.briefcaseMesh.visible = false;
    }
    const payout = 450 + Math.floor(Math.random() * 1150);
    player.addCash(payout);
    if (this.audio) this.audio.play('pickup', 1.0);
    if (hud) {
      hud.showToast(`BRIEFCASE EXTORTED! +$${payout.toLocaleString()} DIRTY CASH`);
    }
    if (this.events) {
      this.events.emit('economy:extortion', { amount: payout, position: p.position.clone() });
    }
    // Businessman panics and flees
    if (p.brain) p.brain.cleanup();
    p.state = 'FLEE';
    p.stateTimer = 14;
    // Alert paired bodyguard or nearby bodyguards to defend the executive
    for (const other of this.pedestrians) {
      if (other.role === 'bodyguard' && other.health > 0 && other.state !== 'DEAD') {
        if (other.vipOwner === p || other.position.distanceTo(p.position) < 28) {
          other.state = 'COMBAT';
          other.stateTimer = 25;
        }
      }
    }
    if (police) police.addCrime(1.2);
    return payout;
  }

  getNearbyInteractableNightwalker(playerPos, maxDist = 7.0) {
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (
        (p.role === 'nightwalker' || p.role === 'hooker' || (p.brain && p.brain.archetype === ARCHETYPES.NIGHTWALKER)) &&
        (p.state === 'WALK' || p.state === 'PERFORM_GOAL') &&
        p.health > 0
      ) {
        const d = p.position.distanceTo(playerPos);
        if (d < maxDist) return p;
      }
    }
    return null;
  }

  inviteNightwalkerIntoCar(p, car, player) {
    if (!p || !car || p.state === 'IN_PLAYER_CAR' || p.state === 'DEAD') return false;
    if (p.brain) p.brain.cleanup();
    p.state = 'IN_PLAYER_CAR';
    p.passengerCar = car;
    p.playerRef = player;
    p.serviceTimer = 0;
    p.rockTimer = 0;
    p.hasPaid = false;
    return true;
  }

  spawnOfficer(x, z) {
    const ix = this.layout.nearestWalkIndex(x);
    const iz = this.layout.nearestWalkIndex(z);
    return this.createNPC(ix, iz, 'police', { x, z });
  }

  /**
   * Spawn a stationary armed syndicate guard for story missions.
   * Holds position until player approaches or attacks, and carries an overhead 3D target marker.
   */
  spawnMissionGuard(x, z, rotationY = 0) {
    const ix = this.layout.nearestWalkIndex(x);
    const iz = this.layout.nearestWalkIndex(z);
    const npc = this.createNPC(ix, iz, 'gang', { x, z });
    npc.rotationY = rotationY;
    npc.mesh.rotation.y = rotationY;
    npc.state = 'GUARD';
    npc.health = 110;
    npc.maxHealth = 110;
    npc.isMissionActor = true;
    npc.isMissionTarget = true;
    npc.guardOrigin = new THREE.Vector3(x, npc.position.y, z);

    // Overhead crimson diamond indicator so player can track syndicate guards
    const markerGeo = new THREE.OctahedronGeometry(0.22, 0);
    const markerMat = new THREE.MeshBasicMaterial({ color: 0xff1744 });
    const marker = new THREE.Mesh(markerGeo, markerMat);
    marker.position.set(0, 2.25, 0);
    npc.mesh.add(marker);
    npc.targetMarker = marker;
    return npc;
  }

  clearMissionActors() {
    for (let i = this.pedestrians.length - 1; i >= 0; i--) {
      const p = this.pedestrians[i];
      if (p.isMissionActor && !p.isAirportGuard) {
        this.scene.remove(p.mesh);
        this.pedestrians.splice(i, 1);
      }
    }
  }

  /** Toggle a pulsing 3D witness alert indicator above an NPC calling 911. */
  setWitnessMarker(ped, visible) {
    if (!ped) return;
    if (!ped.witnessMarker && visible) {
      const geo = new THREE.OctahedronGeometry(0.16, 0);
      const mat = new THREE.MeshBasicMaterial({ color: 0xff3b1f });
      const marker = new THREE.Mesh(geo, mat);
      marker.position.set(0, 2.25, 0);
      ped.mesh.add(marker);
      ped.witnessMarker = marker;
    }
    if (ped.witnessMarker) {
      ped.witnessMarker.visible = !!visible;
    }
  }

  /** Alert nearby NPCs when a gunshot or explosion happens. */
  alertGunshot(origin, radius = 38, allowWitness = true) {
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (p.state === 'DEAD' || p.state === 'RAGDOLL' || p.state === 'IN_PLAYER_CAR' || p.state === 'CARRIED' || p.state === 'IN_TRUNK') continue;
      const d = p.position.distanceTo(origin);
      if (d > radius) continue;
      if (p.isCartelNPC) {
        if (p.onGunshotHeard) p.onGunshotHeard(p, origin, d);
        continue;
      }
      // In Multiplayer Freemode, ambient gang members flee gunfire instead of ambushing players
      if (p.role === 'police' || (p.role === 'gang' && (!this.isMultiplayer || p.isMissionActor))) {
        if (p.brain) p.brain.cleanup();
        this.setWitnessMarker(p, false);
        p.state = 'COMBAT';
        p.stateTimer = 14;
      } else if (
        p.brain &&
        p.state !== 'FLEE' &&
        p.state !== 'CALL_911' &&
        p.state !== 'HANDS_UP' &&
        p.state !== 'BRAWL'
      ) {
        p.brain.cleanup();
        p.brain.perceiveStimulus('GUNSHOT', origin, d, allowWitness);
      } else if (!p.brain) {
        p.state = 'FLEE';
        p.stateTimer = 9 + Math.random() * 4;
        const dx = p.position.x - origin.x, dz = p.position.z - origin.z;
        p.rotationY = yawFromDir(dx, dz);
      }
    }
  }

  /** Alert nearby bystanders to non-lethal disturbances (brawls, crashes) for curiosity/recording. */
  alertDisturbance(origin, radius = 22, type = 'BRAWL') {
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (p.role !== 'civilian' || !p.brain) continue;
      if (p.state !== 'WALK' && p.state !== 'PERFORM_GOAL') continue;
      const d = p.position.distanceTo(origin);
      if (d > radius || d < 3.0) continue;
      p.brain.cleanup();
      p.brain.perceiveStimulus(type, origin, d, false);
    }
  }

  damagePedestrian(ped, amount, knockDir = null, effects = null) {
    if (ped.state === 'DEAD' || ped.state === 'CARRIED' || ped.state === 'IN_TRUNK') return false;
    ped.health -= amount;
    if (ped.brain) ped.brain.cleanup();
    if (effects) {
      effects.createBloodSplatter(new THREE.Vector3(ped.position.x, ped.position.y + 1.1, ped.position.z));
    }

    if (ped.health <= 0) {
      this.killPedestrian(ped, knockDir);
      return true;
    }

    if (ped.isCartelNPC && ped.onDamaged) {
      ped.onDamaged(ped, amount, knockDir);
      return false;
    }

    // Surviving NPC reacts (in Multiplayer, gang retaliation is briefer so fights don't drag out)
    if (ped.role === 'gang' || ped.role === 'police') {
      ped.state = 'COMBAT';
      ped.stateTimer = this.isMultiplayer && ped.role === 'gang' ? 7 : 16;
    } else if (ped.brain && ped.brain.archetype === ARCHETYPES.HOTHEAD) {
      // Hothead civilians square up and brawl with fists!
      ped.state = 'BRAWL';
      ped.stateTimer = 16;
      ped.punchCooldown = 0.3;
    } else {
      ped.state = 'FLEE';
      ped.stateTimer = 10;
      if (knockDir) ped.rotationY = yawFromDir(knockDir.x, knockDir.z);
    }
    return false;
  }

  killPedestrian(ped, knockDir = null) {
    if (ped.state === 'DEAD') return;
    if (ped.brain) ped.brain.cleanup();
    this.setWitnessMarker(ped, false);
    ped.state = 'DEAD';
    ped.stateTimer = 35.0; // Extended corpse persistence for GTA 6 body-carry & trunk stowing
    ped.isDeadThrow = false;
    ped.carriedBy = null;
    ped.trunkVehicle = null;
    ped.mesh.rotation.x = -Math.PI / 2;
    ped.mesh.position.y = ped.position.y + 0.15;
    if (ped.targetMarker) ped.targetMarker.visible = false;

    // Spawn floating cash pickup customized by individual archetype & role
    const cash = ped.customCashDrop ?? (ped.brain ? ped.brain.dropCash : (ped.role === 'gang' ? 120 : 45));
    this.spawnCashPickup(ped.position.x, ped.position.z, cash, ped.position.y);
    if (ped.onKilled) ped.onKilled(ped);
    if (this.events) this.events.emit('npc:killed', { npc: ped });
  }

  /** Find the closest dead NPC body within reach for picking up onto the player's shoulder. */
  getNearbyCarryableCorpse(playerPos, maxDist = 2.4) {
    let best = null;
    let bestD = maxDist;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (p.state !== 'DEAD') continue;
      if (Math.abs(p.position.y - playerPos.y) > 1.8) continue;
      const d = Math.hypot(p.position.x - playerPos.x, p.position.z - playerPos.z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  /** Hoist a dead NPC body onto the player's right shoulder. */
  pickupCorpse(p, player) {
    if (!p || !player || p.state !== 'DEAD' || player.carriedCorpse) return false;
    p.state = 'CARRIED';
    p.carriedBy = player;
    p.trunkVehicle = null;
    p.stateTimer = 999;
    p.velocity.set(0, 0, 0);
    p._pickupStartPos = p.position.clone();
    p.mesh.visible = true;
    player.carriedCorpse = p;
    player.pickupTimer = 1.0; // Triggers premade Blender PickupBody hoist animation (~0.6s)
    if (this.audio) this.audio.play('bodyThud', 0.65);
    return true;
  }

  /** Physically hurl the currently carried NPC body forward with ragdoll tumbling. */
  throwCarriedCorpse(player, forceMultiplier = 1.0) {
    const p = player?.carriedCorpse;
    if (!p) return null;
    player.carriedCorpse = null;
    const fwdX = -Math.sin(player.rotationY);
    const fwdZ = -Math.cos(player.rotationY);
    p.carriedBy = null;
    p.trunkVehicle = null;
    p.state = 'RAGDOLL';
    p.isDeadThrow = true;
    p.stateTimer = 2.6;
    p.health = 0;
    p.mesh.visible = true;
    p.position.set(
      player.position.x + fwdX * 0.75,
      player.position.y + 1.25,
      player.position.z + fwdZ * 0.75
    );
    p.mesh.rotation.order = 'XYZ';
    const throwSpeed = 7.2 * forceMultiplier;
    p.velocity.set(
      fwdX * throwSpeed + player.velocity.x * 0.55,
      3.8 * forceMultiplier,
      fwdZ * throwSpeed + player.velocity.z * 0.55
    );
    p.mesh.position.copy(p.position);
    if (this.audio) this.audio.play('bodyThud', 0.85);
    return p;
  }

  /** Load the player's carried body into a vehicle's rear trunk or pickup bed. */
  stowCarriedCorpseInVehicle(player, vehicle) {
    const p = player?.carriedCorpse;
    if (!p || !vehicle) return false;
    if (!vehicle.stowBodyInTrunk(p)) return false;
    player.carriedCorpse = null;
    if (this.audio) this.audio.play('trunkLatch', 0.9);
    return true;
  }

  /** Pull a stowed body out of a vehicle trunk directly onto the player's shoulder. */
  pullBodyFromVehicleToShoulder(player, vehicle) {
    if (!player || !vehicle || player.carriedCorpse) return null;
    const p = vehicle.removeBodyFromTrunk();
    if (!p) return null;
    p.state = 'CARRIED';
    p.carriedBy = player;
    p.stateTimer = 999;
    p.mesh.visible = true;
    player.carriedCorpse = p;
    if (this.audio) this.audio.play('trunkLatch', 0.9);
    return p;
  }

  /** Dump a stowed body straight out the rear of a vehicle onto the ground/road. */
  dumpBodyFromVehicle(vehicle) {
    if (!vehicle) return null;
    const p = vehicle.removeBodyFromTrunk();
    if (!p) return null;
    const fwdX = -Math.sin(vehicle.rotationY);
    const fwdZ = -Math.cos(vehicle.rotationY);
    p.state = 'RAGDOLL';
    p.isDeadThrow = true;
    p.stateTimer = 2.0;
    p.health = 0;
    p.mesh.visible = true;
    p.position.set(
      vehicle.position.x - fwdX * (vehicle.halfL + 0.5),
      vehicle.position.y + 0.85,
      vehicle.position.z - fwdZ * (vehicle.halfL + 0.5)
    );
    p.velocity.set(-fwdX * 3.8, 2.2, -fwdZ * 3.8);
    p.mesh.position.copy(p.position);
    if (this.audio) this.audio.play('trunkLatch', 0.85);
    return p;
  }

  spawnCashPickup(x, z, amount = 50, explicitY = null) {
    const y = (explicitY !== null ? explicitY : this.layout.getGroundHeight(x, z)) + 0.35;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.18, 0.26),
      new THREE.MeshStandardMaterial({ color: 0x2ecc71, emissive: 0x145a32, roughness: 0.4 })
    );
    mesh.position.set(x + (Math.random() - 0.5) * 0.5, y, z + (Math.random() - 0.5) * 0.5);
    this.scene.add(mesh);
    this.pickups.push({ mesh, position: mesh.position, amount, ttl: 25 });
  }

  update(dt, player, allCars, effects, onVehicleHitPed, sky = null, props = null, cityGen = null) {
    const playerPos = player.position;
    if (this.globalVoiceCooldown > 0) this.globalVoiceCooldown -= dt;
    if (this.voiceManager) this.voiceManager.update(dt);

    // 1. Cash pickup collection & animation
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.ttl -= dt;
      pk.mesh.rotation.y += dt * 2.5;
      if (pk.position.distanceTo(playerPos) < 2.0 && !player.inVehicle) {
        player.addCash(pk.amount);
        if (this.audio) this.audio.play('pickup', 0.9);
        this.scene.remove(pk.mesh);
        this.pickups.splice(i, 1);
      } else if (pk.ttl <= 0) {
        this.scene.remove(pk.mesh);
        this.pickups.splice(i, 1);
      }
    }

    // 2. Update every pedestrian
    for (let i = this.pedestrians.length - 1; i >= 0; i--) {
      const p = this.pedestrians[i];
      if (p._bumpCooldown > 0) p._bumpCooldown -= dt;
      if (p._reactionCooldown > 0) p._reactionCooldown -= dt;

      // Distance LODs: cull shadow casting beyond 45m & throttle distant AnimationMixer updates
      const dxLod = p.position.x - playerPos.x;
      const dzLod = p.position.z - playerPos.z;
      const d2Lod = dxLod * dxLod + dzLod * dzLod;
      if (p.rig) {
        setHumanoidShadowCasting(p.rig, d2Lod < 2025);
        p.rig.lodInterval = d2Lod < 2500 ? 0 : (d2Lod < 7225 ? 0.04 : 0.08);
      }

      // Handle corpse carried over the player's right shoulder (Fireman's Carry)
      if (p.state === 'CARRIED') {
        if (!player.isAlive || player.inVehicle || player.carriedCorpse !== p) {
          p.state = 'DEAD';
          p.stateTimer = 30.0;
          p.carriedBy = null;
          p.mesh.rotation.order = 'XYZ';
          p.mesh.rotation.set(-Math.PI / 2, p.rotationY, 0);
          p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z);
          p.mesh.position.set(p.position.x, p.position.y + 0.15, p.position.z);
          continue;
        }
        const yaw = player.rotationY;
        const fwdX = -Math.sin(yaw);
        const fwdZ = -Math.cos(yaw);
        const rightX = Math.cos(yaw);
        const rightZ = -Math.sin(yaw);
        const bob = player.isMoving ? Math.abs(Math.sin(performance.now() * 0.011)) * 0.04 : 0;

        // Place corpse WAIST (local y = 0.78m from feet) directly on top of player's right shoulder.
        // With Euler order 'YXZ' and rotation(-PI/2, yaw + PI, 0), the inverted-U horseshoe pose
        // drapes the torso, head & arms straight down behind the player's back and legs straight down the chest!
        const waistFromFeet = 0.78;
        const targetX = player.position.x + rightX * 0.23 + fwdX * (waistFromFeet - 0.04);
        const targetY = player.position.y + 1.48 + bob;
        const targetZ = player.position.z + rightZ * 0.23 + fwdZ * (waistFromFeet - 0.04);

        // Smoothly interpolate corpse upward from ground during the 0.6s Blender PickupBody hoist
        const hoistRaw = player.pickupTimer > 0 ? Math.max(0, Math.min(1, (1 - player.pickupTimer - 0.30) / 0.70)) : 1;
        const hoist = hoistRaw * hoistRaw * (3 - 2 * hoistRaw);
        if (hoist < 1 && p._pickupStartPos) {
          p.position.set(
            p._pickupStartPos.x + (targetX - p._pickupStartPos.x) * hoist,
            p._pickupStartPos.y + 0.15 + (targetY - (p._pickupStartPos.y + 0.15)) * hoist,
            p._pickupStartPos.z + (targetZ - p._pickupStartPos.z) * hoist
          );
        } else {
          p.position.set(targetX, targetY, targetZ);
        }

        p.rotationY = yaw;
        p.mesh.visible = true;
        p.mesh.position.copy(p.position);
        p.mesh.rotation.order = 'YXZ';
        p.mesh.rotation.set(-Math.PI * 0.5, yaw + Math.PI, 0.08);
        animateHumanoid(p.rig, dt, { carried: true, moving: player.isMoving });
        continue;
      }

      // Handle corpse stowed inside a vehicle trunk or open pickup truck bed
      if (p.state === 'IN_TRUNK') {
        const car = p.trunkVehicle;
        if (!car || car.isDestroyed) {
          p.trunkVehicle = null;
          p.state = 'DEAD';
          p.stateTimer = 25.0;
          p.mesh.visible = true;
          p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z);
          p.mesh.position.set(p.position.x, p.position.y + 0.15, p.position.z);
          p.mesh.rotation.set(-Math.PI / 2, p.rotationY, 0);
          continue;
        }
        const cRot = car.rotationY;
        const fwdX = -Math.sin(cRot);
        const fwdZ = -Math.cos(cRot);
        const rightX = Math.cos(cRot);
        const rightZ = -Math.sin(cRot);
        const slot = p.trunkSlot || 0;
        if (car.spec && car.spec.isPickup) {
          // Open pickup cargo bed: render bodies visibly lying in the rear bed with suspension bounce!
          const localX = slot === 0 ? -0.34 : (slot === 1 ? 0.34 : 0.0);
          const localZ = slot === 2 ? 1.05 : 1.38; // +Z is rear in vehicle local space
          const bedBounce = Math.abs(car.speed) > 1.5 ? Math.sin(performance.now() * 0.018 + slot * 2.1) * 0.025 : 0;
          const bedY = car.position.y + (car.spec.chassisH || 0.64) + 0.22 + (slot === 2 ? 0.18 : 0) + bedBounce;
          p.position.set(
            car.position.x + rightX * localX - fwdX * localZ,
            bedY,
            car.position.z + rightZ * localX - fwdZ * localZ
          );
          p.mesh.visible = true;
          p.mesh.position.copy(p.position);
          p.mesh.rotation.order = 'XYZ';
          p.mesh.rotation.set(-Math.PI / 2, cRot + (slot === 0 ? 0.14 : (slot === 1 ? -0.16 : 0.45)), 0);
          animateHumanoid(p.rig, dt, { sunbathing: true, sunbathePose: 'SUPINE', moving: false });
        } else {
          // Enclosed car trunk: concealed inside rear compartment
          p.position.set(
            car.position.x - fwdX * (car.halfL * 0.65),
            car.position.y + 0.5,
            car.position.z - fwdZ * (car.halfL * 0.65)
          );
          p.mesh.visible = false;
        }
        continue;
      }

      // Handle NPC waiting neatly at a Vice-Dale Metro Mule bus stop shelter
      if (p.state === 'WAIT_BUS') {
        const slot = p.busQueueSlot;
        p.busWaitTimer = (p.busWaitTimer || 0) - dt;
        if (!slot || p.busWaitTimer <= 0) {
          if (slot && slot.occupiedBy === p) slot.occupiedBy = null;
          p.busQueueSlot = null;
          p.busStopId = null;
          p.state = 'WALK';
          continue;
        }
        const dx = slot.x - p.position.x;
        const dz = slot.z - p.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.22) {
          const step = Math.min(dist, (p.walkSpeed || 1.8) * dt);
          p.position.x += (dx / dist) * step;
          p.position.z += (dz / dist) * step;
          p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z);
          p.rotationY = Math.atan2(-dx, -dz);
          p.mesh.position.copy(p.position);
          p.mesh.rotation.set(0, p.rotationY, 0);
          animateHumanoid(p.rig, dt, { moving: true, speed: p.walkSpeed || 1.8 });
        } else {
          p.position.set(slot.x, this.layout.getGroundHeight(slot.x, slot.z), slot.z);
          p.rotationY = slot.yaw;
          p.mesh.position.copy(p.position);
          p.mesh.rotation.set(0, p.rotationY, 0);
          animateHumanoid(p.rig, dt, {
            sitting: !!slot.isBench,
            checkingPhone: !slot.isBench && ((p.busWaitTimer % 11) < 4.5)
          });
        }
        continue;
      }

      // Handle NPC seated visibly inside a moving public bus
      if (p.state === 'RIDING_BUS') {
        if (!p.ridingBusUnit || !p.ridingBusUnit.vehicle || p.ridingBusUnit.vehicle.isDestroyed) {
          p.ridingBusUnit = null;
          p.state = 'FLEE';
          p.stateTimer = 8.0;
          p.mesh.visible = true;
          continue;
        }
        animateHumanoid(p.rig, dt, { sitting: true });
        continue;
      }

      // Handle passenger riding in player vehicle (classic GTA car pickup)
      if (p.state === 'IN_PLAYER_CAR') {
        const car = p.passengerCar;
        if (!car || car.isDestroyed || !player.isAlive || !player.inVehicle || player.currentVehicle !== car) {
          // Passenger dismounts immediately if vehicle exited, destroyed, or player wasted
          p.state = 'WALK';
          p.mesh.visible = true;
          if (car && car.mesh) {
            car.mesh.rotation.z = 0;
            car.mesh.rotation.x = 0;
          }
          p.passengerCar = null;
          p.playerRef = null;
          p.position.set(p.position.x, this.layout.getGroundHeight(p.position.x, p.position.z), p.position.z);
          continue;
        }

        // Fasten into right-hand passenger seat
        const cRot = car.rotationY;
        const rightX = Math.cos(cRot), rightZ = -Math.sin(cRot);
        const fwdX = -Math.sin(cRot), fwdZ = -Math.cos(cRot);
        p.position.set(
          car.position.x + rightX * 0.62 + fwdX * 0.15,
          car.position.y + 0.30,
          car.position.z + rightZ * 0.62 + fwdZ * 0.15
        );
        p.rotationY = cRot;
        p.mesh.position.copy(p.position);
        p.mesh.rotation.set(0, cRot, 0);
        p.mesh.visible = true;
        animateHumanoid(p.rig, dt, { sitting: true });

        const carSpeed = Math.abs(car.speed);
        // When stopped or parked in a secluded or quiet spot:
        if (carSpeed < 0.9) {
          p.serviceTimer = (p.serviceTimer || 0) + dt;
          p.rockTimer = (p.rockTimer || 0) + dt;
          // Rock the car suspension rhythmically!
          car.mesh.rotation.z = Math.sin(p.rockTimer * 12.0) * 0.055;
          car.mesh.rotation.x = Math.cos(p.rockTimer * 8.5) * 0.025;

          if (p.serviceTimer >= 3.6 && !p.hasPaid) {
            p.hasPaid = true;
            car.mesh.rotation.z = 0;
            car.mesh.rotation.x = 0;

            if (player.cash >= 50) {
              player.addCash(-50);
              // Classic GTA Overheal Boost: restores and boosts health up to 125 HP!
              player.health = 125;
              player.maxHealth = 125;
              if (this.events) {
                this.events.emit('hud:prompt', { text: 'HEALTH RESTORED TO 125 HP! (-$50)', duration: 4.0 });
              }
              if (this.audio) this.audio.play('pickup', 0.85);
            }

            // Passenger dismounts outside passenger door on curb
            p.state = 'PERFORM_GOAL';
            p.passengerCar = null;
            p.playerRef = null;
            p.position.set(
              car.position.x + rightX * 1.85,
              this.layout.getGroundHeight(car.position.x + rightX * 1.85, car.position.z + rightZ * 1.85),
              car.position.z + rightZ * 1.85
            );
            p.mesh.position.copy(p.position);
            p.rotationY = cRot + Math.PI / 2;
            p.mesh.rotation.set(0, p.rotationY, 0);
            if (p.brain) {
              p.brain.startActivity('DISMOUNT_WAVE', 2.8);
            }
          }
        } else {
          // Driving: reset rocking timer
          p.rockTimer = 0;
          car.mesh.rotation.z = 0;
          car.mesh.rotation.x = 0;
        }
        continue;
      }

      // Check vehicle-vs-pedestrian impacts and near-miss car evasion
      if (p.state !== 'DEAD' && p.state !== 'RAGDOLL' && allCars) {
        for (let c = 0; c < allCars.length; c++) {
          const car = allCars[c];
          if (Math.abs(p.position.y - car.position.y) > 2.6) continue;
          const carSpeed = Math.abs(car.speed);
          if (carSpeed < 3.2) continue;
          const dx = p.position.x - car.position.x;
          const dz = p.position.z - car.position.z;
          const d2 = dx * dx + dz * dz;

          // Direct collision hit
          if (d2 < (car.halfW + 0.55) ** 2 && carSpeed >= 4.5) {
            // Friendly police cars nudge foot officers out of the way instead of running them over
            if (p.role === 'police' && car.driver === 'police') {
              const d = Math.hypot(dx, dz) || 1;
              p.position.x += (dx / d) * 1.4;
              p.position.z += (dz / d) * 1.4;
              continue;
            }
            // Launch ragdoll!
            if (p.brain) p.brain.cleanup();
            this.setWitnessMarker(p, false);
            p.state = 'RAGDOLL';
            p.stateTimer = 2.2;
            const d = Math.hypot(dx, dz) || 1;
            const launch = Math.min(carSpeed * 0.85, 22);
            p.velocity.set((dx / d) * launch, 5.5 + Math.min(carSpeed * 0.25, 6), (dz / d) * launch);
            p.health -= carSpeed * 4.5;
            if (onVehicleHitPed) onVehicleHitPed(p, car);
            break;
          }

          // Near-miss car avoidance: all walking/idle pedestrians sidestep oncoming reckless cars
          if (d2 < 9.0 * 9.0 && (p.state === 'WALK' || p.state === 'PERFORM_GOAL')) {
            const cFwdX = -Math.sin(car.rotationY) * Math.sign(car.speed);
            const cFwdZ = -Math.cos(car.rotationY) * Math.sign(car.speed);
            const ahead = dx * cFwdX + dz * cFwdZ;
            if (ahead > 0.5 && ahead < 8.2) {
              const cRightX = -cFwdZ, cRightZ = cFwdX;
              const side = (dx * cRightX + dz * cRightZ) >= 0 ? 1 : -1;
              p.position.x += cRightX * side * 4.5 * dt;
              p.position.z += cRightZ * side * 4.5 * dt;

              // If nearly run over by player, hothead civilians get enraged!
              if (
                car.driver === 'player' &&
                p.brain &&
                p.brain.archetype === ARCHETYPES.HOTHEAD &&
                p.state === 'WALK'
              ) {
                p.state = 'BRAWL';
                p.stateTimer = 14;
                p.punchCooldown = 0.4;
              }
            }
          }
        }
      }

      if (p.state === 'DEAD') {
        p.stateTimer -= dt;
        if (p.stateTimer <= 0) {
          if (p.isAirportGuard && p.guardPost) {
            // Respawn Airport Security Guard back at their checkpoint station
            p.health = p.maxHealth;
            p.state = 'AIRPORT_GUARD';
            p.position.set(p.guardPost.x, this.layout.getGroundHeight(p.guardPost.x, p.guardPost.z), p.guardPost.z);
            p.rotationY = p.guardPost.yaw;
            p.mesh.rotation.set(0, p.rotationY, 0);
            p.mesh.position.copy(p.position);
          } else if (p.isClubRegular && p.homeSpot) {
            p.health = p.maxHealth;
            p.state = 'CLUB_HANGOUT';
            p.position.set(p.homeSpot.x, this.layout.getGroundHeight(p.homeSpot.x, p.homeSpot.z), p.homeSpot.z);
            p.rotationY = p.homeSpot.yaw || 0;
            p.mesh.rotation.set(0, p.rotationY, 0);
            p.mesh.position.copy(p.position);
          } else if (p.isClubRegular) {
            p.state = 'FLEE';
            p.stateTimer = 8;
          } else if (p.isMissionActor) {
            this.scene.remove(p.mesh);
            this.pedestrians.splice(i, 1);
          } else {
            this.recyclePedestrian(p, playerPos, sky);
          }
        }
        continue;
      }

      if (p.state === 'RAGDOLL') {
        p.velocity.y -= 20 * dt;
        p.position.addScaledVector(p.velocity, dt);
        if (this.colliders) this.colliders.resolveCircle(p.position, 0.38, 1.6);
        p.mesh.rotation.x += 7 * dt;
        p.mesh.rotation.z += 5 * dt;

        // If a thrown dead body slams into a living pedestrian, scare/provoke them!
        if (p.isDeadThrow && Math.hypot(p.velocity.x, p.velocity.z) > 2.2) {
          for (let j = 0; j < this.pedestrians.length; j++) {
            const other = this.pedestrians[j];
            if (other === p || other.state === 'DEAD' || other.state === 'RAGDOLL' || other.state === 'CARRIED' || other.state === 'IN_TRUNK') continue;
            const dHit = Math.hypot(other.position.x - p.position.x, other.position.z - p.position.z);
            if (dHit < 1.15 && Math.abs(other.position.y - p.position.y) < 1.4) {
              if (other.brain) other.brain.cleanup();
              other.state = (other.brain && other.brain.archetype === ARCHETYPES.HOTHEAD) ? 'BRAWL' : 'FLEE';
              other.stateTimer = 10;
            }
          }
        }

        const gy = this.layout.getGroundHeight(p.position.x, p.position.z, p.position.y);
        // Check ocean / deep water disposal for thrown bodies!
        const inOcean = gy <= -0.22 || p.position.y <= -0.25;
        const inParkPond = this.layout.isInParkPond && this.layout.isInParkPond(p.position.x, p.position.z);
        if (p.isDeadThrow && (inOcean || inParkPond) && p.position.y <= gy + 0.35) {
          if (this.audio) this.audio.play('waterSplash', 0.95);
          if (this.events) {
            this.events.emit('body:disposed', { method: 'water', position: p.position.clone() });
          }
          p.isDeadThrow = false;
          this.recyclePedestrian(p, playerPos, sky);
          continue;
        }

        if (p.position.y <= gy) {
          p.position.y = gy;
          if (Math.hypot(p.velocity.x, p.velocity.z) > 2.5 && this.audio && !p._landedThud) {
            p._landedThud = true;
            this.audio.play('bodyThud', 0.55);
          }
          p.velocity.x *= 0.6;
          p.velocity.z *= 0.6;
          p.velocity.y = 0;
        }
        p.mesh.position.copy(p.position);
        p.stateTimer -= dt;
        if (p.stateTimer <= 0 || (p.isDeadThrow && p.position.y <= gy + 0.02 && Math.hypot(p.velocity.x, p.velocity.z) < 0.35)) {
          p._landedThud = false;
          p.mesh.rotation.set(0, p.rotationY, 0);
          if (p.isDeadThrow || p.health <= 0) {
            // Check Industrial Zone disposal bonus
            const inIndustrial = p.isDeadThrow && p.position.x > 210 && p.position.x < 405 && p.position.z > 140 && p.position.z < 405;
            if (inIndustrial) {
              if (this.events) {
                this.events.emit('body:disposed', { method: 'industrial', position: p.position.clone() });
              }
              p.isDeadThrow = false;
              this.recyclePedestrian(p, playerPos, sky);
              continue;
            }
            p.isDeadThrow = false;
            p.state = 'DEAD';
            p.stateTimer = 35.0;
            p.mesh.rotation.set(-Math.PI / 2, p.rotationY, 0);
            p.mesh.position.y = p.position.y + 0.15;
          } else if (p.isClubRegular && p.homeSpot) {
            p.health = p.maxHealth;
            p.state = 'CLUB_HANGOUT';
            p.position.set(p.homeSpot.x, this.layout.getGroundHeight(p.homeSpot.x, p.homeSpot.z), p.homeSpot.z);
            p.rotationY = p.homeSpot.yaw || 0;
            p.mesh.rotation.set(0, p.rotationY, 0);
            p.mesh.position.copy(p.position);
          } else if (p.isClubRegular) {
            p.state = 'FLEE';
            p.stateTimer = 8;
          } else if (p.isMissionActor) {
            p.state = 'COMBAT';
            p.stateTimer = 60;
          } else {
            p.state = 'FLEE';
            p.stateTimer = 8;
          }
        }
        continue;
      }

      // Recycle far-away ambient NPCs closer to player (never recycle mission actors)
      const distToPlayer = Math.hypot(p.position.x - playerPos.x, p.position.z - playerPos.z);
      if (distToPlayer > 190 && p.role !== 'police' && !p.isMissionActor) {
        this.recyclePedestrian(p, playerPos, sky);
        continue;
      }

      if (p.targetMarker && p.targetMarker.visible) {
        p.targetMarker.rotation.y += dt * 3.2;
        p.targetMarker.position.y = 2.22 + Math.sin(performance.now() * 0.006) * 0.12;
      }

      if (p.isCartelNPC) continue;

      // Witness & Police reaction when player is openly carrying a dead body in public
      if (
        player.isCarryingBody &&
        !player.inVehicle &&
        player.isAlive &&
        p._reactionCooldown <= 0 &&
        (p.state === 'WALK' || p.state === 'PERFORM_GOAL')
      ) {
        if (p.role === 'police' && distToPlayer < 22.0) {
          const hasLOS = !this.colliders || this.colliders.hasLineOfSight(
            p.position.x, p.position.y + 1.35, p.position.z,
            playerPos.x, playerPos.y + 1.25, playerPos.z
          );
          if (hasLOS) {
            p._reactionCooldown = 4.0;
            p.state = 'COMBAT';
            p.stateTimer = 25;
            if (this.policeRef) this.policeRef.addCrime(1.0);
          }
        } else if (p.role === 'civilian' && distToPlayer < 13.5) {
          const hasLOS = !this.colliders || this.colliders.hasLineOfSight(
            p.position.x, p.position.y + 1.35, p.position.z,
            playerPos.x, playerPos.y + 1.25, playerPos.z
          );
          if (hasLOS) {
            p._reactionCooldown = 6.0;
            if (p.brain) p.brain.cleanup();
            const hasActiveCaller = this.pedestrians.some((other) => other.state === 'CALL_911');
            if (!hasActiveCaller && Math.random() < 0.38) {
              p.state = 'CALL_911';
              p.stateTimer = 4.5;
              this.setWitnessMarker(p, true);
            } else {
              p.state = 'FLEE';
              p.stateTimer = 9 + Math.random() * 4;
              p.rotationY = yawFromDir(p.position.x - playerPos.x, p.position.z - playerPos.z);
            }
          }
        }
      }

      // Player Weapon Aim Intimidation Check (aiming gun at unarmed civilians, including witnesses calling 911!)
      if (
        player.isAiming &&
        !player.inVehicle &&
        player.isAlive &&
        (p.state === 'WALK' ||
          p.state === 'PERFORM_GOAL' ||
          p.state === 'CLUB_HANGOUT' ||
          p.state === 'FLIRT_CHAT' ||
          p.state === 'RECORD_EVENT' ||
          p.state === 'REACT_DELAY' ||
          p.state === 'CALL_911') &&
        (p.role === 'civilian' || p.role === 'club_girl') &&
        distToPlayer < 12.0
      ) {
        const pFwdX = -Math.sin(player.rotationY);
        const pFwdZ = -Math.cos(player.rotationY);
        const dx = p.position.x - playerPos.x;
        const dz = p.position.z - playerPos.z;
        const dot = (dx * pFwdX + dz * pFwdZ) / distToPlayer;
        if (dot > 0.68) {
          const hasLOS = !this.colliders || this.colliders.hasLineOfSight(
            playerPos.x, playerPos.y + 1.2, playerPos.z,
            p.position.x, p.position.y + 1.2, p.position.z
          );
          if (hasLOS) {
            if (p.brain) p.brain.cleanup();
            this.setWitnessMarker(p, false);
            if (p.brain && p.brain.archetype === ARCHETYPES.HOTHEAD) {
              p.state = 'BRAWL';
              p.stateTimer = 14;
              p.punchCooldown = 0.2;
            } else {
              p.state = 'HANDS_UP';
              p.stateTimer = 2.4 + Math.random() * 1.2;
              p.rotationY = yawFromDir(-dx, -dz);
            }
          }
        }
      }

      // State: REACT_DELAY (Staggered cognitive perception before choosing reaction)
      if (p.state === 'REACT_DELAY') {
        const stim = p.brain && p.brain.pendingStimulus;
        if (!stim) {
          p.state = 'WALK';
        } else {
          const dx = stim.origin.x - p.position.x;
          const dz = stim.origin.z - p.position.z;
          p.rotationY = lerpAngle(p.rotationY, yawFromDir(dx, dz), damp(10, dt));
          stim.timer -= dt;
          if (stim.timer <= 0) {
            const hasActiveCaller = this.pedestrians.some((other) => other.state === 'CALL_911');
            p.brain.resolveStimulus(hasActiveCaller);
            if (p.state === 'CALL_911') {
              this.setWitnessMarker(p, true);
            }
          }
        }
        p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z);
        p.mesh.position.copy(p.position);
        p.mesh.rotation.set(0, p.rotationY, 0);
        animateHumanoid(p.rig, dt, { moving: false, lookYaw: 0 });
        continue;
      }

      // State: CALL_911 (Witness dialing emergency services — interruptible by aiming/assault)
      if (p.state === 'CALL_911') {
        p.stateTimer -= dt;
        if (p.witnessMarker) {
          p.witnessMarker.rotation.y += dt * 4.5;
          p.witnessMarker.position.y = 2.25 + Math.sin(performance.now() * 0.01) * 0.08;
        }
        if (p.stateTimer <= 0) {
          this.setWitnessMarker(p, false);
          if (this.onWitnessReport) {
            this.onWitnessReport(p);
          } else if (this.events) {
            this.events.emit('witness:report', p);
          }
          p.state = 'FLEE';
          p.stateTimer = 8 + Math.random() * 4;
          const dx = p.position.x - playerPos.x;
          const dz = p.position.z - playerPos.z;
          p.rotationY = yawFromDir(dx, dz);
        }
        p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z);
        p.mesh.position.copy(p.position);
        p.mesh.rotation.set(0, p.rotationY, 0);
        animateHumanoid(p.rig, dt, { checkingPhone: true });
        continue;
      }

      // State: RECORD_EVENT (Curious bystander filming street drama on smartphone)
      if (p.state === 'RECORD_EVENT') {
        p.stateTimer -= dt;
        const target = p.brain ? p.brain.recordTarget : playerPos;
        const dx = target.x - p.position.x;
        const dz = target.z - p.position.z;
        p.rotationY = lerpAngle(p.rotationY, yawFromDir(dx, dz), damp(8, dt));

        // If danger gets too close while player is armed/aiming, abandon filming and flee!
        if (distToPlayer < 7.5 && player.isAiming) {
          p.state = 'FLEE';
          p.stateTimer = 8 + Math.random() * 4;
          p.rotationY = yawFromDir(p.position.x - playerPos.x, p.position.z - playerPos.z);
        } else if (p.stateTimer <= 0) {
          p.state = 'WALK';
        }
        p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z);
        p.mesh.position.copy(p.position);
        p.mesh.rotation.set(0, p.rotationY, 0);
        animateHumanoid(p.rig, dt, {
          checkingPhone: true,
          lookYaw: Math.sin(performance.now() * 0.0025) * 0.2
        });
        continue;
      }

      // State: KISSING (Position, yaw & kissProgress driven by RomanceSystem)
      if (p.state === 'KISSING') {
        p.mesh.position.copy(p.position);
        p.mesh.rotation.set(0, p.rotationY, 0);
        animateHumanoid(p.rig, dt, {
          kissing: true,
          kissRole: 'receiver',
          kissProgress: p.kissProgress || 0
        });
        continue;
      }

      // State: FLIRT_CHAT (Conversing with player before kiss decision)
      if (p.state === 'FLIRT_CHAT') {
        const dx = playerPos.x - p.position.x;
        const dz = playerPos.z - p.position.z;
        p.rotationY = lerpAngle(p.rotationY, yawFromDir(dx, dz), damp(10, dt));
        p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z);
        p.mesh.position.copy(p.position);
        p.mesh.rotation.set(0, p.rotationY, 0);
        if (p.speakFlirtTimer > 0) p.speakFlirtTimer = Math.max(0, p.speakFlirtTimer - dt);
        animateHumanoid(p.rig, dt, {
          flirting: !(p.speakFlirtTimer > 0),
          talking: p.speakFlirtTimer > 0,
          sassyIdle: p.isClubRegular
        });
        continue;
      }

      // State: REJECT_SLAP (Comedy slap reaction when rejecting an unwanted kiss ask)
      if (p.state === 'REJECT_SLAP') {
        p.rejectSlapTimer = Math.max(0, (p.rejectSlapTimer || 0) - dt * 1.15);
        const dx = playerPos.x - p.position.x;
        const dz = playerPos.z - p.position.z;
        p.rotationY = lerpAngle(p.rotationY, yawFromDir(dx, dz), damp(12, dt));
        p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z);
        p.mesh.position.copy(p.position);
        p.mesh.rotation.set(0, p.rotationY, 0);
        animateHumanoid(p.rig, dt, {
          rejectSlapTimer: p.rejectSlapTimer
        });
        if (p.rejectSlapTimer <= 0) {
          p.state = p.isClubRegular ? 'CLUB_HANGOUT' : 'WALK';
        }
        continue;
      }

      // State: CLUB_HANGOUT (Tipsy / party women hanging out outside Nightclubs & Bars)
      if (p.state === 'CLUB_HANGOUT') {
        let clubMoving = false;
        if (p.homeSpot) {
          const hdx = p.homeSpot.x - p.position.x;
          const hdz = p.homeSpot.z - p.position.z;
          const hDist = Math.hypot(hdx, hdz);
          if (hDist > 2.4) {
            clubMoving = true;
            p.rotationY = lerpAngle(p.rotationY, yawFromDir(hdx, hdz), damp(6, dt));
            p.position.x += -Math.sin(p.rotationY) * 1.45 * dt;
            p.position.z += -Math.cos(p.rotationY) * 1.45 * dt;
            if (this.colliders) this.colliders.resolveCircle(p.position, 0.36, 1.7);
          } else if (distToPlayer < 4.8 && !player.inVehicle && player.isAlive) {
            // Turn warmly toward nearby player
            p.rotationY = lerpAngle(p.rotationY, yawFromDir(playerPos.x - p.position.x, playerPos.z - p.position.z), damp(5, dt));
          } else {
            const swayYaw = (p.homeSpot.yaw || 0) + Math.sin(performance.now() * 0.0012 + (p._swayPhase || 0)) * 0.25;
            p.rotationY = lerpAngle(p.rotationY, swayYaw, damp(3, dt));
          }
        }
        p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z);
        p.mesh.position.copy(p.position);
        p.mesh.rotation.set(0, p.rotationY, 0);
        animateHumanoid(p.rig, dt, {
          moving: clubMoving,
          flirting: !clubMoving,
          sassyIdle: !clubMoving
        });
        continue;
      }

      // State: HANDS_UP (Surrendering to player's aimed weapon)
      if (p.state === 'HANDS_UP') {
        p.stateTimer -= dt;
        if (p.brain) p.brain.cleanup();
        if (p.stateTimer <= 0) {
          // Break into panicked sprint away
          p.state = 'FLEE';
          p.stateTimer = 8 + Math.random() * 4;
          const dx = p.position.x - playerPos.x;
          const dz = p.position.z - playerPos.z;
          p.rotationY = yawFromDir(dx, dz);
        }
        p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z);
        p.mesh.position.copy(p.position);
        p.mesh.rotation.set(0, p.rotationY, 0);
        animateHumanoid(p.rig, dt, { handsUp: true });
        continue;
      }

      // State: BRAWL (Hothead unarmed melee fist-fighting)
      if (p.state === 'BRAWL') {
        p.stateTimer -= dt;
        if (p.punchCooldown > 0) p.punchCooldown -= dt;
        if (p.punchTimer > 0) p.punchTimer -= dt;

        const dx = playerPos.x - p.position.x;
        const dz = playerPos.z - p.position.z;
        const dist = Math.hypot(dx, dz);
        p.rotationY = lerpAngle(p.rotationY, yawFromDir(dx, dz), damp(10, dt));

        let moving = false;
        let sprinting = false;

        if (!player.isAlive || player.inVehicle || p.stateTimer <= 0 || dist > 26) {
          p.state = 'WALK';
          p.punchTimer = 0;
        } else if (dist > 1.45) {
          // Sprint aggressively toward player
          moving = true;
          sprinting = true;
          const fx = -Math.sin(p.rotationY), fz = -Math.cos(p.rotationY);
          p.position.x += fx * (p.runSpeed * 1.05) * dt;
          p.position.z += fz * (p.runSpeed * 1.05) * dt;
        } else {
          // Close quarters: throw a punch!
          if (p.punchCooldown <= 0) {
            p.punchCooldown = 0.85 + Math.random() * 0.4;
            p.punchTimer = 0.4;
            if (this.audio) this.audio.play('hit', 0.65, 0.9);
            if (effects) {
              effects.createSparks(
                new THREE.Vector3(playerPos.x, playerPos.y + 1.2, playerPos.z),
                new THREE.Vector3(0, 1, 0)
              );
            }
            player.takeDamage(5, 'brawl');
          }
        }

        if (this.colliders) this.colliders.resolveCircle(p.position, 0.36, 1.7);
        p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z);
        p.mesh.position.copy(p.position);
        p.mesh.rotation.set(0, p.rotationY, 0);
        animateHumanoid(p.rig, dt, {
          moving,
          sprinting,
          punchTimer: p.punchTimer
        });
        continue;
      }

      // State: PERFORM_GOAL (Bench sitting, window shopping, social chatting, phone checking, beach sunbathing, street solicitation)
      if (p.state === 'PERFORM_GOAL') {
        const stillActive = p.brain ? p.brain.updateActivity(dt) : false;
        if (!stillActive) {
          p.state = 'WALK';
        }

        let sitting = false;
        let sunbathing = false;
        let sunbathePose = 'SUPINE';
        let sassyIdle = false;
        let waving = false;
        let checkingPhone = false;
        let talking = false;
        let lookYaw = null;

        if (p.brain && p.brain.activity) {
          if (p.brain.activity === 'SIT_BENCH') {
            sitting = true;
          } else if (p.brain.activity === 'SUNBATHE') {
            sunbathing = true;
            sunbathePose = p.brain.sunbathePose || 'SUPINE';
          } else if (p.brain.activity === 'STREET_SOLICIT') {
            sassyIdle = true;
            waving = !!p.brain.isWaving;
          } else if (p.brain.activity === 'DISMOUNT_WAVE') {
            waving = true;
          } else if (p.brain.activity === 'WINDOW_SHOP') {
            checkingPhone = Math.sin(performance.now() * 0.002) > 0.4;
            lookYaw = Math.sin(performance.now() * 0.0016) * 0.35;
          } else if (p.brain.activity === 'CHECK_PHONE') {
            checkingPhone = true;
          } else if (p.brain.activity === 'SOCIAL_CHAT') {
            talking = true;
          }
        }

        if (this.colliders && !sitting && !sunbathing) {
          this.colliders.resolveCircle(p.position, 0.36, 1.7);
        }

        if (sunbathing && p.brain && p.brain.beachSpot) {
          const spot = p.brain.beachSpot;
          const isSupine = sunbathePose !== 'PRONE';

          // Align naturally lengthwise on the 1.9m beach towel (towel runs along Z)
          if (isSupine) {
            // Lying on back: feet toward -Z, head toward +Z, facing up towards sun (+Y)
            p.mesh.position.set(spot.x, spot.y + 0.11, spot.z - 0.85);
            p.mesh.rotation.set(-Math.PI / 2, 0, 0);
          } else {
            // Lying on stomach: feet toward +Z, head toward -Z, propped on elbows
            p.mesh.position.set(spot.x, spot.y + 0.11, spot.z + 0.85);
            p.mesh.rotation.set(Math.PI / 2, Math.PI, 0);
          }
        } else if (!sitting) {
          p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z);
          p.mesh.position.copy(p.position);
          p.mesh.rotation.set(0, p.rotationY, 0);
        } else {
          // sitting on bench
          p.mesh.position.copy(p.position);
          p.mesh.rotation.set(0, p.rotationY, 0);
        }

        animateHumanoid(p.rig, dt, {
          sitting,
          sunbathing,
          sunbathePose,
          sassyIdle,
          waving,
          checkingPhone,
          talking,
          lookYaw
        });
        continue;
      }

      let moving = false;
      let sprinting = false;
      let aiming = false;

      if (p.state === 'AIRPORT_GUARD') {
        // Hold security post at Escobar International Airport; engage if player aims a weapon or is wanted nearby
        if (p.guardPost) {
          const gdx = p.guardPost.x - p.position.x;
          const gdz = p.guardPost.z - p.position.z;
          const gDist = Math.hypot(gdx, gdz);
          if (gDist > 1.2) {
            moving = true;
            p.rotationY = lerpAngle(p.rotationY, yawFromDir(gdx, gdz), damp(8, dt));
            p.position.x += -Math.sin(p.rotationY) * p.walkSpeed * dt;
            p.position.z += -Math.cos(p.rotationY) * p.walkSpeed * dt;
          } else {
            p.rotationY = lerpAngle(p.rotationY, p.guardPost.yaw, damp(5, dt));
          }
        }
        if (distToPlayer < 26 && player.isAlive && (player.isAiming || (this.policeRef && this.policeRef.wantedLevel > 0))) {
          p.state = 'COMBAT';
          p.stateTimer = 25;
        }
      } else if (p.state === 'GUARD') {
        // Hold post until player enters detection radius
        if (distToPlayer < 35 && player.isAlive) {
          p.state = 'COMBAT';
          p.stateTimer = 120;
        }
      } else if (p.state === 'COMBAT') {
        p.stateTimer -= dt;
        const dx = playerPos.x - p.position.x;
        const dz = playerPos.z - p.position.z;
        const dist = Math.hypot(dx, dz);
        p.rotationY = lerpAngle(p.rotationY, yawFromDir(dx, dz), damp(10, dt));

        const fx = -Math.sin(p.rotationY), fz = -Math.cos(p.rotationY);
        const rx = Math.cos(p.rotationY), rz = -Math.sin(p.rotationY);

        // Tactical spacing between fellow officers/combatants + dodging oncoming vehicles
        let sepX = 0, sepZ = 0;
        if (p.role === 'police') {
          for (let j = 0; j < this.pedestrians.length; j++) {
            const other = this.pedestrians[j];
            if (other === p || other.state === 'DEAD') continue;
            const odx = p.position.x - other.position.x;
            const odz = p.position.z - other.position.z;
            const od2 = odx * odx + odz * odz;
            if (od2 > 0.01 && od2 < 14.0) {
              const od = Math.sqrt(od2);
              const push = (3.75 - od) / 3.75;
              sepX += (odx / od) * push * 2.4;
              sepZ += (odz / od) * push * 2.4;
            }
          }
          if (allCars) {
            for (let c = 0; c < allCars.length; c++) {
              const car = allCars[c];
              if (Math.abs(car.speed) < 3.0 || Math.abs(p.position.y - car.position.y) > 2.6) continue;
              const cdx = p.position.x - car.position.x;
              const cdz = p.position.z - car.position.z;
              const cd = Math.hypot(cdx, cdz);
              if (cd < 9.5) {
                const cFwdX = -Math.sin(car.rotationY) * Math.sign(car.speed);
                const cFwdZ = -Math.cos(car.rotationY) * Math.sign(car.speed);
                const ahead = cdx * cFwdX + cdz * cFwdZ;
                if (ahead > 0) {
                  // Sidestep perpendicular to oncoming vehicle
                  const cRightX = -cFwdZ, cRightZ = cFwdX;
                  const side = (cdx * cRightX + cdz * cRightZ) >= 0 ? 1 : -1;
                  sepX += cRightX * side * 4.8;
                  sepZ += cRightZ * side * 4.8;
                  moving = true;
                }
              }
            }
          }
        }

        if (!player.isAlive || (p.isAirportGuard && (p.stateTimer <= 0 || dist > 60)) || (p.role !== 'police' && !p.isMissionActor && p.stateTimer <= 0)) {
          p.state = p.isAirportGuard ? 'AIRPORT_GUARD' : (p.isMissionActor ? 'GUARD' : 'WALK');
        } else if (dist > 22) {
          // Sprint toward player while maintaining squad spread
          moving = true;
          sprinting = true;
          p.position.x += (fx * p.runSpeed + sepX) * dt;
          p.position.z += (fz * p.runSpeed + sepZ) * dt;
        } else {
          // Aim and fire at player with smart standoff range & tactical strafing
          aiming = true;
          if (dist > 13.5) {
            moving = true;
            p.position.x += (fx * (p.walkSpeed * 1.15) + sepX) * dt;
            p.position.z += (fz * (p.walkSpeed * 1.15) + sepZ) * dt;
          } else if (p.role === 'police' && dist < 7.5) {
            // Backpedal if suspect or vehicle gets dangerously close
            moving = true;
            p.position.x += (-fx * p.walkSpeed + sepX) * dt;
            p.position.z += (-fz * p.walkSpeed + sepZ) * dt;
          } else if (Math.abs(sepX) + Math.abs(sepZ) > 0.25) {
            moving = true;
            p.position.x += sepX * dt;
            p.position.z += sepZ * dt;
          } else if (p.role === 'police') {
            // Subtle lateral tactical strafe while holding firing line
            const strafeDir = Math.sin(performance.now() * 0.0018 + i * 1.7);
            if (Math.abs(strafeDir) > 0.55) {
              moving = true;
              p.position.x += rx * Math.sign(strafeDir) * (p.walkSpeed * 0.65) * dt;
              p.position.z += rz * Math.sign(strafeDir) * (p.walkSpeed * 0.65) * dt;
            }
          }
          p.shootCooldown -= dt;
          const dist3D = Math.hypot(dx, playerPos.y - p.position.y, dz);
          if (p.shootCooldown <= 0 && dist3D < 34) {
            const isMpGang = this.isMultiplayer && p.role === 'gang';
            const isSmg = p.weaponType === 'smg';
            p.shootCooldown = (p.role === 'police' ? 0.85 : (isSmg ? 0.45 : (isMpGang ? 1.85 : 1.1))) + Math.random() * 0.4;
            const hasLOS = !this.colliders || this.colliders.hasLineOfSight(
              p.position.x, p.position.y + 1.35, p.position.z,
              playerPos.x, playerPos.y + 1.2, playerPos.z
            );
            if (hasLOS) {
              const vol = clamp(1 - dist / 45, 0.15, 0.85);
              if (this.audio) this.audio.play('gunshot', vol, false);
              if (effects) {
                const muzzle = new THREE.Vector3(p.position.x + fx * 0.6, p.position.y + 1.35, p.position.z + fz * 0.6);
                effects.spawnTracer(muzzle, new THREE.Vector3(
                  playerPos.x + (Math.random() - 0.5) * 1.1,
                  playerPos.y + 1.1 + (Math.random() - 0.5) * 0.6,
                  playerPos.z + (Math.random() - 0.5) * 1.1
                ));
              }
              // Hit probability decreases with distance and speed (lower for MP street gang NPCs)
              const baseAcc = isMpGang ? 0.32 : (isSmg ? 0.54 : 0.62);
              const hitChance = clamp(baseAcc - dist * 0.012, 0.12, isMpGang ? 0.28 : 0.58);
              if (Math.random() < hitChance) {
                if (player.inVehicle && player.currentVehicle) {
                  player.currentVehicle.takeDamage(isMpGang ? 4 : (isSmg ? 6 : 8), effects);
                } else {
                  player.takeDamage(p.role === 'police' ? 7 : (isMpGang ? 3 : (isSmg ? 5 : 6)), p.role);
                }
              }
            }
          }
        }
      } else if (p.state === 'FLEE') {
        p.stateTimer -= dt;
        moving = true;
        sprinting = true;
        const dx = p.position.x - playerPos.x;
        const dz = p.position.z - playerPos.z;
        const desiredYaw = yawFromDir(dx, dz);
        p.rotationY = lerpAngle(p.rotationY, desiredYaw, damp(6, dt));
        const fx = -Math.sin(p.rotationY), fz = -Math.cos(p.rotationY);
        p.position.x = clamp(p.position.x + fx * p.runSpeed * dt, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
        p.position.z = clamp(p.position.z + fz * p.runSpeed * dt, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);
        if (p.stateTimer <= 0) {
          if (p.isClubRegular) {
            p.state = 'CLUB_HANGOUT';
          } else {
            p.ix = this.layout.nearestWalkIndex(p.position.x);
            p.iz = this.layout.nearestWalkIndex(p.position.z);
            const nbs = this.layout.walkNeighbors(p.ix, p.iz);
            const next = nbs[Math.floor(Math.random() * nbs.length)] || [p.ix, p.iz];
            p.targetIx = next[0];
            p.targetIz = next[1];
            p.state = 'WALK';
          }
        }
      } else {
        // WALK / WAIT_CROSS along sidewalk graph / goal path
        const onI2 = p.position.x < -540;
        if (p.brain && !onI2) {
          p.brain.tick(dt, sky, props, this.pedestrians, player, cityGen);
        }

        let target;
        if (onI2) {
          if (p.i2TargetIx === undefined || p.i2TargetIz === undefined) {
            this.initIsland2Walk(p);
          }
          target = this.layout.island2WalkPoint(p.i2TargetIx, p.i2TargetIz);
        } else {
          p.i2Ix = undefined;
          p.i2Iz = undefined;
          p.i2TargetIx = undefined;
          p.i2TargetIz = undefined;
          target = this.layout.walkPoint(p.targetIx, p.targetIz);
        }
        const dx = target.x - p.position.x;
        const dz = target.z - p.position.z;
        const dist = Math.hypot(dx, dz);

        // If about to step onto a crosswalk, check pedestrian signal
        const crossing = onI2
          ? this.layout.isIsland2Crossing(p.i2Ix, p.i2Iz, p.i2TargetIx, p.i2TargetIz)
          : this.layout.isCrossing(p.ix, p.iz, p.targetIx, p.targetIz);
        let waitAtCurb = false;
        if (crossing && dist > 14) {
          const crossAxis = Math.abs(dx) > Math.abs(dz) ? 'x' : 'z';
          // Pedestrians cross when perpendicular traffic is stopped (i.e. crossAxis light is green)
          if (this.layout.getLightState(crossAxis) === 'red') {
            waitAtCurb = true;
          }
        }

        if (waitAtCurb) {
          // Idle waiting at curb for signal, occasionally check smartphone
          const checkPhone = Math.sin(performance.now() * 0.002 + i * 2.3) > 0.35;
          animateHumanoid(p.rig, dt, { checkingPhone: checkPhone });
        } else {
          moving = true;
          p.rotationY = lerpAngle(p.rotationY, yawFromDir(dx, dz), damp(8, dt));
          const fx = -Math.sin(p.rotationY), fz = -Math.cos(p.rotationY);
          p.position.x += fx * p.walkSpeed * dt;
          p.position.z += fz * p.walkSpeed * dt;

          if (dist < 1.2) {
            if (onI2) {
              const prevIx = p.i2Ix, prevIz = p.i2Iz;
              p.i2Ix = p.i2TargetIx;
              p.i2Iz = p.i2TargetIz;
              const nbs = this.layout.island2WalkNeighbors(p.i2Ix, p.i2Iz).filter(
                ([nx, nz]) => !(nx === prevIx && nz === prevIz)
              );
              if (nbs.length) {
                const pick = nbs[Math.floor(Math.random() * nbs.length)];
                p.i2TargetIx = pick[0];
                p.i2TargetIz = pick[1];
              } else {
                const allNbs = this.layout.island2WalkNeighbors(p.i2Ix, p.i2Iz);
                if (allNbs.length) {
                  const pick = allNbs[Math.floor(Math.random() * allNbs.length)];
                  p.i2TargetIx = pick[0];
                  p.i2TargetIz = pick[1];
                } else {
                  this.initIsland2Walk(p);
                }
              }
            } else {
              const prevIx = p.ix, prevIz = p.iz;
              p.ix = p.targetIx;
              p.iz = p.targetIz;

              // Follow goal path from NPC Brain if active
              const nextPathStep = p.brain ? p.brain.onReachedIntersection() : null;
              if (nextPathStep && p.state === 'WALK') {
                p.targetIx = nextPathStep[0];
                p.targetIz = nextPathStep[1];
              } else if (p.state === 'WALK') {
                const nbs = this.layout.walkNeighbors(p.ix, p.iz).filter(
                  ([nx, nz]) => !(nx === prevIx && nz === prevIz)
                );
                const pick = nbs.length
                  ? nbs[Math.floor(Math.random() * nbs.length)]
                  : [prevIx, prevIz];
                p.targetIx = pick[0];
                p.targetIz = pick[1];
              }
            }
          }
        }
      }

      if (this.colliders) {
        const hit = this.colliders.resolveCircle(p.position, 0.36, 1.7);
        if (hit.hit && p.state === 'FLEE') {
          p.rotationY += 1.2;
        }
      }

      p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z);
      p.mesh.position.copy(p.position);
      p.mesh.rotation.set(0, p.rotationY, 0);

      animateHumanoid(p.rig, dt, { moving, sprinting, aiming });
    }

    // 3. Dynamic character-to-character collision resolution (player vs NPCs, NPC vs NPC)
    this.resolveCharacterCollisions(dt, player);
  }

  /**
   * Dynamic character-to-character collision resolution:
   * 1. Player-on-foot vs Pedestrians:
   *    - Prevents player from ghosting through civilians, cops, and seated NPCs.
   *    - Pushes both characters apart along the contact normal with mass/sprint weighting.
   *    - Resolves secondary penetration into static colliders (walls/fences).
   *    - Triggers bump audio and incites Hothead civilians to brawl if aggressively shoved.
   * 2. Pedestrian vs Pedestrian:
   *    - Circle-vs-circle push-out on sidewalks so civilians do not walk through each other.
   */
  resolveCharacterCollisions(dt, player) {
    if (!player) return;
    const playerOnFoot = !player.inVehicle && player.isAlive;
    const playerRadius = player.radius || 0.42;
    const npcRadius = 0.38;
    const minDistPlayer = playerRadius + npcRadius; // ~0.80m
    const minNpcDist = npcRadius * 2; // 0.76m
    let playerPushed = false;

    const n = this.pedestrians.length;

    // 1. Player vs Pedestrian
    if (playerOnFoot && !player.isKissing) {
      for (let i = 0; i < n; i++) {
        const p = this.pedestrians[i];
        if (p.state === 'DEAD' || p.state === 'RAGDOLL' || p.state === 'IN_PLAYER_CAR' || p.state === 'CARRIED' || p.state === 'IN_TRUNK' || p.state === 'KISSING') continue;

        const isAnchored = (
          p.state === 'FLIRT_CHAT' ||
          (p.state === 'PERFORM_GOAL' &&
            p.brain &&
            (p.brain.activity === 'SIT_BENCH' || p.brain.activity === 'SUNBATHE'))
        );

        const dx = player.position.x - p.position.x;
        const dz = player.position.z - p.position.z;
        const distSq = dx * dx + dz * dz;

        if (distSq < minDistPlayer * minDistPlayer && Math.abs(player.position.y - p.position.y) < 1.6) {
          const dist = Math.sqrt(distSq);
          let nx = 0, nz = 1;
          if (dist > 1e-5) {
            nx = dx / dist;
            nz = dz / dist;
          } else {
            const yaw = player.rotationY || 0;
            nx = -Math.sin(yaw);
            nz = -Math.cos(yaw);
          }

          const overlap = minDistPlayer - dist;
          const playerRatio = isAnchored ? 1.0 : (player.isSprinting ? 0.35 : 0.50);
          const npcRatio = 1.0 - playerRatio;

          player.position.x += nx * overlap * playerRatio;
          player.position.z += nz * overlap * playerRatio;
          playerPushed = true;

          if (!isAnchored) {
            p.position.x -= nx * overlap * npcRatio;
            p.position.z -= nz * overlap * npcRatio;

            if (this.colliders) {
              this.colliders.resolveCircle(p.position, 0.36, 1.7);
            }
            p.position.y = this.layout.getGroundHeight(p.position.x, p.position.z);
            p.mesh.position.copy(p.position);

            if (p._bumpCooldown === undefined) p._bumpCooldown = 0;
            if (p._bumpCooldown <= 0) {
              p._bumpCooldown = 0.65;
              const playerSpeed = Math.hypot(player.velocity.x, player.velocity.z);
              if (playerSpeed > 1.4 && this.audio) {
                this.audio.play('punch', 0.22);
              }
            }

            // Trigger dynamic GTA pedestrian voice line & randomized reaction
            if ((!p._reactionCooldown || p._reactionCooldown <= 0) && this.globalVoiceCooldown <= 0) {
              p._reactionCooldown = 2.4;
              this.globalVoiceCooldown = 1.3;
              triggerPedestrianBumpReaction(p, player, dx, dz, this.audio, this.voiceManager);
            }
          }
        }
      }

      if (playerPushed) {
        if (player.colliders) {
          player.colliders.resolveCircle(player.position, playerRadius, 1.8);
        }
        player.position.y = Math.max(-0.35, this.layout.getGroundHeight(player.position.x, player.position.z));
        player.mesh.position.copy(player.position);
      }
    }

    // 2. Pedestrian vs Pedestrian
    for (let i = 0; i < n; i++) {
      const p1 = this.pedestrians[i];
      if (p1.state === 'DEAD' || p1.state === 'RAGDOLL' || p1.state === 'IN_PLAYER_CAR' || p1.state === 'CARRIED' || p1.state === 'IN_TRUNK') continue;
      const p1Anchored = (
        p1.state === 'KISSING' ||
        p1.state === 'FLIRT_CHAT' ||
        (p1.state === 'PERFORM_GOAL' &&
          p1.brain &&
          (p1.brain.activity === 'SIT_BENCH' || p1.brain.activity === 'SUNBATHE'))
      );

      for (let j = i + 1; j < n; j++) {
        const p2 = this.pedestrians[j];
        if (p2.state === 'DEAD' || p2.state === 'RAGDOLL' || p2.state === 'IN_PLAYER_CAR' || p2.state === 'CARRIED' || p2.state === 'IN_TRUNK') continue;
        const p2Anchored = (
          p2.state === 'KISSING' ||
          p2.state === 'FLIRT_CHAT' ||
          (p2.state === 'PERFORM_GOAL' &&
            p2.brain &&
            (p2.brain.activity === 'SIT_BENCH' || p2.brain.activity === 'SUNBATHE'))
        );

        const dx = p1.position.x - p2.position.x;
        const dz = p1.position.z - p2.position.z;
        const distSq = dx * dx + dz * dz;

        if (distSq < minNpcDist * minNpcDist && Math.abs(p1.position.y - p2.position.y) < 1.6) {
          const dist = Math.sqrt(distSq);
          let nx = 0, nz = 1;
          if (dist > 1e-5) {
            nx = dx / dist;
            nz = dz / dist;
          }
          const overlap = minNpcDist - dist;

          if (p1Anchored && !p2Anchored) {
            p2.position.x -= nx * overlap;
            p2.position.z -= nz * overlap;
            if (this.colliders) this.colliders.resolveCircle(p2.position, 0.36, 1.7);
            p2.position.y = this.layout.getGroundHeight(p2.position.x, p2.position.z);
            p2.mesh.position.copy(p2.position);
          } else if (p2Anchored && !p1Anchored) {
            p1.position.x += nx * overlap;
            p1.position.z += nz * overlap;
            if (this.colliders) this.colliders.resolveCircle(p1.position, 0.36, 1.7);
            p1.position.y = this.layout.getGroundHeight(p1.position.x, p1.position.z);
            p1.mesh.position.copy(p1.position);
          } else if (!p1Anchored && !p2Anchored) {
            p1.position.x += nx * overlap * 0.5;
            p1.position.z += nz * overlap * 0.5;
            p2.position.x -= nx * overlap * 0.5;
            p2.position.z -= nz * overlap * 0.5;
            if (this.colliders) {
              this.colliders.resolveCircle(p1.position, 0.36, 1.7);
              this.colliders.resolveCircle(p2.position, 0.36, 1.7);
            }
            p1.position.y = this.layout.getGroundHeight(p1.position.x, p1.position.z);
            p2.position.y = this.layout.getGroundHeight(p2.position.x, p2.position.z);
            p1.mesh.position.copy(p1.position);
            p2.mesh.position.copy(p2.position);
          }
        }
      }
    }
  }

  /** Initialize or re-anchor a pedestrian onto the Vice Island sidewalk graph (outside Desert & Airport). */
  initIsland2Walk(p, startNode = null) {
    const [ix, iz] = startNode || this.layout.nearestIsland2WalkNode(p.position.x, p.position.z);
    p.i2Ix = ix;
    p.i2Iz = iz;
    const nbs = this.layout.island2WalkNeighbors(ix, iz);
    if (nbs.length) {
      const pick = nbs[Math.floor(Math.random() * nbs.length)];
      p.i2TargetIx = pick[0];
      p.i2TargetIz = pick[1];
    } else {
      p.i2TargetIx = ix;
      p.i2TargetIz = iz;
    }
  }

  recyclePedestrian(p, playerPos, sky = null) {
    if (p.brain) p.brain.cleanup();
    if (p.role === 'police') {
      this.scene.remove(p.mesh);
      const idx = this.pedestrians.indexOf(p);
      if (idx !== -1) this.pedestrians.splice(idx, 1);
      return;
    }

    const isNight = sky ? sky.isNight : false;

    // Determine role based on time of day
    let newRole = p.role;
    if (p.role === 'nightwalker' && !isNight) {
      newRole = 'civilian';
    } else if (p.role === 'civilian' && isNight && Math.random() < 0.28) {
      newRole = 'nightwalker';
    }

    const coords = this.layout.walkCoords;
    const onIsland2 = this.layout.getIslandAt(playerPos.x, playerPos.z) === 2;
    for (let attempt = 0; attempt < 16; attempt++) {
      let ix, iz, x, z, i2Node = null;
      if (onIsland2) {
        if (newRole === 'beachgoer') {
          // Keep beachgoers along the Ocean Beach resort strip (south of Sandy Shores Desert)
          x = -1322 + (Math.random() - 0.5) * 14;
          z = -75 + Math.random() * 330;
          i2Node = this.layout.nearestIsland2WalkNode(x, z);
        } else {
          i2Node = this.layout.randomIsland2WalkNode();
          const pt = this.layout.island2WalkPoint(i2Node[0], i2Node[1]);
          x = pt.x;
          z = pt.z;
        }
        ix = this.layout.nearestWalkIndex(x);
        iz = this.layout.nearestWalkIndex(z);
      } else if (newRole === 'beachgoer') {
        ix = coords.length - 1;
        iz = Math.floor(Math.random() * coords.length);
        x = 416 + (Math.random() - 0.5) * 16;
        z = coords[iz];
      } else {
        ix = Math.floor(Math.random() * coords.length);
        iz = Math.floor(Math.random() * coords.length);
        x = coords[ix];
        z = coords[iz];
      }

      const d = Math.hypot(x - playerPos.x, z - playerPos.z);
      if (attempt < 13 && (d < 35 || d > 175)) continue;

      if (onIsland2 && i2Node) {
        this.initIsland2Walk(p, i2Node);
      } else {
        p.i2Ix = undefined;
        p.i2Iz = undefined;
        p.i2TargetIx = undefined;
        p.i2TargetIz = undefined;
      }

      // Rebuild mesh if role changed or female outfit needs refreshing
      if (newRole !== p.role || (newRole === 'nightwalker' && p.rigOpts?.outfit !== 'night_hooker')) {
        this.scene.remove(p.mesh);
        let rigOpts = { role: newRole };
        if (newRole === 'beachgoer') {
          rigOpts.gender = 'female';
          rigOpts.outfit = 'bikini';
        } else if (newRole === 'nightwalker') {
          rigOpts.gender = 'female';
          rigOpts.outfit = 'night_hooker';
        } else {
          const isFemale = Math.random() < 0.50;
          rigOpts.gender = isFemale ? 'female' : 'male';
          rigOpts.outfit = isFemale ? (['sundress', 'crop_shorts', 'office_skirt'][Math.floor(Math.random() * 3)]) : null;
        }
        const newRig = createHumanoid(rigOpts);
        p.rig = newRig;
        p.mesh = newRig.root;
        p.role = newRole;
        p.rigOpts = rigOpts;
        this.scene.add(p.mesh);
      }

      p.ix = ix; p.iz = iz;
      const nbs = this.layout.walkNeighbors(ix, iz);
      const next = nbs[Math.floor(Math.random() * nbs.length)] || [ix, iz];
      p.targetIx = next[0]; p.targetIz = next[1];
      p.position.set(x, this.layout.getGroundHeight(x, z), z);
      p.health = p.maxHealth;
      p.state = 'WALK';
      p.punchTimer = 0;
      p.dodgeTimer = 0;
      p.mesh.rotation.set(0, p.rotationY, 0);
      p.mesh.position.copy(p.position);
      p.brain = new NPCBrain(p, p.role, this.layout);
      return;
    }
  }
}
