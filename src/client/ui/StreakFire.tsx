// The streak, after a night's won: last night's number crumbles into embers, and tonight's
// rises out of the ground, burning. The fire's orange, then blue at a week, violet at a month.

import { Hold } from './Hold';
import { useEffect, useRef, useState } from 'preact/hooks';
import { sfx } from '../core/audio';
import { useObs } from '../core/observable';
import { session } from '../core/session';

/** Hottest, middle and coolest of the fire, by how long the streak is. */
export const fireOf = (n: number): [string, string, string] => (n >= 30 ? ['#f6e6ff', '#c98bff', '#7a2fd6'] : n >= 7 ? ['#eaffff', '#55c8ff', '#1f5fe0'] : ['#fff3b0', '#ff9a2e', '#d8321a']);

/** When (s) each part begins and ends. */
const CRUMBLE: [number, number] = [0.5, 1.25];
const RISE: [number, number] = [1.1, 2.1];
const WORDS = 2.1;

interface Bit {
  spark: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  fade: number;
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const during = (t: number, [a, b]: [number, number]) => clamp((t - a) / (b - a));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** A soft round glow, drawn once. */
function glow(inner: string, outer: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const q = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  q.addColorStop(0, `${inner}cc`);
  q.addColorStop(0.5, `${outer}77`);
  q.addColorStop(1, `${outer}00`);
  g.fillStyle = q;
  g.fillRect(0, 0, 64, 64);
  return c;
}

function drawNumber(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, fill: string | CanvasGradient, line: number, px: number): void {
  ctx.font = `900 ${px}px system-ui, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (line) {
    ctx.lineWidth = line;
    ctx.strokeStyle = '#0d1116';
    ctx.strokeText(s, x, y);
  }
  ctx.fillStyle = fill;
  ctx.fillText(s, x, y);
}

const numberSize = (w: number, h: number, n: number) => Math.min(h * 0.46, w * 1.15 / Math.max(1.6, String(n).length * 0.78));

/** The picture, and how to end it. */
export function burn(el: HTMLCanvasElement, from: number, to: number, wait = 0): () => void {
  const g = el.getContext('2d') as CanvasRenderingContext2D;
  const [hot, mid, cool] = fireOf(to);
  const puffs = [glow(cool, cool), glow(mid, cool), glow(hot, mid)];
  let w = 0;
  let h = 0;
  let size = 0;
  let bits: Bit[] = [];
  let points: [number, number][] = [];
  let old: [number, number][] = [];
  const cx = () => w / 2;
  const cy = () => h * 0.44;
  const draw = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string | CanvasGradient, line = 0, px = size) =>
    drawNumber(ctx, text, x, y, fill, line, px);
  /** Spots all over a number, for the fire to come from. */
  const spots = (s: string): [number, number][] => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, w);
    c.height = Math.max(1, Math.ceil(size * 1.3));
    const k = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    draw(k, s, w / 2, c.height / 2, '#fff');
    const d = k.getImageData(0, 0, c.width, c.height).data;
    const out: [number, number][] = [];
    for (let y = 0; y < c.height; y += 4) for (let x = 0; x < c.width; x += 4) if ((d[(y * c.width + x) * 4 + 3] as number) > 100) out.push([x - w / 2, y - c.height / 2]);
    return out;
  };
  const fit = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    w = el.clientWidth;
    h = el.clientHeight;
    el.width = w * dpr;
    el.height = h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    size = numberSize(w, h, to);
    points = spots(String(to));
    old = from > 0 ? spots(String(from)) : [];
  };
  fit();
  window.addEventListener('resize', fit);

  const flame = (x: number, y: number, r: number, up = 1) =>
    bits.push({ spark: false, x: x + rnd(-3, 3), y, vx: rnd(-14, 14), vy: rnd(-60, -125) * up, r: rnd(0.6, 1.1) * r, life: 1, fade: rnd(1.2, 2.2) });
  const spark = (x: number, y: number, power: number) => {
    const a = rnd(0, Math.PI * 2);
    const v = rnd(20, 190) * power;
    bits.push({ spark: true, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, r: rnd(0.9, 2.2), life: 1, fade: rnd(0.6, 1.4) });
  };

  let t = -wait;
  let last = 0;
  let frame = 0;
  let burst = false;
  let lit = false;
  const step = (now: number) => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    t += dt;
    const gone = during(t, CRUMBLE);
    const up = 1 - (1 - during(t, RISE)) ** 3;
    if (!lit && t > CRUMBLE[0]) {
      lit = true;
      sfx.play('ignite');
    }
    const heat = Math.max(gone * 0.35, up) * (0.9 + 0.1 * Math.sin(t * 9) * Math.sin(t * 5.3));
    g.clearRect(0, 0, w, h);
    // the light it throws
    if (heat > 0) {
      g.globalAlpha = heat * 0.55;
      const q = g.createRadialGradient(cx(), cy(), 0, cx(), cy(), Math.max(w, h) * 0.62);
      q.addColorStop(0, `${mid}aa`);
      q.addColorStop(0.5, `${cool}44`);
      q.addColorStop(1, `${cool}00`);
      g.fillStyle = q;
      g.fillRect(0, 0, w, h);
      g.globalAlpha = 1;
    }
    // last night's, crumbling into embers from the top
    if (from > 0 && gone < 1) {
      const edge = cy() - size * 0.6 + gone * size * 1.2;
      g.save();
      g.beginPath();
      g.rect(0, edge, w, h);
      g.clip();
      draw(g, String(from), cx(), cy(), '#3b4048', 10);
      g.restore();
      if (gone > 0)
        for (const [x, y] of old) {
          const py = cy() + y;
          if (Math.abs(py - edge) < 7 && Math.random() < 0.16) {
            flame(cx() + x, py, size * 0.045, 0.7);
            if (Math.random() < 0.12) spark(cx() + x, py, 0.5);
          }
        }
    }
    // tonight's, out of the ground
    if (up > 0) {
      const top = cy() + size * 0.62 - up * size * 1.24;
      if (!burst) {
        burst = true;
        sfx.play('kindle');
        for (let i = 0; i < 70; i++) spark(cx() + rnd(-size * 0.4, size * 0.4), cy() + size * 0.45, 1.5);
      }
      if (!el.classList.contains('releasing')) {
        g.save();
        g.beginPath();
        g.rect(0, top, w, h);
        g.clip();
        g.shadowColor = mid;
        g.shadowBlur = 34;
        draw(g, String(to), cx(), cy(), cool, 10);
        g.shadowBlur = 0;
        const fill = g.createLinearGradient(0, cy() - size * 0.4, 0, cy() + size * 0.4);
        fill.addColorStop(0, mid);
        fill.addColorStop(1, hot);
        draw(g, String(to), cx(), cy() + size * 0.012, fill, 0, size * 0.965);
        g.restore();
      }
      const n = Math.ceil(dt * (up < 1 ? 620 : 250));
      for (let i = 0; i < n; i++) {
        const p = points[Math.floor(Math.random() * points.length)];
        if (p && cy() + p[1] > top) flame(cx() + p[0], cy() + p[1], size * 0.07);
      }
      if (Math.random() < dt * 26) {
        const p = points[Math.floor(Math.random() * points.length)];
        if (p) spark(cx() + p[0], cy() + p[1], 0.4);
      }
    }
    g.globalCompositeOperation = 'lighter';
    for (const b of bits) {
      b.life -= b.fade * dt;
      if (b.life <= 0) continue;
      b.x += (b.vx + (b.spark ? 0 : Math.sin(t * 7 + b.y * 0.05) * 16)) * dt;
      b.y += b.vy * dt;
      if (b.spark) {
        b.vy += 90 * dt;
        g.globalAlpha = b.life;
        g.fillStyle = hot;
        g.beginPath();
        g.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        g.fill();
      } else {
        const r = b.r * (0.35 + b.life * 0.9);
        g.globalAlpha = Math.min(0.58, b.life);
        g.drawImage(puffs[b.life > 0.7 ? 2 : b.life > 0.4 ? 1 : 0] as HTMLCanvasElement, b.x - r, b.y - r, r * 2, r * 2);
      }
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    bits = bits.filter((b) => b.life > 0).slice(-620);
    frame = requestAnimationFrame(step);
  };
  // (asked for less motion: just tonight's number, lit)
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) draw(g, String(to), cx(), cy(), mid, 10);
  else frame = requestAnimationFrame(step);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', fit);
  };
}

/** The overlay goes: its number flies into `to` (today's flame), which jumps as it lands. */
export function flyOut(canvas: HTMLCanvasElement, count: number, to: Element | null | undefined, done: () => void, dissolve = false): void {
  const box = canvas.parentElement;
  if (!box || matchMedia('(prefers-reduced-motion: reduce)').matches) { done(); return; }
  box.classList.add('leaving');

  const rect = canvas.getBoundingClientRect();
  const originX = rect.left + rect.width / 2;
  const originY = rect.top + rect.height * 0.44;
  const r = to?.getBoundingClientRect();
  const dx = r ? r.left + r.width / 2 - originX : 0;
  const dy = r ? r.top + r.height / 2 - originY : -rect.height * 0.24;

  // Give the number its own canvas. The full-screen fire and ambient glow fade in place.
  const digit = document.createElement('canvas');
  const g = digit.getContext('2d');
  if (!g) { done(); return; }
  const size = numberSize(rect.width, rect.height, count);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.ceil(size * (0.8 * String(count).length + 0.25));
  const h = Math.ceil(size * 1.2);
  digit.width = w * dpr;
  digit.height = h * dpr;
  digit.className = 'streak-flying-digit';
  digit.style.width = `${w}px`;
  digit.style.height = `${h}px`;
  digit.setAttribute('aria-hidden', 'true');
  const [hot, mid, cool] = fireOf(count);
  g.scale(dpr, dpr);
  const fill = g.createLinearGradient(0, h / 2 - size * 0.4, 0, h / 2 + size * 0.4);
  fill.addColorStop(0, mid);
  fill.addColorStop(1, hot);
  drawNumber(g, String(count), w / 2, h / 2, cool, 10, size);
  drawNumber(g, String(count), w / 2, h / 2 + size * 0.012, fill, 0, size * 0.965);
  box.append(digit);
  canvas.classList.add('releasing');
  canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-out', fill: 'forwards' });

  const transform = (x: number, y: number, scale: number) => `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(${scale})`;
  if (dissolve) {
    const fade = digit.animate([
      { transform: transform(0, 0, 1), opacity: 1, filter: 'blur(0px)' },
      { transform: transform(0, -8, 1.06), opacity: 1, filter: 'blur(0px)', offset: 0.32 },
      { transform: transform(0, -22, 1.11), opacity: 0, filter: 'blur(10px)' },
    ], { duration: 760, easing: 'cubic-bezier(.25,.52,.38,1)', fill: 'forwards' });
    sfx.play('whoosh', { vol: 0.55 });
    fade.onfinish = () => {
      if (!digit.isConnected) return;
      to?.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.6)' }, { filter: 'brightness(1)' }],
        { duration: 480, easing: 'ease-out' });
      done();
    };
    return;
  }
  const charge = digit.animate([
    { transform: transform(0, 0, 1) },
    { transform: transform(0, -10, 1.12) },
  ], { duration: 220, easing: 'cubic-bezier(.2,.75,.22,1)', fill: 'forwards' });
  sfx.play('ignite', { vol: 0.6 });
  charge.onfinish = () => {
    if (!digit.isConnected) return;
    const frames = Array.from({ length: 31 }, (_, i) => {
      const t = i / 30;
      const p = t * t * (3 - 2 * t);
      const scale = 1.12 + ((r ? 0.14 : 0.64) - 1.12) * p;
      return { transform: transform(dx * p, dy * p - 10 * (1 - p) - 63 * Math.sin(Math.PI * p), scale), opacity: r ? 1 : 1 - p };
    });
    const flight = digit.animate(frames, { duration: 880, fill: 'forwards' });
    sfx.play('whoosh');
    flight.onfinish = () => {
      if (!digit.isConnected) return;
      to?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.35)', filter: 'brightness(1.6)' }, { transform: 'scale(1)', filter: 'brightness(1)' }], { duration: 400, easing: 'ease-out' });
      sfx.play('powerOn');
      done();
    };
  };
}

export function StreakFire() {
  const up = useObs(session.streakUp);
  const phase = useObs(session.phase);
  const ref = useRef<HTMLCanvasElement>(null);
  const since = useRef(0);
  const gone = useRef(false);
  const show = useObs(session.showUp);
  const making = useObs(session.makerOpen);
  const due = !!up && !show && !making && phase === 'result';
  // (the win's seen first, and the vote)
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!due) return setOn(false);
    const t = setTimeout(() => setOn(true), 1600);
    return () => clearTimeout(t);
  }, [due]);
  useEffect(() => {
    if (!on || !up || !ref.current) return;
    since.current = Date.now();
    gone.current = false;
    return burn(ref.current, up.from, up.to);
  }, [on]);
  const close = () => {
    // (not by the tap that was meant for something under it)
    if (Date.now() - since.current < RISE[1] * 1000 || gone.current) return;
    gone.current = true;
    if (ref.current) flyOut(ref.current, up?.to ?? 1, [...document.querySelectorAll('.week-row .on')].pop(), () => session.streakUp.set(null), true);
    else session.streakUp.set(null);
  };
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (['Escape', 'Enter', ' '].includes(e.key)) close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [on]);
  if (due && !on) return <Hold />;
  if (!on || !up) return null;
  return (
    <div class="streak-fire" role="dialog" aria-label={`${up.to} night streak`} onClick={close}>
      <canvas ref={ref} />
      <div class="streak-words" style={{ animationDelay: `${WORDS}s` }}>
        <b>{up.to === 1 ? 'Your streak begins' : `${up.to} nights held in a row`}</b>
        <span>Tap to go on</span>
      </div>
    </div>
  );
}
