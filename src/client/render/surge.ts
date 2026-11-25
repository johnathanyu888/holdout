// The circuit, made visible: when power starts flowing (a plate is stepped on, a
// tripwire crossed, a battery switched on, or a trap gets wired to the inlet while
// building), a bright pulse runs out from the source along the wire, tile by
// tile, and every part it reaches flares with a ring. Drawn additively over the
// wires.

import Phaser from 'phaser';
import { GRID, TILE, key, tileToWorld, type Tile } from '@shared/grid';
import { DEPTH } from './layers';

/** Milliseconds for the pulse to cross one wire tile. */
const MS_PER_TILE = 45;
const D4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

interface Surge {
  t0: number;
  /** Wire tiles reached, with their distance (in tiles) from the source. */
  tiles: { x: number; y: number; d: number }[];
  /** Parts the power reaches, with the distance at which it arrives. */
  targets: { x: number; y: number; d: number; flared: boolean }[];
  maxD: number;
}

export class SurgeLayer {
  private readonly g: Phaser.GameObjects.Graphics;
  private surges: Surge[] = [];

  constructor(private readonly scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(DEPTH.wires + 5_500).setBlendMode(Phaser.BlendModes.ADD);
  }

  /**
   * Starts a surge from a source tile along connected wire. `isWire(k)` says
   * whether tile key k carries wire; `isTarget(k)` whether a part there should flare.
   */
  start(src: Tile, isWire: (k: number) => boolean, isTarget: (k: number) => boolean, now: number): void {
    const dist = new Map<number, number>();
    const queue: number[] = [];
    for (const [dx, dy] of D4) {
      const x = src.x + dx;
      const y = src.y + dy;
      if (x < 0 || y < 0 || x >= GRID || y >= GRID) continue;
      const k = key(x, y);
      if (isWire(k) && !dist.has(k)) {
        dist.set(k, 1);
        queue.push(k);
      }
    }
    for (let i = 0; i < queue.length; i++) {
      const k = queue[i] as number;
      const x = k % GRID;
      const y = (k - x) / GRID;
      for (const [dx, dy] of D4) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
        const n = key(nx, ny);
        if (isWire(n) && !dist.has(n)) {
          dist.set(n, (dist.get(k) as number) + 1);
          queue.push(n);
        }
      }
    }
    if (!dist.size) return;
    const tiles = [...dist].map(([k, d]) => ({ x: k % GRID, y: Math.floor(k / GRID), d }));
    const targets: Surge['targets'] = [];
    const seen = new Set<number>();
    for (const t of tiles)
      for (const [dx, dy] of D4) {
        const x = t.x + dx;
        const y = t.y + dy;
        if (x < 0 || y < 0 || x >= GRID || y >= GRID || (x === src.x && y === src.y)) continue;
        const k = key(x, y);
        if (!isTarget(k) || seen.has(k)) continue;
        seen.add(k);
        targets.push({ x, y, d: t.d + 1, flared: false });
      }
    this.surges.push({ t0: now, tiles, targets, maxD: Math.max(...tiles.map((t) => t.d)) + 1 });
  }

  update(now: number): void {
    const g = this.g;
    g.clear();
    this.surges = this.surges.filter((s) => {
      const front = (now - s.t0) / MS_PER_TILE;
      if (front > s.maxD + 8) return false;
      for (const t of s.tiles) {
        if (t.d > front) continue;
        // bright as the pulse passes, then a glow that fades over a few tiles
        const behind = front - t.d;
        const a = Math.max(0, 1 - behind / 5);
        if (a <= 0) continue;
        const c = tileToWorld(t.x, t.y);
        g.fillStyle(0xfff2b0, 0.22 * a).fillCircle(c.x, c.y, TILE * 0.42);
        if (behind < 1) g.fillStyle(0xffffff, 0.95).fillCircle(c.x, c.y, 9);
      }
      for (const t of s.targets) {
        if (t.d > front) continue;
        const k = Math.min(1, (front - t.d) / 6);
        const c = tileToWorld(t.x, t.y);
        if (!t.flared) t.flared = true;
        // the part flares: a bright disc, and a ring that spreads and fades
        g.fillStyle(0xffffff, 0.45 * (1 - k)).fillCircle(c.x, c.y, TILE * 0.45);
        g.lineStyle(5, 0xfff2b0, 0.9 * (1 - k)).strokeCircle(c.x, c.y, TILE * (0.4 + 0.5 * k));
      }
      return true;
    });
  }

  clear(): void {
    this.surges = [];
    this.g.clear();
  }

  destroy(): void {
    this.g.destroy();
  }
}
