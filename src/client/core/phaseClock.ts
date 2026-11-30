// A countdown that pauses while the tab is hidden (so a phone in a pocket
// doesn't burn the Build clock). Time comes from performance.now.

import { Obs } from './observable';

export class PhaseClock {
  /** Whole seconds left (rounded up), updated by tick(): what the page shows, so it redraws once a second, not every frame. */
  readonly left: Obs<number>;
  /** Seconds left, exactly. */
  private exact: number;
  private lastNow: number | null = null;
  private running = false;
  /** Held still for a moment (the veteran build being worked out): no time passes. */
  private held = false;
  private readonly onVisibility = () => {
    if (document.hidden) this.lastNow = null;
  };

  constructor(seconds: number) {
    this.exact = seconds;
    this.left = new Obs(Math.ceil(seconds));
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  start(): void {
    this.running = true;
    this.lastNow = null;
  }

  stop(): void {
    this.running = false;
  }

  /** Hold the clock still (true) or let it run on (false), without stopping the phase. */
  hold(on: boolean): void {
    this.held = on;
    this.lastNow = null;
  }

  reset(seconds: number): void {
    this.put(seconds);
    this.lastNow = null;
  }

  /** Spend seconds (repairing a machine, clearing a rock). */
  spend(seconds: number): void {
    this.put(Math.max(0, this.exact - seconds));
  }

  private put(seconds: number): void {
    this.exact = seconds;
    this.left.set(Math.ceil(seconds));
  }

  /** Call every frame. Returns true the frame it reaches 0. */
  tick(now = performance.now()): boolean {
    if (!this.running || this.held || document.hidden) {
      this.lastNow = null;
      return false;
    }
    if (this.lastNow !== null) {
      const before = this.exact;
      const next = Math.max(0, before - (now - this.lastNow) / 1000);
      this.put(next);
      if (before > 0 && next === 0) {
        this.running = false;
        this.lastNow = now;
        return true;
      }
    }
    this.lastNow = now;
    return false;
  }

  destroy(): void {
    document.removeEventListener('visibilitychange', this.onVisibility);
  }
}
