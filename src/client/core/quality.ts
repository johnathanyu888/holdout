// Keeps the game smooth on slower devices: when frames come slowly for a couple of
// seconds, the canvas draws at a lower resolution (the art is flat, so it barely shows).
// If that doesn't help (the slowness is elsewhere), it goes back and stops trying.

import { setLite } from './lite';
import { getDprCap, setDprCap } from './viewport';

const STEPS = [2, 1.5, 1.25, 1];
/** Slower than this (ms a frame, about 50 a second) is slow. */
const SLOW_MS = 20;
const WINDOW = 100;

export class Quality {
  private times: number[] = [];
  private before: number | null = null;
  private stopped = false;
  private rest = 60;

  /** The screen's just changed size: slow frames round now don't count. */
  settle(): void {
    this.times = [];
    this.rest = Math.max(this.rest, 60);
  }

  /** Call every frame with the time since the last one (ms) and the screen's own pixel ratio. */
  frame(ms: number): void {
    if (this.stopped || document.hidden || ms <= 0 || ms > 250) return;
    if (this.rest-- > 0) return; // (loading, or just changed)
    this.times.push(ms);
    if (this.times.length < WINDOW) return;
    // the average, without the few worst (one hitch doesn't count, but dropping every third frame does)
    const kept = [...this.times].sort((a, b) => a - b).slice(0, WINDOW - 6);
    const mid = kept.reduce((a, b) => a + b, 0) / kept.length;
    this.times = [];
    const now = Math.min(getDprCap(), Math.max(1, window.devicePixelRatio || 1));
    if (this.before !== null) {
      const helped = mid < this.before * 0.92;
      this.before = null;
      if (!helped) {
        const up = [...STEPS].reverse().find((s) => s > getDprCap());
        if (up) setDprCap(up);
        this.stopped = true;
        return;
      }
    }
    if (mid <= SLOW_MS) return;
    // (slow: the page's decoration goes first, it costs the least to lose)
    setLite(true, true);
    const next = STEPS.find((s) => s < now - 0.01);
    if (!next) {
      this.stopped = true;
      return;
    }
    this.before = mid;
    this.rest = 40;
    setDprCap(next);
  }
}
