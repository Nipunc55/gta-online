# Public Bus Transit System — *Vice-Dale Metro Mule & Dashound* (`docs/bus_transit.md`)

## Overview
A living **GTA VI / GTA V inspired Public Bus System** operated by **Vice-Dale Metro Mule Transit Corp.** (`VCMM`, BAWSAQ ticker `MULE`) and its inter-island **Dashound Express** coach division. Scheduled 1-draw-call Blender `.glb` buses circulate across 14 mapped bus stops on both Los Santos and Vice Island, obeying traffic lights, kneeling at curbs, opening pneumatic doors for queuing NPC commuters, and allowing the player to ride as a passenger (`[E]` / `[Space]` / `[Tab]`) or drive shifts (`[G]`).

## Source Files & 3D Assets
- **Transit Controller & Scheduler**: [`src/world/BusTransitSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/BusTransitSystem.js)
- **Stops, Routes & Depot Coordinates**: [`src/world/CityLayout.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityLayout.js) (`BUS_STOPS`, `BUS_ROUTES`, `METRO_DEPOT_BOUNDS`)
- **Blender Generator Script**: [`blender/scripts/build_transit_bus.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/build_transit_bus.py)
- **Runtime `.glb` Models** (1-draw-call vertex colors, `Door_Front`, `Door_Rear`, `Wheel_FL/FR/RL/RR`):
  - `public/models/vehicles/metro_bus_lowpoly.glb` (`1,964 tris`, `161 KB`)
  - `public/models/vehicles/coach_bus_lowpoly.glb` (`2,084 tris`, `170 KB`)
- **Editable `.blend` Sources**: `src/blender_vehicles/metro_bus_lowpoly.blend`, `src/blender_vehicles/coach_bus_lowpoly.blend` (mirrored in `blender/vehicles/`)
- **Heavy Bus Physics & Doors**: [`src/entities/Vehicle.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/Vehicle.js) (3-sphere compound collision footprint, `4.5x` mass impulse ratio, pneumatic kneel & door slide)
- **Instanced Shelters & Depot**: [`src/world/Props.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/Props.js) (`busShelter`, `busSignTotem`) & [`src/world/CityGenerator.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityGenerator.js) (`genTransitDepot` on Block `[7, 5]`)
- **NPC Transit AI**: [`src/entities/NPCBrain.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/NPCBrain.js) (`GOALS.RIDE_BUS`) & [`src/entities/PedestrianSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js) (`WAIT_BUS`, `RIDING_BUS`)
- **Economy & Stock Market**: [`src/economy/BusinessSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/economy/BusinessSystem.js) (`metro_mule_transit`, `\$95,000`) & [`src/economy/StockMarket.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/economy/StockMarket.js) (`MULE`, `\$84.00`)
- **Transit Audio Synth**: [`src/core/AudioManager.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/AudioManager.js) (`airBrake`, `busDoor`, `stopBell`)

## Routes & 24-Hour Timetable
1. **Line `M1` — Metro Mule Los Santos Loop** (`2 × metro_bus`, Cyan `#00e5ff`): `Central Plaza Mall` → `Midtown Ammu-Nation` → `Grand Central Park North` → `Metro Mule Depot [7,5]` → `Pillbox Medical` → `Vespucci South Pier` → `Precinct 04` → `Maze Financial Core`.
2. **Line `M2` — Vice Mule Neon Strip Loop** (`1 × metro_bus`, Magenta `#ff2a85`): `Escobar Airport & Lambo` → `Vice Downtown` → `Ocean Drive Strip` → `Vice South Palms` → `Vice Bay Marina`.
3. **Line `X3` — Dashound Cross-Bay Airport Express** (`1 × coach_bus`, Amber Gold `#f59e0b`): Links `Central Plaza Mall` ↔ `Ocean Bay Suspension Bridge` ↔ `Escobar Airport` (automatically upgrades from Los Santos short-turn once `layout.bridgeOpen === true`).

- **Diurnal Schedule (`SkyAndLighting.timeOfDay`)**: Peak Rush (`06:30–09:30`, `16:30–19:30`, `9.5s` dwell, `3–5` commuters per stop), Standard (`09:30–16:30`, `8.0s` dwell, `2–4` commuters per stop), Night Owl (`19:30–06:30`, `6.5s` dwell, `1–2` commuters per stop, auto-headlights).
- **Distance-Based Passenger Fare Calculation (Charged on Alight)**:
  - **Metro Mule City Bus (`M1` / `M2`)**: `\$4 base + \$3 per stop traveled` (`1` stop = `\$7`, `2` stops = `\$10`, `3` stops = `\$13`, `4` stops = `\$16`).
  - **Dashound Express Coach (`X3`)**: `\$8 base + \$5 per stop traveled` (`1` stop = `\$13`, `2` stops = `\$18`, `3` stops = `\$23`, `4` stops = `\$28`).
  - **Vice-Dale Metro Mule Transit HQ** revenue (`baseRevenue: 0`, `dynamicFareDriven: true`) scales strictly from actual passengers carried and exact stops traveled.

## Player Controls
- **`[E]` at Stopped/Slow Bus**: Board as a fare-paying passenger (`\$5`, or free when owning **Vice-Dale Metro Mule Transit HQ**).
- **`[Space]` while Riding**: Ring the stop-request bell (`stopBell`) for an extended dwell at the next stop.
- **`[Tab]` while Riding**: Express fast-travel to the next stop (`\$5` or free for HQ owners, advances clock `+12` game minutes).
- **`[F]` near Bus / while Riding**: Hijack bus (evacuates NPC passengers in panic, 1-star wanted, drops `MULE` stock) or alight when riding.
- **`[G]` while Driving any Bus**: Start / end classic GTA **Metro Mule Driver Shift** (follow glowing stop beacons for per-passenger fares, smooth-driving bonuses, and `\$1,500–\$2,000` circuit completion bonuses).
- **`[E]` while Driving any Bus**: Manually open/close pneumatic curb-side doors and kneel suspension.
