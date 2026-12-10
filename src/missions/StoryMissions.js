import * as THREE from 'three';
import { Mission } from './Mission.js';
import { Vehicle } from '../entities/Vehicle.js';
import { Helicopter } from '../entities/Helicopter.js';
import { CURB_H, POLICE_HELIPAD } from '../world/CityLayout.js';
import { clamp, wrapAngle, yawFromDir } from '../core/MathUtils.js';

/**
 * MISSION 1: "FRESH OUT"
 * Prologue getaway from Precinct 04 to Lamar's Downtown Safehouse (Block [7, 7]).
 */
export class Mission1_FreshOut extends Mission {
  constructor(game) {
    super(game, {
      id: 'mission_1_fresh_out',
      chapter: 'CHAPTER 1 • MISSION 1 OF 3',
      title: 'FRESH OUT',
      reward: 1500
    });
    this.midCallSent = false;
  }

  onStart() {
    this.midCallSent = false;
    const { player, playerCar } = this.game;

    if (player.inVehicle) {
      this.enterDriveStage();
    } else {
      this.stepIndex = 0;
      this.setObjective(
        'ENTER YOUR GROTTI CHEETAH GT',
        'Walk to the red supercar parked at the curb and press [F]',
        {
          x: playerCar.position.x,
          z: playerCar.position.z,
          radius: 3.5,
          color: 0x00ffff,
          label: 'CHEETAH GT'
        }
      );
      this.game.missions.showComms(
        'LAMAR DAVIS',
        '#2ecc71',
        "Yo! Hop in the red Cheetah GT before the precinct guards start asking questions!"
      );
    }
  }

  enterDriveStage() {
    this.stepIndex = 1;
    this.setObjective(
      "DRIVE TO LAMAR'S DOWNTOWN SAFEHOUSE",
      'Follow the yellow GPS route on your radar to Block [7, 7]',
      {
        x: 315.0,
        z: 284.0,
        radius: 6.5,
        color: 0xf1c40f,
        label: 'SAFEHOUSE'
      }
    );
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#2ecc71',
      "She still purrs! Cruise southeast to my Downtown Safehouse garage—we got big business to discuss."
    );
  }

  onUpdate(_dt) {
    const { player, playerCar, cutscene } = this.game;

    if (this.stepIndex === 0) {
      // Keep waypoint locked to the car in case it rolled slightly
      if (this.waypoint) {
        this.waypoint.x = playerCar.position.x;
        this.waypoint.z = playerCar.position.z;
      }
      if (player.inVehicle) {
        this.enterDriveStage();
      }
      return;
    }

    if (this.stepIndex === 1) {
      const dist = Math.hypot(player.position.x - 315.0, player.position.z - 284.0);
      if (!this.midCallSent && dist < 145) {
        this.midCallSent = true;
        this.game.missions.showComms(
          'LAMAR DAVIS',
          '#2ecc71',
          "Almost here! Pull right into the neon-green safehouse courtyard off Central Ave."
        );
      }
      if (dist < 7.2) {
        this.stepIndex = 2;
        this.waypoint = null;
        this.game.missions.syncObjectiveUI();
        cutscene.playSafehouseReunion(() => {
          this.complete();
        });
      }
    }
  }
}

/**
 * MISSION 2: "ARMED & READY"
 * Gear up with Marcus at Ammu-Nation (Block [4, 2]), then scout the Vipers' Eastside Compound (Block [6, 3]).
 */
export class Mission2_ArmedAndReady extends Mission {
  constructor(game) {
    super(game, {
      id: 'mission_2_armed_ready',
      chapter: 'CHAPTER 1 • MISSION 2 OF 3',
      title: 'ARMED & READY',
      reward: 2000
    });
  }

  onStart() {
    this.stepIndex = 0;
    this.setObjective(
      'MEET MARCUS AT AMMU-NATION',
      'Drive north to the Ammu-Nation gun shop in Block [4, 2]',
      {
        x: 45.0,
        z: -170.5,
        radius: 5.5,
        color: 0xf1c40f,
        label: 'AMMU-NATION'
      }
    );
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#2ecc71',
      "Head straight north to Ammu-Nation. Marcus has a military SMG and Kevlar armor set aside for you."
    );
  }

  onUpdate(_dt) {
    const { player, cutscene } = this.game;

    if (this.stepIndex === 0) {
      const dist = Math.hypot(player.position.x - 45.0, player.position.z - -170.5);
      if (dist < 6.8) {
        this.stepIndex = 1;
        this.waypoint = null;
        this.game.missions.syncObjectiveUI();

        // Spawn preview props inside Block [6, 3] before the recon cutscene starts
        this.game.missions.spawnCompoundEnvironment();

        cutscene.playAmmuNationGearUp(() => {
          this.enterReconStage();
        });
      }
      return;
    }

    if (this.stepIndex === 2) {
      const dist = Math.hypot(player.position.x - 182.0, player.position.z - -45.0);
      if (dist < 7.8) {
        this.stepIndex = 3;
        this.waypoint = null;
        this.game.missions.syncObjectiveUI();
        cutscene.playCompoundRecon(() => {
          this.complete();
        });
      }
    }
  }

  enterReconStage() {
    this.stepIndex = 2;
    this.setObjective(
      "SCOUT THE VIPERS' EASTSIDE COMPOUND",
      'Drive east to the compound entrance at Block [6, 3]',
      {
        x: 182.0,
        z: -45.0,
        radius: 6.5,
        color: 0xf1c40f,
        label: 'VIPERS COMPOUND'
      }
    );
    this.game.missions.showComms(
      'MARCUS (AMMU-NATION)',
      '#e74c3c',
      "You're locked and loaded with the Micro SMG. Head east to the compound gate and scope out the Vipers."
    );
  }
}

/**
 * MISSION 3: "PAYBACK & PURSUIT"
 * Eliminate the 5 armed Viper Syndicate guards, seize the Armored Cash Briefcase,
 * evade the resulting 2-Star Police Pursuit, and deliver the cash to Lamar's Safehouse.
 */
export class Mission3_PaybackPursuit extends Mission {
  constructor(game) {
    super(game, {
      id: 'mission_3_payback_pursuit',
      chapter: 'CHAPTER 1 • FINALE (3 OF 3)',
      title: 'PAYBACK & PURSUIT',
      reward: 10000
    });
    this.guards = [];
    this.totalGuards = 5;
    this.briefcaseGroup = null;
  }

  onStart() {
    this.stepIndex = 0;
    this.guards = [];
    this.game.pedestrians.clearMissionActors();
    this.game.missions.spawnCompoundEnvironment();

    // Spawn glowing Armored Cash Briefcase on central crate at (225, CURB_H, -45)
    this.spawnBriefcaseProp();

    // Spawn 5 armed Viper Syndicate Enforcers guarding the compound
    const guardPosts = [
      { x: 211.5, z: -39.5, yaw: 1.57 },
      { x: 211.5, z: -50.5, yaw: 1.57 },
      { x: 222.0, z: -35.5, yaw: 0.45 },
      { x: 222.0, z: -54.5, yaw: 2.65 },
      { x: 230.5, z: -45.0, yaw: 1.57 }
    ];
    for (const post of guardPosts) {
      const g = this.game.pedestrians.spawnMissionGuard(post.x, post.z, post.yaw);
      this.guards.push(g);
    }

    this.updateGuardObjective();
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#2ecc71',
      "Weapons free! Wipe out those 5 Viper guards and grab our Armored Cash Briefcase from the center crate!"
    );
  }

  spawnBriefcaseProp() {
    const group = new THREE.Group();
    group.position.set(225.0, CURB_H, -45.0);

    // Base military crate
    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 0.85, 1.1),
      new THREE.MeshStandardMaterial({ color: 0x2c3e50, roughness: 0.7, metalness: 0.3 })
    );
    crate.position.y = 0.425;
    group.add(crate);

    // Floating golden armored cash briefcase
    const briefcase = new THREE.Mesh(
      new THREE.BoxGeometry(0.72, 0.42, 0.52),
      new THREE.MeshStandardMaterial({
        color: 0xf1c40f,
        emissive: 0x9a7d0a,
        emissiveIntensity: 0.8,
        metalness: 0.75,
        roughness: 0.2
      })
    );
    briefcase.position.y = 1.25;
    group.add(briefcase);

    // Handle bar
    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.1, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.9 })
    );
    handle.position.y = 1.5;
    group.add(handle);

    this.briefcaseMesh = briefcase;
    this.briefcaseGroup = this.addTempMesh(group);
  }

  getLivingGuardCount() {
    return this.guards.filter((g) => g && g.state !== 'DEAD').length;
  }

  updateGuardObjective() {
    const alive = this.getLivingGuardCount();
    const killed = this.totalGuards - alive;
    this.setObjective(
      `ELIMINATE VIPER SYNDICATE ENFORCERS (${killed} / ${this.totalGuards})`,
      'Use [Right-Click] to aim and [Left-Click] to fire • Red diamonds mark targets',
      {
        x: 225.0,
        z: -45.0,
        radius: 3.5,
        color: 0xff1744,
        label: 'VIPER STRONGHOLD'
      }
    );
  }

  onNPCKilled(npc) {
    if (this.stage !== 'active') return;
    if (this.stepIndex === 0 && npc.isMissionActor) {
      const alive = this.getLivingGuardCount();
      if (alive <= 0) {
        this.enterBriefcasePickupStage();
      } else {
        this.updateGuardObjective();
      }
    }
  }

  enterBriefcasePickupStage() {
    this.stepIndex = 1;
    this.setObjective(
      'COLLECT THE ARMORED CASH BRIEFCASE',
      'Walk up to the golden crate in the center of the compound',
      {
        x: 225.0,
        z: -45.0,
        radius: 2.8,
        color: 0x2ecc71,
        label: 'CASH BRIEFCASE'
      }
    );
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#2ecc71',
      "All Viper guards are down! Grab the Armored Cash Briefcase before the cops roll up!"
    );
  }

  enterPursuitStage() {
    this.stepIndex = 2;
    if (this.briefcaseGroup && this.briefcaseGroup.parent) {
      this.briefcaseGroup.parent.remove(this.briefcaseGroup);
    }
    this.game.player.addCash(5000);
    this.game.audio.play('cratePickup', 1.0);

    // Ensure at least a 2-Star Police Pursuit is active
    if (this.game.police.wantedLevel < 2) {
      this.game.police.addCrime(4);
    }

    this.setObjective(
      'LOSE THE COPS — EVADE THE POLICE PURSUIT',
      "Break line-of-sight (>62m) or drive through Westside Pay'n'Spray (Block [1, 3])",
      {
        x: -225.0,
        z: -21.0,
        radius: 5.5,
        color: 0x00ffff,
        label: "PAY 'N' SPRAY"
      }
    );
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#2ecc71',
      "You got the $50K case! Vice City PD is swarming—outdrive them or hit the Westside Pay'n'Spray to clear your heat!"
    );
  }

  enterReturnStage() {
    this.stepIndex = 3;
    this.setObjective(
      "DELIVER THE BRIEFCASE TO LAMAR'S SAFEHOUSE",
      'Drive back to the Downtown Safehouse in Block [7, 7]',
      {
        x: 315.0,
        z: 284.0,
        radius: 6.5,
        color: 0x2ecc71,
        label: 'SAFEHOUSE DROP-OFF'
      }
    );
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#2ecc71',
      "Cops lost your trail! Bring that cash briefcase back to the Downtown Safehouse!"
    );
  }

  onUpdate(dt) {
    const { player, police, cutscene } = this.game;

    if (this.briefcaseMesh) {
      this.briefcaseMesh.rotation.y += dt * 2.2;
      this.briefcaseMesh.position.y = 1.25 + Math.sin(performance.now() * 0.005) * 0.1;
    }

    // Step 0: Guard elimination check
    if (this.stepIndex === 0) {
      if (this.getLivingGuardCount() <= 0) {
        this.enterBriefcasePickupStage();
        return;
      }
      // Also allow bold players to snatch the briefcase directly if they reach the crate on foot
      const distToCase = Math.hypot(player.position.x - 225.0, player.position.z - -45.0);
      if (distToCase < 2.6 && !player.inVehicle && this.getLivingGuardCount() <= 2) {
        this.enterPursuitStage();
      }
      return;
    }

    // Step 1: Collect the briefcase
    if (this.stepIndex === 1) {
      const dist = Math.hypot(player.position.x - 225.0, player.position.z - -45.0);
      if (dist < 3.4) {
        this.enterPursuitStage();
      }
      return;
    }

    // Step 2: Evade police pursuit
    if (this.stepIndex === 2) {
      if (police.wantedLevel === 0) {
        this.enterReturnStage();
      }
      return;
    }

    // Step 3: Return to Lamar's Safehouse (if cops spot player again, must lose them first)
    if (this.stepIndex === 3) {
      if (police.wantedLevel > 0) {
        this.stepIndex = 2;
        this.setObjective(
          'LOSE THE COPS BEFORE ENTERING THE SAFEHOUSE',
          "Evade police pursuit or use the Westside Pay'n'Spray",
          {
            x: -225.0,
            z: -21.0,
            radius: 5.5,
            color: 0x00ffff,
            label: "PAY 'N' SPRAY"
          }
        );
        return;
      }

      const dist = Math.hypot(player.position.x - 315.0, player.position.z - 284.0);
      if (dist < 7.2) {
        this.stepIndex = 4;
        this.waypoint = null;
        this.game.missions.syncObjectiveUI();
        cutscene.playChapterFinale(() => {
          this.complete();
        });
      }
    }
  }
}

/**
 * BONUS SIDE CONTRACT: "MIDNIGHT STREET SPRINT"
 * Repeatable high-speed checkpoint race across the Vice City boulevards.
 */
export class Mission4_StreetSprint extends Mission {
  constructor(game) {
    super(game, {
      id: 'mission_4_street_sprint',
      chapter: 'SIDE CONTRACT • STREET RACE',
      title: 'NEON BOULEVARD SPRINT',
      reward: 5000
    });
    this.checkpoints = [
      { x: 0.0, z: 90.0, label: 'CHECKPOINT 1/6 — CENTRAL AVE' },
      { x: -180.0, z: 90.0, label: 'CHECKPOINT 2/6 — WEST BOULEVARD' },
      { x: -180.0, z: -180.0, label: 'CHECKPOINT 3/6 — PRECINCT CORNER' },
      { x: 90.0, z: -180.0, label: 'CHECKPOINT 4/6 — NORTH AMMU STRIP' },
      { x: 180.0, z: 0.0, label: 'CHECKPOINT 5/6 — EASTSIDE OVERPASS' },
      { x: 315.0, z: 284.0, label: 'FINISH LINE — DOWNTOWN SAFEHOUSE' }
    ];
    this.cpIndex = 0;
  }

  onStart() {
    this.cpIndex = 0;
    this.timer = 95.0;
    this.syncCheckpoint();
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#00ffff',
      "Street race time! Hit all 6 glowing cyan checkpoints across Vice City before the 95-second clock runs out!"
    );
  }

  syncCheckpoint() {
    const cp = this.checkpoints[this.cpIndex];
    this.setObjective(
      `RACE THROUGH ${cp.label}`,
      `Checkpoints Cleared: ${this.cpIndex} / ${this.checkpoints.length} • Keep your speed up!`,
      {
        x: cp.x,
        z: cp.z,
        radius: 8.5,
        color: 0x00ffff,
        label: `CP ${this.cpIndex + 1}`
      }
    );
  }

  onUpdate(_dt) {
    const { player } = this.game;
    const cp = this.checkpoints[this.cpIndex];
    if (!cp) return;

    const dist = Math.hypot(player.position.x - cp.x, player.position.z - cp.z);
    if (dist < 10.5) {
      this.game.audio.play('pickup', 0.95);
      this.cpIndex++;
      if (this.cpIndex >= this.checkpoints.length) {
        this.complete();
      } else {
        this.syncCheckpoint();
      }
    }
  }
}

/**
 * VICE ISLAND CONTRACT: "OCEAN BAY CROSSING"
 * Cross the newly unlocked Ocean Bay Suspension Bridge into Vice Island's Ocean Drive Strip.
 */
export class Mission5_ViceBridgeRun extends Mission {
  constructor(game) {
    super(game, {
      id: 'mission_5_vice_bridge_run',
      chapter: 'VICE ISLAND • CHAPTER 2',
      title: 'OCEAN BAY CROSSING',
      reward: 3500
    });
    this.checkpoints = [
      { x: -360.0, z: 0.0, label: 'WEST BRIDGE ENTRANCE' },
      { x: -540.0, z: 0.0, label: 'OCEAN BAY BRIDGE SPAN' },
      { x: -720.0, z: 0.0, label: 'VICE ISLAND APPROACH' },
      { x: -1215.0, z: 0.0, label: 'OCEAN DRIVE NEON STRIP' }
    ];
    this.cpIndex = 0;
  }

  onStart() {
    this.cpIndex = 0;
    this.game.setBridgeOpen(true);
    this.syncCheckpoint();
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#00e5ff',
      "Ocean Bay Bridge is wide open! Cruise west across the suspension span to check out our new turf on Ocean Drive!"
    );
  }

  syncCheckpoint() {
    const cp = this.checkpoints[this.cpIndex];
    this.setObjective(
      `HEAD TO ${cp.label}`,
      `Waypoint ${this.cpIndex + 1} / ${this.checkpoints.length} • Follow the GPS across the bridge`,
      {
        x: cp.x,
        z: cp.z,
        radius: 9.0,
        color: 0x00e5ff,
        label: cp.label
      }
    );
  }

  onUpdate(_dt) {
    const { player } = this.game;
    const cp = this.checkpoints[this.cpIndex];
    if (!cp) return;
    const dist = Math.hypot(player.position.x - cp.x, player.position.z - cp.z);
    if (dist < 11.0) {
      this.game.audio.play('pickup', 0.9);
      this.cpIndex++;
      if (this.cpIndex >= this.checkpoints.length) {
        this.complete();
      } else {
        this.syncCheckpoint();
      }
    }
  }
}

/**
 * CHAPTER 2 • MISSION 6: "VIP EXTRACTION"
 * Lamar's kidnapping job: Grab the black Rumpo Van, intercept Don Moretti's stretch limo
 * at Vice Galleria Mall (Block [3, 3]), snatch his daughter Isabella in a van ambush,
 * evade the 3-Star pursuit, and deliver her to Lamar's Downtown Safehouse.
 */
export class Mission6_VIPExtraction extends Mission {
  constructor(game) {
    super(game, {
      id: 'mission_6_vip_extraction',
      chapter: 'CHAPTER 2 • SYNDICATE LEVERAGE',
      title: 'VIP EXTRACTION',
      reward: 25000
    });
    this.van = null;
    this.enforcers = [];
  }

  onStart() {
    this.stepIndex = 0;
    this.enforcers = [];
    this.game.missions.spawnMallEntranceEnvironment();
    this.game.missions.clearMissionVehicles();

    // Spawn the matte-black Bravado Rumpo Van outside Lamar's Safehouse
    const vanX = 306.0;
    const vanZ = 284.0;
    this.van = new Vehicle(
      this.game.scene,
      this.game.layout,
      this.game.colliders,
      this.game.audio,
      'van',
      vanX,
      vanZ,
      0,
      0x181b20
    );
    this.game.missions.missionVehicles.push(this.van);

    this.setObjective(
      'ENTER THE BLACK TACTICAL VAN',
      "Walk to the black Rumpo Van outside Lamar's Safehouse and press [F]",
      {
        x: vanX,
        z: vanZ,
        radius: 4.0,
        color: 0x00ffff,
        label: 'RUMPO VAN'
      }
    );
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#2ecc71',
      "Don Moretti's daughter Isabella is hitting Vice Galleria Mall in a stretch limo. Grab the black van outside and intercept them!"
    );
  }

  enterMallApproachStage() {
    this.stepIndex = 1;
    this.setObjective(
      'INTERCEPT THE LIMO AT VICE GALLERIA MALL',
      'Drive the black van to the mall curb on Central Plaza Ave (Block [3, 3])',
      {
        x: -45.0,
        z: -81.0,
        radius: 6.5,
        color: 0xf1c40f,
        label: 'VICE GALLERIA MALL'
      }
    );
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#2ecc71',
      "Pull right up to the Vice Galleria Mall entrance as soon as their limo drops them off!"
    );
  }

  enterPursuitStage() {
    this.stepIndex = 2;

    // Spawn 2 armed Moretti Mafia bodyguards at the mall curb
    const g1 = this.game.pedestrians.spawnMissionGuard(-50.5, -78.5, 0.2);
    const g2 = this.game.pedestrians.spawnMissionGuard(-39.5, -78.5, -0.2);
    this.enforcers.push(g1, g2);

    // Trigger 3-Star Police Pursuit
    if (this.game.police.wantedLevel < 3) {
      this.game.police.addCrime(6);
    }

    this.setObjective(
      'EVADE THE 3-STAR PURSUIT — KEEP THE VAN INTACT',
      "Outrun the cops (>62m) or hit Westside Pay'n'Spray (Block [1, 3])",
      {
        x: -225.0,
        z: -21.0,
        radius: 5.5,
        color: 0x00ffff,
        label: "PAY 'N' SPRAY"
      }
    );
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#e74c3c',
      "You got Isabella! Don Moretti just called in every dirty cop in the city—lose the 3-star heat!"
    );
  }

  enterDeliveryStage() {
    this.stepIndex = 3;
    this.setObjective(
      "DELIVER THE VAN TO LAMAR'S SAFEHOUSE",
      'Drive the van with Isabella back to the Downtown Safehouse (Block [7, 7])',
      {
        x: 315.0,
        z: 284.0,
        radius: 6.5,
        color: 0x2ecc71,
        label: 'SAFEHOUSE GARAGE'
      }
    );
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#2ecc71',
      "Heat's off! Bring the van and Don Moretti's daughter straight into the Safehouse garage!"
    );
  }

  onUpdate(_dt) {
    const { player, police, cutscene } = this.game;

    if (this.van && this.van.isDestroyed) {
      this.fail('THE VAN WAS DESTROYED');
      return;
    }

    // Step 0: Wait for player to enter the black Rumpo Van
    if (this.stepIndex === 0) {
      if (this.waypoint && this.van) {
        this.waypoint.x = this.van.position.x;
        this.waypoint.z = this.van.position.z;
      }
      if (player.inVehicle && player.currentVehicle === this.van) {
        this.enterMallApproachStage();
      }
      return;
    }

    // Step 1: Drive the van to Vice Galleria Mall
    if (this.stepIndex === 1) {
      const dist = Math.hypot(player.position.x - -45.0, player.position.z - -81.0);
      if (dist < 8.5 && player.inVehicle && player.currentVehicle === this.van) {
        this.stepIndex = 1.5;
        this.waypoint = null;
        this.game.missions.syncObjectiveUI();
        cutscene.playMallKidnapCutscene(this.van, () => {
          this.enterPursuitStage();
        });
      }
      return;
    }

    // Step 2: Evade the 3-Star Pursuit
    if (this.stepIndex === 2) {
      if (police.wantedLevel === 0) {
        this.enterDeliveryStage();
      }
      return;
    }

    // Step 3: Deliver the van to Lamar's Safehouse
    if (this.stepIndex === 3) {
      if (police.wantedLevel > 0) {
        this.stepIndex = 2;
        this.setObjective(
          'LOSE THE COPS BEFORE ENTERING THE SAFEHOUSE',
          "Evade police pursuit or use the Westside Pay'n'Spray",
          {
            x: -225.0,
            z: -21.0,
            radius: 5.5,
            color: 0x00ffff,
            label: "PAY 'N' SPRAY"
          }
        );
        return;
      }

      const dist = Math.hypot(player.position.x - 315.0, player.position.z - 284.0);
      if (dist < 7.8 && player.inVehicle && player.currentVehicle === this.van) {
        this.stepIndex = 4;
        this.waypoint = null;
        this.game.missions.syncObjectiveUI();
        cutscene.playKidnapFinaleCutscene(this.van, () => {
          this.complete();
        });
      }
    }
  }

  onCleanup() {
    this.game.missions.clearMissionVehicles();
    this.van = null;
    this.enforcers = [];
  }
}

/**
 * CHAPTER 2 • MISSION 7: "SKYHAMMER PURSUIT"
 * Aerial helicopter gunship chase: Board an armed machine-gun helicopter (LSPD Tactical Gunship
 * or FH-1 Hunter), intercept Enzo "The Ghost" Conti's armored gold Pegassi Infernus SV and
 * two Moretti Cartel Baller SUV escorts racing across Los Santos and the Ocean Bay Suspension Bridge
 * toward Escobar International Airport, shred the convoy with twin rotary machine guns, and
 * touch down at the extraction helipad.
 */
export class Mission7_SkyhammerPursuit extends Mission {
  constructor(game) {
    super(game, {
      id: 'mission_7_skyhammer_pursuit',
      chapter: 'CHAPTER 2 • AERIAL INTERCEPT',
      title: 'SKYHAMMER PURSUIT',
      reward: 35000
    });

    this.heli = null;
    this.targetCar = null;
    this.escorts = [];
    this.route = [
      { x: 90, z: -90 },
      { x: 0, z: -90 },
      { x: 0, z: 90 },
      { x: -270, z: 90 },
      { x: -270, z: 0 },
      { x: -368, z: 0 },
      { x: -540, z: 0 },
      { x: -712, z: 0 },
      { x: -810, z: 0 },
      { x: -810, z: 165 } // Escobar Airport Terminal extraction
    ];
    this.targetRouteIdx = 1;
    this.escortRouteIdx = [1, 1];
    this.escortFireTimers = [1.8, 2.6];
    this.lastTargetHP = 950;
    this.evadeTimer = 0;
    this.called60 = false;
    this.called30 = false;
    this.calledBridge = false;
    this.abandonedTimer = 0;
    this.targetMarkerGroup = null;
    this.hpBarFill = null;
    this.landingZone = null;
    this._onRoofWaypoint = false;
  }

  onStart() {
    this.stepIndex = 0;
    this.heli = null;
    this.targetCar = null;
    this.escorts = [];
    this.targetRouteIdx = 1;
    this.escortRouteIdx = [1, 1];
    this.escortFireTimers = [1.8, 2.6];
    this.evadeTimer = 0;
    this.called60 = false;
    this.called30 = false;
    this.calledBridge = false;
    this.abandonedTimer = 0;
    this.targetMarkerGroup = null;
    this.hpBarFill = null;
    this.landingZone = null;
    this._onRoofWaypoint = false;

    this.game.missions.clearMissionVehicles();
    if (typeof this.game.setBridgeOpen === 'function') {
      this.game.setBridgeOpen(true);
    }

    const { player } = this.game;
    if (player.inVehicle && player.currentVehicle?.isHelicopter && player.currentVehicle?.hasMachineGuns) {
      this.heli = player.currentVehicle;
      this.launchPursuitIntro();
      return;
    }

    // Ensure a full-health armed gunship is ready on Precinct 04 Rooftop Helipad
    this.heli = this.ensureArmedHelipadGunship();
    this._syncBoardWaypoint();
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#2ecc71',
      "Enzo Conti just hit our courier and bolted in a gold Infernus SV! Get to Precinct 04's rooftop helipad and grab the armed LSPD Gunship!"
    );
  }

  ensureArmedHelipadGunship() {
    const existing = (this.game.aircrafts || []).find(
      (ac) => ac && ac.isHelicopter && ac.hasMachineGuns && !ac.isDestroyed &&
        Math.hypot(ac.position.x - POLICE_HELIPAD.cx, ac.position.z - POLICE_HELIPAD.cz) < 28
    );
    if (existing) {
      existing.health = existing.maxHealth;
      return existing;
    }

    const missionHeli = new Helicopter(
      this.game.scene,
      this.game.layout,
      this.game.colliders,
      this.game.audio,
      'police_maverick',
      POLICE_HELIPAD.cx,
      POLICE_HELIPAD.cz,
      Math.PI,
      null,
      POLICE_HELIPAD.roofY
    );
    this.game.missions.missionVehicles.push(missionHeli);
    return missionHeli;
  }

  _syncBoardWaypoint() {
    const onRoof = this.game.player.position.y >= 8.0;
    this._onRoofWaypoint = onRoof;
    if (onRoof && this.heli) {
      this.setObjective(
        'BOARD THE ARMED TACTICAL GUNSHIP',
        'Press [F] next to the LSPD Tactical Gunship to spool up the rotors',
        {
          x: this.heli.position.x,
          z: this.heli.position.z,
          radius: 5.0,
          color: 0x00e5ff,
          label: 'GUNSHIP'
        }
      );
    } else {
      const elev = POLICE_HELIPAD.elevatorBase;
      this.setObjective(
        'REACH PRECINCT 04 ROOFTOP HELIPAD',
        'Use the Precinct 04 Helipad Elevator [E] (Block [2, 2]) or board any armed Gunship / Hunter [F]',
        {
          x: elev.x,
          z: elev.z,
          radius: 4.5,
          color: 0x00e5ff,
          label: 'HELIPAD ELEVATOR'
        }
      );
    }
  }

  spawnConvoy() {
    const start = this.route[0];
    const next = this.route[1];
    const startYaw = yawFromDir(next.x - start.x, next.z - start.z);

    // Target: Enzo's armored matte-gold Pegassi Infernus SV
    this.targetCar = new Vehicle(
      this.game.scene,
      this.game.layout,
      this.game.colliders,
      this.game.audio,
      'supercar',
      start.x,
      start.z - 2.0,
      startYaw,
      0xd4af37
    );
    this.targetCar.maxHealth = 950;
    this.targetCar.health = 950;
    this.targetCar.isOccupied = true;
    this.targetCar.driver = 'mission_ai';
    this.targetCar.isMissionAI = true;
    this.targetCar.isMissionTarget = true;
    this.targetCar.setHeadlights(true);
    this.game.missions.missionVehicles.push(this.targetCar);
    this.lastTargetHP = 950;

    // Two black Moretti Cartel Baller SUV escorts trailing Enzo
    const offsets = [
      { dx: 12.5, dz: -3.2 },
      { dx: 24.5, dz: 1.8 }
    ];
    this.escorts = [];
    for (let i = 0; i < offsets.length; i++) {
      const suv = new Vehicle(
        this.game.scene,
        this.game.layout,
        this.game.colliders,
        this.game.audio,
        'suv',
        start.x + offsets[i].dx,
        start.z + offsets[i].dz,
        startYaw,
        0x14171a
      );
      suv.maxHealth = 380;
      suv.health = 380;
      suv.isOccupied = true;
      suv.driver = 'mission_ai';
      suv.isMissionAI = true;
      suv.isMissionTarget = true;
      suv.setHeadlights(true);
      this.game.missions.missionVehicles.push(suv);
      this.escorts.push(suv);
    }

    this.buildTargetAerialMarker();
  }

  buildTargetAerialMarker() {
    const group = new THREE.Group();

    // Tall glowing crimson beacon diamond visible from high altitude
    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.45, 0),
      new THREE.MeshBasicMaterial({ color: 0xff1744 })
    );
    diamond.position.y = 6.2;
    group.add(diamond);

    // Outer target lock ring around the car
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(3.2, 3.85, 24),
      new THREE.MeshBasicMaterial({
        color: 0xff1744,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.25;
    group.add(ring);

    // Overhead 3D armor bar (background + crimson fill)
    const barBg = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 0.55),
      new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide })
    );
    barBg.position.y = 8.4;
    group.add(barBg);

    const barFill = new THREE.Mesh(
      new THREE.PlaneGeometry(4.9, 0.36),
      new THREE.MeshBasicMaterial({ color: 0xff2e4c, side: THREE.DoubleSide })
    );
    barFill.position.set(0, 8.4, 0.04);
    group.add(barFill);

    this.hpBarFill = barFill;
    this.targetMarkerGroup = this.addTempMesh(group);
  }

  launchPursuitIntro() {
    this.stepIndex = 0.5;
    this.waypoint = null;
    this.game.missions.syncObjectiveUI();

    this.spawnConvoy();

    if (this.game.cutscene && typeof this.game.cutscene.playSkyhammerIntroCutscene === 'function') {
      this.game.cutscene.playSkyhammerIntroCutscene(this.heli, this.targetCar, this.escorts, () => {
        this.enterAerialChaseStage();
      });
    } else {
      this.enterAerialChaseStage();
    }
  }

  enterAerialChaseStage() {
    this.stepIndex = 1;
    this.updateChaseObjective();
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#2ecc71',
      "Weapons hot! Hold [SPACE] to climb, track the red target diamond, and shred Enzo's gold Infernus with [LEFT CLICK / V]!"
    );
  }

  updateChaseObjective() {
    if (!this.targetCar) return;
    const pct = Math.max(0, Math.ceil((this.targetCar.health / this.targetCar.maxHealth) * 100));
    this.setObjective(
      "DESTROY ENZO'S ARMORED GETAWAY CAR",
      `Target Armor: ${pct}% • Fire Twin Machine Guns [LEFT CLICK / V] before he reaches Escobar Airport!`,
      {
        x: this.targetCar.position.x,
        z: this.targetCar.position.z,
        radius: 6.0,
        color: 0xff1744,
        label: 'ENZO CONTI',
        hideMarker: true
      }
    );
  }

  enterExtractionStage() {
    this.stepIndex = 2;
    this.clearTempMeshes();
    this.targetMarkerGroup = null;
    this.hpBarFill = null;

    if (this.game.police) {
      this.game.police.clearPolice();
    }

    // Pick nearest helipad (Precinct 04 on Los Santos side, Escobar Airport Apron on Vice Island side)
    const onViceIsland = this.game.player.position.x <= -540;
    this.landingZone = onViceIsland
      ? { x: -822, z: 110, label: 'ESCOBAR HELIPAD APRON' }
      : { x: POLICE_HELIPAD.cx, z: POLICE_HELIPAD.cz, label: 'PRECINCT 04 HELIPAD' };

    this.setObjective(
      `LAND THE GUNSHIP AT ${this.landingZone.label}`,
      'Descend smoothly with [SHIFT] into the glowing green extraction zone',
      {
        x: this.landingZone.x,
        z: this.landingZone.z,
        radius: 9.0,
        color: 0x2ecc71,
        label: this.landingZone.label
      }
    );
    this.game.missions.showComms(
      'LAMAR DAVIS',
      '#2ecc71',
      "BOOM! Enzo's Infernus is toast and I jammed the LSPD frequency. Set the gunship down at the green landing zone for your $35K!"
    );
  }

  _stepAICarAlongRoute(car, routeIdx, desiredSpeed, laneOffset, dt) {
    if (!car || car.isDestroyed) return routeIdx;
    const wp = this.route[routeIdx];
    if (!wp) return routeIdx;

    const tx = wp.x;
    const tz = wp.z + laneOffset;
    const dx = tx - car.position.x;
    const dz = tz - car.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 14.0 && routeIdx < this.route.length - 1) {
      return routeIdx + 1;
    }

    const desiredYaw = yawFromDir(dx, dz);
    const angleDiff = wrapAngle(desiredYaw - car.rotationY);
    const steer = clamp(angleDiff * 2.1, -1, 1);

    // Slow slightly for sharp 90-degree avenue turns so the car never slams buildings
    const cornerScale = Math.abs(angleDiff) > 0.65 ? 0.55 : (Math.abs(angleDiff) > 0.32 ? 0.78 : 1.0);
    const targetSpd = desiredSpeed * cornerScale;

    let throttle = 0;
    let brake = 0;
    if (car.speed < targetSpd - 1.5) throttle = 1.0;
    else if (car.speed > targetSpd + 3.0) brake = 0.65;
    else throttle = 0.45;

    car.stepPhysics(dt, { throttle, brake, steer, handbrake: false }, this.game.effects);
    return routeIdx;
  }

  onUpdate(dt) {
    const { player, effects, audio, cameraController } = this.game;

    // Step 0: Wait for player to board an armed machine-gun helicopter
    if (this.stepIndex === 0) {
      if (player.inVehicle && player.currentVehicle?.isHelicopter && player.currentVehicle?.hasMachineGuns) {
        this.heli = player.currentVehicle;
        this.launchPursuitIntro();
        return;
      }
      const onRoofNow = player.position.y >= 8.0;
      if (onRoofNow !== this._onRoofWaypoint) {
        this._syncBoardWaypoint();
      }
      return;
    }

    // Ignore updates while intro cutscene is playing
    if (this.stepIndex === 0.5) return;

    // Check gunship destruction
    if (!this.heli || this.heli.isDestroyed) {
      this.fail('GUNSHIP DESTROYED');
      return;
    }

    // Step 1: Active aerial pursuit & machine gun strafing
    if (this.stepIndex === 1) {
      const target = this.targetCar;
      if (!target) return;

      // Check target destruction -> victory!
      if (target.isDestroyed) {
        if (effects && typeof effects.spawnRocketExplosion === 'function') {
          effects.spawnRocketExplosion(target.position);
        }
        if (audio) audio.play('explosion', 1.35, 0.75);
        if (cameraController) cameraController.addShake(1.1);
        this.enterExtractionStage();
        return;
      }

      // Detect fresh hits for evasive weaving & HP readout sync
      if (target.health < this.lastTargetHP) {
        this.evadeTimer = 1.4;
        this.lastTargetHP = target.health;
        this.updateChaseObjective();
      }
      if (this.evadeTimer > 0) this.evadeTimer = Math.max(0, this.evadeTimer - dt);

      // Adaptive rubber-banding speed based on helicopter distance
      const distXZ = Math.hypot(player.position.x - target.position.x, player.position.z - target.position.z);
      let cruiseSpeed = 27.0;
      if (distXZ < 55) cruiseSpeed = 33.5;
      else if (distXZ > 155) cruiseSpeed = 19.5;

      // Evasive lane weave when taking rotary cannon fire
      const weaveOffset = this.evadeTimer > 0 ? Math.sin(performance.now() * 0.008) * 3.4 : -2.0;
      this.targetRouteIdx = this._stepAICarAlongRoute(target, this.targetRouteIdx, cruiseSpeed, weaveOffset, dt);

      // Update escort SUVs & return fire if player hovers low and slow
      for (let i = 0; i < this.escorts.length; i++) {
        const suv = this.escorts[i];
        if (!suv || suv.isDestroyed) continue;
        const escortSpeed = clamp(cruiseSpeed * 0.94, 17, 29);
        this.escortRouteIdx[i] = this._stepAICarAlongRoute(
          suv,
          this.escortRouteIdx[i],
          escortSpeed,
          i === 0 ? -3.0 : 2.8,
          dt
        );

        // Escort gunner fires upward tracers if player hovers low (<22m) and slow (<8m/s)
        this.escortFireTimers[i] -= dt;
        const dSuv = Math.hypot(this.heli.position.x - suv.position.x, this.heli.position.z - suv.position.z);
        if (this.escortFireTimers[i] <= 0 && dSuv < 68 && this.heli.position.y < 24 && this.heli.speed < 9.0) {
          this.escortFireTimers[i] = 1.35 + Math.random() * 0.6;
          const origin = new THREE.Vector3(suv.position.x, suv.position.y + 1.8, suv.position.z);
          const aimPt = this.heli.position.clone().add(new THREE.Vector3(
            (Math.random() - 0.5) * 1.4,
            1.2 + (Math.random() - 0.5) * 1.2,
            (Math.random() - 0.5) * 1.4
          ));
          if (effects) effects.spawnTracer(origin, aimPt);
          if (audio) audio.play('gunshot', 0.45, 1.05);
          this.heli.takeDamage(6, effects);
        }
      }

      // Sync moving waypoint + 3D aerial target reticle & armor bar
      if (this.waypoint) {
        this.waypoint.x = target.position.x;
        this.waypoint.z = target.position.z;
      }
      if (this.targetMarkerGroup) {
        this.targetMarkerGroup.position.copy(target.position);
        const diamond = this.targetMarkerGroup.children[0];
        if (diamond) {
          diamond.rotation.y += dt * 3.2;
          diamond.position.y = 6.2 + Math.sin(performance.now() * 0.006) * 0.65;
        }
        // Billboard the overhead HP bar toward the active camera
        const camPos = this.game.camera.position;
        const lookYaw = Math.atan2(camPos.x - target.position.x, camPos.z - target.position.z);
        if (this.targetMarkerGroup.children[2]) this.targetMarkerGroup.children[2].rotation.y = lookYaw;
        if (this.hpBarFill) {
          const frac = clamp(target.health / target.maxHealth, 0.01, 1);
          this.hpBarFill.scale.x = frac;
          this.hpBarFill.rotation.y = lookYaw;
        }
      }

      // Dynamic damage milestones & radio comms
      const hpRatio = target.health / target.maxHealth;
      if (!this.called60 && hpRatio < 0.6) {
        this.called60 = true;
        this.game.missions.showComms(
          'LAMAR DAVIS',
          '#2ecc71',
          "Enzo's engine block is smoking! Stay on his tail and keep pouring rounds into that Infernus!"
        );
      }
      if (!this.called30 && hpRatio < 0.3) {
        this.called30 = true;
        this.game.missions.showComms(
          'ENZO CONTI (INTERCEPTED)',
          '#ff4757',
          "MAYDAY! This psycho's got a gunship right on top of us—armor's failing, floor it to the airport!"
        );
      }
      if (!this.calledBridge && target.position.x < -360) {
        this.calledBridge = true;
        this.game.missions.showComms(
          'LAMAR DAVIS',
          '#f1c40f',
          "He's crossing the Ocean Bay Bridge! Wide open shot over the water—finish him before Vice Island!"
        );
      }

      // Extra smoke & sparks when heavily damaged
      if (effects && hpRatio < 0.6 && Math.random() < 0.45) {
        effects.createTireSmoke(new THREE.Vector3(target.position.x, target.position.y + 1.1, target.position.z));
        if (hpRatio < 0.3 && Math.random() < 0.4 && typeof effects.createRocketTrailFire === 'function') {
          effects.createRocketTrailFire(
            new THREE.Vector3(target.position.x, target.position.y + 0.9, target.position.z),
            new THREE.Vector3(0, 1, 0)
          );
        }
      }

      // Fail check 1: Target escaped into Escobar International Airport
      const finalWp = this.route[this.route.length - 1];
      if (Math.hypot(target.position.x - finalWp.x, target.position.z - finalWp.z) < 18.0) {
        this.fail('ENZO ESCAPED TO ESCOBAR AIRPORT');
        return;
      }

      // Fail check 2: Player lost the convoy (> 380m for 6 seconds)
      if (distXZ > 380) {
        this.abandonedTimer += dt;
        if (this.abandonedTimer > 6.0) {
          this.fail('TARGET LOST');
        }
      } else {
        this.abandonedTimer = 0;
      }
      return;
    }

    // Step 2: VTOL Extraction Touchdown
    if (this.stepIndex === 2 && this.landingZone) {
      const dist = Math.hypot(this.heli.position.x - this.landingZone.x, this.heli.position.z - this.landingZone.z);
      if (dist < 15.0 && !this.heli.isAirborne && this.heli.speed < 4.5) {
        this.complete();
      }
    }
  }

  onCleanup() {
    this.game.missions.clearMissionVehicles();
    this.heli = null;
    this.targetCar = null;
    this.escorts = [];
    this.targetMarkerGroup = null;
    this.hpBarFill = null;
    this.landingZone = null;
  }
}
