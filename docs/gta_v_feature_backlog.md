# GTA V Enhanced — Future Feature Backlog (AI Reference)

> **Purpose**: Living technical backlog of mechanics researched from **GTA V Enhanced** (Story Mode & GTA Online) and classic GTA titles for future implementation in this browser engine. Written for AI coding agents to parse quickly, map to existing `src/` modules, and implement without re-discovering engine constraints.

---

## Agent Usage Rules

1. **Sequential IDs**: Append new entries at the bottom using `FEAT-002`, `FEAT-003`, etc., and add a row to the **Summary Index** table below.
2. **Real Module Mapping**: Map every proposed mechanic to existing files in `src/` (see [`ARCHITECTURE.md`](file:///d:/My%20Side%20Projects/GTA%20online/ARCHITECTURE.md) and [`docs/README.md`](file:///d:/My%20Side%20Projects/GTA%20online/docs/README.md)). Do not invent module paths.
3. **Engine Golden Rules**:
   - **Assets**: Reuse 1-draw-call vertex-color meshes + shared 19-bone `public/models/humanoid_anims.glb` clips ([`docs/blender_pipeline.md`](file:///d:/My%20Side%20Projects/GTA%20online/docs/blender_pipeline.md)) with instant procedural `V2` fallbacks.
   - **Orientation**: `yaw = 0` points along `-Z`; use `yawFromDir(dx, dz)` and `wrapAngle()` from `src/core/MathUtils.js`.
   - **Performance**: Zero `new THREE.Vector3()` or `new THREE.BufferGeometry()` allocations inside per-frame loops; reuse scratch vectors.
   - **Collisions**: Register static boxes in `StaticColliders` (`src/world/Collision.js`) rather than linear array scans.

---

## Summary Index

| ID | Feature | GTA Reference | Status | Primary Modules |
|---|---|---|---|---|
| `FEAT-001` | Gang Recruitment & Allied Backup | GTA V Enhanced (Hang Out, CEO/MC, Merryweather) + GTA:SA Gang Recruitment | Backlog | `PedestrianSystem.js`, `NPCBrain.js`, `EventBus.js`, `Vehicle.js`, `Helicopter.js`, `HUD.js` |

---

## FEAT-001: Recruitable Gang / Allied Crew & Backup Dispatch

### Reference Notes (GTA V Enhanced Parity)
- **GTA V Enhanced Story Mode**: Does **not** include native street gang recruitment (even as Franklin in Grove Street, local NPCs cannot be recruited without mods). Closest native mechanic is **Hang Out** via phone (calling Michael, Trevor, Lamar, or bringing Chop), where allies follow, enter vehicles, and return fire when the player is attacked.
- **GTA V Enhanced Online**: Supports **real-player** crews via **CEO / VIP Organizations** and **Motorcycle Clubs (MC)**, plus temporary **NPC backup** via phone contacts (**Merryweather Backup Helicopter**, Mercenaries, Facility Strike Team).
- **Classic GTA Design Blend**: Combine *GTA: San Andreas* street gang recruitment (up to 3–4 allies following/defending) with *GTA V Online* paid backup dispatch (air/ground support as a cash sink).

### Proposed Gameplay Sub-Systems (Modular)
- **A. Street Crew Recruitment & Squad FSM**
  - Allow recruiting up to **3–4 allied NPCs** (matches a 4-door vehicle capacity) near safehouses or gang zones.
  - Squad states: `FOLLOW_PLAYER`, `HOLD_POSITION`, `BOARD_VEHICLE`, `ENGAGE_THREAT`.
- **B. Auto-Defense Trigger**
  - Subscribe to `EventBus` `player:damaged` (`{ amount, source }`) and player combat firing/aggro events so allies automatically acquire and shoot attackers (rival gang NPCs, hostile civilians, and optionally police).
- **C. Phone / VIP Backup Dispatch (Cash Sink)**
  - Spend cash via `EconomyManager.js` to summon temporary AI support with cooldowns:
    - *Allied Backup Chopper*: Orbiting gunship (`Helicopter.js` AI autopilot) engaging nearby hostiles for 60–90s.
    - *Crew Strike Van*: 4-seat SUV navigating via `CityLayout.js` BFS road pathfinding to the player's nearest road node and deploying armed allies.
- **D. P2P Online Crew Sync (Optional Extension)**
  - Extend `NetworkManager.js` / `RemotePlayerManager.js` so connected remote players can form a shared CEO/MC crew with friendly-fire immunity and shared minimap blips.

### Codebase Integration Map
| Module | Planned Responsibility |
|---|---|
| `src/entities/PedestrianSystem.js` | Add `ally` / `squadMember` role; suppress panic-flee on player gunshots; support friendly-fire toggle. |
| `src/entities/NPCBrain.js` | Implement squad FSM states (`FOLLOW`, `HOLD`, `BOARD_VEHICLE`, `COMBAT_DEFEND`) and target selection. |
| `src/core/EventBus.js` | Subscribe to `player:damaged` (ensure `source` entity reference is populated by NPC/police attackers) and `player:wasted` (dismiss/scatter active squad). |
| `src/entities/Vehicle.js` | Define passenger seat offsets/slots for squad boarding, exit positioning, and optional drive-by firing. |
| `src/entities/Helicopter.js` | Add lightweight AI orbit + hostile-target gunship controller for temporary air support. |
| `src/economy/EconomyManager.js` | Deduct backup call fees and enforce dispatch cooldowns. |
| `src/ui/HUD.js` | Render cyan/green allied minimap blips, street-recruit interaction prompt, and compact squad counter. |
| `src/core/SaveManager.js` | Optional persistence for unlocked crew capacity or crew reputation. |

### Engine & Performance Constraints
- Reuse 1-draw-call vertex-color NPC models + shared 19-bone `public/models/humanoid_anims.glb` clips ([`docs/blender_pipeline.md`](file:///d:/My%20Side%20Projects/GTA%20online/docs/blender_pipeline.md)).
- Cap active NPC squad size at **3–4** to match vehicle seating and preserve 60 FPS.
- Reuse pre-allocated scratch vectors (`THREE.Vector3`) for per-frame squad steering, formation offsets, and threat raycasts.

### Open Design Decisions
- **Recruitment UX**: Street recruit keybind (e.g., aim/interact near friendly gang NPC) vs paid backup call menu vs both.
- **Police Engagement Rule**: Whether allied NPCs fire on LSPD officers (rapidly escalating wanted stars) or strictly engage rival gangs and non-police attackers.
- **Friendly-Fire Rules**: Whether player bullets, vehicle impacts, and RPG-7 splash damage harm or ignore squad members.

---

## AI Entry Template (`FEAT-XXX`)

```markdown
## FEAT-XXX: <Feature Name>

### Reference Notes (GTA V Enhanced Parity)
- **Story Mode**: ...
- **GTA Online**: ...
- **Adaptation Notes**: ...

### Proposed Gameplay Sub-Systems (Modular)
- ...

### Codebase Integration Map
| Module | Planned Responsibility |
|---|---|
| `src/...` | ... |

### Engine & Performance Constraints
- ...

### Open Design Decisions
- ...
```
