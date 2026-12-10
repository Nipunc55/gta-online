# Architecture & System Design (`ARCHITECTURE.md`)

## 1. Overview
This project is a 3D low-poly open-world action & driving game inspired by **Grand Theft Auto V / VI** running entirely in the browser via **Three.js (r170)**, **Vite 6**, **Blender MCP `.glb` assets**, and procedural **Web Audio API** synthesis. It uses a hybrid procedural + Blender `.glb` pipeline (see [`docs/blender_pipeline.md`](file:///d:/My%20Side%20Projects/GTA%20online/docs/blender_pipeline.md)) with a shared 19-bone humanoid rig, a 15-clip animation library (`public/models/humanoid_anims.glb`), instant procedural `V2` fallbacks, and a 1-draw-call vertex-color standard for crowd NPCs and vehicles.

## 2. Directory & Module Structure

```
src/
├── main.js                      # Game bootstrap, main loop, vehicle entry/exit, interactive zones
├── blender_characters/          # Editable standalone Blender 4.4 (.blend) character source files (player_lowpoly.blend, woman_lowpoly.blend) with 19-bone rig & 15 shared actions
├── blender_vehicles/            # Editable standalone Blender 4.4 (.blend) vehicle, helicopter & freight train source files (lamborghini_lowpoly.blend, jeep_offroad.blend, heli_*.blend, train_locomotive.blend, train_flatcar_container.blend, train_tanker.blend, GTA_Freight_Train_Studio.blend — 1-draw-call vertex colors)
├── core/
│   ├── MathUtils.js             # Seeded RNG, angle wrapping, exponential damping, 2D helpers
│   ├── EventBus.js              # Lightweight pub/sub for gameplay events (damage, wasted, kills)
│   ├── InputManager.js          # Keyboard, mouse buttons, pointer lock, wheel delta & per-frame edges
│   ├── CameraController.js      # Third-person FOOT / VEHICLE / HOOD camera with wall-clip raycast & recoil
│   ├── CutsceneDirector.js      # Multi-shot cinematic sequencer, widescreen letterboxing, subtitles & actor staging
│   ├── Renderer.js              # WebGLRenderer with ACES tone mapping, soft shadows & quality presets
│   ├── DevConfig.js             # Vite env-driven dev mode flags (VITE_DEV_MODE, VITE_DEV_STATS, VITE_DEV_PERF_LOG, VITE_DEV_QA_LOG, VITE_DEV_DEBUG_AI, VITE_DEV_PERF_FEATURE)
│   ├── DevPerfLogger.js         # Dev-only 1s performance aggregator, hitch/spike detector & scene breakdown flusher -> logs/perf/<feature>/
│   ├── DevAIQALogger.js         # Dev-only 2 Hz Traffic, Bus & Pedestrian invariant monitor -> logs/qa/<feature>/latest-qa.json
│   ├── SaveManager.js           # Browser localStorage persistence (wallet cash, completed missions, auto-save HUD badge, reset)
│   └── AudioManager.js          # Procedural Web Audio synth (engine RPM, tire squeal, guns, sirens, radio, explosions)
├── world/
│   ├── CityLayout.js            # 8×8 Los Santos (merged 2×2 Grand Central Park & Industrial zone) + 6×6 Vice Island (Escobar Airport + merged 2×2 NW Sandy Shores Desert), Ocean Bay Bridge corridor, 4-lane road graph, BFS pathfinding, traffic light cycle, sidewalk graph
│   ├── Collision.js             # Spatial-hash AABB collider world with circle push-out, 2D DDA raycasting & removeByTag()
│   ├── GeoBuilder.js            # Vertex-colored BufferGeometry batch builder (1 draw call per city block)
│   ├── Props.js                 # InstancedMesh street furniture & vegetation (lamps, traffic lights, palms, trees, hydrants, fountains)
│   ├── CityGenerator.js         # Generates Los Santos + distance-culled Vice Island (L-shaped skyscrapers, helipads, skylights, Grand Central Park pond/trails/courts, residential cul-de-sacs, industrial depot, Vespucci Marina pier, Sandy Shores Desert mesas/dunes/cacti) & records 2D mapFeatures
│   ├── CartelIsland.js          # Lazy-loaded Island 3 ("Isla Perdida" at -560, 860): streams Blender terrain.glb, airstrip.glb, 3-story walk-in hq_building.glb, instanced jungle_kit.glb (579 props in 10 draw calls), 128x128 Float32 heightmap.bin & manifests on approach (<620m) and unloads on departure (>780m)
│   ├── MapRenderer.js           # Runtime Illustrated 2D Vector Map baker (2400×2128) feeding the HUD minimap radar, [M] interactive full-map overlay, [P] PNG exporter & dev [F5]/[D] Live AI Debug radar/inspector
│   ├── MallBuilder.js           # 3-story Central Plaza Shopping Mall (Block [4,4]) with 12 walk-in shops, glass skylight atrium & animated escalators
│   ├── AirportTrafficSystem.js  # Live Escobar Airport AI flights (approach, Runway 36 touchdown, taxi to Gate 1, mobile boarding stairs, disembarking/boarding NPCs, gate fees & Runway 18 takeoff)
│   ├── BusTransitSystem.js      # Vice-Dale Metro Mule & Dashound Express public bus network (3 scheduled routes, 14 stops, diurnal timetable, NPC queuing/boarding/seating, [E]/[Space]/[Tab] passenger ride & [G] Bus Driver Shift)
│   ├── TrainSystem.js           # Go Loco Railroad Inter-Island Freight Train (1-draw-call 10.0km double-track mainline + single wide 10.6m Bay Steel Pratt Truss Bridge at z=-52, 3-car articulated Blender .glb consist, unstoppable vehicle impacts, rideable flatcars, [F] cab hijack & [E] 5-chime horn, 3-hit RPG-7 derailment + $15k loot)
│   ├── BridgeGenerator.js       # Ocean Bay Suspension Bridge + toggleable storm-lockdown barricade gate
│   ├── SkyAndLighting.js        # Day/night cycle, sky dome + stars, sun/moon light, weather & rain, animated ocean shader
│   ├── SkylineBeacons.js        # Blinking red aviation beacons on downtown spires/roof corners (1 THREE.Points draw call, GPU blink)
│   ├── DistantMountains.js      # Low-poly N/E horizon hill range at r=720–1080m (1 draw call, fogged Lambert, no shadows)
│   └── LightBeamMaterial.js     # Soft volumetric light-beam shader (street lamps & headlights)
├── entities/
│   ├── HumanoidModel.js         # Version switcher (USE_GLB_PLAYER, HUMANOID_VERSION = 2 | 1) for character rig & animations
│   ├── HumanoidModelGLB.js      # Three.js GLTFLoader + SkeletonUtils + AnimationMixer loader for Blender-exported rigged .glb characters (/models/player_lowpoly.glb, /models/woman_lowpoly.glb + shared 15-clip /models/humanoid_anims.glb library), live [C] character swap & world-axis upper-body aim pitch
│   ├── HumanoidModelV2.js       # Upgraded ~600-tri sculpted low-poly humanoid (male & female anatomy, sundresses, crop tops, pencil skirts, bikinis, hooker mini-dresses, stiletto heels, hairstyles & makeup)
│   ├── HumanoidModelV1.js       # Legacy ~108-tri boxy 9-cube humanoid (fallback)
│   ├── NPCBrain.js              # Goal-oriented NPC AI (Commuter, Shopper, Jogger, Hothead, Beachgoer, Nightwalker, daily routines, POI navigation & car solicitation)
│   ├── Player.js                # On-foot movement, sprint stamina, jump/curb physics, health/armor/cash, vehicle entry/exit
│   ├── VehicleModels.js         # Version switcher (VEHICLE_MODEL_VERSION = 2 | 1), VEHICLE_TYPES registry & registerVehicleType()
│   ├── VehicleModelV2.js        # Sculpted low-poly vehicles (wheel arches, sloped glass, aero kits, 3D spoke rims & cached BufferGeometry)
│   ├── VehicleModelV1.js        # Legacy ~130-tri boxy primitive vehicle builder (fallback)
│   ├── SportCarBlueprints.js    # Declarative longitudinal bodyStyle profiles & modular aeroKit presets
│   ├── Vehicle.js               # 2D velocity-vector physics (forward + lateral slip), handbrake drifting, 5-speed gears, vehicle-to-vehicle collisions, damage & explosions
│   ├── AircraftModels.js        # Procedural fixed-wing aircraft models (Mammatus Dodo, Buckingham Shamal Jet, FlyUS Widebody Airliner)
│   ├── Aircraft.js              # 3D fixed-wing flight physics, aerobatic rolls, building/wingtip crash detonation & cockpit ejection
│   ├── HelicopterModels.js      # 1-draw-call Blender .glb helicopter loader & procedural fallback models (LSPD Tactical Gunship, FH-1 Hunter Attack Chopper, Buckingham Maverick, Pillbox Hill Air Ambulance) with spinning rotors, EMS/police strobes & twin machine gun pods
│   ├── Helicopter.js            # VTOL helicopter flight physics (collective lift, auto-hover, 360 yaw, strafe) & onboard rapid-fire twin machine guns
│   ├── TrafficSystem.js         # Lane-following AI vehicles obeying traffic lights & spacing + parked cars
│   ├── PedestrianSystem.js      # Sidewalk-walking civilians, female wardrobe variety, Blender woman_lowpoly club/bar & civilian NPCs, beachgoers, nightwalker car pickups, armed gangs, police officers, ragdoll vehicle impacts, cash drops
│   ├── RomanceSystem.js         # GTA 2-step meeting/flirting ([E] talk/flirt -> [Q] ask kiss), nightclub/bar vs street acceptance, 0.46m paired Blender kiss choreography, heart particles & +25 HP heal
│   ├── CartelSystem.js          # Isla Perdida lazy-loaded Cartel Drug Empire AI (El Patron 3F boss + bodyguards, VIP lounge escorts, compound/watchtower guards, foot patrols, off-road Jeep patrols & $25,000 3F steel vault raid)
│   └── PoliceSystem.js          # 5-star wanted level, BFS road-pathfinding cruisers, dismounting foot officers, line-of-sight evasion
├── combat/
│   ├── WeaponSystem.js          # 6 weapons (Fists, Pistol, SMG, Shotgun, Rifle, RPG-7 Rocket Launcher), physical rocket ballistics, fire/smoke trails, magazines & reload [R], spread, recoil, occluded raycasting + PvP hit detection
│   └── ImpactEffects.js         # Sparks, blood splatter, bullet tracers, rocket exhaust fire/smoke, massive rocket blast fireballs, shockwave rings & ground scorch decals
├── network/
│   ├── NetworkManager.js        # Zero-login per-session WebRTC P2P (Trystero) + local BroadcastChannel 20Hz state sync, RTT ping & event RPCs
│   └── RemotePlayerManager.js   # Remote player humanoids, 3D overhead nameplates/health bars, synced vehicles & 60 FPS velocity dead-reckoning
├── missions/
│   ├── Mission.js               # Base mission lifecycle class (stages, objectives, waypoints, timers, rewards)
│   ├── MissionManager.js        # Story progression coordinator, live encrypted comms banner, Mission Passed fanfare & Pay'n'Spray
│   ├── StoryMissions.js         # 3-part "Out on Bail" story trilogy + repeatable "Neon Boulevard Sprint" street race
│   └── WaypointMarker.js        # 3D glowing waypoint beacon, floating chevron arrow, Lamar's Safehouse & Pay'n'Spray landmarks
├── economy/
│   ├── EconomyManager.js        # Master macroeconomic coordinator (Street Wallet vs Maze Bank, laundering, 45s business cycle tick)
│   ├── BusinessSystem.js        # 8 purchasable properties with 3D world beacons, licensed/unlicensed modes, supply meters & safes
│   ├── GovernmentSystem.js      # City Hall Treasury, Economic States (Boom/Normal/Recession/Martial Law), taxes, IRS heat & bribes
│   └── StockMarket.js           # BAWSAQ 5-ticker live stock exchange reacting to world combat, crime & business purchases
└── ui/
    ├── HUD.js                   # Rotating minimap radar with GPS pathfinding route line, vitals bars, cash & bank counter, weapon/ammo, wanted stars
    ├── MobileControls.js        # Multi-touch on-screen controls (joystick, fire+drag, driving pedals/steer pad), touch camera look & landscape rotate prompt
    ├── DevStatsPanel.js         # Dev-only top-right session telemetry panel (FPS, SIM/RND ms, sparkline, draw calls, tris, heap, entities, coords, REC indicator)
    ├── EconomyModal.js          # [B] VICE EMPIRE OS glassmorphic dashboard (Maze Bank, Businesses, City Hall & Bribes, BAWSAQ Stocks)
    ├── Speedometer.js           # SVG RPM dial, digital MPH readout, gear indicator
    ├── RadioWheel.js            # Radio station banner notification
    └── styles.css               # HUD & overlay styling
```

## 3. Coordinate & Orientation Conventions
- **World Forward (`yaw = 0`)**: `-Z` axis (`forward = (-sin(yaw), 0, -cos(yaw))`, `right = (cos(yaw), 0, -sin(yaw))`).
- **Ground Heights**:
  - Roads: `y = 0.0`
  - Sidewalks & city blocks: `y = 0.15` (`CURB_H`)
  - Outer sandy beach: slopes from `y = 0.0` at `410m` down into the ocean (`y = -0.55`).
- **Collision System**: `StaticColliders` uses a `16m` spatial hash grid (`addBox(..., tag)`). Characters and vehicles resolve collisions via `resolveCircle()`, while bullets, NPC line-of-sight, and the camera boom use `raycast()`. The camera boom specifically passes `ignoreTag = 'prop'` so thin street furniture, hydrants, and beachside palm trees do not snag or pop the camera, with instant inward wall tuck and smooth outward distance recovery.
- **Beach & Ocean Layout**: Outer sandy beach trapezoids are built with counter-clockwise vertex winding for upward (+Y) normals, sloping down to meet the transparent ocean shader (`y = -0.55`, `depthWrite: false`).
