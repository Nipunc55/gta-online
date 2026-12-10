# Living City NPC & Pedestrian AI

## Overview
The pedestrian and NPC system simulates living civilians, hostile street gang members, and armed law enforcement officers. Each NPC is endowed with an autonomous goal-driven brain (`NPCBrain`) featuring individual personality traits, daily routines (commuting to work, window shopping, resting on park benches, social conversations), multi-block sidewalk pathfinding to Points of Interest (POIs), near-miss car evasion, weapon aim surrender reactions, and melee fist-brawling.

## Source Files
- Pedestrian AI & Lifecycle: [`src/entities/PedestrianSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js)
- Goal-Driven NPC Brain: [`src/entities/NPCBrain.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/NPCBrain.js)
- Humanoid Model & Animations: [`src/entities/HumanoidModel.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HumanoidModel.js) / [`HumanoidModelV2.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HumanoidModelV2.js)
- Sidewalk Grid, Pathfinding & POIs: [`src/world/CityLayout.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityLayout.js)
- Benches & Street Furniture: [`src/world/Props.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/Props.js)

---

## NPC Brain & Personality Archetypes

Every spawned NPC is assigned an `NPCBrain` with unique traits (`bravery`, `temper`, `sociability`, `speedMultiplier`) and a personal schedule driven by the 24-hour day/night cycle and weather:

| Archetype | Population % | Health | Armed | Weapon | Traits & Daily Routine |
|---|---|---|---|---|---|
| **Commuter** | ~30% of Civilians | 75 HP | No | None | Low bravery (0.15), low temper (0.2). Commutes to Downtown offices in the morning, grabs lunch/park rest at midday, heads home to Residential in the evening. Checks smartphone while waiting at curbs. |
| **Shopper / Tourist** | ~24% of Civilians | 75 HP | No | None | High sociability (0.7). Strolls between Midtown shops and Ammu-Nation, pauses for window shopping (8–15s), chats in pairs with nearby pedestrians. |
| **Park Jogger** | ~12% of Civilians | 85 HP | No | None | High fitness, runs at $3.4\text{ m/s}$ around park loops, stretches at corners, ignores rain shelter. |
| **Hothead Civilian** | ~12% of Civilians | 90 HP | No | Fists | High bravery (0.88), extreme temper (0.92). Will **fist-fight** the player (`BRAWL`) if bumped, nearly hit by a vehicle, assaulted, or aimed at with a gun. |
| **Beachgoer (Bikini Girl)** | ~10% (Vespucci Shore) | 75 HP | No | None | Female beachgoer in 2-piece bikini. Strolls along the sand and boardwalk, lounges reposing on beach towels under sun umbrellas (`sunbathing`). |
| **Nightwalker (Streetwalker)** | ~12% (Night 20:00–05:00) | 75 HP | No | None | Female in halter crop top, mini-skirt, hoop earrings, and thigh-high stiletto boots. Solicits slow cars in Midtown (`sassyIdle`, `waving`), offers passenger pickup ride with suspension rocking and 125 HP overheal for \$50. |
| **Gang Member** | ~20% (Story) / ~5% (MP) | 100 HP | Yes | Combat Pistol or Micro SMG | Red shirts, high bravery (0.92), high temper (0.85). Loiters on gang turf in groups, retaliates when provoked or when shots are fired nearby. |
| **Police Officer** | Spawned via Wanted System | 120 HP | Yes | Combat Pistol | Blue uniform + hat, dismounts cruisers, pursues player, coordinates squad spacing, dodges oncoming vehicles, shoots from tactical standoff. |

---

## Female NPCs & GTA Wardrobe System

Civilian NPCs feature a ~50/50 male/female procedural split with sculpted low-poly feminine anatomy, unique hairstyles, makeup, and GTA-style wardrobe options:

### 1. Sculpted Anatomy & Proportions
- **Torso & Silhouette**: Tapered ribcage ($0.28\text{m}$ shoulder width vs $0.34\text{m}$ for male), slender waist ($0.22\text{m}$), and sculpted bust geometry.
- **Hips & Legs**: Curvier hips ($0.32\text{m}$ width), contoured thighs, and slender calves.
- **Footwear**: Stiletto high heels on dresses and hooker boots, low-profile sneakers for daytime casual outfits.
- **Facial Features**: 3D sculpted nose, dark pupil eyes, eyebrows, prominent red/plum lipstick mesh ($z = -0.142$), and metallic hoop earrings ($0.08\text{m}$ torus).
- **Hairstyles (Modular Unobstructed Architecture)**:
  - All female hairstyles share `SharedGeoV2.femaleHairBase`, a clean skullcap whose front hairline terminates strictly at $y = 0.072$ (above the eyebrows), while sloping down at the back ($y = -0.073$) to cover the nape. This guarantees the forehead, eyes, nose, lips, and cheeks are 100% visible and unobstructed from every frontal camera angle.
  - **`hairLong` (Long Flowing Hair)**: Features `hairLongBack` cascading down the upper back ($z \ge +0.060$) plus two slender side locks (`hairSideLock`) at $x = \pm 0.136$ framing the cheeks and jawline without covering the center of the face ($x \in [-0.108, +0.108]$).
  - **`hairPonytail` (High Ponytail)**: Golden scrunchie ring at crown ($y = 0.175, z = 0.125$) with a swinging ponytail tail (`ponytailTail`) trailing behind the head ($z \ge 0.125$).
  - **`hairBob` (Chic Bob Cut)**: Curved nape shell (`hairBobBack`) and jawline framing side locks (`hairBobLock`) framing the cheekbones down to the jawline.
  - **`hairBun` (Twin High Buns)**: Twin topknot spheres (`hairBun`) at $x = \pm 0.105, y = 0.195, z = 0.025$.
- **Hair Color Palettes**:
  - `FEMALE_HAIR_COLORS`: Natural tones (platinum blonde, honey blonde, golden caramel, chestnut brown, dark chocolate, espresso black, auburn red, and mahogany).
  - `CLUB_HAIR_COLORS`: Vibrant salon dye (neon magenta, turquoise pop, electric purple, pastel rose pink) used for nightlife streetwalkers and rare stylish civilians.

### 2. GTA Wardrobe Presets
- **`sundress`**: Vibrant floral/pastel A-line dress with flared hem and low-cut neckline.
- **`crop_shorts`**: Casual summer crop top paired with denim short shorts.
- **`office_skirt`**: Professional collared blouse and dark pencil skirt with stiletto heels.
- **`bikini`**: 2-piece triangle bikini top and bottom in neon magenta, turquoise, citrus orange, or yellow.
- **`night_hooker`**: Revealing halter mini-top, tight micro-skirt, choker necklace, hoop earrings, and leather thigh-high stiletto boots.

---

## Vespucci Beach Bikini Girls

- **Location**: Eastern shoreline sand ($x \approx 416\text{–}432\text{m}$, $z \in [-340, 340]$).
- **Behaviors**:
  - **Boardwalk Strolling**: Sassy walk with female hip-sway animation.
  - **Towel Sunbathing**: Discovers unoccupied towel spots beneath beach umbrellas generated by `CityGenerator.getNearestFreeBeachSpot()`. Aligns naturally lengthwise along the $1.9\text{m}$ towel surface with zero clipping, choosing dynamically between two lifelike poses:
    1. **`SUPINE` (On Back)**: Reclining flat on back with torso breathing gently, one hand resting softly on midsection, the other beside the towel, and head turning lazily with the ocean breeze.
    2. **`PRONE` (On Stomach)**: Lying on stomach propped up on elbows, head lifted admiring the surf, and feet playfully kicking up alternately in the air.
  - **Seamless Recovery**: When the sunbathing timer expires or if the NPC is alarmed/attacked, she immediately transitions smoothly to standing upright and resumes walking.

---

## Nighttime Streetwalkers & Car Pickup Mechanic

During nighttime hours (20:00 to 05:00), ambient female pedestrians in the Midtown nightlife district can spawn or recycle as `nightwalker`:

1. **Street Solicitation**:
   - Stands on street curbs adopting a sassy hand-on-hip idle stance (`sassyIdle`).
   - When the player approaches slowly in a vehicle ($v_{\text{car}} < 8.5\text{ m/s}$, distance $< 15\text{m}$), she turns to face the vehicle and waves (`waving` animation).
2. **Car Interaction & Honk Invitation**:
   - The HUD prompts: `PRESS [E] TO HONK & PICK UP PASSENGER ($50)`.
   - When the player presses `[E]`, the vehicle horn sounds and the nightwalker walks over, opens the passenger door, and sits inside the vehicle (`IN_PLAYER_CAR` state).
3. **Suspension Rocking & Overheal**:
   - If the player parks or stops the car ($v_{\text{car}} < 0.9\text{ m/s}$), the vehicle suspension rocks rhythmically:
     $$\text{rot}_z = \sin(12.0 \cdot t) \times 0.055, \quad \text{rot}_x = \cos(8.5 \cdot t) \times 0.025$$
   - After 3.6 seconds:
     - Player wallet is charged **\$50**.
     - Audio pickup chime plays.
     - **Overheal Boost**: Player health is restored and boosted up to **125 HP** (exceeding standard 100 HP max cap).
     - HUD displays: `HEALTH RESTORED TO 125 HP! (-$50)`.
4. **Dismount**:
   - Passenger dismounts outside the right door onto the sidewalk curb, waves goodbye, and resumes walking.
   - If the car is damaged, destroyed, or exited by the player, passenger dismounts immediately.

---

## State Machine Architecture

Every NPC is governed by a finite state machine updated at 60 FPS (with brain decision evaluations throttled to 2–4 Hz for optimal performance):

```mermaid
stateDiagram-v2
    [*] --> WALK
    WALK --> WAIT_CROSS: Approaching red crosswalk
    WAIT_CROSS --> WALK: Signal turns green
    WALK --> PERFORM_GOAL: Arrived at POI / Bench / Social partner
    PERFORM_GOAL --> WALK: Activity timer expires / Interrupted
    WALK --> HANDS_UP: Player points firearm at cowardly civilian
    HANDS_UP --> FLEE: Hold-up timer expires (2.4s)
    WALK --> BRAWL: Hothead bumped, nearly run over, or provoked
    BRAWL --> WALK: Target lost / Out of combat timer
    WALK --> FLEE: Civilian hears gunfire / assaulted
    WALK --> COMBAT: Gang / Police provoked or hears gunfire
    FLEE --> WALK: Panic timer expires (8-13s)
    COMBAT --> WALK: Target lost / Out of combat timer
    WALK --> RAGDOLL: Struck by vehicle (>= 4.5 m/s)
    FLEE --> RAGDOLL: Struck by vehicle (>= 4.5 m/s)
    COMBAT --> RAGDOLL: Struck by vehicle (>= 4.5 m/s)
    PERFORM_GOAL --> RAGDOLL: Struck by vehicle (>= 4.5 m/s)
    RAGDOLL --> FLEE: Recovered from ground impact (if HP > 0)
    RAGDOLL --> DEAD: Lethal impact (HP <= 0)
    COMBAT --> DEAD: Health <= 0
    FLEE --> DEAD: Health <= 0
    BRAWL --> DEAD: Health <= 0
    DEAD --> [*]: 8s timer expires -> Recycled
```

### State Details

1. **`WALK` (Sidewalk Traversal & Path Following)**:
   - Evaluates multi-node routes from `layout.findSidewalkPath()` towards personal Points of Interest (`offices`, `shops`, `parks`, `homes`, `turf`).
   - If not actively pursuing a specific POI, navigates neighboring intersections avoiding immediate reversal.
   - Adjusts speed according to archetype: Commuter ($2.1\text{–}2.5\text{ m/s}$), Shopper ($1.7\text{–}2.0\text{ m/s}$), Jogger ($3.3\text{–}3.6\text{ m/s}$).
   - **Near-Miss Car Avoidance**: Detects oncoming vehicles within 8.5m traveling $>3.2\text{ m/s}$ on a collision course and sidesteps laterally away from impact trajectory.

2. **`WAIT_CROSS` (Signal Discipline)**:
   - Evaluated before stepping onto any roadway crosswalk segment.
   - Queries `layout.getLightState(crossAxis)`.
   - Pedestrians wait at the curb when the crossing light is red, occasionally checking their smartphone while waiting.

3. **`PERFORM_GOAL` (Contextual Micro-Behaviors)**:
   - **`SIT_BENCH`**: Locates an unoccupied park bench via `props.getNearestFreeBench()`, sits down with articulated leg/knee bend posture, and relaxes for 18–40 seconds.
   - **`WINDOW_SHOP`**: Faces storefront displays in Midtown, turning head to browse window items for 10–22 seconds.
   - **`CHECK_PHONE`**: Raises right arm and inspects smartphone with head tilted downward.
   - **`SOCIAL_CHAT`**: Pairs up with another nearby sociable pedestrian, facing each other with conversational arm gestures and head nods for 10–22 seconds.
   - **`TURF_LOITER`**: Gang members hang out in groups on outer district turf.
   - **`SEEK_SHELTER`**: When rain begins (`weather === 'RAIN'`), civilians seek cover near storefronts and awnings.

4. **`HANDS_UP` (Stick-Up Surrender Posture)**:
   - Triggered when the player aims a weapon at an unarmed civilian within 12m with direct line-of-sight.
   - The civilian freezes, raises both trembling hands in the air, and faces the player for 2.4–3.6s before panicking into `FLEE`.

5. **`BRAWL` (Hothead Melee Fist-Fighting)**:
   - Triggered when a hothead civilian is bumped, nearly run over by the player's car, attacked, or aimed at with a weapon.
   - Sprints aggressively towards the player and throws punches when within 1.45m (`punchTimer = 0.4`), dealing 5 HP damage per strike with impact spark FX.

6. **`FLEE` (Civilian Panic)**:
   - Triggered by `alertGunshot(origin, radius = 38m)` or direct injury.
   - Calculates repulsive vector away from danger and sprints at $5.2\text{ m/s}$.
   - Bounces off wall collisions to avoid getting cornered.

7. **`COMBAT` (Hostile Firefight)**:
   - Gang members and Police officers face the target:
     $$\theta_{\text{target}} = \text{atan2}(x_{\text{player}} - x_{\text{npc}}, z_{\text{player}} - z_{\text{npc}})$$
   - **Range > 22m**: Sprints toward player with weapon drawn while maintaining squad spread.
   - **Range 13.5m–22m**: Advances with tactical strafe while aiming weapon.
   - **Range 7.5m–13.5m**: Lateral tactical strafe along the firing line.
   - **Range < 7.5m (Police)**: Tactical backpedal to maintain standoff distance.
   - **Weapon Variety**: Gang members carry Combat Pistols or Micro SMGs with rapid burst-fire capability.
   - **Shooting**:
     - Line-of-sight checked with `colliders.hasLineOfSight()`.
     - Hit probability formula:
       $$P_{\text{hit}} = \text{clamp}(\text{baseAcc} - \text{dist} \times 0.012, 0.12, \text{maxAcc})$$
     - Inflicts damage to player or damages player vehicle.

8. **`RAGDOLL` (Vehicle Collision Mechanics)**:
   - Triggered when a vehicle strikes an NPC at $|v_{\text{car}}| \ge 4.5\text{ m/s}$.
   - Launches NPC into the air with velocity proportional to car momentum:
     $$v_x = \frac{\Delta x}{d} \times \min(0.85 \cdot |v_{\text{car}}|, 22), \quad v_y = 5.5 + \min(0.25 \cdot |v_{\text{car}}|, 6), \quad v_z = \frac{\Delta z}{d} \times \min(0.85 \cdot |v_{\text{car}}|, 22)$$
   - Spins on both X and Z axes ($7.0\text{ rad/s}$ and $5.0\text{ rad/s}$).
   - Inflicts $v_{\text{car}} \times 4.5$ direct impact damage to NPC health.
   - Friendly police cruisers nudge foot officers aside safely instead of crushing them.

9. **`DEAD` (Elimination & Economy)**:
   - Releases any reserved benches or social conversation pairs.
   - Spawns floating cash bundles proportional to NPC archetype (Commuters: \$70–\$140, Hotheads: \$50–\$90, Shoppers: \$45–\$90, Joggers: \$20–\$40, Gang: \$120).
   - Corpses are recycled after 8.0 seconds to preserve memory and frame rate.

---

## Implementation Status & Source Mapping

| Feature | In Design Spec | In Code (`src/`) | Status |
|---|---|---|---|
| **Goal-Driven NPC Brain** | Schedules, personality traits, utility goals | Implemented in [`src/entities/NPCBrain.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/NPCBrain.js) | ✅ Implemented |
| **Sidewalk Pathfinding & POIs** | 18x18 sidewalk BFS, district POI catalog | Implemented in [`CityLayout.js#L283-L380`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityLayout.js#L283-L380) | ✅ Implemented |
| **Bench Sitting & Social Poses** | Articulated sitting, phone check, talking | Implemented in [`HumanoidModelV2.js#L621-L750`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HumanoidModelV2.js#L621-L750) and [`Props.js#L148-L175`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/Props.js#L148-L175) | ✅ Implemented |
| **Melee Brawling & Intimidation** | Hothead fist-fights, gun aim surrender | Implemented in [`PedestrianSystem.js#L350-L425`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js#L350-L425) | ✅ Implemented |
| **Near-Miss Vehicle Dodge** | Universal pedestrian sidestep on oncoming cars | Implemented in [`PedestrianSystem.js#L280-L315`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js#L280-L315) | ✅ Implemented |
| **Gang Weapon Variety** | Combat Pistol and Micro SMG with burst fire | Implemented in [`PedestrianSystem.js#L72-L85`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js#L72-L85) and [`L490-L530`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js#L490-L530) | ✅ Implemented |
| **Police Tactical AI** | Spacing, backpedal, car dodging, cruiser safety | Implemented in [`PedestrianSystem.js#L425-L490`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js#L425-L490) | ✅ Implemented |
| **Car Hit Ragdoll Physics** | Impact fling at $\ge 4.5\text{ m/s}$ with tumbling | Implemented in [`PedestrianSystem.js#L270-L345`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js#L270-L345) | ✅ Implemented |
| **Archetype Cash Drops** | Persona-based drops ($20–\$140, Gang \$120) | Implemented in [`PedestrianSystem.js#L235-L250`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js#L235-L250) | ✅ Implemented |
| **Female Models & Wardrobes** | Sundress, crop shorts, office skirt, bikini, night hooker | Implemented in [`HumanoidModelV2.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HumanoidModelV2.js) | ✅ Implemented |
| **Vespucci Beach Bikini Girls** | Shoreline strollers & towel sunbathing under umbrellas | Implemented in [`PedestrianSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js) and [`CityGenerator.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/world/CityGenerator.js) | ✅ Implemented |
| **Nighttime Streetwalkers & Car Pickup** | Solicitation wave, honk pickup `[E]`, suspension rock, \$50 fee, 125 HP overheal | Implemented in [`PedestrianSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js) and [`main.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/main.js) | ✅ Implemented |
| **Character-to-Character Collisions** | Player-vs-NPC push-out, sidewalk NPC circle push-out, bump audio & hothead brawl trigger | Implemented in [`PedestrianSystem.js#L920-L1060`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js#L920-L1060) | ✅ Implemented |
| **Pedestrian Voice & Bump Reactions** | Authentic voice audio cuts (e.g. "Where the hell you going?!", "Watch the suit, man!", "Now you want a piece of me?!", "Get out of the way!"), zero-latency preloading, hidden subtitles, and Hothead brawl fight provocations | Implemented in [`PedestrianVoices.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianVoices.js) and [`PedestrianSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js) | ✅ Implemented |
| **Body Carry, Trunk Stowing & Evidence Disposal** | Extended 35s corpse persistence, `CARRIED` / `IN_TRUNK` states, physical `[G]` ragdoll throw, public carry witness/police alerts, ocean/pond & industrial evidence disposal | Implemented in [`PedestrianSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js) and [`main.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/main.js) | ✅ Implemented |
| **Nightlife Venues & Blender Kissing / Flirting System** | Malibu Nightclub (`[5,3]`), Vice Roxy Bar (`[3,5]`), Neon Palms Club; Blender `woman_lowpoly.glb` party & civilian women with palette tinting; paired `KissInitiator`/`KissReceiver`/`FlirtIdle`/`RejectSlap` clips; GTA `[E]` flirt -> `[Q]` ask kiss flow (100% tipsy club acceptance, low normal street acceptance + slap reaction), `'ROMANCE'` orbit camera, hearts & `+25 HP` | Implemented in [`RomanceSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/RomanceSystem.js), [`PedestrianSystem.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/PedestrianSystem.js), [`HumanoidModelGLB.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/entities/HumanoidModelGLB.js), [`CameraController.js`](file:///d:/My%20Side%20Projects/GTA%20online/src/core/CameraController.js) & [`build_humanoid_anims.py`](file:///d:/My%20Side%20Projects/GTA%20online/blender/scripts/build_humanoid_anims.py) | ✅ Implemented |
