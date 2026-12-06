// Last night's best build, playing in its card: a scene of its own over the world, drawn only in the
// card's window. Tonight stays loaded underneath (nothing to load again after), and the raid starts over
// each time it ends.

import Phaser from 'phaser';
import { LAWN_ORIGIN, LAWN_PX } from '@shared/grid';
import { setDesign } from '@shared/demo/days';
import { dayForRun } from '@shared/run';
import type { SavedRun } from '@shared/types/api';
import type { DayConfig } from '@shared/types/day';
import { MAP_SCALE, canopyChunks, mapChunks } from '../core/assets';
import { RaidRunner } from '../core/raid';
import { FIT_SPAN } from '../core/viewMath';
import { session } from '../core/session';
import { EntityLayer } from '../render/entities';
import { FxLayer } from '../render/fx';
import { DEPTH } from '../render/layers';
import { ZombieLayer } from '../render/zombies';

/** How long the end of the raid stays up before it starts over (ms). */
const HOLD_MS = 1800;
const MID = LAWN_ORIGIN + LAWN_PX / 2;
// (its own names for the place's pictures: tonight's place keeps the usual ones)
const own = (k: string) => `best_${k}`;

export class BestViewScene extends Phaser.Scene {
  private saved!: SavedRun;
  private day!: DayConfig;
  private raid!: RaidRunner;
  private entities!: EntityLayer;
  private zombies!: ZombieLayer;
  private fx!: FxLayer;
  private endAt: number | null = null;

  constructor() {
    super('BestView');
  }

  init(data: { saved: SavedRun }): void {
    this.saved = data.saved;
    if (data.saved.made) setDesign(data.saved.run.night, data.saved.made);
    this.day = dayForRun(data.saved.run);
    this.endAt = null;
  }

  preload(): void {
    const place = this.day.scene ?? 'meadow';
    for (const c of [...mapChunks(place), ...canopyChunks(place)]) if (!this.textures.exists(own(`${place}_${c.key}`))) this.load.image(own(`${place}_${c.key}`), c.file);
  }

  create(): void {
    const place = this.day.scene ?? 'meadow';
    for (const c of mapChunks(place)) this.add.image(c.x, c.y, own(`${place}_${c.key}`)).setOrigin(0, 0).setScale(1 / MAP_SCALE).setDepth(DEPTH.ground);
    for (const c of canopyChunks(place)) this.add.image(c.x, c.y, own(`${place}_${c.key}`)).setOrigin(0, 0).setScale(1 / MAP_SCALE).setDepth(DEPTH.canopy);
    const build = this.saved.run.build;
    this.entities = new EntityLayer(this, this.day);
    this.entities.sync(build);
    this.zombies = new ZombieLayer(this);
    this.fx = new FxLayer(this, this.zombies, this.entities);
    this.raid = new RaidRunner(this.day, build, undefined, this.saved.run.inputs);
    this.cameras.main.setBackgroundColor('#1f4e8c');
    this.place();
    session.bestReady.set(true);
  }

  /** The camera, over the card's window (nothing shows until there is one). */
  private place(): void {
    const cam = this.cameras.main;
    const win = document.querySelector('.bb-window')?.getBoundingClientRect();
    const box = this.game.canvas.getBoundingClientRect();
    if (!win || !win.width || !box.width) return void cam.setVisible(false);
    const k = this.game.canvas.width / box.width;
    // (the card's own fade, on its way out)
    const card = document.querySelector('.bb-frame');
    cam.setAlpha(card ? Number(getComputedStyle(card).opacity) : 1);
    cam.setVisible(true).setViewport((win.left - box.left) * k, (win.top - box.top) * k, win.width * k, win.height * k);
    cam.setZoom((win.width * k) / FIT_SPAN).centerOn(MID, MID);
  }

  override update(time: number, delta: number): void {
    this.place();
    const t = time / 1000;
    const events = this.raid.update(delta);
    if (events.length) this.fx.consume(events, time);
    this.zombies.update(this.raid.sim, this.raid.alpha, t);
    this.fx.update(time);
    this.entities.update(t, this.raid.sim, this.raid.done ? 1 : this.raid.alpha);
    // over: a moment on how it ended, then again from the start
    if (this.raid.done) {
      this.endAt ??= time + HOLD_MS;
      if (time >= this.endAt) this.scene.restart({ saved: this.saved });
    }
  }
}
