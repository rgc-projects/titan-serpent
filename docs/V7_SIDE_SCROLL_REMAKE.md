# TITAN SERPENT V7 — Architecture & Art Direction
### 《泰坦巨蟒：拆城狂潮》 · Route A · 2.5D Oblique Rampage

**Design target:** A spectacular, continuously scrolling mechanical-serpent destruction game where the player assembles weapons, commands devastating aerial dives, and watches an entire city collapse beneath an enormous articulated war machine.

We can retain the requested autonomous movement, modular weapon mechanics, tactical dragging, and broadcast spectacle. The V7 visual identity, mechanical designs, presenters, and broadcast branding will be original to *Titan Serpent* rather than reproducing another game's protected characters and assets.

I've inspected the existing project, including its core systems, renderers, save migration, platform shells, game-kit configuration, tests, and audio inventory.

| Technical contract | V7 specification |
|---|---|
| Reference resolution | 1280 × 720 |
| Rendering | Canvas 2D, procedural vector artwork |
| Simulation | Fixed 60 Hz |
| Camera | Continuous horizontal tracking |
| Projection | Side elevation with 45° oblique ground projection |
| Target frame rate | 60 FPS, graceful 30 FPS fallback |
| Distribution budget | < 2,500,000 bytes per platform |
| Gameplay dependencies | `@rgc/game-kit` |
| Save compatibility | Existing `GameSaveV1` |
| Maximum file length | 499 lines |
| Forbidden | `shadowBlur`, mixed-perspective sprites, DOM in core |

All gameplay values below are proposed V7 implementation defaults. They will need playtesting.

---

# 1. World coordinates and camera

## 1.1 World composition

The defining change is that **the city becomes a continuous vertical cross-section of a living metropolis**.

```text
1280 × 720
┌────────────────────────────────────────────────────────────────┐
│ LIVE   ¥38,500,000        DISTRICT 01  ███████░░░        PAUSE │ 0
│          ☁                     ☀               ✈              │
│    ☁            Distant bridge       ╱╲            ☁          │ 120
│                                ┌──────┐                       │
│      🚁              ┌────┐    │ ▥  ▥ │     ┌──────┐          │ 200
│                      │ ▥▥ │    │ ▥  ▥ │     │ ▥  ▥ │          │
│        ◉─◉─◉         │ ▥▥ │    │ ▥  ▥ │     │ ▥  ▥ │          │ 300
│              ╲       │ ▥▥ │    │ ▥  ▥ │     │ ▥  ▥ │          │
│               ◉══▶   │ ▥▥ │    │ ▥  ▥ │     │ ▥  ▥ │          │ 420
│════════════════════════════════════════════════════════════════│
│     ╲       ╲       TANK       ╲          MISSILE TRUCK         │ 500
│ ─ ─ ─╲─ ─ ─ ─╲─ ─ ─ ─ ─ ─ ─ ─ ─╲─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─  │
│         ╲       ╲          CAR     ╲         BOSS MECH         │ 620
│ BREAKING NEWS     [ RED ] [ YELLOW ] [ BLUE ]       [BOOST]   │
└────────────────────────────────────────────────────────────────┘ 720
```

### World bands

| World Y | Purpose |
|---|---|
| 0–80 | Sky and HUD breathing room |
| 80–180 | High-altitude flight, jets, incoming drops |
| 180–320 | Main aerial combat corridor |
| 320–420 | Rooftops, low swoops, building penetration |
| 420–456 | Building foundations and far sidewalk |
| 456–504 | Rear traffic lane |
| 504–552 | Middle traffic lane |
| 552–600 | Foreground combat lane |
| 600–620 | Near curb |
| 620–720 | Foreground decoration and HUD |

Head movement limits are `Y = 96..586`.

Remove the existing `2400 × 2400` world boundary and `CITY_BOUNDS` assumptions entirely.

## 1.2 Projection

Use a continuous side-elevation combat plane, with an additional depth coordinate for ground entities.

```ts
interface WorldPoint {
  x: number;
  y: number;
}

interface GroundPoint {
  x: number;
  depth: number;
  altitude: number;
}
```

```ts
function projectGround(p: GroundPoint): WorldPoint {
  return {
    x: p.x + (p.depth - 520),
    y: p.depth - p.altitude,
  };
}
```

The equal horizontal and vertical depth displacement produces a 45° receding street.

Building fronts remain vertical rectangles. Roofs and side walls receive the oblique displacement.

**Important:** Never apply an isometric transform to the complete Canvas. That would distort the serpent, buildings, weapons, and interface.

Ground lane centers are `480`, `528`, and `576`.

Use projected positions for combat collision and pointer targeting. Preserve physical ground depth for painting order.

## 1.3 Camera

| Parameter | Value |
|---|---:|
| Default forward speed | 210 px/s |
| Dive speed | 390 px/s |
| Boost speed | 357 px/s |
| Minimum forward speed | 135 px/s |
| Head screen anchor | 35% of viewport width |
| Camera smoothing | 0.14 s |
| Maximum vertical tracking | ±24 px |
| Maximum impact shake | 12 px |
| Streaming chunk width | 1024 px |

```ts
const desiredX = head.x - viewport.width * 0.35;

camera.x +=
  (desiredX - camera.x) *
  (1 - Math.exp(-dt / 0.14));

camera.y = clamp((head.y - 330) * 0.08, -24, 24);
```

Camera shake is a presentation offset, excluded from simulation positions and parallax calculations. Input unprojection must account for the displayed offset.

Generate scenery one viewport ahead and retain at least 1,600 px behind the head for the articulated tail. Seed each chunk independently.

## 1.4 Responsive layout

| Mode | Logical playfield |
|---|---|
| 16:9 landscape | 1280 × 720 |
| Ultrawide landscape | Up to 1600 × 720 |
| Narrow landscape | Minimum 960 × 720, fitted uniformly |
| Portrait | 840 × 720 combat band, vertically centered within expanded Canvas |

Portrait uses the additional vertical space for an extended sky, broadcast panel, enlarged reserve tray, and controls. Keep the street and playable altitude range fully visible.

Provide a compact chain-management strip in portrait for tail segments outside the viewport.

Cap device pixel ratio at `2`, with a maximum backing-store area of `3.2 million pixels`.

---

# 2. Autonomous serpent movement

## 2.1 Movement state machine

```text
CRUISE → ACQUIRE → WINDUP → DIVE → BREAKTHROUGH → RECOVER
   ↑                                                  │
   └──────────────────────────────────────────────────┘
```

Manual steering and explicit target orders can override cruise and acquisition.

| State | Behavior | Duration |
|---|---|---:|
| Cruise | Continuous sinusoidal slither | 2.4–4.2 s |
| Acquire | Select vulnerable structure or enemy | 0.12 s |
| Windup | Raise head, open jaw, charge thrusters | 0.24 s |
| Dive | Accelerate toward predicted impact | 0.45–0.95 s |
| Breakthrough | Penetrate facade and nearby floors | 0.32 s |
| Recover | Climb back into aerial corridor | 0.75 s |

### Cruise path

```ts
const targetY =
  284 +
  Math.sin(t * 1.42) * 112 +
  Math.sin(t * 3.18 + 0.8) * 31;
```

Use a critically damped vertical controller.

```ts
const ay = 64 * (targetY - head.y) - 16 * head.vy;

head.vy = clamp(head.vy + ay * dt, -390, 390);
head.y = clamp(head.y + head.vy * dt, 96, 586);
head.x += forwardSpeed * dt;
```

Calculate the visual head angle from the actual velocity and clamp it to `−62°..68°`.

During dives, use a cubic Bézier trajectory terminating inside the selected floor. Predict moving targets using their current velocity. Maintain positive horizontal progression throughout.

## 2.2 Original signature mechanic — Structural Break

Every fourth building contains a visibly striped structural transfer floor.

A successful dive through that floor causes:

- Immediate destruction of the struck floor.
- A `0.18 s` delay before unsupported upper floors begin collapsing.
- Additional `65` damage within a `108 px` debris radius.
- A `1.5×` score multiplier for the resulting destruction.

This gives players a reason to redirect the autonomous serpent and makes the vertical building architecture matter mechanically.

## 2.3 Target selection and controls

| Input | Result |
|---|---|
| Tap building floor | Order a dive through that floor |
| Tap enemy | Focus offensive weapons for 3.5 s |
| Tap boss component | Focus component and request an intercept |
| Drag empty space in manual mode | Steer head vertically |
| Drag Powercore | Enter tactical manipulation |
| Tap Boost | 1.7× speed for 2.2 s, 10 s cooldown |

Automatic target acquisition evaluates candidates `160–650 px` ahead.

```ts
score =
  structuralWeakness * 140 +
  expectedDestruction * 80 +
  enemyThreat * 55 +
  targetPriority * 100 -
  horizontalDistance * 0.16 -
  verticalDistance * 0.09;
```

Resolve ties by ascending entity ID.

Explicit orders take priority for `3.5 s`. A target that moves behind the head, dies, or becomes unreachable releases the order immediately.

Manual mode preserves forward motion. Releasing the steering gesture returns the head to gentle cruise after `0.45 s`.

## 2.4 Articulated tail physics

Use **distance-sampled path history** instead of independent spring-following segments.

| Property | Value |
|---|---:|
| Head dimensions | 124 × 80 |
| Head collision radius | 34 |
| Standard segment | 68 × 54 |
| Lv.2 segment | 82 × 66 |
| Lv.3 segment | 98 × 78 |
| Joint gap | 6 px |
| Path sampling interval | 4 px |
| Historical trail length | 2048 px |
| Maximum equipped segments | 16 |

Each history point stores cumulative traveled distance.

```ts
spacing =
  previous.bodyWidth * 0.5 +
  current.bodyWidth * 0.5 +
  6;
```

Sample each segment's center at its accumulated spacing behind the head. Derive orientation from neighboring path samples.

Interpolate spacing changes over `0.18 s` following insertion, destruction, or merging.

The result should resemble a heavy articulated train flowing through the exact dive path, with visible mechanical couplings between armor shells.

---

# 3. Four-layer commercial comic world

## 3.1 Art bible

Every object uses the same lighting and line-art rules.

| Element | Specification |
|---|---|
| Universal ink | `#17253A` |
| Main silhouette | 4 px |
| Secondary silhouette | 2.5 px |
| Internal detail | 1.5 px |
| Small distant detail | 1 px |
| Light direction | Upper-left |
| Highlight | `#FFF4CF` |
| Mechanical steel | `#A8BCCF` |
| Deep steel | `#465D78` |
| Contact shadow | `rgba(23,37,58,0.24)` |
| Explosion white core | `#FFF9D8` |
| Digital glow | `#70F6FF` |

Use three discrete tones per material, with sharp-edged highlights and limited specular streaks.

All glow effects use nested geometry, translucent strokes, or cached radial gradients. No `shadowBlur`.

Remove the existing top-down sprite dependency from production rendering. Keep the Kenney audio.

## 3.2 Layer stack

| Layer | Scroll ratio | Content |
|---|---:|---|
| L0 | 0.12× | Sky, clouds, celestial body, landmarks |
| L1 | 0.42× | Secondary skyline, elevated highway |
| L2 | 1.00× | Avenue, buildings, vehicles, destructible geometry |
| L3 | 1.00× | Serpent, military, boss, projectiles, effects |

```ts
screenX = objectX - cameraX * parallaxRatio;
```

L2 and L3 share a depth-sorted render queue for overlapping world objects.

Render order:

1. Sky and horizon.
2. Midground skyline.
3. Road and pavement.
4. Ground shadows.
5. Depth-sorted buildings, vehicles, and ground enemies.
6. Airborne enemies and serpent.
7. Projectiles, foreground debris, explosions.
8. Targeting indicators and Powercores.
9. Broadcast and HUD.

Split serpent drawing by segment where necessary to preserve correct foreground and background overlaps.

## 3.3 Theme palettes

Preserve the existing theme IDs and economy.

| Color | 阳光大都会 | 赛博霓虹城 | 昭和特摄湾 |
|---|---|---|---|
| ID | `industrial` | `cyber` | `tokusatsu` |
| Sky top | `#239FF2` | `#465BE4` | `#4AB9E9` |
| Sky horizon | `#BDEBFF` | `#69E7F6` | `#FFE2A0` |
| Horizon accent | `#FFF3C2` | `#FF89BD` | `#FFAE61` |
| Distant silhouette | `#78BBD8` | `#667CD1` | `#86B7C1` |
| Middle skyline | `#6795B4` | `#525DA2` | `#718FA0` |
| Facade highlight | `#F3F7FC` | `#D4E6F7` | `#FFF0CF` |
| Facade base | `#B9CCDC` | `#9AB9D9` | `#D1C29F` |
| Side face | `#819BB7` | `#657EBB` | `#A69674` |
| Glass | `#54C5F1` | `#45E6FF` | `#FFD166` |
| Asphalt | `#546170` | `#3D4F69` | `#696861` |

### L0 — Landmark composition

**Industrial**

- Sun at `(952, 116)`, radius `54`.
- Suspension bridge with vermilion towers `#E5583F`.
- Bridge deck at `Y=328`, tower tops at `Y=162`.
- White cartoon clouds drifting independently at `6–14 px/s`.

**Cyber**

- Cyan sunset disc with horizontal magenta bands.
- Holographic towers rising to `Y=104`.
- Elevated neon monorail at `Y=270`.
- Train crossing every `12–18 s`.
- Preserve bright readable surfaces even in twilight.

**Tokusatsu**

- Snow-capped mountain summit at `Y=92`.
- Orange-red lattice observation tower.
- Bay water between `Y=334..406`.
- Retro steel arch bridge and small fishing vessels.

Repeat landmark compositions every `6400 world px` in their own layer coordinates. Use deterministic variations to avoid visible seams.

### L1 — Middle skyline

- Building widths `54–156 px`.
- Building heights `100–280 px`.
- Highway deck `Y=354..376`.
- Arch spacing `176 px`.
- Windows in simplified groups of three or four.
- Lower contrast through translucent atmospheric tinting.

---

# 4. True multi-story destructible buildings

This is the most important environmental system in V7.

## 4.1 Geometry

| Property | Value |
|---|---:|
| Floors | 3–7 |
| Floor height | 48 px |
| Facade width | 112, 144, 176, 208 px |
| Foundation | Y=448 |
| Side extrusion | −26 px X, −26 px Y |
| Roof parapet | 8 px |
| Building separation | 28–72 px |
| Street block interval | 768–1024 px |
| Window cell | 22 × 25 px |
| Window spacing | 7 px |

A seven-story building reaches `Y=112` before roof extrusion.

```text
              WATER TOWER
                  ╥
          ╱──────────────╱│
         ╱    HELIPAD   ╱ │
        ┌──────────────┐  │
        │ ▣  ▣  ▣  ▣  │  │
        ├──────────────┤  │
        │ ▣  ▣  ▣  ▣  │  │
        ├──────────────┤  │
        │ ▣  ▣  ▣  ▣  │  │
        ├──────────────┤  │
        │ ▣  ▣  ▣  ▣  │  │
        └──────────────┘╱
```

Generate alternate side faces by changing the sign of the horizontal extrusion. Maintain a consistent light direction regardless of which side is visible.

### Core representation

```ts
interface BuildingFloor {
  id: number;
  hp: number;
  maxHp: number;
  destroyedWindows: number;
  structural: boolean;
  state: 'intact' | 'cracked' | 'falling' | 'gone';
  fallDelay: number;
  offsetY: number;
  velocityY: number;
}

interface Building {
  id: number;
  chunkId: number;
  x: number;
  baseY: number;
  width: number;
  floorHeight: number;
  floors: BuildingFloor[];
  roofProp: RoofProp;
  kind: BuildingKind;
  seed: number;
  bounty: number;
  rewarded: boolean;
}
```

Floor index `0` is the ground floor. Use a compact window damage bitmask.

## 4.2 Destruction rules

| Building type | Floor HP | Base bounty | District progress |
|---|---:|---:|---:|
| Tower | 36 | 34 | 3.2 |
| Factory | 46 | 46 | 4.2 |
| Command center | 58 | 78 | 5.5 |
| Reactor | 64 | 68 | 6.5 |

Multiply HP by `1 + 0.18 × (district − 1)`.

| Remaining HP | Visual state |
|---|---|
| 100–71% | Clean facade |
| 70–41% | Shattered windows and stress lines |
| 40–1% | Exposed girders, smoke, hanging panels |
| 0% | Structural collapse |

### Impact model

- Normal ram deals `48` damage.
- Dive ram deals `145` damage with `76 px` impact radius.
- Boosted dive deals `210` damage.
- Adjacent floors receive `45%` splash.
- Per-head, per-floor collision cooldown is `0.32 s`.
- Use swept-circle versus expanded AABB collision to prevent penetration misses.

### Collapse timeline

| Time | Event |
|---|---|
| 0 ms | Impact flash, glass breaks |
| 45 ms | First colored fireball |
| 90 ms | Girders tear, concrete ejects |
| 180 ms | Unsupported floors begin falling |
| Every 75 ms | Next floor starts collapsing |
| 650–1100 ms | Rubble settles |
| 1.1–3.0 s | Smoke dissipates |

Falling floors use gravity `1450 px/s²`. Resolve falling against the next surviving support. A collapsing upper floor inflicts `55` impact damage on its landing surface.

Credit destruction and building bounty once when the last supported floor is lost. Individual floor damage may produce feedback and score popups without duplicating the building reward.

## 4.3 Explosions

Construct explosions from overlapping irregular circular lobes.

| Ring | Color | Radius |
|---|---|---:|
| Ink silhouette | `#17253A` | 72 |
| Outer flame | `#EF4935` | 68 |
| Hot flame | `#FF882B` | 52 |
| Inner flame | `#FFD84C` | 37 |
| White center | `#FFF9D8` | 21 |

Each major building collapse emits up to:

- 12 concrete chunks.
- 16 glass shards.
- 6 flame lobes.
- 5 smoke puffs.
- 1 expanding shockwave.

Use preallocated particle pools and a deterministic visual seed derived from the event ID.

---

# 5. Military defense and boss encounters

## 5.1 Military units

Every unit has a separate silhouette and articulated moving parts.

| Unit | Size | HP | Movement | Attack interval |
|---|---|---:|---|---:|
| Tank | 92 × 48 | 72 | −48 px/s | 2.2 s |
| Missile truck | 116 × 54 | 96 | −66 px/s | 3.6 s |
| Bunker turret | 78 × 64 | 115 | Stationary | 1.8 s |
| Attack helicopter | 116 × 68 | 65 | Hover ±85 px | 1.65 s |
| Fighter jet | 138 × 48 | 48 | −520 px/s | One strafing pass |

Ground velocities are world-relative.

- Tanks have moving treads, independent turret aim, and 7 px barrel recoil.
- Missile trucks raise their launcher through `42°`.
- Bunker doors open `0.32 s` before firing.
- Helicopters use a blurred rotor ellipse constructed with translucent polygons.
- Jets telegraph their attack corridor for `0.8 s`.

Traffic cars occupy separate ground lanes and accelerate away from approaching impacts.

## 5.2 Wave director

| District destruction | Wave composition |
|---|---|
| 0–20% | Tanks and introductory turrets |
| 20–40% | Helicopters and missile trucks |
| 40–65% | Mixed formations and airstrikes |
| 65–85% | Fighter passes and armored convoy |
| 85–100% | Defensive barrage |
| 100% | Boss deployment |

Start a formation every `4.6 s`, decreasing to `2.6 s` in later districts.

Cap simultaneous non-boss enemies at `18`.

## 5.3 Multipart bosses

Use an original defense commander, **岳峥将军**, with a square steel jaw guard, asymmetrical command visor, and oversized signal-coil epaulettes.

| Boss | Size | District 1-equivalent HP |
|---|---|---:|
| 铁幕步行堡垒 | 304 × 268 | 1,600 |
| 赤轨装甲战列车 | 426 × 174 | 2,000 |
| 黑曜空陆要塞 | 338 × 298 | 2,400 |

Cycle through bosses by district.

```ts
bossHp = baseHp * (1 + 0.28 * (district - 1));
```

Bosses match the scrolling world and occupy the right side of the combat view. Maintain an engagement distance of `340–540 px`, adapted to viewport width.

The boss should temporarily expose itself during attacks so the serpent can intercept it.

| Component | HP share | Destruction effect |
|---|---:|---|
| Missile rack | 20% | Removes missile salvos |
| Cannon assembly | 20% | Disables heavy shells |
| Armor plate | 25% | Exposes reactor |
| Central reactor | 35% | Defeats boss |

At 60% remaining health, introduce sweeping attacks. At 30%, start an enraged phase with shortened attack cooldowns.

Boss defeat triggers `0.22 s` hitstop and a staged `2.4 s` cascade of explosions.

---

# 6. Serpent mechanical art direction

## 6.1 Head — Titan Breacher

The head is the game's most important recognizable silhouette.

Design it around a **wedge-shaped industrial demolition jaw**, offset energy visor, segmented hydraulic cheek plates, and twin dorsal exhaust turbines.

| Component | Construction |
|---|---|
| Main hull | 124 × 80, eight-point beveled polygon |
| Jaw | 78 × 27, rotates around rear hinge |
| Visor | 52 × 12, forward-slanting cyan lens |
| Collar | Three overlapping steel rings |
| Dorsal exhausts | Two 32 × 16 turbine housings |
| Teeth | Four triangular tungsten demolition teeth |
| Hydraulic piston | Animated shaft connecting jaw and cheek |
| Impact plate | 12 px reinforced nose cap |

### Head palette

| Material | Color |
|---|---|
| Deep armor | `#842C43` |
| Main armor | `#DD4051` |
| Sunlit armor | `#FF7A61` |
| Hazard gold | `#FFC342` |
| Jaw steel | `#AFC3D6` |
| Visor | `#58F6FF` |
| Visor center | `#E5FFFF` |

### Animation

| State | Jaw angle |
|---|---:|
| Idle | 3–7° |
| Diving | 18° |
| Roaring | 34° |
| Breathing | 29° |
| Impact bite | 0° over 55 ms |

Head breath fires automatically every `3.8 s` against frontal targets.

- Charge `0.28 s`.
- Active duration `0.74 s`.
- Range `230 px`.
- Half-angle `19°`.
- Damage `84 DPS`.

Render it using three tapered animated flame ribbons and small detached embers.

## 6.2 Six Powercore roles

All segments share a mechanical chassis, recessed circular energy cell, overlapping armor plates, bolt details, and universal ink outlines.

Their upper assemblies must be identifiable in silhouette alone.

| Color | Role | Distinct silhouette | Main color |
|---|---|---|---|
| 🔴 Red | Heavy artillery | Sloped missile battery and recoil cradle | `#EB454B` |
| 🟡 Yellow | Rotary Gatling | Dual rotating barrel clusters | `#FFD039` |
| 🔵 Blue | Tesla shield | Tall split-fork coil with floating rings | `#388CF5` |
| 🟠 Orange | Napalm | Pressurized twin tanks and tapered nozzle | `#FF812D` |
| 🟢 Green | Nano repair | Medical capsule and orbiting drones | `#35CB7E` |
| 🟣 Purple | Prism laser | Twin rails around rotating diamond crystal | `#A764F5` |

**Blue and green are dedicated support modules. Neither has a gun.**

### Combat balance

| Core | Lv.1 output | Cooldown | Range |
|---|---|---:|---:|
| Red | 48 damage, 68 px splash | 1.15 s | 590 |
| Yellow | 6 damage per bullet | 0.105 s | 470 |
| Blue | 34 shield HP to nearby segments | 3.2 s | 165 |
| Orange | 56 DPS plus 12 burn DPS for 2 s | 1.8 s | 190 |
| Green | Heal 12 HP on two damaged modules | 1.4 s | 195 |
| Purple | 72 damage, pierces 6 targets | 1.65 s | 650 |

Blue shields last `2.6 s` and refresh to the larger remaining shield value. Green prioritizes the lowest health percentage, including the head.

### Tier amplification

| Property | Lv.1 | Lv.2 | Lv.3 |
|---|---:|---:|---:|
| Damage/support multiplier | 1.0× | 1.8× | 3.2× |
| Cooldown multiplier | 1.0× | 0.90× | 0.80× |
| Base HP | 80 | 108 | 136 |
| Width | 68 | 82 | 98 |
| Armor fins | 1 | 2 | 3 |

Lv.2 and Lv.3 change the actual geometry. Add missile tubes, barrel clusters, shield rings, repair drones, or prism elements according to role.

---

# 7. Powercore gameplay loop

## 7.1 Supply

Start each run with:

```text
HEAD — RED — YELLOW — RED
```

And three ready reserve slots:

```text
[ RED ]   [ YELLOW ]   [ BLUE ]
```

Spawn two introductory field drops immediately.

| Parameter | Value |
|---|---:|
| Field supply interval | 5.8 s before upgrades |
| Maximum simultaneous drops | 5 |
| Parachute width | 58 px |
| Core pickup radius | 30 px |
| Automatic pickup radius | 58 px |
| Descent speed | 92 px/s |
| Horizontal sway | ±24 px |
| Available lifetime after descent | 11 s |
| Urgent flashing | Last 2 s |
| Tactical time scale | 0.16× |

Choose spawn positions `220–580 px` ahead of the head. During descent, drops drift with the moving engagement area so they remain reachable. After landing, they become world-anchored.

The parachute folds away on landing. Draw a countdown ring and a `5 Hz` urgent pulse.

Every seventh drop is Lv.2.

## 7.2 Drag-and-drop

Priority order:

```text
HUD → Reserve → Field Core → Equipped Segment → Target → Steering
```

| Interaction | Threshold |
|---|---:|
| Tap maximum duration | 220 ms |
| Pointer movement before drag | 8 CSS px |
| Segment selection hold | 110 ms |
| Insertion snap distance | 42 world px |
| Grenade release distance | 100 world px |
| Minimum touch target | 44 CSS px |

All three core sources enter `0.16×` tactical time.

The potential insertion gap expands by `24 px` and displays a ghost module plus predicted merge result.

The drag operation is transactional:

1. Reserve the source item.
2. Calculate a preview against an immutable chain snapshot.
3. Validate the destination on release.
4. Commit exactly once.
5. Restore on cancellation or invalid release.

Never consume a field drop or start a reserve cooldown until commit succeeds.

## 7.3 Fusion resolver

### Triple upgrade

```text
RED 1 + RED 1 + RED 1 → RED 2
RED 2 + RED 2 + RED 2 → RED 3
```

Applies to all six colors.

### Hybrid recipes

| Primaries | Result |
|---|---|
| Red + Yellow | Orange |
| Yellow + Blue | Green |
| Blue + Red | Purple |

Unlock mixing after the first triple merge and three destroyed buildings, or after `25 simulation seconds`, whichever happens first.

**Resolve the triple-versus-hybrid conflict explicitly.** Automatically combining every different pair would consume most opportunities to create triples.

Use the following deterministic priority:

1. Resolve any newly completed same-color, same-tier triple.
2. Resolve resulting triple cascades.
3. Allow a hybrid when the inserted primary is deliberately held over its adjacent color's fusion hotspot for `260 ms`.
4. Only equal-tier primaries can hybridize.
5. Re-run triple resolution after creating the hybrid.

This preserves both recipes while giving the player control over which outcome occurs.

Preview and commit must call the exact same pure resolver.

### Merge feedback

| Event | Hitstop | Shake | Banner |
|---|---:|---:|---:|
| Insertion | 0 | 1 px | — |
| Hybrid | 65 ms | 4 px | 0.85 s |
| Lv.2 | 90 ms | 7 px | 1.1 s |
| Lv.3 | 145 ms | 11 px | 1.5 s |

Show an expanding ink starburst, mechanical locking motion, and a brief white armor flash.

## 7.4 Core grenade

Drag an equipped segment away from the chain and release over a valid target.

```ts
damage = [0, 110, 210, 390][tier];
radius = [0, 108, 138, 175][tier];
```

- Flight duration `0.26 s`.
- Arc height `72 px`.
- Detonation upon impact.
- Leave at least one equipped segment.
- Blank-space release restores the original segment.
- Destroying or ejecting a segment can trigger a new adjacent triple.

A damaged segment retains its remaining HP when reordered. Grenade damage is based on tier, making damaged segments valuable tactical ammunition.

---

# 8. Broadcast presentation and audio

## 8.1 Original channel identity

Use **TITAN LIVE 7 / 巨灾现场 7** as the fictional emergency broadcast network.

```text
┌──────────────────┐
│ ● LIVE   TITAN 7 │     第一区  ███████░░░░  64%
├──────────────────┤
│ ¥  386,420,000   │
└──────────────────┘
```

| HUD element | Reference placement |
|---|---|
| Channel bug | `(24,20)` 174 × 38 |
| Damage odometer | `(24,62)` 310 × 48 |
| District bar | Center top, 382 × 23 |
| Boss bar | Center top, 470 × 34 |
| Pause | Top-right, 52 × 52 |
| Reserve tray | Bottom-center, 264 × 76 |
| Boost | Bottom-right, 82 × 82 |
| News ticker | Bottom edge, 30 px high |

Apply SDK safe-area insets before layout.

### Damage odometer

Keep collateral damage distinct from score and earned coins.

The existing damage values are expressed in ten-thousand-yuan units. Normalize them once for presentation.

```ts
displayValue +=
  (targetValue - displayValue) *
  (1 - Math.exp(-realDt * 7.5));
```

Use rolling digit strips with a clipped viewport. Snap to the final integer when the difference falls below one.

## 8.2 Broadcast cast

| Character | Role | Visual direction |
|---|---|---|
| 林锐 | Studio anchor | Navy jacket, sharply angled glasses, red tie |
| 苏岚 | Helicopter correspondent | Orange flight helmet, oversized headset, windblown scarf |
| 岳峥 | Defense commander | Steel jaw guard, asymmetric visor, armored uniform |

Paint portraits procedurally at `156 × 156`.

Animate separate eyebrow, eyelid, jaw, microphone, and shoulder layers.

- Entrance `0.24 s`.
- Idle breathing `2–3 px`.
- Blink every `2.8–5.4 s`.
- Talking mouth at `8 Hz`.
- Normal broadcast duration `3.2 s`.
- Urgent broadcast duration `4.4 s`.
- Minimum interval `7 s`.

Example original broadcast lines:

> **林锐**　刚刚收到消息，市中心的地标建筑已经变成了地面建筑！

> **苏岚**　它正在空中重新组装武器！等等，那是两门重炮吗？

> **岳峥**　封锁高架桥！绝不能让它进入反应堆区！

Prioritize boss alerts, Lv.3 merges, and major structural collapses. Suppress routine broadcasts during tactical dragging.

## 8.3 Existing audio mapping

I verified all **14 OGG files**, totaling **423,063 bytes**, in `public/audio/`.

| Existing file | V7 event |
|---|---|
| `core_snap.ogg` | Successful insertion |
| `core_merge.ogg` | Supercore merge |
| `core_mix.ogg` | Hybrid fusion |
| `impact_metal.ogg` | Jaw bite and ram |
| `explosion_med.ogg` | Floor destruction, military death |
| `explosion_heavy.ogg` | Building collapse, grenade |
| `explosion_boss.ogg` | Boss component cascade |
| `laser_retro.ogg` | Red artillery |
| `laser_small.ogg` | Gatling burst |
| `laser_heavy.ogg` | Prism laser |
| `shield_pulse.ogg` | Shield and repair pulses |
| `thruster_fire.ogg` | Dive, boost, napalm |
| `alert_warn.ogg` | Boss arrival, airstrike |
| `ui_click.ogg` | Interface actions |

Audio limits:

- Maximum 12 concurrent voices.
- Gatling sound throttle `90 ms`.
- Explosion throttle `65 ms`.
- Randomized pitch `0.94–1.06×`.
- Duck ordinary weapon sounds by `40%` during major impacts.

Keep browser Web Audio and MiniGame audio implementations behind a shared shell-owned audio interface. Include a synthesized fallback for unavailable audio decoding.

---

# 9. Modular file architecture

The current codebase contains several files already exceeding the requested limit.

| Existing file | Current lines |
|---|---:|
| `GameEngine.ts` | 679 |
| `CombatSystem.ts` | 747 |
| `CanvasRenderer.ts` | 792 |
| `CanvasUiRenderer.ts` | 765 |
| `SerpentRenderer.ts` | 781 |

These should be decomposed during the remake.

```text
src/
├── core/
│   ├── GameEngine.ts                 # Lifecycle and orchestration
│   ├── save.ts                       # Preserve GameSaveV1
│   ├── types/
│   │   ├── world.ts
│   │   ├── serpent.ts
│   │   ├── combat.ts
│   │   ├── events.ts
│   │   └── commands.ts
│   ├── data/
│   │   ├── tuning.ts
│   │   ├── themes.ts
│   │   ├── weapons.ts
│   │   ├── buildings.ts
│   │   ├── enemies.ts
│   │   └── waves.ts
│   ├── math/
│   │   ├── geometry.ts
│   │   ├── projection.ts
│   │   └── collision.ts
│   ├── world/
│   │   ├── ChunkGenerator.ts
│   │   ├── WorldStream.ts
│   │   ├── BuildingSystem.ts
│   │   ├── CollapseSystem.ts
│   │   └── TrafficSystem.ts
│   ├── serpent/
│   │   ├── HeadMotion.ts
│   │   ├── AutoPilot.ts
│   │   ├── DiveController.ts
│   │   ├── PathHistory.ts
│   │   ├── SegmentChain.ts
│   │   └── HeadCombat.ts
│   ├── powercores/
│   │   ├── SupplySystem.ts
│   │   ├── DragTransaction.ts
│   │   ├── FusionResolver.ts
│   │   └── GrenadeSystem.ts
│   ├── combat/
│   │   ├── WeaponSystem.ts
│   │   ├── SupportSystem.ts
│   │   ├── ProjectileSystem.ts
│   │   ├── DamageSystem.ts
│   │   ├── EnemySystem.ts
│   │   ├── WaveDirector.ts
│   │   └── BossSystem.ts
│   └── progression/
│       ├── DistrictSystem.ts
│       ├── EconomySystem.ts
│       └── RewardLedger.ts
│
├── render/
│   ├── CanvasRenderer.ts             # Render pass orchestration
│   ├── Camera.ts
│   ├── Viewport.ts
│   ├── RenderQueue.ts
│   ├── art/
│   │   ├── Ink.ts
│   │   ├── CelPalette.ts
│   │   ├── ShapeCache.ts
│   │   └── GeometryPaths.ts
│   ├── world/
│   │   ├── SkyRenderer.ts
│   │   ├── LandmarkRenderer.ts
│   │   ├── SkylineRenderer.ts
│   │   ├── AvenueRenderer.ts
│   │   ├── BuildingRenderer.ts
│   │   └── RoofPropsRenderer.ts
│   ├── serpent/
│   │   ├── HeadRenderer.ts
│   │   ├── ChassisRenderer.ts
│   │   ├── ArtilleryRenderer.ts
│   │   ├── GatlingRenderer.ts
│   │   ├── ShieldRenderer.ts
│   │   ├── NapalmRenderer.ts
│   │   ├── RepairRenderer.ts
│   │   └── PrismRenderer.ts
│   ├── military/
│   │   ├── GroundRenderer.ts
│   │   ├── AircraftRenderer.ts
│   │   ├── MechRenderer.ts
│   │   └── WarTrainRenderer.ts
│   ├── effects/
│   │   ├── ParticlePool.ts
│   │   ├── ExplosionRenderer.ts
│   │   ├── DebrisRenderer.ts
│   │   ├── BeamRenderer.ts
│   │   └── ImpactFeedback.ts
│   ├── ui/
│   │   ├── HudRenderer.ts
│   │   ├── TrayRenderer.ts
│   │   ├── BroadcastRenderer.ts
│   │   ├── PortraitRenderer.ts
│   │   ├── Odometer.ts
│   │   ├── MenuRenderer.ts
│   │   └── ThemeShopRenderer.ts
│   └── audio/
│       ├── AudioPort.ts
│       └── SoundDirector.ts
│
├── shells/
│   ├── shared/
│   │   ├── GameSession.ts
│   │   ├── SaveBridge.ts
│   │   ├── AdController.ts
│   │   └── InputRouter.ts
│   ├── web/
│   │   ├── main.ts
│   │   ├── WebInput.ts
│   │   └── WebAudioPort.ts
│   └── minigame/
│       ├── game.ts
│       ├── MiniInput.ts
│       └── MiniAudioPort.ts
│
└── dev/
    ├── SceneInspector.ts
    ├── VfxLab.ts
    └── BalanceLab.ts
```

Target `150–300 lines` per module, with a hard failure at 500.

## 9.1 Simulation contract

```ts
interface GameCommand {
  tick: number;
  sequence: number;
  action: PlayerAction;
}

interface SimulationContext {
  tick: number;
  dt: number;
  rng: SeededRng;
  events: TypedEventBus<CoreEventMap>;
}
```

Fixed-step update order:

```text
01  Apply queued player commands
02  Resolve drag transactions
03  Update supplies and cooldowns
04  Select autonomous targets
05  Integrate serpent head
06  Sample articulated chain
07  Stream city chunks
08  Update military and bosses
09  Update weapons and support
10  Integrate projectiles
11  Resolve collisions and damage
12  Resolve floor collapses
13  Process destruction rewards
14  Advance district state
15  Publish immutable render snapshot
```

Use separate seeded random streams for world generation, combat, and supply. Visual randomness cannot advance gameplay RNG.

### Clock separation

| Clock | Responsibilities |
|---|---|
| Simulation time | Movement, weapons, HP, supply, collapse |
| Presentation time | HUD, portraits, ticker, drag preview |
| Hitstop time | Impact freezes measured in real seconds |

Apply tactical slow motion before feeding the fixed-step accumulator. Process drag release, cancellation, and pause commands even during hitstop.

## 9.2 Event contracts

Extend the existing `TypedEventBus` with:

```ts
interface V7Events {
  'dive:started': {
    targetId: number;
    x: number;
    y: number;
  };

  'floor:damaged': {
    buildingId: number;
    floor: number;
    damage: number;
  };

  'floor:collapsed': {
    buildingId: number;
    floor: number;
    x: number;
    y: number;
    seed: number;
  };

  'structure:broken': {
    buildingId: number;
    floor: number;
  };

  'boss:part_destroyed': {
    bossId: number;
    partId: number;
  };

  'shield:applied': {
    segmentId: number;
    amount: number;
  };
}
```

Preserve compatible existing events such as `core:merged`, `core:mixed`, `building:destroyed`, `segment:ejected`, and `run:gameover`.

---

# 10. Economy and platform preservation

## 10.1 Save compatibility

Retain `schemaVersion: 1` and all existing save fields.

| Theme | Coin price | Rewarded ads |
|---|---:|---:|
| 阳光大都会 | Free | 0 |
| 赛博霓虹城 | 600 | 3 |
| 昭和特摄湾 | 900 | 3 |

Preserve the current permanent upgrade formulas.

| Upgrade | Next-level cost | Effect per level |
|---|---|---|
| Armor | `80 + L² × 35` | +12% HP |
| Supply | `100 + L × 45` | +8% field supply rate |
| Bounty | `120 + L × 55` | +15% bounty |

Maximum level remains `8`.

Keep the existing tray cooldown:

```ts
Math.max(0.45, 1.4 - supplyLevel * 0.12)
```

Preserve rewarded revival, theme trials, theme unlock progress, and run banking. Prevent double banking when a player revives after a game-over event.

## 10.2 Configuration changes

The current `rgc.config.ts` declares portrait orientation and bundle limits of 8, 5, and 4 MB.

V7 should use:

```ts
orientation: 'auto'
```

With explicit WeChat landscape manifest configuration.

The installed game-kit packager currently converts any non-portrait WeChat orientation into landscape. Responsive portrait support inside the renderer should remain available, but native WeChat automatic rotation requires separate packager/platform validation.

Move shared save/cloud initialization into `shells/shared/SaveBridge.ts`. The existing web shell initializes cloud synchronization, while the MiniGame shell currently only initializes local storage.

Continue using:

```ts
import { sdk } from 'virtual:rgc-sdk';
```

Keep actual platform credentials outside frontend source. Existing placeholder application and advertising IDs still require deployment configuration.

---

# 11. Performance and bundle budget

## 11.1 Distribution budget

| Category | Maximum bytes |
|---|---:|
| Core gameplay | 225,000 |
| Canvas rendering and procedural art | 460,000 |
| HUD and broadcast | 180,000 |
| Platform SDK and shells | 340,000 |
| Existing OGG audio | 423,063 |
| HTML, CSS, manifests | 65,000 |
| Optional optimized assets | 250,000 |
| Contingency | 556,937 |
| **Total ceiling** | **2,500,000** |

These are allocation targets, not measured V7 output.

The existing `public/sprites/kenney/` directory totals **473,762 bytes**. Exclude it from production packaging after procedural artwork replaces every dependency.

Game-kit measures bundle limits in MiB. Set `maxBundleMB: 2.38` and add an explicit byte-count check requiring fewer than `2,500,000` bytes, including final generated manifests.

## 11.2 Runtime budgets

| Resource | Maximum |
|---|---:|
| Visible buildings | 14 |
| Active combat enemies | 18 |
| Equipped cores | 16 |
| Active projectiles | 120 |
| Particles | 420 |
| Smoke puffs | 48 |
| Ground decals | 48 |
| Active audio voices | 12 |
| Cached raster surfaces | 16 MiB |

Cache repeated facade panels, windows, chassis parts, and static skyline sections using platform-compatible canvas surfaces.

Avoid allocating gradients, arrays, and complex paths inside frequently executed draw loops.

Low-quality fallback reduces decorative particles, skyline detail, reflected highlights, and smoke density. Preserve all gameplay collisions, enemy counts, and targeting indicators.

---

# 12. Deterministic test and acceptance plan

Keep `tests/core.test.ts` as the suite entry point, importing focused test modules to maintain the file limit.

```text
tests/
├── core.test.ts
├── cases/
│   ├── movement.ts
│   ├── streaming.ts
│   ├── buildings.ts
│   ├── fusion.ts
│   ├── dragging.ts
│   ├── combat.ts
│   ├── bosses.ts
│   ├── economy.ts
│   └── replay.ts
└── helpers/
    └── simulation.ts
```

### Required test coverage

| System | Acceptance condition |
|---|---|
| Determinism | Same seed and commands produce identical state after 3,600 ticks |
| Forward movement | Head X advances continuously |
| Altitude | Head remains within `96..586` |
| Autopilot | Completes dive and recovery against a reachable building |
| Manual control | Correctly overrides and releases steering |
| Tail | Maintains distance-based spacing through sharp dives |
| Streaming | Recreated chunks have identical geometry |
| Collision | Fast dives cannot tunnel through floors |
| Buildings | Correct floor damage, support loss and collapse order |
| Rewards | Building destruction credited exactly once |
| Supply | Descent, collection, urgent flashing and expiration |
| Tactical time | All drag sources use `0.16×` |
| Fusion | All six colors upgrade through Lv.3 |
| Hybrid | Every recipe works in both input orders |
| Preview | Predicted fusion equals committed outcome |
| Grenade | Valid ejection detonates once and retains one segment |
| Support | Green heals, blue shields, neither emits weapon bullets |
| Boss | Component destruction disables corresponding attacks |
| Save | Existing V1 saves retain currency, themes and upgrades |
| Ads | Failed or duplicated reward callbacks grant no additional rewards |
| Replay | Equivalent simulation under 30/60/120 Hz presentation schedules |

Replace outdated V6 tests that require the old square-city camera or offensive blue/green weapons.

### Visual acceptance

Capture actual browser frames at:

- `1280 × 720`
- `1920 × 1080`
- `844 × 390`
- `390 × 844`
- `360 × 800`

For each theme, inspect the following keyframes:

1. Initial city skyline and serpent silhouette.
2. Seven-story building penetration.
3. Falling floors and rubble.
4. Tactical drag with insertion preview.
5. Lv.3 six-role weapon showcase.
6. Multipart boss encounter.
7. Broadcast overlay during active combat.
8. Portrait controls and offscreen-tail management.

Require zero clipped primary UI, zero console errors, and no unintended mixed-perspective artwork.

### Release gates

```powershell
npm run check
npm run pack:taptap
npm run pack:wechat
```

Add architecture, file-length, forbidden-rendering-API, and strict byte-budget checks to the existing build gates.

---

# 13. Recommended implementation sequence

| Phase | Deliverable | Exit criterion |
|---|---|---|
| **V7.0** | World, camera, projection, streaming | Continuous playable side-scroll |
| **V7.1** | Procedural industrial city and articulated serpent | One commercially composed reference frame |
| **V7.2** | Dive AI, structural destruction, explosions | Complete building breakthrough sequence |
| **V7.3** | Six weapons, tactical manipulation, fusion | Complete Powercore gameplay loop |
| **V7.4** | Military waves and multipart bosses | Fully playable District 1 |
| **V7.5** | Broadcast, sound, remaining themes | Three visually distinct complete environments |
| **V7.6** | Economy integration, responsive shells, optimization | Verified release packages and visual QA |

**The first milestone should be a vertical slice of 阳光大都会.** It should already contain a seven-story glass tower, suspension bridge, articulated three-core serpent, helicopter, heavy dive, cascading floor collapse, and animated damage counter.

That single sequence establishes whether V7 has achieved its intended visual identity before expanding into the remaining content.

---

**Delivery status:** This is the implementation specification requested, grounded in the inspected workspace. The current session has read-only filesystem access, so no source files have been modified, and no V7 builds, browser screenshots, performance measurements, or release gates have been executed.