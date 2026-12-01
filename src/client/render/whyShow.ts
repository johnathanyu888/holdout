// "What went wrong?", shown on the lawn itself: the night dims, and what failed stands out of it.
// Traps with no power flash with a broken plug, worn ones crack, snapped wires and broken walls
// spark, and the one that got in walks its way to the house again and again, footprints behind it.

import Phaser from 'phaser';
import { FOREST_MAX, FOREST_MIN, TILE, tileToWorld } from '@shared/grid';
import type { Contraption } from '@shared/types/build';
import type { Wrong } from '@shared/why';
import { PART_SCALE, TEX, ZOMBIE_SCALE, scaleFor } from '../core/assets';
import { partView } from '../views/registry';
import { NO_SIGNAL_KEY } from './fx';
import { DEPTH, tileUnitToWorld } from './layers';

const RED = 0xff3b30;
const TOP = DEPTH.fx + 9_200;
/** The walk to the house (s), and the wait before it goes again. */
const WALK = 3.4;
const REST = 1.1;

export class WhyShow {
  private readonly all: Phaser.GameObjects.GameObject[] = [];
  private readonly under: Phaser.GameObjects.Graphics;
  private readonly over: Phaser.GameObjects.Graphics;
  private readonly traps: { img: Phaser.GameObjects.Image; x: number; y: number; scale: number; badge: Phaser.GameObjects.Image | null }[] = [];
  private walker: Phaser.GameObjects.Image | null = null;
  private home: Phaser.GameObjects.Image | null = null;
  private readonly pts: { x: number; y: number }[];
  private readonly far: number[] = [0];
  private t0 = -1;
  /** What it's all about (world px): the camera holds it. */
  readonly frame: { x: number; y: number; w: number; h: number };

  constructor(
    scene: Phaser.Scene,
    private readonly w: Wrong,
    c: Contraption,
    parts: readonly { x: number; y: number; type: string; rot: number }[],
  ) {
    const keep = <T extends Phaser.GameObjects.GameObject>(o: T): T => (this.all.push(o), o);
    const size = FOREST_MAX - FOREST_MIN;
    keep(scene.add.rectangle(FOREST_MIN + size / 2, FOREST_MIN + size / 2, size, size, 0x04060a, 0.74).setDepth(TOP - 10));
    this.under = keep(scene.add.graphics().setDepth(TOP));
    this.over = keep(scene.add.graphics().setDepth(TOP + 30));

    for (const t of w.traps) {
      const p = parts.find((q) => q.x === t.x && q.y === t.y);
      if (!p) continue;
      const frame = partView(p.type).frame ?? p.type;
      const at = tileToWorld(p.x, p.y);
      const scale = scaleFor(frame);
      const img = keep(scene.add.image(at.x, at.y, TEX.parts, frame).setScale(scale).setAngle(p.rot * 90).setDepth(TOP + 5));
      const badge = w.kind === 'power' || w.kind === 'cut' ? keep(scene.add.image(at.x, at.y - TILE * 0.62, NO_SIGNAL_KEY).setScale(0.75).setDepth(TOP + 25)) : null;
      this.traps.push({ img, x: at.x, y: at.y, scale, badge });
    }

    const raw = w.path.map((q) => ({ x: tileUnitToWorld(q.x), y: tileUnitToWorld(q.y) }));
    const house = c.house ? tileToWorld(c.house.x, c.house.y) : null;
    if (house && raw.length) raw.push(house);
    this.pts = raw;
    for (let i = 1; i < raw.length; i++) this.far.push((this.far[i - 1] as number) + Math.hypot((raw[i] as { x: number }).x - (raw[i - 1] as { x: number }).x, (raw[i] as { y: number }).y - (raw[i - 1] as { y: number }).y));
    if (house) this.home = keep(scene.add.image(house.x, house.y, TEX.structures, 'home').setScale(PART_SCALE).setDepth(TOP + 6));
    if (w.type && raw.length > 1) this.walker = keep(scene.add.image(0, 0, TEX.parts, scene.textures.get(TEX.parts).has(w.type) ? w.type : 'shambler').setScale(ZOMBIE_SCALE).setDepth(TOP + 15));

    // everything it touches, with some room round it
    const at = [...this.traps, ...w.broke.map((b) => tileToWorld(b.x, b.y)), ...w.left.map((z) => ({ x: tileUnitToWorld(z.x), y: tileUnitToWorld(z.y) })), ...(raw.length ? raw : []), ...(house ? [house] : [])];
    const xs = at.map((q) => q.x);
    const ys = at.map((q) => q.y);
    const m = TILE * 1.6;
    const x = Math.min(...xs) - m;
    const y = Math.min(...ys) - m;
    this.frame = { x, y, w: Math.max(TILE * 8, Math.max(...xs) + m - x), h: Math.max(TILE * 8, Math.max(...ys) + m - y) };
  }

  /** Where along the way it is, `d` world px from the start. */
  private along(d: number): { x: number; y: number; a: number } {
    let i = 1;
    while (i < this.far.length - 1 && (this.far[i] as number) < d) i++;
    const p = this.pts[i - 1] as { x: number; y: number };
    const q = this.pts[i] as { x: number; y: number };
    const f = Math.max(0, Math.min(1, (d - (this.far[i - 1] as number)) / ((this.far[i] as number) - (this.far[i - 1] as number) || 1)));
    return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, a: Math.atan2(q.y - p.y, q.x - p.x) };
  }

  /** `t`: seconds. */
  update(t: number): void {
    if (this.t0 < 0) this.t0 = t;
    const s = t - this.t0;
    const g = this.under.clear();
    const o = this.over.clear();
    const beat = 0.5 + 0.5 * Math.sin(s * 6);

    for (const p of this.traps) {
      const meant = this.w.kind !== 'missed' && this.w.kind !== 'past';
      // (the ones that did nothing wrong are only there to be walked past)
      for (let i = 0; i < 7; i++) g.fillStyle(meant ? RED : 0x8fb7d8, (meant ? 0.12 : 0.05) * (0.5 + 0.5 * beat)).fillCircle(p.x, p.y, TILE * (0.95 + 0.14 * beat) * (1 - i * 0.09));
      p.img.setTint(meant ? Phaser.Display.Color.GetColor(255, Math.round(120 + 110 * beat), Math.round(110 + 110 * beat)) : 0xaab4be).setScale(p.scale * (meant ? 1 + 0.05 * beat : 1));
      if (p.badge) p.badge.setScale(0.75 + 0.12 * beat);
      if (this.w.kind === 'worn') {
        const c = (k: number) => {
          o.lineStyle(k ? 3 : 7, k ? 0xffffff : 0x25282c, 1);
          o.strokePoints([{ x: p.x - 4, y: p.y - 27 }, { x: p.x + 7, y: p.y - 11 }, { x: p.x - 6, y: p.y + 1 }, { x: p.x + 5, y: p.y + 13 }, { x: p.x - 3, y: p.y + 27 }]);
          o.strokePoints([{ x: p.x - 6, y: p.y + 1 }, { x: p.x - 22, y: p.y + 9 }]);
          o.strokePoints([{ x: p.x + 7, y: p.y - 11 }, { x: p.x + 22, y: p.y - 18 }]);
        };
        c(0);
        c(1);
      }
      if (this.w.kind === 'stone')
        for (let i = 0; i < 3; i++) {
          o.lineStyle(4, 0x25282c, 1).strokeCircle(p.x - 20 + i * 20, p.y - TILE * 0.66, 8);
          o.lineStyle(2.5, 0xffffff, 0.5 + 0.5 * beat).strokeCircle(p.x - 20 + i * 20, p.y - TILE * 0.66, 8);
        }
    }

    for (const b of this.w.broke) {
      const c = tileToWorld(b.x, b.y);
      for (let i = 0; i < 6; i++) g.fillStyle(RED, 0.13 * (0.4 + 0.6 * beat)).fillCircle(c.x, c.y, TILE * 0.8 * (1 - i * 0.1));
      const r = TILE * 0.24;
      for (const [w, col] of [[13, 0x25282c], [7, RED]] as const) {
        o.lineStyle(w, col, 1).lineBetween(c.x - r, c.y - r, c.x + r, c.y + r);
        o.lineStyle(w, col, 1).lineBetween(c.x + r, c.y - r, c.x - r, c.y + r);
      }
      for (let i = 0; i < 6; i++) {
        const k = (s * 1.3 + i / 6 + b.x * 0.3) % 1;
        const a = i * 2.4 + b.y;
        o.fillStyle(i % 2 ? 0xffe27a : 0xff7a5a, 1 - k).fillCircle(c.x + Math.cos(a) * TILE * 0.75 * k, c.y + Math.sin(a) * TILE * 0.75 * k, 5 * (1 - k));
      }
    }

    for (const z of this.w.left) {
      const x = tileUnitToWorld(z.x);
      const y = tileUnitToWorld(z.y);
      g.lineStyle(6, RED, 0.4 + 0.6 * beat).strokeCircle(x, y, TILE * (0.6 + 0.1 * beat));
      for (let i = 0; i < 5; i++) g.fillStyle(RED, 0.12 * (0.5 + 0.5 * beat)).fillCircle(x, y, TILE * 0.7 * (1 - i * 0.1));
    }

    const total = this.far[this.far.length - 1] as number;
    if (this.pts.length > 1) {
      const u = Math.min(1, (s % (WALK + REST)) / WALK);
      const d = total * u;
      for (let q = 0, n = 0; q < d; q += 26, n++) {
        const f = this.along(q);
        const side = n % 2 ? 9 : -9;
        g.fillStyle(RED, 0.9).fillEllipse(f.x - Math.sin(f.a) * side, f.y + Math.cos(f.a) * side, 13, 13);
        g.fillStyle(0xff8f80, 0.8).fillEllipse(f.x - Math.sin(f.a) * side, f.y + Math.cos(f.a) * side, 6, 6);
      }
      const now = this.along(d);
      for (let i = 0; i < 6; i++) g.fillStyle(RED, 0.13).fillCircle(now.x, now.y, TILE * 0.85 * (1 - i * 0.1));
      this.walker?.setPosition(now.x, now.y).setRotation(now.a + Math.sin(s * 8) * 0.08).setVisible(u < 1);
      const in_ = u >= 1;
      this.home?.setTint(in_ ? (Math.floor(s * 8) % 2 ? 0xff6a5a : 0xffffff) : 0xffffff).setScale(PART_SCALE * (in_ ? 1 + 0.06 * beat : 1));
      if (in_ && this.home) for (let i = 0; i < 7; i++) g.fillStyle(RED, 0.12 * beat).fillCircle(this.home.x, this.home.y, TILE * 1.2 * (1 - i * 0.1));
    }
  }

  destroy(): void {
    for (const o of this.all) o.destroy();
  }
}
