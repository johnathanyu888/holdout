// Turns sim events into effects: red hit flashes, blood (spray on hits, stains
// and a splat on death that soak into the ground and fade), damage numbers,
// squash-and-fade deaths with a skull floating up, part pops, the breach alarm,
// and thunder over the woods during the raid.

import Phaser from 'phaser';
import { SPELLS, type SimEvent } from '@shared/sim';
import { PART_SCALE } from '../core/assets';
import type { EntityLayer } from './entities';
import { DEPTH, tileUnitToWorld } from './layers';
import { LAWN_END, LAWN_ORIGIN, TILE } from '@shared/grid';
import { sfx } from '../core/audio';
import { type ZombieLayer, type ZombieView, destroyView, flashView } from './zombies';

/** Damage is summed per zombie and shown at most this often (saws hit every step). */
const NUMBER_INTERVAL_MS = 300;
/** Blood spray at most this often per zombie (saws hit every step). */
const SPRAY_INTERVAL_MS = 140;
/** Ground stains kept at once (oldest go first). */
const MAX_STAINS = 70;
const DROP_KEY = 'blood-drop';
const SPLAT_KEYS = ['blood-splat-a', 'blood-splat-b', 'blood-splat-c'];
const SKULL_KEY = 'fx-skull';
export const NO_SIGNAL_KEY = 'fx-no-signal';

export class FxLayer {
  /** What a collapsed house leaves on the ground (cleared with the next night). */
  private wreck: Phaser.GameObjects.GameObject[] = [];
  private readonly pending = new Map<number, { amount: number; x: number; y: number; since: number }>();
  private readonly lastSpray = new Map<number, number>();
  private stains: Phaser.GameObjects.Image[] = [];
  /** Next thunder strike (scene ms); 0 = not scheduled yet. */
  private nextThunder = 0;
  private bolt: Phaser.GameObjects.Graphics | null = null;
  /** Broken-circuit pins, one per snapped live wire (by tile key): they stay for the rest of the night. */
  /** Where each zombie died this night (world px), for the skull markers. */
  private deaths: { x: number; y: number }[] = [];
  /** Zombies still playing their death squash (finishDeaths() clears them at once). */
  private readonly dying = new Set<ZombieView>();
  /** Damage numbers still floating up. */
  private readonly numbers = new Set<Phaser.GameObjects.Text>();
  /** The skull markers laid down at the end of a won night. */
  private marks: Phaser.GameObjects.Image[] = [];
  private readonly breaks = new Map<string, { pin: Phaser.GameObjects.Container; t0: number }>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly zombies: ZombieLayer,
    private readonly entities: EntityLayer,
    private readonly freezeHeld: () => boolean = () => false,
  ) {
    this.makeBloodTextures();
    this.makeSkullTexture();
    this.makeNoSignalTexture();
  }

  /** A broken-signal badge: a red disc, a white lightning bolt, a dark slash through it. */
  private makeNoSignalTexture(): void {
    if (this.scene.textures.exists(NO_SIGNAL_KEY)) return;
    const g = this.scene.add.graphics();
    g.fillStyle(0x25282c, 1).fillCircle(32, 32, 31);
    g.fillStyle(0xe8394a, 1).fillCircle(32, 32, 26);
    g.fillStyle(0xffffff, 1);
    g.fillPoints([{ x: 36, y: 10 }, { x: 20, y: 35 }, { x: 31, y: 35 }, { x: 27, y: 54 }, { x: 44, y: 28 }, { x: 33, y: 28 }], true);
    g.lineStyle(7, 0x25282c, 1).lineBetween(15, 15, 49, 49);
    g.lineStyle(3, 0xffffff, 1).lineBetween(15, 15, 49, 49);
    g.generateTexture(NO_SIGNAL_KEY, 64, 64);
    g.destroy();
  }

  /**
   * A working circuit just broke: a burst of red and yellow sparks where the wire
   * snapped (the badges go on what it cut off, see cutOff).
   */
  private circuitBreak(x: number, y: number): void {
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = this.scene.add
        .circle(x, y, 3, i % 2 ? 0xff5a4a : 0xffe27a, 1)
        .setDepth(DEPTH.fx + 32)
        .setBlendMode(Phaser.BlendModes.ADD);
      this.scene.tweens.add({
        targets: sp,
        x: x + Math.cos(a) * (24 + Math.random() * 26),
        y: y + Math.sin(a) * (24 + Math.random() * 26),
        alpha: 0,
        duration: 380 + Math.random() * 220,
        onComplete: () => sp.destroy(),
      });
    }
    const ring = this.scene.add.circle(x, y, 18).setStrokeStyle(4, 0xff4d5e, 0.9).setDepth(DEPTH.fx + 31);
    this.scene.tweens.add({ targets: ring, scale: 2.6, alpha: 0, duration: 520, onComplete: () => ring.destroy() });
  }

  /** A small broken-circuit badge at (x, y) for the rest of the night (`tile`: how big, in css px, and what it's on). */
  private pinBreak(k: string, x: number, y: number, size: number): void {
    if (this.breaks.has(k)) return;
    const badge = this.scene.add.image(0, 0, NO_SIGNAL_KEY).setScale(size / 64);
    const pin = this.scene.add.container(x, y, [badge]).setDepth(DEPTH.fx + 8500).setScale(0);
    this.breaks.set(k, { pin, t0: this.scene.time.now + Math.random() * 180 });
  }

  /** A wire still standing on a circuit that's been cut: a small badge on it. */
  cutOffWire(x: number, y: number): void {
    this.pinBreak(`w${x},${y}`, tileUnitToWorld(x + 0.5), tileUnitToWorld(y + 0.5), 17);
  }

  /** The wire itself has gone now: its badge goes too. */
  clearCutOff(x: number, y: number): void {
    const b = this.breaks.get(`w${x},${y}`);
    b?.pin.destroy();
    this.breaks.delete(`w${x},${y}`);
  }

  /** A trap whose wire was cut: the same badge over it, for the rest of the night. */
  cutOff(x: number, y: number): void {
    this.pinBreak(`t${x},${y}`, tileUnitToWorld(x + 0.5), tileUnitToWorld(y + 0.5) - 26, 22);
  }

  /** Keeps the broken-circuit badges popping in and the same size on screen. */
  private updateBreaks(now: number): void {
    if (!this.breaks.size) return;
    const dpr = (this.scene.registry.get('viewport') as { dpr?: number } | undefined)?.dpr ?? 1;
    const u = dpr / this.scene.cameras.main.zoom;
    for (const b of this.breaks.values()) {
      const t = (now - b.t0) / 1000;
      // pop in (overshoot), then stay put, a little see-through
      const pop = t < 0 ? 0 : t < 0.25 ? Phaser.Math.Easing.Back.Out(t / 0.25) : 1;
      b.pin.setScale(Math.min(u, 1.9) * pop);
      b.pin.setAlpha(0.85);
    }
  }

  /** A pale skull: cranium, cheeks, dark eye sockets and nose, a row of teeth. */
  private makeSkullTexture(): void {
    if (this.scene.textures.exists(SKULL_KEY)) return;
    const g = this.scene.add.graphics();
    g.fillStyle(0xe9e4d8, 1).fillCircle(20, 17, 15);
    g.fillRoundedRect(10, 22, 20, 12, 4);
    g.fillStyle(0x1b1418, 1).fillEllipse(14, 18, 8, 9).fillEllipse(26, 18, 8, 9);
    g.fillTriangle(20, 23, 17.5, 28, 22.5, 28);
    g.fillStyle(0x1b1418, 0.85);
    for (let i = 0; i < 4; i++) g.fillRect(13 + i * 4.2, 30, 1.6, 4);
    g.generateTexture(SKULL_KEY, 40, 38);
    g.destroy();
  }

  /** A skull rises from where a zombie died, sways, glows faintly and fades. */
  /** When a skull last rose off each spot (so a kill zone doesn't pile them up into a heap). */
  private skullAt = new Map<string, number>();
  skull(wx: number, wy: number): void {
    const spot = `${Math.round(wx / 48)},${Math.round(wy / 48)}`;
    const now = this.scene.time.now;
    if (now - (this.skullAt.get(spot) ?? -1e9) < 700) return;
    this.skullAt.set(spot, now);
    const s = this.scene.add
      .image(wx, wy - 10, SKULL_KEY)
      .setDepth(DEPTH.fx + 50)
      .setScale(0.4)
      .setAlpha(0)
      .setTint(0xdfe8ff);
    const sway = (Math.random() < 0.5 ? -1 : 1) * (10 + Math.random() * 10);
    this.scene.tweens.add({ targets: s, alpha: { from: 0, to: 0.85 }, scale: 0.75, duration: 260, ease: 'Back.easeOut' });
    this.scene.tweens.add({ targets: s, y: wy - 90, duration: 1500, ease: 'Sine.easeOut' });
    this.scene.tweens.add({ targets: s, x: wx + sway, angle: sway * 0.6, duration: 1500, ease: 'Sine.easeInOut' });
    this.scene.tweens.add({ targets: s, alpha: 0, delay: 900, duration: 600, onComplete: () => s.destroy() });
  }

  /**
   * Thunder during the raid: every 7-15s a flash lights the screen (twice, the
   * second fainter), a jagged bolt strikes somewhere in the woods round the
   * clearing, and the view gives a small shake.
   */
  storm(now: number): void {
    if (!this.nextThunder) this.nextThunder = now + 2500 + Math.random() * 4000;
    if (now < this.nextThunder) return;
    this.nextThunder = now + 7000 + Math.random() * 8000;
    sfx.play('thunder', { vol: 0.8 + Math.random() * 0.3 });
    const cam = this.scene.cameras.main;
    cam.flash(140, 200, 215, 255, true);
    this.scene.time.delayedCall(220, () => cam.flash(260, 150, 170, 230, true));
    this.scene.time.delayedCall(260, () => cam.shake(220, 0.0025));
    // Strike a point in the woods just outside the lawn.
    const side = Math.floor(Math.random() * 4);
    const along = LAWN_ORIGIN + Math.random() * (LAWN_END - LAWN_ORIGIN);
    const out = 70 + Math.random() * 120;
    const gx = side === 0 ? along : side === 1 ? LAWN_END + out : side === 2 ? along : LAWN_ORIGIN - out;
    const gy = side === 0 ? LAWN_ORIGIN - out : side === 1 ? along : side === 2 ? LAWN_END + out : along;
    const pts: { x: number; y: number }[] = [];
    const top = gy - 700;
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      pts.push({ x: gx + (i === steps ? 0 : (Math.random() - 0.5) * 70 * (1 - t * 0.5)), y: top + (gy - top) * t });
    }
    this.bolt?.destroy();
    const g = this.scene.add.graphics().setDepth(DEPTH.fx + 40).setBlendMode(Phaser.BlendModes.ADD);
    g.lineStyle(16, 0x8fb6ff, 0.25).strokePoints(pts);
    g.lineStyle(6, 0xcfe0ff, 0.6).strokePoints(pts);
    g.lineStyle(2.5, 0xffffff, 1).strokePoints(pts);
    g.fillStyle(0xcfe0ff, 0.35).fillCircle(gx, gy, 46);
    this.bolt = g;
    this.scene.tweens.add({ targets: g, alpha: 0, duration: 420, ease: 'Quad.easeIn', onComplete: () => g.destroy() });
  }

  /** A round drop, and three irregular splats (a blob ringed with droplets). */
  private makeBloodTextures(): void {
    const t = this.scene.textures;
    if (!t.exists(DROP_KEY)) {
      const g = this.scene.add.graphics();
      g.fillStyle(0x7a0a0a, 1).fillCircle(8, 8, 7);
      g.fillStyle(0xc4161a, 1).fillCircle(7, 7, 5.5);
      g.generateTexture(DROP_KEY, 16, 16);
      g.destroy();
    }
    SPLAT_KEYS.forEach((key, n) => {
      if (t.exists(key)) return;
      const g = this.scene.add.graphics();
      const c = 40;
      let seed = 17 + n * 31;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const blobs: [number, number, number][] = [[c, c, 15 + rnd() * 3]];
      for (let i = 0; i < 6; i++) {
        const a = rnd() * Math.PI * 2;
        const d = 7 + rnd() * 9;
        blobs.push([c + Math.cos(a) * d, c + Math.sin(a) * d, 6 + rnd() * 6]);
      }
      for (let i = 0; i < 9; i++) {
        const a = rnd() * Math.PI * 2;
        const d = 22 + rnd() * 14;
        blobs.push([c + Math.cos(a) * d, c + Math.sin(a) * d, 1.5 + rnd() * 3]);
      }
      g.fillStyle(0x5c0708, 1);
      for (const [x, y, r] of blobs) g.fillCircle(x, y, r + 1.5);
      g.fillStyle(0x9e1015, 1);
      for (const [x, y, r] of blobs) g.fillCircle(x, y, r);
      g.fillStyle(0xc81b20, 1).fillCircle(c - 4, c - 4, 7);
      g.generateTexture(key, c * 2, c * 2);
      g.destroy();
    });
  }

  /**
   * Tesla arc: a jagged bolt from the coil to its target, then on to the next,
   * drawn twice (wide cyan glow, thin white core) and re-jagged while it fades.
   */
  private lightning(x: number, y: number, to: { x: number; y: number }[]): void {
    const pts = [{ x: tileUnitToWorld(x), y: tileUnitToWorld(y) - 10 }, ...to.map((p) => ({ x: tileUnitToWorld(p.x), y: tileUnitToWorld(p.y) }))];
    const g = this.scene.add.graphics().setDepth(DEPTH.fx + 5).setBlendMode(Phaser.BlendModes.ADD);
    const draw = (alpha: number) => {
      g.clear();
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i] as { x: number; y: number };
        const b = pts[i + 1] as { x: number; y: number };
        const n = 7;
        const path: { x: number; y: number }[] = [a];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        for (let k = 1; k < n; k++) {
          const off = (Math.random() - 0.5) * Math.min(26, len * 0.35);
          path.push({ x: a.x + (dx * k) / n - (dy / len) * off, y: a.y + (dy * k) / n + (dx / len) * off });
        }
        path.push(b);
        for (const [w, col, al] of [
          [10, 0x3fd8ff, 0.35],
          [3, 0xffffff, 0.95],
        ] as const) {
          g.lineStyle(w, col, al * alpha).beginPath();
          g.moveTo(path[0]!.x, path[0]!.y);
          for (const p of path) g.lineTo(p.x, p.y);
          g.strokePath();
        }
        g.fillStyle(0xd8fbff, 0.8 * alpha).fillCircle(b.x, b.y, 9);
      }
    };
    draw(1);
    const state = { t: 1 };
    this.scene.tweens.add({
      targets: state,
      t: 0,
      duration: 260,
      onUpdate: () => draw(state.t),
      onComplete: () => g.destroy(),
    });
  }

  /** A few drops flying off the wound. */
  private spray(wx: number, wy: number, now: number, id: number, n: number): void {
    const last = this.lastSpray.get(id) ?? -1e9;
    if (now - last < SPRAY_INTERVAL_MS) return;
    this.lastSpray.set(id, now);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 14 + Math.random() * 22;
      const s = this.scene.add
        .image(wx, wy, DROP_KEY)
        .setScale(0.5 + Math.random() * 0.4)
        .setDepth(DEPTH.zombies + wy + 2);
      this.scene.tweens.add({
        targets: s,
        x: wx + Math.cos(a) * d,
        y: wy + Math.sin(a) * d + 6,
        scale: 0.18,
        alpha: 0,
        duration: 320 + Math.random() * 160,
        ease: 'Quad.easeOut',
        onComplete: () => s.destroy(),
      });
    }
    if (Math.random() < 0.35) this.stain(wx + (Math.random() - 0.5) * 16, wy + (Math.random() - 0.5) * 16, 0.22 + Math.random() * 0.15, 5000);
  }

  /** A stain on the ground (under parts and zombies) that fades away after a while. */
  private stain(wx: number, wy: number, scale: number, holdMs: number): void {
    const s = this.scene.add
      .image(wx, wy, SPLAT_KEYS[Math.floor(Math.random() * SPLAT_KEYS.length)] as string)
      .setScale(scale * 0.6)
      .setRotation(Math.random() * Math.PI * 2)
      .setAlpha(0.85)
      .setDepth(DEPTH.ground + 3);
    this.scene.tweens.add({ targets: s, scale, duration: 160, ease: 'Quad.easeOut' });
    this.scene.tweens.add({
      targets: s,
      alpha: 0,
      delay: holdMs,
      duration: 2500,
      onComplete: () => {
        s.destroy();
        this.stains = this.stains.filter((x) => x !== s);
      },
    });
    this.stains.push(s);
    while (this.stains.length > MAX_STAINS) this.stains.shift()?.destroy();
  }

  consume(events: readonly SimEvent[], now: number): void {
    for (const e of events) {
      switch (e.type) {
        case 'hit': {
          const v = this.zombies.get(e.id);
          if (v && e.amount >= 5) flashView(this.scene, v); // (fire's many small burns don't flash)
          this.spray(tileUnitToWorld(e.x), tileUnitToWorld(e.y), now, e.id, e.amount >= 30 ? 7 : 3);
          const p = this.pending.get(e.id);
          if (p) {
            p.amount += e.amount;
            p.x = e.x;
            p.y = e.y;
          } else this.pending.set(e.id, { amount: e.amount, x: e.x, y: e.y, since: now });
          break;
        }
        case 'death': {
          this.flushOne(e.id);
          this.lastSpray.delete(e.id);
          this.stain(tileUnitToWorld(e.x), tileUnitToWorld(e.y), 0.85 + Math.random() * 0.3, 8000);
          this.skull(tileUnitToWorld(e.x), tileUnitToWorld(e.y));
          this.deaths.push({ x: tileUnitToWorld(e.x), y: tileUnitToWorld(e.y) });
          this.spray(tileUnitToWorld(e.x), tileUnitToWorld(e.y), now + SPRAY_INTERVAL_MS * 2, -e.id, 9);
          const v = this.zombies.release(e.id);
          if (v) {
            this.dying.add(v);
            for (const p of [v.body, v.armL, v.armR]) p.clearTint();
            v.root.setData('flash', false);
            this.scene.tweens.add({
              targets: v.root,
              scaleX: v.size * 1.35,
              scaleY: v.size * 0.15,
              alpha: 0,
              duration: 380,
              ease: 'Quad.easeIn',
              onComplete: () => {
                this.dying.delete(v);
                destroyView(v);
              },
            });
            this.scene.tweens.add({ targets: v.shadow, alpha: 0, duration: 380 });
            v.hp.setVisible(false);
          }
          break;
        }
        case 'zap':
          this.lightning(e.x, e.y, e.to);
          break;
        case 'blast':
          this.blast(e.x, e.y, e.r);
          break;
        case 'scream':
          this.scream(e.x, e.y, e.r);
          break;
        case 'heal':
          this.heal(e.x, e.y, e.r, e.to, e.amount);
          break;
        case 'ability':
          this.ability(e);
          break;
        case 'corrode': {
          // acid eating at it: what it lost, in green, and a hiss of fumes
          const x = tileUnitToWorld(e.x + 0.5);
          const y = tileUnitToWorld(e.y + 0.5);
          if (!e.wire) {
            const t = this.scene.add
              .text(x, y - 20, `-${Math.round(e.f * 100)}%`, { fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif', fontStyle: '900', fontSize: '19px', color: '#d4e85a', stroke: '#1E2328', strokeThickness: 6 })
              .setOrigin(0.5)
              .setResolution(3)
              .setDepth(DEPTH.fx + 400);
            this.scene.tweens.add({ targets: t, y: y - 48, alpha: 0, duration: 900, ease: 'Cubic.easeIn', onComplete: () => t.destroy() });
          }
          for (let i = 0; i < (e.wire ? 2 : 5); i++) {
            const f = this.scene.add.circle(x + (Math.random() - 0.5) * 34, y + (Math.random() - 0.5) * 26, 4 + Math.random() * 4, 0xc4e04a, 0.7).setDepth(DEPTH.fx + 20);
            this.scene.tweens.add({ targets: f, y: f.y - 26, scale: 1.6, alpha: 0, duration: 600 + Math.random() * 300, onComplete: () => f.destroy() });
          }
          sfx.play('sizzle');
          break;
        }
        case 'ignite':
          sfx.play('ignite');
          break;
        case 'slam':
          this.slam(e.x, e.y, e.hit);
          break;
        case 'knock':
          this.knock(e.x, e.y);
          break;
        case 'split':
          this.burst(e.x, e.y);
          if (e.ids.length >= 4) this.callout('They hatch', e.x, e.y, '#f0b5ae');
          break;
        case 'spell':
          this.spell(e.kind, e.x, e.y, e.r);
          break;
        case 'combo':
          this.comboPop(e.name, e.x, e.y);
          break;
        case 'wallBroken': {
          // A wall gives way: a burst of splinters (or stone chips) and dust.
          const x = tileUnitToWorld(e.x + 0.5);
          const y = tileUnitToWorld(e.y + 0.5);
          this.scene.cameras.main.shake(140, 0.002);
          for (let i = 0; i < 10; i++) {
            const a = Math.random() * Math.PI * 2;
            const bit = this.scene.add
              .rectangle(x, y, 5 + Math.random() * 6, 3 + Math.random() * 4, i % 3 ? 0x8a6a48 : 0x9a958d, 1)
              .setRotation(a)
              .setDepth(DEPTH.fx + 30);
            this.scene.tweens.add({
              targets: bit,
              x: x + Math.cos(a) * (20 + Math.random() * 26),
              y: y + Math.sin(a) * (20 + Math.random() * 26),
              angle: (Math.random() - 0.5) * 360,
              alpha: 0,
              duration: 420 + Math.random() * 200,
              ease: 'Quad.easeOut',
              onComplete: () => bit.destroy(),
            });
          }
          const dust = this.scene.add.circle(x, y, 18, 0xb8ada0, 0.45).setDepth(DEPTH.fx + 29);
          this.scene.tweens.add({ targets: dust, scale: 2.2, alpha: 0, duration: 600, onComplete: () => dust.destroy() });
          break;
        }
        case 'wireBroken': {
          // A wire snaps: a quick flash of sparks (and the broken-signal badge if it was live).
          const x = tileUnitToWorld(e.x + 0.5);
          const y = tileUnitToWorld(e.y + 0.5);
          if (e.live) this.circuitBreak(x, y);
          for (let i = 0; i < 7; i++) {
            const a = Math.random() * Math.PI * 2;
            const sp = this.scene.add.circle(x, y, 2.2, 0xfff2b0, 1).setDepth(DEPTH.fx + 31).setBlendMode(Phaser.BlendModes.ADD);
            this.scene.tweens.add({
              targets: sp,
              x: x + Math.cos(a) * (14 + Math.random() * 18),
              y: y + Math.sin(a) * (14 + Math.random() * 18),
              alpha: 0,
              duration: 260 + Math.random() * 160,
              onComplete: () => sp.destroy(),
            });
          }
          break;
        }
        case 'worn': {
          // Worn out: a shudder and a puff of grey smoke, then it stays dark.
          const s = this.entities.partSprite(e.partId);
          if (!s) break;
          this.scene.tweens.add({ targets: s, angle: { from: s.angle - 8, to: s.angle }, duration: 260, ease: 'Elastic.easeOut' });
          for (let i = 0; i < 6; i++) {
            const puff = this.scene.add
              .circle(s.x + (Math.random() - 0.5) * 24, s.y + (Math.random() - 0.5) * 16, 7 + Math.random() * 6, 0x8a8580, 0.55)
              .setDepth(s.depth + 2);
            this.scene.tweens.add({
              targets: puff,
              y: puff.y - 26 - Math.random() * 20,
              scale: 1.8,
              alpha: 0,
              duration: 700 + Math.random() * 300,
              ease: 'Quad.easeOut',
              onComplete: () => puff.destroy(),
            });
          }
          break;
        }
        case 'partFired': {
          const s = this.entities.partSprite(e.partId);
          if (s && ['flame_vent', 'wrecking_ball', 'crusher'].includes(s.frame.name)) break;
          if (s) {
            this.scene.tweens.add({
              targets: s,
              scale: { from: PART_SCALE * 1.18, to: PART_SCALE },
              duration: 180,
              ease: 'Back.easeOut',
            });
          }
          break;
        }
        case 'breach': {
          const h = this.entities.houseSprite();
          if (h) h.setTint(0xff8a80);
          this.scene.cameras.main.shake(200, 0.004);
          break;
        }
        default:
          break;
      }
    }
  }

  /**
   * A raid action lands. Lightning: a jagged bolt from the sky, a white flash and
   * a scorched ring. Freeze: a frost circle that blooms and fades, with ice glints.
   * Overcharge: a gold ring snapping onto the trap.
   */
  spell(kind: 'lightning' | 'freeze' | 'overcharge', x: number, y: number, r: number): void {
    const wx = tileUnitToWorld(x);
    const wy = tileUnitToWorld(y);
    const R = tileUnitToWorld(r) - tileUnitToWorld(0);
    const d = DEPTH.fx + 90;
    if (kind === 'lightning') {
      this.scene.cameras.main.shake(260, 0.008);
      this.scene.cameras.main.flash(120, 200, 230, 255);
      const g = this.scene.add.graphics().setDepth(d + 2).setBlendMode(Phaser.BlendModes.ADD);
      const pts: [number, number][] = [[wx + (Math.random() - 0.5) * 40, wy - 520]];
      for (let i = 1; i <= 9; i++) pts.push([wx + (Math.random() - 0.5) * 34 * (1 - i / 10), wy - 520 + (520 * i) / 9]);
      for (const [w, col, a] of [[12, 0x7fe6f0, 0.35], [5, 0xd8fbff, 0.9], [2, 0xffffff, 1]] as const) {
        g.lineStyle(w, col, a).beginPath().moveTo(pts[0]![0], pts[0]![1]);
        for (const [px, py] of pts) g.lineTo(px, py);
        g.strokePath();
      }
      this.scene.tweens.add({ targets: g, alpha: 0, duration: 320, delay: 60, onComplete: () => g.destroy() });
      const ring = this.scene.add.circle(wx, wy, R, 0xd8fbff, 0.35).setDepth(d + 1).setBlendMode(Phaser.BlendModes.ADD).setScale(0.3);
      this.scene.tweens.add({ targets: ring, scale: 1.1, alpha: 0, duration: 420, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });
      const scorch = this.scene.add.ellipse(wx, wy, R * 1.4, R * 1.1, 0x120c08, 0.4).setDepth(DEPTH.wires + 4500);
      this.scene.tweens.add({ targets: scorch, alpha: 0, delay: 2000, duration: 3000, onComplete: () => scorch.destroy() });
      sfx.play('thunder', { vol: 0.8 });
      sfx.play('zap');
    } else if (kind === 'freeze') {
      this.freezeField(wx, wy, R, d);
      sfx.play('freeze');
    } else {
      const ring = this.scene.add.circle(wx, wy, R * 2.2, 0, 0).setStrokeStyle(4, 0xffd34d, 1).setDepth(d);
      this.scene.tweens.add({ targets: ring, scale: 0.45, alpha: 0, duration: 380, ease: 'Cubic.easeIn', onComplete: () => ring.destroy() });
      sfx.play('powerOn', { pitch: 1.4 });
    }
  }

  /**
   * Freeze: ice creeps out from the tile, cracks running ahead of it (jagged lines
   * branching outward), the patch frosting over as a pale sheet with a bright rim;
   * it holds while the zombies inside stay frozen (3s), then splinters into shards.
   */
  private freezeField(wx: number, wy: number, R: number, d: number): void {
    const HOLD = 3000;
    // the chill: a frosty ring further out, where zombies are slowed (not frozen)
    const outerR = R * (SPELLS.freeze.chillRadius / SPELLS.freeze.radius);
    const chill = this.scene.add.circle(wx, wy, outerR, 0xbfeeff, 0).setStrokeStyle(2, 0xdff8ff, 0.55).setDepth(d - 1).setScale(0.3);
    this.scene.tweens.add({ targets: chill, scale: 1, fillAlpha: 0.12, duration: 620, ease: 'Cubic.easeOut' });
    // the ice sheet, frosting in
    const sheet = this.scene.add.circle(wx, wy, R, 0xcff6ff, 0.0).setDepth(d).setScale(0.2);
    this.scene.tweens.add({ targets: sheet, scale: 1, fillAlpha: 0.32, duration: 420, ease: 'Cubic.easeOut' });
    const rim = this.scene.add.circle(wx, wy, R, 0, 0).setStrokeStyle(3, 0xeaffff, 0.9).setDepth(d + 1).setScale(0.2);
    this.scene.tweens.add({ targets: rim, scale: 1, duration: 420, ease: 'Cubic.easeOut' });
    // cracks: jagged branching lines grown outward segment by segment
    const g = this.scene.add.graphics().setDepth(d + 2);
    const cracks: { pts: [number, number][]; at: number }[] = [];
    const N = 9;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2 + Math.random() * 0.4;
      const pts: [number, number][] = [[wx, wy]];
      let a = a0;
      let r = 0;
      while (r < R * 0.98) {
        r += R * (0.12 + Math.random() * 0.1);
        a += (Math.random() - 0.5) * 0.6;
        pts.push([wx + Math.cos(a) * Math.min(r, R), wy + Math.sin(a) * Math.min(r, R)]);
      }
      cracks.push({ pts, at: Math.random() * 120 });
      // a side branch
      const k = 1 + Math.floor(Math.random() * (pts.length - 2));
      const b = pts[k] as [number, number];
      const ba = a0 + (Math.random() < 0.5 ? -0.9 : 0.9);
      cracks.push({ pts: [b, [b[0] + Math.cos(ba) * R * 0.25, b[1] + Math.sin(ba) * R * 0.25]], at: 180 + Math.random() * 120 });
    }
    const start = this.scene.time.now;
    const draw = () => {
      const t = this.scene.time.now - start;
      g.clear();
      for (const c of cracks) {
        const k = Math.max(0, Math.min(1, (t - c.at) / 360));
        if (k <= 0) continue;
        const n = Math.max(1, Math.floor(k * (c.pts.length - 1)));
        for (const [w, col, al] of [[4, 0x5fb8d8, 0.5], [1.8, 0xffffff, 0.95]] as const) {
          g.lineStyle(w, col, al).beginPath().moveTo(c.pts[0]![0], c.pts[0]![1]);
          for (let j = 1; j <= n; j++) g.lineTo(c.pts[j]![0], c.pts[j]![1]);
          g.strokePath();
        }
      }
    };
    const ticker = this.scene.time.addEvent({ delay: 16, loop: true, callback: draw });
    // frost glints
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * R * 0.9;
      const glint = this.scene.add.star(wx + Math.cos(a) * r, wy + Math.sin(a) * r, 4, 1.5, 5, 0xffffff, 0.9).setDepth(d + 3).setScale(0);
      this.scene.tweens.add({ targets: glint, scale: 1, alpha: 0.2, yoyo: true, repeat: 2, delay: 200 + Math.random() * 1500, duration: 300 });
    }
    // the thaw: the ice splinters into shards and melts away
    const thaw = () => {
      if (this.freezeHeld()) { this.scene.time.delayedCall(100, thaw); return; }
      this.scene.tweens.add({ targets: chill, alpha: 0, duration: 420, onComplete: () => chill.destroy() });
      ticker.remove();
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * R * 0.8;
        const shard = this.scene.add
          .triangle(wx + Math.cos(a) * r, wy + Math.sin(a) * r, 0, 0, 6, 2, 2, 9, 0xdff8ff, 0.95)
          .setDepth(d + 3)
          .setRotation(a);
        this.scene.tweens.add({
          targets: shard,
          x: shard.x + Math.cos(a) * 26,
          y: shard.y + Math.sin(a) * 26,
          angle: (Math.random() - 0.5) * 360,
          alpha: 0,
          duration: 520,
          ease: 'Quad.easeOut',
          onComplete: () => shard.destroy(),
        });
      }
      this.scene.tweens.add({
        targets: [sheet, rim, g],
        alpha: 0,
        duration: 380,
        onComplete: () => {
          sheet.destroy();
          rim.destroy();
          g.destroy();
        },
      });
      sfx.play('wireSnap');
    };
    this.scene.time.delayedCall(HOLD, thaw);
  }

  /** A combo's name pops up over the zombie, gold, and floats away. */
  comboPop(name: string, x: number, y: number): void {
    const wx = tileUnitToWorld(x);
    const wy = tileUnitToWorld(y) - 34;
    const t = this.scene.add
      .text(wx, wy, `${name.toUpperCase()}!`, {
        fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
        fontStyle: '900',
        fontSize: '20px',
        color: '#ffd34d',
        stroke: '#25282C',
        strokeThickness: 6,
      })
      .setOrigin(0.5)
      .setResolution(3)
      .setDepth(DEPTH.fx + 400)
      .setScale(0.4)
      .setAngle(-6);
    this.scene.tweens.add({ targets: t, scale: 1.1, duration: 160, ease: 'Back.easeOut' });
    this.scene.tweens.add({ targets: t, y: wy - 34, alpha: 0, delay: 500, duration: 600, ease: 'Cubic.easeIn', onComplete: () => t.destroy() });
    sfx.play('combo');
  }

  /**
   * A screamer screams at (x, y) for about 1s: the view shakes, then a violet field
   * swells out from it to its reach (a soft disc with a bright rim and ripples
   * running out), holds while it screams, and fades as the scream ends.
   */
  scream(x: number, y: number, r: number): void {
    const wx = tileUnitToWorld(x);
    const wy = tileUnitToWorld(y);
    const R = tileUnitToWorld(r) - tileUnitToWorld(0);
    const d = DEPTH.fx + 70;
    const SCREAM_MS = 1000;
    this.scene.cameras.main.shake(260, 0.005);
    this.scene.time.delayedCall(140, () => {
      const field = this.scene.add.circle(wx, wy, R, 0xb98bff, 0.2).setDepth(d).setScale(0.05);
      const rim = this.scene.add.circle(wx, wy, R, 0, 0).setStrokeStyle(4, 0xd9c2ff, 0.95).setDepth(d + 1).setScale(0.05);
      this.scene.tweens.add({ targets: [field, rim], scale: 1, duration: SCREAM_MS * 0.55, ease: 'Cubic.easeOut' });
      this.scene.tweens.add({
        targets: [field, rim],
        alpha: 0,
        delay: SCREAM_MS * 0.75,
        duration: 320,
        onComplete: () => {
          field.destroy();
          rim.destroy();
        },
      });
      // ripples running out for the whole scream
      for (let i = 0; i < 4; i++) {
        const ring = this.scene.add.circle(wx, wy, R, 0, 0).setStrokeStyle(2.5, i % 2 ? 0xff7ab0 : 0xb98bff, 0.85).setDepth(d + 1).setScale(0.1);
        this.scene.tweens.add({ targets: ring, scale: 1, alpha: 0, delay: i * (SCREAM_MS / 4), duration: 520, ease: 'Quad.easeOut', onComplete: () => ring.destroy() });
      }
      const mouth = this.scene.add.circle(wx, wy, 14, 0xb98bff, 0.55).setDepth(d + 2).setBlendMode(Phaser.BlendModes.ADD);
      this.scene.tweens.add({ targets: mouth, scale: 1.8, alpha: 0.15, yoyo: true, repeat: 2, duration: 160, onComplete: () => mouth.destroy() });
    });
  }

  /**
   * The house gives way (end of the breach replay): it shudders and flashes red,
   * then crumples flat into a dark heap while planks, steel scraps and glass burst
   * out in arcs, a dust ring rolls outward, sparks spit from the wreck, and the
   * whole view jolts and flashes red.
   */
  collapseHouse(): void {
    const h = this.entities.houseSprite();
    if (!h) return;
    const x = h.x;
    const y = h.y;
    const d = DEPTH.fx + 80;
    const cam = this.scene.cameras.main;
    h.setTint(0xff6b6b);
    // shudder
    this.scene.tweens.add({ targets: h, x: x + 4, duration: 40, yoyo: true, repeat: 5, ease: 'Sine.easeInOut' });
    this.scene.time.delayedCall(260, () => {
      cam.shake(520, 0.012);
      cam.flash(260, 120, 20, 10);
      // crumple
      this.scene.tweens.add({
        targets: h,
        scaleY: PART_SCALE * 0.32,
        scaleX: PART_SCALE * 1.18,
        angle: 7,
        y: y + 10,
        duration: 420,
        ease: 'Back.easeIn',
        onComplete: () => h.setTint(0x3a2a26),
      });
      // debris in arcs (up, then down with gravity)
      for (let i = 0; i < 22; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.6;
        const dist = 40 + Math.random() * 70;
        const col = i % 3 === 0 ? 0x8a6a48 : i % 3 === 1 ? 0x9aa3ad : 0x5e6670;
        const bit = this.scene.add
          .rectangle(x, y, 5 + Math.random() * 9, 3 + Math.random() * 5, col, 1)
          .setStrokeStyle(1.5, 0x25282c)
          .setDepth(d + 2);
        this.wreck.push(bit);
        const tx = x + Math.cos(a) * dist;
        const peak = y + Math.sin(a) * dist * 0.8 - 30;
        this.scene.tweens.add({ targets: bit, x: tx, duration: 700 + Math.random() * 300, ease: 'Linear' });
        this.scene.tweens.add({
          targets: bit,
          y: peak,
          duration: 300,
          ease: 'Quad.easeOut',
          onComplete: () =>
            this.scene.tweens.add({ targets: bit, y: y + 14 + Math.random() * 20, duration: 450, ease: 'Quad.easeIn', onComplete: () => bit.setAlpha(0.8) }),
        });
        this.scene.tweens.add({ targets: bit, angle: (Math.random() - 0.5) * 720, duration: 750 });
      }
      // glass glints
      for (let i = 0; i < 8; i++) {
        const a = Math.random() * Math.PI * 2;
        const g = this.scene.add.rectangle(x, y - 6, 3, 3, 0xd8fbff, 1).setDepth(d + 3).setBlendMode(Phaser.BlendModes.ADD);
        this.scene.tweens.add({ targets: g, x: x + Math.cos(a) * 60, y: y + Math.sin(a) * 50, alpha: 0, duration: 600, onComplete: () => g.destroy() });
      }
      // a dust ring rolling out, and puffs that linger
      const ring = this.scene.add.ellipse(x, y + 8, 40, 22, 0x8c8478, 0.6).setDepth(d + 1);
      this.scene.tweens.add({ targets: ring, scaleX: 4.2, scaleY: 3.6, alpha: 0, duration: 900, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        const p = this.scene.add.circle(x + Math.cos(a) * 14, y + Math.sin(a) * 10, 12 + Math.random() * 12, 0x6e675e, 0.7).setDepth(d + 1);
        this.scene.tweens.add({
          targets: p,
          x: p.x + Math.cos(a) * 50,
          y: p.y + Math.sin(a) * 34 - 20,
          scale: 2.2,
          alpha: 0,
          duration: 1300 + Math.random() * 700,
          ease: 'Quad.easeOut',
          onComplete: () => p.destroy(),
        });
      }
      // sparks spitting from the wreck for a moment
      for (let i = 0; i < 6; i++)
        this.scene.time.delayedCall(200 + i * 160, () => {
          const s = this.scene.add.circle(x + (Math.random() - 0.5) * 30, y + (Math.random() - 0.5) * 16, 3, 0xffd34d, 1).setDepth(d + 3).setBlendMode(Phaser.BlendModes.ADD);
          this.scene.tweens.add({ targets: s, y: s.y - 18, alpha: 0, duration: 300, onComplete: () => s.destroy() });
        });
    });
  }

  /** Call every frame: shows damage numbers that have collected long enough. */
  /**
   * A mortar shell bursts at (x, y) (tile units): a white flash, an orange fireball
   * that swells and fades, a shock ring out to the blast radius, smoke puffs
   * drifting up, debris flung out, a scorch left on the ground, and a jolt of the view.
   */
  blast(x: number, y: number, r: number): void {
    const wx = tileUnitToWorld(x);
    const wy = tileUnitToWorld(y);
    const R = tileUnitToWorld(r) - tileUnitToWorld(0);
    const d = DEPTH.fx + 60;
    this.scene.cameras.main.shake(260, 0.006);
    const flash = this.scene.add.circle(wx, wy, R * 0.5, 0xffffff, 0.95).setDepth(d + 3).setBlendMode(Phaser.BlendModes.ADD);
    this.scene.tweens.add({ targets: flash, scale: 1.8, alpha: 0, duration: 140, onComplete: () => flash.destroy() });
    const fire = this.scene.add.circle(wx, wy, R * 0.45, 0xff8a2a, 0.9).setDepth(d + 2).setBlendMode(Phaser.BlendModes.ADD);
    this.scene.tweens.add({ targets: fire, scale: 2, alpha: 0, duration: 520, ease: 'Cubic.easeOut', onComplete: () => fire.destroy() });
    const core = this.scene.add.circle(wx, wy, R * 0.3, 0xffd34d, 1).setDepth(d + 2).setBlendMode(Phaser.BlendModes.ADD);
    this.scene.tweens.add({ targets: core, scale: 1.6, alpha: 0, duration: 300, onComplete: () => core.destroy() });
    const ring = this.scene.add.circle(wx, wy, R, 0, 0).setStrokeStyle(5, 0xfff2b0, 0.9).setDepth(d + 1).setScale(0.2);
    this.scene.tweens.add({ targets: ring, scale: 1, alpha: 0, duration: 380, ease: 'Quad.easeOut', onComplete: () => ring.destroy() });
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2;
      const puff = this.scene.add
        .circle(wx + Math.cos(a) * R * 0.3, wy + Math.sin(a) * R * 0.3, 10 + Math.random() * 10, 0x3a3530, 0.6)
        .setDepth(d);
      this.scene.tweens.add({
        targets: puff,
        x: puff.x + Math.cos(a) * R * 0.5,
        y: puff.y + Math.sin(a) * R * 0.5 - 24,
        scale: 2,
        alpha: 0,
        duration: 900 + Math.random() * 500,
        ease: 'Quad.easeOut',
        onComplete: () => puff.destroy(),
      });
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const bit = this.scene.add
        .rectangle(wx, wy, 4 + Math.random() * 5, 3 + Math.random() * 3, i % 2 ? 0x5b4a3a : 0x2e3540, 1)
        .setRotation(a)
        .setDepth(d + 1);
      const dist = R * (0.7 + Math.random() * 0.8);
      this.scene.tweens.add({
        targets: bit,
        x: wx + Math.cos(a) * dist,
        y: wy + Math.sin(a) * dist,
        angle: (Math.random() - 0.5) * 540,
        alpha: 0,
        duration: 500 + Math.random() * 300,
        ease: 'Quad.easeOut',
        onComplete: () => bit.destroy(),
      });
    }
    // a scorch mark that fades
    const scorch = this.scene.add.ellipse(wx, wy, R * 1.3, R * 1.0, 0x120c08, 0.45).setDepth(DEPTH.wires + 4500);
    this.scene.tweens.add({ targets: scorch, alpha: 0, delay: 2500, duration: 4000, onComplete: () => scorch.destroy() });
  }

  /**
   * A won night: rockets climb from round the house and burst into rings of
   * coloured sparks (each spark falls and fades), and confetti flutters down over
   * the whole view. Sized to the screen (whatever the zoom). Runs for `ms`.
   */
  celebrate(hx: number, hy: number, ms: number): void {
    const COLORS = [0xffd34d, 0xff5d73, 0x5ee0ff, 0x8dff7a, 0xc58bff, 0xffffff];
    const pick = () => COLORS[Math.floor(Math.random() * COLORS.length)] as number;
    const depth = DEPTH.fx + 9000;
    const cam = this.scene.cameras.main;
    const v = cam.worldView;
    const dpr = (this.scene.registry.get('viewport') as { dpr?: number } | undefined)?.dpr ?? 1;
    const u = dpr / cam.zoom; // one CSS pixel on screen, in world px
    const bursts = 8;
    for (let i = 0; i < bursts; i++) {
      this.scene.time.delayedCall((i * (ms - 1000)) / bursts + Math.random() * 120, () => {
        // spread across the view, the first ones over the house
        const sx = i < 2 ? hx + (Math.random() - 0.5) * 80 * u : LAWN_ORIGIN + (LAWN_END - LAWN_ORIGIN) * (0.1 + 0.8 * Math.random());
        const top = Math.max(v.y + 90 * u, LAWN_ORIGIN + (LAWN_END - LAWN_ORIGIN) * (0.05 + 0.5 * Math.random()));
        const from = Math.min(v.bottom - 20 * u, Math.max(hy, top + 160 * u));
        const color = pick();
        const rocket = this.scene.add.circle(sx, from, 4 * u, color).setDepth(depth);
        sfx.play('firework', { pitch: 0.85 + Math.random() * 0.3 });
        this.scene.tweens.add({
          targets: rocket,
          y: top,
          duration: 480,
          ease: 'Quad.easeOut',
          onComplete: () => {
            rocket.destroy();
            const flash = this.scene.add.circle(sx, top, 22 * u, 0xffffff, 0.85).setDepth(depth).setBlendMode(Phaser.BlendModes.ADD);
            this.scene.tweens.add({ targets: flash, scale: 2.6, alpha: 0, duration: 300, onComplete: () => flash.destroy() });
            const n = 26;
            const r = (95 + Math.random() * 45) * u;
            for (let k = 0; k < n; k++) {
              const ang = (k / n) * Math.PI * 2 + Math.random() * 0.1;
              const c = k % 3 === 0 ? 0xffffff : color;
              const sp = this.scene.add.circle(sx, top, 5 * u, c).setDepth(depth).setStrokeStyle(1.5 * u, 0x25282c, 0.6);
              this.scene.tweens.add({
                targets: sp,
                x: sx + Math.cos(ang) * r,
                y: top + Math.sin(ang) * r + 30 * u,
                scale: 0.4,
                alpha: { from: 1, to: 0 },
                duration: 1000 + Math.random() * 300,
                ease: 'Cubic.easeOut',
                onComplete: () => sp.destroy(),
              });
            }
          },
        });
      });
    }
    // confetti over what the camera shows
    for (let i = 0; i < 110; i++) {
      const x = v.x + Math.random() * v.width;
      const y0 = v.y - 20 * u - Math.random() * v.height * 0.3;
      const piece = this.scene.add
        .rectangle(x, y0, 14 * u, 8 * u, pick())
        .setDepth(depth - 1)
        .setAngle(Math.random() * 360);
      const dur = 2000 + Math.random() * 1400;
      this.scene.tweens.add({
        targets: piece,
        y: y0 + v.height * (0.9 + Math.random() * 0.4),
        x: x + (Math.random() - 0.5) * 120 * u,
        angle: piece.angle + (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 360),
        scaleY: { from: 1, to: -1 },
        delay: Math.random() * Math.max(0, ms - dur),
        duration: dur,
        ease: 'Sine.easeIn',
        onComplete: () => piece.destroy(),
      });
    }
  }

  /** A mender heals: a green ring swells out, and a little cross floats up off everyone it reached. */
  private heal(x: number, y: number, r: number, to: { x: number; y: number }[], amount: number): void {
    const wx = tileUnitToWorld(x);
    const wy = tileUnitToWorld(y);
    const ring = this.scene.add.circle(wx, wy, r * 64, 0x7fe6a0, 0.16).setStrokeStyle(4, 0x7fe6a0, 0.9).setDepth(DEPTH.zombies - 1).setScale(0.15);
    this.scene.tweens.add({ targets: ring, scale: 1, duration: 420, ease: 'Cubic.easeOut' });
    this.scene.tweens.add({ targets: ring, alpha: 0, delay: 240, duration: 380, onComplete: () => ring.destroy() });
    this.callout('Heal', x, y, '#7fe6a0');
    for (const t of to) {
      const px = tileUnitToWorld(t.x);
      const py = tileUnitToWorld(t.y) - 22;
      // a beam out to each one, and how much it gave
      const beam = this.scene.add.graphics().setDepth(DEPTH.fx + 39).setBlendMode(Phaser.BlendModes.ADD);
      beam.lineStyle(9, 0x7fe6a0, 0.35).lineBetween(wx, wy, px, py + 22);
      beam.lineStyle(3.5, 0xe6fff0, 0.95).lineBetween(wx, wy, px, py + 22);
      this.scene.tweens.add({ targets: beam, alpha: 0, duration: 480, onComplete: () => beam.destroy() });
      this.floatNumber(`+${amount}`, px + 20, py, '#8ef0ae');
      const g = this.scene.add.graphics().setPosition(px, py).setDepth(DEPTH.fx + 40);
      g.fillStyle(0x1e2328, 1).fillRoundedRect(-11, -5, 22, 10, 3).fillRoundedRect(-5, -11, 10, 22, 3);
      g.fillStyle(0x7fe6a0, 1).fillRoundedRect(-8.5, -2.5, 17, 5, 1.5).fillRoundedRect(-2.5, -8.5, 5, 17, 1.5);
      this.scene.tweens.add({ targets: g, y: py - 30, alpha: { from: 1, to: 0 }, duration: 800, ease: 'Cubic.easeOut', onComplete: () => g.destroy() });
    }
  }

  /** A little number drifting up. */
  private floatNumber(text: string, x: number, y: number, colour: string): void {
    const t = this.scene.add
      .text(x, y, text, { fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif', fontStyle: '900', fontSize: '20px', color: colour, stroke: '#25282C', strokeThickness: 6 })
      .setOrigin(0.5)
      .setResolution(3)
      .setDepth(DEPTH.fx + 420);
    this.numbers.add(t);
    this.scene.tweens.add({
      targets: t,
      y: y - 30,
      alpha: { from: 1, to: 0 },
      duration: 850,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.numbers.delete(t);
        t.destroy();
      },
    });
  }

  /** The name of what a zombie just did, over it. */
  private callout(name: string, x: number, y: number, colour: string): void {
    // the same size on screen whatever the zoom
    const dpr = (this.scene.registry.get('viewport') as { dpr?: number } | undefined)?.dpr ?? 1;
    const u = Math.min(2.2, Math.max(1, (0.85 * dpr) / this.scene.cameras.main.zoom));
    const wx = tileUnitToWorld(x);
    const wy = tileUnitToWorld(y) - 46 - 14 * u;
    const t = this.scene.add
      .text(wx, wy, `${name.toUpperCase()}!`, { fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif', fontStyle: '900', fontSize: '19px', color: colour, stroke: '#1E2328', strokeThickness: 6 })
      .setOrigin(0.5)
      .setResolution(3)
      .setDepth(DEPTH.fx + 410)
      .setScale(0.4 * u);
    this.scene.tweens.add({ targets: t, scale: 1.08 * u, duration: 150, ease: 'Back.easeOut' });
    this.scene.tweens.add({ targets: t, y: wy - 26, alpha: 0, delay: 550, duration: 450, ease: 'Cubic.easeIn', onComplete: () => t.destroy() });
  }

  /** A short plain line floating up from a tile (tile units), the same size on screen whatever the zoom: for one-time hints. */
  note(text: string, x: number, y: number): void {
    const dpr = (this.scene.registry.get('viewport') as { dpr?: number } | undefined)?.dpr ?? 1;
    const u = Math.min(2.2, Math.max(1, (0.85 * dpr) / this.scene.cameras.main.zoom));
    const wx = tileUnitToWorld(x);
    const wy = tileUnitToWorld(y) - 40 - 14 * u;
    const t = this.scene.add
      .text(wx, wy, text, { fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif', fontStyle: '900', fontSize: '17px', color: '#ffffff', stroke: '#1E2328', strokeThickness: 6 })
      .setOrigin(0.5)
      .setResolution(3)
      .setDepth(DEPTH.fx + 410)
      .setScale(0.4 * u);
    this.scene.tweens.add({ targets: t, scale: 1.05 * u, duration: 180, ease: 'Back.easeOut' });
    this.scene.tweens.add({ targets: t, y: wy - 22, alpha: 0, delay: 1700, duration: 500, ease: 'Cubic.easeIn', onComplete: () => t.destroy() });
  }

  /** A zombie's ability goes off. */
  private ability(e: Extract<SimEvent, { type: 'ability' }>): void {
    const x = tileUnitToWorld(e.x);
    const y = tileUnitToWorld(e.y);
    const tx = tileUnitToWorld(e.tx ?? e.x);
    const ty = tileUnitToWorld(e.ty ?? e.y);
    const R = tileUnitToWorld(e.r ?? 1) - tileUnitToWorld(0);
    const d = DEPTH.fx + 60;
    const puff = (px: number, py: number, colour: number, n: number, reach: number) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
        const c = this.scene.add.circle(px, py, 5 + Math.random() * 6, colour, 0.75).setDepth(d);
        this.scene.tweens.add({ targets: c, x: px + Math.cos(a) * reach, y: py + Math.sin(a) * reach, scale: 0.2, alpha: 0, duration: 420, ease: 'Cubic.easeOut', onComplete: () => c.destroy() });
      }
    };
    switch (e.name) {
      case 'bolt':
        this.callout('Bolt', e.x, e.y, '#ff8a5a');
        puff(x, y + 8, 0xcdbb9a, 9, 34);
        sfx.play('bolt', { pitch: 0.9 + Math.random() * 0.2 });
        break;
      case 'blink': {
        if (Math.hypot(tx - x, ty - y) < TILE * 0.5) break; // (it didn't really go anywhere: no smoke)
        this.callout('Blink', e.tx ?? e.x, e.ty ?? e.y, '#c9b0ff');
        puff(x, y, 0x8e6be0, 12, 40);
        puff(tx, ty, 0xc9b0ff, 12, 46);
        // the streak between, over whatever it skipped
        const g = this.scene.add.graphics().setDepth(d + 1).setBlendMode(Phaser.BlendModes.ADD);
        g.lineStyle(20, 0x8e6be0, 0.45).lineBetween(x, y, tx, ty);
        g.lineStyle(6, 0xeee6ff, 0.95).lineBetween(x, y, tx, ty);
        this.scene.tweens.add({ targets: g, alpha: 0, duration: 420, onComplete: () => g.destroy() });
        const ring = this.scene.add.circle(tx, ty, 34).setStrokeStyle(4, 0xc9b0ff, 1).setDepth(d + 1).setScale(0.2);
        this.scene.tweens.add({ targets: ring, scale: 1.2, alpha: 0, duration: 420, onComplete: () => ring.destroy() });
        sfx.play('blink');
        break;
      }
      case 'smash': {
        this.callout('Smash', e.x, e.y, '#ffa04f');
        this.scene.cameras.main.shake(220, 0.007);
        const ring = this.scene.add.circle(x, y, R, 0xffa04f, 0.22).setStrokeStyle(6, 0xffd9a0, 1).setDepth(d).setScale(0.15);
        this.scene.tweens.add({ targets: ring, scale: 1, duration: 260, ease: 'Cubic.easeOut' });
        this.scene.tweens.add({ targets: ring, alpha: 0, delay: 180, duration: 360, onComplete: () => ring.destroy() });
        // the ground cracks
        const g = this.scene.add.graphics().setDepth(DEPTH.wires + 4_450);
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2 + 0.3 * Math.random();
          const m = R * (0.35 + 0.2 * Math.random());
          const l = R * (0.75 + 0.25 * Math.random());
          const b = a + (Math.random() - 0.5) * 0.5;
          g.lineStyle(4, 0x1e1610, 0.7).beginPath().moveTo(x, y).lineTo(x + Math.cos(a) * m, y + Math.sin(a) * m).lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l).strokePath();
        }
        this.scene.tweens.add({ targets: g, alpha: 0, delay: 1800, duration: 1500, onComplete: () => g.destroy() });
        puff(x, y, 0xb8ada0, 14, R);
        sfx.play('smash');
        break;
      }
      case 'dig':
        this.callout('Dig', e.x, e.y, '#f0c878');
        puff(x, y, 0x7a5c3c, 12, 34);
        sfx.play('digIn');
        break;
      case 'surface':
        puff(x, y, 0x9a7850, 14, 38);
        break;
      case 'chew':
        this.callout('Chew', e.x, e.y, '#ffd34d');
        sfx.play('chew');
        break;
      case 'bite':
        if (e.live) {
          this.callout('Zapped', e.x, e.y, '#7fe6f0');
          this.lightning(e.tx ?? e.x, e.ty ?? e.y, [{ x: e.x, y: e.y }]);
          sfx.play('zap');
          sfx.play('yelp');
        }
        sfx.play('bite');
        puff(tx, ty, 0xd9823b, 8, 26);
        break;
      case 'acid': {
        this.callout('Burst', e.x, e.y, '#d4e85a');
        const pool = this.scene.add.circle(x, y, R, 0x9fb83a, 0.5).setStrokeStyle(4, 0xd4e85a, 0.8).setDepth(DEPTH.wires + 4_420).setScale(0.2);
        this.scene.tweens.add({ targets: pool, scale: 1, duration: 240, ease: 'Back.easeOut' });
        this.scene.tweens.add({ targets: pool, alpha: 0, delay: 2900, duration: 700, onComplete: () => pool.destroy() });
        for (let i = 0; i < 16; i++)
          this.scene.time.delayedCall(i * 190, () => {
            const bx = x + (Math.random() - 0.5) * R * 1.4;
            const by = y + (Math.random() - 0.5) * R * 1.4;
            const b = this.scene.add.circle(bx, by, 4).setStrokeStyle(2, 0xe6f58a, 0.9).setDepth(DEPTH.wires + 4_430);
            this.scene.tweens.add({ targets: b, scale: 2, alpha: 0, duration: 420, onComplete: () => b.destroy() });
          });
        sfx.play('acid');
        break;
      }
    }
  }

  /** A crusher lands: a jolt, a shock ring, dust rolling out, stones flying, the ground cracked, and a mess if it got one. */
  private slam(tx: number, ty: number, hit: number): void {
    const x = tileUnitToWorld(tx + 0.5);
    const y = tileUnitToWorld(ty + 0.5);
    const d = DEPTH.fx + 12;
    this.scene.cameras.main.shake(200, hit ? 0.009 : 0.006);
    const ring = this.scene.add.circle(x, y, 74).setStrokeStyle(7, 0xfff2d8, 0.95).setDepth(d + 2).setScale(0.35);
    this.scene.tweens.add({ targets: ring, scale: 1, alpha: 0, duration: 340, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + Math.random() * 0.2;
      const p = this.scene.add.circle(x + Math.cos(a) * 24, y + Math.sin(a) * 24, 8 + Math.random() * 6, 0xc4b8a8, 0.7).setDepth(d);
      const r = 62 + Math.random() * 26;
      this.scene.tweens.add({ targets: p, x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, scale: 1.7, alpha: 0, duration: 520 + Math.random() * 160, ease: 'Cubic.easeOut', onComplete: () => p.destroy() });
    }
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 50 + Math.random() * 50;
      const b = this.scene.add.rectangle(x, y, 5 + Math.random() * 5, 5 + Math.random() * 4, hit && i % 2 ? 0x8f2a24 : 0x6b5f52).setRotation(a).setDepth(d + 3);
      this.scene.tweens.add({ targets: b, x: x + Math.cos(a) * r, y: { from: y, to: y + Math.sin(a) * r }, angle: 300, scale: 0.4, alpha: { from: 1, to: 0 }, duration: 560, ease: 'Quad.easeOut', onComplete: () => b.destroy() });
    }
    const g = this.scene.add.graphics().setDepth(DEPTH.wires + 4_450);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.4 * Math.random();
      const b = a + (Math.random() - 0.5) * 0.6;
      const m = 34 + Math.random() * 8;
      const l = 48 + Math.random() * 22;
      g.lineStyle(4, 0x1e1610, 0.75).beginPath().moveTo(x + Math.cos(a) * 22, y + Math.sin(a) * 22).lineTo(x + Math.cos(a) * m, y + Math.sin(a) * m).lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l).strokePath();
    }
    this.scene.tweens.add({ targets: g, alpha: 0, delay: 1400, duration: 1200, onComplete: () => g.destroy() });
    if (hit) {
      this.callout('Crush', tx + 0.5, ty + 0.5, '#ff8a7a');
      const splat = this.scene.add.ellipse(x, y + 4, 92, 74, 0x7a1f1a, 0.75).setDepth(DEPTH.wires + 4_440).setScale(0.4);
      this.scene.tweens.add({ targets: splat, scale: 1, duration: 140, ease: 'Back.easeOut' });
      this.scene.tweens.add({ targets: splat, alpha: 0, delay: 2600, duration: 2000, onComplete: () => splat.destroy() });
    }
    sfx.play('crush');
  }

  /** A wrecking ball connects. */
  private knock(x: number, y: number): void {
    const wx = tileUnitToWorld(x);
    const wy = tileUnitToWorld(y);
    this.scene.cameras.main.shake(90, 0.002);
    const star = this.scene.add.star(wx, wy, 8, 10, 26, 0xfff2b0, 0.95).setDepth(DEPTH.fx + 45).setScale(0.3);
    this.scene.tweens.add({ targets: star, scale: 1.2, angle: 40, alpha: 0, duration: 280, ease: 'Cubic.easeOut', onComplete: () => star.destroy() });
    sfx.play('crush', { vol: 0.6, pitch: 1.3 });
  }

  /** A bloater bursts: green muck in every direction and a splat that soaks in. */
  private burst(x: number, y: number): void {
    const wx = tileUnitToWorld(x);
    const wy = tileUnitToWorld(y);
    const splat = this.scene.add.ellipse(wx, wy, 70, 56, 0x8fa33c, 0.75).setDepth(DEPTH.wires + 4_400).setScale(0.3);
    this.scene.tweens.add({ targets: splat, scale: 1, duration: 160, ease: 'Back.easeOut' });
    this.scene.tweens.add({ targets: splat, alpha: 0, delay: 3000, duration: 2500, onComplete: () => splat.destroy() });
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 24 + Math.random() * 44;
      const bit = this.scene.add.circle(wx, wy, 3 + Math.random() * 5, i % 3 ? 0xb9c95f : 0xd8c85a).setDepth(DEPTH.fx + 30);
      this.scene.tweens.add({ targets: bit, x: wx + Math.cos(a) * d, y: wy + Math.sin(a) * d, scale: 0.4, alpha: { from: 1, to: 0 }, duration: 380 + Math.random() * 220, ease: 'Quad.easeOut', onComplete: () => bit.destroy() });
    }
  }

  /** Ends every death squash still playing (the zombie's gone at once), and the damage numbers with them. */
  finishDeaths(): void {
    this.pending.clear();
    for (const t of this.numbers) {
      this.scene.tweens.killTweensOf(t);
      t.destroy();
    }
    this.numbers.clear();
    for (const v of this.dying) {
      this.scene.tweens.killTweensOf([v.root, v.shadow]);
      destroyView(v);
    }
    this.dying.clear();
  }

  /** A small skull on the ground wherever a zombie died tonight (stays until the next night). */
  markDeaths(): void {
    // (one small mark a spot, however many died there)
    const seen = new Set<string>();
    for (const d of this.deaths) {
      const spot = `${Math.round(d.x / 40)},${Math.round(d.y / 40)}`;
      if (seen.has(spot)) continue;
      seen.add(spot);
      const m = this.scene.add
        .image(d.x, d.y, SKULL_KEY)
        .setDepth(DEPTH.fx + d.y)
        .setScale(0.55)
        .setAlpha(0.7)
        .setAngle((Math.random() - 0.5) * 24);
      this.marks.push(m);
    }
  }

  update(now: number): void {
    for (const [id, p] of this.pending) if (now - p.since >= NUMBER_INTERVAL_MS) this.flushOne(id);
    this.updateBreaks(now);
  }

  private flushOne(id: number): void {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    const amount = Math.round(p.amount);
    if (amount <= 0) return;
    const x = tileUnitToWorld(p.x);
    const y = tileUnitToWorld(p.y) - 18;
    const t = this.scene.add
      .text(x, y, `${amount}`, {
        fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
        fontStyle: '900',
        fontSize: '22px',
        color: '#ffffff',
        stroke: '#25282C',
        strokeThickness: 6,
      })
      .setOrigin(0.5)
      .setResolution(3)
      .setDepth(DEPTH.fx + y);
    this.numbers.add(t);
    this.scene.tweens.add({
      targets: t,
      y: y - 30,
      alpha: { from: 1, to: 0 },
      scale: { from: 1.15, to: 0.9 },
      duration: 750,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.numbers.delete(t);
        t.destroy();
      },
    });
  }

  clear(): void {
    for (const o of this.wreck) o.destroy();
    this.wreck = [];
    this.pending.clear();
    this.lastSpray.clear();
    for (const s of this.stains) s.destroy();
    this.stains = [];
    for (const b of this.breaks.values()) b.pin.destroy();
    this.breaks.clear();
    this.finishDeaths();
    for (const m of this.marks) m.destroy();
    this.marks = [];
    this.deaths = [];
  }
}
