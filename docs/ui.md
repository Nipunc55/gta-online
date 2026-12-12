# UI, HUD & Controls System

## Overview
The UI and HUD layer presents real-time gameplay feedback, including a rotating 360-degree radar minimap, vitals bars (health, armor, stamina), a dynamic cash counter, wanted level star ratings, weapon/ammo status with reload notifications, vehicle speedometer/tachometer gauges, and context-sensitive action prompts.

## Source Files
- HUD & Minimap Controller: [`src/ui/HUD.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/HUD.js)
- Dev Mode Stats Session Panel: [`src/ui/DevStatsPanel.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/DevStatsPanel.js)
- Dev Environment Config: [`src/core/DevConfig.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/DevConfig.js)
- Dev Perf Telemetry Aggregator: [`src/core/DevPerfLogger.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/DevPerfLogger.js)
- Vite Dev Perf Middleware: [`tools/viteDevPerfPlugin.js`](file:///d:/My%20Side%20Projects/GTA%20online/tools/viteDevPerfPlugin.js)
- Runtime Illustrated Map & `[M]` Full-Map Overlay: [`src/world/MapRenderer.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/MapRenderer.js)
- Speedometer & Tachometer: [`src/ui/Speedometer.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/Speedometer.js)
- Mobile Touch Controls & Orientation Prompt: [`src/ui/MobileControls.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/MobileControls.js)
- Radio Notification Wheel: [`src/ui/RadioWheel.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/RadioWheel.js)
- Visual Styles: [`src/ui/styles.css`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/styles.css)
- HTML Layout: [`index.html`](file:///d:/My%20Side%20Projects/GTA%20online/index.html)

---

## HUD Layout & Screen Regions

```
┌────────────────────────────────────────────────────────────────────────┐
│ [TOP LEFT]                             [TOP RIGHT]                     │
│ DOWNTOWN FINANCIAL, LOS SANTOS         ★★☆☆☆ WANTED STARS              │
│ SAN ANDREAS                            $2,500 CASH                     │
│                                        🔫 COMBAT PISTOL [12 / 120]     │
│                                                                        │
│                                                                        │
│                               [CENTER]                                 │
│                               CROSSHAIR                                │
│                              (HIT MARKER)                              │
│                                                                        │
│                                                                        │
│                           [CENTER BOTTOM]                              │
│                    PRESS [F] TO ENTER GROTTI CHEETAH                   │
│                                                                        │
│ [BOTTOM LEFT]                                          [BOTTOM RIGHT]  │
│ ┌──────────────┐                                       ┌─────────────┐ │
│ │  MINIMAP     │                                       │ SPEEDOMETER │ │
│ │  RADAR (2D)  │                                       │   84 MPH    │ │
│ └──────────────┘                                       │   GEAR 4    │ │
│ [ARMOR]   ████████████                                 └─────────────┘ │
│ [HEALTH]  ██████████████████                           GROTTI CHEETAH  │
│ [STAMINA] ████████                                                     │
└────────────────────────────────────────────────────────────────────────┘
```

---

## Minimap Radar Specifications

Rendered directly to an HTML5 2D canvas (`#radar-canvas`, $200 \times 200$ pixels):
1. **Camera Alignment**:
   - The radar translates to player coordinates and rotates by `cameraYaw` so the player's view direction always points **UP**.
2. **Rendering Layers**:
   - Ocean blue background clipping mask.
   - Landmass boundaries and district zoning blocks.
   - Road network grid (roads: `#1b1f26`).
   - Landmark dots: Police HQ (blue), Hospital (red cross), Ammu-Nation (orange), Pay'n'Spray (turquoise).
   - Traffic vehicles: Cyan circular blips ($r = 2.4\text{px}$).
   - Hostile gang / combat NPCs: Red circular blips ($r = 2.8\text{px}$).
   - Police cruisers: Alternating blue and red pulsing beacons ($r = 4.0\text{px}$).
3. **Player Arrow Marker**:
   - Centered above the canvas, pointing in the entity's forward heading relative to the camera.

---

## Speedometer & SVG Tachometer

When the player enters any vehicle, the bottom-right HUD container appears:
- **Digital Speed Display**: Converted from forward velocity $m/s$ into miles per hour:
  $$\text{MPH} = \text{round}(|v_{\text{speed}}| \times 2.237)$$
- **Gear Indicator**: Displays active transmission state (`GEAR 1` through `GEAR 5`).
- **Circular RPM Dial**:
  - Rendered via SVG circular stroke (`stroke-dashoffset`).
  - RPM maps from 800 (idle) to 7500 (redline) into a 288-unit circumference stroke.
  - Multi-stop gradient transitions from cyan through magenta to neon red at high revs.

---

## Comprehensive Keybind Reference

| Key / Control | On-Foot Action | In-Vehicle Action |
|---|---|---|
| **W / Up Arrow** | Move Forward | Throttle / Accelerate |
| **S / Down Arrow** | Move Backward | Brake / Reverse |
| **A / Left Arrow** | Strafe Left | Steer Left |
| **D / Right Arrow** | Strafe Right | Steer Right |
| **Mouse Move** | Free Camera Look / Aim | Orbit Camera around Vehicle |
| **Left Click** | Melee Punch / Fire Weapon | — |
| **Right Click** | Aim Down Sights (ADS) | — |
| **Space** | Jump | Handbrake Drift |
| **Shift** | Sprint (drains Stamina) | — |
| **F** | Enter / Hijack Vehicle | Exit Vehicle to Left Door |
| **1, 2, 3, 4, 5** | Equip Fists / Pistol / SMG / Shotgun / Rifle | — |
| **Mouse Wheel** | Cycle Equipped Weapon | — |
| **R** | Reload Magazine | — |
| **Q** | — | Cycle In-Car Radio Station |
| **E** | — | Sound Horn / Toggle Police Siren |
| **H / L** | — | Toggle Vehicle Headlights |
| **C** | — | Toggle Chase / Hood Camera Angle |
| **M** | Open / Close Full-Screen Illustrated Map (Scroll to Zoom, Drag to Pan) | Open / Close Full-Screen Illustrated Map |
| **P** | Download Full-Res Map PNG (when `[M]` map open) / Pause Menu | Download Full-Res Map PNG (when `[M]` map open) / Pause Menu |
| **Esc** | Close Map Overlay / Pause Menu | Close Map Overlay / Pause Menu |
| **F3** | Collapse / Expand Dev Stats Session Panel (Dev Mode only) | Collapse / Expand Dev Stats Session Panel (Dev Mode only) |
| **Shift + F3** | Show / Hide Dev Stats Session Panel (Dev Mode only) | Show / Hide Dev Stats Session Panel (Dev Mode only) |
| **F4** | Capture Perf Snapshot Bookmark & Flush to `logs/perf/<feature>/` (Dev Mode only) | Capture Perf Snapshot Bookmark & Flush to `logs/perf/<feature>/` (Dev Mode only) |

---

## Dev Mode, Top-Right Dev Stats & Feature-Foldered Perf Logging

Controlled via Vite environment variables (`.env` for dev, `.env.production` for production builds, `.env.example` as template, parsed in [`DevConfig.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/DevConfig.js)):
- `VITE_DEV_MODE=true` enables developer mode (`false` in `.env.production`).
- `VITE_DEV_STATS=true` renders [`DevStatsPanel`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/DevStatsPanel.js) docked at top-right (`#dev-stats-panel`) showing FPS, 60-sample sparkline, `FRAME` / `SIM / RND` ms, low FPS, color-coded WebGL draw calls, triangles, geometries/textures, JS heap memory, active vehicle & NPC counts, quality/DPR, session mode/ping, session uptime, and player world coordinates/state.
- `VITE_DEV_PERF_LOG=true` enables [`DevPerfLogger`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/DevPerfLogger.js) to aggregate 1-second buckets, auto-detect frame hitches (`>50ms`) and draw-call/texture jumps, capture a one-shot subsystem `sceneBreakdown`, and batch-flush via `POST /__dev-perf-log` ([`viteDevPerfPlugin.js`](file:///d:/My%20Side%20Projects/GTA%20online/tools/viteDevPerfPlugin.js)) into `logs/perf/<feature>/`:
  - `VITE_DEV_PERF_FEATURE=baseline` sets the folder name (`auto` or blank resolves from the current git branch; `?perfFeature=<name>` overrides per tab).
  - Writes `latest-summary.json` (compact rollup + `byDistrict`, `byState`, `topHitches`, `bookmarks`, `sceneBreakdown`), rotating `session-*.jsonl` (last 5 sessions per feature), and `logs/perf/index.json`.
- Sets `--dev-stats-offset-y` on `#hud-overlay` so `.hud-top-right` (Wanted Stars, Cash, Bank, Weapon) automatically shifts below the panel with zero overlap in both expanded and `[F3]` collapsed states.

---

## Loading Screen, Landscape Orientation Prompt & Mobile Controls

1. **Staged Loading Screen (`#loading-screen`)**:
   - Displayed immediately on boot with staged real progress (`0%`–`100%`) across WebGL/audio init, world/island generation, entity spawning, 2D radar map baking, and shared humanoid animation preloading (`preloadHumanoidAnimations()`), plus rotating device-aware tips.
2. **Portrait-to-Landscape Popup (`#rotate-overlay`)**:
   - Appears automatically on mobile/touch viewports when `height > width`, pausing active gameplay (`isOrientationPaused`) and clearing virtual inputs.
   - Offers a **Landscape & Fullscreen** button (`requestFullscreen` + `screen.orientation.lock('landscape')` with manual-rotation fallback) plus a **Continue in Portrait** dismissal option.
3. **On-Screen Touch Controllers (`MobileControls.js`)**:
   - **Auto-detection & override**: Detects coarse pointer/touch screens (`?mobile=1` forces on for testing) and adds a `Touch UI` selector (`Auto`, `On`, `Off`) in both Start and Pause menus.
   - **On-Foot Layout**: Left virtual analog thumbstick (outer rim auto-sprints), full-screen drag-to-look zone, right-side **FIRE** (hold + drag to track aim), **AIM** (ADS toggle), **JUMP**, **RUN** toggle, **RELOAD**, **SWAP**, and contextual **ENTER / HIJACK / TALK / KISS** pills.
   - **Vehicle / Train Layout**: Slide-friendly `◀ / ▶` steering pad (hidden on train), **GAS / BRAKE / DRIFT** pedals, **CAM / HORN / EXIT** row, and a collapsible `⋯` tray for **RADIO / LIGHT**.
   - **Mobile Landscape HUD Architecture**:
     - **Touch Layering**: `.touch-look-zone` sits at `z-index: 35` *below* `#hud-overlay` (`z-index: 40`) while `#mobile-controls` buttons sit at `z-index: 46`, so taps on the minimap radar, weapon HUD, collapsible mission pill, and action prompts are never swallowed by look drag.
     - **Top-Left Stack**: Compact `76px` circular radar + vitals bars with the district/location label tucked directly underneath (`top: 98px`), freeing the top-center strip.
     - **Top-Center Strip & Collapsible Mission Pill**: Slim `30px` top utility bar (**Pause**, **Fullscreen**, **Weather/Time**, plus MP **Chat** — tapping the radar opens the full map) with a single-line collapsible mission objective pill (`max-width: min(50vw, 320px)`) docked underneath. New objectives auto-expand for `4s` and auto-collapse; tapping the pill toggles full chapter/sub-instruction details.
     - **Top-Right Contextual Zone**: Tappable `#fps-badge` pill (`60 FPS` ↔ `60 FPS • ms • DC`, toggleable in Start/Pause menus via `FPS: On/Off`) inline beside Wanted stars (`0px` extra vertical height) + `$` cash, showing `#weapon-hud` only on foot (`body.mobile-mode.mobile-in-vehicle` hides it) and replacing the bulky bottom-right SVG tachometer with a crisp top-right digital speed pill (`MPH | GEAR` + model name) directly under cash.
     - **Clean Bottom-Center**: Desktop `[F]` vehicle enter/exit hints and `.prompt-key` badges are suppressed in mobile mode since touch `EXIT` / `ENTER` pills already handle them.
   - **Mobile Performance Polish**: Tappable `#weapon-hud` to cycle weapons, tappable radar & pinch-zoom/drag on the `[M]` full-screen map, tappable cutscene skip banner, auto-selected `medium`/`low` quality preset + capped DPR (`1.5`) on touch devices, and `100dvh` safe-area layout.

---

## Implementation Status & Diff vs Code

| Feature | In Design Spec | In Code (`src/`) | Status |
|---|---|---|---|
| **Landmark Dots on Minimap** | Police HQ (blue), Hospital (red cross), Ammu-Nation (orange), Pay'n'Spray (turquoise) | Not rendered in [`HUD.renderRadar`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/HUD.js#L114-L192) | ⚠️ Diff (Minimap lacks landmark icons) |
| **Radar Entities Rendering** | Ocean, blocks, roads, traffic cars, hostile NPCs, police cruisers | Implemented in [`HUD.js#L127-L188`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/HUD.js#L127-L188) | ✅ Implemented |
| **Speedometer & SVG Tachometer** | Digital MPH, gear, circular gradient RPM stroke | Implemented in [`Speedometer.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/Speedometer.js) | ✅ Implemented |
| **Radio Station Wheel** | Notification pop-up banner on station switch | Implemented in [`RadioWheel.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/RadioWheel.js) | ✅ Implemented |
| **Action Prompts** | Dynamic context prompt for vehicle entry / zones | Implemented in [`HUD.js#L31-L42`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/HUD.js#L31-L42) | ✅ Implemented |
| **Vitals & Wanted Stars** | Health, armor, stamina, cash counter, 1–5 stars | Implemented in [`HUD.js#L46-L100`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/HUD.js#L46-L100) | ✅ Implemented |
| **GPS Minimap Route Overlay** | Waypoint navigation polyline | Implemented in [`HUD.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/HUD.js) (BFS road route + direct air vector when flying) | ✅ Implemented |
| **Illustrated 2D Baked Radar & `[M]` Full-Screen Map** | High-res `2400×1287` illustrated 2D map baked at startup for circular radar, zoomable/pannable `[M]` map overlay with landmark pins & `[P]` PNG download | Implemented in [`MapRenderer.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/MapRenderer.js), [`HUD.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/HUD.js), & [`main.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/main.js) | ✅ Implemented |

---

## TODO Items

- [ ] **Minimap Landmark Blips**: Add rendering for key facility markers (Police badge, Hospital cross, Ammu-Nation gun icon) to `HUD.renderRadar()`.
- [ ] **Mission Waypoint Indicators**: Render glowing mission destination blips and distance indicators on the 2D radar.
- [ ] **GPS Pathfinding Polyline**: Draw a dynamic colored route polyline following the road network from player position to selected waypoint.
- [ ] **Interactive Pause Settings**: Add master volume slider, mouse sensitivity slider, and resolution scale options inside the pause menu overlay.
- [ ] **Weapon Wheel UI**: Add a radial weapon selection overlay on `[Tab]` key holding as an alternative to number hotkeys.
