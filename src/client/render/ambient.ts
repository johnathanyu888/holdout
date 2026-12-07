// Ambient wind: leaves blowing across the map and faint gust streaks.
//
// One wind for the whole scene: a fixed direction (roughly west-north-west to
// east-south-east) with a strength that swells and eases in slow gusts. Leaves
// ride it: each drifts with the wind, flutters side to side, spins and tumbles
// (its width flipping as it turns over), fades in where it appears and out
// before it goes. Leaves fly under the tree canopy, so they slip beneath the
// trees and show over the lawn; the gust streaks are drawn over everything, very
// faint, and come out mostly when the wind picks up.
//
// Purely cosmetic: client-side randomness is fine here (none of it touches the sim).

import type Phaser from 'phaser';
import { LAWN_END, LAWN_ORIGIN } from '@shared/grid';
import { DEPTH } from './layers';

export const LEAF_KEYS = ['leaf-a', 'leaf-b', 'leaf-c', 'leaf-d'];
/** What's in the air: leaves, snowflakes, or motes that glow and drift up (fireflies, spores). */
interface Air {
  kind: 'leaf' | 'flake' | 'mote';
  count: number;
  /** [fill, rib] for leaves; [glow, core] for the rest. */
  colours: [number, number][];
  /** Wind speed, and the gust streaks' colour and strength. */
  wind: number;
  streak: [number, number];
}
const MEADOW: Air = {
  kind: 'leaf',
  count: 14,
  colours: [[0x6fbf45, 0x3f7f2a], [0x9acd4a, 0x5a8a28], [0xe3b23c, 0x9a6a1c], [0xd9772e, 0x8a3f14]],
  wind: 70,
  streak: [0xffffff, 0.42],
};
const AIRS: Record<string, Air> = {
  meadow: MEADOW,
  orchard: { ...MEADOW, count: 26, colours: [[0xd9772e, 0x8a3f14], [0xe3b23c, 0x9a6a1c], [0xc23e2e, 0x6e1c16], [0xf29a3c, 0x9a5416]] },
  graveyard: { ...MEADOW, count: 10, wind: 46, colours: [[0x6a6258, 0x38322c], [0x857a6c, 0x4a423a], [0x5c6a5e, 0x2f3a32], [0x9c8bc0, 0x5a4a80]], streak: [0xc9d4e6, 0.5] },
  canyon: { ...MEADOW, count: 12, wind: 110, colours: [[0xc9a560, 0x8a6430], [0xb98d50, 0x74502a], [0xd9b878, 0x9a7a40], [0x9a8a4a, 0x5c5226]], streak: [0xf6dca4, 0.55] },
  snow: { kind: 'flake', count: 60, wind: 60, colours: [[0xffffff, 0xffffff], [0xe6f3fb, 0xffffff], [0xffffff, 0xe6f3fb], [0xd4e8f6, 0xffffff]], streak: [0xffffff, 0.5] },
  swamp: { kind: 'mote', count: 26, wind: 10, colours: [[0xe8ff7a, 0xffffd0], [0xc8f06a, 0xf6ffc0], [0xfff08a, 0xffffe0], [0xa8e87a, 0xe8ffc8]], streak: [0xd6e8c0, 0.22] },
  blight: { kind: 'mote', count: 34, wind: 16, colours: [[0x7fe6f0, 0xe8ffff], [0xe57db8, 0xffe6f5], [0xb79bff, 0xf2ecff], [0x7fe6a0, 0xe6ffee]], streak: [0xc9a8ff, 0.25] },
};
const MAX_STREAKS = 12;
/** Wind direction (unit vector); its speed (world px per second) is the place's. */
const WIND_DIR = { x: 0.94, y: 0.34 };

interface Leaf {
  s: Phaser.GameObjects.Image;
  x: number;
  y: number;
  age: number;
  life: number;
  spin: number;
  flutter: number;
  phase: number;
  size: number;
  /** Personal speed factor (light leaves race, heavy ones lag). */
  drag: number;
  /** Blew in from off-screen (no fade-in; it lives until it leaves the view). */
  edge: boolean;
}

interface Streak {
  x: number;
  y: number;
  age: number;
  life: number;
  len: number;
  wave: number;
  phase: number;
}

const CLOUD_KEY = 'cloud-puff';
/** How solid a cloud is at its whitest, and how dark the shadow it throws, in daylight. */
const CLOUD_ALPHA = 0.2;
const SHADOW_ALPHA = 0.05;
/** The shadow falls down and to the right of its cloud (world px). */
const SHADOW_AT = { x: 70, y: 100 };

export class AmbientLayer {
  /** White puffy clouds and their shadows drifting over the map in daylight (gone by night). */
  private readonly clouds: { s: Phaser.GameObjects.Image; sh: Phaser.GameObjects.Image; drift: number }[] = [];
  private readonly leaves: Leaf[] = [];
  private streaks: Streak[] = [];
  private readonly g: Phaser.GameObjects.Graphics;
  private last = 0;
  private readonly calm: boolean;

  private readonly air: Air;

  constructor(
    private readonly scene: Phaser.Scene,
    place: string,
  ) {
    this.air = AIRS[place] ?? MEADOW;
    this.makeTextures();
    this.g = scene.add.graphics().setDepth(DEPTH.canopy + 3);
    this.calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (!this.calm && this.air.kind === 'leaf') this.makeClouds();
    const n = this.calm ? Math.round(this.air.count / 3) : this.air.count;
    for (let i = 0; i < n; i++) {
      const leaf = this.spawn(scene.add.image(0, 0, LEAF_KEYS[i % LEAF_KEYS.length] as string));
      leaf.age = -Math.random() * 8; // stagger the first arrivals
      leaf.s.setAlpha(0);
      this.leaves.push(leaf);
    }
  }

  /** A few big white puffy clouds, each its own size, speed and place, with a soft shadow on the ground. */
  private makeClouds(): void {
    const t = this.scene.textures;
    if (!t.exists(CLOUD_KEY)) {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 300;
      const x = c.getContext('2d');
      if (!x) return;
      // (round puffs along a flat base: a pale blue-grey underside first, then the white on top of it)
      const puffs = [[120, 190, 80], [200, 150, 100], [300, 140, 105], [392, 175, 85], [250, 200, 90], [150, 215, 60], [360, 215, 60]] as const;
      const lump = (cx: number, cy: number, r: number, rgb: string) => {
        const grad = x.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
        grad.addColorStop(0, `rgba(${rgb},1)`);
        grad.addColorStop(0.62, `rgba(${rgb},0.95)`);
        grad.addColorStop(1, `rgba(${rgb},0)`);
        x.fillStyle = grad;
        x.fillRect(cx - r, cy - r, r * 2, r * 2);
      };
      for (const [cx, cy, r] of puffs) lump(cx, cy + 16, r, '196,212,232');
      for (const [cx, cy, r] of puffs) lump(cx, cy, r, '255,255,255');
      t.addCanvas(CLOUD_KEY, c);
    }
    const span = LAWN_END - LAWN_ORIGIN;
    for (let i = 0; i < 4; i++) {
      const x = LAWN_ORIGIN - 400 + Math.random() * (span + 800);
      const y = LAWN_ORIGIN - 400 + Math.random() * (span + 800);
      const size = 0.9 + (i % 3) * 0.3;
      const sh = this.scene.add.image(x, y, CLOUD_KEY).setTint(0x000000).setDepth(DEPTH.canopy + 1).setAlpha(0).setScale(size);
      const s = this.scene.add.image(x, y, CLOUD_KEY).setDepth(DEPTH.canopy + 2).setAlpha(0).setScale(size);
      this.clouds.push({ s, sh, drift: 0.2 + i * 0.06 });
    }
  }

  /** Small leaf textures: a pointed oval with a midrib and a stub of stem. */
  private makeTextures(): void {
    const t = this.scene.textures;
    this.air.colours.forEach(([fill, rib], i) => {
      const key = LEAF_KEYS[i] as string;
      if (t.exists(key)) return;
      const g = this.scene.add.graphics();
      if (this.air.kind !== 'leaf') {
        // a soft round dot: a flake, or a glowing mote
        const R = 16;
        const mote = this.air.kind === 'mote';
        for (let k = 0; k < 6; k++) g.fillStyle(fill, mote ? 0.07 : 0.05).fillCircle(R, R, R - k * 2);
        g.fillStyle(rib, 1).fillCircle(R, R, mote ? 3.2 : 4.6);
        g.generateTexture(key, R * 2, R * 2);
        g.destroy();
        return;
      }
      const w = 22;
      const h = 12;
      g.fillStyle(0x1e2a1e, 1).fillEllipse(w / 2 + 1, h / 2, w, h); // dark outline
      g.fillStyle(fill, 1).fillEllipse(w / 2 + 1, h / 2, w - 3, h - 3);
      g.fillStyle(0xffffff, 0.22).fillEllipse(w / 2 - 1, h / 2 - 1.5, w - 10, h - 8); // light side
      g.lineStyle(1.4, rib, 1).lineBetween(3, h / 2, w - 2, h / 2);
      g.lineStyle(1.6, rib, 1).lineBetween(0, h / 2, 3, h / 2);
      g.generateTexture(key, w + 2, h);
      g.destroy();
    });
  }

  /** What the camera sees, in world px. */
  private view(): { x: number; y: number; w: number; h: number } {
    const v = this.scene.cameras.main.worldView;
    return { x: v.x, y: v.y, w: Math.max(1, v.width), h: Math.max(1, v.height) };
  }

  /**
   * (Re)starts a leaf with fresh traits. Two kinds, mixed:
   *  - blown in from outside the window: just past the upwind (left or top) edge
   *    of the view, so it sails in across the screen;
   *  - shaken loose from a tree: somewhere in view off the lawn (the forest), fading in.
   */
  private spawn(s: Phaser.GameObjects.Image, leaf?: Leaf): Leaf {
    const v = this.view();
    const edge = this.air.kind === 'flake' || (this.air.kind === 'leaf' && Math.random() < 0.6);
    let x: number;
    let y: number;
    if (edge) {
      // Left edge or top edge, weighted by how much wind crosses each.
      if (Math.random() < WIND_DIR.x / (WIND_DIR.x + WIND_DIR.y)) {
        x = v.x - 40;
        y = v.y - v.h * 0.2 + Math.random() * v.h;
      } else {
        x = v.x - v.w * 0.2 + Math.random() * v.w;
        y = v.y - 40;
      }
    } else {
      // A spot in view that isn't lawn (try a few times; fall back to anywhere).
      x = v.x + Math.random() * v.w;
      y = v.y + Math.random() * v.h;
      for (let i = 0; i < 6 && x > LAWN_ORIGIN && x < LAWN_END && y > LAWN_ORIGIN && y < LAWN_END; i++) {
        x = v.x + Math.random() * v.w;
        y = v.y + Math.random() * v.h;
      }
    }
    const size = this.air.kind === 'leaf' ? 0.95 + Math.random() * 0.7 : this.air.kind === 'flake' ? 0.5 + Math.random() * 0.9 : 0.7 + Math.random() * 0.8;
    const l: Leaf = leaf ?? ({ s } as Leaf);
    Object.assign(l, {
      s,
      x,
      y,
      age: 0,
      life: edge ? 40 : 6 + Math.random() * 6,
      spin: (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 2.2),
      flutter: 10 + Math.random() * 22,
      phase: Math.random() * Math.PI * 2,
      size,
      drag: 0.7 + Math.random() * 0.6,
      edge,
    });
    s.setTexture(LEAF_KEYS[Math.floor(Math.random() * LEAF_KEYS.length)] as string)
      .setDepth(DEPTH.zombies + 6_000 + Math.random() * 100)
      .setRotation(Math.random() * Math.PI * 2)
      .setAlpha(0);
    return l;
  }

  /** Gust strength right now: a slow swell made of two waves, 0.45..1.8. */
  private gust(t: number): number {
    return 1 + 0.5 * Math.sin(t * 0.37) + 0.3 * Math.sin(t * 0.91 + 1.3);
  }

  /** `night`: how dark it is, 0 to 1 (the clouds' shadows fade out with the light). */
  update(time: number, night = 0): void {
    const dt = this.last ? Math.min(0.05, time - this.last) : 0;
    this.last = time;
    const gust = this.gust(time);
    const speed = this.air.wind * gust;
    const day = 1 - night;
    const lo = LAWN_ORIGIN - 700;
    const hi = LAWN_END + 700;
    for (const c of this.clouds) {
      c.s.setVisible(day > 0.02);
      c.sh.setVisible(day > 0.02);
      if (day <= 0.02) continue;
      const x = c.s.x + WIND_DIR.x * speed * c.drift * dt;
      const y = c.s.y + WIND_DIR.y * speed * c.drift * dt;
      const nx = x > hi ? lo : x;
      const ny = y > hi ? lo : y;
      c.s.setPosition(nx, ny);
      c.sh.setPosition(nx + SHADOW_AT.x, ny + SHADOW_AT.y);
      // (fades in and out near the ends of its run, so it never pops)
      const edge = Math.max(0, Math.min(1, (hi - Math.max(x, y)) / 500, (Math.min(x, y) - lo) / 500));
      c.s.setAlpha(CLOUD_ALPHA * day * edge);
      c.sh.setAlpha(SHADOW_ALPHA * day * edge);
    }
    const kind = this.air.kind;

    for (const l of this.leaves) {
      l.age += dt;
      if (l.age < 0) continue; // waiting for its first turn
      const v = this.view();
      if (l.age >= l.life || l.x > v.x + v.w + 80 || l.y > v.y + v.h + 80) {
        this.spawn(l.s, l);
        continue;
      }
      // Ride the wind, plus a sideways flutter across it.
      const sway = Math.sin(time * 2.2 + l.phase) * l.flutter;
      l.x += WIND_DIR.x * speed * l.drag * dt;
      l.y += WIND_DIR.y * speed * l.drag * dt + (kind === 'flake' ? 58 * l.size : kind === 'mote' ? -9 : 6) * dt; // falls a little (snow more; motes rise)
      const px = l.x - WIND_DIR.y * sway;
      const py = l.y + WIND_DIR.x * sway;
      // Fade in and out over the first and last second.
      const a = l.edge ? Math.min(1, (l.life - l.age) / 1.0) : Math.min(1, l.age / 0.8, (l.life - l.age) / 1.0);
      if (kind !== 'leaf') {
        // flakes just fall; motes pulse
        const glow = kind === 'mote' ? 0.35 + 0.65 * Math.max(0, Math.sin(time * 1.6 + l.phase)) : 0.9;
        l.s.setPosition(px, py).setScale(l.size).setAlpha(glow * Math.max(0, a));
        continue;
      }
      // Tumble: the leaf's width flips as it turns over.
      const tumble = Math.cos(time * (1.5 + Math.abs(l.spin)) + l.phase);
      l.s
        .setPosition(px, py)
        .setRotation(l.s.rotation + l.spin * dt * (0.6 + gust * 0.5))
        .setScale(l.size * (0.35 + 0.65 * Math.abs(tumble)), l.size)
        .setAlpha(0.95 * Math.max(0, a));
    }

    // Gust streaks: always a few in the air, more as the wind picks up.
    const sv = this.view();
    if (!this.calm && this.streaks.length < MAX_STREAKS && Math.random() < dt * (0.9 + gust * 1.6)) {
      this.streaks.push({
        x: sv.x - sv.w * 0.15 + Math.random() * sv.w * 1.1,
        y: sv.y - sv.h * 0.15 + Math.random() * sv.h * 1.1,
        age: 0,
        life: 1.4 + Math.random() * 1.2,
        len: 130 + Math.random() * 150,
        wave: 4 + Math.random() * 6,
        phase: Math.random() * Math.PI * 2,
      });
    }
    this.streaks = this.streaks.filter((s) => (s.age += dt) < s.life);
    const g = this.g;
    g.clear();
    for (const s of this.streaks) {
      const k = s.age / s.life;
      s.x += WIND_DIR.x * speed * 2.2 * dt;
      s.y += WIND_DIR.y * speed * 2.2 * dt;
      // grows in, then the tail catches up: a short wisp sliding along
      const head = Math.min(1, k * 2.2);
      const tail = Math.max(0, k * 2.2 - 1.2);
      const alpha = this.air.streak[1] * Math.sin(Math.PI * k);
      if (alpha <= 0.01 || head <= tail) continue;
      g.lineStyle(3.2, this.air.streak[0], alpha).beginPath();
      const steps = 10;
      for (let i = 0; i <= steps; i++) {
        const u = tail + ((head - tail) * i) / steps;
        const along = (u - 0.5) * s.len;
        const across = Math.sin(u * Math.PI * 2 + s.phase + time * 3) * s.wave;
        const x = s.x + WIND_DIR.x * along - WIND_DIR.y * across;
        const y = s.y + WIND_DIR.y * along + WIND_DIR.x * across;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.strokePath();
    }
  }

  destroy(): void {
    for (const l of this.leaves) l.s.destroy();
    for (const c of this.clouds) {
      c.s.destroy();
      c.sh.destroy();
    }
    this.g.destroy();
  }
}
