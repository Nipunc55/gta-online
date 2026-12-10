# Blender MCP & Low-Poly 3D Asset Pipeline (`docs/blender_pipeline.md`)

## 1. Overview
This project uses a **hybrid procedural + Blender `.glb` 3D pipeline** to achieve stylized GTA low-poly visuals at a locked **60 FPS** in the browser:
- **Instant Procedural Fallbacks (`V2` / `V1`)**: Every entity (`HumanoidModel.js`, `VehicleModels.js`) renders immediately with zero loading stall and swaps seamlessly once its `.glb` asset finishes streaming (`~10–30ms` locally, cached in memory).
- **Shared 19-Bone Humanoid Skeleton & 15-Clip Animation Library**: All humanoids (Player protagonists, Police, Gangs, Civilians) share the exact same `GTA_Player_Rig` bone hierarchy and rest pose so every character inherits the 15 animations from [`public/models/humanoid_anims.glb`](file:///d:/My%20Side%20Projects/GTA%20online/public/models/humanoid_anims.glb) without duplicating animation data.
- **1-Draw-Call Optimization for High-Count Entities (NPCs & Traffic Cars)**: To render 50+ rigged NPCs and 30+ traffic vehicles simultaneously at 60 FPS, crowd and traffic `.glb` models bake colors into **Vertex Colors (`COLOR_0`) or a single 64×64 Palette Atlas** so each instance uses **1 Material = 1 Draw Call**.

---

## 2. Directory & File Conventions

| Folder / File | Purpose |
|---|---|
| [`src/blender_characters/`](file:///d:/My%20Side%20Projects/GTA%20online/src/blender_characters/) | Editable standalone Blender 4.x (`.blend`) character source files (`player_jason_v2.blend`, `woman_lucia_v2.blend`, plus `v1` backups `player_lowpoly.blend`, `woman_lowpoly.blend`). |
| [`blender/characters/`](file:///d:/My%20Side%20Projects/GTA%20online/blender/characters/) | Mirrored backup of standalone character `.blend` source files. |
| [`blender/scripts/build_humanoid_anims.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/build_humanoid_anims.py) | Master Python script that bakes all shared humanoid animations onto `GTA_Player_Rig` using world-axis rotations and 2-bone analytical IK. |
| [`blender/scripts/v2/build_characters_v2.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/v2/build_characters_v2.py) | Procedural `bmesh` Blender 4.4 generator for `v2` rigged protagonists (`Jason v2` & `Lucia v2`) with 2 materials, baked vertex AO, and `_ZONE` attribute tinting. |
| [`blender/scripts/v2/build_npcs_v2.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/v2/build_npcs_v2.py) | Blender 4.4 generator for 6 **1-draw-call** (`Mat_NPC_VertexColor`) `v2` crowd NPC archetypes + the master lineup [`blender/GTA_Characters_Studio_v2.blend`](file:///d:/My%20Side%20Projects/GTA%20online/blender/GTA_Characters_Studio_v2.blend). |
| [`public/models/humanoid_anims.glb`](file:///d:/My%20Side%20Projects/GTA%20online/public/models/humanoid_anims.glb) | Shared rig + 23 animation clips (`453 KB`, no mesh). Automatically merged onto any character loaded by [`HumanoidModelGLB.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HumanoidModelGLB.js). |
| [`public/models/v2/player_jason_v2.glb`](file:///d:/My%20Side%20Projects/GTA%20online/public/models/v2/player_jason_v2.glb) | Upgraded `v2` male protagonist (`JASON`, `2,188 tris`, `2` materials, `266.7 KB`, `v1` fallback [`player_lowpoly.glb`](file:///d:/My%20Side%20Projects/GTA%20online/public/models/player_lowpoly.glb) preserved via `ASSET_PACK_VERSION`). |
| [`public/models/v2/woman_lucia_v2.glb`](file:///d:/My%20Side%20Projects/GTA%20online/public/models/v2/woman_lucia_v2.glb) | Upgraded `v2` female protagonist (`LUCIA`, `2,592 tris`, `2` materials, `313.8 KB`, `_ZONE` palette-tintable, inherits animations from `humanoid_anims.glb`). |
| `public/models/v2/npc_*_v2.glb` | Six 1-draw-call `v2` crowd NPC archetypes (`1,060–1,136 tris`, `1` material, `129–137 KB` each): `npc_male_casual_v2.glb`, `npc_male_suit_v2.glb`, `npc_police_v2.glb`, `npc_gang_v2.glb`, `npc_female_casual_v2.glb`, `npc_female_beach_v2.glb`, paired with `_ZONE` dynamic wardrobe tinting + `45m` shadow / `50m–85m` mixer LODs in [`PedestrianSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js). |
| [`src/blender_vehicles/lamborghini_lowpoly.blend`](file:///d:/My%20Side%20Projects/GTA%20online/src/blender_vehicles/lamborghini_lowpoly.blend) & [`blender/vehicles/lamborghini_lowpoly.blend`](file:///d:/My%20Side%20Projects/GTA%20online/blender/vehicles/lamborghini_lowpoly.blend) | Standalone Blender 4.4 source file for the low-poly Lamborghini (`Pegassi Infernus SV`, built by [`blender/scripts/build_lamborghini.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/build_lamborghini.py)). |
| [`public/models/vehicles/lamborghini_lowpoly.glb`](file:///d:/My%20Side%20Projects/GTA%20online/public/models/vehicles/lamborghini_lowpoly.glb) | 1-draw-call vertex-colored Lamborghini supercar (`1,732 tris` total: `884 tris` `Body` + `4 × 212 tris` `Wheel_*`, `135 KB`) with dynamic paint-zone tinting in [`VehicleModels.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/VehicleModels.js). |
| [`public/models/vehicles/jeep_offroad.glb`](file:///d:/My%20Side%20Projects/GTA%20online/public/models/vehicles/jeep_offroad.glb) | 1-draw-call vertex-colored Off-Road Jungle 4×4 (`Canis Mesa Jungle 4x4`, built by [`build_offroad_jeep.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/build_offroad_jeep.py), `4,488 tris` total: `2,904 tris` `Body` + `4 × 396 tris` `Wheel_*`, `326 KB`) with lifted axles, red coilovers, 7-slot grille, winch bullbar, snorkel, roll cage, LED lightbar, spare tire & jerry can. |
| [`public/models/vehicles/heli_maverick.glb`](file:///d:/My%20Side%20Projects/GTA%20online/public/models/vehicles/heli_maverick.glb) | 1-draw-call vertex-colored Buckingham Maverick (`2,784 tris` total: `2,222 tris` `Body` + `394 tris` `MainRotor` + `168 tris` `TailRotor`, `205 KB`, built by [`build_helicopters.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/build_helicopters.py)) with panoramic cockpit, open pilot windows, seats, cyclic sticks, twin turbine cowling & paint-zone tinting. |
| [`public/models/vehicles/heli_police_maverick.glb`](file:///d:/My%20Side%20Projects/GTA%20online/public/models/vehicles/heli_police_maverick.glb) | 1-draw-call LSPD Tactical Gunship (`3,604 tris` total: `3,042 tris` `Body` + `394 tris` `MainRotor` + `168 tris` `TailRotor`, `263 KB`) with open sliding SWAT doors, interior tactical crates, FLIR gimbal turret, wire-strike cutters, skid rappel steps & twin 6-barrel rotary minigun pods. |
| [`public/models/vehicles/heli_medevac.glb`](file:///d:/My%20Side%20Projects/GTA%20online/public/models/vehicles/heli_medevac.glb) | 1-draw-call Pillbox Hill Air Ambulance (`3,136 tris` total: `2,574 tris` `Body` + `394 tris` `MainRotor` + `168 tris` `TailRotor`, `231 KB`) with EMS livery, 3D medical crosses, open starboard rescue door, winch hoist, stretcher, vitals monitor & twin oxygen tanks. |
| [`public/models/vehicles/heli_hunter.glb`](file:///d:/My%20Side%20Projects/GTA%20online/public/models/vehicles/heli_hunter.glb) | 1-draw-call FH-1 Hunter Attack Chopper (`3,812 tris` total: `3,172 tris` `Body` + `472 tris` `MainRotor` + `168 tris` `TailRotor`, `275 KB`) with faceted tandem armored hull, dual-crew canopy, TADS/PNVS nose turret, 30mm chin chain gun, twin 19-tube rocket pods & twin 6-barrel autocannons. |
| [`public/models/vehicles/train_locomotive.glb`](file:///d:/My%20Side%20Projects/GTA%20online/public/models/vehicles/train_locomotive.glb) | 1-draw-call **Go Loco Railroad** EMD SD40-2 / Dash-9 Heavy Diesel-Electric Freight Locomotive (`9,182 tris` total across `Body` + `Bogie_Front`/`Bogie_Rear` + `6 × Wheel_*`, `645.8 KB`, built by [`build_freight_train.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/build_freight_train.py)) with V-snowplow cowcatcher, Janney knuckle couplers, 4,000-gal belly fuel tank, safety cab with visible seats & AAR control stand, 5-chime brass Nathan AirChime horn, dynamic brake blister, flared radiator wings with 3 rooftop cooling fans, walkable catwalks & handrails, and 3-axle HT-C bogies. |
| [`public/models/vehicles/train_flatcar_container.glb`](file:///d:/My%20Side%20Projects/GTA%20online/public/models/vehicles/train_flatcar_container.glb) | 1-draw-call Heavy Intermodal Flatcar + Corrugated 40ft ISO Shipping Container (`5,624 tris` total across `Body` + `Bogie_Front`/`Bogie_Rear` + `4 × Wheel_*`, `404.0 KB`) with weathered timber plank deck, stake pockets, twistlock corner castings, 3D corrugated ribs, rear double cargo doors with 4 chrome locking bars, Barber S-2 freight bogies, and paint-zone tintable container livery. |
| [`public/models/vehicles/train_tanker.glb`](file:///d:/My%20Side%20Projects/GTA%20online/public/models/vehicles/train_tanker.glb) | 1-draw-call Pressurized DOT-111 Petroleum Fuel Tanker Car (`4,452 tris` total across `Body` + `Bogie_Front`/`Bogie_Rear` + `4 × Wheel_*`, `309.4 KB`) with ellipsoidal domed heads, bolster saddles & tension straps, side access ladders, top manway dome & safety handrails, hazmat `1203` diamond placards, and tintable side livery stripe (staged together in [`blender/vehicles/GTA_Freight_Train_Studio.blend`](file:///d:/My%20Side%20Projects/GTA%20online/blender/vehicles/GTA_Freight_Train_Studio.blend)). |
| `src/blender_weapons/` & `public/models/weapons/` | Dedicated source `.blend` and runtime `.glb` folders for Blender weapon models. |

---

## 3. The 1-Draw-Call Optimization Standard (NPCs & Traffic Vehicles)

> [!IMPORTANT]
> In WebGL / Three.js, **each material slot on a mesh equals 1 draw call per visible instance**.
> - **Hero / Player Assets (`1–2` instances):** Up to 10–13 separate Principled BSDF materials are fine (`~12 draw calls` total).
> - **Crowd NPCs (`40–60` instances) & Traffic Cars (`25–40` instances):** Must use **1 Material per mesh (`1 Draw Call`)** via **Vertex Colors (`COLOR_0`)** or a **Single Palette Texture Atlas**.
> - **50 Blender NPCs × 1 material = 50 draw calls (`~75,000 tris`) → locked 60 FPS.**

### How to Build 1-Draw-Call Models in Blender (`bmesh` Vertex Colors)
1. **Single Material (`Mat_Unified_VertexColor`)**:
   - Create one Principled BSDF material with `Roughness = 0.62` and connect a `Color Attribute` (`Col`) node to `Base Color`.
2. **Assign Face/Vertex Colors in `bmesh`**:
   - Create a color layer: `color_layer = bm.loops.layers.color.new("Col")`
   - Assign `(r, g, b, a)` per face loop during geometry generation.
   - Export with `export_colors=True` in `bpy.ops.export_scene.gltf(...)`. Three.js `GLTFLoader` automatically enables `vertexColors: true` on the single `MeshStandardMaterial`!
3. **Dynamic Outfit / Paint Color Variation in Three.js**:
   - Store a zone ID (e.g. `0.25` = Shirt, `0.50` = Pants, `0.75` = Hair/Accent, `1.0` = Skin) in the vertex alpha channel or secondary color attribute, or tint a cloned palette texture/uniform so **5–6 base Blender NPC meshes generate 100+ distinct pedestrians**.

---

## 4. Standard 19-Bone Humanoid Skeleton (`GTA_Player_Rig`)

All Blender characters must be weighted to an identical copy of `GTA_Player_Rig` (feet at `Z = 0.0`, height `~1.76m–1.79m`, facing Blender `-Y` Front View):

```text
Root (head: [0,0,0], tail: [0,0,0.18])
└── Pelvis (head: [0,0,0.84], tail: [0,0,0.96])
    ├── Spine (head: [0,0,0.96], tail: [0,0,1.16])
    │   └── Chest (head: [0,0,1.16], tail: [0,0,1.40])
    │       ├── Neck (head: [0,0,1.40], tail: [0,0,1.51])
    │       │   └── Head (head: [0,0,1.51], tail: [0,0,1.76])
    │       ├── UpperArm.L -> Forearm.L -> Hand.L (+X side)
    │       └── UpperArm.R -> Forearm.R -> Hand.R (-X side)
    │           └── WeaponSocket (aligned with forearm/hand grip, roll aligned to -Y)
    ├── Thigh.L -> Shin.L -> Foot.L (+X side)
    └── Thigh.R -> Shin.R -> Foot.R (-X side)
```

### Shared 15 Animation Clips (`humanoid_anims.glb`)
| Clip | Frames (24 FPS) | Loop | Used When |
|---|---|---|---|
| `Idle` | 48 | Repeat | Standing still on foot |
| `Walk` | 24 | Repeat | Walking (`moving && !sprinting`) |
| `Run` | 16 | Repeat | Sprinting (`moving && sprinting`) |
| `Jump` | 24 | Repeat | Airborne jump (`airborne && !freefalling`) |
| `Fall` | 24 | Repeat | High-altitude freefall (`freefalling`) |
| `Aim` | 48 | Repeat | Standing Aim Down Sights (`aiming && !moving`) |
| `AimWalk` | 24 | Repeat | Tactical ADS strafe (`aiming && moving`) |
| `Punch` | 12 | Scrubbed | Melee punch (`punchTimer > 0`) |
| `Death` | 24 | Once (Clamp) | Wasted / killed (`dead`) |
| `Sit` | 48 | Repeat | Seated on benches / curbs (`sitting`) |
| `Drive` | 48 | Repeat | Driving vehicles / open-cockpit (`driving`) |
| `HandsUp` | 24 | Repeat | Civilian hold-up / surrender (`handsUp`) |
| `Wave` | 24 | Repeat | Soliciting / hailing cars (`waving`) |
| `Talk` | 48 | Repeat | Social conversation (`talking`) |
| `Phone` | 48 | Repeat | Checking smartphone (`checkingPhone`) |

### Important Three.js `AnimationMixer` Rule
- Three.js `PropertyMixer.apply()` skips writing to `bone.quaternion` when a bone's keyframe value is unchanged from the previous frame.
- Whenever applying procedural bone overlays after `mixer.update(dt)` (such as upper-body `aimPitch` via `rotateBoneWorld`), **always save the clean post-mixer bone quaternions and restore them right before the next frame's `mixer.update(dt)`** (implemented in [`HumanoidModelGLB.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HumanoidModelGLB.js)).

---

## 5. Gradual Upgrade Architecture for Vehicles & Weapons

### Vehicles (`VehicleModels.js` → `public/models/vehicles/*.glb`)
Vehicles do not require skeletal skinning (`SkinnedMesh`), keeping CPU overhead near zero:
- Export from Blender (`export_yup=True`, facing `-Y` in Blender, container rotated `Math.PI` on Y in Three.js) with named child nodes:
  - `Body` (main chassis mesh, 1-draw-call vertex colors + tintable paint zone)
  - `Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR` (centered at wheel axle pivots so [`Vehicle.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/Vehicle.js) rotates `.rotation.x` for wheel spin and `.rotation.y` for front steering)
  - Optional: `Door_L`, `Door_R`, `Glass`, `Spoiler`
- [`VehicleModels.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/VehicleModels.js) can load a `.glb` per vehicle class (`sport`, `muscle`, `police`, `suv`, `sedan`, `truck`) while rendering `VehicleModelV2` as an instant fallback until the `.glb` is cached.

#### Custom Vehicle Detail Benchmark (`jeep_offroad.glb` Standard)
All future custom Blender vehicles must match the detail bar established in [`blender/scripts/build_offroad_jeep.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/build_offroad_jeep.py) (`4,488 tris` total: `~2,500–3,200 tris` `Body` + `4 × ~300–450 tris` `Wheel_*`, strictly **1 material** `Mat_Unified_VertexColor`):
- **Mechanical & Underbody Detail**: Visible ladder-frame/chassis rails, solid axles or suspension arms, coilover shocks/exhaust piping, and skid plates/diffusers.
- **Exterior Trim & Storytelling Gear**: Recessed multi-slot grilles, round/LED headlights, corner turn signals, side mirrors, door hinges/handles, windshield wipers, steel bumpers/splitters/spoilers, roof racks/lightbars, and vehicle-appropriate utility gear (e.g., winch, snorkel, spare wheel, jerry can, roll cage).
- **Visible Cabin Interior**: Sculpted dashboard, steering column/wheel on driver's left (`+X`), bolstered seats, center console/shifter, and cargo bed details where visible.
- **3D Sculpted Wheels (`Wheel_*`)**: Built centered at local `(0, 0, 0)` with sculpted tread lugs/sidewalls, multi-spoke rims/beadlock rings, and inner brake discs, placed via Blender `obj.location` at exact [`VehicleModelV2.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/VehicleModelV2.js) axle pivots (`AXLE_X = width * 0.5 - 0.06`, `AXLE_Y = ±wheelBase * 0.5`).
- **Paint-Zone Tinting & Material Overrides**: Assign `(0.98, 0.74, 0.03, 1.00)` / `(0.80, 0.56, 0.02, 0.95)` strictly to tintable body panels, keep all non-paint detail colors outside `r > 0.50 && g > 0.25 && b < 0.12`, and set per-vehicle `glbRoughness`, `glbMetalness`, and `hideProceduralTrunk` in [`VehicleModels.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/VehicleModels.js).
- **Custom Helicopters (`HelicopterModels.js` → `public/models/vehicles/heli_*.glb`)**: Export `Body`, `MainRotor`, and `TailRotor` centered at local `(0, 0, 0)` placed via `obj.location` (1 material `Mat_Unified_VertexColor`, `~2,780–3,815 tris` total). [`HelicopterModels.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HelicopterModels.js) streams the `.glb` over the procedural fallback, maps rotor pivots via `(-x, y, -z)`, applies paint-zone tinting to `Body` only (leaving amber rotor tips intact), and keeps live `SpotLight`, police/EMS strobes, and muzzle flashes attached to `bodyGroup`.

### Weapons (`WeaponSystem.js` → `public/models/weapons/*.glb`)
- Export weapon `.glb` models with grip origin at `(0, 0, 0)`, barrel pointing along **`-Z`** (or Blender `-Y` with `+90°` X / `180°` Y alignment), and top sights along **`+Y`**.
- Attach directly into `player.weaponSocket` (or NPC `rig.weaponSocket`).
