import * as THREE from 'three';
import { clamp, yawFromDir } from '../core/MathUtils.js';
import { BUS_STOPS } from '../world/CityLayout.js';

export const ARCHETYPES = {
  COMMUTER: 'COMMUTER',
  SHOPPER: 'SHOPPER',
  JOGGER: 'JOGGER',
  HOTHEAD: 'HOTHEAD',
  GANGSTER: 'GANGSTER',
  BEAT_COP: 'BEAT_COP',
  BEACHGOER: 'BEACHGOER',
  NIGHTWALKER: 'NIGHTWALKER',
  BUSINESSMAN: 'BUSINESSMAN',
  BODYGUARD: 'BODYGUARD'
};

export const GOALS = {
  COMMUTE_WORK: 'COMMUTE_WORK',
  HEAD_HOME: 'HEAD_HOME',
  GO_SHOPPING: 'GO_SHOPPING',
  LEISURE_PARK: 'LEISURE_PARK',
  JOGGING: 'JOGGING',
  TURF_HANGOUT: 'TURF_HANGOUT',
  PATROL_BEAT: 'PATROL_BEAT',
  SEEK_SHELTER: 'SEEK_SHELTER',
  BEACH_LEISURE: 'BEACH_LEISURE',
  NIGHT_SOLICIT: 'NIGHT_SOLICIT',
  RIDE_BUS: 'RIDE_BUS'
};

export class NPCBrain {
  constructor(npc, role, layout) {
    this.npc = npc;
    this.role = role;
    this.layout = layout;

    // 1. Assign Archetype & Personality Traits
    this.initArchetypeAndTraits();

    // 2. Personal POIs
    this.homePOI = layout.getRandomPOI('homes');
    this.workPOI = layout.getRandomPOI('offices');
    this.leisurePOI = layout.getRandomPOI('parks');

    // 3. Goal and Path Execution State
    this.currentGoal = null;
    this.path = [];
    this.goalTarget = null;
    this.goalTimer = 0;
    this.activity = null; // 'SIT_BENCH' | 'WINDOW_SHOP' | 'CHECK_PHONE' | 'SOCIAL_CHAT' | 'TURF_LOITER' | 'STRETCH'
    this.activityTimer = 0;
    this.socialPartner = null;
    this.bench = null;
    this.beachSpot = null;
    this.isWaving = false;

    // 4. Staggered Brain Updates (4-5 Hz instead of every frame)
    this.tickCooldown = Math.random() * 0.8;

    // 5. Sensory Blackboard & Cognitive Perception (GTA 6-style staggered reaction & utility branching)
    this.pendingStimulus = null;
    this.recordTarget = new THREE.Vector3();
    this.witnessCooldown = 0;

    // Start with an appropriate goal
    this.evaluateGoal(null, null);
  }

  initArchetypeAndTraits() {
    if (this.role === 'police') {
      this.archetype = ARCHETYPES.BEAT_COP;
      this.bravery = 1.0;
      this.temper = 0.4;
      this.sociability = 0.3;
      this.curiosity = 0.1;
      this.reactionDelay = 0.1;
      this.speedMultiplier = 1.0;
      return;
    }

    if (this.role === 'gang') {
      this.archetype = ARCHETYPES.GANGSTER;
      this.bravery = 0.92;
      this.temper = 0.85;
      this.sociability = 0.6;
      this.curiosity = 0.15;
      this.reactionDelay = 0.12;
      this.speedMultiplier = 1.0;
      return;
    }

    if (this.role === 'businessman') {
      this.archetype = ARCHETYPES.BUSINESSMAN;
      this.bravery = 0.12;
      this.temper = 0.25;
      this.sociability = 0.72;
      this.curiosity = 0.30;
      this.reactionDelay = 0.22 + Math.random() * 0.20;
      this.speedMultiplier = 1.05;
      this.npc.health = 80;
      this.npc.maxHealth = 80;
      this.dropCash = 550 + Math.floor(Math.random() * 1250); // $550 - $1,800 corporate cash/bonds
      this.npc.walkSpeed = (2.15 + Math.random() * 0.35) * this.speedMultiplier;
      return;
    }

    if (this.role === 'bodyguard') {
      this.archetype = ARCHETYPES.BODYGUARD;
      this.bravery = 0.96;
      this.temper = 0.80;
      this.sociability = 0.15;
      this.curiosity = 0.15;
      this.reactionDelay = 0.10;
      this.speedMultiplier = 1.08;
      this.npc.health = 115;
      this.npc.maxHealth = 115;
      this.dropCash = 180 + Math.floor(Math.random() * 140);
      this.npc.walkSpeed = 2.35;
      return;
    }

    if (this.role === 'beachgoer' || this.role === 'bikini') {
      this.archetype = ARCHETYPES.BEACHGOER;
      this.bravery = 0.2;
      this.temper = 0.15;
      this.sociability = 0.8;
      this.curiosity = 0.50 + Math.random() * 0.35;
      this.reactionDelay = 0.25 + Math.random() * 0.35;
      this.speedMultiplier = 0.88;
      this.npc.health = 75;
      this.npc.maxHealth = 75;
      this.dropCash = 35 + Math.floor(Math.random() * 30);
      this.npc.walkSpeed = (1.6 + Math.random() * 0.3) * this.speedMultiplier;
      return;
    }

    if (this.role === 'nightwalker' || this.role === 'hooker') {
      this.archetype = ARCHETYPES.NIGHTWALKER;
      this.bravery = 0.45;
      this.temper = 0.4;
      this.sociability = 0.95;
      this.curiosity = 0.60 + Math.random() * 0.35;
      this.reactionDelay = 0.20 + Math.random() * 0.30;
      this.speedMultiplier = 0.82;
      this.npc.health = 80;
      this.npc.maxHealth = 80;
      this.dropCash = 65 + Math.floor(Math.random() * 55);
      this.npc.walkSpeed = (1.5 + Math.random() * 0.3) * this.speedMultiplier;
      return;
    }

    // Civilians: choose from Commuter, Shopper, Jogger, Hothead
    const r = Math.random();
    if (r < 0.38) {
      this.archetype = ARCHETYPES.COMMUTER;
      this.bravery = 0.15;
      this.temper = 0.2;
      this.sociability = 0.3;
      this.curiosity = 0.25 + Math.random() * 0.35;
      this.reactionDelay = 0.20 + Math.random() * 0.35;
      this.speedMultiplier = 1.12; // Walks briskly
      this.npc.health = 75;
      this.npc.maxHealth = 75;
      this.dropCash = 70 + Math.floor(Math.random() * 70);
    } else if (r < 0.68) {
      this.archetype = ARCHETYPES.SHOPPER;
      this.bravery = 0.25;
      this.temper = 0.25;
      this.sociability = 0.7;
      this.curiosity = 0.55 + Math.random() * 0.40;
      this.reactionDelay = 0.25 + Math.random() * 0.40;
      this.speedMultiplier = 0.92; // Leisure stroll
      this.npc.health = 75;
      this.npc.maxHealth = 75;
      this.dropCash = 45 + Math.floor(Math.random() * 45);
    } else if (r < 0.84) {
      this.archetype = ARCHETYPES.JOGGER;
      this.bravery = 0.5;
      this.temper = 0.3;
      this.sociability = 0.2;
      this.curiosity = 0.15 + Math.random() * 0.20;
      this.reactionDelay = 0.15 + Math.random() * 0.20;
      this.speedMultiplier = 1.65; // Jogs around town
      this.npc.health = 85;
      this.npc.maxHealth = 85;
      this.dropCash = 20 + Math.floor(Math.random() * 20);
    } else {
      this.archetype = ARCHETYPES.HOTHEAD;
      this.bravery = 0.88;
      this.temper = 0.92; // Very quick to fight!
      this.sociability = 0.2;
      this.curiosity = 0.30 + Math.random() * 0.25;
      this.reactionDelay = 0.12 + Math.random() * 0.18;
      this.speedMultiplier = 1.05;
      this.npc.health = 90;
      this.npc.maxHealth = 90;
      this.dropCash = 50 + Math.floor(Math.random() * 40);
    }

    this.npc.walkSpeed = (1.7 + Math.random() * 0.4) * this.speedMultiplier;
  }

  /**
   * Periodic brain tick (invoked 2-3 times per second per NPC to save CPU).
   */
  tick(dt, sky, props, nearbyNPCs, player, cityGen = null) {
    this.tickCooldown -= dt;
    if (this.tickCooldown > 0) return;
    this.tickCooldown = 0.25 + Math.random() * 0.25; // 2 to 4 Hz

    if (this.witnessCooldown > 0) this.witnessCooldown = Math.max(0, this.witnessCooldown - dt);

    // Skip goal evaluation if in hard or reactive states
    if (
      this.npc.state === 'DEAD' ||
      this.npc.state === 'RAGDOLL' ||
      this.npc.state === 'FLEE' ||
      this.npc.state === 'COMBAT' ||
      this.npc.state === 'BRAWL' ||
      this.npc.state === 'HANDS_UP' ||
      this.npc.state === 'GUARD' ||
      this.npc.state === 'IN_PLAYER_CAR' ||
      this.npc.state === 'WAIT_BUS' ||
      this.npc.state === 'RIDING_BUS' ||
      this.npc.state === 'REACT_DELAY' ||
      this.npc.state === 'RECORD_EVENT' ||
      this.npc.state === 'CALL_911'
    ) {
      return;
    }

    const timeOfDay = sky ? sky.timeOfDay : 12.0;
    const weather = sky ? sky.weather : 'CLEAR';

    // 1. Weather reaction: seek shelter if rain starts
    if (weather === 'RAIN' && this.archetype !== ARCHETYPES.JOGGER && this.currentGoal !== GOALS.SEEK_SHELTER) {
      this.setGoal(GOALS.SEEK_SHELTER, this.layout.getNearestPOI('shops', this.npc.position.x, this.npc.position.z));
      return;
    }

    // 2. Goal expiration or routine reassessment
    this.goalTimer -= 0.5;
    if (this.goalTimer <= 0 || !this.currentGoal) {
      this.evaluateGoal(timeOfDay, weather, props);
    }

    // 3. Social opportunity check (Civilians chatting in pairs)
    if (
      this.npc.state === 'WALK' &&
      !this.activity &&
      this.sociability > 0.4 &&
      nearbyNPCs &&
      Math.random() < 0.25
    ) {
      this.checkForSocialChat(nearbyNPCs);
    }

    // 4. Bench resting opportunity in parks
    if (
      props &&
      !this.activity &&
      (this.currentGoal === GOALS.LEISURE_PARK || (this.archetype === ARCHETYPES.COMMUTER && timeOfDay >= 11 && timeOfDay <= 14)) &&
      Math.random() < 0.4
    ) {
      const freeBench = props.getNearestFreeBench(this.npc.position.x, this.npc.position.z, 22);
      if (freeBench) {
        this.startBenchRest(freeBench);
      }
    }

    // 4b. Bus Stop queuing opportunity for Commuters, Businessmen & Shoppers
    if (
      this.npc.state === 'WALK' &&
      !this.activity &&
      (this.currentGoal === GOALS.RIDE_BUS ||
        this.archetype === ARCHETYPES.COMMUTER ||
        this.archetype === ARCHETYPES.BUSINESSMAN ||
        this.archetype === ARCHETYPES.SHOPPER)
    ) {
      const isRush = (timeOfDay >= 6.5 && timeOfDay < 9.5) || (timeOfDay >= 16.5 && timeOfDay < 19.5);
      const joinChance = this.currentGoal === GOALS.RIDE_BUS ? 0.85 : (isRush ? 0.35 : 0.16);
      if (Math.random() < joinChance) {
        for (let s = 0; s < BUS_STOPS.length; s++) {
          const stop = BUS_STOPS[s];
          const dx = stop.shelterX - this.npc.position.x;
          const dz = stop.shelterZ - this.npc.position.z;
          if (dx * dx + dz * dz < 14 * 14) {
            const freeSlot = stop.queueSlots.find((sl) => !sl.occupiedBy || sl.occupiedBy.state === 'DEAD' || sl.occupiedBy.state !== 'WAIT_BUS');
            if (freeSlot) {
              freeSlot.occupiedBy = this.npc;
              this.npc.state = 'WAIT_BUS';
              this.npc.busStopId = stop.id;
              this.npc.busQueueSlot = freeSlot;
              this.npc.busWaitTimer = 42 + Math.random() * 28;
              this.path = [];
              return;
            }
          }
        }
      }
    }

    // 5. Beachgoer sunbathing on beach towels
    if (
      cityGen &&
      this.archetype === ARCHETYPES.BEACHGOER &&
      !this.activity &&
      Math.random() < 0.45
    ) {
      const freeSpot = cityGen.getNearestFreeBeachSpot(this.npc.position.x, this.npc.position.z, 35);
      if (freeSpot) {
        this.startBeachSunbathe(freeSpot);
      }
    }

    // 6. Nightwalker car solicitation & waving
    if (this.archetype === ARCHETYPES.NIGHTWALKER) {
      if (player && player.inVehicle && player.currentVehicle) {
        const car = player.currentVehicle;
        const dx = car.position.x - this.npc.position.x;
        const dz = car.position.z - this.npc.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 15.0 && Math.abs(car.speed) < 8.5) {
          this.npc.rotationY = yawFromDir(dx, dz);
          this.isWaving = true;
        } else {
          this.isWaving = false;
        }
      } else {
        this.isWaving = false;
      }

      if (this.npc.state === 'WALK' && !this.activity && Math.random() < 0.35) {
        this.startActivity('STREET_SOLICIT', 18 + Math.random() * 24);
      }
    }
  }

  evaluateGoal(timeOfDay = 12.0, weather = 'CLEAR', props = null) {
    if (this.archetype === ARCHETYPES.BEAT_COP) {
      this.setGoal(GOALS.PATROL_BEAT, this.layout.getRandomPOI('offices'));
      this.goalTimer = 40 + Math.random() * 40;
      return;
    }

    if (this.archetype === ARCHETYPES.GANGSTER) {
      this.setGoal(GOALS.TURF_HANGOUT, this.layout.getRandomPOI('turf'));
      this.goalTimer = 60 + Math.random() * 60;
      return;
    }

    if (this.archetype === ARCHETYPES.BEACHGOER) {
      this.setGoal(GOALS.BEACH_LEISURE, this.layout.getRandomPOI('beach'));
      this.goalTimer = 50 + Math.random() * 50;
      return;
    }

    if (this.archetype === ARCHETYPES.NIGHTWALKER) {
      this.setGoal(GOALS.NIGHT_SOLICIT, this.layout.getRandomPOI('nightlife'));
      this.goalTimer = 40 + Math.random() * 40;
      return;
    }

    if (this.archetype === ARCHETYPES.JOGGER) {
      this.setGoal(GOALS.JOGGING, this.layout.getRandomPOI('parks'));
      this.goalTimer = 50 + Math.random() * 40;
      return;
    }

    if (this.archetype === ARCHETYPES.COMMUTER) {
      const isRush = (timeOfDay >= 6.5 && timeOfDay < 9.5) || (timeOfDay >= 16.5 && timeOfDay < 19.5);
      if (Math.random() < (isRush ? 0.42 : 0.22)) {
        this.setGoal(GOALS.RIDE_BUS, this.layout.getRandomPOI('transitStops'));
        this.goalTimer = 55 + Math.random() * 35;
        return;
      }
      // Commuter daily routine
      if (timeOfDay >= 6.0 && timeOfDay < 11.5) {
        this.setGoal(GOALS.COMMUTE_WORK, this.workPOI || this.layout.getRandomPOI('offices'));
      } else if (timeOfDay >= 11.5 && timeOfDay < 14.0) {
        this.setGoal(GOALS.LEISURE_PARK, this.layout.getRandomPOI('parks'));
      } else if (timeOfDay >= 14.0 && timeOfDay < 17.5) {
        this.setGoal(GOALS.COMMUTE_WORK, this.workPOI || this.layout.getRandomPOI('offices'));
      } else {
        this.setGoal(GOALS.HEAD_HOME, this.homePOI || this.layout.getRandomPOI('homes'));
      }
      this.goalTimer = 50 + Math.random() * 50;
      return;
    }

    if (this.archetype === ARCHETYPES.SHOPPER) {
      if (timeOfDay >= 9.0 && timeOfDay < 20.0) {
        this.setGoal(GOALS.GO_SHOPPING, this.layout.getRandomPOI('shops'));
      } else {
        this.setGoal(GOALS.HEAD_HOME, this.homePOI || this.layout.getRandomPOI('homes'));
      }
      this.goalTimer = 40 + Math.random() * 40;
      return;
    }

    // Hothead or default civilian: strolls between districts
    const types = ['shops', 'parks', 'homes', 'offices'];
    const pick = types[Math.floor(Math.random() * types.length)];
    this.setGoal(GOALS.LEISURE_PARK, this.layout.getRandomPOI(pick));
    this.goalTimer = 35 + Math.random() * 35;
  }

  setGoal(goalName, targetPOI) {
    this.currentGoal = goalName;
    this.goalTarget = targetPOI;
    this.activity = null;
    this.activityTimer = 0;

    if (this.bench) {
      if (this.bench.occupiedBy === this.npc) this.bench.occupiedBy = null;
      this.bench = null;
    }

    if (targetPOI) {
      this.path = this.layout.findSidewalkPath(
        this.npc.ix,
        this.npc.iz,
        targetPOI.ix,
        targetPOI.iz
      );
      if (this.path.length > 0) {
        const next = this.path.shift();
        this.npc.targetIx = next[0];
        this.npc.targetIz = next[1];
      }
    }
  }

  /**
   * Called by PedestrianSystem when NPC reaches its current sidewalk intersection target.
   */
  onReachedIntersection() {
    // If following a multi-node route to a POI, pick the next path step
    if (this.path && this.path.length > 0) {
      const next = this.path.shift();
      return next;
    }

    // Arrived at goal destination! Trigger destination activity
    this.onArrivedAtGoal();
    return null;
  }

  onArrivedAtGoal() {
    if (this.currentGoal === GOALS.GO_SHOPPING) {
      this.startActivity('WINDOW_SHOP', 10 + Math.random() * 12);
    } else if (this.currentGoal === GOALS.TURF_HANGOUT) {
      this.startActivity('TURF_LOITER', 20 + Math.random() * 25);
    } else if (this.currentGoal === GOALS.COMMUTE_WORK) {
      this.startActivity('CHECK_PHONE', 8 + Math.random() * 10);
    } else if (this.currentGoal === GOALS.JOGGING) {
      this.startActivity('STRETCH', 5 + Math.random() * 6);
    } else if (this.currentGoal === GOALS.BEACH_LEISURE) {
      this.startActivity('BEACH_STROLL', 15 + Math.random() * 20);
    } else if (this.currentGoal === GOALS.NIGHT_SOLICIT) {
      this.startActivity('STREET_SOLICIT', 20 + Math.random() * 30);
    } else {
      this.startActivity('CHECK_PHONE', 6 + Math.random() * 8);
    }
  }

  startActivity(name, duration) {
    this.activity = name;
    this.activityTimer = duration;
    this.npc.state = 'PERFORM_GOAL';
  }

  startBenchRest(bench) {
    this.bench = bench;
    bench.occupiedBy = this.npc;
    this.activity = 'SIT_BENCH';
    this.activityTimer = 18 + Math.random() * 22;
    this.npc.state = 'PERFORM_GOAL';

    // Snap onto bench seat
    this.npc.position.set(bench.x, bench.y + 0.05, bench.z);
    this.npc.rotationY = bench.rotY;
    this.npc.mesh.position.copy(this.npc.position);
    this.npc.mesh.rotation.set(0, bench.rotY, 0);
  }

  startBeachSunbathe(spot) {
    this.beachSpot = spot;
    spot.occupiedBy = this.npc;
    this.activity = 'SUNBATHE';
    this.sunbathePose = Math.random() < 0.55 ? 'SUPINE' : 'PRONE';
    this.activityTimer = 35 + Math.random() * 45;
    this.npc.state = 'PERFORM_GOAL';
    this.npc.position.set(spot.x, spot.y, spot.z);
    this.npc.rotationY = 0;
  }

  checkForSocialChat(nearbyNPCs) {
    for (let i = 0; i < nearbyNPCs.length; i++) {
      const other = nearbyNPCs[i];
      if (
        other === this.npc ||
        other.state !== 'WALK' ||
        !other.brain ||
        other.brain.activity ||
        other.brain.sociability < 0.4
      ) {
        continue;
      }

      const distSq = this.npc.position.distanceToSquared(other.position);
      if (distSq < 3.2 * 3.2 && distSq > 0.8 * 0.8) {
        // Form conversation pair!
        const duration = 10 + Math.random() * 12;
        this.socialPartner = other;
        other.brain.socialPartner = this.npc;

        this.startActivity('SOCIAL_CHAT', duration);
        other.brain.startActivity('SOCIAL_CHAT', duration);

        // Turn to face each other
        const dx = other.position.x - this.npc.position.x;
        const dz = other.position.z - this.npc.position.z;
        this.npc.rotationY = yawFromDir(dx, dz);
        other.rotationY = yawFromDir(-dx, -dz);
        break;
      }
    }
  }

  updateActivity(dt) {
    if (!this.activity) return false;

    this.activityTimer -= dt;
    if (this.activityTimer <= 0) {
      // Activity done! Resume normal sidewalk traversal or pick next goal
      if (this.bench) {
        if (this.bench.occupiedBy === this.npc) this.bench.occupiedBy = null;
        this.bench = null;
      }
      if (this.beachSpot) {
        if (this.beachSpot.occupiedBy === this.npc) this.beachSpot.occupiedBy = null;
        this.beachSpot = null;
      }
      if (this.socialPartner && this.socialPartner.brain) {
        this.socialPartner.brain.socialPartner = null;
        this.socialPartner = null;
      }
      this.activity = null;
      this.sunbathePose = null;
      this.npc.mesh.rotation.set(0, this.npc.rotationY, 0);
      this.npc.state = 'WALK';
      this.evaluateGoal();
      return false;
    }
    return true;
  }

  /**
   * Queue a sensory stimulus with a realistic cognitive processing delay
   * so crowds don't react on the exact same frame.
   */
  perceiveStimulus(type, origin, dist, allowWitness = true) {
    const delay = this.reactionDelay + Math.min(dist * 0.008, 0.25);
    this.pendingStimulus = {
      type,
      origin: origin.clone(),
      timer: delay,
      dist,
      allowWitness
    };
    this.npc.state = 'REACT_DELAY';
  }

  /**
   * Utility-weighted decision after perceptual delay completes.
   * Branches into BRAWL, CALL_911, RECORD_EVENT, or FLEE.
   */
  resolveStimulus(hasActiveCaller) {
    const stim = this.pendingStimulus;
    this.pendingStimulus = null;
    if (!stim) {
      this.npc.state = 'WALK';
      return;
    }

    const { type, origin, dist, allowWitness } = stim;
    const dx = this.npc.position.x - origin.x;
    const dz = this.npc.position.z - origin.z;

    // 1. Hothead close to disturbance squares up for a brawl
    if (this.archetype === ARCHETYPES.HOTHEAD && dist < 14 && type !== 'GUNSHOT') {
      this.npc.state = 'BRAWL';
      this.npc.stateTimer = 14;
      this.npc.punchCooldown = 0.25;
      return;
    }

    // 2. Immediate danger (< 9.5m from gunfire): self-preservation wins
    if (dist < 9.5 && type === 'GUNSHOT') {
      this.npc.state = 'FLEE';
      this.npc.stateTimer = 9 + Math.random() * 4;
      this.npc.rotationY = yawFromDir(dx, dz);
      return;
    }

    // 3. Witness 911 Call: at most one active caller at a time, requires civic sense & cooldown
    if (
      allowWitness &&
      !hasActiveCaller &&
      this.witnessCooldown <= 0 &&
      dist >= 10 &&
      dist <= 34 &&
      Math.random() < (0.35 + (1 - this.temper) * 0.25)
    ) {
      this.witnessCooldown = 25;
      this.npc.state = 'CALL_911';
      this.npc.stateTimer = 3.2;
      this.npc.rotationY = yawFromDir(dx, dz); // Turn slightly away while dialing
      return;
    }

    // 4. Bystander Smartphone Recording: curious civilians film drama at safe distance
    if (
      dist >= 10.5 &&
      dist <= 35 &&
      this.curiosity > 0.50 &&
      Math.random() < this.curiosity
    ) {
      this.recordTarget.copy(origin);
      this.npc.state = 'RECORD_EVENT';
      this.npc.stateTimer = 4.5 + Math.random() * 3.5;
      this.npc.rotationY = yawFromDir(-dx, -dz);
      return;
    }

    // 5. Default: Panic & Flee
    this.npc.state = 'FLEE';
    this.npc.stateTimer = 8 + Math.random() * 4;
    this.npc.rotationY = yawFromDir(dx, dz);
  }

  /**
   * Release any held world reservations when NPC dies or gets recycled.
   */
  cleanup() {
    this.pendingStimulus = null;
    if (this.bench && this.bench.occupiedBy === this.npc) {
      this.bench.occupiedBy = null;
      this.bench = null;
    }
    if (this.beachSpot && this.beachSpot.occupiedBy === this.npc) {
      this.beachSpot.occupiedBy = null;
      this.beachSpot = null;
    }
    if (this.socialPartner && this.socialPartner.brain) {
      this.socialPartner.brain.socialPartner = null;
      this.socialPartner = null;
    }
    this.activity = null;
    this.sunbathePose = null;
    this.npc.mesh.rotation.set(0, this.npc.rotationY, 0);
  }
}
