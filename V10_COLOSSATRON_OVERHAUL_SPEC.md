# V10 Master Overhaul Specification — True *Colossatron: Massive World Threat* Parity

## Visual Reference Benchmark
Compare the two attached screenshots:
1. **Target (`media_1798007196686_e1be71b8.jpg`)** — Original Halfbrick *Colossatron: Massive World Threat* gameplay frame.
2. **Current (`final_step_345.png`)** — Our current V9 build.

## Architecture & Platform Hard Constraints (NON-NEGOTIABLE)
- `src/core/` MUST remain 100% pure TypeScript with **ZERO DOM / `window` / `document` references** (runs identically on Web, TapTap H5, and DOM-free WeChat MiniGame).
- **ZERO `ctx.shadowBlur`** anywhere (breaks 60 FPS on mobile/WeChat). Use pre-baked offscreen radial glow bitmaps + batched `globalCompositeOperation = 'lighter'`.
- **ZERO unguarded `ctx.roundRect`** (keep manual `quadraticCurveTo` rounded-rect helper for WeChat Canvas compatibility).
- Keep all existing public exports and Vitest test coverage green (`npm run check`, `npm run build:taptap`, `npm run build:wechat < 4 MB`).
- Preserve existing HD WebP sprites in `public/sprites/hd/*.webp`, Kenney CC0 sprites in `public/sprites/kenney/*.png`, and Kenney `.ogg` audio in `public/audio/*.ogg`.

---

## 5 Core Pillars to Implement

### Pillar 1: 92%+ Pure Battlefield HUD (Remove Bottom Black Console Bar!)
- **Remove the giant bottom black console bar, bottom news ticker bar, and bottom 3-slot Powercore tray during live gameplay** (`CanvasUiRenderer.ts`).
- Replace with ultra-clean, high-impact original *Colossatron* broadcast HUD (`< 8%` screen area):
  - **Top HUD Strip** (compact height `~44px`, no full-width dark wall):
    - Left-center: crisp white city skyline silhouette icon + City/District name (e.g. `锡安市 · 第1区`, `新港市 · 第2区`, `赤铁堡 · 第3区`) + sleek red-and-dark beveled **District Destruction / Boss HP Bar**.
    - Right of bar: bold italic glowing white collateral damage cash odometer (e.g. **`$15,000,000`** / **`¥1,500万`**) with heavy `#121b2d` outline.
    - Far top-right: clean square Pause (`||`) button + compact pill toggles for `自动/手动` and `音效` neatly aligned beside it (no giant buttons, no bulky mini-radar cluttering the action unless toggled or tiny). Keep a sleek optional mini-radar ONLY if tiny (`76×76` semi-transparent) or omit during combat to maximize battlefield clarity.
  - **Bottom-Left Corner**: small slanted crimson **`TITAN 7`** live news bug emblem (exact visual counterpart to `AN6`).
  - **Bottom-Right Corner**: compact floating glossy translucent **Boost** button (`54px` diameter, no black dock bar behind it!).
  - **Transient Broadcast Cards**: compact top-left/bottom-left portrait card only when anchor/general speaks, auto-fading cleanly.
- **Battlefield Thruster Powercores Replace Bottom Tray**:
  - In `GameEngine.ts`, spawn glowing thruster-propelled battlefield Powercores (`airdrops`) briskly (up to `6` active on screen, spawn interval `2.0–2.8s`, start run with `3` visible glowing thruster cores nearby).
  - Instead of dropping straight down onto a point, give them a slight hovering/drifting thruster flight motion (`vx/vy` or gentle hover orbit) and render them with **twin glowing thruster flames + intense additive colored radial halo** (matching the glowing pink thruster capsule in the reference screenshot!).
  - Players drag ANY battlefield thruster core directly onto Colossatron's body with `0.18×` tactical slow-mo + magnetic snap preview! (Keep `engine.tray` & `beginDragFromTray` methods intact for backwards compatibility with unit tests, even though gameplay UI focuses 100% on battlefield thruster cores!)

### Pillar 2: High-Altitude Wide-Angle Camera + Offscreen-Baked Curved-Road & Roundabout Aerial City (`src/render/TerrainCache.ts`)
- **Wide-Angle Aerial Viewport** (`src/shells/web/main.ts` & `src/shells/minigame/game.ts`):
  - Zoom out the logical camera so **10–14 segments** of the giant serpent + sweeping city roundabouts + multiple blocks are visible simultaneously!
  - Landscape logical viewport: height `920`, width clamped `[1200, 1680]`; Portrait logical viewport: width `680`, height `Math.max(920, width / ratio)`.
- **New `src/render/TerrainCache.ts` (Offscreen Chunked Curved Aerial City)**:
  - Eliminate the rigid 90° checkerboard road grid!
  - Pre-bake the `2400×2400` city terrain ONCE per theme (`industrial`, `cyber`, `tokusatsu`) onto a `4×4` grid of offscreen `600×600` chunk canvases (using a WeChat-safe offscreen canvas factory: `document.createElement('canvas')` on Web, `wx.createCanvas()` on WeChat, graceful fallback if unavailable).
  - Design an **iconic curved aerial metropolis** matching the reference screenshot:
    - **Soft Painterly Green Park Lawns** with subtle organic grass shading & sunlit patches;
    - **Warm Concrete Curved Sidewalk Pads & Urban Plazas** nested inside curved road loops;
    - **Two Iconic Grand Roundabouts** (e.g., at `(820, 1180)` and `(1660, 1420)` with landscaped green circular traffic islands, concentric lane rings & white dashed dividers);
    - **Sweeping Curved Bezier Boulevards & Diagonal Expressways** connecting the roundabouts and city perimeter (layered strokes: pale stone curb → dark gutter → blue-grey sunlit asphalt `#4a5f78` → soft brighter tire-wear center sheen → crisp white lane markings & angled crosswalks);
    - **Blue Reflective Modern Plaza Pools / Skylight Roofs & Clustered Lush Tree Groves** baked naturally along boulevard curves!
  - Expose `isOnRoad(x, y): boolean` (or shared road geometry helper in `src/core/data/cityLayout.ts`) so `CombatSystem.ts` places buildings (`tower`, `factory`, `command`, `reactor` — including circular domed landmarks & irregular blue-glass skyscrapers!) **cleanly off the curved roads and roundabouts**, and civilian traffic cruises along realistic paths!

### Pillar 3: Sleek, Long, Tightly-Interlocked 10–15 Segment Armored Mech-Snake (`SerpentSystem.ts` & `SerpentRenderer.ts`)
- **Tighter, Longer Chain Proportions** (`SerpentSystem.ts`):
  - `TIER_RADIUS = { 1: 21, 2: 26, 3: 32 }`, `headRadius = 29`, `JOINT_GAP = -3` (armor shoulder plates interlock seamlessly like a heavy war-train!).
  - Start every run with **5 segments** (`red, yellow, blue, red, yellow`) and Title Screen showcase with **10 segments** (`red, orange, yellow, blue, green, purple, red, orange, blue, yellow`) so the iconic long sinuous mechanical dragon is immediately breathtaking!
  - Increase `MAX_SEGMENTS` to `20`.
- **Enhanced Armored Mech-Chain Visuals** (`SerpentRenderer.ts`):
  - Draw sleek dark-steel interlocking articulated spine plates & side metallic shoulder fins/spikes along `seg.angle` behind each HD pod (`hd_pod_*`), plus rotating HD turrets (`hd_turret_*`) with crisp white-hot muzzle flashes when `seg.recoil > 0.65`!
  - Scale `hd_head_*` proportionally (`headRadius * 2.5`) so the armored dragon head leads the long chain fiercely.

### Pillar 4: Single-Pass Batched Additive Glow & Overexposed Explosion Layer (`src/render/GlowBatchRenderer.ts` + `VfxRenderer.ts`)
- Create `src/render/GlowBatchRenderer.ts`:
  - Pre-bake 6 soft `128×128` radial glow bitmaps ONCE at startup (`white`, `blue`, `purple`, `orange`, `green`, `red`) — **ZERO `shadowBlur`**!
  - In `CanvasRenderer.render()`, after drawing all opaque world layers (`source-over`), execute **ONE batched additive pass (`ctx.globalCompositeOperation = 'lighter'`)** rendering:
    1. **Giant Overlapping Translucent Ice-Blue Spherical Energy Shields** around every active Blue Powercore (`radius = 92 + tier * 20`, glowing electric-cyan rim + translucent blue glass-sphere gradient covering 3–4 adjacent segments — exact centerpiece visual from `media_1798007196686_e1be71b8.jpg`!);
    2. **Brilliant Magenta/Purple Energy Pulses & Prism Beam Halos** around Purple segments & beams;
    3. **Glowing Hovering Powercore Auras & Twin Thruster Exhaust Glows**;
    4. **Blazing White-Hot Muzzle Flashes & Tracer Streaks** on firing segments & enemies;
    5. **Multi-Layered Overexposed Comic Explosions**: dark billowing smoke base (`source-over`) → fiery orange-red expanding cloud → **blinding white-hot additive core flash** + flying concrete rubble/wood splinters + glowing white **`$4,000`** cash pop-ups!

### Pillar 5: Heavy VTOL Hover-Gunships, Ground Cast Shadows & Red `目标` Target Lock Arrow
- Upgrade airborne `chopper` enemies in `CanvasRenderer.ts` to render as **heavy armored twin-rotor VTOL hover-gunships** (olive-tan armored hull, twin side ducted-fan/rotor pods with fast-spinning translucent rotor blur, nose autocannon flashes, AND a **large dark ground shadow offset `(+36, +46)`** for dramatic high-altitude 3D height — matching the gunship at lower-right in `media_1798007196686_e1be71b8.jpg`!).
- Draw a crisp **red `目标` label + pulsing red inverted triangle (`▼`)** above the Boss or focused/closest heavy threat (`CanvasRenderer.ts`)!
- Update `DevVfxLab.ts` (F9) to include `"装配 12 节长龙全定位蛇身"` so we can immediately showcase a full 12-segment glowing Colossatron with overlapping giant blue shields, purple prism beams, hovering thruster cores, VTOL gunships, and multi-part Boss Dreadnought!

## Acceptance Criteria
1. `npm run check` (`tsc --noEmit` + `vitest run` + Web prod bundle gate) passes with 0 errors.
2. `npm run build:taptap` and `npm run build:wechat` pass with `< 4 MB` WeChat bundle, 0 DEV leakage, 0 unselected platform leakage.
3. All unit tests in `tests/core.test.ts` updated/passing (keep core physics/gameplay invariants verified).
4. Zero console errors and zero 404s in real browser.
