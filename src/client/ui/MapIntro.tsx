// The introduction to a night's map: seen whole, from high up, with its name at the bottom left
// and the place's own weather blowing through. A tap skips it.

import { useEffect, useRef, useState } from 'preact/hooks';
import type { SceneName } from '@shared/types/day';
import { sfx } from '../core/audio';
import { session } from '../core/session';

/** All of it, and its fade at the end (ms). */
export const INTRO_MS = 5600;
const OUT_MS = 650;
/** When the title's first letter lands, and how long after it each of the rest (ms). */
const SLAM_AT = 850;
const SLAM_EVERY = 95;
const SLAM_MS = 240;

export const PLACE_NAME: Record<SceneName, string> = {
  meadow: 'Green Meadow',
  orchard: 'Amber Orchard',
  graveyard: 'Hollow Graveyard',
  canyon: 'Red Canyon',
  snow: 'White Snowfield',
  swamp: 'Drowned Swamp',
  blight: 'Black Blight',
};

interface Bit {
  x: number;
  y: number;
  v: number;
  r: number;
  k: number;
  c: string;
}

/** What a place's weather draws with: the corner's size, the time, and this frame's length (s). */
interface Air {
  g: CanvasRenderingContext2D;
  W: number;
  H: number;
  t: number;
  dt: number;
  bits: Bit[];
  /** The first frame (the air's already full). */
  first: boolean;
}

const TAU = Math.PI * 2;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const ease = (x: number) => 1 - (1 - x) ** 3;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const hash = (i: number) => Math.abs(Math.sin(i * 91.7) * 9973) % 1;

function fill(a: Air, n: number, make: () => Omit<Bit, 'k' | 'c'> & Partial<Bit>): void {
  while (a.bits.length < n) a.bits.push({ k: rnd(0, 6), c: '', ...make() });
}

function glow(g: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, alpha: number): void {
  if (alpha <= 0) return;
  const q = g.createRadialGradient(x, y, 0, x, y, r);
  q.addColorStop(0, `rgba(${rgb},${alpha})`);
  q.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = q;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

/** A bank of something along the bottom, highest at the left: its edge at x. */
function bank(a: Air, top: (x: number) => number, colour: string): void {
  const { g, W, H } = a;
  g.fillStyle = colour;
  g.beginPath();
  g.moveTo(0, H);
  for (let x = 0; x <= W + 6; x += 6) g.lineTo(x, top(x));
  g.lineTo(W, H);
  g.fill();
}

const WEATHER: Record<SceneName, (a: Air) => void> = {
  // sand streams by, a dune climbs, a tumbleweed bounces past
  canyon(a) {
    const { g, W, H, t, dt } = a;
    fill(a, Math.round(W / 2.2), () => ({ x: a.first ? rnd(-60, W) : -60 - rnd(0, 90), y: H - rnd(0, 200), v: rnd(190, 430), r: rnd(8, 34) }));
    for (const q of a.bits) {
      q.x += q.v * (0.75 + 0.5 * Math.sin(t * 1.7 + q.y * 0.02)) * dt;
      q.y += Math.sin(t * 5 + q.x * 0.03) * 0.35;
      g.strokeStyle = `rgba(255,221,160,${0.14 + 0.07 * q.k})`;
      g.lineWidth = 0.7 + q.k * 0.2;
      g.beginPath();
      g.moveTo(q.x, q.y);
      g.lineTo(q.x - q.r, q.y + 1.5);
      g.stroke();
      if (q.x > W + 40) Object.assign(q, { x: -40 - rnd(0, 60), y: H - rnd(0, 200) });
    }
    const up = seg(t, 0.8, 4.6) * 26;
    const top = (x: number) => H - 10 - (up * (0.55 + 0.45 * Math.sin(x * 0.021 + 0.6)) + 12) * Math.max(0.25, 1 - x / 420) - Math.sin(x * 0.07 + t * 1.6) * 2;
    bank(a, top, '#ffe2aa');
    bank(a, (x) => top(x) + 3, '#d89a58');
    g.save();
    g.translate(-40 + ((t * 95) % (Math.max(W, 420) + 170)), H - 56 - Math.abs(Math.sin(t * 4.2)) * 26);
    g.rotate(t * 6);
    g.strokeStyle = '#6b4322';
    g.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      g.beginPath();
      g.arc(Math.cos(i * 0.9) * 3, Math.sin(i * 0.9) * 3, 13 - i * 0.7, i, i + 4.6);
      g.stroke();
    }
    g.restore();
  },
  // a blizzard, and the snow drifting up
  snow(a) {
    const { g, W, H, t, dt } = a;
    fill(a, Math.round(W / 1.7), () => ({ x: rnd(-90, W), y: a.first ? rnd(H - 330, H) : H - rnd(250, 350), v: rnd(60, 170), r: rnd(0.8, 3.2) }));
    for (const q of a.bits) {
      q.x += (40 + q.k * 16) * (0.6 + 0.7 * Math.max(0, Math.sin(t * 0.9))) * dt;
      q.y += q.v * dt;
      g.fillStyle = `rgba(255,255,255,${(0.4 + q.k * 0.09) * clamp((q.y - (H - 340)) / 120)})`;
      g.beginPath();
      g.arc(q.x, q.y, q.r, 0, TAU);
      g.fill();
      if (q.y > H + 6 || q.x > W + 30) Object.assign(q, { x: rnd(-120, W - 40), y: H - rnd(260, 350) });
    }
    const up = seg(t, 0.6, 4.8) * 22;
    const top = (x: number) => H - 8 - (up * (0.6 + 0.4 * Math.sin(x * 0.026 + 1)) + 9) * Math.max(0.3, 1 - x / 460);
    bank(a, top, '#ffffff');
    bank(a, (x) => top(x) + 5, '#dcecf6');
  },
  // fog rolling in, with pale lights in it
  graveyard(a) {
    const { g, W, H, t } = a;
    for (let i = 0; i < 9 + W / 160; i++) {
      const x = ((i * 97 + t * (14 + (i % 9) * 3)) % (W + 260)) - 130;
      const y = H - 8 - (i % 4) * 26;
      const r = 90 + (i % 3) * 28;
      g.save();
      g.translate(x, y);
      g.scale(1.7, 0.42);
      glow(g, 0, 0, r, '196,214,208', 0.24);
      g.restore();
    }
    for (let i = 0; i < 6; i++) {
      const k = (t * (0.09 + hash(i) * 0.08) + hash(i + 3)) % 1;
      const x = 20 + hash(i + 6) * Math.min(W, 420) + Math.sin(t * 1.1 + i * 2) * 22;
      const y = H - 30 - k * 150;
      const on = Math.sin(k * Math.PI);
      glow(g, x, y, 22, '160,255,220', 0.5 * on);
      g.fillStyle = `rgba(235,255,248,${0.8 * on})`;
      g.beginPath();
      g.arc(x, y, 1.8, 0, TAU);
      g.fill();
    }
  },
  // dark water along the bottom, ripples, bubbles and fireflies
  swamp(a) {
    const { g, W, H, t, dt } = a;
    bank(a, (x) => H - 26 - Math.sin(x * 0.05 + t * 2) * 2.2, 'rgba(96,140,104,0.8)');
    bank(a, (x) => H - 23 - Math.sin(x * 0.05 + t * 2) * 2.2, 'rgba(16,42,34,0.92)');
    for (let i = 0; i < W / 58; i++) {
      const k = (t * 0.5 + i * 0.21) % 1;
      g.strokeStyle = `rgba(190,230,170,${0.6 * (1 - k)})`;
      g.lineWidth = 1.6;
      g.beginPath();
      g.ellipse(28 + i * 56, H - 13, 4 + k * 32, 1.4 + k * 6, 0, 0, TAU);
      g.stroke();
    }
    fill(a, Math.round(W / 20), () => ({ x: rnd(0, W), y: H - rnd(0, 120), v: rnd(13, 34), r: rnd(1.4, 4) }));
    for (const q of a.bits) {
      q.y -= q.v * dt;
      g.strokeStyle = 'rgba(200,240,170,0.7)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(q.x + Math.sin(t * 2 + q.r * 5) * 4, q.y, q.r, 0, TAU);
      g.stroke();
      if (q.y < H - 130) Object.assign(q, { x: rnd(0, W), y: H });
    }
    for (let i = 0; i < 16; i++) {
      const x = hash(i) * Math.min(W, 520) + Math.sin(t * 0.8 + i * 2) * 30;
      const y = H - 30 - hash(i + 5) * 220 + Math.cos(t * 0.9 + i) * 16;
      glow(g, x, y, 9, '214,255,120', 0.25 + 0.75 * Math.max(0, Math.sin(t * 2.2 + i * 1.7)));
    }
  },
  // leaves gusting over, and piling up
  orchard(a) {
    const { g, W, H, t, dt } = a;
    const colours = ['#e0552b', '#f2a13a', '#c9382a', '#f7cf52', '#8a4a1c'];
    fill(a, Math.round(W / 7), () => ({ x: a.first ? rnd(-40, W) : -40 - rnd(0, 80), y: H - rnd(0, 300), v: rnd(50, 150), r: rnd(5, 9.5), c: colours[Math.floor(rnd(0, 5))] as string }));
    for (const q of a.bits) {
      q.x += q.v * (0.6 + 0.8 * Math.max(0, Math.sin(t * 1.3 + q.k))) * dt;
      q.y += (16 + Math.sin(t * 3 + q.k * 4) * 34) * dt;
      g.save();
      g.translate(q.x, q.y);
      g.rotate(q.k + t * (0.6 + q.k * 0.4));
      g.scale(1, 0.45 + 0.55 * Math.abs(Math.sin(t * 2.4 + q.k)));
      g.fillStyle = q.c;
      g.strokeStyle = 'rgba(50,16,4,0.7)';
      g.lineWidth = 1.3;
      g.beginPath();
      g.moveTo(-q.r, 0);
      g.quadraticCurveTo(0, -q.r * 0.9, q.r, 0);
      g.quadraticCurveTo(0, q.r * 0.9, -q.r, 0);
      g.fill();
      g.stroke();
      g.restore();
      if (q.x > W + 20 || q.y > H + 12) Object.assign(q, { x: -20 - rnd(0, 60), y: H - rnd(40, 310) });
    }
    for (let i = 0; i < 54; i++) {
      const d = Math.min(1, (t - 0.5 - hash(i) * 3.6) * 2);
      if (d <= 0) continue;
      const x = hash(i + 9) * Math.min(W, 480) * 1.05 - 6;
      g.save();
      g.globalAlpha = d;
      g.translate(x, H - 3 - hash(i + 2) * Math.max(6, 26 - x / 16) - (1 - d) * 22);
      g.rotate(i);
      g.fillStyle = colours[i % 5] as string;
      g.beginPath();
      g.ellipse(0, 0, 8, 4.4, 0, 0, TAU);
      g.fill();
      g.restore();
    }
  },
  // grass growing up in front, with flowers, seeds and butterflies
  meadow(a) {
    const { g, W, H, t, dt } = a;
    const span = Math.min(W, 460);
    g.lineCap = 'round';
    for (let i = 0; i < 92; i++) {
      const x = (i / 92) * (span + 10) - 4;
      const h = (14 + hash(i) * 28) * (1.2 - 0.85 * (x / span)) * ease(seg(t, 0.1 + hash(i) * 0.5, 1.1 + hash(i)));
      const b = Math.sin(t * 1.9 + x * 0.03) * 7 + Math.sin(t * 3.1 + i) * 2;
      g.strokeStyle = ['#2f6a22', '#3f8a2c', '#57a83a'][i % 3] as string;
      g.lineWidth = 3.2;
      g.beginPath();
      g.moveTo(x, H + 2);
      g.quadraticCurveTo(x + b * 0.3, H - h * 0.6, x + b, H - h);
      g.stroke();
      if (i % 13 !== 4) continue;
      g.fillStyle = ['#ffffff', '#ffd34d', '#ff9ecb'][i % 3] as string;
      for (let k = 0; k < 5; k++) {
        g.beginPath();
        g.arc(x + b + Math.cos(k * 1.257) * 3.6, H - h + Math.sin(k * 1.257) * 3.6, 2.7, 0, TAU);
        g.fill();
      }
      g.fillStyle = '#f2a13a';
      g.beginPath();
      g.arc(x + b, H - h, 2.2, 0, TAU);
      g.fill();
    }
    fill(a, Math.round(W / 15), () => ({ x: a.first ? rnd(-20, W) : -20, y: H - rnd(20, 260), v: rnd(22, 60), r: 5 }));
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 1;
    for (const q of a.bits) {
      q.x += q.v * dt;
      q.y += Math.sin(t * 1.6 + q.k) * 0.5;
      g.beginPath();
      for (let i = 0; i < 5; i++) {
        const s = -1.2 + i * 0.6;
        g.moveTo(q.x, q.y);
        g.lineTo(q.x + Math.sin(s) * 5, q.y - Math.cos(s) * 5);
      }
      g.moveTo(q.x, q.y);
      g.lineTo(q.x - 1, q.y + 6);
      g.stroke();
      if (q.x > W + 12) Object.assign(q, { x: -14, y: H - rnd(20, 260) });
    }
    for (let i = 0; i < 3; i++) {
      const x = ((t * (26 + i * 9) + i * 130) % (span + 80)) - 40;
      const y = H - 130 - i * 46 + Math.sin(t * 2 + i * 2) * 22;
      g.fillStyle = ['#ffd34d', '#ff8a5c', '#8fd0ff'][i] as string;
      for (const m of [-1, 1]) {
        g.save();
        g.translate(x, y);
        g.scale(m * Math.abs(Math.sin(t * 9 + i)), 1);
        g.beginPath();
        g.ellipse(6, -3, 6, 4.6, -0.5, 0, TAU);
        g.ellipse(5, 4, 4.4, 3.4, 0.4, 0, TAU);
        g.fill();
        g.restore();
      }
    }
  },
  // crystals growing up in front, and spores
  blight(a) {
    const { g, W, H, t, dt } = a;
    for (let i = 0; i < 12; i++) {
      const x = 4 + i * 19 - (i % 2) * 6;
      const h = (24 + hash(i) * 44) * (1.15 - (0.8 * i) / 12) * ease(seg(t, 0.3 + i * 0.1, 1.3 + i * 0.1));
      const w = 8 + hash(i + 3) * 8;
      const l = (hash(i + 6) - 0.5) * 18;
      const p = 0.6 + 0.4 * Math.sin(t * 2.6 + i);
      g.fillStyle = i % 2 ? '#7a3fd6' : '#4fd6c8';
      g.strokeStyle = '#1c0b30';
      g.lineWidth = 2.4;
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(x - w, H + 3);
      g.lineTo(x - w * 0.8 + l * 0.6, H - h * 0.75);
      g.lineTo(x + l, H - h);
      g.lineTo(x + w * 0.8 + l * 0.5, H - h * 0.68);
      g.lineTo(x + w, H + 3);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = `rgba(255,255,255,${0.4 * p})`;
      g.beginPath();
      g.moveTo(x - w * 0.3, H);
      g.lineTo(x - w * 0.5 + l * 0.6, H - h * 0.72);
      g.lineTo(x + l * 0.9, H - h * 0.94);
      g.lineTo(x + w * 0.1, H);
      g.fill();
      g.globalCompositeOperation = 'lighter';
      glow(g, x + l, H - h, 26, i % 2 ? '190,110,255' : '120,255,235', 0.5 * p);
      g.globalCompositeOperation = 'source-over';
    }
    fill(a, Math.round(W / 7), () => ({ x: rnd(-10, W), y: a.first ? H - rnd(0, 260) : H + 6, v: rnd(16, 48), r: rnd(1, 3), c: Math.random() < 0.5 ? '214,140,255' : '140,255,236' }));
    for (const q of a.bits) {
      q.y -= q.v * dt;
      q.x += Math.sin(t * 1.4 + q.k) * 0.55;
      g.fillStyle = `rgba(${q.c},${clamp((q.y - (H - 270)) / 90) * (0.5 + 0.5 * Math.sin(t * 4 + q.k))})`;
      g.beginPath();
      g.arc(q.x, q.y, q.r, 0, TAU);
      g.fill();
      if (q.y < H - 270) Object.assign(q, { x: rnd(-10, W), y: H + 6 });
    }
  },
};

/** Draws a place's weather over the corner, and how to stop. */
function blow(el: HTMLCanvasElement, scene: SceneName): () => void {
  const g = el.getContext('2d') as CanvasRenderingContext2D;
  const a: Air = { g, W: 0, H: 0, t: 0, dt: 0, bits: [], first: true };
  const fit = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    el.width = el.clientWidth * dpr;
    el.height = el.clientHeight * dpr;
    // (drawn for a phone, and a bit bigger on anything bigger)
    const k = Math.max(1, Math.min(1.7, el.clientHeight / 620));
    a.W = el.clientWidth / k;
    a.H = el.clientHeight / k;
    g.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
  };
  fit();
  window.addEventListener('resize', fit);
  let last = 0;
  let frame = 0;
  const step = (now: number) => {
    a.dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    a.t += a.dt;
    g.clearRect(0, 0, a.W, a.H);
    WEATHER[scene](a);
    a.first = false;
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', fit);
  };
}

/** When the zombies start being counted, and how long it takes (ms). */
const COUNT_AT = 2450;
const COUNT_MS = 750;

export function MapIntro() {
  const ref = useRef<HTMLCanvasElement>(null);
  const { day } = session;
  const scene = day.scene ?? 'meadow';
  useEffect(() => (ref.current ? blow(ref.current, scene) : undefined), []);
  // (a thud for each letter, and the whole title jolts)
  const words = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const thuds = [...day.mutationName].flatMap((c, i) =>
      c === ' '
        ? []
        : [
            setTimeout(() => {
              sfx.play('punch', { pitch: 0.85 + i * 0.02, vol: 0.7 });
              words.current?.animate([{ transform: 'translate(0, 0)' }, { transform: `translate(${i % 2 ? 4 : -4}px, 3px)` }, { transform: 'translate(0, 0)' }], { duration: 110 });
            }, SLAM_AT + i * SLAM_EVERY + SLAM_MS),
          ],
    );
    return () => thuds.forEach(clearTimeout);
  }, []);
  const zombies = day.spawns.zombies.reduce((n, g) => n + g.count, 0);
  // (they're counted up as the line comes in)
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let frame = 0;
    const from = performance.now() + COUNT_AT;
    const tick = (now: number) => {
      const k = Math.max(0, Math.min(1, (now - from) / COUNT_MS));
      setShown(Math.round(zombies * (1 - (1 - k) ** 2)));
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [zombies]);
  return (
    <div class={`map-intro at-${scene}`} role="button" tabIndex={0} aria-label="Skip" style={{ animationDelay: `${INTRO_MS - OUT_MS}ms`, animationDuration: `${OUT_MS}ms` }} onClick={() => session.actions.skipOpening()}>
      <div class="map-intro-words" ref={words}>
        <span>
          <i>{PLACE_NAME[scene]}</i>
        </span>
        <b aria-label={day.mutationName}>
          {day.mutationName.split(' ').map((word, w, all) => {
            const from = all.slice(0, w).reduce((k, q) => k + q.length + 1, 0);
            return (
              <u key={w}>
                {[...word].map((c, i) => (
                  <i key={i} style={{ animationDelay: `${SLAM_AT + (from + i) * SLAM_EVERY}ms` }}>
                    {c}
                  </i>
                ))}
              </u>
            );
          })}
        </b>
        <em>
          <i>{session.practice.value ? 'Tutorial' : session.watching.value?.id === 'boss' ? 'Weekly boss' : `Night ${session.night}`}</i>
          <i>
            <s>{session.practice.value ? zombies : shown}</s> zombies
          </i>
        </em>
      </div>
      <canvas ref={ref} />
    </div>
  );
}
