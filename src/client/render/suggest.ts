// The wire that's suggested: see-through pieces on the tiles it could go (shared/build/suggest.ts),
// breathing, with a light running along the way from the power to the trap.

import type Phaser from 'phaser';
import { TILE, key, tileToWorld } from '@shared/grid';
import { type Suggestion, suggestWires } from '@shared/build/suggest';
import type { Contraption } from '@shared/types/build';
import type { DayConfig } from '@shared/types/day';
import { TEX, scaleFor } from '../core/assets';
import { maskOf, wireSprite } from './autotile';
import { DEPTH } from './layers';

const GOLD = 0xffd34d;

export class SuggestLayer {
  private readonly pool: Phaser.GameObjects.Image[] = [];
  private readonly g: Phaser.GameObjects.Graphics;
  private of: Contraption | null = null;
  private id = -1;
  /** What's suggested now. */
  now: Suggestion | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly day: DayConfig,
  ) {
    this.g = scene.add.graphics().setDepth(DEPTH.wires + 5_950);
  }

  /** `id`: the part it's for (null: none). `time`: seconds. */
  draw(c: Contraption, id: number | null, time: number): void {
    this.g.clear();
    if (id === null) this.now = null;
    else if (c !== this.of || id !== this.id) this.now = suggestWires(this.day, c, id);
    this.of = id === null ? null : c;
    this.id = id ?? -1;
    const tiles = this.now?.tiles ?? [];
    const here = new Set([...c.wires.map((w) => key(w.x, w.y)), ...c.parts.map((p) => key(p.x, p.y)), key(this.day.inlet.x, this.day.inlet.y), ...(this.now?.way ? tiles.map((t) => key(t.x, t.y)) : [])]);
    const beat = 0.5 + 0.5 * Math.sin(time * 4);
    tiles.forEach((t, i) => {
      const at = tileToWorld(t.x, t.y);
      for (let j = 0; j < 4; j++) this.g.fillStyle(GOLD, 0.13 * (0.6 + 0.4 * beat)).fillRoundedRect(at.x - TILE * (0.44 - j * 0.07), at.y - TILE * (0.44 - j * 0.07), TILE * (0.88 - j * 0.14), TILE * (0.88 - j * 0.14), 12);
      let s = this.pool[i];
      if (!s) this.pool.push((s = this.scene.add.image(0, 0, TEX.parts, 'wire_straight').setDepth(DEPTH.wires + 5_960)));
      const w = wireSprite(maskOf(t.x, t.y, (x, y) => here.has(key(x, y))));
      s.setTexture(TEX.parts, w.frame)
        .setScale(scaleFor(w.frame))
        .setPosition(at.x, at.y)
        .setAngle(w.turns * 90)
        .setAlpha(0.6 + 0.25 * beat)
        .setVisible(true);
      if (!this.now?.way) {
        // a plus, so it's plain it can be put there
        this.g.lineStyle(5, 0xffffff, 0.55 + 0.4 * beat).lineBetween(at.x - 9, at.y, at.x + 9, at.y).lineBetween(at.x, at.y - 9, at.x, at.y + 9);
      }
    });
    for (let i = tiles.length; i < this.pool.length; i++) this.pool[i]?.setVisible(false);
    if (this.now?.way && tiles.length) {
      const k = (time * 5) % (tiles.length + 2);
      const t = tiles[Math.floor(k)];
      if (t) {
        const at = tileToWorld(t.x, t.y);
        for (let j = 0; j < 4; j++) this.g.fillStyle(0xffffff, 0.16).fillCircle(at.x, at.y, 22 - j * 5);
      }
    }
  }

  /** The tiles tapping here would lay (empty: nothing's suggested here). */
  tap(t: { x: number; y: number } | null): { x: number; y: number }[] {
    const i = t && this.now ? this.now.tiles.findIndex((q) => q.x === t.x && q.y === t.y) : -1;
    if (i < 0 || !this.now) return [];
    return this.now.way ? this.now.tiles.slice(0, i + 1) : [this.now.tiles[i] as { x: number; y: number }];
  }
}
