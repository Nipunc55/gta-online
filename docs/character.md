# Character & Traversal System

## Overview
The Character and Player system handles the humanoid representation, camera-relative third-person movement, sprint stamina mechanics, jumping and gravity physics, vehicle entry/exit transitions, and player vitals (health, armor, cash, and death/respawn states).

## Source Files
- Implementation: [`src/entities/Player.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/Player.js)
- Version Switcher & Dispatcher: [`src/entities/HumanoidModel.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HumanoidModel.js) (`HUMANOID_VERSION = 2` default, `1` fallback)
- Upgraded Sculpted Low-Poly Rig (V2): [`src/entities/HumanoidModelV2.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HumanoidModelV2.js)
- Legacy Boxy Rig (V1): [`src/entities/HumanoidModelV1.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HumanoidModelV1.js)
- Controller & Inputs: [`src/core/InputManager.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/InputManager.js), [`src/core/CameraController.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/CameraController.js)

---

## Architecture & Rig Specifications

### 1. Humanoid Skeletal Hierarchy (V2 Sculpted Low-Poly)
Humanoids are procedural composite hierarchies (~580–720 triangles in V2) built with 8-sided lofted octagonal `BufferGeometry` primitives without external GLTF/FBX models. To revert to the legacy 9-cube rig (`V1`), set `HUMANOID_VERSION = 1` in [`src/entities/HumanoidModel.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HumanoidModel.js).
```
root (THREE.Group)
├── torso (Lofted V-taper Mesh, pivot at y = 1.12)
│   ├── collar, jacketShell / vest, innerShirtPanel
│   ├── hips (Lofted Pelvis Mesh, y = -0.31) -> belt, buckle, holster (police)
│   ├── neck (Mesh, y = 0.34)
│   ├── head (Sculpted Jaw/Cranium Mesh, y = 0.48)
│   │   ├── nose, leftEar, rightEar, leftEye, rightEye, leftBrow, rightBrow
│   │   ├── hairBack + hairCrop / hairSwept / hairAfro / policeCapCrown + visor
│   │   └── glassesGroup (dual-lens frame + temples, optional)
│   ├── leftArm (Group, shoulder pivot at x = -0.295, y = 0.21)
│   │   ├── leftSleeve + leftUpperArm
│   │   └── leftForearm (Group, elbow pivot at y = -0.26)
│   │       └── leftForearmMesh, watchBand, leftHand + leftThumb
│   └── rightArm (Group, shoulder pivot at x = 0.295, y = 0.21)
│       ├── rightSleeve + rightUpperArm
│       └── rightForearm (Group, elbow pivot at y = -0.26)
│           ├── rightForearmMesh, rightHand + rightThumb
│           └── weaponSocket (Group, position [0, -0.24, -0.055])
├── leftLeg (Group, hip pivot at x = -0.115, y = 0.76)
│   ├── leftThigh
│   └── leftShin (Group, knee pivot at y = -0.34) -> leftCalf, leftShoe, leftSole
└── rightLeg (Group, hip pivot at x = 0.115, y = 0.76)
    ├── rightThigh
    └── rightShin (Group, knee pivot at y = -0.34) -> rightCalf, rightShoe, rightSole
```

### 2. Forward Axis & Rotation Convention
- **Coordinate System**: Three.js standard (Right-handed, Y-up).
- **Forward Heading**: World `-Z` axis when `rotationY = 0`.
- **Direction vector conversion**:
  $$\text{fwdX} = -\sin(\text{rotationY}), \quad \text{fwdZ} = -\cos(\text{rotationY})$$
- **Yaw calculation from movement vector $(dx, dz)$**:
  $$\text{yaw} = \text{atan2}(-dx, -dz)$$

---

## Movement & Physics

### Speed Configurations
| State | Speed ($m/s$) | Conditions |
|---|---|---|
| **Walk** | 4.8 | Standard WASD keys active |
| **Sprint** | 8.8 | `Shift` held + moving + stamina > 4 + not aiming |
| **Combat ADS Strafe** | 3.2 | Right mouse button held / firing |
| **Jump Velocity** | 7.4 ($m/s$) | `Space` pressed while grounded |
| **Gravity** | -22.0 ($m/s^2$) | Constantly applied while airborne |

### Stamina Mechanics
- While sprinting: Depletes at $14.0\text{ units}/s$.
- While walking/idle: Regenerates at $18.0\text{ units}/s$ up to max (100).
- Minimum stamina threshold to trigger sprint: 4 units.

### Ground & Curb Step-Up
1. Ground surface elevation is sampled from the spatial grid via `layout.getGroundHeight(x, z)`.
2. Roads rest at $y = 0.0$; sidewalks and city blocks elevate to $y = 0.15$ (`CURB_H`).
3. If the vertical distance from ground level to player feet is $\le 0.25m$ while falling or moving, the player steps up onto the curb without tripping or getting caught in seams.

### Wall & Character Collisions
- **Static World Obstacles**: Horizontal sliding resolution against buildings, props, and walls uses the spatial hash system:
```javascript
this.colliders.resolveCircle(this.position, this.radius, 1.8);
```
Radius is $0.42m$, cylinder height is $1.8m$.
- **Dynamic Character-to-Character Collisions**:
  Resolved via `PedestrianSystem.resolveCharacterCollisions()`. When the player walks or sprints into pedestrians (radius $0.42m + 0.38m \approx 0.80m$), both characters are physically pushed apart along the contact normal with mass and sprint weighting. Shoving or sprinting into Hothead civilians enrages them into melee brawling (`BRAWL`), and moving into seated or sunbathing NPCs stops the player without displacing the seated actor.
- **Dynamic Player-to-Vehicle Collisions**:
  Resolved every frame via `Player.resolveVehicleCollisions(allCars, audio)` using a 2D oriented bounding box (OBB) test in each vehicle's local XZ frame (`halfW × halfL`) with vertical roof/altitude clearance. Prevents walking through parked or moving vehicles, enables smooth tangential sliding along doors/bumpers, applies knockback + knockdown when struck by fast-moving vehicles, and re-resolves static wall colliders so cars cannot push the player into buildings.

---

## Combat & Aiming States

- **Normal Exploration**: Character orientation smoothly yaws toward the movement vector using shortest-path interpolation:
  $$\Delta\theta = \text{wrapAngle}(\theta_{\text{target}} - \theta_{\text{current}})$$
- **Aim Down Sights (ADS)**:
  - Triggered by `Mouse Button 2` (Right Click).
  - Character immediately locks `rotationY` to match `cameraController.yaw`.
  - Right arm raises to $90^\circ$ ($+\pi/2$ around local X) minus `cameraPitch`.
  - Camera shifts into right-shoulder framing with field-of-view tightening from $65^\circ$ down to $48^\circ$.

---

## Vitals, Economy & Respawn Loop

1. **Health & Armor**:
   - Max Health: 100, Max Armor: 100.
   - Incoming damage absorbs 70% from Armor first; remainder hits Health.
   - When damaged, `hurtFlash` sets screen vignette intensity and `cameraController.addShake(0.22)` triggers trauma.
2. **Death / "WASTED" State**:
   - When Health reaches 0, `isAlive = false`.
   - Character drops into ragdoll prone orientation (`mesh.rotation.x = -Math.PI / 2`).
   - If in vehicle, player is evicted immediately.
   - Triggers `player:wasted` event on `EventBus`.
   - After a 3-second death screen, player respawns at Pillbox Hill Medical Center ($x = 9.5, z = 20$) with 100 Health, 50 Armor, and cleared wanted level.
3. **Cash / Wallet**:
   - Starting balance: \$2,500.
   - Updated dynamically when picking up dropped cash bundles from dead NPCs.

---

## Implementation Status & Diff vs Code

| Feature | In Design Spec | In Code (`src/`) | Status |
|---|---|---|---|
| **Humanoid Procedural Rig** | Articulated limb groups without external GLTF | Implemented in [`HumanoidModel.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HumanoidModel.js) | ✅ Implemented |
| **Walk, Sprint & ADS Speeds** | Walk (4.8 m/s), Sprint (8.8 m/s), ADS (3.2 m/s) | Implemented in [`Player.js#L19-L23`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/Player.js#L19-L23) | ✅ Implemented |
| **Stamina Depletion & Regen** | -14/s sprint, +18/s regen | Implemented in [`Player.js#L160-L175`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/Player.js#L160-L175) | ✅ Implemented |
| **Curb Step-Up (0.25m)** | Smooth elevation change without collision snags | Implemented in [`Player.js#L210-L222`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/Player.js#L210-L222) | ✅ Implemented |
| **Vitals & Hospital Respawn** | 100 HP, 100 Armor, 3s death delay, respawn at Pillbox | Implemented in [`Player.js#L92-L107`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/Player.js#L92-L107) | ✅ Implemented |
| **Vehicle Enter / Exit Door Transition** | Eviction to left door position | Implemented in [`Player.js#L119-L140`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/Player.js#L119-L140) | ✅ Implemented |
| **Body Shoulder Carry & Physical Throw** | `[E]` pick up dead NPC onto shoulder, `[G]` ragdoll toss, adjusted carry walk/sprint/jump speeds & GLB/V2 upper-body carry pose | Implemented in [`Player.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/Player.js), [`HumanoidModelGLB.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HumanoidModelGLB.js), [`HumanoidModelV2.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HumanoidModelV2.js) | ✅ Implemented |
| **Swimming & Water Physics** | Water buoyancy when walking into ocean | Player continues walking under water | ❌ Not implemented |
| **Mantle & Vaulting** | Climbing over low obstacles and walls | Only vertical jump is supported | ❌ Not implemented |
| **Crouch / Stealth Stance** | Sneak movement reducing visibility | Stances limited to upright and ADS | ❌ Not implemented |

---

## TODO Items

- [ ] **Swimming & Ocean Buoyancy**: Implement swimming stroke animation and surface floating physics when entering ocean water ($y < 0$ or distance $> 410\text{m}$).
- [ ] **Obstacle Mantling / Vaulting**: Add parkour vault animation when pressing `[Space]` against low walls ($\le 1.2\text{m}$).
- [ ] **Crouch & Sneak Stance**: Add `[C]` or `[Ctrl]` crouch toggle that reduces player height to $1.1\text{m}$, halves footstep noise, and tightens weapon spread.
- [ ] **Player Customization**: Allow changing shirt, pants, hair colors, and accessories from a character selection menu.
- [ ] **Parachute Traversal**: Implement deployable parachute when falling from skyscraper rooftops ($y > 40\text{m}$).
