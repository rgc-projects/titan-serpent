import { SeededRng } from '@rgc/game-kit/core';

import {
  getBiomeLayout,
  roadPoint,
  type Route,
} from '../core/data/biomes';

import { getThemeProfile } from '../core/data/themes';
import type { ThemeId } from '../core/types';

import {
  makeSurface,
  type SurfaceFactory,
} from './offscreen';

const TILE = 600;
const GRID = 4;
const TAU = Math.PI * 2;

type Ctx = CanvasRenderingContext2D;

function paint(
  ctx: Ctx,
  id: ThemeId,
  ox: number,
  oy: number,
): void {
  const layout = getBiomeLayout(id);
  const palette = getThemeProfile(id).palette;

  const industrial = id === 'industrial';
  const cyber = id === 'cyber';

  const near = (
    x: number,
    y: number,
    radius: number,
  ): boolean =>
    x + radius >= ox
    && y + radius >= oy
    && x - radius <= ox + TILE
    && y - radius <= oy + TILE;

  ctx.save();

  ctx.beginPath();
  ctx.rect(ox, oy, TILE, TILE);
  ctx.clip();

  ctx.lineJoin = 'round';
  ctx.fillStyle = palette.grass;
  ctx.fillRect(ox, oy, TILE, TILE);

  function edge(
    color: string,
    width: number,
    dash: number[] = [],
  ): void {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.stroke();
  }

  function fill(color: string): void {
    ctx.fillStyle = color;
    ctx.fill();
  }

  function polygon(
    x: number,
    y: number,
    radius: number,
    sides: number,
    rotation = 0,
    roughness = 0,
  ): void {
    ctx.beginPath();

    for (let i = 0; i < sides; i++) {
      const angle = rotation + TAU * i / sides;

      const r = radius * (
        1 + roughness * Math.sin(i * 7.3 + x + y)
      );

      const px = x + r * Math.cos(angle);
      const py = y + r * Math.sin(angle);

      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }

    ctx.closePath();
  }

  function glow(
    x: number,
    y: number,
    radius: number,
    color: string,
  ): void {
    const gradient = ctx.createRadialGradient(
      x, y, 0,
      x, y, radius,
    );

    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');

    ctx.fillStyle = gradient;

    ctx.fillRect(
      x - radius,
      y - radius,
      radius * 2,
      radius * 2,
    );
  }

  function trace(route: Route): void {
    ctx.beginPath();

    for (let i = 0; i < route.points.length; i++) {
      const point = route.points[i];

      if (i === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    }

    if (route.loop) ctx.closePath();
  }

  // ------------------------------------------------------------
  // Base terrain
  // ------------------------------------------------------------

  if (cyber) {
    const dy = 24 * Math.sqrt(3);

    const startX = Math.floor(ox / 36) - 1;
    const endX = Math.ceil((ox + TILE) / 36) + 1;

    const startY = Math.floor(oy / dy) - 2;
    const endY = Math.ceil((oy + TILE) / dy) + 1;

    for (let i = startX; i <= endX; i++) {
      for (let j = startY; j <= endY; j++) {
        const x = i * 36;
        const y = (j + (i & 1) / 2) * dy;

        polygon(x, y, 24, 6);

        if ((i * 17 + j * 7) % 11 === 0) {
          fill('#19294a');
        }

        edge('#27365b', 1);
      }
    }
  } else if (industrial) {
    // Earth heavy industrial harbor: interlocking port concrete deck slabs + steel drainage seams
    const slab = 120;
    const sx = Math.floor(ox / slab) * slab;
    const sy = Math.floor(oy / slab) * slab;
    for (let x = sx; x <= ox + TILE + slab; x += slab) {
      for (let y = sy; y <= oy + TILE + slab; y += slab) {
        const hash = Math.abs((x / slab) * 31 + (y / slab) * 17) % 7;
        ctx.fillStyle = hash === 0 ? '#445060' : hash === 3 ? '#343e4b' : '#3d4857';
        ctx.fillRect(x + 2, y + 2, slab - 4, slab - 4);
        ctx.strokeStyle = '#262f3b';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, slab - 2, slab - 2);
        // Subtle industrial deck bolt marks at slab corners
        ctx.fillStyle = '#5d6b7c55';
        ctx.fillRect(x + 8, y + 8, 4, 4);
        ctx.fillRect(x + slab - 12, y + slab - 12, 4, 4);
      }
    }
    // Occasional docked shipping container stacks / steel deck plates along harbor yard
    const rng = new SeededRng(705);
    const contCols = ['#2a5c8a', '#9c4138', '#3c705c', '#b07b32'];
    for (let i = 0; i < 180; i++) {
      const cx = rng.next() * 2300 + 50;
      const cy = rng.next() * 2300 + 50;
      if (!near(cx, cy, 48)) continue;
      if (layout.isOnRoad(cx, cy, 52) || layout.isOnWater(cx, cy, 58)) continue;
      const nearLot = layout.lots.some((l) => Math.abs(l.x - cx) < 92 && Math.abs(l.y - cy) < 92);
      if (nearLot) continue;
      const horiz = i % 2 === 0;
      const cw = horiz ? 34 : 16;
      const ch = horiz ? 16 : 34;
      ctx.fillStyle = '#141a2466';
      ctx.fillRect(cx - cw / 2 + 4, cy - ch / 2 + 5, cw, ch);
      ctx.fillStyle = contCols[i % contCols.length];
      ctx.fillRect(cx - cw / 2, cy - ch / 2, cw, ch);
      ctx.strokeStyle = '#18202c';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(cx - cw / 2, cy - ch / 2, cw, ch);
    }
  } else {
    // Alien biome world-space crystal outcrops
    const rng = new SeededRng(317);

    for (let i = 0; i < 1450; i++) {
      const x = rng.next() * 2500 - 50;
      const y = rng.next() * 2500 - 50;
      const r = 6 + 38 * rng.next();

      if (!near(x, y, 64)) continue;

      polygon(x, y, r, 13, i, 0.16);
      fill('#9b5cc115');
      edge('#ba85ef26', 1.5);

      if (i % 7 === 0) {
        polygon(x, y, r * 0.42, 5, i);
        fill('#8259a1');
        edge('#c798e5', 2);

        polygon(x - r * 0.12, y - 3, r * 0.22, 3, i);
        fill('#c9a0ff');
      }
    }
  }

  // Fine mineral flecks and skydeck surface variation.
  const grit = new SeededRng(139 + ox + oy * 17);

  for (let i = 0; i < 850; i++) {
    ctx.fillStyle = i % 3
      ? '#ffffff15'
      : '#07051344';

    ctx.fillRect(
      ox + Math.floor(grit.next() * TILE),
      oy + Math.floor(grit.next() * TILE),
      2 + i % 4,
      2,
    );
  }

  // ------------------------------------------------------------
  // Earth Harbor Shipping Canals / Alien Acid Delta
  // ------------------------------------------------------------

  ctx.lineCap = 'round';

  const channelWidth = layout.channelHalf * 2;

  const channelLayers = [
    [channelWidth + 34, palette.outline],
    [channelWidth + 22, industrial ? '#7b8a99' : '#664180'],
    [channelWidth + 8, industrial ? '#4d6073' : '#62fac4'],
    [channelWidth, industrial ? '#0e3c5e' : '#115457'],
    [channelWidth * 0.68, industrial ? '#165a85' : '#168969'],
    [channelWidth * 0.34, industrial ? '#267eb0' : '#27bb86'],
  ] as const;

  // Paint every branch in the same layer before the next layer.
  // This keeps the delta junction connected.
  for (const [width, color] of channelLayers) {
    for (const route of layout.channels) {
      trace(route);
      edge(color, width);
    }
  }

  for (const route of layout.channels) {
    for (let d = 0; d < route.length; d += 19) {
      const point = roadPoint(
        route,
        d,
        42 * Math.sin(d * 0.037),
      );

      if (!near(point.x, point.y, 32)) continue;

      if (industrial) {
        // Crisp directional harbor water wave highlights & subtle channel foam
        ctx.save();
        ctx.translate(point.x, point.y);
        ctx.rotate(point.angle);
        ctx.strokeStyle = '#9be0ff44';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, 0);
        ctx.stroke();
        ctx.restore();

        if (d % 133 === 0) {
          glow(point.x, point.y, 20, '#7dd3fc55');
        }
      } else {
        polygon(
          point.x,
          point.y,
          4 + 6 * (1 + Math.cos(d)),
          6,
          d,
          0.32,
        );

        fill('#afffe696');

        if (d % 95 === 0) {
          glow(point.x, point.y, 30, '#88ffdcbf');
        }
      }
    }
  }

  // ------------------------------------------------------------
  // Alien impact craters
  // ------------------------------------------------------------

  if (id === 'alien') {
    for (const ring of layout.rings) {
      if (!near(ring.x, ring.y, ring.radius + 45)) continue;

      polygon(
        ring.x,
        ring.y,
        ring.radius,
        36,
        0,
        0.07,
      );

      fill('#1b102e');
      edge('#664684', 24);

      for (let i = 1; i <= 4; i++) {
        polygon(
          ring.x,
          ring.y,
          i * ring.radius / 5,
          24,
          i,
          0.12,
        );

        edge(i % 2 ? '#532f72' : '#744695', 6);
      }

      glow(
        ring.x,
        ring.y,
        ring.radius * 0.7,
        '#53edb39c',
      );
    }
  }

  // ------------------------------------------------------------
  // Railways, maglev highways and living crystal veins
  // ------------------------------------------------------------

  ctx.lineCap = 'butt';

  const roadWidth = layout.roadHalf * 2;
  const routes = [...layout.loops, ...layout.roads];

  for (const route of routes) {
    trace(route);
    edge(palette.outline, roadWidth + 9);
    edge(palette.road, roadWidth);

    if (industrial) {
      // Steel sleepers.
      edge('#1d2026', roadWidth - 12, [7, 9]);

      // Nested strokes form paired steel rails.
      edge('#828a91', 60);
      edge(palette.road, 52);

      edge('#828a91', 22);
      edge(palette.road, 14);

      edge('#efb954', 2, [13, 19]);

      if (route.loop) continue;

      // Elevated trusses at actual fissure crossings.
      for (let d = 0; d < route.length; d += 24) {
        const point = roadPoint(route, d);

        if (!near(point.x, point.y, 64)) continue;

        if (!layout.isOnWater(point.x, point.y, 38)) {
          continue;
        }

        ctx.save();
        ctx.translate(point.x, point.y);
        ctx.rotate(point.angle);

        for (const side of [-1, 1]) {
          ctx.beginPath();

          ctx.moveTo(-12, side * 31);
          ctx.lineTo(0, side * 44);
          ctx.lineTo(12, side * 31);

          edge('#171b23', 10);
          edge('#c2c7ca', 5);

          ctx.fillStyle = '#ffae39';
          ctx.fillRect(-3, side * 44 - 3, 6, 6);
        }

        ctx.restore();
      }
    } else if (cyber) {
      const light = route.loop && route === layout.loops[1]
        ? '#fb55d3'
        : palette.laneLine;

      edge(light, roadWidth);
      edge('#273c63', roadWidth - 5);

      edge(light + '50', roadWidth - 16);
      edge('#151e3d', roadWidth - 24);

      edge(light, 3, [28, 20]);

      // Directional acceleration chevrons.
      if (!route.loop) {
        for (let d = 40; d < route.length; d += 82) {
          const point = roadPoint(route, d);

          if (!near(point.x, point.y, 26)) continue;

          ctx.save();
          ctx.translate(point.x, point.y);

          ctx.rotate(
            point.angle + (d < 1300 ? Math.PI : 0),
          );

          ctx.beginPath();
          ctx.moveTo(-9, -17);
          ctx.lineTo(2, 0);
          ctx.lineTo(-9, 17);

          edge(light, 4);

          ctx.restore();
        }
      }
    } else {
      // Crystal-rimmed living pathways.
      edge('#9572c1', roadWidth);
      edge('#493567', roadWidth - 7);

      edge('#346965', 20);
      edge(palette.laneLine, 3, [22, 8]);

      for (let d = 0; d < route.length; d += 38) {
        const point = roadPoint(
          route,
          d,
          Math.sin(d) * 24,
        );

        if (!near(point.x, point.y, 18)) continue;

        polygon(
          point.x,
          point.y,
          8,
          4,
          point.angle,
        );

        fill('#abffd8');
        edge('#4db891', 2);
      }
    }
  }

  // ------------------------------------------------------------
  // Harbor Power Hub / Quantum Citadel
  // ------------------------------------------------------------

  if (industrial || cyber) {
    const x = 1200;
    const y = industrial ? 1180 : 1200;

    if (near(x, y, 190)) {
      const accent = industrial
        ? '#38bdf8'
        : '#5cf6ff';

      for (const radius of [156, 119, 89, 54]) {
        polygon(
          x,
          y,
          radius,
          industrial ? 8 : 12,
          industrial ? Math.PI / 8 : 0,
        );

        fill(palette.road);
        edge(palette.outline, 13);
        edge(radius === 156 && industrial ? '#f4be4f' : accent, 4, [18, 9]);
      }

      glow(
        x,
        y,
        113,
        industrial ? '#0ea5e9' : '#28cbea',
      );

      polygon(x, y, 42, industrial ? 8 : 6);

      fill(industrial ? '#bae6fd' : '#c6faff');
      edge(accent, 6);

      if (cyber) {
        polygon(x, y, 29, 6, Math.PI / 6);
        fill('#783992');
        edge('#ff80f2', 4);
      }
    }
  }

  // ------------------------------------------------------------
  // Biome-specific building foundations
  // ------------------------------------------------------------

  for (const { x, y } of layout.lots) {
    if (!near(x, y, 102)) continue;

    ctx.save();
    ctx.translate(x, y);

    if (industrial) {
      ctx.beginPath();

      ctx.moveTo(-57, -68);
      ctx.lineTo(57, -68);
      ctx.lineTo(74, -51);
      ctx.lineTo(74, 51);
      ctx.lineTo(57, 68);
      ctx.lineTo(-57, 68);
      ctx.lineTo(-74, 51);
      ctx.lineTo(-74, -51);

      ctx.closePath();

      fill(palette.concrete);
      edge(palette.outline, 8);
      edge('#99877c', 3);

      ctx.fillStyle = '#25272e';
      ctx.fillRect(-48, 55, 96, 10);

      ctx.fillStyle = '#edb24b';

      for (let u = -44; u < 46; u += 14) {
        ctx.fillRect(u, 56, 7, 8);
      }
    } else if (cyber) {
      polygon(0, 0, 84, 8, Math.PI / 8);

      fill(palette.concrete);
      edge('#070d25', 7);

      edge(
        (x + y) % 7 < 3
          ? '#dd60c1'
          : palette.laneLine,
        2,
        [26, 6],
      );

      // Holographic scanlines.
      ctx.fillStyle = '#75ebff20';

      for (let v = -66; v <= 66; v += 6) {
        ctx.fillRect(-54, v, 108, 2);
      }
    } else {
      polygon(0, 0, 72, 18, 0, 0.07);

      fill(palette.concrete);
      edge(palette.outline, 8);
      edge('#af81cb', 3);

      for (let i = 0; i < 7; i++) {
        const angle = i * TAU / 7;

        polygon(
          70 * Math.cos(angle),
          70 * Math.sin(angle),
          7,
          4,
          angle,
        );

        fill(i % 2 ? '#73ecbb' : '#d9a8ff');
      }
    }

    ctx.restore();
  }

  ctx.restore();
}

export class TerrainCache {
  private theme?: ThemeId;

  private readonly tiles = new Map<
    number,
    HTMLCanvasElement | null
  >();

  constructor(
    private readonly factory?: SurfaceFactory,
  ) {}

  /**
   * Release backing surfaces immediately on biome replacement.
   */
  clear(): void {
    for (const tile of this.tiles.values()) {
      if (!tile) continue;

      tile.width = 0;
      tile.height = 0;
    }

    this.tiles.clear();
    this.theme = undefined;
  }

  private getTile(
    index: number,
    theme: ThemeId,
    x: number,
    y: number,
  ): HTMLCanvasElement | null {
    if (this.tiles.has(index)) {
      return this.tiles.get(index) ?? null;
    }

    const surface = makeSurface(TILE, this.factory);

    if (!surface) {
      this.tiles.set(index, null);
      return null;
    }

    surface.translate(-x, -y);

    paint(surface, theme, x, y);

    this.tiles.set(index, surface.canvas);

    return surface.canvas;
  }

  draw(
    ctx: CanvasRenderingContext2D,
    theme: ThemeId,
    left: number,
    top: number,
    width: number,
    height: number,
  ): void {
    if (width <= 0 || height <= 0) return;

    if (this.theme !== theme) {
      this.clear();
      this.theme = theme;
    }

    const sx = ctx.canvas.width / width;
    const sy = ctx.canvas.height / height;

    ctx.save();

    ctx.setTransform(1, 0, 0, 1, 0, 0);

    for (let index = 0; index < GRID * GRID; index++) {
      const x = (index % GRID) * TILE;
      const y = Math.floor(index / GRID) * TILE;

      if (
        x + TILE <= left
        || y + TILE <= top
        || x >= left + width
        || y >= top + height
      ) {
        continue;
      }

      const tile = this.getTile(index, theme, x, y);

      // Shared rounded boundaries prevent hairline gaps.
      const dx = Math.round((x - left) * sx);
      const dy = Math.round((y - top) * sy);

      const right = Math.round((x + TILE - left) * sx);
      const bottom = Math.round((y + TILE - top) * sy);

      const dw = right - dx;
      const dh = bottom - dy;

      if (tile) {
        ctx.drawImage(tile, dx, dy, dw, dh);
      } else {
        // Compatible fallback for hosts without offscreen surfaces.
        ctx.save();

        ctx.translate(dx, dy);
        ctx.scale(dw / TILE, dh / TILE);
        ctx.translate(-x, -y);

        paint(ctx, theme, x, y);

        ctx.restore();
      }
    }

    ctx.restore();
  }
}
