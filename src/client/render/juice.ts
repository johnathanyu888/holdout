// Game feel on top of the effects in fx.ts: the "cinematic" polish level. Parts drop in and squash,
// power throws sparks, hits and kills have weight (a freeze and slow-mo on the big ones), the night
// lights up round working traps, the house cracks and rattles as they close in, a kill streak counts,
// and the last kill of a won night plays slow. Nothing here touches the sim: it only reads its events,
// and slows the *raid clock* (scale()) for a moment. Every burst is budgeted so a big horde stays smooth.

import Phaser from 'phaser';
import type { SimEvent, SimPart, SimState } from '@shared/sim';
import { TILE } from '@shared/grid';
import { MORTAR_FLIGHT_STEPS } from '@shared/sim/parts/mortar';
import { PART_SCALE, TEX } from '../core/assets';
import type { CameraController } from '../core/camera';
import type { EntityLayer, Gone } from './entities';
import type { ZombieLayer } from './zombies';
import { DEPTH, tileUnitToWorld } from './layers';
import { glowTexture } from './reach';

const DOT = 'juice-dot';
const SQ = 'juice-sq';
const BIRD = 'juice-bird';
/** Parts heavy enough to rattle the lawn when they land. */
const HEAVY = new Set(['crusher', 'mortar', 'wrecking_ball', 'piston']);
/** These kinds are the big ones: their kills get the freeze and the slow beat. */
const BIG = new Set(['brute', 'colossus', 'riot', 'bloater', 'brood', 'screamer']);
/** Past this many alive, no time effects (a freeze every kill would stutter a horde). */
const CALM = 30;
/** Past this many alive, bursts shrink to almost nothing. */
const BUSY = 120;
const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The warm light each working trap throws on the ground (night makes it show). */
const LIGHT: Record<string, number> = { flame_vent: 0xff8a2a, tesla_coil: 0x8fd8ff, saw_blade: 0xffd34d, battery: 0xffe27a, mortar: 0xffb84d, crusher: 0xffc46b };

function overlay(css: string): HTMLDivElement {
  const d = document.createElement('div');
  d.setAttribute('aria-hidden', 'true');
  d.style.cssText = `position:absolute;inset:0;pointer-events:none;opacity:0;${css}`;
  document.getElementById('game')?.after(d);
  return d;
}

export class Juice {
  private readonly spark: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly chunk: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly green: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly dust: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly smoke: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly ember: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly debris: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly fly: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly emitters: Phaser.GameObjects.Particles.ParticleEmitter[];
  private flashEl: HTMLDivElement | null = null;
  private vigEl: HTMLDivElement | null = null;
  private comboEl: HTMLDivElement | null = null;
  private readonly lights = new Map<number, Phaser.GameObjects.Image>();
  private readonly was = new Map<number, boolean>();
  private known = false;
  /** Raid-clock scale: 1 normal, below it slow-mo, 0 a freeze. */
  private slow = { until: 0, to: 1 };
  private freezeUntil = 0;
  private lastFreeze = -1e9;
  private lastSlow = -1e9;
  private combo = 0;
  private comboAt = 0;
  private fps = 60;
  private alive = 0;
  private fpsAt = 0;
  private nextSpark = 0;
  private nextStomp = 0;
  private nextDust = 0;
  private crackLevel = -1;
  private cracks: Phaser.GameObjects.Graphics | null = null;
  private houseLight: Phaser.GameObjects.Image | null = null;
  /** Set by the scene: how near the end of the build clock is (0 not near, up to 1 at zero). */
  late: () => number = () => 0;
  private lateEl: HTMLDivElement | null = null;
  /** Set by the scene: who's on the field (for the hit recoil). */
  zombies: ZombieLayer | null = null;
  /** A won night holds its victory shot until this (scene ms), so the last kill can play slow. */
  holdUntil = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly camera: CameraController,
    private readonly entities: EntityLayer,
    private readonly night: () => number,
    private readonly danger: () => number,
  ) {
    if (!scene.textures.exists(DOT)) {
      const g = scene.add.graphics();
      g.fillStyle(0xffffff, 1).fillCircle(6, 6, 6);
      g.generateTexture(DOT, 12, 12);
      g.clear();
      g.fillStyle(0xffffff, 1).fillRect(0, 0, 8, 8);
      g.generateTexture(SQ, 8, 8);
      g.clear();
      g.lineStyle(2.2, 0x2a2a30, 1).beginPath().moveTo(1, 3).lineTo(7, 7).lineTo(13, 3).strokePath();
      g.generateTexture(BIRD, 14, 10);
      g.destroy();
    }
    const d = DEPTH.fx + 40;
    const make = (key: string, cfg: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig) => scene.add.particles(0, 0, key, { emitting: false, ...cfg }).setDepth(d);
    this.spark = make(DOT, { lifespan: { min: 260, max: 520 }, speed: { min: 50, max: 190 }, scale: { start: 0.42, end: 0 }, alpha: { start: 1, end: 0 }, gravityY: 240, blendMode: 'ADD', tint: [0xfff2b0, 0xffd34d, 0xff9a3a] });
    this.chunk = make(SQ, { lifespan: { min: 380, max: 700 }, speed: { min: 60, max: 210 }, scale: { start: 0.9, end: 0.3 }, alpha: { start: 1, end: 0 }, gravityY: 420, rotate: { min: 0, max: 360 }, tint: [0xa51d1d, 0xb02323, 0x7a1414] });
    this.green = make(SQ, { lifespan: { min: 380, max: 700 }, speed: { min: 50, max: 170 }, scale: { start: 0.8, end: 0.3 }, alpha: { start: 1, end: 0 }, gravityY: 420, rotate: { min: 0, max: 360 }, tint: [0x8bc46a, 0x6aa85a] });
    this.dust = make(DOT, { lifespan: { min: 380, max: 700 }, speed: { min: 14, max: 70 }, scale: { start: 0.7, end: 1.9 }, alpha: { start: 0.55, end: 0 }, gravityY: -25, tint: [0xd6c496, 0xbfae84] });
    this.smoke = make(DOT, { lifespan: { min: 600, max: 1000 }, speed: { min: 6, max: 28 }, scale: { start: 0.6, end: 2.2 }, alpha: { start: 0.5, end: 0 }, gravityY: -40, tint: [0x5a5550, 0x3a3530] });
    this.ember = make(DOT, { lifespan: { min: 1800, max: 2800 }, speed: { min: 4, max: 16 }, scale: { start: 0.2, end: 0 }, alpha: { start: 0.9, end: 0 }, gravityY: -14, blendMode: 'ADD', tint: [0xffe6a0, 0xffb060] });
    this.debris = make(SQ, { lifespan: { min: 320, max: 620 }, speed: { min: 50, max: 170 }, scale: { start: 0.9, end: 0.3 }, alpha: { start: 1, end: 0 }, gravityY: 420, rotate: { min: 0, max: 360 }, tint: [0x8a6a48, 0x9a958d, 0x5e6670] });
    this.fly = make(DOT, { lifespan: { min: 2600, max: 4200 }, speed: { min: 5, max: 18 }, scale: { start: 0.32, end: 0.32 }, alpha: { values: [0, 0.9, 0.25, 0.9, 0] }, blendMode: 'ADD', tint: [0xfff2a0, 0xd9ff7a] });
    this.emitters = [this.spark, this.chunk, this.green, this.dust, this.smoke, this.ember, this.debris, this.fly];
  }

  // ---- the raid clock ------------------------------------------------------------

  /** What to multiply a raid frame's time by: a freeze, a slow beat, or 1. */
  scale(now: number): number {
    if (REDUCED) return 1;
    if (now < this.freezeUntil) return 0;
    return now < this.slow.until ? this.slow.to : 1;
  }

  /** Back to normal speed (a raid starting or ending). */
  reset(): void {
    this.slow = { until: 0, to: 1 };
    this.freezeUntil = 0;
    this.holdUntil = 0;
    this.combo = 0;
    this.setTimeScale(1);
    this.ember.stop();
    this.ember.killAll();
    this.comboEl?.getAnimations().forEach((a) => a.cancel());
    if (this.vigEl) this.vigEl.style.opacity = '0';
  }

  private setTimeScale(s: number): void {
    this.scene.tweens.timeScale = s;
    for (const e of this.emitters) e.timeScale = s;
  }

  private slowMo(now: number, to: number, ms: number): void {
    if (REDUCED) return;
    this.slow = { until: now + ms, to };
    this.lastSlow = now;
  }

  // ---- budgets -------------------------------------------------------------------

  /** 1 when calm, shrinking as the field fills (and as the frame rate drops). */
  private ease(alive: number): number {
    const q = this.fps < 30 ? 0.25 : this.fps < 45 ? 0.55 : 1;
    return Math.max(0.12, Math.min(1, (BUSY - alive) / BUSY)) * q;
  }

  private shake(ms: number, amp: number): void {
    if (!REDUCED) this.scene.cameras.main.shake(ms, amp);
  }

  private flash(color: string, peak: number, ms: number): void {
    if (REDUCED) return;
    this.flashEl ??= overlay('z-index:1;');
    this.flashEl.style.background = color;
    this.flashEl.animate([{ opacity: peak }, { opacity: 0 }], { duration: ms, easing: 'ease-out' });
  }

  private ring(x: number, y: number, r: number, color = 0xffffff, ms = 340, width = 2.5, from = 0.25, flat = 0.6): void {
    const c = this.scene.add.circle(x, y, r, 0, 0).setStrokeStyle(width, color, 0.95).setDepth(DEPTH.zombies - 5).setScale(from, from * flat);
    this.scene.tweens.add({ targets: c, scaleX: 1.15, scaleY: 1.15 * flat, duration: ms, ease: 'Quad.easeOut', onComplete: () => c.destroy() });
    // (it stays solid for the first half, then fades)
    this.scene.tweens.add({ targets: c, alpha: 0, duration: ms * 0.55, delay: ms * 0.45, ease: 'Quad.easeIn' });
  }

  // ---- building ------------------------------------------------------------------

  /** Parts just put down: each drops from above, squashes on landing, kicks up dust. */
  placed(ids: number[]): void {
    if (ids.length === 0 || ids.length > 2) return;
    for (const id of ids) {
      const s = this.entities.partSprite(id);
      if (!s) continue;
      const frame = s.frame.name;
      const x = s.x;
      const y = s.y;
      const clone = this.scene.add.image(x, y - 96, TEX.parts, frame).setScale(PART_SCALE * 0.9, PART_SCALE * 1.15).setAlpha(0.45).setDepth(DEPTH.fx + 5).setAngle(s.angle);
      const shadow = this.scene.add.ellipse(x, y + 14, 26, 12, 0x000000, 0.12).setDepth(DEPTH.parts + y - 1);
      s.setVisible(false);
      this.scene.tweens.add({ targets: shadow, scaleX: 1.5, scaleY: 1.5, fillAlpha: 0.38, duration: 190, ease: 'Quad.easeIn' });
      this.scene.tweens.add({
        targets: clone,
        y,
        alpha: 1,
        scaleX: PART_SCALE,
        scaleY: PART_SCALE,
        duration: 190,
        ease: 'Quad.easeIn',
        onComplete: () => {
          clone.destroy();
          shadow.destroy();
          if (!s.active) return;
          s.setVisible(true);
          this.dust.explode(9, x, y + 10);
          this.ring(x, y + 10, 56);
          this.shake(110, 0.0016);
          if (HEAVY.has(frame)) this.thud(x, y + 10);
          // the squash: wide and low, then springs back
          const k = { v: 0 };
          this.scene.tweens.add({
            targets: k,
            v: 1,
            duration: 340,
            ease: 'Linear',
            onUpdate: () => {
              if (!s.active) return;
              const sq = Math.sin(k.v * Math.PI * 2.2) * Math.exp(-k.v * 3.2) * 0.26;
              s.setScale(PART_SCALE * (1 + sq), PART_SCALE * (1 - sq * 0.9));
            },
            onComplete: () => s.active && s.setScale(PART_SCALE),
          });
        },
      });
    }
  }

  /** Something heavy lands: a ripple out across the lawn, and the birds nearby scatter. */
  private thud(x: number, y: number): void {
    this.ring(x, y, 190, 0xffffff, 640);
    this.ring(x, y, 120, 0xffe0a0, 480);
    this.dust.explode(14, x, y);
    if (this.fps < 40) return;
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
      const b = this.scene.add.image(x + (Math.random() - 0.5) * TILE * 2.4, y + (Math.random() - 0.5) * TILE * 1.6, BIRD).setDepth(DEPTH.fx + 30).setAlpha(0).setScale(1.2);
      const d = 150 + Math.random() * 120;
      this.scene.tweens.add({ targets: b, x: b.x + Math.cos(a) * d, y: b.y + Math.sin(a) * d - 60, alpha: { from: 1, to: 0 }, scaleX: 0.7, scaleY: 0.7, delay: Math.random() * 120, duration: 1100 + Math.random() * 400, ease: 'Quad.easeOut', onComplete: () => b.destroy() });
      this.scene.tweens.add({ targets: b, scaleY: { from: 1.3, to: 0.15 }, duration: 110, yoyo: true, repeat: 8 });
    }
  }

  /** Parts, walls and wires taken away: they crumple and puff, and a cut wire fizzes. */
  removed(items: Gone[]): void {
    const many = items.length > 6;
    items.forEach((g, i) => {
      if (g.kind === 'wire') {
        if (!many || i % 2 === 0) this.spark.explode(4, g.x, g.y);
        this.smoke.explode(1, g.x, g.y);
        return;
      }
      const clone = this.scene.add.image(g.x, g.y, g.tex, g.frame).setScale(g.scale).setAngle(g.angle).setDepth(DEPTH.fx + 4);
      const dir = Math.random() < 0.5 ? -1 : 1;
      this.scene.tweens.add({
        targets: clone,
        scaleX: g.scale * 1.25,
        scaleY: g.scale * 0.2,
        angle: g.angle + dir * 14,
        y: g.y + 8,
        alpha: 0,
        duration: 230,
        delay: Math.min(i * 22, 400),
        ease: 'Quad.easeIn',
        onStart: () => {
          this.dust.explode(many ? 3 : g.kind === 'part' ? 10 : 6, g.x, g.y + 8);
          this.debris.explode(many ? 3 : g.kind === 'part' ? 10 : 7, g.x, g.y);
          if (!many || i % 5 === 0) this.shake(70, 0.0012);
        },
        onComplete: () => clone.destroy(),
      });
    });
  }

  /** A part picked up: it lifts a little and settles. */
  lift(id: number): void {
    const s = this.entities.partSprite(id);
    if (!s || REDUCED) return;
    this.entities.liftPart(id);
    // two gold rings pulse out from under it
    // (round, and centred on the part's own tile)
    const x = s.x;
    const y = s.y;
    this.ring(x, y, 62, 0xffd34d, 560, 5, 0.55, 1);
    this.scene.time.delayedCall(160, () => this.ring(x, y, 62, 0xffffff, 480, 4, 0.5, 1));
  }

  /** Walls, wires and the house put down: a pop (and for the house, a heavy drop). */
  laid(kind: 'wall' | 'wire' | 'house', sprites: Phaser.GameObjects.Image[]): void {
    const many = sprites.length > 6;
    sprites.forEach((s, i) => {
      const x = s.x;
      const y = s.y;
      const base = s.scaleX;
      // (a long run drops as a wave along it, tile after tile)
      const delay = Math.min(i * 28, 700);
      if (kind === 'house') {
        const clone = this.scene.add.image(x, y - 150, s.texture.key, s.frame.name).setScale(base * 0.9, base * 1.12).setAlpha(0.5).setDepth(DEPTH.fx + 5);
        s.setVisible(false);
        this.scene.tweens.add({
          targets: clone,
          y,
          alpha: 1,
          scaleX: base,
          scaleY: base,
          duration: 260,
          ease: 'Quad.easeIn',
          onComplete: () => {
            clone.destroy();
            if (!s.active) return;
            s.setVisible(true);
            this.dust.explode(22, x, y + 18);
            this.ring(x, y + 18, 120, 0xffffff, 520);
            this.ring(x, y + 18, 70, 0xffe0a0, 400);
            this.shake(240, 0.006);
            this.thud(x, y + 18);
            this.squash(s, base, 0.3, 480);
          },
        });
        return;
      }
      // a wall or wire drops from above like a trap, with a shadow, and squashes on its tile
      const wall = kind === 'wall';
      const clone = this.scene.add.image(x, y - (wall ? 84 : 60), s.texture.key, s.frame.name).setScale(base * 0.92, base * 1.12).setAlpha(0.45).setDepth(DEPTH.fx + 5).setAngle(s.angle);
      const shadow = this.scene.add.ellipse(x, y + 12, 22, 10, 0x000000, 0.1).setDepth(s.depth - 1);
      // (the build redraws a tile's visibility and alpha every frame, so it's the scale that hides it)
      s.setScale(0);
      clone.setVisible(false);
      shadow.setVisible(false);
      this.scene.tweens.add({ targets: shadow, scaleX: 1.5, scaleY: 1.5, fillAlpha: 0.34, duration: 150, delay, ease: 'Quad.easeIn', onStart: () => shadow.setVisible(true) });
      this.scene.tweens.add({
        targets: clone,
        y,
        alpha: 1,
        scaleX: base,
        scaleY: base,
        duration: wall ? 170 : 140,
        delay,
        ease: 'Quad.easeIn',
        onStart: () => clone.setVisible(true),
        onComplete: () => {
          clone.destroy();
          shadow.destroy();
          if (!s.active) return;
          s.setScale(base);
          this.dust.explode(many ? 2 : wall ? 6 : 3, x, y + 8);
          if (wall) {
            if (!many || i % 4 === 0) this.ring(x, y + 8, 40, 0xffffff, 280);
            if (!many || i % 5 === 0) this.shake(80, 0.0014);
          } else if (!many || i % 3 === 0) this.spark.explode(3, x, y);
          this.squash(s, base, wall ? 0.22 : 0.16, 300);
        },
      });
    });
  }

  private squash(s: Phaser.GameObjects.Image, base: number, amp: number, ms: number): void {
    const k = { v: 0 };
    this.scene.tweens.add({
      targets: k,
      v: 1,
      duration: ms,
      onUpdate: () => {
        if (!s.active) return;
        const q = Math.sin(k.v * Math.PI * 2.2) * Math.exp(-k.v * 3.2) * amp;
        s.setScale(base * (1 + q), base * (1 - q * 0.9));
      },
      onComplete: () => s.active && s.setScale(base),
    });
  }

  // ---- the raid's events -----------------------------------------------------------

  consume(events: readonly SimEvent[], sim: SimState, now: number, live: boolean, normal = true): void {
    let alive = 0;
    for (const z of sim.zombies) if (!z.dead) alive++;
    this.alive = alive;
    const k = this.ease(alive);
    let hitBudget = Math.ceil(5 * k);
    let killBudget = Math.ceil(4 * k);
    let spawnBudget = Math.ceil(3 * k);
    let types: Map<number, SimPart> | null = null;
    let zs: Map<number, SimState['zombies'][number]> | null = null;
    const part = (id: number): SimPart | undefined => {
      types ??= new Map(sim.parts.map((p) => [p.id, p]));
      return types.get(id);
    };
    const zombie = (id: number) => {
      zs ??= new Map(sim.zombies.map((z) => [z.id, z]));
      return zs.get(id);
    };
    let kills = 0;
    let bigKill = false;
    let lastKill = false;
    let mileKill = false;
    for (const e of events) {
      switch (e.type) {
        case 'spawn': {
          if (spawnBudget-- <= 0) break;
          const x = tileUnitToWorld(e.x);
          const y = tileUnitToWorld(e.y);
          this.dust.explode(Math.ceil(7 * k), x, y + 8);
          this.ring(x, y + 14, 34, 0xffffff, 380);
          break;
        }
        case 'hit': {
          if (hitBudget-- <= 0 || e.amount < 5) break;
          const x = tileUnitToWorld(e.x);
          const y = tileUnitToWorld(e.y);
          const type = part(e.partId)?.type;
          // a saw throws sparks, a spike or ball a few; fire's small burns none
          this.spark.explode(type === 'saw_blade' ? Math.ceil(16 * k) : Math.ceil(8 * k), x, y);
          // it recoils: squashed along the blow, then back
          const v = this.zombies?.get(e.id);
          if (v && !v.root.getData('recoil')) {
            v.root.setData('recoil', true);
            const sz = v.size;
            this.scene.tweens.add({ targets: v.root, scaleX: { from: sz * 1.25, to: sz }, scaleY: { from: sz * 0.82, to: sz }, duration: 150, ease: 'Quad.easeOut', onComplete: () => v.root.setData('recoil', false) });
          }
          if (live && e.amount >= 10) this.shake(70, 0.0028);
          break;
        }
        case 'death': {
          this.streak(now, tileUnitToWorld(e.x), tileUnitToWorld(e.y));
          kills++;
          const x = tileUnitToWorld(e.x);
          const y = tileUnitToWorld(e.y);
          const z = zombie(e.id);
          const big = !!z && (BIG.has(z.type) || z.maxHp >= 100);
          const mile = this.combo >= 5 && this.combo % 5 === 0;
          bigKill ||= big;
          lastKill ||= alive === 0;
          mileKill ||= mile;
          if (killBudget-- <= 0) break;
          this.chunk.explode(Math.ceil((big ? 26 : 15) * k), x, y);
          this.green.explode(Math.ceil((big ? 12 : 7) * k), x, y);
          this.spark.explode(Math.ceil(12 * k), x, y);
          this.ring(x, y + 14, big ? 50 : 34);
          if (mile) {
            // every fifth in a row: a shockwave and a burst of gold
            this.spark.explode(Math.ceil(40 * Math.max(k, 0.4)), x, y);
            this.ring(x, y + 14, 150, 0xffd34d, 520);
            this.ring(x, y + 14, 90, 0xffffff, 380);
          }
          break;
        }
        case 'slam': {
          const x = tileUnitToWorld(e.x + 0.5);
          const y = tileUnitToWorld(e.y + 0.5);
          this.dust.explode(Math.ceil(12 * k), x, y + 10);
          this.ring(x, y + 12, 80, 0xffe0a0, 420);
          if (live) this.shake(220, 0.005);
          break;
        }
        case 'blast':
          this.smoke.explode(Math.ceil(10 * k), tileUnitToWorld(e.x), tileUnitToWorld(e.y));
          break;
        case 'ability': {
          // the brute's smash lands, the sprinter's dash starts: dust and a ring where it was
          if (e.name === 'smash') {
            const x = tileUnitToWorld(e.x);
            const y = tileUnitToWorld(e.y);
            this.dust.explode(Math.ceil(14 * k), x, y + 10);
            this.ring(x, y + 14, 90, 0xffd0a0, 460);
            if (live) this.shake(200, 0.004);
          }
          break;
        }
        case 'breach': {
          this.flash('rgba(200,20,20,1)', 0.5, 420);
          break;
        }
        case 'end': {
          // the last kill of a won night plays slow, and the victory shot waits for it
          if (e.outcome === 'won' && live && normal && !REDUCED) {
            this.holdUntil = now + 720;
            this.setTimeScale(0.3);
            this.camera.punch(this.scene.time.now, 0.05);
            this.flash('rgba(255,255,255,1)', 0.5, 600);
            this.scene.time.delayedCall(720, () => this.setTimeScale(1));
          }
          break;
        }
        default:
          break;
      }
    // the screen's answer to this frame's kills: one shake, push and flash for the lot (stronger with more of them),
    // and at any speed. Only the freeze and the slow beat are for a calm field at normal speed.
    if (live && kills > 0) {
      const grand = bigKill || lastKill || mileKill;
      const calm = alive <= CALM;
      const f = Math.min(1.6, 0.7 + kills * 0.2) * (calm ? 1 : 0.7);
      this.camera.punch(this.scene.time.now, (grand ? 0.085 : 0.03) * f);
      this.shake(grand ? 320 : 170, (grand ? 0.014 : 0.0045) * f);
      this.flash(mileKill ? 'rgba(255,211,77,1)' : 'rgba(255,255,255,1)', grand ? 0.5 : 0.2, 300);
      if (normal && calm) {
        if ((grand || this.combo % 3 === 0) && now - this.lastFreeze > 350) {
          this.freezeUntil = now + (grand ? 100 : 55);
          this.lastFreeze = now;
        }
        if ((bigKill || mileKill) && now - this.lastSlow > 1200) this.slowMo(now + 100, 0.26, 520);
      }
    }
    }
  }

  // ---- the kill streak -------------------------------------------------------------

  private streak(now: number, wx: number, wy: number): void {
    this.combo = now - this.comboAt < 2200 ? this.combo + 1 : 1;
    this.comboAt = now;
    if (this.combo < 2) return;
    if (!this.comboEl) {
      const d = document.createElement('div');
      d.className = 'combo-pop';
      d.setAttribute('aria-hidden', 'true');
      document.getElementById('game')?.after(d);
      this.comboEl = d;
    }
    // where it died, on the screen: it pops out of that spot and floats up
    const cam = this.scene.cameras.main;
    const dpr = (this.scene.registry.get('viewport') as { dpr: number } | undefined)?.dpr ?? 1;
    const box = this.scene.game.canvas.getBoundingClientRect();
    // (a little off to one side, alternating, so the kill itself stays in view)
    const off = (this.combo % 2 ? 1 : -1) * (34 + Math.random() * 16);
    const x = box.left + (((wx - cam.midPoint.x) * cam.zoom + cam.width / 2) / dpr) + off;
    const y = box.top + (((wy - cam.midPoint.y) * cam.zoom + cam.height / 2) / dpr);
    const el = this.comboEl;
    el.textContent = `x${this.combo}`;
    el.dataset.t = el.textContent;
    el.style.left = `${Math.max(30, Math.min(innerWidth - 30, x))}px`;
    el.style.top = `${Math.max(60, Math.min(innerHeight - 60, y))}px`;
    el.getAnimations().forEach((a) => a.cancel());
    if (REDUCED) el.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 900, fill: 'forwards' });
    else
      el.animate(
        [
          { opacity: 1, transform: 'translate(-50%,-50%) scale(0.3) rotate(-8deg)' },
          { opacity: 1, transform: 'translate(-50%,-60%) scale(1.5) rotate(3deg)', offset: 0.18 },
          { opacity: 1, transform: 'translate(-50%,-70%) scale(1) rotate(0)', offset: 0.45 },
          { opacity: 0, transform: 'translate(-50%,-150%) scale(0.9)' },
        ],
        { duration: 1000, easing: 'ease-out', fill: 'forwards' },
      );
  }

  // ---- every frame -----------------------------------------------------------------

  update(now: number, sim: SimState | null, phase: string): void {
    if (now - this.fpsAt > 1000) {
      this.fpsAt = now;
      this.fps = this.scene.game.loop.actualFps;
    }
    if (this.combo > 0 && now - this.comboAt > 2200) this.combo = 0;
    const raid = phase === 'raid' && !!sim;
    const night = phase === 'build' || raid ? this.night() : 0;
    this.moodVignette(raid && night > 0.3);
    this.fireflies(phase === 'build' && night > 0.3 && this.fps >= 45);
    this.hurry();
    this.embers(raid && night > 0.3 && this.fps >= 45);
    if (phase !== 'build' && !raid) {
      for (const l of this.lights.values()) l.setVisible(false);
      this.houseAttack(0, now);
      return;
    }
    this.trapLights(now, sim, night);
    if (now > this.nextSpark) {
      this.nextSpark = now + 130;
      this.wireSparks(sim);
    }
    if (raid) {
      this.stomp(now, sim);
      this.mortarSmoke(now, sim);
      this.houseAttack(this.danger(), now);
    } else this.houseAttack(0, now);
  }

  /** The dark edge of the screen at night (one static layer: no blend mode, no animation). */
  private moodVignette(on: boolean): void {
    if (REDUCED && !on) return;
    this.vigEl ??= overlay('z-index:0;background:radial-gradient(ellipse at 50% 50%,rgba(8,10,20,0) 55%,rgba(8,10,20,.42) 100%);transition:opacity .8s;');
    this.vigEl.style.opacity = on ? '1' : '0';
  }

  /** Fireflies over the lawn as the build runs into dusk. */
  private fireflies(on: boolean): void {
    if (on && !this.fly.emitting) {
      const lo = tileUnitToWorld(0);
      const hi = tileUnitToWorld(16);
      this.fly.addEmitZone({ type: 'random', source: new Phaser.Geom.Rectangle(lo, lo, hi - lo, hi - lo) } as never);
      this.fly.frequency = 420;
      this.fly.start();
    } else if (!on && this.fly.emitting) this.fly.stop();
  }

  /** The last seconds of the build: the edges of the screen go warm and pulse. */
  private hurry(): void {
    const f = this.late();
    if (f <= 0 && !this.lateEl) return;
    this.lateEl ??= overlay('z-index:0;background:radial-gradient(ellipse at 50% 50%,rgba(255,90,60,0) 52%,rgba(255,70,50,.5) 100%);');
    this.lateEl.style.opacity = f <= 0 ? '0' : String(Math.min(1, f * (0.55 + 0.45 * Math.sin(performance.now() / (260 - 120 * f)))));
  }

  private embers(on: boolean): void {
    if (on && !this.ember.emitting) {
      const lo = tileUnitToWorld(0) - 120;
      const hi = tileUnitToWorld(16) + 120;
      this.ember.setPosition(0, 0);
      this.ember.addEmitZone({ type: 'random', source: new Phaser.Geom.Rectangle(lo, lo, hi - lo, hi - lo) } as never);
      this.ember.frequency = 260;
      this.ember.start();
    } else if (!on && this.ember.emitting) this.ember.stop();
  }

  /** Working traps light the ground round them (stronger the darker it is); flames flicker. */
  private trapLights(now: number, sim: SimState | null, night: number): void {
    const seen = new Set<number>();
    const parts = sim ? sim.parts : this.entities.placedParts;
    for (const p of parts) {
      const type = p.type;
      const lit = LIGHT[type];
      if (lit === undefined) continue;
      const id = p.id;
      const s = this.entities.partSprite(id);
      if (!s) continue;
      const on = sim ? (p as SimPart).active : this.entities.isPowered(id);
      // came on just now: a flash of sparks
      const was = this.was.get(id);
      this.was.set(id, on);
      if (this.known && !sim && on && was === false) {
        this.spark.explode(14, s.x, s.y);
        this.ring(s.x, s.y, 50, 0xffd34d, 420);
      }
      let l = this.lights.get(id);
      if (!on) {
        l?.setVisible(false);
        continue;
      }
      seen.add(id);
      if (!l) {
        l = this.scene.add.image(s.x, s.y, glowTexture(this.scene)).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH.parts - 40);
        this.lights.set(id, l);
      }
      const flick = type === 'flame_vent' ? 0.7 + 0.3 * Math.sin(now * 0.05 + id) * Math.sin(now * 0.021) : 0.85 + 0.15 * Math.sin(now * 0.006 + id);
      l.setVisible(true).setPosition(s.x, s.y).setTint(lit).setScale((TILE * (type === 'flame_vent' ? 2.6 : 1.9)) / 128).setAlpha(Math.min(1, (0.03 + 0.14 * night) * flick));
    }
    this.known = true;
    for (const [id, l] of this.lights)
      if (!seen.has(id)) {
        l.setVisible(false);
        if (!parts.some((p) => p.id === id)) {
          l.destroy();
          this.lights.delete(id);
          this.was.delete(id);
        }
      }
  }

  /** A spark now and then off a live wire. */
  private wireSparks(sim: SimState | null): void {
    const at = this.entities.livePoint(sim);
    if (at && this.fps >= 45) this.spark.explode(1, at.x, at.y);
  }

  /** Big ones shake the ground as they walk. */
  private stomp(now: number, sim: SimState | null): void {
    if (!sim || now < this.nextStomp || this.alive > 40) return;
    this.nextStomp = now + 560;
    let n = 0;
    for (const z of sim.zombies) {
      if (z.dead || !(z.type === 'brute' || z.type === 'colossus')) continue;
      const x = tileUnitToWorld(z.x);
      const y = tileUnitToWorld(z.y);
      this.dust.explode(z.type === 'colossus' ? 6 : 3, x, y + 16);
      this.ring(x, y + 16, z.type === 'colossus' ? 70 : 38, 0xffffff, 300);
      if (z.type === 'colossus') this.shake(180, 0.003);
      else if (n++ === 0) this.shake(90, 0.001);
    }
  }

  /** A shell in the air leaves a smoke trail. */
  private mortarSmoke(now: number, sim: SimState | null): void {
    if (!sim || this.fps < 40 || now < this.nextDust) return;
    this.nextDust = now + 55;
    for (const p of sim.parts) {
      if (p.type !== 'mortar' || (p.s.flight ?? 0) <= 0) continue;
      const s = this.entities.partSprite(p.id);
      if (!s) continue;
      const flight = p.s.flight ?? 0;
      const total = MORTAR_FLIGHT_STEPS;
      const t = Math.min(1, Math.max(0, (total - flight) / total));
      const tx = tileUnitToWorld(p.s.tx ?? 0);
      const ty = tileUnitToWorld(p.s.ty ?? 0);
      this.smoke.explode(1, s.x + (tx - s.x) * t, s.y + (ty - s.y) * t - Math.sin(Math.PI * t) * TILE * 1.6);
    }
  }

  /** The house as they close in: cracks grow, dust falls, the light in it flickers. */
  private houseAttack(d: number, now: number): void {
    const h = this.entities.houseSprite();
    if (!h || d <= 0.05) {
      this.cracks?.clear();
      this.crackLevel = -1;
      this.houseLight?.setVisible(false);
      return;
    }
    const level = Math.min(4, Math.floor(d * 5));
    if (level !== this.crackLevel) {
      this.crackLevel = level;
      this.cracks ??= this.scene.add.graphics();
      const g = this.cracks.clear().setDepth(h.depth + 1);
      g.lineStyle(2.2, 0x1e1410, 0.8);
      const R = TILE * 0.42;
      const bolts: [number, number, number, number, number, number][] = [
        [-0.2, -0.8, -0.05, -0.35, -0.3, 0.05],
        [0.5, -0.7, 0.3, -0.25, 0.55, 0.1],
        [-0.7, 0.2, -0.35, 0.45, -0.5, 0.8],
        [0.2, 0.3, 0.45, 0.65, 0.25, 0.9],
      ];
      for (let i = 0; i < Math.min(bolts.length, level); i++) {
        const b = bolts[i] as [number, number, number, number, number, number];
        g.beginPath().moveTo(h.x + b[0] * R, h.y + b[1] * R).lineTo(h.x + b[2] * R, h.y + b[3] * R).lineTo(h.x + b[4] * R, h.y + b[5] * R).strokePath();
      }
    }
    if (d > 0.3 && now > this.nextDust) {
      this.nextDust = now + 420 - 300 * d;
      this.dust.explode(2, h.x + (Math.random() - 0.5) * TILE * 0.7, h.y - TILE * 0.35);
    }
    // the light in it gutters
    this.houseLight ??= this.scene.add.image(h.x, h.y, glowTexture(this.scene)).setBlendMode(Phaser.BlendModes.ADD).setTint(0xffc86e).setDepth(h.depth + 2);
    const gutter = Math.sin(now * 0.04) * Math.sin(now * 0.013) > 1 - 1.4 * d ? 0.12 : 0.55;
    this.houseLight.setVisible(d > 0.35).setPosition(h.x, h.y).setScale((TILE * 2) / 128).setAlpha(gutter * Math.min(1, d + 0.2));
  }

  destroy(): void {
    this.setTimeScale(1);
    for (const e of this.emitters) e.destroy();
    for (const l of this.lights.values()) l.destroy();
    this.cracks?.destroy();
    this.houseLight?.destroy();
    this.flashEl?.remove();
    this.vigEl?.remove();
    this.lateEl?.remove();
    this.comboEl?.remove();
  }
}
