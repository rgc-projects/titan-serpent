import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../src/core/types';
import { battlefieldViewport } from '../src/shells/viewport';

describe('camera transform', () => {
  for (const [width, height] of [[1280, 800], [390, 844]]) {
    it(`round trips corners and fractional positions at ${width} × ${height}`, () => {
      const e = new GameEngine();
      e.startRun(17);
      const logical = battlefieldViewport(width / height);
      for (const [w, h] of [[width, height], [logical.width, logical.height]]) {
        e.setViewport(w, h, width, height);
        for (const zoom of [1, 0.96, 0.875, 0.81, 0.75]) {
          e.cameraZoom = zoom;
          const rect = e.visibleWorldRect;
          expect(rect.width).toBeCloseTo(w / zoom);
          expect(e.screenToWorld(0, 0)).toEqual({ x: rect.left, y: rect.top });
          for (const [x, y] of [[0, 0], [w, 0], [w, h], [0, h], [w * 0.73, h * 0.31]]) {
            const p = e.screenToWorld(x, y);
            const q = e.worldToScreen(p.x, p.y);
            expect(Math.hypot(x - q.x, y - q.y)).toBeLessThan(0.01);
          }
        }
      }
    });
  }

  it.each([[12, 1], [66, 0.875], [120, 0.75], [200, 0.75]])('smooths %i segments and freezes zoom on drag', (n, target) => {
    const e = new GameEngine();
    e.startRun(3);
    e.serpent.reset(Array.from({ length: n }, () => ({ color: 'green', tier: 3 })));
    e.update(1 / 60);
    expect(e.cameraZoom).toBeCloseTo(1 + (target - 1) * (1 - Math.exp(-1 / 72)), 8);
    const zoom = e.cameraZoom;
    expect(e.beginDragFromTray(0, 370, 250)).toBe(true);
    e.update(1 / 30);
    expect(e.cameraZoom).toBe(zoom);
    expect(e.worldToScreen(e.drag!.worldX, e.drag!.worldY).x).toBeCloseTo(370);
    e.cancelDrag();
    e.cameraZoom = 0.75;
    e.setViewport(WORLD_WIDTH * 0.8, WORLD_HEIGHT * 0.8);
    expect([e.cameraX, e.cameraY]).toEqual([WORLD_WIDTH / 2, WORLD_HEIGHT / 2]);
    const drop = e.airdrops[0];
    expect(e.findAirdropAt(drop.x + 54, drop.y)?.id).toBe(drop.id);
  });
});
