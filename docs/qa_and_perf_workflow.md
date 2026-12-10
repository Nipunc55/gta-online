# QA & Performance Verification Workflow (`docs/qa_and_perf_workflow.md`)

## 1. Overview
Every feature or model/AI change in this project follows a standardized **Automated Performance + AI QA Loop** designed so both human developers and AI agents can verify **FPS, draw calls, traffic/bus road-following, and pedestrian health** without manual screenshot scanning or production overhead.

All dev-only instrumentation is strictly gated by `DEV_CONFIG` in [`src/core/DevConfig.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/DevConfig.js) and automatically disabled in production builds (`VITE_DEV_MODE=false`).

---

## 2. Environment Flags (`.env` / `.env.example`)

| Flag | Default (Dev) | Purpose |
|---|---|---|
| `VITE_DEV_MODE` | `true` | Master switch enabling dev HUD, perf logger, QA logger, and 2D AI debug overlay. |
| `VITE_DEV_STATS` | `true` | Shows the top-right live `DevStatsPanel` (`FPS`, `SIM / RND` ms, sparkline, draw calls, tris, entities). |
| `VITE_DEV_PERF_LOG` | `true` | Enables [`DevPerfLogger`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/DevPerfLogger.js) flushing telemetry to `logs/perf/<feature>/`. |
| `VITE_DEV_QA_LOG` | `true` | Enables [`DevAIQALogger`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/DevAIQALogger.js) flushing AI anomaly reports to `logs/qa/<feature>/`. |
| `VITE_DEV_DEBUG_AI` | `true` | Enables `[F5]` / `[M] -> [D]` live 2D Map AI Debug layer & click-to-inspect/teleport. |
| `VITE_DEV_PERF_FEATURE` | `baseline` | Target subfolder under `logs/perf/<feature>/` and `logs/qa/<feature>/`. Supports `auto` (git branch) or `?perfFeature=<name>` URL query override. |

---

## 3. In-Game Controls & Visual Debug Tools

| Shortcut | Component | Function |
|---|---|---|
| **`[F3]`** | [`DevStatsPanel.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/ui/DevStatsPanel.js) | Collapse or expand the top-right live telemetry panel. |
| **`[F4]`** | [`DevPerfLogger.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/DevPerfLogger.js) | Save an immediate performance snapshot bookmark to `logs/perf/<feature>/`. |
| **`[F5]`** *(or `[M]` → `[D]`)* | [`MapRenderer.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/MapRenderer.js) | Toggle the **Live 2D Map AI Debug Layer** (`150ms` refresh):<br>• Intersection traffic signal phase bars (`green`/`yellow`/`red`)<br>• Oriented traffic vehicle triangles (`green` cruising, `amber` stopped/waiting, `gray` parked)<br>• Live transit buses (`M1`/`M2`/`X3`)<br>• State-colored pedestrian dots (`blue` walk, `yellow` cross/bus wait, `purple` goal/club/riding, `orange` flee/brawl, `red` combat)<br>• Red/magenta rings around any entity with a QA anomaly<br>• **Click any marker** to inspect live state/speed/GLB clip/anomaly and **`TELEPORT NEAR`** in 3D |

---

## 4. Persisted Log Endpoints & Artifacts

Handled by [`tools/viteDevPerfPlugin.js`](file:///d:/My%20Side%20Projects/GTA%20online/tools/viteDevPerfPlugin.js) during `vite serve`:

1. **`POST /__dev-perf-log` → `logs/perf/`**:
   - `logs/perf/<feature>/latest-summary.json`: Overall `avgFps`, `p50Fps`, `p10Fps`, `minFps`, `avgFrameMs`, `avgSimMs`, `avgRenderMs`, `avgDrawCalls`, `maxDrawCalls`, `peakTriangles`, `byDistrict`, `byState`, `topHitches`, and per-subsystem `sceneBreakdown` (`meshes`, `visibleMeshes`, `shadowCasters`, `estDrawCalls`, `triangles`, `uniqueGeos`).
   - `logs/perf/<feature>/session-*.jsonl`: Rotating per-second raw sample stream (max `5` sessions kept per feature).
   - `logs/perf/index.json`: Cross-feature index for instant before/after comparison.
2. **`POST /__dev-qa-log` → `logs/qa/`**:
   - `logs/qa/<feature>/latest-qa.json`: `verdict` (`PASS` / `WARN` / `FAIL`), `durationSec`, `counts` (traffic moving/stopped/parked, active buses, ped counts by state, GLB loaded vs total), `anomalyCounts`, and `recentAnomalies` (max `25` deduplicated entries with timestamp, coords, and detail).
   - `logs/qa/index.json`: Cross-feature QA verdict index.

---

## 5. Automated QA Invariants (`DevAIQALogger.js`)

Sampled at `2 Hz` (`0.5s`) during active gameplay with a `15s` per-entity deduplication cooldown:

### Traffic & Transit Bus Checks
| Code | Trigger Condition | Expected Target |
|---|---|---|
| `OFF_ROAD_CAR` | Active AI car (`driver === 'traffic'`, non-panicking) deviates `> 9.0m` from its `(fromNode -> toNode)` road segment centerline. | **`0`** |
| `OFF_ROAD_BUS` | Driving transit bus deviates `> 10.5m` from nearest Island 1 / Island 2 / Ocean Bay Bridge road centerline. | **`0`** |
| `STUCK_TRAFFIC` | AI car stopped (`|speed| < 0.35 m/s`) for `>= 12.0s` while not within `32m` of a red/yellow light. | `0–2` (rare player/obstacle blocks) |
| `STUCK_BUS` | Driving bus stopped (`|speed| < 0.35 m/s`) for `>= 15.0s` away from red/yellow lights. | **`0`** |
| `CAR_OVERLAP` | Two active AI cars closer than `~2.9m` (`d² < 8.4`) for `>= 2.5s`. | Low (`< 5`) |
| `FLOATING_OR_NAN_CAR` | Non-finite coords or `|y - groundY| > 0.65m` while intact. | **`0`** (Critical → `FAIL`) |

### Pedestrian & Rig Checks
| Code | Trigger Condition | Expected Target |
|---|---|---|
| `RIG_NOT_LOADED` | GLB rig fails to load or lacks `activeActionName` after `8.0s` alive. | **`0`** (Critical → `FAIL`) |
| `WALL_CLIP_PED` | `WALK` NPC overlaps static building/prop collider (`push > 0.14m`) for `>= 2.0s`. | **`0`** |
| `FLOATING_OR_NAN_PED` | Upright NPC (excluding ragdoll/carry/trunk/bus/car/sunbathing) has `|y - groundY| > 0.45m` or `NaN`. | **`0`** (Critical → `FAIL`) |
| `STUCK_PED` | `WALK` NPC displaced `< 0.55m` over `8.0s`. | Low (flag corner snags or escort holds) |

---

## 6. Post-Feature QA & Performance Procedure (Required After Every Feature)

1. **Pre-Run Build Verification**:
   - Run `npm run build` and verify exit code `0` with zero missing imports or bundler errors.
2. **Feature-Tagged Runtime Capture (`60–90s`)**:
   - Set `VITE_DEV_PERF_FEATURE=<feature_slug>` in `.env` (or pass `?perfFeature=<feature_slug>` in the URL).
   - Play through the new feature + standard city traversal (foot, driving, crowds, buses) and optionally toggle `[F5]` to inspect the live 2D AI map.
3. **Automated Log Inspection**:
   - AI agent reads:
     - `logs/perf/<feature>/latest-summary.json` (and `logs/perf/index.json`)
     - `logs/qa/<feature>/latest-qa.json` (and `logs/qa/index.json`)
4. **Post-Feature System Health & Performance Summary**:
   - Always report a concise summary to the user using this structure:
     - **Build & Static Checks**: `npm run build` status + any asset/Blender gate checks.
     - **Performance Delta** *(vs. previous baseline or feature)*: `avgFps`, `p10Fps`, `avgFrameMs` (`SIM / RND`), `avgDrawCalls` / `maxDrawCalls`, `peakTriangles`, and affected `sceneBreakdown` subsystem(s).
     - **System & AI QA Health** *(`logs/qa/<feature>/latest-qa.json`)*: QA `verdict` (`PASS`/`WARN`/`FAIL`), `OFF_ROAD_CAR`/`OFF_ROAD_BUS`/`STUCK_*`/`RIG_NOT_LOADED`/`WALL_CLIP_PED` counts, and any regressions spotted.
     - **Next Action**: Either confirm healthy & ready for the next feature, or list the exact coordinates/files to fix if an anomaly appeared.
