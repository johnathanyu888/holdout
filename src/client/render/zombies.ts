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
import { TEX, ZOMBIE_SCALE } from '../core/assets';
import { DEPTH, tileUnitToWorld } from './layers';

/** Shoulder pins in body-texture px (the atlas is baked at 2x: body is 192x192, arm 96x48). */
const SHOULDER_X = -18;
const SHOULDER_Y = 38;
/** Radians of walk cycle per world px walked. */
const STRIDE = 0.11;
/** How big each kind draws (a shambler is 1). */
const SIZE: Record<string, number> = { sprinter: 0.95, brute: 1.28, bloater: 1.18, crawler: 0.68 };
const SHADOW_KEY = 'zombie-shadow';
const HP_TRACK_KEY = 'zombie-hp-track';
const HP_FILL_KEY = 'zombie-hp-fill';
/** Health bar size (world px). */
const HP_W = 38;
const HP_H = 6;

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
}

export class ZombieLayer {
  private readonly views = new Map<number, ZombieView>();

  constructor(private readonly scene: Phaser.Scene) {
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
    const shadow = s.add.image(0, 0, SHADOW_KEY).setAlpha(0.22).setScale(0.62 * k);
    const facing = Math.atan2(GRID / 2 - z.y, GRID / 2 - z.x); // start facing the lawn's centre
    const track = s.add.image(-HP_W / 2 - 1.5, -40 - 1.5, HP_TRACK_KEY).setOrigin(0, 0);
    const hpFill = s.add.image(-HP_W / 2, -40, HP_FILL_KEY).setOrigin(0, 0);
    const hpLost = s.add.image(-HP_W / 2, -40, HP_FILL_KEY).setOrigin(0, 0).setAlpha(0.55).setVisible(false);
    const hp = s.add.container(0, 0, [track, hpFill, hpLost]);
    return { root, body, armL, armR, shadow, hp, hpFill, hpLost, shown: 1, size: ZOMBIE_SCALE * k, solid: 1, phase: z.id * 1.7, lastX: Number.NaN, lastY: Number.NaN, facing };
  }

  /** alpha = fraction of the way from the previous sim step to the current one. */
  update(st: SimState, alpha: number, time: number): void {
    const live = new Set<number>();
    for (const z of st.zombies) {
      if (z.dead) continue;
      live.add(z.id);
      let v = this.views.get(z.id);
      if (!v) {
        v = this.create(z);
        this.views.set(z.id, v);
      }
      const tx = z.px + (z.x - z.px) * alpha;
      const ty = z.py + (z.y - z.py) * alpha;
      const x = tileUnitToWorld(tx);
      const y = tileUnitToWorld(ty);

      // Walk cycle from distance travelled; idle zombies (bashing, waiting) sway slowly.
      const moved = Number.isNaN(v.lastX) ? 0 : Math.hypot(x - v.lastX, y - v.lastY);
      v.phase += moved > 0.01 ? moved * STRIDE : 0.02;
      v.lastX = x;
      v.lastY = y;
      const bashing = (z.ext.bash ?? 0) > 0;
      if (bashing) {
        // Beating on a wall: face it square on.
        const target = Math.atan2(z.ext.bdy ?? 0, z.ext.bdx ?? 0);
        v.facing += Phaser.Math.Angle.Wrap(target - v.facing) * 0.35;
      } else if (z.vx !== 0 || z.vy !== 0) {
        const target = Math.atan2(z.vy, z.vx);
        v.facing += Phaser.Math.Angle.Wrap(target - v.facing) * 0.2;
      }
      const sw = Math.sin(v.phase);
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
      v.solid += ((faded ? 0.3 + 0.08 * Math.sin(time * 14 + z.id) : 1) - v.solid) * 0.2;
      v.root.setAlpha(v.solid);
      v.shadow.setAlpha(0.22 * (1 - shade) * v.solid);
      this.drawHp(v, x, y, z.hp / z.maxHp, (1 - shade) * (faded ? 0.4 : 1));
    }
    for (const [id, v] of this.views)
      if (!live.has(id)) {
        destroyView(v);
        this.views.delete(id);
      }
  }

  /** Health bar over a zombie: dark track, coloured fill (green, then amber, then red), eased. */
  private drawHp(v: ZombieView, x: number, y: number, frac: number, alpha: number): void {
    const f = Math.max(0, Math.min(1, frac));
    v.shown += (f - v.shown) * 0.25;
    v.hp.setPosition(x, y - 40 * (v.size / ZOMBIE_SCALE - 1)).setDepth(DEPTH.zombies + y + 1).setAlpha(alpha);
    const col = v.shown > 0.6 ? 0x7fd66b : v.shown > 0.3 ? 0xffc46b : 0xff5a4f;
    v.hpFill.setTint(col).setCrop(0, 0, Math.max(0.01, HP_W * v.shown), HP_H);
    // the bit just lost: white, from the real health up to the eased one
    const lost = f < v.shown - 0.01;
    v.hpLost.setVisible(lost);
    if (lost) v.hpLost.setCrop(HP_W * f, 0, HP_W * (v.shown - f), HP_H);
  }

  clear(): void {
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
