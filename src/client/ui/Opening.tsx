// The opening: the house is the only light. Red eyes open in the dark all round it, a pair at a
// time; then it all fades away, and tonight's name comes up. A tap skips it.

import { useEffect, useRef } from 'preact/hooks';
import { session } from '../core/session';
import { icon } from './icons';

/** When the eyes begin, when it all fades, and how long that takes (ms). */
const FIRST = 450;
const FADE = 2900;
const FADING = 750;
/** All of it. */
export const OPENING_MS = 5000;

const hash = (i: number) => Math.abs(Math.sin(i * 91.7) * 9973) % 1;
const clamp = (v: number) => Math.max(0, Math.min(1, v));

function play(el: HTMLCanvasElement): () => void {
  const g = el.getContext('2d') as CanvasRenderingContext2D;
  const home = new Image();
  home.src = icon('home');
  let w = 0;
  let h = 0;
  const fit = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    w = el.clientWidth;
    h = el.clientHeight;
    el.width = w * dpr;
    el.height = h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  fit();
  window.addEventListener('resize', fit);
  const glow = (x: number, y: number, r: number, colour: string, a: number) => {
    const q = g.createRadialGradient(x, y, 0, x, y, r);
    q.addColorStop(0, `rgba(${colour},${a})`);
    q.addColorStop(1, `rgba(${colour},0)`);
    g.fillStyle = q;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  const t0 = performance.now();
  let frame = 0;
  const step = () => {
    const t = performance.now() - t0;
    const gone = clamp((t - FADE) / FADING);
    const cx = w / 2;
    const cy = h / 2;
    const size = Math.min(110, Math.min(w, h) * 0.26);
    g.clearRect(0, 0, w, h);
    // the dark, with the lawn showing only round the house, less and less of it
    const r = size * (2.5 - 1.1 * clamp(t / FADE));
    const q = g.createRadialGradient(cx, cy, size * 0.2, cx, cy, r);
    q.addColorStop(0, `rgba(4,6,12,${0.15 + 0.85 * gone})`);
    q.addColorStop(1, 'rgba(4,6,12,1)');
    g.fillStyle = q;
    g.fillRect(0, 0, w, h);
    g.globalAlpha = 1 - gone;
    if (home.complete && home.naturalWidth) g.drawImage(home, cx - size / 2, cy - size / 2, size, size);
    glow(cx, cy + size * 0.1, size * 1.5, '255,184,77', 0.26 + 0.1 * Math.sin(t / 77) * Math.sin(t / 143));
    // the eyes, nearer ones bigger
    const n = 34;
    for (let i = 0; i < n; i++) {
      const since = t - (FIRST + hash(i + 3) * (FADE - FIRST - 500));
      if (since < 0) continue;
      const a = (i / n) * Math.PI * 2 + hash(i) * 0.5;
      const far = 0.5 + hash(i + 7) * 0.5;
      const x = cx + Math.cos(a) * (size * 0.95 + far * (w / 2 - size * 0.6));
      const y = cy + Math.sin(a) * (size * 0.95 + far * (h / 2 - size * 0.6));
      const k = 1.25 - far * 0.45;
      const open = clamp(since / 130) * (Math.sin(t / 480 + i * 5) > 0.97 ? 0.12 : 1);
      glow(x, y, 22 * k, '255,59,46', 0.35);
      g.fillStyle = '#ff3b2e';
      for (const e of [-1, 1]) {
        g.beginPath();
        g.ellipse(x + e * 7 * k, y, 3.2 * k, 3.2 * k * open, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.globalAlpha = 1;
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', fit);
  };
}

export function Opening() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => (ref.current ? play(ref.current) : undefined), []);
  return (
    <div class="opening-eyes" role="button" tabIndex={0} aria-label="Skip" onClick={() => session.actions.skipOpening()}>
      <canvas ref={ref} />
      <div class="opening-name">
        <span>NIGHT {session.night}</span>
        <b>{session.day.mutationName}</b>
      </div>
    </div>
  );
}
