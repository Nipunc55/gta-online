# Missions, Economy & Activity Systems

## Overview
This document specifies the mission structure, progression loops, financial economy, dynamic side-activities, and integration interfaces for developing scripted quests, delivery contracts, checkpoint races, and crime jobs within the open world.

## Source Files & Hooks
- Economy & Cash State: [`src/entities/Player.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/Player.js)
- Browser Local Storage Persistence: [`src/core/SaveManager.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/SaveManager.js)
- Global Event Bus: [`src/core/EventBus.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/EventBus.js)
- Mission Lifecycle & Coordinator: [`src/missions/MissionManager.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/missions/MissionManager.js)
- Map Landmarks & Zones: [`src/world/CityLayout.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityLayout.js), [`src/world/CityGenerator.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityGenerator.js)
- HUD & Action Prompts: [`src/ui/HUD.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/HUD.js)

---

## Economy Architecture

```
                   ┌─────────────────────────────┐
                   │    Player Wallet Balance    │
                   │   ($2,500 Starting Cash)    │
                   └──────────────┬──────────────┘
                                  │
          ▲ Inflow                │ Outflow ▼
          │                       │
┌──────────────────────┐    ┌──────────────────────┐
│ Cash Drops from NPCs │    │ Ammu-Nation Arsenal  │
│  (Civilians: $45)    │    │  (Weapons & Ammo)    │
│  (Gangsters: $120)   │    └──────────────────────┘
└──────────────────────┘    ┌──────────────────────┐
┌──────────────────────┐    │ Vehicle Repairs &    │
│ Mission Rewards      │    │ Resprays (Pay'n'Spray│
│  (Taxi, Heists, Race)│    └──────────────────────┘
└──────────────────────┘    ┌──────────────────────┐
┌──────────────────────┐    │ Hospital Bills on    │
│ Bounties & Hijacking │    │ "WASTED" Respawn     │
└──────────────────────┘    └──────────────────────┘
```

---

## Interactive World Locations & Triggers

Locations are registered in `CityGenerator.zones` and checked in `main.js`:

### 1. Ammu-Nation (`Block [4, 2]`, coordinates $[x = 9.5, z = -72]$)
- **Trigger**: Player walks within 5.5 meters on foot.
- **Action**: Restores 100 Health, 100 Armor, and refills all weapon magazine clips and reserve ammo pools to maximum capacity.
- **HUD Prompt**: `"AMMU-NATION: HEALTH, ARMOR & ALL WEAPONS REFILLED!"`

### 2. Pillbox Hill Medical Center (`Block [5, 5]`, coordinates $[x = 9.5, z = 20]$)
- **Trigger**: Automatic upon player health depletion (`health <= 0`).
- **Action**: Repositions player outside hospital emergency bay, restores health, and clears active wanted stars.

---

## Mission Types & Blueprint Architecture

Missions are decoupled from core gameplay using `EventBus`:

### Mission Interface Template
```javascript
export class Mission {
  constructor(game, config) {
    this.game = game;
    this.id = config.id;
    this.title = config.title;
    this.reward = config.reward;
    this.stage = 'inactive'; // 'inactive' | 'active' | 'completed' | 'failed'
    this.timer = config.timeLimit || null;
    this.waypoints = config.waypoints || [];
    this.currentWaypointIndex = 0;
  }

  start() {
    this.stage = 'active';
    this.game.hud.showActionPrompt(`MISSION STARTED: ${this.title}`);
    this.game.events.emit('mission:started', { id: this.id });
  }

  update(dt) {
    if (this.stage !== 'active') return;
    if (this.timer !== null) {
      this.timer -= dt;
      if (this.timer <= 0) this.fail('Time expired');
    }
  }

  complete() {
    this.stage = 'completed';
    this.game.player.addCash(this.reward);
    this.game.audio.play('pickup', 1.0);
    this.game.hud.showActionPrompt(`MISSION COMPLETE! +$${this.reward.toLocaleString()}`);
    this.game.events.emit('mission:completed', { id: this.id, reward: this.reward });
  }

  fail(reason) {
    this.stage = 'failed';
    this.game.hud.showActionPrompt(`MISSION FAILED: ${reason}`);
    this.game.events.emit('mission:failed', { id: this.id, reason });
  }
}
```

### Core Mission Archetypes

1. **Checkpoint Street Race (Timed Driving)**:
   - **Objective**: Drive through a series of glowing cylindrical ring waypoints across Downtown and Midtown avenues within a time limit.
   - **Verification**: Collision check against waypoint center:
     $$\text{dist}(\text{car.position}, \text{waypoint.position}) < 5.0\text{ meters}$$
   - **Reward**: \$1,500 – \$5,000 based on completion time.

2. **Taxi Courier / Fare Dispatch**:
   - **Objective**: Pick up an NPC waiting on a sidewalk curb and transport them to a target district (e.g. Legion Square to Pillbox Hospital) without destroying the vehicle.
   - **Vehicle Damage Penalty**: Fares dock tip rewards if the car sustains collision impacts.

3. **Gang Stronghold Heist (Combat Elimination)**:
   - **Objective**: Infiltrate an alleyway or parking structure occupied by armed gang NPCs, eliminate hostile targets, and retrieve a high-value contraband package.
   - **Triggers Wanted Level**: Gunfire alerts nearby police, requiring a post-heist vehicle escape to evade pursuit and cash in the reward.

---

## Implementation Status & Diff vs Code

| Feature | In Design Spec | In Code (`src/`) | Status |
|---|---|---|---|
| **Mission Class Interface** | Documented base class template | Implemented in [`src/missions/Mission.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/missions/Mission.js) & [`src/missions/MissionManager.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/missions/MissionManager.js) | ✅ Implemented |
| **Story Arc & Archetypes** | Story Trilogy, Gang Heist, Street Race | Implemented in [`src/missions/StoryMissions.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/missions/StoryMissions.js) & [`src/core/CutsceneDirector.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/CutsceneDirector.js) | ✅ Implemented |
| **3D Waypoints & GPS Radar** | 3D beacons & minimap route line | Implemented in [`src/missions/WaypointMarker.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/missions/WaypointMarker.js) & [`src/ui/HUD.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/HUD.js) | ✅ Implemented |
| **Pay'n'Spray Repairs** | Vehicle repair and wanted star clear | Implemented in [`WaypointMarker.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/missions/WaypointMarker.js) & [`MissionManager.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/missions/MissionManager.js) (`Block [1, 2]`) | ✅ Implemented |
| **Cash Wallet & Starting Balance** | \$2,500 starting cash | Implemented in [`Player.js#L33`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/Player.js#L33) | ✅ Implemented |
| **NPC Cash Drops** | \$45 Civilians / \$120 Gangsters | Implemented in [`PedestrianSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js) | ✅ Implemented |
| **Interactive World Triggers** | Ammu-Nation, Safehouse & Hospital zones | Implemented in [`main.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/main.js) & [`MissionManager.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/missions/MissionManager.js) | ✅ Implemented |
| **HUD Action Prompts & EventBus** | Prompts, Live Comms & Mission Banner | Implemented in [`HUD.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/HUD.js), [`MissionManager.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/missions/MissionManager.js) & [`EventBus.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/EventBus.js) | ✅ Implemented |
| **Browser Local Storage Save System** | Auto-save cash & completed missions | Implemented in [`SaveManager.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/SaveManager.js) (key `vice_city_save_v1`), Start Screen Resume & Pause Save/Reset UI | ✅ Implemented |

---

## Completed & Remaining Items

- [x] **Browser Local Storage Save System**: Persistent user progress in `localStorage` storing player wallet balance (money), completed story & side missions, and story checkpoint. Features debounced auto-saving on cash changes, immediate saves on mission completions and tab close, HUD auto-save badge, start screen "CONTINUE STORY" vs "NEW GAME" launcher, and pause menu manual save & reset options.
- [x] **Core Mission Engine**: Created [`src/missions/Mission.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/missions/Mission.js), [`src/missions/MissionManager.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/missions/MissionManager.js), and [`src/missions/WaypointMarker.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/missions/WaypointMarker.js).
- [x] **Story Trilogy ("Out on Bail")**: Implemented `Mission1_FreshOut`, `Mission2_ArmedAndReady`, and `Mission3_PaybackPursuit` with 5 multi-shot cinematic cutscenes.
- [x] **Street Race Mission**: Implemented `Mission4_StreetSprint` timed 6-checkpoint race through glowing 3D waypoints with timer HUD and \$5,000 payout.
- [x] **Gang Stronghold Heist**: Implemented Vipers Eastside Compound assault, 5 armed syndicate guards with 3D overhead target markers, golden contraband briefcase pickup, and 2-star police pursuit evasion.
- [x] **Pay'n'Spray Auto Shop**: Added Westside Pay'n'Spray garage in `Block [1, 2]` (`[-225, -163.5]`) that repairs vehicles and clears wanted stars.
- [x] **Chapter 2 — "VIP Extraction" (`Mission6_VIPExtraction`)**: Lamar's kidnapping contract targeting Don Salvatore Moretti's daughter Isabella outside Vice Galleria Mall (`Block [3, 3]`), featuring `Bravado Rumpo Van` (`van`), `Dundreary Stretch Limo` (`limo`), multi-shot van ambush & safehouse finale cutscenes, 3-star police pursuit + armed Moretti bodyguards, and \$25,000 payout.
- [x] **Chapter 2 — "Skyhammer Pursuit" (`Mission7_SkyhammerPursuit`)**: High-speed aerial gunship chase mission where the player boards an armed machine-gun helicopter (`police_maverick` on Precinct 04 Helipad or `hunter`), intercepts Enzo "The Ghost" Conti's armored matte-gold `Pegassi Infernus SV` and two `Baller SUV` escorts fleeing across Los Santos and the Ocean Bay Suspension Bridge toward Escobar International Airport, shreds the convoy with parallax-converged twin rotary machine guns, and lands at the extraction helipad for a \$35,000 payout.
- [ ] **Taxi Courier Mission**: Optional future side-activity for passenger fares.

---

## Named Story Characters & Relationships

| Character | Role | Relationship to Protagonist (`YOU` / `Inmate #40892`) |
|---|---|---|
| **Inmate #40892 (`YOU`)** | Playable protagonist | Freshly released from Precinct 04 Penitentiary after 5 years; reclaiming Vice City with Lamar. |
| **Lamar Davis** | Crime partner & mission handler | Longtime partner; hosts the Downtown Safehouse (`Block [4, 5]`), provides the Cheetah GT, and assigns jobs (Vipers Heist, Street Sprint, Ocean Bay Crossing, VIP Extraction). |
| **Marcus** | Arms dealer (`Ammu-Nation`, `Block [4, 2]`) | Trusted weapon supplier connected through Lamar. |
| **Warden Torres** | Precinct 04 Penitentiary Warden | Former jailer overseeing release in the opening prologue. |
| **Viper Syndicate** | Rival gang (`Block [6, 3]`) | Chapter 1 antagonists who raided your shared \$50K stash. |
| **Don Salvatore Moretti** | Mafia Boss (Moretti Crime Family) | Chapter 2 antagonist; arrives at Vice Galleria Mall in a Stretch Limo before your van ambush. |
| **Isabella Moretti** | Mafia Boss's Daughter | High-value kidnapping target snatched in the black Rumpo Van for \$25,000 ransom leverage. |
| **Enzo "The Ghost" Conti** | Moretti Cartel Underboss | Primary target of *Skyhammer Pursuit* (`Mission7_SkyhammerPursuit`), fleeing in an armored matte-gold Pegassi Infernus SV escorted by two cartel Baller SUVs. |
