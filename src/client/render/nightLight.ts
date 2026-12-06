// The sky's colour over the whole world: golden hour while the Build clock runs down,
// then blue moonlight. Two big rectangles drawn with multiply blending, in the canvas
// (full-screen blended page layers over it made every frame slow).

import type Phaser from 'phaser';
import { BlendModes } from 'phaser';
import { FOREST_MAX, FOREST_MIN } from '@shared/grid';
import type { Mode, Phase } from '../core/session';

/** How far dusk has got: 0 = afternoon, 1 = night. The raid is night; the opening sits at dusk. */
export function duskAt(phase: Phase, mode: Mode, left: number, total: number): { night: number; warm: number } {
  if (phase === 'boot' || phase === 'briefing') return { night: 0, warm: 0 };
  const k = phase === 'opening' ? 0.62 : phase !== 'build' ? 1 : mode === 'sandbox' ? 0 : Math.min(1, Math.max(0, 1 - left / total));
  return { night: k ** 1.6, warm: Math.sin(Math.PI * Math.min(1, k * 1.15)) * 0.9 };
}

const SPAN = (FOREST_MAX - FOREST_MIN) * 3;

export class NightLight {
  private readonly blue: Phaser.GameObjects.Rectangle;
  private readonly gold: Phaser.GameObjects.Rectangle;
  private night = 0;
  private warm = 0;

  constructor(scene: Phaser.Scene, depth: number) {
    const mid = (FOREST_MIN + FOREST_MAX) / 2;
    const rect = (colour: number) => scene.add.rectangle(mid, mid, SPAN, SPAN, colour).setDepth(depth).setBlendMode(BlendModes.MULTIPLY).setVisible(false);
    this.gold = rect(0xff8240);
    this.blue = rect(0x2448a8);
  }

  /** How dark it is now, 0 to 1. */
  get level(): number {
    return this.night;
  }

  /** Eases toward how it should look now. */
  update(to: { night: number; warm: number }, dt: number): void {
    const f = 1 - Math.exp(-dt / 400);
    this.night += (to.night - this.night) * f;
    this.warm += (to.warm - this.warm) * f;
    this.blue.setVisible(this.night > 0.01).setAlpha(0.34 * this.night);
    this.gold.setVisible(this.warm > 0.01).setAlpha(0.25 * this.warm);
  }

  /** Out of the way for a moment (the end card's photo has its own night). */
  hide(): void {
    this.blue.setVisible(false);
    this.gold.setVisible(false);
  }
}
