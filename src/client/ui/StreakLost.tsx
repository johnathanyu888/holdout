// A streak that's gone (a night was missed): frost creeps up the burning number, it freezes, goes
// quiet, cracks and shatters. Shown once, before the next night's draft.

import { useEffect, useRef, useState } from 'preact/hooks';
import { sfx } from '../core/audio';
import { useObs } from '../core/observable';
import { session } from '../core/session';
import { fireOf } from './StreakFire';

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const hash = (i: number) => Math.abs(Math.sin(i * 91.7) * 9973) % 1;
/** When (s) the cracks begin, and when it shatters. */
const CRACK = 2.4;
const SHATTER = 2.95;

interface Flame {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  l: number;
  d: number;
}
interface Shard {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
  s: number;
}

function freeze(el: HTMLCanvasElement, n: number): () => void {
  const g = el.getContext('2d') as CanvasRenderingContext2D;
  const [hot, mid, cool] = fireOf(n);
  let w = 0;
  let h = 0;
  let size = 0;
  let spots: [number, number][] = [];
  let flames: Flame[] = [];
  let shards: Shard[] = [];
  const cy = () => h * 0.4;
  const num = (ctx: CanvasRenderingContext2D, fill: string | CanvasGradient, edge: string) => {
    ctx.font = `900 ${size}px system-ui, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 10;
    ctx.strokeStyle = edge;
    ctx.strokeText(String(n), w / 2, cy());
    ctx.fillStyle = fill;
    ctx.fillText(String(n), w / 2, cy());
  };
  const shade = (top: string, bottom: string) => {
    const q = g.createLinearGradient(0, cy() - size * 0.45, 0, cy() + size * 0.45);
    q.addColorStop(0, top);
    q.addColorStop(1, bottom);
    return q;
  };
  const fit = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    w = el.clientWidth;
    h = el.clientHeight;
    el.width = w * dpr;
    el.height = h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    size = Math.min(h * 0.46, (w * 1.15) / Math.max(1.6, String(n).length * 0.78));
    const c = document.createElement('canvas');
    c.width = Math.max(1, w);
    c.height = Math.max(1, h);
    const k = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    num(k, '#fff', '#000');
    const d = k.getImageData(0, 0, c.width, c.height).data;
    spots = [];
    for (let y = 0; y < c.height; y += 5) for (let x = 0; x < c.width; x += 5) if ((d[(y * c.width + x) * 4] as number) > 200) spots.push([x, y]);
  };
  fit();
  window.addEventListener('resize', fit);

  let t = 0;
  let last = 0;
  let frame = 0;
  const heard = new Set<string>();
  const once = (k: string, at: number, play: () => void) => {
    if (t < at || heard.has(k)) return;
    heard.add(k);
    play();
  };
  const step = (now: number) => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    t += dt;
    const ice = seg(t, 0.7, 2.1);
    once('ice', 0.7, () => sfx.play('freeze'));
    once('crack', CRACK, () => sfx.play('circuitBreak'));
    once('gone', SHATTER, () => sfx.play('rockBreak'));
    g.clearRect(0, 0, w, h);
    // the light it gives, going from fire to ice to none
    const light = t < SHATTER ? 1 : 1 - seg(t, SHATTER, SHATTER + 0.6);
    for (const [c, a] of [[mid, (1 - ice) * light], ['#7fc4e8', ice * 0.5 * light]] as const) {
      if (a <= 0) continue;
      g.globalAlpha = a * 0.5;
      const q = g.createRadialGradient(w / 2, cy(), 0, w / 2, cy(), Math.max(w, h) * 0.5);
      q.addColorStop(0, `${c}99`);
      q.addColorStop(1, `${c}00`);
      g.fillStyle = q;
      g.fillRect(0, 0, w, h);
      g.globalAlpha = 1;
    }
    if (t < SHATTER) {
      const edge = cy() + size * 0.55 - ice * size * 1.15;
      g.save();
      g.beginPath();
      g.rect(0, 0, w, edge);
      g.clip();
      num(g, shade(mid, hot), cool);
      g.restore();
      g.save();
      g.beginPath();
      g.rect(0, edge, w, h);
      g.clip();
      num(g, shade('#f2fbff', '#7fc4e8'), '#1c3a50');
      g.fillStyle = 'rgba(255,255,255,0.75)';
      spots.forEach(([x, y], i) => {
        if (i % 29 || y < edge) return;
        g.beginPath();
        g.moveTo(x - 3, y);
        g.lineTo(x, y - 7 - hash(i) * 13);
        g.lineTo(x + 3, y);
        g.fill();
      });
      g.restore();
      // what's still burning, above the frost
      for (let i = 0; i < 6; i++) {
        const p = spots[Math.floor(Math.random() * spots.length)];
        if (p && p[1] < edge) flames.push({ x: p[0], y: p[1], vx: rnd(-12, 12), vy: rnd(-55, -115), r: rnd(0.6, 1.1) * size * 0.07, l: 1, d: rnd(1.3, 2.3) });
      }
      const c = seg(t, CRACK, SHATTER);
      if (c > 0) {
        g.strokeStyle = 'rgba(20,50,74,0.9)';
        g.lineWidth = 2.6;
        for (let i = 0; i < 7; i++) {
          const a = i * 0.9 + 0.3;
          let x = w / 2;
          let y = cy();
          g.beginPath();
          g.moveTo(x, y);
          for (let k = 0; k < 4 * c; k++) {
            const turn = a + hash(i * 4 + k) - 0.5;
            x += Math.cos(turn) * size * 0.15;
            y += Math.sin(turn) * size * 0.15;
            g.lineTo(x, y);
          }
          g.stroke();
        }
      }
    } else {
      if (!shards.length) shards = spots.filter((_, i) => i % 3 === 0).map(([x, y]) => ({ x, y, vx: (x - w / 2) * rnd(1.2, 3.6), vy: (y - cy()) * 1.6 + rnd(-230, 0), r: rnd(0.03, 0.065) * size, a: rnd(0, 6), s: rnd(-10, 10) }));
      const floor = Math.min(cy() + size * 0.95, h * 0.7);
      const fade = 1 - seg(t, 4.6, 5.8);
      for (const q of shards) {
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        q.vy += 780 * dt;
        q.a += q.s * dt;
        if (q.y > floor) {
          q.y = floor;
          q.vy *= -0.28;
          q.vx *= 0.7;
          q.s *= 0.5;
        }
        g.save();
        g.translate(q.x, q.y);
        g.rotate(q.a);
        g.globalAlpha = fade;
        g.fillStyle = '#b9e2f6';
        g.strokeStyle = '#2a5672';
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(-q.r * 0.6, -q.r * 0.4);
        g.lineTo(q.r * 0.6, -q.r * 0.2);
        g.lineTo(0, q.r * 0.7);
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
      }
      const flash = 1 - seg(t, SHATTER, SHATTER + 0.22);
      if (flash > 0) {
        g.fillStyle = `rgba(255,255,255,${0.55 * flash})`;
        g.fillRect(0, 0, w, h);
      }
    }
    g.globalCompositeOperation = 'lighter';
    for (const q of flames) {
      q.l -= q.d * dt;
      if (q.l <= 0) continue;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      const r = q.r * (0.35 + q.l * 0.9);
      const k = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, r);
      k.addColorStop(0, `${q.l > 0.7 ? hot : mid}bb`);
      k.addColorStop(1, `${cool}00`);
      g.globalAlpha = Math.min(0.6, q.l);
      g.fillStyle = k;
      g.beginPath();
      g.arc(q.x, q.y, r, 0, Math.PI * 2);
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    flames = flames.filter((q) => q.l > 0).slice(-260);
    frame = requestAnimationFrame(step);
  };
  // (asked for less motion: just the cold number)
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) num(g, '#7fc4e8', '#1c3a50');
  else frame = requestAnimationFrame(step);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', fit);
  };
}

export function StreakLost() {
  const me = useObs(session.me);
  const phase = useObs(session.phase);
  const ref = useRef<HTMLCanvasElement>(null);
  const [n, setN] = useState(0);
  const best = useObs(session.bestUp);
  const due = !best && phase === 'briefing' && session.mode === 'demo' && !session.trial ? (me?.lost ?? 0) : 0;
  useEffect(() => {
    if (due && !n) setN(due);
  }, [due]);
  useEffect(() => {
    if (!n || !ref.current) return;
    const since = Date.now();
    const stop = freeze(ref.current, n);
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (Date.now() - since > 900 && ['Escape', 'Enter', ' '].includes(e.key)) close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      stop();
      window.removeEventListener('keydown', onKey, true);
    };
  }, [n]);
  const close = () => {
    setN(0);
    void session.api.mourned();
    const cur = session.me.value;
    if (cur) session.me.set({ ...cur, lost: 0 });
  };
  if (!n) return null;
  return (
    <div class="streak-fire" role="dialog" aria-label="Streak lost" onClick={close}>
      <canvas ref={ref} />
      <div class="streak-words" style={{ animationDelay: '3.4s' }}>
        <b>Your {n} night streak is over</b>
        <i>Win tonight to light a new one</i>
        <span>Tap to go on</span>
      </div>
    </div>
  );
}
