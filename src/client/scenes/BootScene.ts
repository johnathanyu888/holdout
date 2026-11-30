// Loads the baked textures with a progress bar, calls /api/init, then starts the world.

import Phaser from 'phaser';
import { ASSET_FILES, TEX, canopyChunks, farChunks, mapChunks } from '../core/assets';
import { session } from '../core/session';
import { LEAF_KEYS } from '../render/ambient';
import { WOODS_KEY } from '../render/woods';

/** Textures drawn in code that depend on the place. */
const PLACE_TEXTURES = [...LEAF_KEYS, WOODS_KEY];

export class BootScene extends Phaser.Scene {
  /** The place whose pictures are loaded. */
  private loaded: string | null = null;

  constructor() {
    super('Boot');
  }

  preload(): void {
    const { width, height } = this.scale;
    const barW = Math.min(width * 0.6, 480);
    const barH = Math.max(6, Math.round(height * 0.012));
    const x = (width - barW) / 2;
    const y = height / 2;
    const track = this.add.graphics();
    track.fillStyle(0x25282c, 1).fillRoundedRect(x, y, barW, barH, barH / 2);
    const fill = this.add.graphics();
    this.load.on('progress', (v: number) => {
      fill.clear().fillStyle(0xf2b544, 1).fillRoundedRect(x, y, Math.max(barH, barW * v), barH, barH / 2);
    });

    // (only tonight's place)
    const place = session.day.scene ?? 'meadow';
    const chunks = (p: string) => [...farChunks(p), ...mapChunks(p), ...canopyChunks(p)];
    if (this.loaded !== place) {
      // another place: let go of the last one's pictures (and what was drawn in its colours)
      if (this.loaded) for (const key of [...chunks(this.loaded).map((c) => c.key), ...PLACE_TEXTURES]) if (this.textures.exists(key)) this.textures.remove(key);
      for (const c of chunks(place)) this.load.image(c.key, c.file);
      this.loaded = place;
    }
    if (this.textures.exists(TEX.parts)) return;
    this.load.atlas(TEX.parts, ASSET_FILES.parts.image, ASSET_FILES.parts.json);
    this.load.atlas(TEX.structures, ASSET_FILES.structures.image, ASSET_FILES.structures.json);
  }

  async create(): Promise<void> {
    try {
      session.init ??= await session.api.init();
    } catch (e) {
      console.warn('init failed; continuing offline', e);
    }
    this.scene.start('World');
  }
}
