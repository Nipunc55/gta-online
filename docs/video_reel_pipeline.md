# Automated Video Reel, Sinhala Subtitles & TikTok Upload Pipeline (AI Reference)

This document is the end-to-end technical reference for AI agents generating **automated vertical (`9:16`) TikTok / Reels / Shorts devlogs** directly from in-game Three.js cutscenes, adding **burned-in Sinhala subtitles + Gemini TTS Sinhala voiceovers** via [`d:\My Side Projects\video-editor`](file:///d:/My%20Side%20Projects/video-editor/AI_REFERENCE.md), verifying video/audio output, and publishing to **TikTok Studio**.

---

## 1. End-to-End Pipeline Overview

```mermaid
flowchart LR
    A["CutsceneDirector.js (?reel=name)"] -->|"Deterministic 30 FPS step"| B["Playwright Frame Capture (JPG batches)"]
    B -->|"FFmpeg + silent AAC base"| C["Raw 16:9 MP4"]
    C -->|"build_reel.py -> video-editor"| D["9:16 Blur-Pad + Sinhala ASS + Gemini TTS"]
    D -->|"FFmpeg volumedetect + read_file frames"| E["QA Verification"]
    E -->|"browser_sandbox/uploads + browser subagent"| F["TikTok Studio Publish"]
```

### Key Source Files
- **Cutscene Choreography**: [`src/core/CutsceneDirector.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/CutsceneDirector.js) (`playMalibuRomanceReel` benchmark)
- **Canvas Capture Helper**: [`src/core/ReelRecorder.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/ReelRecorder.js)
- **URL Reel Bootstrap & Stepper**: [`src/main.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/main.js) (`startReelMode`, `window.__stepReel`, `window.__stopReelTimer`)
- **Video Post-Processing Script**: [`scripts/build_reel.py`](file:///d:/My%20Side%20Projects/GTA%20online/scripts/build_reel.py)
- **Caption & Voiceover Timing JSON**: [`scripts/malibu_date_captions.json`](file:///d:/My%20Side%20Projects/GTA%20online/scripts/malibu_date_captions.json)
- **External Video Editor Engine**: [`d:\My Side Projects\video-editor\AI_REFERENCE.md`](file:///d:/My%20Side%20Projects/video-editor/AI_REFERENCE.md) & [`voiceover.py`](file:///d:/My%20Side%20Projects/video-editor/src/tools/voiceover.py)
- **Caption & Strategy Log**: [`VIDEO_CAPTIONS.md`](file:///d:/My%20Side%20Projects/GTA%20online/VIDEO_CAPTIONS.md)

---

## 2. Stage 1 — Authoring Automated Cutscene Reels in Three.js

When creating a new automated reel (e.g. `?reel=<name>`), add a dedicated method in [`CutsceneDirector.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/CutsceneDirector.js) and register it in `Game.startReelMode(reelName)` in [`src/main.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/main.js).

### Engine Conventions & Critical Pitfalls
1. **Humanoid Creation & Animation Signatures**:
   - `createHumanoid({ gender, seed, outfit })` returns a rig object `{ root, weaponSocket, ... }`, **not** a raw `THREE.Group`. Position and orient via `rig.root.position.set(...)` and `rig.root.rotation.y = ...`, and add `rig.root` to `this.scene` and `this.tempObjects`.
   - `animateHumanoid(rig, dt, state)` takes `player.rig` (not `player.mesh`) with `state` flags such as `{ moving, sprinting, kissing, kissRole, kissProgress }`.
2. **Heading / Facing Convention**:
   - World forward at `yaw = 0` is `-Z` (`forward = (-sin(yaw), 0, -cos(yaw))`).
   - Facing `+X` requires `yaw = -Math.PI / 2`; facing `-X` requires `yaw = +Math.PI / 2`.
3. **Prevent Ambient NPC Overlap**:
   - Permanent street/venue NPCs (such as `PedestrianSystem.spawnClubRegulars` at Malibu Nightclub `(131.5, -13.0)`) can sit directly on the cutscene coordinates and produce doubled/glitching meshes.
   - Before spawning cutscene actors, hide all `this.game.pedestrians?.pedestrians` within `7.0m` of the stage center (`ped.mesh.visible = false`), and hide `player.rig?.weaponSocket` (`weaponSocket.visible = false`) for non-combat reels. Restore both inside the `_startSequence` completion callback.
4. **Night Lighting & Mobile Readability**:
   - When staging night scenes (e.g. `skyAndLighting.timeOfDay = 22.5`), spawn temporary `THREE.PointLight` key/fill lights in `this.tempObjects` near faces so characters read clearly on mobile screens.
5. **Clean Frame Capture Overlay**:
   - Pass `{ hideOverlay: true }` to hide widescreen black letterbox bars, English subtitles, and `[SPACE] TO SKIP` hints so `video-editor` can render a clean `9:16` vertical frame with Sinhala subtitles.
6. **Bypassing Background-Tab Timer Throttling**:
   - Chrome throttles `requestAnimationFrame` to `0 FPS` and `setInterval` to `1 Hz` when the browser window is minimized or occluded (`document.hidden === true`).
   - Expose `window.__stepReel(dt)` and `window.__stopReelTimer()` inside `startReelMode()` so Playwright can advance the simulation deterministically (`dt = 1 / 30`) regardless of window focus.

---

## 3. Stage 2 — Deterministic Frame Capture & Raw MP4 Encoding

### 1. Build & Serve Production Bundle
```powershell
npm run build
npx vite preview --port 4173
```
*(Run `vite preview` as a daemon task and wait for port `4173` to listen.)*

### 2. Capture 30 FPS Frames via Playwright MCP
1. Ensure `D:\My Side Projects\GTA online\scripts\tmp_frames` exists and is empty.
2. Navigate Playwright (`browser_navigate`) to `http://localhost:4173/?reel=<name>`.
3. In `browser_run_code_unsafe`, wait for `window.__stepReel`, pause `1500ms` so async Blender `.glb` characters finish swapping in, call `window.__stopReelTimer()`, reset `window.__game.cutscene.elapsed = 0`, and capture in **180-frame batches** (`dt = 1 / 30`, `jpeg` quality `92`) so each MCP call stays well under the 30s timeout:
   - Batch 1: frames `1..180`
   - Batch 2: frames `181..360`
   - Batch 3: frames `361..540`
   - Batch 4: frames `541..720` (for a `24.0s` reel)

### 3. Encode Raw MP4 with Even Dimensions & Silent Base Audio
```powershell
ffmpeg -y -framerate 30 -i "D:\My Side Projects\GTA online\scripts\tmp_frames\frame_%04d.jpg" `
  -f lavfi -t 24 -i anullsrc=r=44100:cl=stereo `
  -vf "pad=ceil(iw/2)*2:ceil(ih/2)*2" `
  -c:v libx264 -pix_fmt yuv420p -crf 18 `
  -c:a aac -b:a 192k -shortest `
  "D:\My Side Projects\GTA online\scripts\malibu_date_raw.mp4"
```

> [!IMPORTANT]
> - **`-vf "pad=ceil(iw/2)*2:ceil(ih/2)*2"`**: Prevents `libx264` encoder failures when the browser viewport produces an odd height (e.g. `1920x855`).
> - **`-f lavfi -t <DURATION> -i anullsrc=...`**: **Required** when adding timed voiceovers later. `video-editor`'s `add_voiceover_to_video` uses FFmpeg `amix=inputs=N:duration=first`. If the input video has no audio stream, the first `amix` input becomes voice clip `#0` (~3–4s) and all subsequent voice clips get truncated!

---

## 4. Stage 3 — `9:16` Vertical Formatting, Sinhala Subtitles & Gemini TTS Voiceover

Post-processing is automated in [`scripts/build_reel.py`](file:///d:/My%20Side%20Projects/GTA%20online/scripts/build_reel.py) using the `.venv` interpreter inside [`d:\My Side Projects\video-editor`](file:///d:/My%20Side%20Projects/video-editor/AI_REFERENCE.md).

### Caption JSON Schema
Example from [`scripts/malibu_date_captions.json`](file:///d:/My%20Side%20Projects/GTA%20online/scripts/malibu_date_captions.json):
```json
[
  { "start": 0.0, "end": 4.2, "text": "අපේ GTA ගේම් එකේ මේ රහස් වැඩේ ඔයා දැනගෙන හිටියද?" },
  { "start": 20.5, "end": 24.0, "text": "මේ අලුත් වැඩේ කොහොමද? තව වීඩියෝ බලන්න ෆලෝ කරන්න!" }
]
```
- Keep **~3.5 seconds** before the end of the video for the final outro line so spoken Sinhala TTS finishes cleanly without clipping.
- Omit emojis inside timed caption text so TTS and subtitle rendering stay clean.

### 3-Step Processing Pipeline (`scripts/build_reel.py`)
1. **`format_social`**: Converts `16:9` raw MP4 into `1080×1920` (`9:16`) using `style="blur_pad"`.
2. **`add_custom_captions`**: Burns timed TikTok-style captions (`style="tiktok"`, `position="bottom"`). `src/tools/captions.py` auto-detects Sinhala Unicode (`\u0D80`–`\u0DFF`) and selects `Nirmala UI` for proper ligature shaping.
3. **`add_voiceover_to_video`**:
   - **Recommended Engine (Gemini TTS)**: `provider="gemini"`, `voice="Puck"` (also available: `Kore`, `Charon`, `Fenrir`, `Aoede`, `Zephyr`), `style_prompt="Speak naturally, playfully, and energetically in spoken Sri Lankan Sinhala like a popular Sri Lankan gaming TikTok creator"`. Requires `GEMINI_API_KEY` in `d:\My Side Projects\video-editor\.env`.
   - **Free Fallback (Edge-TTS)**: `provider="edge"`, `voice="si-LK-SameeraNeural"` or `"si-LK-ThiliniNeural"`.
   - **Mastering & Volume Rule**: `enhance_voice=True` applies `highpass=f=80`, `acompressor`, and `loudnorm=I=-16:TP=-1.5:LRA=11` with `amix=...:normalize=0`. Always keep `voice_volume=1.0`, `keep_original_audio=True`, and `original_audio_volume=0.0` (when mixing over a silent base track) or `0.2` (when preserving quiet game audio). *(Never set `voice_volume=4.0` with `enhance_voice=True`, as that will clip.)*
   - **Runtime Note**: Sequential Gemini TTS generation for 5 clips takes ~2.5–4 minutes; use a generous `NotificationTimeoutSeconds` (e.g. `180`–`300`) when running via `run_command`.

### CLI Usage
```powershell
& "d:\My Side Projects\video-editor\.venv\Scripts\python.exe" `
  "D:\My Side Projects\GTA online\scripts\build_reel.py" `
  "D:\My Side Projects\GTA online\scripts\malibu_date_raw.mp4" `
  "D:\My Side Projects\GTA online\videos_to_upload_tik_tok\malibu_date_tiktok.mp4" `
  "D:\My Side Projects\GTA online\scripts\malibu_date_captions.json"
```
*(Optional 4th & 5th positional arguments override `[voice]` and `[provider]`.)*

After encoding succeeds, remove `D:\My Side Projects\GTA online\scripts\tmp_frames` to save disk space.

---

## 5. Stage 4 — Visual & Audio Verification Checklist

Before uploading, always verify both the picture and audio of the final `.mp4`:

1. **Visual Frame Inspection**:
   Extract 2 key frames (e.g., mid-scene `t=6s` and climax `t=18s`) and inspect them with `read_file`:
   ```powershell
   ffmpeg -y -ss 6 -i "<output.mp4>" -frames:v 1 "<artifacts>\check_1.jpg"
   ffmpeg -y -ss 18 -i "<output.mp4>" -frames:v 1 "<artifacts>\check_2.jpg"
   ```
   Confirm:
   - Single clean actors (no overlapping/duplicate club NPCs or doubled limbs).
   - No unintended weapons in hand during non-combat scenes.
   - Crisp `9:16` framing and properly shaped Sinhala captions.

2. **Full-Duration Audio Loudness Check**:
   Run FFmpeg `volumedetect` on **both** the entire file and the final 8-second tail:
   ```powershell
   ffmpeg -i "<output.mp4>" -af volumedetect -f null - 2>&1 | Select-String "mean_volume|max_volume"
   ffmpeg -ss 16 -i "<output.mp4>" -af volumedetect -f null - 2>&1 | Select-String "mean_volume|max_volume"
   ```
   Healthy targets with `enhance_voice=True`:
   - `mean_volume` around `-22 dB` to `-14 dB` on **both** full track and tail (proves no truncation after clip #0).
   - `max_volume` around `-5 dB` to `-1.5 dB` (no `0.0 dB` clipping and no `-91 dB` silence fallback).

---

## 6. Stage 5 — TikTok Studio Upload & Viral Sinhala Caption Formula

### Browser Upload Workflow
- **Use the Built-In `browser` Subagent, NOT Playwright Chrome Extension**: Chrome's debugger extension blocks `DOM.setFileInputFiles` with `Protocol error: Not allowed`.
- **Stage Before Every Subagent Turn**: Copy the `.mp4` into `<Artifact Directory>\browser_sandbox\uploads\<filename>` right before sending the subagent message (the `uploads/` folder is wiped automatically on subagent turn exit), and pass only the bare `<filename>`.
- **Prompt Approval**: Tell the user when triggering the upload so they can click **Approve** on the 60s file upload security prompt.
- **Clear Auto-Filled Filename**: TikTok Studio pre-fills the caption box with the `.mp4` filename (e.g. `malibu_date_tiktok`). Always instruct the subagent to clear it completely before typing the Sinhala caption.
- **Sound Rule**: Only add a TikTok Studio background track (mixed low at `-15 dB`) when the video does **not** already have a Sinhala voiceover.
- **Verify Before Reporting**: Inspect `BROWSER_HOST_FACTS` `latest_screenshot` via `read_file` to confirm whether the post is immediately **Everyone** or **Only me / Content under review**.

### Proven Sinhala Content & Caption Formula
- **Optimal Clip Length**: **24–55 seconds** with fast shot changes every 3–5 seconds drives stronger completion rates than `2:00+` clips.
- **0–4s Hook**: Tease the payoff immediately (*"අන්තිම වෙනකම් බලන්න..."* or *"අපේ GTA ගේම් එකේ මේ රහස් වැඩේ ඔයා දැනගෙන හිටියද?"*).
- **Spoken Sinhala Style**: Use natural everyday spoken Sinhala with minimal English and zero technical jargon for on-screen subtitles & voiceovers.
- **Post Description & Tags**: Mix natural Sinhala with familiar game terms + 2–3 emojis + an A-vs-B comment question + combined local & global hashtags:
  ```text
  #srilanka #sinhala #vibecoding #gta #gta6 #vicecity #threejs #javascript #gamedev #indiedev
  ```
