import { selectVisuals, type FrameVisuals } from './VisualBudget';
import { BIOME_FACTIONS, bossRig, type BiomeFactionProfile } from '../core/data/factions';
import { getSerpentShortLabel } from '../core/data/serpents';
import { getThemeProfile, type ThemePalette } from '../core/data/themes';
import type { GameEngine } from '../core/GameEngine';
import { MAX_SEGMENTS } from '../core/systems/SerpentSystem';
import type { AirdropCore, Building, CoreColor, CoreGrenade, Enemy, ThemeId } from '../core/types';
import { TerrainCache } from './TerrainCache';
import { GlowBatchRenderer, thrusterAngle } from './GlowBatchRenderer';
import type { SurfaceFactory } from './offscreen';
import { BossFormationRenderer } from './BossFormationRenderer';
import { BossRenderer } from './BossRenderer';
import { CityAtmosphereRenderer } from './CityAtmosphereRenderer';
import { EnemyRenderer } from './EnemyRenderer';
import { CORE_PALETTE, turretPivot, POD_SPRITE_BY_COLOR as POD_SPRITE, TURRET_SPRITE_BY_COLOR as TURRET_SPRITE, getPodSpriteKey, getTurretSpriteKey, SerpentRenderer } from './SerpentRenderer';
import { spriteRegistry, type SpriteKey } from './SpriteRegistry';
import { VfxRenderer } from './VfxRenderer';

const INK = '#121b2d';

export class CanvasRenderer {
  private readonly atmosphere: CityAtmosphereRenderer;
  private readonly enemyRenderer: EnemyRenderer;
  private readonly bossRenderer: BossRenderer;
  private readonly formationRenderer: BossFormationRenderer;
  private readonly serpentRenderer: SerpentRenderer;
  private readonly vfxRenderer: VfxRenderer;

  private readonly terrain: TerrainCache;
  private readonly glow: GlowBatchRenderer;
  private faction: BiomeFactionProfile = BIOME_FACTIONS.industrial;

  constructor(private readonly ctx: CanvasRenderingContext2D, factory?: SurfaceFactory) {
    this.terrain = new TerrainCache(factory);
    this.glow = new GlowBatchRenderer(ctx, factory);
    this.atmosphere = new CityAtmosphereRenderer(ctx);
    this.enemyRenderer = new EnemyRenderer(ctx);
    this.bossRenderer = new BossRenderer(ctx);
    this.formationRenderer = new BossFormationRenderer(ctx);
    this.serpentRenderer = new SerpentRenderer(ctx);
    this.vfxRenderer = new VfxRenderer(ctx);
  }

  resize(logicalWidth: number, logicalHeight: number, dpr: number, cssWidth?: number, cssHeight?: number): void {
    const safeDpr = Math.max(1, Math.min(2.5, dpr || 1));
    const canvas = this.ctx.canvas;
    const targetW = Math.max(1, Math.round((cssWidth ?? logicalWidth) * safeDpr));
    const targetH = Math.max(1, Math.round((cssHeight ?? logicalHeight) * safeDpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    if (canvas.style) {
      canvas.style.width = `${cssWidth ?? logicalWidth}px`;
      canvas.style.height = `${cssHeight ?? logicalHeight}px`;
    }
    this.ctx.setTransform(canvas.width / Math.max(1, logicalWidth), 0, 0, canvas.height / Math.max(1, logicalHeight), 0, 0);
  }

  render(engine: GameEngine, nowSec: number, stage?: { x: number; y: number; scale: number }): void {
    const ctx = this.ctx;
    const w = engine.viewWidth;
    const h = engine.viewHeight;
    const themeId = engine.displayTheme;
    const theme = getThemeProfile(themeId);
    const pal = theme.palette;
    this.faction = BIOME_FACTIONS[themeId];
    this.enemyRenderer.faction = this.faction;

    ctx.save();
    if (ctx.canvas && w > 0 && h > 0) {
      ctx.setTransform(ctx.canvas.width / w, 0, 0, ctx.canvas.height / h, 0, 0);
    }

    ctx.fillStyle = pal.grass;
    ctx.fillRect(0, 0, w, h);

    const shakeX = engine.screenShake > 0 ? Math.sin(nowSec * 67) * engine.screenShake : 0;
    const shakeY = engine.screenShake > 0 ? Math.cos(nowSec * 53) * engine.screenShake : 0;
    const zoom = engine.cameraZoom;
    const { left: camLeft, top: camTop, right: camRight, bottom: camBottom, width, height } = engine.visibleWorldRect;

    ctx.save();
    ctx.translate(w / 2 + shakeX, h / 2 + shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-engine.cameraX, -engine.cameraY);

    this.terrain.draw(ctx, themeId, camLeft - shakeX / zoom, camTop - shakeY / zoom, width, height);

    this.drawGroundDecals(engine, camLeft, camRight, camTop, camBottom, nowSec, false);

    // Traffic follows the same lanes as the cached ground.
    this.atmosphere.renderWorldProps(engine, camLeft, camRight, camTop, camBottom, nowSec);

    this.drawBuildings(engine.combat.buildings, themeId, pal, camLeft, camRight, camTop, camBottom, nowSec);
    // Orbital impact craters vaporize building foundations, so stamp them ABOVE rubble slabs!
    this.drawGroundDecals(engine, camLeft, camRight, camTop, camBottom, nowSec, true);

    this.atmosphere.renderDangerZones(engine.combat.dangerZones, nowSec);
    this.atmosphere.renderOrbitalReticles(engine.combat.orbitalStrikes, nowSec);

    this.enemyRenderer.renderGroundUnits(engine.combat.enemies, engine.combat.focusTargetId, camLeft, camRight, camTop, camBottom, nowSec);
    for (const e of engine.combat.enemies) {
      if (e.kind === 'boss' && bossRig(e.bossArchetype) !== 'helicarrier') {
        this.bossRenderer.render(e, engine.combat.focusTargetId === e.id, nowSec, engine.combat.focusPartKey);
      }
    }
    for (const db of engine.combat.dyingBosses) {
      if (!db.shattered && bossRig(db.boss.bossArchetype) !== 'helicarrier') {
        ctx.save();
        const shake = (1 + db.elapsed * 8) * Math.sin(nowSec * 90);
        ctx.translate(shake, Math.cos(nowSec * 77) * (1 + db.elapsed * 6));
        this.bossRenderer.render(db.boss, false, nowSec, null);
        ctx.restore();
      }
    }

    this.vfxRenderer.renderWreckage(engine, camLeft, camRight, camTop, camBottom);
    if (!stage) this.serpentRenderer.render(engine, nowSec);

    this.atmosphere.renderActiveHazards(engine.combat.dangerZones, nowSec);
    this.atmosphere.renderOrbitalBeams(engine.combat.orbitalStrikes, nowSec);
    this.formationRenderer.render(engine, nowSec);
    const visuals = selectVisuals(engine);
    this.vfxRenderer.renderBeams(visuals.beams, engine.activeSerpent);
    this.drawProjectiles(visuals, engine.activeSerpent, camLeft, camRight, camTop, camBottom);
    this.drawCoreGrenades(engine.combat.grenades, engine.activeSerpent);

    // VTOLs, Supersonic Fighter Jets & Sky Helicarrier fly above the armored chain!
    this.enemyRenderer.renderAirUnits(engine.combat.enemies, engine.combat.focusTargetId, camLeft, camRight, camTop, camBottom, nowSec);
    for (const e of engine.combat.enemies) {
      if (e.kind === 'boss' && bossRig(e.bossArchetype) === 'helicarrier') {
        this.bossRenderer.render(e, engine.combat.focusTargetId === e.id, nowSec, engine.combat.focusPartKey);
      }
      if (e.arcSlowTimer && e.x > camLeft - 50 && e.x < camRight + 50 && e.y > camTop - 50 && e.y < camBottom + 50) {
        ctx.save();
        ctx.translate(e.x + e.radius * 0.68, e.y - e.radius - 7);
        ctx.beginPath();
        for (const y of [-5, 0]) {
          ctx.moveTo(-5, y); ctx.lineTo(0, y + 3); ctx.lineTo(5, y);
        }
        ctx.strokeStyle = '#123462'; ctx.lineWidth = 4; ctx.stroke();
        ctx.strokeStyle = '#95f6ff'; ctx.lineWidth = 2; ctx.stroke();
        ctx.restore();
      }
    }
    for (const db of engine.combat.dyingBosses) {
      if (!db.shattered && bossRig(db.boss.bossArchetype) === 'helicarrier') {
        ctx.save();
        const shake = (1 + db.elapsed * 9) * Math.sin(nowSec * 88);
        ctx.translate(shake, Math.cos(nowSec * 73) * (1 + db.elapsed * 7));
        this.bossRenderer.render(db.boss, false, nowSec, null);
        ctx.restore();
      }
    }

    this.vfxRenderer.renderBursts(engine, camLeft, camRight, camTop, camBottom, visuals.dense);
    this.vfxRenderer.renderLoot(engine, nowSec);

    // Subtle battlefield micro-dim during upgrade/mix impact so the forged mech pops like a jewel!
    let impactDim = 0;
    for (const r of engine.combat.rituals) {
      if (r.kind === 'insert' || r.elapsed < r.delay) continue;
      const lt = r.elapsed - r.delay;
      if (lt >= r.convergeDuration - 0.025 && lt <= r.convergeDuration + 0.14) {
        const peak = r.kind === 'upgrade' ? (r.resultTier === 3 ? 0.24 : 0.17) : 0.12;
        const fade = lt < r.convergeDuration
          ? (lt - (r.convergeDuration - 0.025)) / 0.025
          : 1 - (lt - r.convergeDuration) / 0.14;
        impactDim = Math.max(impactDim, peak * Math.max(0, Math.min(1, fade)));
      }
    }
    if (impactDim > 0.01) {
      ctx.fillStyle = `rgba(7, 19, 41, ${impactDim.toFixed(3)})`;
      ctx.fillRect(camLeft - 32, camTop - 32, width + 64, height + 64);
    }

    this.vfxRenderer.renderRituals(engine, nowSec);

    if (stage) {
      ctx.save();
      ctx.translate(stage.x, stage.y);
      ctx.scale(stage.scale, stage.scale);
      this.serpentRenderer.render(engine, nowSec);
    }
    this.glow.render(engine, nowSec, visuals);
    if (stage) ctx.restore();
    // Above-battle tactical orbital reticle boundaries, exact countdowns & live 3-state head defense badge!
    if (engine.combat.orbitalStrikes.length > 0) {
      this.atmosphere.renderOrbitalReticlesOverlay(
        engine.combat.orbitalStrikes,
        engine.phase === 'playing'
          ? { x: engine.serpent.headX, y: engine.serpent.headY, defenseTier: engine.serpent.getHeadOrbitalDefenseTier() }
          : null,
        nowSec,
      );
    }
    // Draw battlefield supply pods ABOVE additive battle glow so explosions & shields never swallow them!
    this.vfxRenderer.renderLabels(engine);
    this.drawAirdrops(engine.airdrops, engine, nowSec);
    this.drawTarget(engine, nowSec);
    const guide = engine.getTutorialDragGuide();
    if (guide) {
      const { drop, gap } = guide;
      this.drawTacticalTether(drop.x, drop.y, gap.worldX, gap.worldY, '#22eaff', '#ffe16b', engine.tutorialStepTimer, true, true);
    }
    this.drawDragPreview(engine, nowSec);

    ctx.restore();
    // Minimal edge-pinned radar dots ONLY when a supply pod is momentarily off-screen catching up
    this.drawOffscreenAirdropPointers(engine.airdrops, engine, nowSec);
    if (engine.phase === 'playing') this.drawPoiBeacons(engine, nowSec);
    ctx.restore();
  }

  private prismRing(radius: number, time: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.rotate(time * 1.8);
    ctx.lineCap = 'round';
    for (const color of ['#ffb440', '#55ffbe', '#df83ff']) {
      ctx.rotate(Math.PI * 2 / 3);
      ctx.beginPath(); ctx.arc(0, 0, radius, 0, 1.89);
      ctx.lineWidth = 10; ctx.strokeStyle = color + '40'; ctx.stroke();
      ctx.lineWidth = 3; ctx.strokeStyle = color; ctx.stroke();
    }
    ctx.restore();
  }

  private drawPoiBeacons(engine: GameEngine, time: number): void {
    const { ctx } = this;
    const cx = engine.viewWidth / 2;
    const top = engine.viewHeight > engine.viewWidth ? 190 : 118;
    const cy = (engine.viewHeight + top - 120) / 2;
    for (const b of engine.combat.buildings) {
      if (!b.poi || b.destroyed) continue;
      const p = engine.worldToScreen(b.x, b.y);
      const dx = p.x - cx, dy = p.y - cy;
      const ratio = Math.max(Math.abs(dx) / (cx - 34), Math.abs(dy) / (cy - top));
      if (ratio <= 1) continue;
      const icon = spriteRegistry.get(`hd_poi_${b.poi}`);
      if (!icon) continue;
      const accent = b.poi === 'core_vault' ? '#fde047' : '#dbabff';
      ctx.save();
      ctx.translate(cx + dx / ratio, cy + dy / ratio);
      ctx.beginPath();
      if (b.poi === 'prism_spire') {
        ctx.moveTo(0, -24); ctx.lineTo(22, 0); ctx.lineTo(0, 24); ctx.lineTo(-22, 0); ctx.closePath();
      } else ctx.arc(0, 0, 19 + Math.sin(time * 4 + b.id), 0, Math.PI * 2);
      ctx.fillStyle = INK;
      ctx.fill();
      const prism = ctx.createLinearGradient(-18, -18, 18, 18);
      prism.addColorStop(0, '#61ffff'); prism.addColorStop(0.5, '#f9a8ff'); prism.addColorStop(1, '#ffcb54');
      ctx.strokeStyle = b.poi === 'prism_spire' ? prism : accent;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.drawImage(icon, -16, -16, 32, 32);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(31, 0); ctx.lineTo(23, 6); ctx.lineTo(23, -6); ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private drawGroundDecals(
    engine: GameEngine,
    left: number,
    right: number,
    top: number,
    bottom: number,
    nowSec = 0,
    orbitalOnly = false,
  ): void {
    const ctx = this.ctx;
    const craterDark = spriteRegistry.get('crater_dark');
    const craterRound = spriteRegistry.get('crater_round');
    for (const d of engine.combat.decals) {
      const isOrbital = d.kind === 'orbital_crater';
      if (orbitalOnly !== isOrbital) continue;
      const pad = isOrbital ? d.radius * 1.5 : d.radius;
      if (d.x + pad < left || d.x - pad > right || d.y + pad < top || d.y - pad > bottom) continue;
      if (isOrbital) {
        this.drawOrbitalCraterDecal(d, engine.combat.districtWallSec, nowSec);
        continue;
      }
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.angle);
      const sp = d.kind === 'crater' ? craterDark : craterRound;
      if (sp) {
        ctx.globalAlpha = 0.88;
        ctx.drawImage(sp, -d.radius, -d.radius, d.radius * 2, d.radius * 2);
      }
      ctx.restore();
    }
  }

  /**
   * Persistent HD biome-matched orbital impact crater left permanently on the map:
   * hand-painted HD scorched crater sprite + smooth 28s cooling-to-zero molten glow (advances even during Boss fights!).
   */
  private drawOrbitalCraterDecal(d: import('../core/types').GroundDecal, wallSec: number, nowSec: number): void {
    const ctx = this.ctx;
    const r = d.radius;
    const age = Math.max(0, wallSec - (d.createdAtSec ?? 0));
    // Cools smoothly all the way to 0.0 over 28s so aged craters remain crisp charred battle scars without neon clutter!
    const heat = Math.max(0, 1 - age / 28);
    const pulse = 0.80 + 0.20 * Math.sin(nowSec * 3.4 + d.id * 1.7);
    const theme = d.theme ?? 'industrial';
    const [glowCore, glowEdge, emberCol] = theme === 'cyber'
      ? ['#a5f3fc', '#d946ef', '#38f8ff']
      : theme === 'alien'
        ? ['#bef264', '#a855f7', '#4ade80']
        : ['#fef08a', '#ea580c', '#fb923c'];

    ctx.save();
    ctx.translate(d.x, d.y);

    // 1. Wide faded blast soot ring grounding the crater seamlessly into city roads & foundations
    const soot = ctx.createRadialGradient(0, 0, r * 0.25, 0, 0, r * 1.48);
    soot.addColorStop(0, 'rgba(6, 8, 14, 0.72)');
    soot.addColorStop(0.58, 'rgba(12, 16, 26, 0.52)');
    soot.addColorStop(1, 'rgba(12, 14, 22, 0)');
    ctx.fillStyle = soot;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.48, 0, Math.PI * 2);
    ctx.fill();

    // 2. Hand-painted HD biome crater sprite (`hd_orbital_crater_*`) with subtle cooling tint
    const craterKey: SpriteKey = theme === 'cyber'
      ? 'hd_orbital_crater_cyber'
      : theme === 'alien'
        ? 'hd_orbital_crater_alien'
        : 'hd_orbital_crater_industrial';
    const sp = spriteRegistry.get(craterKey);
    if (sp) {
      ctx.save();
      ctx.rotate(d.angle);
      const drawSize = r * 2.48;
      ctx.globalAlpha = 0.94;
      ctx.drawImage(sp, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
      // Gradually cool the bright painted fissures toward charred rock after 10..28s
      if (age > 8) {
        const coolDim = Math.min(0.46, ((age - 8) / 20) * 0.46);
        const dimGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, r * 1.05);
        dimGrad.addColorStop(0, `rgba(10, 12, 18, ${coolDim.toFixed(3)})`);
        dimGrad.addColorStop(0.75, `rgba(12, 15, 22, ${(coolDim * 0.6).toFixed(3)})`);
        dimGrad.addColorStop(1, 'rgba(12, 15, 22, 0)');
        ctx.fillStyle = dimGrad;
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else {
      ctx.fillStyle = 'rgba(10, 12, 18, 0.88)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Hot molten / ionized core shimmer while cooling (fades smoothly to 0 at 28s)
    if (heat > 0.01) {
      ctx.globalCompositeOperation = 'lighter';
      const magma = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 0.58);
      magma.addColorStop(0, glowCore);
      magma.addColorStop(0.45, glowEdge);
      magma.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = heat * heat * pulse * 0.65;
      ctx.fillStyle = magma;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.58, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Residual smoldering embers rising gently during the first 16s
    if (age < 16) {
      const sparkFade = Math.max(0, 1 - age / 16);
      ctx.globalCompositeOperation = 'lighter';
      for (let e = 0; e < 5; e += 1) {
        const ph = (nowSec * 0.52 + e * 0.19 + d.id * 0.31) % 1;
        const ang = e * 1.25 + d.angle;
        const dist = r * (0.14 + (e % 3) * 0.20);
        const ex = Math.cos(ang) * dist + Math.sin(nowSec * 2 + e) * 5;
        const ey = Math.sin(ang) * dist - ph * 30;
        ctx.fillStyle = e % 2 === 0 ? glowCore : emberCol;
        ctx.globalAlpha = Math.sin(ph * Math.PI) * sparkFade * 0.78;
        ctx.beginPath();
        ctx.arc(ex, ey, 2.2 * (1 - ph * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private drawFoundation(b: Building, theme: ThemeId, pal: ThemePalette): void {
    const ctx = this.ctx;
    const alien = theme === 'alien', cyber = theme === 'cyber';
    const round = !b.poi && (b.kind === 'reactor' || b.kind === 'dome' || (b.kind === 'silo' && (alien || cyber)));
    const yard = !b.poi && b.kind === 'cargo' && !alien;
    const x = b.w / 2 + 9, y = b.h / 2 + 9;
    const radius = Math.max(x, y) + (b.kind === 'reactor' ? 6 : 0);
    ctx.save();
    ctx.beginPath();
    if (alien) {
      for (let i = 0; i < 36; i++) {
        const a = i * Math.PI / 18;
        const r = radius + 3 * Math.sin(a * 7 + b.seed) + 2 * Math.cos(a * 11);
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
    } else if (round) {
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
    } else {
      const cut = yard ? 9 : cyber ? 24 : 15;
      ctx.moveTo(-x + cut, -y); ctx.lineTo(x - cut, -y);
      ctx.lineTo(x, -y + cut); ctx.lineTo(x, y - cut);
      ctx.lineTo(x - cut, y); ctx.lineTo(-x + cut, y);
      ctx.lineTo(-x, y - cut); ctx.lineTo(-x, -y + cut);
    }
    ctx.closePath();
    ctx.fillStyle = pal.concrete; ctx.fill();
    ctx.lineWidth = 7; ctx.strokeStyle = pal.outline; ctx.stroke();
    ctx.strokeStyle = alien ? '#ad76c8' : cyber ? '#42dfff' : '#a28e7a';
    ctx.lineWidth = 2.5;
    if (cyber) ctx.setLineDash([26, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (round || alien) {
      ctx.strokeStyle = alien ? '#79efa1' : cyber ? '#8bffff' : '#f9c765';
      ctx.lineWidth = 3;
      ctx.setLineDash(alien ? [3, 12] : [13, 9]);
      ctx.beginPath(); ctx.arc(0, 0, radius - 5, 0, Math.PI * 2); ctx.stroke();
    } else if (yard || !cyber) {
      for (const side of (yard ? [-1, 1] : [1])) {
        ctx.fillStyle = '#182531';
        ctx.fillRect(-x + 16, side * (y - 6) - 4, 2 * x - 32, 8);
        ctx.fillStyle = cyber ? '#7cfaff' : '#ffbe42';
        for (let u = -x + 20; u < x - 20; u += 14) {
          ctx.save(); ctx.translate(u, side * (y - 6)); ctx.transform(1, 0, -0.6, 1, 0, 0);
          ctx.fillRect(-3, -4, 6, 8); ctx.restore();
        }
      }
    }
    ctx.restore();
  }

  private buildingSprite(b: Building) {
    const key = b.poi ? `hd_poi_${b.poi}` as const : this.faction.buildingSprites[b.kind];
    return spriteRegistry.get(key === 'hd_bldg_skyscraper' && b.seed % 2 === 0 ? 'hd_bldg_commercial' : key);
  }

  private drawBuildings(buildings: readonly Building[], theme: ThemeId, pal: ThemePalette, left: number, right: number, top: number, bottom: number, nowSec: number): void {
    const ctx = this.ctx;
    const visible = buildings
      .filter((b) => b.x + b.w > left - 120 && b.x - b.w < right + 120 && b.y + b.h > top - 120 && b.y - b.h < bottom + 120)
      .sort((a, b) => a.y - b.y);

    const smokeSprite = spriteRegistry.get('smoke_2');

    for (const b of visible) {
      ctx.save();
      ctx.translate(b.x, b.y);
      this.drawFoundation(b, theme, pal);
      const jitter = b.collapseTimer > 0 ? Math.sin(nowSec * 72 + b.id) * (b.collapseTimer * 16) : 0;
      ctx.translate(jitter, 0);

      const hw = b.w * 0.5;
      const hh = b.h * 0.5;

      if (b.destroyed) {
        this.drawBuildingRuins(b, nowSec, smokeSprite);
        ctx.restore();
        continue;
      }

      // Grounded sunlit cast shadow to lower-right
      ctx.fillStyle = 'rgba(18, 27, 45, 0.30)';
      ctx.beginPath();
      ctx.ellipse(16, 18, hw * 0.96, hh * 0.88, 0, 0, Math.PI * 2);
      ctx.fill();

      const sp = this.buildingSprite(b);
      if (sp) {
        const aspect = sp.width / Math.max(1, sp.height);
        const isCyber = theme === 'cyber', isAlien = theme === 'alien';
        const organic = isAlien && (b.kind === 'cargo' || b.kind === 'silo');
        const round = organic || (isCyber && b.kind === 'silo');
        const drawH = b.poi ? Math.max(b.w, b.h) * 1.08
          : round ? Math.min(b.w, b.h * 1.16) : Math.min(b.h * 1.05, b.w * 1.02 / aspect);
        const drawW = drawH * aspect;
        const drawY = -drawH * (b.poi || round ? 0.5 : 0.52);

        // Volume-preserving Hit-Squash (1-2 frames on impact) + organic Alien hive breathing!
        const hitAmt = b.hitFlash > 0 ? Math.min(1, b.hitFlash * 6) * 0.055 : 0;
        const bioBreath = isAlien && (organic || b.kind === 'reactor' || b.kind === 'factory')
          ? Math.sin(nowSec * 2.6 + b.id * 1.7) * 0.022
          : 0;
        const sx = 1 + hitAmt + bioBreath;
        const sy = 1 / Math.max(0.85, sx);

        ctx.save();
        ctx.scale(sx, sy);
        if (!b.poi && (b.kind === 'radar' || b.kind === 'dome' || b.kind === 'factory' || round)) {
          ctx.rotate((b.seed % 4) * Math.PI / 2);
        }
        ctx.drawImage(sp, -drawW / 2, drawY, drawW, drawH);

        // Crisp subtle hit-flash overlay glint
        if (b.hitFlash > 0.02) {
          ctx.strokeStyle = `rgba(255, 251, 235, ${Math.min(0.7, b.hitFlash * 4.5).toFixed(3)})`;
          ctx.lineWidth = 2.6;
          ctx.strokeRect(-drawW * 0.44, drawY + drawH * 0.06, drawW * 0.88, drawH * 0.86);
        }

        // Biome-native living architectural micro-animations (0 extra textures, zero shadowBlur!)
        if (b.poi) {
          if (b.poi === 'prism_spire') {
            this.prismRing(drawH * 0.62, nowSec);

            const gems = ['hd_pod_orange', 'hd_pod_green_repair', 'hd_pod_purple'] as const;
            gems.forEach((key, i) => {
              const sprite = spriteRegistry.get(key);
              const angle = nowSec * 2.3 + i * Math.PI * 2 / 3;
              if (sprite) ctx.drawImage(sprite, Math.cos(angle) * 21 - 8, drawY + 4 + Math.sin(angle) * 10, 16, 16);
            });
          } else if (!b.poiActivated) {
            const pulse = 0.5 + Math.sin(nowSec * 4) * 0.5;
            ctx.save();
            ctx.strokeStyle = '#ffda54'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(0, 0, drawH * (0.63 + 0.05 * pulse), 0, Math.PI * 2); ctx.stroke();
            const x = (((nowSec * 0.6) % 1) - 0.5) * drawW * 1.8;
            const shine = ctx.createLinearGradient(x - 17, -6, x + 17, 6);
            shine.addColorStop(0, '#fff6c000'); shine.addColorStop(0.5, '#fff6c09a'); shine.addColorStop(1, '#fff6c000');
            ctx.fillStyle = shine;
            ctx.fillRect(-drawW * 0.47, -drawH * 0.47, drawW * 0.94, drawH * 0.94);
            ctx.restore();
            const ring = spriteRegistry.get('shield_ring');
            const size = drawH * (1.14 + Math.sin(nowSec * 3) * 0.04);
            if (ring) ctx.drawImage(ring, -size / 2, -size / 2, size, size);
          }
        } else if (!isCyber && !isAlien) {
          if (b.kind === 'radar') {
            const cy = drawY + drawH * 0.525;
            const angle = nowSec * 2.3 + b.id;
            ctx.beginPath(); ctx.moveTo(0, cy);
            ctx.arc(0, cy, drawH * 0.24, angle - 0.75, angle);
            ctx.fillStyle = '#04c9f957'; ctx.fill();
            ctx.lineTo(0, cy); ctx.strokeStyle = '#67faff'; ctx.lineWidth = 1.5; ctx.stroke();
            ctx.globalAlpha = 0.45 + 0.55 * Math.max(0, Math.sin(nowSec * 6 + b.id));
            ctx.fillStyle = '#ff303b';
            for (const x of [-0.30, 0.30]) for (const y of [0.20, 0.86]) {
              ctx.beginPath(); ctx.arc(drawW * x, drawY + drawH * y, 2.6, 0, Math.PI * 2); ctx.fill();
            }
          } else if (b.kind === 'command') {
            // Rotating harbor radar sweep arc atop Command Hub
            ctx.save();
            ctx.translate(0, drawY + drawH * 0.46);
            ctx.rotate(nowSec * 2.1 + b.id);
            ctx.strokeStyle = 'rgba(125, 211, 252, 0.52)';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(0, 0, 18, -0.55, 0.55);
            ctx.stroke();
            ctx.restore();
          } else if (b.kind === 'reactor' && smokeSprite) {
            // Slow white steam plume drifting softly from Earth thermal cooling stack
            const steamP = (nowSec * 0.42 + b.id * 0.37) % 1;
            ctx.save();
            ctx.globalAlpha = Math.sin(steamP * Math.PI) * 0.24;
            const ss = 22 + steamP * 24;
            ctx.drawImage(smokeSprite, -ss * 0.5 + steamP * 10, drawY + 8 - steamP * 28, ss, ss);
            ctx.restore();
          }
        } else if (isCyber) {
          if (b.kind === 'silo' || b.kind === 'dome') {
            ctx.strokeStyle = '#a4ffff'; ctx.lineWidth = 3;
            ctx.lineCap = 'round';
            for (let i = 0; i < 3; i++) {
              const a = nowSec * 2.6 + b.id + i * 2 * Math.PI / 3;
              ctx.beginPath(); ctx.arc(0, 0, drawH * 0.18, a, a + 0.68); ctx.stroke();
            }
          } else if (b.kind === 'radar') {
            const pulse = 0.5 + 0.5 * Math.sin(nowSec * 4 + b.id);
            const size = drawH * (0.25 + pulse * 0.10);
            ctx.globalAlpha = 0.44 + pulse * 0.5;
            ctx.strokeStyle = '#63ffff'; ctx.lineWidth = 2;
            ctx.strokeRect(-size / 2, -size / 2, size, size);
            ctx.rotate(Math.PI / 4);
            ctx.strokeStyle = '#ff67f4';
            ctx.strokeRect(-size / 2, -size / 2, size, size);
          } else if (b.kind === 'reactor' || b.kind === 'tower') {
            // Pulsing holographic quantum core aura synchronized with cyber grid
            const pulse = 0.5 + 0.5 * Math.sin(nowSec * 3.4 + b.id * 1.3);
            const r = (b.kind === 'reactor' ? 24 : 16) + pulse * 5;
            const cg = ctx.createRadialGradient(0, drawY + drawH * 0.48, 2, 0, drawY + drawH * 0.48, r);
            cg.addColorStop(0, `rgba(224, 248, 255, ${(0.34 * pulse).toFixed(3)})`);
            cg.addColorStop(0.55, b.kind === 'reactor'
              ? `rgba(244, 84, 216, ${(0.24 * pulse).toFixed(3)})`
              : `rgba(56, 232, 255, ${(0.24 * pulse).toFixed(3)})`);
            cg.addColorStop(1, 'rgba(56, 232, 255, 0)');
            ctx.fillStyle = cg;
            ctx.beginPath();
            ctx.arc(0, drawY + drawH * 0.48, r, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (isAlien && (organic || b.kind === 'reactor' || b.kind === 'factory')) {
          // Bio-luminescent spore aura & drifting emerald spore motes
          const pulse = 0.5 + 0.5 * Math.sin(nowSec * 2.8 + b.id * 1.9);
          const r = (organic ? 38 : b.kind === 'reactor' ? 28 : 20) + pulse * 6;
          const ag = ctx.createRadialGradient(0, drawY + drawH * 0.48, 2, 0, drawY + drawH * 0.48, r);
          ag.addColorStop(0, `rgba(134, 255, 172, ${(0.54 * pulse).toFixed(3)})`);
          if (b.kind === 'silo') {
            ctx.strokeStyle = '#beffa4aa'; ctx.lineWidth = 1.3;
            for (let i = 0; i < 4; i++) {
              const u = (nowSec * 0.6 + i * 0.28) % 1;
              ctx.beginPath(); ctx.arc(19 * Math.sin(i * 5), 14 - u * 36, u * 3.6, 0, Math.PI * 2); ctx.stroke();
            }
          }
          ag.addColorStop(1, 'rgba(34, 197, 94, 0)');
          ctx.fillStyle = ag;
          ctx.beginPath();
          ctx.arc(0, drawY + drawH * 0.48, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Animated burning fire tongues + curling damage smoke when HP < 65%
        if (b.hp < b.maxHp * 0.65) {
          const sev = 1 - b.hp / Math.max(1, b.maxHp * 0.65);
          const fireCount = sev > 0.5 ? 3 : 2;
          for (let f = 0; f < fireCount; f += 1) {
            const fx = (f - (fireCount - 1) * 0.5) * 26 + Math.sin(b.id + f * 3) * 8;
            const fy = drawY + 26 + Math.cos(b.id + f * 5) * 14;
            const flick = 0.8 + Math.sin(nowSec * 22 + b.id + f * 2.1) * 0.28;
            const fr = (11 + sev * 7) * flick;
            ctx.fillStyle = 'rgba(234, 88, 12, 0.85)';
            ctx.beginPath();
            ctx.arc(fx, fy, fr, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(254, 240, 138, 0.92)';
            ctx.beginPath();
            ctx.arc(fx, fy - 2, fr * 0.52, 0, Math.PI * 2);
            ctx.fill();
          }
          if (smokeSprite) {
            const drift = ((nowSec * 1.2 + b.id) % 1);
            ctx.globalAlpha = (1 - drift) * 0.62;
            const ss = 34 + drift * 32;
            ctx.drawImage(smokeSprite, -ss / 2 + drift * 16, drawY + 14 - drift * 38, ss, ss);
            ctx.globalAlpha = 1;
          }
        }

        if (b.hp < b.maxHp) {
          const ratio = b.hp / Math.max(1, b.maxHp);
          const barW = b.w * 0.78;
          const barY = drawY - 10;
          ctx.fillStyle = INK;
          ctx.fillRect(-barW / 2 - 1, barY - 1, barW + 2, 8);
          ctx.fillStyle = ratio > 0.45 ? '#ffd039' : '#eb454b';
          ctx.fillRect(-barW / 2, barY, barW * ratio, 6);
        }
      } else {
        ctx.fillStyle = pal.building;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.fillRect(-hw, -hh, b.w, b.h);
        ctx.strokeRect(-hw, -hh, b.w, b.h);
      }

      ctx.restore();
    }
  }

  private drawBuildingRuins(b: Building, nowSec: number, smokeSprite: (CanvasImageSource & { width: number; height: number }) | null): void {
    const ctx = this.ctx;
    const rad = Math.max(b.w, b.h) * 0.56;
    const rot = ((b.seed % 12) - 6) * 0.12;

    ctx.save();
    ctx.rotate(rot);

    const isCyber = this.faction.projectile.shell === '#28bde7';
    const isAlien = this.faction.projectile.shell === '#b46adf';

    // 1. Deep radial biome-matched scorched crater
    const scorch = ctx.createRadialGradient(0, 0, 6, 0, 0, rad * 1.12);
    if (isAlien) {
      scorch.addColorStop(0, 'rgba(18, 8, 32, 0.94)');
      scorch.addColorStop(0.42, 'rgba(42, 18, 66, 0.84)');
      scorch.addColorStop(0.74, 'rgba(44, 150, 96, 0.34)');
      scorch.addColorStop(1, 'rgba(30, 14, 48, 0)');
    } else if (isCyber) {
      scorch.addColorStop(0, 'rgba(6, 10, 24, 0.94)');
      scorch.addColorStop(0.46, 'rgba(18, 28, 56, 0.86)');
      scorch.addColorStop(0.76, 'rgba(36, 130, 178, 0.32)');
      scorch.addColorStop(1, 'rgba(14, 22, 44, 0)');
    } else {
      scorch.addColorStop(0, 'rgba(15, 20, 30, 0.94)');
      scorch.addColorStop(0.46, 'rgba(38, 43, 52, 0.84)');
      scorch.addColorStop(0.76, 'rgba(71, 82, 95, 0.42)');
      scorch.addColorStop(1, 'rgba(71, 82, 95, 0)');
    }
    ctx.fillStyle = scorch;
    ctx.beginPath();
    ctx.arc(0, 0, rad * 1.12, 0, Math.PI * 2);
    ctx.fill();

    // 2. Radial fracture cracks / acid veins / circuit fractures
    ctx.strokeStyle = isAlien
      ? 'rgba(74, 222, 128, 0.44)'
      : isCyber
        ? 'rgba(56, 232, 255, 0.42)'
        : 'rgba(18, 27, 45, 0.55)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 7; i += 1) {
      const a = b.seed * 0.3 + i * (Math.PI * 2 / 7);
      const len = rad * (0.75 + (i % 3) * 0.16);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 14, Math.sin(a) * 14);
      ctx.lineTo(Math.cos(a + 0.12) * len * 0.58, Math.sin(a + 0.12) * len * 0.58);
      ctx.lineTo(Math.cos(a - 0.08) * len, Math.sin(a - 0.08) * len);
      ctx.stroke();
    }

    const sprite = this.buildingSprite(b);
    if (sprite) {
      ctx.save();
      ctx.globalAlpha = 0.78;
      const burst = 1 - b.collapseTimer / 0.35;
      for (let i = 0; i < 8; i++) {
        ctx.rotate(Math.PI / 4);
        const source = (i + b.seed) % 9;
        const size = rad * (0.62 - 0.22 * burst);
        ctx.drawImage(sprite, (source % 3) * sprite.width / 3, Math.floor(source / 3) * sprite.height / 3,
          sprite.width / 3, sprite.height / 3, rad * (0.12 + burst * (0.14 + 0.12 * (i % 3))), -size / 2, size, size);
      }
      ctx.restore();
    }
    if (b.poi) { ctx.restore(); return; }

    // 3. Biome-native shattered structural debris (chitin shards / cyber server plates / steel-concrete rubble)
    if (isAlien) {
      // Glowing emerald acid crater pool + shattered obsidian-violet chitin shards
      ctx.fillStyle = 'rgba(52, 211, 153, 0.36)';
      ctx.beginPath();
      ctx.ellipse(2, 0, rad * 0.42, rad * 0.30, 0.4, 0, Math.PI * 2);
      ctx.fill();
      const shards = [
        [-28, -18, 22, 12, 0.35, '#6b21a8', '#3b0764'],
        [18, -22, 24, 13, -0.45, '#7e22ce', '#3b0764'],
        [-24, 18, 25, 11, -0.25, '#581c87', '#2e1065'],
        [16, 16, 20, 12, 0.55, '#6b21a8', '#2e1065'],
        [4, -4, 15, 9, 0.85, '#22c55e', '#15803d'],
      ] as const;
      for (const [cx, cy, cw, ch, ca, topCol, sideCol] of shards) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ca);
        ctx.fillStyle = sideCol;
        ctx.beginPath();
        ctx.moveTo(-cw * 0.5, 0); ctx.lineTo(0, -ch * 0.65); ctx.lineTo(cw * 0.55, 2); ctx.lineTo(-4, ch * 0.65);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = topCol;
        ctx.strokeStyle = 'rgba(18, 12, 32, 0.82)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-cw * 0.45, -2); ctx.lineTo(2, -ch * 0.55); ctx.lineTo(cw * 0.5, 0); ctx.lineTo(-2, ch * 0.48);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    } else {
      const chunks = isCyber
        ? ([
          [-32, -20, 28, 16, 0.25, '#263252', '#121930'],
          [14, -26, 26, 18, -0.35, '#2e3c62', '#141c36'],
          [-26, 16, 30, 15, -0.22, '#222d4a', '#10162b'],
          [16, 14, 24, 18, 0.42, '#2a3759', '#131b33'],
          [-6, -6, 20, 13, 0.7, '#34446b', '#17213d'],
          [24, -6, 15, 11, -0.5, '#0891b2', '#164e63'],
          [-22, 2, 14, 10, 0.4, '#a21caf', '#581c87'],
        ] as const)
        : ([
          [-34, -22, 30, 18, 0.25, '#8c99a6', '#525f6e'],
          [14, -28, 28, 20, -0.35, '#9aa7b4', '#5c6a78'],
          [-28, 16, 32, 16, -0.22, '#7d8a97', '#485463'],
          [16, 14, 26, 20, 0.42, '#8b98a6', '#53606e'],
          [-8, -6, 22, 14, 0.7, '#64748b', '#334155'],
          [26, -6, 16, 12, -0.5, '#a8553b', '#6b2c1a'],
          [-24, 2, 15, 11, 0.4, '#b86246', '#73311e'],
        ] as const);

      for (const [cx, cy, cw, ch, ca, topCol, sideCol] of chunks) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ca);
        ctx.fillStyle = 'rgba(12, 18, 28, 0.42)';
        ctx.fillRect(-cw / 2 + 3, -ch / 2 + 4, cw, ch);
        ctx.fillStyle = sideCol;
        ctx.fillRect(-cw / 2, -ch / 2 + 3, cw, ch);
        ctx.fillStyle = topCol;
        ctx.strokeStyle = isCyber ? 'rgba(56, 232, 255, 0.42)' : 'rgba(18, 27, 45, 0.72)';
        ctx.lineWidth = 1.6;
        ctx.fillRect(-cw / 2, -ch / 2, cw, ch - 3);
        ctx.strokeRect(-cw / 2, -ch / 2, cw, ch - 3);
        ctx.restore();
      }
    }

    // 4. Exposed rebar / severed fiber cables / crystal splinters
    ctx.strokeStyle = isAlien ? '#4ade80' : isCyber ? '#22d3ee' : '#334155';
    ctx.lineWidth = isAlien || isCyber ? 1.8 : 2.2;
    ctx.lineCap = 'round';
    for (let r = 0; r < 5; r += 1) {
      const a = r * 1.25 + b.seed;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 8, Math.sin(a) * 8);
      ctx.lineTo(Math.cos(a + 0.2) * 28, Math.sin(a + 0.2) * 28);
      ctx.stroke();
    }
    ctx.fillStyle = isAlien ? '#86efac' : isCyber ? '#e879f9' : '#cbd5e1';
    for (let d = 0; d < 10; d += 1) {
      const a = d * 2.3 + b.seed;
      const dist = 16 + ((d * 19 + b.seed) % 34);
      ctx.fillRect(Math.cos(a) * dist, Math.sin(a) * dist, 3.5, 3);
    }

    // 5. Pulsing smoldering embers (magma orange / cyan plasma spark / emerald bio-glow)
    const emberPulse = 0.55 + 0.45 * Math.sin(nowSec * 6.5 + b.id);
    ctx.fillStyle = isAlien
      ? `rgba(74, 222, 128, ${0.78 * emberPulse})`
      : isCyber
        ? `rgba(56, 232, 255, ${0.80 * emberPulse})`
        : `rgba(249, 115, 22, ${0.72 * emberPulse})`;
    ctx.beginPath();
    ctx.arc(-6, 4, 5.5, 0, Math.PI * 2);
    ctx.arc(10, -8, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isAlien
      ? `rgba(220, 252, 231, ${0.88 * emberPulse})`
      : isCyber
        ? `rgba(244, 114, 246, ${0.88 * emberPulse})`
        : `rgba(254, 240, 138, ${0.85 * emberPulse})`;
    ctx.beginPath();
    ctx.arc(-6, 4, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (smokeSprite) {
      const drift = (nowSec * 0.48 + b.id * 0.37) % 1;
      ctx.save();
      ctx.globalAlpha = Math.sin(drift * Math.PI) * 0.36;
      const ss = 32 + drift * 34;
      ctx.drawImage(smokeSprite, -ss / 2 + drift * 12, -16 - drift * 36, ss, ss);
      ctx.restore();
    }
  }

  private drawTarget(engine: GameEngine, time: number) {
    const ctx = this.ctx;
    let target: Enemy | undefined;
    let best = Infinity;
    for (const e of engine.combat.enemies) {
      const pt = engine.worldToScreen(e.x, e.y);
      if (pt.x < 34 || pt.x > engine.viewWidth - 34 || pt.y < 60 || pt.y > engine.viewHeight) continue;
      const priority = e.id === engine.combat.focusTargetId ? -2 : e.kind === 'boss' ? -1 :
        Math.hypot(e.x - engine.serpent.headX, e.y - engine.serpent.headY);
      if (priority < best) { best = priority; target = e; }
    }
    if (!target) return;
    ctx.save();
    const hudTopClear = engine.viewHeight > engine.viewWidth ? 186 : 132;
    const headOffset = target.elite ? 58 : target.kind === 'boss' ? 48 : 28;
    const y = Math.max(engine.visibleWorldRect.top + hudTopClear / engine.cameraZoom, target.y - target.radius - headOffset);
    ctx.translate(target.x, y + Math.sin(time * 6) * 5);
    ctx.textAlign = 'center'; ctx.font = '900 29px system-ui';
    ctx.lineJoin = 'round'; ctx.strokeStyle = '#fff6df'; ctx.lineWidth = 6; ctx.strokeText('目标', 0, -35);
    ctx.fillStyle = '#df0921'; ctx.fillText('目标', 0, -35);
    ctx.beginPath(); ctx.moveTo(-17, -26); ctx.lineTo(17, -26); ctx.lineTo(0, 1); ctx.closePath();
    ctx.strokeStyle = '#8c0019'; ctx.lineWidth = 6; ctx.stroke(); ctx.fill();
    ctx.strokeStyle = '#fff1dc'; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
  }

  private drawAirdrops(drops: readonly AirdropCore[], engine: GameEngine, nowSec: number): void {
    const ctx = this.ctx;
    if (drops.length === 0) return;

    // Precompute which supply colors can immediately form a triple-merge upgrade!
    const t1Hints = engine.serpent.findLegalTripleColors(1);
    const t2Hints = engine.serpent.findLegalTripleColors(2);
    const tripleT1 = new Set([...t1Hints.damagedTriples, ...t1Hints.triples]);
    const tripleT2 = new Set([...t2Hints.damagedTriples, ...t2Hints.triples]);
    const badges: { x: number; y: number; w: number }[] = [];

    const skin = engine.activeSerpent;
    for (const d of drops) {
      if (engine.drag?.active && engine.drag.source === 'airdrop' && engine.drag.sourceIndexOrId === d.id) continue;
      const pal = CORE_PALETTE[d.color];
      const r = d.tier === 2 ? 25 : 22;
      const lifeRatio = Math.max(0, Math.min(1, d.ttl / Math.max(1, d.maxTtl)));
      const age = Math.max(0, d.maxTtl - d.ttl);
      const isTripleReady = d.tier === 2 ? tripleT2.has(d.color) : tripleT1.has(d.color);

      ctx.save();
      ctx.translate(d.x, d.y);

      // 1. Brief 0.85s landing drop-beam & sonar ripple (catches peripheral vision on arrival, zero lasting clutter!)
      if (age < 0.85) {
        const p = age / 0.85;
        const fade = (1 - p) * (1 - p);
        const beamW = (1 - p * 0.85) * 18 + 2;
        const beamH = 190 * (1 - p * 0.45);
        const beamGrad = ctx.createLinearGradient(0, 0, 0, -beamH);
        beamGrad.addColorStop(0, d.golden || isTripleReady ? `rgba(253, 224, 71, ${(0.55 * fade).toFixed(3)})` : pal.light);
        beamGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.save();
        ctx.globalAlpha = fade * 0.85;
        ctx.fillStyle = beamGrad;
        ctx.fillRect(-beamW / 2, -beamH, beamW, beamH);
        ctx.strokeStyle = d.golden || isTripleReady ? '#fde047' : pal.light;
        ctx.lineWidth = 2.6 * (1 - p * 0.5);
        ctx.beginPath();
        ctx.arc(0, 0, r + 10 + p * 54, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 2. High-contrast dark backing halo so the supply pod pops cleanly above fireballs & neon shields
      const contrastGrad = ctx.createRadialGradient(0, 0, r * 0.45, 0, 0, r + 22);
      contrastGrad.addColorStop(0, 'rgba(6, 12, 24, 0.72)');
      contrastGrad.addColorStop(0.62, 'rgba(6, 12, 24, 0.36)');
      contrastGrad.addColorStop(1, 'rgba(6, 12, 24, 0)');
      ctx.fillStyle = contrastGrad;
      ctx.beginPath();
      ctx.arc(0, 0, r + 22, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(18,27,45,.36)';
      ctx.beginPath(); ctx.ellipse(15, 28 + d.dropHeight, 25, 14, 0, 0, Math.PI * 2); ctx.fill();

      // 3. Subtle pulsing golden triple-ready outer arc when this core can immediately trigger ★2/★3 merge!
      if (isTripleReady || d.golden) {
        const pulse = 0.65 + 0.35 * Math.sin(nowSec * 7 + d.id);
        ctx.save();
        ctx.rotate(nowSec * 1.4);
        ctx.strokeStyle = `rgba(253, 224, 71, ${(0.45 + pulse * 0.45).toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([10, 7]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 14.5 + pulse * 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      if (d.source === 'spire' || d.color === 'orange' || d.color === 'purple' || d.color === 'green') {
        this.prismRing(r + 14, nowSec);
      }

      // 4. Separate outer remaining-lifetime progress arc (never recolors the inner primary color ring!)
      ctx.strokeStyle = 'rgba(10, 16, 30, 0.72)';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.arc(0, 0, r + 10.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = d.phase === 'expiring' ? '#ff5555' : d.golden ? '#ffd84c' : pal.light;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, r + 10.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * lifeRatio);
      ctx.stroke();

      // 5. High-contrast dark disc + saturated inner color backlight + crisp outer color ring (instant 0.1s recognition on Cyber/Mobile!)
      ctx.fillStyle = 'rgba(8, 13, 25, 0.94)';
      ctx.beginPath();
      ctx.arc(0, 0, r + 6, 0, Math.PI * 2);
      ctx.fill();
      const innerTint = ctx.createRadialGradient(0, 0, r * 0.25, 0, 0, r + 5.5);
      innerTint.addColorStop(0, pal.main + '66');
      innerTint.addColorStop(0.68, pal.main + '38');
      innerTint.addColorStop(1, pal.main + '18');
      ctx.fillStyle = innerTint;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5.8;
      ctx.stroke();
      ctx.strokeStyle = pal.main;
      ctx.lineWidth = 3.8;
      ctx.stroke();

      ctx.save();
      ctx.rotate(thrusterAngle(d, nowSec));
      if (d.phase === 'expiring') ctx.globalAlpha = 0.72 + 0.27 * Math.sin(nowSec * 16);
      for (const x of [-14, 14]) {
        const length = 18 + Math.sin(nowSec * 35 + x) * 4.5;
        ctx.fillStyle = INK; ctx.fillRect(x - 6, 8, 12, 16);
        ctx.fillStyle = skin === 'alien' ? '#6b21a8' : skin === 'cyber' ? '#334155' : '#abbfda';
        ctx.fillRect(x - 4.5, 13, 9, 9);
        ctx.fillStyle = pal.main;
        ctx.beginPath(); ctx.moveTo(x - 5, 24); ctx.lineTo(x, 24 + length); ctx.lineTo(x + 5, 24); ctx.fill();
        ctx.fillStyle = '#fff5bf'; ctx.fillRect(x - 2.5, 24, 5, 9);
      }
      this.drawFloatingCoreOrb(0, 0, r, d.color, d.tier, d.golden, false, skin);
      ctx.restore();

      // 6. Redundant micro shape tick at top of color ring (triangle=red, twin-bar=yellow, shield crest / blue bolt)
      ctx.save();
      ctx.translate(0, -(r + 5.5));
      ctx.fillStyle = pal.light;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      if (d.color === 'red' || d.color === 'orange') {
        ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(4.5, 2.5); ctx.lineTo(-4.5, 2.5); ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else if (d.color === 'yellow' || d.color === 'green') {
        ctx.fillRect(-4.5, -2.5, 3, 5.5); ctx.strokeRect(-4.5, -2.5, 3, 5.5);
        ctx.fillRect(1.5, -2.5, 3, 5.5); ctx.strokeRect(1.5, -2.5, 3, 5.5);
      } else if (d.color === 'blue') {
        ctx.beginPath(); ctx.moveTo(3, -6); ctx.lineTo(-4, 1); ctx.lineTo(0, 1);
        ctx.lineTo(-2, 6); ctx.lineTo(5, -1); ctx.lineTo(1, -1); ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else if (d.color === 'shield') {
        ctx.beginPath(); ctx.moveTo(-5, -4); ctx.lineTo(5, -4); ctx.lineTo(4, 2);
        ctx.lineTo(0, 5); ctx.lineTo(-4, 2); ctx.closePath(); ctx.fill(); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(0, -4.5); ctx.lineTo(4.2, 0); ctx.lineTo(0, 4.5); ctx.lineTo(-4.2, 0); ctx.closePath();
        ctx.fill(); ctx.stroke();
      }
      ctx.restore();

      // Always-upright crisp faction role badge directly below the supply pod (always keep blue/shield distinct!)
      const tag = d.source === 'boss' ? 'BOSS ' : d.source === 'vault' ? '金库 ' : d.source === 'spire' ? '尖塔 ' : '';
      const shortLabel = getSerpentShortLabel(skin, d.color);
      const role = d.color === 'shield' || d.color === 'blue' ? shortLabel : (tag && drops.length > 4 ? '' : shortLabel);
      const badgeText = (tag + (d.golden ? `★${d.tier} ` : '') + role).trim();
      ctx.font = '900 13px system-ui, sans-serif';
      const bw = Math.max(44, ctx.measureText(badgeText).width + 14);
      const bx = -bw / 2;
      const offset = [r + 21, -r - 21, r + 7, -r - 7].find(dy => {
        const y = d.y + dy;
        return !badges.some(b => Math.abs(b.y - y) < 24 && Math.abs(b.x - d.x) < (b.w + bw) / 2 + 3)
          && !drops.some(other => d !== other && Math.abs(other.y - y) < 42 && Math.abs(other.x - d.x) < bw / 2 + 26);
      });
      if (offset === undefined) { ctx.restore(); continue; }
      badges.push({ x: d.x, y: d.y + offset, w: bw });
      const by = offset - 10;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
      ctx.strokeStyle = d.golden || isTripleReady ? '#ffd84c' : pal.light;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.rect(bx, by, bw, 20);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = d.golden || isTripleReady ? '#fde047' : '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(badgeText, 0, by + 14.5);

      ctx.restore();
    }
  }

  /**
   * Minimal edge-pinned directional dot + chevron shown ONLY while a catching-up supply pod
   * is momentarily outside the visible safe viewport (zero clutter during normal combat!).
   */
  private drawOffscreenAirdropPointers(drops: readonly AirdropCore[], engine: GameEngine, nowSec: number): void {
    if (drops.length === 0 || engine.phase !== 'playing') return;
    const ctx = this.ctx;
    const vw = engine.viewWidth;
    const vh = engine.viewHeight;
    const topSafe = vh > vw ? 132 : 82;
    const pad = 28;

    for (const d of drops) {
      if (engine.drag?.active && engine.drag.source === 'airdrop' && engine.drag.sourceIndexOrId === d.id) continue;
      const sp = engine.worldToScreen(d.x, d.y);
      const isOff = sp.x < 18 || sp.x > vw - 18 || sp.y < topSafe - 16 || sp.y > vh - 18;
      if (!isOff) continue;

      const cx = vw * 0.5;
      const cy = (topSafe + vh) * 0.5;
      const dx = sp.x - cx;
      const dy = sp.y - cy;
      const ang = Math.atan2(dy, dx);

      // Intersect ray from viewport center with safe inner rectangle
      const halfW = vw * 0.5 - pad;
      const halfH = (vh - topSafe) * 0.5 - pad;
      const scaleX = Math.abs(dx) > 0.001 ? halfW / Math.abs(dx) : Infinity;
      const scaleY = Math.abs(dy) > 0.001 ? halfH / Math.abs(dy) : Infinity;
      const k = Math.min(scaleX, scaleY);
      const px = cx + dx * k;
      const py = cy + dy * k;

      const pal = CORE_PALETTE[d.color];
      const pulse = 0.85 + 0.15 * Math.sin(nowSec * 9 + d.id);

      ctx.save();
      ctx.translate(px, py);
      ctx.scale(pulse, pulse);

      // Crisp dark-backed circular dot
      ctx.fillStyle = 'rgba(10, 17, 32, 0.92)';
      ctx.strokeStyle = d.golden ? '#fde047' : pal.light;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = pal.main;
      ctx.beginPath();
      ctx.arc(0, 0, 6.2, 0, Math.PI * 2);
      ctx.fill();

      // Tiny directional chevron pointing outward toward the approaching supply
      ctx.rotate(ang);
      ctx.fillStyle = d.golden ? '#fde047' : '#ffffff';
      ctx.beginPath();
      ctx.moveTo(19, 0);
      ctx.lineTo(13, -5);
      ctx.lineTo(13, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private drawFloatingCoreOrb(x: number, y: number, r: number, color: CoreColor, tier: 1 | 2 | 3, golden = false, showStars = true, skin: ThemeId = 'industrial'): void {
    const ctx = this.ctx;
    const pal = CORE_PALETTE[color];
    const podSp = spriteRegistry.get(getPodSpriteKey(skin, color)) ?? spriteRegistry.get(POD_SPRITE[color]);
    const turretKey = getTurretSpriteKey(skin, color);
    const turretSp = turretKey ? (spriteRegistry.get(turretKey) ?? spriteRegistry.get(TURRET_SPRITE[color]!)) : null;

    ctx.save();
    ctx.translate(x, y);

    // Golden or faction-matched dark backing frame
    ctx.fillStyle = golden ? '#facc15' : skin === 'alien' ? '#2e1065' : skin === 'cyber' ? '#0f172a' : '#334155';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      const px = Math.cos(a) * (r + 3.5);
      const py = Math.sin(a) * (r + 3.5);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (podSp) {
      const podSize = r * (skin === 'industrial' ? 2.25 : 2.32);
      ctx.drawImage(podSp, -podSize / 2, -podSize / 2, podSize, podSize);
      if (turretSp) {
        ctx.save();
        ctx.rotate(-0.62);
        const ts = r * (skin === 'industrial' ? 2.35 : 2.02);
        ctx.drawImage(turretSp, -ts * turretPivot(skin, color, 0.44), -ts / 2, ts, ts);
        ctx.restore();
      }
    } else {
      // Crisp fallback when sprites haven't finished loading yet
      const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.32, 2, 0, 0, r);
      grad.addColorStop(0, pal.light);
      grad.addColorStop(0.5, pal.main);
      grad.addColorStop(1, pal.dark);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    if (showStars && tier > 1) {
      ctx.fillStyle = '#ffd84c';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      ctx.font = '900 13px system-ui';
      ctx.textAlign = 'center';
      ctx.strokeText(`★${tier}`, 0, -r - 7);
      ctx.fillText(`★${tier}`, 0, -r - 7);
    }
    ctx.restore();
  }

  private drawProjectiles({ projectiles, tracers }: FrameVisuals, skin: ThemeId, left: number, right: number, top: number, bottom: number): void {
    const ctx = this.ctx;
    for (const p of projectiles) {
      if (p.x < left - 50 || p.x > right + 50 || p.y < top - 50 || p.y > bottom + 50) continue;
      const ang = Math.atan2(p.vy, p.vx);
      const tint = this.faction.projectile;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang + Math.PI / 2);

      const count = tracers.get(p);
      if (count) {
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, Math.min(92, 42 + count * 9));
        ctx.strokeStyle = skin === 'cyber' ? '#38e8ff88' : skin === 'alien' ? '#84cc1688' : '#ffa91688';
        ctx.lineWidth = Math.min(12, 5 + count); ctx.stroke();
        ctx.strokeStyle = skin === 'cyber' ? '#e0faff' : skin === 'alien' ? '#ecfccb' : '#fff8af';
        ctx.lineWidth = 3; ctx.stroke();
      }

      // Dense 3+ parallel enemy volleys: crisp dark-outlined AP shells tinted per biome (zero glaring stack!)
      if (!p.fromPlayer && p.denseVolley) {
        const tailLen = 15;
        const wake = ctx.createLinearGradient(0, 4, 0, 4 + tailLen);
        wake.addColorStop(0, `${tint.shell}7a`);
        wake.addColorStop(0.6, `${tint.missile}38`);
        wake.addColorStop(1, `${tint.missile}00`);
        ctx.fillStyle = wake;
        ctx.beginPath();
        ctx.moveTo(-2.6, 4);
        ctx.lineTo(0, 4 + tailLen);
        ctx.lineTo(2.6, 4);
        ctx.closePath();
        ctx.fill();

        const r = Math.max(3.6, Math.min(5.2, p.radius * 0.88));
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.95);
        ctx.quadraticCurveTo(r * 0.92, -r * 0.35, r * 0.72, r * 1.15);
        ctx.lineTo(-r * 0.72, r * 1.15);
        ctx.quadraticCurveTo(-r * 0.92, -r * 0.35, 0, -r * 1.95);
        ctx.closePath();
        ctx.fillStyle = p.kind === 'enemy_missile' ? tint.missile : tint.shell;
        ctx.fill();
        ctx.lineWidth = 1.7;
        ctx.strokeStyle = INK;
        ctx.stroke();

        ctx.fillStyle = tint.core;
        ctx.beginPath();
        ctx.ellipse(0, -r * 0.45, r * 0.34, r * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }

      // Per-Serpent Procedural 6-Color Player Ordnance (0 KB extra textures, zero shadowBlur!)
      if (p.fromPlayer && skin !== 'industrial') {
        if (skin === 'cyber') {
          if (p.kind === 'shell') {
            // Cyber Red Twin-Rail Ion Micro-Missile (parallel cyan-crimson energy rails + angular warhead)
            for (const sx of [-4.2, 4.2]) {
              const rg = ctx.createLinearGradient(sx, 2, sx, 34);
              rg.addColorStop(0, 'rgba(56, 232, 255, 0.88)');
              rg.addColorStop(0.5, 'rgba(239, 68, 68, 0.55)');
              rg.addColorStop(1, 'rgba(56, 232, 255, 0)');
              ctx.strokeStyle = rg;
              ctx.lineWidth = 2.2;
              ctx.beginPath(); ctx.moveTo(sx, 2); ctx.lineTo(sx, 34); ctx.stroke();
            }
            ctx.fillStyle = '#0f172a';
            ctx.strokeStyle = INK;
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(0, -16); ctx.lineTo(6.5, -2); ctx.lineTo(4.5, 11); ctx.lineTo(0, 8); ctx.lineTo(-4.5, 11); ctx.lineTo(-6.5, -2);
            ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#f87171';
            ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(3.2, -1); ctx.lineTo(0, 6); ctx.lineTo(-3.2, -1); ctx.closePath(); ctx.fill();
            ctx.fillStyle = '#e0faff';
            ctx.beginPath(); ctx.ellipse(0, -5, 1.5, 5, 0, 0, Math.PI * 2); ctx.fill();
          } else if (p.kind === 'flame') {
            // Cyber Orange Twin-Layered Plasma Arc Bolt (crisp inner cyan-gold plasma core)
            const pg = ctx.createLinearGradient(0, -10, 0, 26);
            pg.addColorStop(0, '#fff7ed'); pg.addColorStop(0.35, '#fb923c'); pg.addColorStop(1, 'rgba(249, 115, 22, 0)');
            ctx.fillStyle = pg;
            ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(8, 2); ctx.lineTo(0, 26); ctx.lineTo(-8, 2); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = '#67e8f9';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(0, -11); ctx.lineTo(3.5, -2); ctx.lineTo(-3.5, 6); ctx.lineTo(0, 15);
            ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.ellipse(0, -4, 2.6, 5.5, 0, 0, Math.PI * 2); ctx.fill();
          } else {
            // Cyber Yellow Razor-Thin Twin-Rail Railgun Needle (parallel precision light tracks!)
            const lg = ctx.createLinearGradient(0, -14, 0, 26);
            lg.addColorStop(0, '#ffffff'); lg.addColorStop(0.35, '#fde047'); lg.addColorStop(1, 'rgba(56, 232, 255, 0)');
            ctx.strokeStyle = 'rgba(56, 232, 255, 0.72)';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(-3.2, -4); ctx.lineTo(-3.2, 20);
            ctx.moveTo(3.2, -4); ctx.lineTo(3.2, 20);
            ctx.stroke();
            ctx.fillStyle = lg;
            ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(2.8, 0); ctx.lineTo(0, 24); ctx.lineTo(-2.8, 0); ctx.closePath(); ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(-1, -13, 2, 13);
          }
          ctx.restore();
          continue;
        }

        // Alien Leviathan Organic Bio-Ordnance (chitin spore pods, barbed venom needles, caustic acid globs!)
        if (p.kind === 'shell') {
          const isGreenSpore = p.color === 'green';
          const mainCol = isGreenSpore ? '#22c55e' : '#ef4444';
          const rimCol = isGreenSpore ? '#d9f99d' : '#fca5a5';
          const darkCol = isGreenSpore ? '#14532d' : '#581c87';
          // Sinuous mucous filament tail
          ctx.strokeStyle = isGreenSpore ? 'rgba(74, 222, 128, 0.72)' : 'rgba(248, 113, 113, 0.70)';
          ctx.lineWidth = 2.6;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(0, 6);
          ctx.quadraticCurveTo(Math.sin(p.id * 3 + p.ttl * 28) * 6, 17, 0, 30);
          ctx.stroke();
          // Pointed chitin bio-egg pod
          ctx.fillStyle = darkCol;
          ctx.strokeStyle = INK;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(0, -16);
          ctx.bezierCurveTo(8, -7, 7, 7, 0, 11);
          ctx.bezierCurveTo(-7, 7, -8, -7, 0, -16);
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = mainCol;
          ctx.beginPath(); ctx.ellipse(0, -2, 4.2, 7.2, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = rimCol;
          ctx.beginPath(); ctx.ellipse(-1, -5, 1.8, 3.6, 0, 0, Math.PI * 2); ctx.fill();
        } else if (p.kind === 'flame') {
          // Alien Orange Caustic Acid Glob + trailing droplets (no soap bubbles!)
          const ag = ctx.createLinearGradient(0, -12, 0, 24);
          ag.addColorStop(0, '#fef08a'); ag.addColorStop(0.4, '#f97316'); ag.addColorStop(1, 'rgba(132, 204, 22, 0)');
          ctx.fillStyle = ag;
          ctx.beginPath();
          ctx.moveTo(0, -14); ctx.quadraticCurveTo(8, -2, 3, 16); ctx.lineTo(0, 24); ctx.lineTo(-3, 16); ctx.quadraticCurveTo(-8, -2, 0, -14);
          ctx.closePath(); ctx.fill();
          ctx.strokeStyle = '#4c1d95';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = '#bef264';
          ctx.beginPath(); ctx.ellipse(0, -5, 2.4, 4.8, 0, 0, Math.PI * 2); ctx.fill();
        } else {
          // Alien Yellow Barbed Venom Needle + slim glowing organic tail
          ctx.strokeStyle = 'rgba(163, 230, 53, 0.70)';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(0, 4);
          ctx.quadraticCurveTo(Math.sin(p.id * 5 + p.ttl * 30) * 3.5, 12, 0, 21);
          ctx.stroke();
          ctx.fillStyle = '#facc15';
          ctx.strokeStyle = '#3b0764';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(0, -15); ctx.lineTo(3.8, -1); ctx.lineTo(1.4, 1); ctx.lineTo(2.8, 7);
          ctx.lineTo(0, 5); ctx.lineTo(-2.8, 7); ctx.lineTo(-1.4, 1); ctx.lineTo(-3.8, -1);
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#fef9c3';
          ctx.fillRect(-0.9, -11, 1.8, 8);
        }
        ctx.restore();
        continue;
      }

      // Luminous glowing trails preserved for Industrial player projectiles + enemy single/2-shot ordnance & missiles!
      if (!p.fromPlayer) {
        const isMissile = p.kind === 'enemy_missile';
        const tailLen = isMissile ? 38 : 26;
        if (isMissile) {
          for (let s = 0; s < 3; s += 1) {
            const sy = 16 + s * 10;
            const sr = 4.5 + s * 2.8;
            ctx.fillStyle = s === 0 ? `${tint.missile}7a` : `rgba(60, 74, 94, ${(0.40 - s * 0.1).toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(Math.sin(p.id * 7 + s * 2.3) * 2.2, sy, sr, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        const grad = ctx.createLinearGradient(0, -2, 0, tailLen);
        grad.addColorStop(0, tint.core);
        grad.addColorStop(0.28, isMissile ? tint.missile : tint.shell);
        grad.addColorStop(0.68, `${tint.missile}70`);
        grad.addColorStop(1, `${tint.missile}00`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(isMissile ? -5.8 : -4.0, 0);
        ctx.lineTo(0, tailLen);
        ctx.lineTo(isMissile ? 5.8 : 4.0, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#fffbeb';
        ctx.beginPath();
        ctx.moveTo(isMissile ? -2.2 : -1.6, -1);
        ctx.lineTo(0, tailLen * 0.42);
        ctx.lineTo(isMissile ? 2.2 : 1.6, -1);
        ctx.closePath();
        ctx.fill();
      } else {
        const tailLen = p.kind === 'shell' ? 28 : p.kind === 'flame' ? 22 : 20;
        const glowColor = p.kind === 'shell' ? 'rgba(255, 120, 45, 0.72)' : p.kind === 'flame' ? 'rgba(251, 146, 60, 0.75)' : 'rgba(254, 240, 138, 0.78)';
        ctx.fillStyle = glowColor;
        ctx.beginPath();
        ctx.moveTo(-4, 2); ctx.lineTo(0, tailLen); ctx.lineTo(4, 2);
        ctx.closePath();
        ctx.fill();
      }

      let key: SpriteKey = 'bullet_yellow';
      let sw = 13;
      let sh = 26;
      if (!p.fromPlayer) {
        key = p.kind === 'enemy_missile' ? 'rocket_sm' : 'bullet_yellow';
        sw = p.kind === 'enemy_missile' ? 18 : 13;
        sh = p.kind === 'enemy_missile' ? 34 : 24;
      } else if (p.kind === 'shell') {
        key = 'rocket_red'; sw = 18; sh = 34;
      } else if (p.kind === 'flame') {
        key = 'shot_orange'; sw = 24; sh = 32;
      } else if (p.color === 'blue') {
        key = 'bullet_blue'; sw = 14; sh = 24;
      } else if (p.color === 'green') {
        key = 'bullet_green'; sw = 14; sh = 24;
      }

      const sp = spriteRegistry.get(key);
      if (sp) ctx.drawImage(sp, -sw / 2, -sh / 2, sw, sh);
      ctx.restore();
    }
  }

  private drawCoreGrenades(grenades: readonly CoreGrenade[], skin: ThemeId): void {
    const ctx = this.ctx;
    for (const g of grenades) {
      const t = Math.min(1, g.elapsed / Math.max(0.05, g.duration));
      const groundX = g.startX + (g.targetX - g.startX) * t;
      const groundY = g.startY + (g.targetY - g.startY) * t;

      ctx.save();
      ctx.strokeStyle = 'rgba(255, 129, 45, 0.85)';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(g.targetX, g.targetY, g.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = 'rgba(18, 27, 45, 0.34)';
      ctx.beginPath();
      ctx.ellipse(groundX, groundY, 18, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      this.drawFloatingCoreOrb(g.x, g.y, 18 + g.tier * 3, g.color, g.tier, true, true, skin);
      ctx.restore();
    }
  }

  private drawDragPreview(engine: GameEngine, nowSec: number): void {
    const drag = engine.drag;
    if (!drag || !drag.active) return;
    const ctx = this.ctx;
    const prev = drag.preview;
    const guide = !prev ? (drag.guide ?? null) : null;
    const activeTarget = prev ?? guide;
    const isLocked = prev !== null;
    const isFull = engine.serpent.segments.length >= MAX_SEGMENTS && drag.source !== 'segment';
    const parting = engine.serpent.getPartingState();

    ctx.save();
    // 1. Highlight ONLY the actual first-step merge participants for the active target (zero visual clutter!)
    if (activeTarget?.participantIds && activeTarget.participantIds.length > 0) {
      const accent = activeTarget.kind === 'mix' ? CORE_PALETTE[activeTarget.resultColor].light : '#ffd84c';
      for (const pid of activeTarget.participantIds) {
        const seg = engine.serpent.segments.find((s) => s.id === pid);
        if (!seg) continue;
        this.drawCandidateBracket(seg.x, seg.y, seg.radius + 6, accent, nowSec);
      }
    }

    // 2. Curved Flowing Dashed Tether + Clean Parted Docking Bay Ghost
    if (activeTarget) {
      const resPal = CORE_PALETTE[activeTarget.resultColor];
      const accent = activeTarget.kind === 'insert'
        ? '#5eeeff'
        : activeTarget.kind === 'mix'
          ? resPal.light
          : '#ffd84c';
      const targetX = isLocked && parting.gapIndex === activeTarget.insertIndex ? parting.x : activeTarget.worldX;
      const targetY = isLocked && parting.gapIndex === activeTarget.insertIndex ? parting.y : activeTarget.worldY;
      const sourceDist = Math.hypot(drag.worldX - targetX, drag.worldY - targetY);

      this.drawTacticalTether(drag.worldX, drag.worldY, targetX, targetY, resPal.main, accent, nowSec, isLocked);
      this.drawHolographicTargetSocket(
        targetX,
        targetY,
        accent,
        drag.color,
        activeTarget.spineAngle ?? engine.serpent.headAngle,
        nowSec,
        isLocked,
        isLocked ? parting.progress : 0,
        sourceDist,
        engine.activeSerpent,
      );
    }

    // 3. Elevated Dragged Core (lifted shadow + crisp bespoke HD pod under finger)
    ctx.fillStyle = 'rgba(10, 15, 28, 0.36)';
    ctx.beginPath();
    ctx.ellipse(drag.worldX + 10, drag.worldY + 20, 26, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    this.drawFloatingCoreOrb(drag.worldX, drag.worldY, 26, drag.color, drag.tier, drag.tier > 1, true, engine.activeSerpent);

    // 4. Compact Mecha Telemetry Pill (or explicit MAX_SEGMENTS Full Capacity notice!)
    if (activeTarget) {
      const resPal = CORE_PALETTE[activeTarget.resultColor];
      const accent = activeTarget.kind === 'insert'
        ? '#5eeeff'
        : activeTarget.kind === 'mix'
          ? resPal.light
          : '#ffd84c';
      const tx = isLocked && parting.gapIndex === activeTarget.insertIndex ? parting.x : activeTarget.worldX;
      const ty = isLocked && parting.gapIndex === activeTarget.insertIndex ? parting.y : activeTarget.worldY;
      this.drawTacticalTelemetryCard(engine, activeTarget, tx, ty, resPal.main, accent, isLocked, isFull);
    } else if (isFull) {
      this.drawMicroPill(drag.worldX, drag.worldY - 46, `蛇身已满 ${MAX_SEGMENTS}/${MAX_SEGMENTS} · 请拖至可合成位或拖出旧节腾位`, '#facc15', '#fef08a');
    } else if (drag.source === 'segment') {
      const blastR = [0, 112, 144, 180][drag.tier];
      ctx.fillStyle = 'rgba(235, 69, 75, 0.14)';
      ctx.strokeStyle = '#ff6b6b';
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.arc(drag.worldX, drag.worldY, blastR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      this.drawMicroPill(drag.worldX, drag.worldY - 46, '松手掷出核心手雷', '#ff6b6b', '#ffd84c');
    }

    ctx.restore();
  }

  /** Renders a sleek, glowing curved flowing dashed tether between the dragged core and target socket. */
  private drawTacticalTether(
    x1: number, y1: number, x2: number, y2: number,
    baseColor: string, accent: string, nowSec: number, locked: boolean, ghost = false,
  ): void {
    const ctx = this.ctx;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 44) return;

    // Trim endpoints cleanly to the outer edges of the dragged core and target socket
    const ux = dx / dist;
    const uy = dy / dist;
    const sx = x1 + ux * (ghost ? 0 : 26);
    const sy = y1 + uy * (ghost ? 0 : 26);
    const ex = x2 - ux * (ghost ? 0 : 22);
    const ey = y2 - uy * (ghost ? 0 : 22);
    const span = Math.hypot(ex - sx, ey - sy);
    if (span < 12) return;

    const nx = -uy;
    const ny = ux;
    const bowDir = ny < 0 ? 1 : -1;
    const bow = Math.min(42, Math.max(10, span * 0.14)) * bowDir;
    const cx = (sx + ex) * 0.5 + nx * bow;
    const cy = (sy + ey) * 0.5 + ny * bow;

    const dash = locked ? [11, 10] : [8, 12];
    const dashOffset = -nowSec * (locked ? 68 : 44);

    ctx.save();
    ctx.lineCap = 'round';

    // Layer 1: Soft translucent outer energy halo along the arc
    ctx.strokeStyle = baseColor;
    ctx.lineWidth = locked ? 10 : 6;
    ctx.globalAlpha = locked ? 0.22 : 0.12;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(cx, cy, ex, ey);
    ctx.stroke();

    // Layer 2: Subtle dark ink under-dash so the dashed line stays crisp on bright roads & shields
    ctx.setLineDash(dash);
    ctx.lineDashOffset = dashOffset;
    ctx.strokeStyle = INK;
    ctx.lineWidth = locked ? 6.2 : 4.6;
    ctx.globalAlpha = locked ? 0.65 : 0.38;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(cx, cy, ex, ey);
    ctx.stroke();

    // Layer 3: High-contrast glowing accent dashes flowing toward the target socket
    ctx.strokeStyle = accent;
    ctx.lineWidth = locked ? 3.4 : 2.4;
    ctx.globalAlpha = locked ? 0.96 : 0.68;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(cx, cy, ex, ey);
    ctx.stroke();

    // Layer 4: Fine bright inner core highlight when locked
    if (locked) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(cx, cy, ex, ey);
      ctx.stroke();
    }

    ctx.setLineDash([]);
    if (ghost) {
      // The fingertip follows the same quadratic as the dashes, pausing at each end.
      const phase = (nowSec % 1.9) / 1.9;
      const t = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, (phase - 0.14) / 0.68)));
      const u = 1 - t;
      const x = u*u*sx + 2*u*t*cx + t*t*ex;
      const y = u*u*sy + 2*u*t*cy + t*t*ey;
      const ring = (px: number, py: number, radius: number, color: string) => {
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.stroke();
      };
      ctx.globalAlpha = 0.9;
      ring(sx, sy, 35 + 4 * Math.sin(nowSec * 6), baseColor);
      ring(ex, ey, 16, accent);
      ctx.globalAlpha = Math.min(1, phase * 12, (1 - phase) * 12);
      const glow = ctx.createRadialGradient(x, y, 3, x, y, 32);
      glow.addColorStop(0, '#fff');
      glow.addColorStop(0.4, '#5eeeffcc');
      glow.addColorStop(1, '#22eaff00');
      ctx.fillStyle = glow;
      ctx.fillRect(x - 32, y - 32, 64, 64);
      ring(x, y, 13, '#edffff');
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Renders clean dual-arc docking clamps & cleanly separated incoming pod preview inside the parted gap. */
  private drawHolographicTargetSocket(
    x: number, y: number, accent: string, incomingColor: CoreColor, spineAngle: number,
    nowSec: number, locked: boolean, openProgress: number, sourceDist: number, skin: ThemeId,
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);

    // Show the cleanly separated incoming pod ONLY once the physical gap opens enough & finger isn't right on top!
    const podSp = spriteRegistry.get(getPodSpriteKey(skin, incomingColor)) ?? spriteRegistry.get(POD_SPRITE[incomingColor]);
    const distFade = Math.max(0, Math.min(1, (sourceDist - 28) / 28));
    const openFade = Math.max(0, Math.min(1, (openProgress - 0.35) / 0.45));
    const ghostAlpha = locked ? distFade * openFade * 0.72 : 0;
    if (podSp && ghostAlpha > 0.04) {
      const hover = Math.sin(nowSec * 6.5) * 1.4;
      ctx.save();
      ctx.translate(0, hover);
      ctx.globalAlpha = ghostAlpha;
      // Grounded dark contact shadow inside the open docking bay
      ctx.fillStyle = 'rgba(8, 16, 30, 0.36)';
      ctx.beginPath();
      ctx.ellipse(2, 4, 17, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      const gs = 36;
      ctx.drawImage(podSp, -gs / 2, -gs / 2, gs, gs);
      const tk = getTurretSpriteKey(skin, incomingColor);
      const turSp = tk ? (spriteRegistry.get(tk) ?? spriteRegistry.get(TURRET_SPRITE[incomingColor]!)) : null;
      if (turSp) {
        ctx.rotate(spineAngle);
        ctx.drawImage(turSp, -gs * turretPivot(skin, incomingColor, 0.44), -gs * 0.5, gs, gs);
      }
      ctx.restore();
    }

    // Two sleek plasma docking arcs aligned to the spine tangent (replaces tangled 4-corner giant X-box!)
    const r = locked ? 20 + (1 - openProgress) * 4 : 21;
    ctx.rotate(spineAngle);
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      const a0 = side > 0 ? -0.68 : Math.PI - 0.68;
      const a1 = side > 0 ? 0.68 : Math.PI + 0.68;
      ctx.beginPath();
      ctx.arc(0, 0, r, a0, a1);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4.6;
      ctx.globalAlpha = locked ? 0.7 : 0.4;
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = locked ? 2.4 : 1.8;
      ctx.globalAlpha = locked ? 0.95 : 0.65;
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Renders subtle beveled energy rim arcs on actual first-step merge participants (zero clutter!). */
  private drawCandidateBracket(x: number, y: number, r: number, accent: string, nowSec: number): void {
    const ctx = this.ctx;
    const rad = r + Math.sin(nowSec * 9) * 1.5;
    ctx.save();
    ctx.translate(x, y);
    ctx.lineCap = 'round';
    for (let k = 0; k < 4; k += 1) {
      ctx.save();
      ctx.rotate(k * (Math.PI / 2) + Math.PI / 4);
      ctx.beginPath();
      ctx.arc(0, 0, rad, -0.30, 0.30);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4.4;
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  private drawMicroPill(cx: number, cy: number, text: string, borderColor: string, textColor: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = '900 11px system-ui, sans-serif';
    const w = Math.max(46, ctx.measureText(text).width + 14);
    const h = 19;
    const x = cx - w / 2;
    const y = cy - h / 2;
    const cut = 4;

    ctx.beginPath();
    ctx.moveTo(x + cut, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h - cut);
    ctx.lineTo(x + w - cut, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + cut);
    ctx.closePath();
    ctx.fillStyle = 'rgba(11, 18, 34, 0.92)';
    ctx.fill();
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.fillText(text, cx, cy + 4);
    ctx.restore();
  }

  /** Renders a sleek, compact chamfered mecha telemetry nameplate with real HD result icon & full-cap clarity. */
  private drawTacticalTelemetryCard(
    engine: GameEngine,
    target: import('../core/types').MergePreview,
    anchorX: number,
    anchorY: number,
    baseColor: string,
    accent: string,
    locked: boolean,
    isFull: boolean,
  ): void {
    const ctx = this.ctx;
    const headline = locked
      ? target.label
      : isFull
        ? `已满 ${MAX_SEGMENTS}/${MAX_SEGMENTS} · ${target.label}`
        : `拖近推荐 · ${target.label}`;
    const showSub = target.kind !== 'insert' || !locked;
    const subline = locked ? target.detail : isFull ? '拖至此槽位触发合成' : target.detail;

    ctx.save();
    ctx.font = '900 14.5px system-ui, sans-serif';
    const w1 = ctx.measureText(headline).width;
    ctx.font = '700 11.5px system-ui, sans-serif';
    const w2 = showSub ? ctx.measureText(subline).width : 0;
    const iconBox = 36;
    const tw = Math.max(150, iconBox + Math.max(w1, w2) + 22);
    const th = showSub ? 46 : 34;
    const cut = 8;

    const portrait = engine.viewHeight > engine.viewWidth;
    const { left, top, right } = engine.visibleWorldRect;
    const x = Math.max(left + 10, Math.min(right - tw - 10, anchorX - tw / 2));
    const aboveOffset = portrait ? 92 : 84;
    const placeBelow = anchorY - aboveOffset < top + 72;
    const y = placeBelow ? anchorY + 42 : anchorY - aboveOffset;

    const traceChamfer = (ox: number, oy: number) => {
      ctx.beginPath();
      ctx.moveTo(x + ox, y + oy);
      ctx.lineTo(x + ox + tw - cut, y + oy);
      ctx.lineTo(x + ox + tw, y + oy + cut);
      ctx.lineTo(x + ox + tw, y + oy + th);
      ctx.lineTo(x + ox + cut, y + oy + th);
      ctx.lineTo(x + ox, y + oy + th - cut);
      ctx.closePath();
    };

    traceChamfer(2, 4);
    ctx.fillStyle = 'rgba(6, 10, 20, 0.56)';
    ctx.fill();

    traceChamfer(0, 0);
    ctx.fillStyle = 'rgba(12, 23, 39, 0.92)';
    ctx.fill();

    ctx.fillStyle = baseColor;
    ctx.fillRect(x + 2, y + 3, 3.5, th - 11);

    ctx.strokeStyle = locked ? 'rgba(186, 214, 240, 0.45)' : accent;
    ctx.lineWidth = 1.4;
    traceChamfer(0, 0);
    ctx.stroke();

    // Mini real bespoke HD weapon icon preview on left
    const icx = x + 22;
    const icy = y + th / 2;
    const skin = engine.activeSerpent;
    const podSp = spriteRegistry.get(getPodSpriteKey(skin, target.resultColor)) ?? spriteRegistry.get(POD_SPRITE[target.resultColor]);
    if (podSp) {
      const sz = 27;
      ctx.drawImage(podSp, icx - sz / 2, icy - sz / 2, sz, sz);
      const tk = getTurretSpriteKey(skin, target.resultColor);
      const turSp = tk ? (spriteRegistry.get(tk) ?? spriteRegistry.get(TURRET_SPRITE[target.resultColor]!)) : null;
      if (turSp) {
        ctx.save();
        ctx.translate(icx, icy);
        ctx.rotate(-0.55);
        ctx.drawImage(turSp, -sz * turretPivot(skin, target.resultColor, 0.44), -sz * 0.5, sz, sz);
        ctx.restore();
      }
    }

    const tx = x + iconBox + 4;
    ctx.textAlign = 'left';
    ctx.font = '900 14.5px system-ui, sans-serif';
    ctx.fillStyle = accent;
    ctx.fillText(headline, tx, showSub ? y + 20 : y + 22);

    if (showSub) {
      ctx.font = '700 11.5px system-ui, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(subline, tx, y + 37);
    }
    ctx.restore();
  }
}
