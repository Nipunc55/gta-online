# World Architecture, Maps & District Layout

## Overview
The open-world environment is a procedural 3D map spanning over $1\text{ km} \times 1\text{ km}$. It consists of an $8 \times 8$ grid of city blocks, a 4-lane avenue network, elevated sidewalks, distinct thematic districts, and an outer sand shoreline dipping into an animated procedural ocean.

## Source Files
- Road & Block Graph Model: [`src/world/CityLayout.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityLayout.js)
- Procedural Meshes & Districts: [`src/world/CityGenerator.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityGenerator.js)
- Spatial Hash Collisions: [`src/world/Collision.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/Collision.js)
- Instanced Street Props: [`src/world/Props.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/Props.js)
- Geometry Batcher: [`src/world/GeoBuilder.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/GeoBuilder.js)
- Sky, Fog & Ocean Shaders: [`src/world/SkyAndLighting.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/SkyAndLighting.js)
- Runtime Illustrated Map Baker & Overlay: [`src/world/MapRenderer.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/MapRenderer.js)

---

## Coordinate System & Dimensions

```
                           +Z (South)
                               ▲
                               │
            ┌──────────────────┼──────────────────┐
            │   Vespucci       │      Beach       │
            │                  │                  │
            │    ┌─────────────┼─────────────┐    │
            │    │  Residential│  Midtown    │    │
            │    │  Blocks     │  (Pillbox)  │    │
            │    │             │             │    │
 ───────────┼────┼─────────────┼─────────────┼────┼───────────► +X (East)
 -X (West)  │    │  Downtown   │  Legion Sq  │    │
            │    │  Skyscrapers│  Park       │    │
            │    │             │             │    │
            │    └─────────────┼─────────────┘    │
            │                  │                  │
            │   Ocean Shoreline│                  │
            └──────────────────┼──────────────────┘
                               │
                               ▼
                           -Z (North)
```

| Parameter | Metric Value | Description |
|---|---|---|
| `GRID` | 8 blocks | Total blocks per axis ($8 \times 8 = 64$ blocks) |
| `PITCH` | 90 meters | Distance between road centerlines |
| `ROAD_HALF` | 8.0 meters | Half-width of roadways (total width = 16m, 4 lanes) |
| `SIDEWALK_W` | 3.0 meters | Elevated concrete sidewalk width along each curb |
| `CITY_HALF` | 360 meters | Boundary of the outermost road centerlines |
| `ROAD_EXTENT` | 368 meters | Edge of paved asphalt road surface |
| `LAND_HALF` | 410 meters | Perimeter of flat green landmass |
| `BEACH_HALF` | 460 meters | Sloped sandy beach transitioning into ocean water |
| `WORLD_LIMIT` | 478 meters | Hard bounding boundary for entity physics |
| `CURB_H` | 0.15 meters | Height step of sidewalk curbs and building slabs |

---

## District Zoning & Key Landmarks

Districts are assigned algorithmically using distance rings from city center with dedicated landmark blocks:

### 1. Downtown Financial District (Center / Inner Ring)
- **Visuals**: Towering glass skyscrapers (up to 160m high) with reflective cyan/navy tones, multi-tiered setbacks, rooftop helipads, telecommunication spires, and red obstruction beacons.
- **Plazas**: Ground-level paved public squares with raised planter boxes, benches, and shade trees.

### 2. Midtown & Commercial Districts (Middle Ring)
- **Visuals**: 3- to 6-story commercial buildings, department stores, retail shops, street-level storefront display windows, and colorful decorative canvas awnings overhanging sidewalks.
- **Features**: Rooftop HVAC chiller units, water towers, and back-alley delivery lanes.

### 3. Residential Suburbs (Outer Ring)
- **Visuals**: Low-density single-family homes with Spanish tile hip roofs, pastel stucco facades, front yards, palm trees, and fenced backyards featuring private swimming pools.

### 4. Legion Square Park (`Block [2, 5]`, `[5, 1]`, `[6, 6]`)
- **Visuals**: Expansive paved pedestrian corridors intersecting at a large circular stone fountain, lush palm canopies, flowering bushes, and park benches.

### 5. Interactive Facilities & Landmarks
- **Mission Row Police Department (`Block [2, 2]`)**:
  - Fortified building with blue architectural trim and high-contrast illuminated signage.
  - Rear gated motor-pool parking dedicated to LSPD cruiser spawns.
- **Pillbox Hill Medical Center (`Block [5, 5]`)**:
  - White concrete hospital with red cross rooftop signage and rooftop trauma helipad.
  - Default respawn location when the player is "WASTED".
- **Ammu-Nation Gun Shop (`Block [4, 2]`)**:
  - Dedicated retail gun store with red neon marquee.
  - Interactive zone: Standing near the entrance immediately restores 100 Health, 100 Armor, and refills all weapon magazines and reserves.
- **Public Parking Lots (`Block [4, 5]`, `[1, 2]`, `[6, 3]`)**:
  - Striped asphalt parking bays where civilian vehicles spawn in parked states.

---

## Draw-Call Optimization & Performance

To guarantee constant 60 FPS in browsers:
1. **Block Mesh Merging (`GeoBuilder`)**:
   Instead of thousands of separate mesh nodes, each city block's sidewalks, curbs, walls, roofs, windows, and decorative cornices are baked into **a single combined BufferGeometry with per-vertex colors**.
2. **Instanced Prop Rendering (`Props`)**:
   All 800+ street lamps, trees, palms, hydrants, benches, and traffic lights are drawn via **InstancedMesh**, requiring only one draw call per prop type.
3. **Dynamic Traffic Light Synchronization**:
   Traffic light lens colors and vertical offsets update via `instanceColor` and `instanceMatrix` without recreating geometry buffers.

---

## Collision Spatial Hash

Static collisions are managed by `StaticColliders` ([`src/world/Collision.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/Collision.js)) with cell size = $16m$:
- **Box Registration**: Buildings and non-destructible props register 3D AABBs into overlapping 2D spatial buckets using integer bit-mixing keys:
  $$\text{key} = (c_x \times 73856093) \oplus (c_z \times 19349663)$$
- **Queries**: Narrow-phase checks query only adjacent cells, reducing collision complexity from $O(N)$ down to $O(1)$.

---

## Implementation Status & Diff vs Code

| Feature | In Design Spec | In Code (`src/`) | Status |
|---|---|---|---|
| **$8 \times 8$ Grid Dimensions** | 90m pitch, 16m road, 4-lane avenues | Implemented in [`CityLayout.js#L10-L50`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityLayout.js#L10-L50) | ✅ Implemented |
| **District Zoning & Landmarks** | Downtown, Midtown, Residential, Parks, Police, Hospital, Ammu-Nation | Implemented in [`CityGenerator.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityGenerator.js) | ✅ Implemented |
| **Merged BufferGeometry Batching** | 1 draw call per city block via `GeoBuilder` | Implemented in [`GeoBuilder.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/GeoBuilder.js) | ✅ Implemented |
| **Instanced Props & Traffic Lights** | `InstancedMesh` for 800+ props with synchronized signal lights | Implemented in [`Props.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/Props.js) | ✅ Implemented |
| **16m Spatial Hash Grid** | AABB boxes, circle resolve, DDA raycast | Implemented in [`Collision.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/Collision.js) | ✅ Implemented |
| **Day / Night Lighting Cycle** | Sun and moon movement, night lighting, street lamps | Implemented in [`SkyAndLighting.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/SkyAndLighting.js) & [`Props.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/Props.js) (see [`weather.md`](file:///d:/My%20Side%20Projects/GTA%20online/docs/weather.md)) | ✅ Implemented |
| **Weather & Rain FX** | Rainy weather, 3D rain streaks, wet asphalt grip | Implemented in [`SkyAndLighting.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/SkyAndLighting.js) (see [`weather.md`](file:///d:/My%20Side%20Projects/GTA%20online/docs/weather.md)) | ✅ Implemented |
| **Enterable Building Interiors** | Ammu-Nation / Hospital interior spaces | Buildings are solid exterior geometry | ❌ Not implemented |
| **Destructible Props** | Fire hydrants, trash bins toppling on impact | Props are rigid static colliders | ❌ Not implemented |
| **Skyline Aviation Beacons** | Blinking red lights on spires & tall roof corners | [`SkylineBeacons.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/SkylineBeacons.js); spots collected via `CityGenerator.addBeacons()` in `genDowntown` (no extra RNG calls, layout unchanged) | ✅ Implemented |
| **Distant Mountain Horizon** | Hills wrapping NNW–E–S horizon around Los Santos while clearing Vice Island (`-38°` to `175°`), grounded front & back ocean skirts | [`DistantMountains.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/DistantMountains.js). Camera far = 1800, ocean plane 3600m, sky dome `renderOrder = -10` so geometry beyond its 900m radius is never overdrawn | ✅ Implemented |
| **Road Details** | Lane turn arrows (straight+left inner, straight+right outer) 9.5m before every stop line, 2–3 manholes per segment, curb storm drains at both ends of every curb | `CityGenerator.buildRoadDetails()` — 1 merged mesh, deterministic `hash()` (never `this.rng`, which would reshuffle the city) | ✅ Implemented |
| **Street Trees + Iron Grates** | Curb-side trees in lamp gaps on downtown/midtown sidewalks | `CityGenerator.buildStreetTrees()` + `streetTree` prop in [`Props.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/Props.js) (1 instanced draw call). Trunk at 8.9m from road centre, collider r=0.16 so pedestrians (walk line 9.5m, r=0.38) pass freely; skips hydrants/bins and the i=4 palm boulevard | ✅ Implemented |
| **Second City (Vice Island) & Gated Bridge** | 6×6 Vice Island at `X = -990` connected via 344m Ocean Bay Suspension Bridge (`z = 0`), locked until Mission 1 completion | Implemented in [`BridgeGenerator.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/BridgeGenerator.js), [`CityLayout.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityLayout.js), and [`CityGenerator.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityGenerator.js) with 2-tier distance culling (`island2DetailGroup`) & constant-pool AI migration | ✅ Implemented |
| **Escobar International Airport (Phase 1 & 2)** | Cleared southeast $2 \times 3$ block zone on Vice Island (`x ∈ [-892, -728], z ∈ [8, 262]`), perimeter fence, North Security Checkpoint at `(-810, 8)`, Passenger Terminal, 56m ATC Tower, dual hangars, 238m Runway 18/36, taxiways, armed Airport Security Guards, and flyable aircraft (`Aircraft.js` / `AircraftModels.js`: **Buckingham Shamal Jet** & **Mammatus Dodo**) | Implemented in [`CityLayout.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityLayout.js), [`CityGenerator.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityGenerator.js), [`AircraftModels.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/AircraftModels.js), [`Aircraft.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/Aircraft.js), [`PedestrianSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js), and [`HUD.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/HUD.js) | ✅ Implemented |
| **Lamborghini Vice Showroom (Car Dealership)** | Replaces Block `[4, 2]` on Vice Island (`cx = -855, cz = -45`, directly across `z = 0` Vice Boulevard from Escobar Airport) with a walk-in glass-walled luxury supercar dealership (`48m × 34m × 9.5m`), floor-to-ceiling transparent glass curtain walls (`depthWrite: false`), 12m open entrance, 3 gold-rimmed showcase podiums, rotating center Giallo Orion Lamborghini turntable, 4 additional display supercars behind glass, interior studio lighting, and `[E]` sales desk purchase delivery (`$15,000`) | Implemented in [`CityLayout.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityLayout.js) (`LAMBO_DEALERSHIP`), [`CityGenerator.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityGenerator.js) (`genViceDealership`), [`main.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/main.js) (`spawnLamborghiniShowroomCars`), and [`MapRenderer.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/MapRenderer.js) | ✅ Implemented |

| **Grand Central Park (Merged 2×2 Superblock)** | Unified $164\text{m} \times 164\text{m}$ park (`bx ∈ [5,6], bz ∈ [1,2]`, `GRAND_PARK_BOUNDS`) with internal intersection `(180, -180)` removed from road/traffic graph; kidney-shaped pond, curved walking trails, 2 tennis courts, mini soccer pitch, fountain plaza & dense tree groves | Implemented in [`CityLayout.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityLayout.js) & `CityGenerator.buildGrandCentralPark()` | ✅ Implemented |
| **Downtown L-Towers, Cul-de-Sacs, Industrial Depot & Vespucci Marina** | L-shaped downtown towers with cyan skylights & painted `H` helipads; suburban cul-de-sac loops on alternating outer residential blocks; Cypress Flats Industrial warehouses (`(6,4)`, `(7,4)`, `(7,5)`); wooden Vespucci South Marina boardwalk, 4 finger piers & moored speedboats (`z: 412..486`) | Implemented in [`CityGenerator.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityGenerator.js) (`genDowntown`, `genResidential`, `genIndustrial`, `buildMarinaPier`) | ✅ Implemented |
| **Sandy Shores Desert (Northwest Vice Island)** | Cleared northwest $2 \times 2$ block zone on Vice Island (`bx ∈ [0,1], bz ∈ [0,1]`, `DESERT_BOUNDS` extended to NW beach `x ∈ [-1310, -1088], z ∈ [-320, -98]`), all 4 desert road intersections (`i<=1, j<=1`) removed from traffic/police lane graph and road markings/lamps, dedicated Vice Island sidewalk graph (`island2WalkX/Z`) routing NPCs cleanly along paved city sidewalks around the desert & airport, golden sand blending to NW Vice Beach, 3 sculpted red-rock mesas (on skyline group), drivable rolling sand dunes, dusty off-road dirt track, sandstone boulders, saguaro cacti & loose-sand grip (`0.62`) | Implemented in [`CityLayout.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityLayout.js) (`DESERT_BOUNDS`, `VICE_DESERT`, `island2WalkNeighbors`), [`TrafficSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/TrafficSystem.js), [`PedestrianSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js), `CityGenerator.genViceDesert()`, & [`MapRenderer.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/MapRenderer.js) | ✅ Implemented |
| **Runtime Illustrated 2D Map Baker** | Records `480+` procedural building, roof, park, marina & desert features at startup and bakes a `2400 × 2128` top-down illustrated canvas for the HUD radar, `[M]` full-screen zoom/pan map overlay & `[P]` PNG export | Implemented in [`MapRenderer.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/MapRenderer.js) & [`HUD.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/HUD.js) | ✅ Implemented |
| **Stylized Roads, Tiled Sidewalks & Leaf-Cutout Trees** | Cool blue-slate asphalt texture, 1m×1m flagstone sidewalks, outer shoulder lines, curb-contact AO strips, diamond crosswalk warnings (`◇`), and alpha-cutout leaf-cluster canopies casting dappled shadows | Implemented in [`CityGenerator.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityGenerator.js) & [`Props.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/Props.js) | ✅ Implemented |
| **Sakura Avenue / Little Tokyo Showcase District** | 2-block Japanese-inspired shopping avenue (`Blocks [2,4]` & `[3,4]`, centered on `x = -90, z = 8..82`) with 6 instanced Blender `.glb` storefronts (baked Vertex AO + shared `2048×2048` bilingual Japanese+English Signage & Night-Emissive Atlas), concrete utility poles, 3D catenary overhead power lines, vintage lanterns, No Parking signs, A-frame chalkboards, potted plants & cedar café benches | Implemented in [`blender/scripts/env/build_sakura_buildings.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/env/build_sakura_buildings.py), `public/models/env/shop_*.glb`, [`SakuraDistrict.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/SakuraDistrict.js), [`CityLayout.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityLayout.js), and [`Props.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/Props.js) | ✅ Implemented |
| **Isla Perdida (Island 3 — Phase 1–4 Complete: Terrain, Multi-Floor HQ, Jungle, Off-Road Jeeps & Cartel Drug Empire)** | Custom Blender 4.4 island at `(-560, 0, +860)` (`520m × 520m`, `+17m` hills, `9.0m` plateau, `2.2m` rural airstrip + hangar + radio shack + NE dock, dirt loop road, Mammatus Dodo & Canis Mesa 4×4 Jeeps) + 3-story walk-in **Cartel HQ (`hq_building.glb`, 2 draw calls)** (`48m × 48m` courtyard, 1F lab/armory, 2F neon bar/VIP lounge/suites, 3F boss office & open vault, 3 stairs, rooftop `H` helipad + Maverick, `131` colliders) + **Jungle Biome (`jungle_kit.glb`, 10 draw calls)**: `579` instanced trees/palms/ferns/boulders/ruins/4 watchtowers/barrels/crates/boat + `345` colliders + **Cartel Drug Empire (`CartelSystem.js`)**: El Patron (`350 HP`) + `2` bodyguards, `5` VIP lounge escorts, `5` static guards, `4` watchtower snipers, `4` foot patrols, `2` autonomous off-road Patrol Jeeps that dismount reinforcements, `$25,000` 3F Vault Raid, and a **first-approach 6-shot recon cutscene (`CutsceneDirector.playIslaPerdidaIntro`, `< 420m`, saved via `islaPerdidaDiscovered`)** preserving vehicle/aircraft/foot state; streams & despawns lazily (`<620m` / `>780m`) | Implemented in [`build_cartel_island.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/env/build_cartel_island.py), [`build_cartel_hq.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/env/build_cartel_hq.py), [`build_jungle_kit.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/env/build_jungle_kit.py), [`build_offroad_jeep.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/build_offroad_jeep.py), [`CartelIsland.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CartelIsland.js), [`CartelSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/CartelSystem.js), [`CutsceneDirector.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/CutsceneDirector.js), [`SaveManager.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/SaveManager.js), [`CityLayout.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityLayout.js), [`SkyAndLighting.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/SkyAndLighting.js), and [`MapRenderer.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/MapRenderer.js) | ✅ Implemented |
| **Go Loco Inter-Island Freight Railway & Derailable Train** | `10.03 km` continuous double-track perimeter rail mainline (`5.0m` track spacing) connected by SW Los Santos & SE Vice Island turnaround bulbs and **one wide `10.6m` Double-Track Bay Steel Pratt Truss Bridge** at `z = -52, x ∈ [-655, -433]` in **1 merged draw call**, traversed by the articulated 3-car Blender `.glb` freight consist (`train_locomotive.glb`, `train_flatcar_container.glb`, `train_tanker.glb`) with unstoppable vehicle/pedestrian plow impacts, rideable moving decks, `[F]` cab hijacking (`[W/S]` throttle, `[Space]` brake, `[E]` 5-chime horn), 3-hit **RPG-7 derailment** with `$15,000` cargo cash loot (`75s` respawn), and minimap/map blips | Implemented in [`TrainSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/TrainSystem.js), [`CityLayout.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityLayout.js), [`CityGenerator.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityGenerator.js), [`WeaponSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/combat/WeaponSystem.js), [`AudioManager.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/AudioManager.js), [`MapRenderer.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/MapRenderer.js), [`HUD.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/HUD.js), and [`main.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/main.js) | ✅ Implemented |

---

## TODO Items

- [x] **Day / Night Cycle**: Implement a dynamic diurnal cycle that orbits the sun/moon light and turns on street lamps and vehicle headlights at night.
- [x] **Weather System**: Add rain particle drops and wet road grip modulation.
- [ ] **Destructible Street Props**: Allow fire hydrants to shear off upon vehicle impact and spout a vertical water particle geyser.
- [ ] **Enterable Storefronts**: Create interior low-poly rooms for Ammu-Nation gun counter and Hospital emergency room.
- [ ] **Underground Subways / Tunnels**: Add subterranean roadway tunnel segments beneath the Downtown financial skyscrapers.
