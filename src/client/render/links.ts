// The glow of what powers what, while building: each source's own colour running along its wire to
// the traps it works. Touch (or select) any piece of one and it stands out from the rest.

import type Phaser from 'phaser';
import { type Link, INLET, powerLinks } from '@shared/build/links';
import { TILE, tileToWorld } from '@shared/grid';
import type { Contraption } from '@shared/types/build';
import type { DayConfig } from '@shared/types/day';

/** The inlet's colour, and the ones the sensors take in turn. */
const INLET_COLOUR = 0xffd34d;
const COLOURS = [0x35c8ff, 0xff6a3d, 0xb46bff, 0xff4fa0, 0x2fe0b0, 0xff3b3b, 0x4f7dff];
/** How far apart the beads run, and how fast (world px). */
const GAP = 84;
const SPEED = 120;

interface Line {
  link: Link;
  colour: number;
  pts: { x: number; y: number }[];
  /** The middles of the source and the trap (the line itself runs a little to one side). */
  ends: [{ x: number; y: number }, { x: number; y: number }];
  /** How far along each point is. */
  far: number[];
}

/** A soft light under a part, fading out to its edge. */
function halo(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, colour: number, k: number): void {
  for (let i = 0; i < 9; i++) g.fillStyle(colour, 0.2 * k).fillCircle(x, y, r * (1 - i * 0.07));
}

export class LinkLayer {
  private of: Contraption | null = null;
  private sig = '';
  private lines: Line[] = [];

  constructor(private readonly day: DayConfig) {}

  private refresh(c: Contraption): void {
    const sig = (this.day.fixtures ?? []).map((f) => Number(f.broken)).join('');
    if (c === this.of && sig === this.sig) return;
    this.of = c;
    this.sig = sig;
    const colour = new Map<number, number>([[INLET, INLET_COLOUR]]);
    this.lines = powerLinks(this.day, c).map((link) => {
      if (!colour.has(link.from)) colour.set(link.from, COLOURS[(colour.size - 1) % COLOURS.length] as number);
      // (a few sharing a wire run side by side)
      const side = ((colour.size - 1) % 3) * 5 - 5;
      const raw = link.path.map((t) => tileToWorld(t.x, t.y));
      const pts = raw.map((p, i) => {
        const a = raw[Math.max(0, i - 1)] as { x: number; y: number };
        const b = raw[Math.min(raw.length - 1, i + 1)] as { x: number; y: number };
        const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        return { x: p.x - ((b.y - a.y) / l) * side, y: p.y + ((b.x - a.x) / l) * side };
      });
      const far = [0];
      for (let i = 1; i < pts.length; i++) far.push((far[i - 1] as number) + Math.hypot((pts[i] as { x: number }).x - (pts[i - 1] as { x: number }).x, (pts[i] as { y: number }).y - (pts[i - 1] as { y: number }).y));
      return { link, colour: colour.get(link.from) as number, pts, far, ends: [raw[0] as { x: number; y: number }, raw[raw.length - 1] as { x: number; y: number }] };
    });
  }

  /** `at`: the tile that's touched or selected, if one is. */
  draw(g: Phaser.GameObjects.Graphics, c: Contraption, at: { x: number; y: number } | null, time: number): void {
    this.refresh(c);
    const on = (l: Line) => !!at && l.link.path.some((t) => t.x === at.x && t.y === at.y);
    const picked = this.lines.some(on);
    for (const l of this.lines) {
      const strong = picked && on(l);
      const k = (picked ? (strong ? 1 : 0.14) : 0.72) * (l.link.live ? 1 : 0.35) * (0.9 + 0.1 * Math.sin(time * 4 + l.link.to));
      g.lineStyle(strong ? 26 : 20, l.colour, 0.2 * k).strokePoints(l.pts);
      g.lineStyle(strong ? 15 : 12, l.colour, 0.3 * k).strokePoints(l.pts);
      g.lineStyle(strong ? 8 : 5.5, l.colour, 0.95 * k).strokePoints(l.pts);
      const [start, end] = l.ends;
      const pulse = 0.5 + 0.5 * Math.sin(time * 4.5 + l.link.to);
      halo(g, end.x, end.y, TILE * ((strong ? 0.86 : 0.74) + 0.12 * pulse), l.colour, k * (0.5 + 0.5 * pulse));
      if (strong) halo(g, start.x, start.y, TILE * (0.7 + 0.08 * pulse), l.colour, 0.8 * k);
      if (!l.link.live) continue;
      // beads, from the source to the trap
      const total = l.far[l.far.length - 1] as number;
      for (let d = (time * SPEED) % GAP; d < total; d += GAP) {
        let i = 1;
        while (i < l.far.length - 1 && (l.far[i] as number) < d) i++;
        const a = l.pts[i - 1] as { x: number; y: number };
        const b = l.pts[i] as { x: number; y: number };
        const f = (d - (l.far[i - 1] as number)) / ((l.far[i] as number) - (l.far[i - 1] as number) || 1);
        const x = a.x + (b.x - a.x) * f;
        const y = a.y + (b.y - a.y) * f;
        g.fillStyle(l.colour, 0.5 * k).fillCircle(x, y, strong ? 11 : 8);
        g.fillStyle(0xffffff, 0.95 * k).fillCircle(x, y, strong ? 5.5 : 4);
      }
    }
  }
}
