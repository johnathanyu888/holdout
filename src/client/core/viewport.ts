// Keeps the canvas sized to its container at device resolution (DPR capped at 2)
// so sprites and outlines stay crisp on phones. Scenes get the CSS size + DPR via
// the 'viewport' registry key and the VIEWPORT_EVENT game event.

import type Phaser from 'phaser';

export const VIEWPORT_EVENT = 'holdout:viewport';
export const MAX_DPR = 2;
/** The sharpest the canvas draws right now (lowered on devices that can't keep up: see core/quality.ts). */
// (a phone starts a step lower: the flat art barely shows it, and the tutorial's the first thing it has to run)
let dprCap = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 1.5 : MAX_DPR;
let reapply: () => void = () => {};
let drawing = 1;
/** The resolution the canvas draws at right now. */
export const getDrawDpr = (): number => drawing;

export function getDprCap(): number {
  return dprCap;
}
export function setDprCap(cap: number): void {
  dprCap = cap;
  reapply();
}

export interface ViewportSize {
  /** CSS pixels. */
  w: number;
  h: number;
  dpr: number;
}

/** The most pixels the canvas draws (about 1920x1250): a big monitor draws a little softer, not slower. */
const MAX_PIXELS = 2_400_000;

export function measure(container: HTMLElement): ViewportSize {
  // (rounded up: a fraction of a pixel short leaves a line of the page showing down the edge)
  const w = Math.max(1, Math.ceil(container.getBoundingClientRect().width));
  const h = Math.max(1, Math.ceil(container.getBoundingClientRect().height));
  const sharp = Math.min(dprCap, Math.max(1, window.devicePixelRatio || 1));
  // (the flat art barely shows it; a phone-sized screen never gets near this)
  const dpr = Math.max(0.5, Math.min(sharp, Math.sqrt(MAX_PIXELS / (w * h))));
  return { w, h, dpr };
}

/** Sizes the game now and on every container resize / DPR change. */
export function trackViewport(game: Phaser.Game, container: HTMLElement): void {
  let last = '';
  const apply = () => {
    const s = measure(container);
    const sig = `${s.w}x${s.h}@${s.dpr}`;
    if (sig === last) return;
    last = sig;
    drawing = s.dpr;
    game.scale.resize(Math.ceil(s.w * s.dpr), Math.ceil(s.h * s.dpr));
    game.scale.setZoom(1 / s.dpr);
    game.registry.set('viewport', s);
    game.events.emit(VIEWPORT_EVENT, s);
  };
  reapply = apply;
  new ResizeObserver(apply).observe(container);
  window.addEventListener('resize', apply);
  window.visualViewport?.addEventListener('resize', apply);
  // a phone being turned: some report the new size only a moment later, and can leave the page scrolled
  window.addEventListener('orientationchange', () => {
    for (const ms of [0, 120, 400, 900])
      window.setTimeout(() => {
        window.scrollTo(0, 0);
        apply();
      }, ms);
  });
  apply();
}
