// "What went wrong?", shown on the lawn itself: the night dims, and the raid runs again in a few
// seconds. The one that got in walks its way to the house, footprints behind it; abilities go off
// where and when they did; and whatever broke (traps, wire, walls) is whole until it breaks.

import Phaser from 'phaser';
import { FOREST_MAX, FOREST_MIN, TILE, tileToWorld } from '@shared/grid';
import type { Contraption } from '@shared/types/build';
import type { Mark, Wrong } from '@shared/why';
import { PART_SCALE, TEX, ZOMBIE_SCALE, scaleFor } from '../core/assets';
import { partView } from '../views/registry';
import { NO_SIGNAL_KEY } from './fx';
import { DEPTH, tileUnitToWorld } from './layers';

const RED = 0xff3b30;
const TOP = DEPTH.fx + 9_200;
/** The raid takes this long to run by (s), and how long it stays as it ended. */
const LEAST = 4;
const MOST = 8;
const REST = 1.5;
/** How long an ability shows (s). */
const SHOWS = 1.1;
/** Further than this between two of its steps (world px) and it jumped there. */
const JUMP = TILE * 1.2;
/** How long a trap's hit shows (s). */
const HIT = 0.6;
const LABEL: Phaser.Types.GameObjects.Text.TextStyle = { fontFamily: 'system-ui, sans-serif', fontSize: '26px', fontStyle: '900', color: '#ffffff', backgroundColor: '#d8382c', padding: { x: 9, y: 4 } };
const POP: Phaser.Types.GameObjects.Text.TextStyle = { fontFamily: 'system-ui, sans-serif', fontSize: '34px', fontStyle: '900', color: '#ffe27a', stroke: '#25282c', strokeThickness: 7 };

type At = { x: number; y: number };

export class WhyShow {
  private readonly all: Phaser.GameObjects.GameObject[] = [];
  private readonly under: Phaser.GameObjects.Graphics;
  private readonly over: Phaser.GameObjects.Graphics;
  private readonly traps: { tx: number; ty: number; img: Phaser.GameObjects.Image; x: number; y: number; scale: number; badge: Phaser.GameObjects.Image | null; broke: number | null; meant: boolean; worn: Phaser.GameObjects.Text | null }[] = [];
  /** What took how much off it, as it's shown. */
  private readonly pops: Phaser.GameObjects.Text[] = [];
  private walker: Phaser.GameObjects.Image | null = null;
  private home: Phaser.GameObjects.Image | null = null;
  private readonly pts: (At & { t: number })[];
  private readonly t1: number;
  private readonly span: number;
  private readonly lasts: number;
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

    // the raid's clock, run by fast
    const ends = [...w.path.map((q) => q.t), ...w.marks.map((m) => m.t)];
    const from = w.path.length && w.marks.length ? Math.min(...ends) : ends.length ? Math.min(...ends) : 0;
    this.t1 = from;
    this.span = Math.max(1, (ends.length ? Math.max(...ends) : 1) - from);
    this.lasts = Math.max(LEAST, Math.min(MOST, this.span / 45));

    const broke = w.marks.filter((m) => m.kind === 'part');
    const tiles = [...w.traps];
    for (const m of broke) if (!tiles.some((t) => t.x === Math.floor(m.x) && t.y === Math.floor(m.y))) tiles.push({ x: Math.floor(m.x), y: Math.floor(m.y) });
    for (const h of w.hits) if (!tiles.some((t) => t.x === h.x && t.y === h.y)) tiles.push({ x: h.x, y: h.y });
    for (const t of tiles) {
      const p = parts.find((q) => q.x === t.x && q.y === t.y);
      if (!p) continue;
      const frame = partView(p.type).frame ?? p.type;
      const at = tileToWorld(p.x, p.y);
      const scale = scaleFor(frame);
      const img = keep(scene.add.image(at.x, at.y, TEX.parts, frame).setScale(scale).setAngle(p.rot * 90).setDepth(TOP + 5));
      const inWrong = w.traps.some((q) => q.x === t.x && q.y === t.y);
      const badge = inWrong && (w.kind === 'power' || w.kind === 'cut') ? keep(scene.add.image(at.x, at.y - TILE * 0.62, NO_SIGNAL_KEY).setScale(0.75).setDepth(TOP + 25)) : null;
      const m = broke.find((q) => Math.floor(q.x) === t.x && Math.floor(q.y) === t.y);
      const worn = m ? keep(scene.add.text(at.x, at.y - TILE * 0.72, 'Worn out', LABEL).setOrigin(0.5).setDepth(TOP + 26).setVisible(false)) : null;
      this.traps.push({ tx: t.x, ty: t.y, img, x: at.x, y: at.y, scale, badge, broke: m ? m.t : null, meant: inWrong && w.kind !== 'missed' && w.kind !== 'past' && w.kind !== 'worn', worn });
    }

    const raw = w.path.map((q) => ({ x: tileUnitToWorld(q.x), y: tileUnitToWorld(q.y), t: q.t }));
    const house = c.house ? tileToWorld(c.house.x, c.house.y) : null;
    if (house && raw.length) raw.push({ ...house, t: this.t1 + this.span });
    this.pts = raw;
    if (house) this.home = keep(scene.add.image(house.x, house.y, TEX.structures, 'home').setScale(PART_SCALE).setDepth(TOP + 6));
    for (const h of w.hits) this.pops.push(keep(scene.add.text(0, 0, `-${h.n}`, POP).setOrigin(0.5).setDepth(TOP + 27).setVisible(false)));
    if (w.type && raw.length > 1) this.walker = keep(scene.add.image(0, 0, TEX.parts, scene.textures.get(TEX.parts).has(w.type) ? w.type : 'shambler').setScale(ZOMBIE_SCALE).setDepth(TOP + 15));

    // everything it touches, with some room round it
    const world = (q: At) => ({ x: tileUnitToWorld(q.x), y: tileUnitToWorld(q.y) });
    const at = [...this.traps, ...w.broke.map((b) => tileToWorld(b.x, b.y)), ...w.left.map(world), ...w.marks.map(world), ...raw, ...(house ? [house] : [])];
    const xs = at.map((q) => q.x);
    const ys = at.map((q) => q.y);
    const m = TILE * 1.4;
    const x = Math.min(...xs) - m;
    const y = Math.min(...ys) - m;
    this.frame = { x, y, w: Math.max(TILE * 8, Math.max(...xs) + m - x), h: Math.max(TILE * 8, Math.max(...ys) + m - y) };
  }

  /** Where the one that got in is, at this step. */
  private walkAt(t: number): { x: number; y: number; a: number } {
    let i = 1;
    while (i < this.pts.length - 1 && (this.pts[i] as { t: number }).t < t) i++;
    const p = this.pts[i - 1] as At & { t: number };
    const q = this.pts[i] as At & { t: number };
    let f = Math.max(0, Math.min(1, (t - p.t) / (q.t - p.t || 1)));
    if (i < this.pts.length - 1 && Math.hypot(q.x - p.x, q.y - p.y) > JUMP) f = f < 0.5 ? 0 : 1;
    return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, a: Math.atan2(q.y - p.y, q.x - p.x) };
  }

  private crack(x: number, y: number): void {
    const o = this.over;
    for (const [w, c] of [[7, 0x25282c], [3, 0xffffff]] as const) {
      o.lineStyle(w, c, 1);
      o.strokePoints([{ x: x - 4, y: y - 27 }, { x: x + 7, y: y - 11 }, { x: x - 6, y: y + 1 }, { x: x + 5, y: y + 13 }, { x: x - 3, y: y + 27 }]);
      o.strokePoints([{ x: x - 6, y: y + 1 }, { x: x - 22, y: y + 9 }]);
      o.strokePoints([{ x: x + 7, y: y - 11 }, { x: x + 22, y: y - 18 }]);
    }
  }

  /** A wire that snapped: two frayed ends, pulled apart. */
  private snap(x: number, y: number, beat: number): void {
    const o = this.over;
    const r = TILE * 0.42;
    const gap = TILE * 0.13;
    for (const s of [-1, 1]) {
      const end = x + s * gap;
      o.lineStyle(13, 0x25282c, 1).lineBetween(x + s * r, y, end, y);
      o.lineStyle(7, 0xd9823b, 1).lineBetween(x + s * r, y, end, y);
      // the copper showing, splayed
      for (const d of [-7, 0, 7]) o.lineStyle(3, 0xffc36b, 1).lineBetween(end, y + d * 0.4, end - s * 9, y + d);
    }
    o.fillStyle(0xffe27a, 0.5 + 0.5 * beat).fillCircle(x, y - 4, 4 + 2 * beat);
  }

  /** A wall knocked down: a heap of what it was. */
  private rubble(x: number, y: number): void {
    const o = this.over;
    const bits: [number, number, number, number][] = [
      [-16, 6, 15, 11],
      [3, 10, 18, 12],
      [14, -4, 13, 10],
      [-6, -10, 14, 10],
      [-20, -8, 9, 8],
    ];
    for (const [dx, dy, w, h] of bits) {
      o.fillStyle(0x25282c, 1).fillRoundedRect(x + dx - w / 2 - 2.5, y + dy - h / 2 - 2.5, w + 5, h + 5, 4);
      o.fillStyle(0xa88a62, 1).fillRoundedRect(x + dx - w / 2, y + dy - h / 2, w, h, 3);
      o.fillStyle(0xcfb48a, 1).fillRect(x + dx - w / 2 + 2, y + dy - h / 2 + 2, w - 5, 2.5);
    }
  }

  /** Bits flying out from (x, y), k from 0 to 1. */
  private burst(x: number, y: number, k: number, colours: readonly number[], reach: number, n = 12): void {
    if (k < 0 || k >= 1) return;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + x;
      const d = reach * (1 - (1 - k) ** 2) * (0.55 + 0.45 * ((i * 7) % 5) / 4);
      this.over.fillStyle(colours[i % colours.length] as number, 1 - k).fillCircle(x + Math.cos(a) * d, y + Math.sin(a) * d, 7 * (1 - k) + 1);
    }
  }

  private ring(x: number, y: number, r: number, colour: number, a: number, w = 6): void {
    if (a > 0 && r > 0) this.over.lineStyle(w, colour, a).strokeCircle(x, y, r);
  }

  /** An ability, k from 0 to 1 through it. */
  private ability(m: Mark, k: number): void {
    const x = tileUnitToWorld(m.x);
    const y = tileUnitToWorld(m.y);
    const tx = m.tx === undefined ? x : tileUnitToWorld(m.tx);
    const ty = m.ty === undefined ? y : tileUnitToWorld(m.ty);
    const o = this.over;
    const out = 1 - k;
    switch (m.kind) {
      case 'blink':
        for (let i = 1; i < 8; i++) {
          const f = i / 8;
          const lift = Math.sin(f * Math.PI) * Math.max(TILE * 0.6, Math.hypot(tx - x, ty - y) * 0.35);
          if (f <= Math.min(1, k * 2.5)) o.fillStyle(0xd9c9ff, 0.85 * out).fillCircle(x + (tx - x) * f, y + (ty - y) * f - lift, 4.5);
        }
        this.ring(x, y, TILE * (0.2 + 0.6 * k), 0xb79bff, out);
        this.ring(tx, ty, TILE * (0.8 - 0.5 * k), 0xe6dcff, out);
        break;
      case 'smash': {
        const r = (m.r ?? 1.5) * TILE;
        this.under.fillStyle(0xff8a3c, 0.3 * out).fillCircle(x, y, r * Math.sqrt(k));
        this.ring(x, y, r * Math.sqrt(k), 0xffb03a, out, 11 * out + 2);
        this.burst(x, y, k, [0xffb03a, 0xd9d4c8, 0x8a8178], r * 1.05, 16);
        break;
      }
      case 'chew':
      case 'bite': {
        // jaws, closing on it three times
        const open = Math.abs(Math.cos(k * Math.PI * 3)) * 22;
        for (const s of [-1, 1]) {
          const pts = [-26, -13, 0, 13, 26].map((dx, i) => ({ x: tx + dx, y: ty + s * (open + (i % 2 ? 4 : 15)) }));
          o.lineStyle(11, 0x25282c, out).strokePoints(pts);
          o.lineStyle(6, 0xffffff, out).strokePoints(pts);
        }
        if (m.kind === 'bite') this.burst(tx, ty, k, [0xffe27a, 0xff7a5a], TILE * 0.8, 9);
        break;
      }
      case 'acid': {
        const r = (m.r ?? 1.2) * TILE * Math.min(1, k * 2.4);
        for (let i = 0; i < 5; i++) this.under.fillStyle(0x9be23a, 0.17 * (0.5 + 0.5 * out)).fillCircle(x, y, r * (1 - i * 0.13));
        this.burst(x, y, k, [0xc6f25a, 0x7fb52c], TILE * 1.2, 14);
        break;
      }
      case 'dig':
      case 'surface':
        this.under.fillStyle(0x5a3d22, 0.75 * out).fillEllipse(x, y + 6, TILE * 0.95, TILE * 0.6);
        this.burst(x, y, k, [0x8a5f35, 0x5a3d22, 0xb98a55], TILE * 0.95, 14);
        break;
      case 'bolt':
        for (let i = 0; i < 4; i++) o.lineStyle(5, 0xff5a4f, out).lineBetween(x - 46 - i * 9 + k * 40, y - 24 + i * 16, x - 14 - i * 9 + k * 40, y - 24 + i * 16);
        this.ring(x, y, TILE * (0.4 + 0.35 * k), 0xff5a4f, out);
        break;
      case 'scream':
        for (let i = 0; i < 3; i++) {
          const q = k * 1.4 - i * 0.2;
          if (q > 0 && q < 1) this.ring(x, y, (m.r ?? 3) * TILE * q, 0xff6ab0, 1 - q, 8);
        }
        break;
      case 'heal':
        this.ring(x, y, (m.r ?? 2) * TILE * Math.sqrt(k), 0x7fe6a0, out, 7);
        for (const s of [-1, 0, 1]) {
          const px = x + s * 26;
          const py = y - 20 - 40 * k + Math.abs(s) * 14;
          for (const [w, c] of [[12, 0x25282c], [7, 0x7fe6a0]] as const) o.lineStyle(w, c, out).lineBetween(px - 9, py, px + 9, py).lineBetween(px, py - 9, px, py + 9);
        }
        break;
      case 'split':
        this.burst(x, y, k, [0x8fc46a, 0x6e9a4e, 0xd9efb0], TILE * 1.1, 14);
        this.ring(x, y, TILE * (0.3 + 0.7 * k), 0x8fc46a, out);
        break;
    }
  }

  /** `t`: seconds. */
  update(t: number): void {
    if (this.t0 < 0) this.t0 = t;
    const s = t - this.t0;
    const g = this.under.clear();
    const o = this.over.clear();
    const beat = 0.5 + 0.5 * Math.sin(s * 6);
    const into = s % (this.lasts + REST);
    const u = Math.min(1, into / this.lasts);
    /** The raid's step now, and how long ago (s, as it's shown) a step was. */
    const step = this.t1 + this.span * u;
    const since = (at: number) => into - ((at - this.t1) / this.span) * this.lasts;

    for (const p of this.traps) {
      const gone = p.broke !== null && step >= p.broke;
      const ago = p.broke === null ? 9 : since(p.broke);
      const lit = p.meant || gone;
      for (let i = 0; i < 7; i++) g.fillStyle(lit ? RED : 0x8fb7d8, (lit ? 0.12 : 0.05) * (0.5 + 0.5 * beat)).fillCircle(p.x, p.y, TILE * (0.95 + 0.14 * beat) * (1 - i * 0.09));
      p.img.setTint(gone ? (ago < 0.16 ? 0xffffff : 0x8a8f96) : p.meant ? Phaser.Display.Color.GetColor(255, Math.round(120 + 110 * beat), Math.round(110 + 110 * beat)) : p.broke !== null ? 0xffffff : 0xaab4be);
      p.img.setScale(p.scale * (gone && ago < 0.3 ? 1 + 0.35 * (1 - ago / 0.3) : p.meant ? 1 + 0.05 * beat : 1));
      if (p.badge) p.badge.setScale(0.75 + 0.12 * beat);
      p.worn?.setVisible(gone).setScale(gone && ago < 0.25 ? 1.4 - 1.6 * ago : 1);
      if (gone) {
        this.crack(p.x, p.y);
        this.burst(p.x, p.y, ago / 0.8, [0xffe27a, 0xff7a5a, 0xc9d0d8], TILE * 1.15, 14);
        this.ring(p.x, p.y, TILE * (0.4 + 0.9 * Math.min(1, ago / 0.5)), RED, 1 - ago / 0.5);
      }
      if (this.w.kind === 'stone' && p.meant)
        for (let i = 0; i < 3; i++) {
          o.lineStyle(4, 0x25282c, 1).strokeCircle(p.x - 20 + i * 20, p.y - TILE * 0.66, 8);
          o.lineStyle(2.5, 0xffffff, 0.5 + 0.5 * beat).strokeCircle(p.x - 20 + i * 20, p.y - TILE * 0.66, 8);
        }
    }

    for (const z of this.w.left) {
      const x = tileUnitToWorld(z.x);
      const y = tileUnitToWorld(z.y);
      g.lineStyle(6, RED, 0.4 + 0.6 * beat).strokeCircle(x, y, TILE * (0.6 + 0.1 * beat));
      for (let i = 0; i < 5; i++) g.fillStyle(RED, 0.12 * (0.5 + 0.5 * beat)).fillCircle(x, y, TILE * 0.7 * (1 - i * 0.1));
    }

    for (const m of this.w.marks) {
      const ago = since(m.t);
      const on = step >= m.t && ago >= 0;
      if (!on) continue;
      const x = tileUnitToWorld(m.x);
      const y = tileUnitToWorld(m.y);
      if (m.kind === 'wire' || m.kind === 'wall') {
        for (let i = 0; i < 5; i++) g.fillStyle(RED, 0.1 * (0.4 + 0.6 * beat)).fillCircle(x, y, TILE * 0.62 * (1 - i * 0.12));
        if (m.kind === 'wire') this.snap(x, y, beat);
        else this.rubble(x, y);
        this.burst(x, y, ago / 0.8, m.kind === 'wire' ? [0xffe27a, 0xff7a5a] : [0xb98a55, 0x8a8178, 0xd9d4c8], TILE, 12);
      } else if (m.kind !== 'part' && ago < SHOWS) {
        this.ability(m, ago / SHOWS);
      }
    }

    this.w.hits.forEach((h, i) => {
      const ago = since(h.t);
      const pop = this.pops[i];
      const on = step >= h.t && ago >= 0 && ago < HIT;
      pop?.setVisible(on);
      if (!on || this.pts.length < 2) return;
      const k = ago / HIT;
      const p = this.traps.find((q) => q.tx === h.x && q.ty === h.y);
      const z = this.walkAt(h.t);
      if (p) {
        p.img.setTint(0xfff2a0).setScale(p.scale * (1 + 0.3 * (1 - k)));
        if (Math.hypot(z.x - p.x, z.y - p.y) > TILE * 0.6) {
          o.lineStyle(10, 0x25282c, 1 - k).lineBetween(p.x, p.y, z.x, z.y);
          o.lineStyle(5, 0xffe27a, 1 - k).lineBetween(p.x, p.y, z.x, z.y);
        }
      }
      this.burst(z.x, z.y, k, [0xffe27a, 0xffffff, 0xff7a5a], TILE * 0.7, 9);
      pop?.setPosition(z.x + 18, z.y - TILE * 0.5 - 40 * k).setAlpha(1 - k * k).setScale(k < 0.15 ? 1.5 - k * 3.3 : 1);
    });

    if (this.pts.length > 1) {
      // its footprints so far, and itself
      let last: At | null = null;
      let n = 0;
      for (let i = 1; i < this.pts.length; i++) {
        const q = this.pts[i] as At & { t: number };
        if (q.t > step) break;
        if (last && Math.hypot(q.x - last.x, q.y - last.y) < 24) continue;
        const p = this.pts[i - 1] as At;
        if (Math.hypot(q.x - p.x, q.y - p.y) > JUMP) {
          last = q;
          continue;
        }
        const a = Math.atan2(q.y - p.y, q.x - p.x);
        const side = n++ % 2 ? 9 : -9;
        g.fillStyle(RED, 0.9).fillEllipse(q.x - Math.sin(a) * side, q.y + Math.cos(a) * side, 13, 13);
        g.fillStyle(0xff8f80, 0.8).fillEllipse(q.x - Math.sin(a) * side, q.y + Math.cos(a) * side, 6, 6);
        last = q;
      }
      const here = (this.pts[0] as { t: number }).t <= step;
      const now = this.walkAt(step);
      if (here) for (let i = 0; i < 6; i++) g.fillStyle(RED, 0.13).fillCircle(now.x, now.y, TILE * 0.85 * (1 - i * 0.1));
      this.walker?.setPosition(now.x, now.y).setRotation(now.a + Math.sin(s * 8) * 0.08).setVisible(here && u < 1);
      const in_ = u >= 1;
      this.home?.setTint(in_ ? (Math.floor(s * 8) % 2 ? 0xff6a5a : 0xffffff) : 0xffffff).setScale(PART_SCALE * (in_ ? 1 + 0.06 * beat : 1));
      if (in_ && this.home) for (let i = 0; i < 7; i++) g.fillStyle(RED, 0.12 * beat).fillCircle(this.home.x, this.home.y, TILE * 1.2 * (1 - i * 0.1));
    }
  }

  destroy(): void {
    for (const o of this.all) o.destroy();
  }
}
