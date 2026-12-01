// Placing the house: the tiles it can go on glow, the rest of the lawn fades to a soft grey, and
// a house bobs over a good spot. Both are painted once into pictures (again only when the build
// changes) and just breathe after that, so it costs nothing to keep up.

import Phaser from 'phaser';
import { GRID, LAWN_ORIGIN, LAWN_PX, TILE, type Tile, tileToWorld } from '@shared/grid';
import { PART_SCALE, TEX } from '../core/assets';
import { DEPTH } from './layers';

const GREY = 'housing-grey';
const GLOW = 'housing-glow';
/** Pixels a tile in the glow's picture. */
const PX = 32;

export class HousingLayer {
  private grey: Phaser.GameObjects.Image | null = null;
  private glow: Phaser.GameObjects.Image | null = null;
  private home: Phaser.GameObjects.Image | null = null;
  private readonly g: Phaser.GameObjects.Graphics;
  private of: unknown = null;

  constructor(private readonly scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(DEPTH.ghost + 11);
  }

  private paint(ok: (x: number, y: number) => boolean): void {
    const tex = (key: string, size: number) => {
      const t = this.scene.textures;
      return (t.exists(key) ? t.get(key) : t.createCanvas(key, size, size)) as Phaser.Textures.CanvasTexture;
    };
    // (a few pixels a tile, drawn up large: the edges melt)
    const small = document.createElement('canvas');
    small.width = small.height = GRID * 3;
    const s = small.getContext('2d') as CanvasRenderingContext2D;
    s.fillStyle = 'rgba(104,110,116,0.66)';
    const free: Tile[] = [];
    for (let y = 0; y < GRID; y++)
      for (let x = 0; x < GRID; x++) {
        if (ok(x, y)) free.push({ x, y });
        else s.fillRect(x * 3, y * 3, 3, 3);
      }
    const grey = tex(GREY, GRID * PX);
    const c = grey.getContext();
    c.clearRect(0, 0, GRID * PX, GRID * PX);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    c.drawImage(small, 0, 0, GRID * PX, GRID * PX);
    grey.refresh();
    const glow = tex(GLOW, GRID * PX);
    const k = glow.getContext();
    k.clearRect(0, 0, GRID * PX, GRID * PX);
    for (const t of free) {
      const x = t.x * PX;
      const y = t.y * PX;
      const r = k.createRadialGradient(x + PX / 2, y + PX / 2, 2, x + PX / 2, y + PX / 2, PX * 0.7);
      r.addColorStop(0, 'rgba(255,211,77,0.12)');
      r.addColorStop(1, 'rgba(255,211,77,0.42)');
      k.fillStyle = r;
      k.strokeStyle = 'rgba(255,224,138,0.9)';
      k.lineWidth = 1.6;
      k.beginPath();
      k.roundRect(x + 2, y + 2, PX - 4, PX - 4, 5);
      k.fill();
      k.stroke();
    }
    glow.refresh();
  }

  /** `ok`: where it can go (null: it isn't being placed). `of`: what that's worked out from. */
  draw(ok: ((x: number, y: number) => boolean) | null, of: unknown, spot: Tile | null, time: number): void {
    this.g.clear();
    if (!ok) {
      if (this.of === null) return;
      this.of = null;
      for (const i of [this.grey, this.glow, this.home]) i?.setVisible(false);
      return;
    }
    if (this.of !== of) {
      this.of = of;
      this.paint(ok);
      const mid = LAWN_ORIGIN + LAWN_PX / 2;
      const make = (key: string, d: number) => this.scene.add.image(mid, mid, key).setDisplaySize(LAWN_PX, LAWN_PX).setDepth(DEPTH.wires + 6_000 + d);
      this.grey ??= make(GREY, 0);
      this.glow ??= make(GLOW, 1);
      this.home ??= this.scene.add.image(0, 0, TEX.structures, 'home').setDepth(DEPTH.ghost + 12);
      this.grey.setVisible(true);
      this.glow.setVisible(true);
    }
    this.grey?.setAlpha(0.95);
    this.glow?.setAlpha(0.62 + 0.38 * Math.sin(time * 3.4));
    this.home?.setVisible(!!spot);
    if (!spot) return;
    const at = tileToWorld(spot.x, spot.y);
    const bob = Math.abs(Math.sin(time * 3.2));
    this.g.fillStyle(0x000000, 0.3).fillEllipse(at.x, at.y + 14, TILE * (0.95 - 0.25 * bob), TILE * (0.42 - 0.1 * bob));
    this.home?.setPosition(at.x, at.y - 16 - 30 * bob).setScale(PART_SCALE * 1.15);
    const y = at.y - 88 - 30 * bob;
    for (const [w, c] of [[0, 0x0d1116], [4, 0xffd34d]] as const) this.g.fillStyle(c, 1).fillTriangle(at.x - 26 + w * 1.6, y - 16 + w, at.x + 26 - w * 1.6, y - 16 + w, at.x, y + 18 - w * 1.5);
  }
}
