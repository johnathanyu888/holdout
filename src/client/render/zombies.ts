// Draws the sim's zombies, interpolating between sim steps for smooth motion.
//
// Each zombie is a container (body + two arms) over a flat ground shadow. The
// walk cycle is driven by distance walked, not time, so feet-speed matches
// ground-speed at any playback rate: the arms reach out in turn, the shoulders
// sway, and the head bobs. A zombie still in the forest (walking in from off the
// lawn) is dark, as if under the canopy, and lightens as it steps out. A health
// bar floats over each one (upright, whatever way it faces), draining smoothly.

import Phaser from 'phaser';
import { GRID } from '@shared/grid';
import type { SimState, Zombie } from '@shared/sim';
import { zombieDef } from '@shared/sim/core/registry';
import { TEX, ZOMBIE_SCALE } from '../core/assets';
import { DEPTH, tileUnitToWorld } from './layers';

/** Shoulder pins in body-texture px (the atlas is baked at 2x: body is 192x192, arm 96x48). */
const SHOULDER_X = -18;
const SHOULDER_Y = 38;
/** How far the gnawer's jaws are in front of its middle (body-texture px). */
const JAWS = 54;
/** Radians of walk cycle per world px walked. */
const STRIDE = 0.11;
/** How big each kind draws (a shambler is 1). */
const SIZE: Record<string, number> = { colossus: 2.1, sprinter: 0.95, brute: 1.28, bloater: 1.18, crawler: 0.68, brood: 1.12, riot: 1.08 };
const SHADOW_KEY = 'zombie-shadow';
const HP_TRACK_KEY = 'zombie-hp-track';
const HP_FILL_KEY = 'zombie-hp-fill';
/** Health bar size (world px). */
const HP_W = 38;
const HP_H = 6;
/** How far past the screen's edge a zombie still counts as on it (world units: its size, health bar and aura). */
const CULL = 160;

export interface ZombieView {
  root: Phaser.GameObjects.Container;
  body: Phaser.GameObjects.Image;
  armL: Phaser.GameObjects.Image;
  armR: Phaser.GameObjects.Image;
  shadow: Phaser.GameObjects.Image;
  /** The health bar (track, fill, and the white bit just lost), and the fraction it shows (eases toward the real one). */
  hp: Phaser.GameObjects.Container;
  hpFill: Phaser.GameObjects.Image;
  hpLost: Phaser.GameObjects.Image;
  shown: number;
  /** Its own draw scale (kind and all). */
  size: number;
  /** How solid it looks (a phantom fades out and back). */
  solid: number;
  phase: number;
  lastX: number;
  lastY: number;
  facing: number;
  /** 0 to 1: how far it's leant over the wire it chews, and where that puts it. */
  lean: number;
  leanX: number;
  leanY: number;
  /** Health last frame, and until when (s) an armoured one is sparking from a hit. */
  hpWas: number;
  /** Off the screen: not drawn, and not animated, until it comes back into view. */
  culled?: boolean;
  /** Where a digger's been, underground (for the churned soil behind it). */
  trail?: { x: number; y: number; t: number }[];
  clank: number;
  /** Its plates are still on. */
  plates: boolean;
}

export class ZombieLayer {
  private readonly views = new Map<number, ZombieView>();

  /** Drawn fresh every frame: ability dials, auras, speed lines, flames. */
  private readonly under: Phaser.GameObjects.Graphics;
  private readonly over: Phaser.GameObjects.Graphics;

  constructor(private readonly scene: Phaser.Scene) {
    this.under = scene.add.graphics().setDepth(DEPTH.zombies - 5);
    this.over = scene.add.graphics().setDepth(DEPTH.fx + 20);
    if (!scene.textures.exists(SHADOW_KEY)) {
      const g = scene.add.graphics();
      g.fillStyle(0x000000, 1).fillEllipse(32, 24, 60, 44);
      g.generateTexture(SHADOW_KEY, 64, 48);
      g.destroy();
    }
    // the health bar as two small textures (images batch; shapes are re-tessellated every frame)
    if (!scene.textures.exists(HP_TRACK_KEY)) {
      const g = scene.add.graphics();
      g.fillStyle(0x0d1116, 0.8).fillRoundedRect(0, 0, HP_W + 3, HP_H + 3, 3);
      g.generateTexture(HP_TRACK_KEY, HP_W + 3, HP_H + 3);
      g.clear().fillStyle(0xffffff, 1).fillRoundedRect(0, 0, HP_W, HP_H, 2);
      g.generateTexture(HP_FILL_KEY, HP_W, HP_H);
      g.destroy();
    }
  }

  /** Hidden (while "what went wrong" is shown over the lawn, only the one that got in is). */
  private hidden = false;
  hide(on: boolean): void {
    this.hidden = on;
    for (const v of this.views.values()) {
      v.culled = false;
      for (const o of [v.root, v.shadow, v.hp]) o.setVisible(!on);
    }
    if (on) {
      this.under.clear();
      this.over.clear();
    }
  }

  /** One zombie drawn above everything from this depth (the one that got in, in "what went wrong"). */
  private lifted: { id: number; depth: number } | null = null;
  lift(id: number | null, depth = 0): void {
    this.lifted = id === null ? null : { id, depth };
  }

  get(id: number): ZombieView | undefined {
    return this.views.get(id);
  }

  /** Hands a view over (e.g. to the death effect); the layer forgets it. */
  release(id: number): ZombieView | undefined {
    const v = this.views.get(id);
    this.views.delete(id);
    return v;
  }

  private create(z: Zombie): ZombieView {
    const s = this.scene;
    const armL = s.add.image(SHOULDER_X, -SHOULDER_Y, TEX.parts, `${z.type}_arm`).setOrigin(0.04, 0.5);
    const armR = s.add.image(SHOULDER_X, SHOULDER_Y, TEX.parts, `${z.type}_arm`).setOrigin(0.04, 0.5);
    const body = s.add.image(0, 0, TEX.parts, `${z.type}_body`);
    const k = SIZE[z.type] ?? 1;
    const root = s.add.container(0, 0, [armL, armR, body]).setScale(ZOMBIE_SCALE * k);
    // it pops up as it appears
    s.tweens.add({ targets: root, scaleX: { from: ZOMBIE_SCALE * k * 0.5, to: ZOMBIE_SCALE * k }, scaleY: { from: ZOMBIE_SCALE * k * 0.5, to: ZOMBIE_SCALE * k }, duration: 320, ease: 'Back.easeOut' });
    const shadow = s.add.image(0, 0, SHADOW_KEY).setAlpha(0.22).setScale(0.62 * k);
    const facing = Math.atan2(GRID / 2 - z.y, GRID / 2 - z.x); // start facing the lawn's centre
    const track = s.add.image(-HP_W / 2 - 1.5, -40 - 1.5, HP_TRACK_KEY).setOrigin(0, 0);
    const hpFill = s.add.image(-HP_W / 2, -40, HP_FILL_KEY).setOrigin(0, 0);
    const hpLost = s.add.image(-HP_W / 2, -40, HP_FILL_KEY).setOrigin(0, 0).setAlpha(0.55).setVisible(false);
    const hp = s.add.container(0, 0, [track, hpFill, hpLost]);
    return { root, body, armL, armR, shadow, hp, hpFill, hpLost, shown: 1, size: ZOMBIE_SCALE * k, solid: 1, phase: z.id * 1.7, lastX: Number.NaN, lastY: Number.NaN, facing, lean: 0, leanX: 0, leanY: 0, hpWas: z.hp, clank: 0, plates: z.hp > z.maxHp * 0.5 };
  }

  /** alpha = fraction of the way from the previous sim step to the current one. */
  update(st: SimState, alpha: number, time: number): void {
    const live = new Set<number>();
    this.under.clear();
    this.over.clear();
    const view = this.scene.cameras.main.worldView;
    for (const z of st.zombies) {
      if (z.dead) continue;
      live.add(z.id);
      let v = this.views.get(z.id);
      if (!v) {
        v = this.create(z);
        this.views.set(z.id, v);
        if (this.hidden) for (const o of [v.root, v.shadow, v.hp]) o.setVisible(false);
      }
      const tx = z.px + (z.x - z.px) * alpha;
      const ty = z.py + (z.y - z.py) * alpha;
      let x = tileUnitToWorld(tx);
      let y = tileUnitToWorld(ty);

      // Well off the screen (a big horde spreads over the whole map): drawn and animated by nobody, just kept where it is.
      const off = this.lifted?.id !== z.id && (x < view.x - CULL || x > view.right + CULL || y < view.y - CULL || y > view.bottom + CULL);
      if (off !== !!v.culled) {
        v.culled = off;
        if (!this.hidden) for (const o of [v.root, v.shadow, v.hp]) o.setVisible(!off);
      }
      if (off) {
        v.root.setPosition(x, y);
        v.shadow.setPosition(x + 4, y + 7);
        v.hp.setPosition(x, y);
        v.lastX = x;
        v.lastY = y;
        continue;
      }

      // Walk cycle from distance travelled; idle zombies (bashing, waiting) sway slowly.
      const moved = Number.isNaN(v.lastX) ? 0 : Math.hypot(x - v.lastX, y - v.lastY);
      v.phase += moved > 0.01 ? moved * STRIDE : 0.02;
      v.lastX = x;
      v.lastY = y;
      const bashing = (z.ext.bash ?? 0) > 0;
      const chewing = (z.ext.chewing ?? 0) > 0;
      if (bashing) {
        // Beating on a wall: face it square on.
        const target = Math.atan2(z.ext.bdy ?? 0, z.ext.bdx ?? 0);
        v.facing += Phaser.Math.Angle.Wrap(target - v.facing) * 0.35;
      } else if (chewing) {
        // Chewing a wire: turned square onto it, and shuffled up so its jaws are on the cable.
        const k = z.ext.chewAt ?? 0;
        const wx = tileUnitToWorld((k % GRID) + 0.5);
        const wy = tileUnitToWorld(Math.floor(k / GRID) + 0.5);
        const far = Math.hypot(wx - x, wy - y);
        const target = far > 5 ? Math.atan2(wy - y, wx - x) : v.facing;
        v.facing += Phaser.Math.Angle.Wrap(target - v.facing) * 0.25;
        const jaws = v.size * JAWS;
        v.leanX = wx - Math.cos(target) * jaws - x;
        v.leanY = wy - Math.sin(target) * jaws - y;
      } else if (z.vx !== 0 || z.vy !== 0) {
        const target = Math.atan2(z.vy, z.vx);
        v.facing += Phaser.Math.Angle.Wrap(target - v.facing) * 0.2;
      }
      v.lean += ((chewing ? 1 : 0) - v.lean) * 0.16;
      x += v.leanX * v.lean;
      y += v.leanY * v.lean;
      const sw = chewing ? 0 : Math.sin(v.phase);
      if (bashing) {
        // Fists: alternate punches, left then right, each a fast jab out and a slower pull back,
        // with the body rocking into every blow.
        // about one blow every 0.6s, matching the punches that land in the sim
        const t = time * 5.2 + z.id;
        const jab = (p: number) => {
          const k = ((p % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI * 2);
          return k < 0.25 ? k / 0.25 : Math.max(0, 1 - (k - 0.25) / 0.5);
        };
        const l = jab(t);
        const r = jab(t + Math.PI);
        v.root.setPosition(x, y).setRotation(v.facing + 0.12 * (l - r)).setDepth(DEPTH.zombies + y);
        v.armL.setScale(0.8 + 0.55 * l, 1).setRotation(-0.04 + 0.12 * l);
        v.armR.setScale(0.8 + 0.55 * r, 1).setRotation(0.04 - 0.12 * r);
      } else {
        v.root.setPosition(x, y).setRotation(v.facing + 0.1 * sw).setDepth(DEPTH.zombies + y);
        // Arms reach out in turn (one forward while the other drops back) and swing a little.
        v.armL.setScale(0.86 * (1 + 0.16 * sw), 1).setRotation(-0.08 + 0.1 * sw);
        v.armR.setScale(0.86 * (1 - 0.16 * sw), 1).setRotation(0.08 + 0.1 * sw);
      }
      // Head bob: twice per stride.
      v.body.setScale(1 + 0.035 * Math.abs(Math.cos(v.phase)));
      v.shadow.setPosition(x + 4, y + 7).setDepth(DEPTH.zombies + y - 1);
      if (this.lifted?.id === z.id) {
        v.root.setDepth(this.lifted.depth + 2);
        v.shadow.setDepth(this.lifted.depth + 1);
      }

      // Still in the woods (the canopy layer draws over them): in shade, so a little
      // darker, brightening as they step out onto the lawn.
      const out = Math.max(-tx, tx - GRID, -ty, ty - GRID, 0);
      const shade = Math.min(1, out / 1.6);
      const c = Math.round(255 - 110 * shade);
      // enraged by a scream: a hot red pulse
      const rage = (z.ext.rage ?? 0) > 0 ? 0.5 + 0.5 * Math.sin(time * 18) : 0;
      const frozen = (z.ext.freeze ?? 0) > 0 || (z.ext.chill ?? 0) > 0;
      const tint = frozen
        ? Phaser.Display.Color.GetColor(Math.round(c * 0.7), Math.round(c * 0.92), c)
        : Phaser.Display.Color.GetColor(c, Math.round(c * (1 - 0.45 * rage)), Math.round(c * (1 - 0.55 * rage)));
      if (!v.root.getData('flash')) for (const p of [v.body, v.armL, v.armR]) p.setTint(tint);
      // a phantom fades to a ghost of itself, shimmering, and comes back
      const faded = (z.ext.phased ?? 0) > 0;
      const ghost = z.type === 'phantom' ? 0.82 : 1;
      // (a digger underground is out of sight: only the ground moving says where)
      const dug = (z.ext.under ?? 0) > 0;
      v.solid += ((dug ? 0 : faded ? 0.25 + 0.08 * Math.sin(time * 14 + z.id) : ghost) - v.solid) * 0.25;
      this.showAbility(z, v, x, y, time, 1 - shade);
      v.root.setAlpha(v.solid);
      v.shadow.setAlpha(0.22 * (1 - shade) * v.solid);
      this.drawHp(v, x, y, z.hp / z.maxHp, (1 - shade) * (faded ? 0.4 : 1));
    }
    for (const [id, v] of this.views)
      if (!live.has(id)) {
        destroyView(v);
        this.views.delete(id);
      }
    if (this.hidden) {
      this.under.clear();
      this.over.clear();
    }
  }

  /**
   * Each kind's ability, shown on it: a dial beside its health bar that fills until it
   * goes off, and what its body does (digging in, running, rearing up, swelling, chewing).
   */
  private showAbility(z: Zombie, v: ZombieView, x: number, y: number, time: number, seen: number): void {
    const def = zombieDef(z.type);
    const e = z.ext;
    let sx = 1;
    let sy = 1;
    let dial: [number, number] | null = null; // [how full, colour]
    let shake = 0;
    const cd = e.cd ?? 0;
    if (def.bolt) {
      const wind = (e.wind ?? 0) > 0;
      const run = (e.run ?? 0) > 0;
      dial = [run ? 1 : wind ? 1 : cd / def.bolt.every, wind || run ? 0xff5a4f : 0xffc46b];
      if (wind) {
        // crouched, trembling
        sx = 0.82;
        sy = 1.14;
        shake = 2.2;
      } else if (run) {
        sx = 1.22;
        sy = 0.86;
        // speed lines behind it
        const bx = -Math.cos(v.facing);
        const by = -Math.sin(v.facing);
        for (let i = -1; i <= 1; i++) {
          const ox = -by * i * 11;
          const oy = bx * i * 11;
          const from = 20 + 4 * Math.sin(time * 40 + i);
          this.over.lineStyle(3.4, i ? 0xffe0b0 : 0xffffff, 0.75).lineBetween(x + ox + bx * from, y + oy + by * from, x + ox + bx * (from + 34), y + oy + by * (from + 34));
        }
        for (let i = 0; i < 3; i++) this.under.fillStyle(0xcdbb9a, 0.28 - i * 0.07).fillCircle(x + bx * (16 + i * 18), y + by * (16 + i * 18) + 6, 10 + i * 3);
      }
    }
    if (def.heal) {
      dial = [cd / def.heal.every, 0x7fe6a0];
      // the ground it heals, always showing
      const r = def.heal.range * 64;
      this.under.fillStyle(0x7fe6a0, (0.07 + 0.03 * Math.sin(time * 4)) * seen).fillCircle(x, y, r);
      this.under.lineStyle(2.5, 0x7fe6a0, 0.35 * seen).strokeCircle(x, y, r);
    }
    if (def.smash) {
      const k = cd / def.smash.every;
      dial = [k, k > 0.85 ? 0xff5a4f : 0xffa04f];
      // rearing up for it
      if (k > 0.82) {
        const up = Math.min(1, (k - 0.82) / 0.18);
        sx = sy = 1 + 0.16 * up;
        shake = 1.6 * up;
      }
    }
    if (def.blink) {
      const k = cd / def.blink.every;
      dial = [k, 0xb79bff];
      // (no purple haze while it charges: the smoke is only for an actual blink)
      if (k > 0.85) shake = 1.5;
    }
    if (def.dig) {
      const under = (e.under ?? 0) > 0;
      dial = under ? null : [cd / def.dig.every, 0xe0a83a];
      const trail = (v.trail ??= []);
      if (under) {
        // out of sight, moving under the lawn: the ground cracks over it and clods jump,
        // and the soil it's churned stays dark behind it for a moment
        const last = trail[trail.length - 1];
        if (!last || Math.hypot(last.x - x, last.y - y) > 7) trail.push({ x, y, t: time });
        trail.forEach((p, i) => {
          const age = (time - p.t) / 1.4;
          if (age >= 1) return;
          const j = (i * 7.3 + z.id) % 6.28;
          this.under.fillStyle(0x3b2c1e, 0.32 * (1 - age) * seen).fillCircle(p.x + Math.cos(j) * 5, p.y + Math.sin(j) * 4, 4 + (i % 3));
        });
        this.under.fillStyle(0x2a2018, 0.28 * seen).fillEllipse(x, y + 2, 34, 24);
        for (let i = 0; i < 7; i++) {
          const a = i * 0.9 + z.id + Math.sin(time * 3 + i) * 0.15;
          const r = 9 + 8 * (0.5 + 0.5 * Math.sin(time * 9 + i * 2));
          const bx = x + Math.cos(a) * r * 0.55;
          const by = y + Math.sin(a) * r * 0.45;
          this.under.lineStyle(2.2, 0x2a2018, 0.75 * seen).lineBetween(x + Math.cos(a) * 4, y + Math.sin(a) * 3, bx, by);
          this.under.lineBetween(bx, by, bx + Math.cos(a + 0.6) * 5, by + Math.sin(a + 0.6) * 4);
        }
        for (let i = 0; i < 3; i++) {
          const k = (time * 2.2 + i / 3) % 1;
          const a = i * 2.1 + z.id;
          const cx = x + Math.cos(a) * 12 * k;
          const cy = y - 10 * Math.sin(k * Math.PI) + Math.sin(a) * 6 * k;
          this.under.fillStyle(0x2a2018, (1 - k) * seen).fillCircle(cx, cy, 3.6);
          this.under.fillStyle(0x8a6b4a, (1 - k) * seen).fillCircle(cx - 0.6, cy - 0.6, 2.4);
        }
      } else {
        trail.length = 0;
        if (cd / def.dig.every > 0.85) shake = 2;
      }
    }
    if (def.armor) {
      const on = z.hp > z.maxHp * def.armor.until;
      if (on) {
        // five plates bolted round it, cracking as they take it; a hit on them sparks
        const left = (z.hp / z.maxHp - def.armor.until) / (1 - def.armor.until);
        if (z.hp < v.hpWas - 0.5) v.clank = time + 0.14;
        for (let i = 0; i < 5; i++) {
          const a = v.facing + (i - 2) * 0.62;
          const px = x + Math.cos(a) * 25;
          const py = y + Math.sin(a) * 25;
          const tx = -Math.sin(a);
          const ty = Math.cos(a);
          const nx = Math.cos(a);
          const ny = Math.sin(a);
          const quad = (w: number, h: number) => [new Phaser.Math.Vector2(px + tx * w - nx * h, py + ty * w - ny * h), new Phaser.Math.Vector2(px + tx * w + nx * h, py + ty * w + ny * h), new Phaser.Math.Vector2(px - tx * w + nx * h, py - ty * w + ny * h), new Phaser.Math.Vector2(px - tx * w - nx * h, py - ty * w - ny * h)];
          this.over.fillStyle(0x1e2328, 1).fillPoints(quad(9, 5.5), true);
          this.over.fillStyle(time < v.clank ? 0xffffff : i % 2 ? 0x8e98a2 : 0xaeb6bf, 1).fillPoints(quad(7, 3.6), true);
          if (left < 0.75 - i * 0.12) this.over.lineStyle(2, 0x1e2328, 1).lineBetween(px + tx * 5 - nx * 3, py + ty * 5 - ny * 3, px - tx * 3 + nx * 3, py - ty * 3 + ny * 3);
        }
        if (time < v.clank) {
          this.over.lineStyle(3, 0xcfe4f5, 0.95).strokeCircle(x, y, 33);
          for (let i = 0; i < 6; i++) {
            const a = i * 1.05 + z.id;
            this.over.lineStyle(2.4, 0xffe9a0, 1).lineBetween(x + Math.cos(a) * 30, y + Math.sin(a) * 30, x + Math.cos(a) * 42, y + Math.sin(a) * 42);
          }
        }
        dial = [left, 0xcfe4f5];
      } else if (v.plates) this.platesOff(x, y);
      v.plates = on;
    }
    v.hpWas = z.hp;
    if (def.split && !def.acid) {
      // what's in it squirms, harder as it's hurt
      const hurt = 1 - z.hp / z.maxHp;
      for (let i = 0; i < 5; i++) {
        const a = v.facing + Math.PI + (i - 2) * 0.55;
        const far = 12 + (i % 2) * 5;
        const r = 6.5 + 2.2 * Math.sin(time * (6 + 9 * hurt) + i * 1.9) + 3 * hurt;
        const px = x + Math.cos(a) * far;
        const py = y + Math.sin(a) * far;
        this.over.fillStyle(0x3a1c2e, 0.95).fillCircle(px, py, r + 2);
        this.over.fillStyle(0xe88fa0, 1).fillCircle(px, py, r);
        this.over.fillStyle(0x7a2f4a, 0.9).fillCircle(px + Math.sin(time * 5 + i * 2) * r * 0.35, py + Math.cos(time * 4 + i) * r * 0.35, r * 0.42);
        this.over.fillStyle(0xffd3da, 0.9).fillCircle(px - r * 0.35, py - r * 0.35, r * 0.25);
      }
      sx = sy = 1 + 0.12 * hurt + 0.03 * Math.sin(time * 8);
      dial = [hurt, 0xf0b5ae];
      if (hurt > 0.6) shake = 1.8;
    }
    if (z.type === 'crawler') {
      // scuttling, dust kicked up behind it
      sx = 1 + 0.14 * Math.sin(time * 26 + z.id);
      sy = 1 - 0.1 * Math.sin(time * 26 + z.id);
      const bx = -Math.cos(v.facing);
      const by = -Math.sin(v.facing);
      for (let i = 0; i < 4; i++) {
        const k = (time * 3 + i * 0.25) % 1;
        this.under.fillStyle(0xcdbb9a, 0.4 * (1 - k) * seen).fillCircle(x + bx * (8 + 26 * k) + Math.sin(i * 3 + z.id) * 5, y + by * (8 + 26 * k) + 6, 3 + 4 * k);
      }
    }
    if (def.scream) {
      // the ground its scream reaches, and it rears back to let it out
      const k = (e.scream ?? 0) / def.scream.every;
      const r = def.scream.range * 64;
      this.under.lineStyle(2.5, 0xff7ab0, (0.14 + 0.3 * k) * seen).strokeCircle(x, y, r * (0.96 + 0.04 * Math.sin(time * 6)));
      if (k > 0.8) {
        sx = sy = 1 + 0.14 * Math.min(1, (k - 0.8) / 0.2);
        shake = 1.6;
      }
      if ((e.stun ?? 0) > 0) {
        // mid-scream: its mouth wide open
        const mx = x + Math.cos(v.facing) * 12;
        const my = y + Math.sin(v.facing) * 12;
        this.over.fillStyle(0x2a0714, 1).fillCircle(mx, my, 8 + 2 * Math.sin(time * 40));
        this.over.fillStyle(0xff5a8a, 1).fillCircle(mx, my, 4 + 1.5 * Math.sin(time * 40));
      }
    }
    if ((e.rage ?? 0) > 0) {
      // enraged: red streaks behind it, and steam
      const bx = -Math.cos(v.facing);
      const by = -Math.sin(v.facing);
      for (let i = -1; i <= 1; i++) this.over.lineStyle(2.6, 0xff4a3d, 0.75).lineBetween(x - by * i * 10 + bx * 20, y + bx * i * 10 + by * 20, x - by * i * 10 + bx * (34 + 6 * Math.sin(time * 30 + i)), y + bx * i * 10 + by * (34 + 6 * Math.sin(time * 30 + i)));
      for (const m of [-1, 1]) {
        const k = (time * 2.6 + m * 0.25 + 1) % 1;
        this.over.fillStyle(0xffd0c4, 0.75 * (1 - k)).fillCircle(x + m * (8 + 12 * k), y - 16 - 14 * k, 3 + 4 * k);
      }
    }
    if (def.scream) dial = [(e.scream ?? 0) / def.scream.every, 0xff7ab0];
    if (def.acid) {
      // it swells as it's hurt
      const hurt = 1 - z.hp / z.maxHp;
      const puff = 1 + 0.42 * hurt + 0.04 * hurt * Math.sin(time * 16);
      sx = sy = puff;
      dial = [hurt, 0xc4d84a];
      if (hurt > 0.5) this.under.fillStyle(0xb9c95f, 0.18 * hurt * seen).fillCircle(x, y, 30 * puff);
    }
    if (def.chew) {
      const chewing = (e.chewing ?? 0) > 0;
      dial = chewing ? [1 - (e.chewing ?? 0) / def.chew.steps, 0xffd34d] : (e.bites ?? 0) < def.chew.max ? [Math.min(1, cd / def.chew.rest), 0x8a7a4a] : null;
      if (chewing) {
        shake = 2.4;
        sx = 1 + 0.08 * Math.sin(time * 34);
        const k = e.chewAt ?? 0;
        const wx = tileUnitToWorld((k % GRID) + 0.5);
        const wy = tileUnitToWorld(Math.floor(k / GRID) + 0.5);
        for (let i = 0; i < 4; i++) {
          const a = time * 9 + i * 1.6;
          this.over.fillStyle(i % 2 ? 0xffd34d : 0xffffff, 0.9).fillCircle(wx + Math.cos(a) * (6 + 7 * ((time * 5 + i * 0.3) % 1)), wy + Math.sin(a) * (6 + 7 * ((time * 5 + i * 0.3) % 1)), 2.4);
        }
      }
    }
    v.root.setScale(v.size * sx, v.size * sy);
    if (shake) v.root.setPosition(x + Math.sin(time * 61 + z.id) * shake, y + Math.cos(time * 53 + z.id) * shake);
    // on fire
    if ((e.burn ?? 0) > 0)
      for (let i = 0; i < 5; i++) {
        const k = (time * 2.2 + i * 0.2 + z.id * 0.13) % 1;
        const ox = Math.sin(i * 4.1 + z.id) * 13;
        this.over.fillStyle(k < 0.4 ? 0xffe07a : k < 0.75 ? 0xff9a36 : 0xe0482a, 0.85 * (1 - k)).fillCircle(x + ox, y + 8 - 30 * k, 7 * (1 - k * 0.6));
      }
    if (dial && seen > 0.4 && dial[0] > 0.02) {
      const f = Math.max(0, Math.min(1, dial[0]));
      // (never too small to read, however far out the camera is)
      const dpr = (this.scene.registry.get('viewport') as { dpr?: number } | undefined)?.dpr ?? 1;
      const r = Math.min(17, Math.max(8.5, (6.5 * dpr) / this.scene.cameras.main.zoom));
      const cx = x + HP_W / 2 + 3 + r;
      const cy = y - 37 - 40 * (v.size / ZOMBIE_SCALE - 1);
      this.over.fillStyle(0x0d1116, 0.92).fillCircle(cx, cy, r);
      this.over.fillStyle(dial[1], 1);
      if (f >= 1) this.over.fillCircle(cx, cy, r * (0.74 + 0.1 * Math.sin(time * 18)));
      else if (f > 0.02) this.over.slice(cx, cy, r * 0.74, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f, false).fillPath();
    }
  }

  /** A riot's plates come off: five of them spin away, and it says so. */
  private platesOff(x: number, y: number): void {
    const s = this.scene;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Math.random() * 0.5;
      const p = s.add.rectangle(x, y, 18, 9, i % 2 ? 0x8e98a2 : 0xaeb6bf).setStrokeStyle(2.5, 0x1e2328).setRotation(a).setDepth(DEPTH.fx + 60);
      s.tweens.add({ targets: p, x: x + Math.cos(a) * 66, y: y + Math.sin(a) * 66, angle: p.angle + 360, duration: 520, ease: 'Cubic.easeOut' });
      s.tweens.add({ targets: p, alpha: 0, delay: 900, duration: 500, onComplete: () => p.destroy() });
    }
    const ring = s.add.circle(x, y, 44).setStrokeStyle(5, 0xcfe4f5, 1).setDepth(DEPTH.fx + 59).setScale(0.3);
    s.tweens.add({ targets: ring, scale: 1.2, alpha: 0, duration: 380, onComplete: () => ring.destroy() });
    const t = s.add
      .text(x, y - 60, 'PLATES OFF!', { fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif', fontStyle: '900', fontSize: '24px', color: '#ffd34d', stroke: '#1E2328', strokeThickness: 7 })
      .setOrigin(0.5)
      .setResolution(3)
      .setDepth(DEPTH.fx + 410);
    s.tweens.add({ targets: t, y: y - 92, alpha: 0, delay: 500, duration: 500, ease: 'Cubic.easeIn', onComplete: () => t.destroy() });
  }

  /** Health bar over a zombie: dark track, coloured fill (green, then amber, then red), eased. */
  private drawHp(v: ZombieView, x: number, y: number, frac: number, alpha: number): void {
    const f = Math.max(0, Math.min(1, frac));
    v.shown += (f - v.shown) * 0.25;
    v.hp.setPosition(x, y - 40 * (v.size / ZOMBIE_SCALE - 1)).setDepth(this.lifted && v === this.views.get(this.lifted.id) ? this.lifted.depth + 3 : DEPTH.zombies + y + 1).setAlpha(alpha);
    const col = v.shown > 0.6 ? 0x7fd66b : v.shown > 0.3 ? 0xffc46b : 0xff5a4f;
    v.hpFill.setTint(col).setCrop(0, 0, Math.max(0.01, HP_W * v.shown), HP_H);
    // the bit just lost: white, from the real health up to the eased one
    const lost = f < v.shown - 0.01;
    v.hpLost.setVisible(lost);
    if (lost) v.hpLost.setCrop(HP_W * f, 0, HP_W * (v.shown - f), HP_H);
  }

  clear(): void {
    this.under.clear();
    this.over.clear();
    for (const v of this.views.values()) destroyView(v);
    this.views.clear();
  }
}

export function destroyView(v: ZombieView): void {
  v.hp.destroy();
  v.root.destroy();
  v.shadow.destroy();
}

/** Brief red flash on a hit. */
export function flashView(scene: Phaser.Scene, v: ZombieView): void {
  v.root.setData('flash', true);
  for (const p of [v.body, v.armL, v.armR]) p.setTintFill(0xff2b22);
  scene.time.delayedCall(60, () => {
    if (!v.root.active) return;
    v.root.setData('flash', false);
    for (const p of [v.body, v.armL, v.armR]) p.clearTint();
  });
}

/** A zombie standing still at world point (x, y), facing the lawn's middle (the night maker's ways in). */
export function zombieFigure(s: Phaser.Scene, type: string, x: number, y: number, face: number): Phaser.GameObjects.Container {
  const armL = s.add.image(SHOULDER_X, -SHOULDER_Y, TEX.parts, `${type}_arm`).setOrigin(0.04, 0.5);
  const armR = s.add.image(SHOULDER_X, SHOULDER_Y, TEX.parts, `${type}_arm`).setOrigin(0.04, 0.5);
  const body = s.add.image(0, 0, TEX.parts, `${type}_body`);
  return s.add.container(x, y, [armL, armR, body]).setScale(ZOMBIE_SCALE * (SIZE[type] ?? 1)).setRotation(face).setDepth(DEPTH.zombies);
}
