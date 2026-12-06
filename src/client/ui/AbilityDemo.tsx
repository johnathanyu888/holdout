// The briefing's preview: a little yard where tonight's zombies show what they do, slowly,
// one kind after another: the brute smashing a saw still, the phantom blinking past one,
// the gnawer biting through a wire... Each is a short scripted scene, drawn on a canvas
// with the game's own pictures, and its name and how many come say so in the corner.

import { useEffect, useRef } from 'preact/hooks';
import { zombieDef } from '@shared/sim/core/registry';
import { session } from '../core/session';
import { icon } from './icons';

/** How long one kind's scene runs (s). */
const SCENE = 6.5;

type Ctx = CanvasRenderingContext2D;
interface Stage {
  g: Ctx;
  /** Scene time, 0 to SCENE, and the clock (for wobble). */
  t: number;
  now: number;
  /** Width in scene units (the height is always 100), and the middle. */
  w: number;
  cx: number;
  img(name: string): HTMLImageElement;
  /** One of several lanes. */
  shared?: boolean;
}

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
/** 0 to 1 as t goes from a to b. */
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const ease = (k: number) => k * k * (3 - 2 * k);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

function sprite(s: Stage, name: string, x: number, y: number, size: number, o: { rot?: number; alpha?: number; sx?: number; sy?: number } = {}): void {
  const im = s.img(name);
  if (!im.complete || !im.naturalWidth) return;
  const { g } = s;
  g.save();
  g.globalAlpha *= o.alpha ?? 1;
  g.translate(x, y);
  g.rotate(o.rot ?? 0);
  g.scale(o.sx ?? 1, o.sy ?? 1);
  g.drawImage(im, -size / 2, -size / 2, size, size);
  g.restore();
}

const WALK = 22;
/** One tile, in scene units: the house, a lever, a stretch of wire and a saw each take one. */
const T = 22;

/** A zombie facing `dir` (1 right, -1 left), with a walking sway unless `still`. */
function zombie(s: Stage, type: string, x: number, y: number, dir: number, o: { still?: boolean; hp?: number; sx?: number; sy?: number; alpha?: number; size?: number; rage?: boolean; shake?: number; face?: number } = {}): void {
  const size = (o.size ?? 1) * WALK * (type === 'brute' ? 1.35 : type === 'bloater' ? 1.2 : type === 'crawler' ? 0.7 : 1);
  const sway = o.still ? 0 : Math.sin(s.now * 7 + x * 0.1) * 0.08;
  const jx = (o.shake ?? 0) * Math.sin(s.now * 61);
  const { g } = s;
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.beginPath();
  g.ellipse(x + 1, y + size * 0.3, size * 0.36, size * 0.2, 0, 0, 7);
  g.fill();
  if (o.rage) {
    g.fillStyle = 'rgba(255,74,61,0.35)';
    g.beginPath();
    g.arc(x, y, size * 0.62, 0, 7);
    g.fill();
  }
  sprite(s, type, x + jx, y, size, { rot: (o.face ?? (dir < 0 ? Math.PI : 0)) + sway, alpha: o.alpha, sx: o.sx, sy: (o.sy ?? 1) * (dir < 0 ? -1 : 1) });
  if (o.hp !== undefined) bar(s, x, y - size * 0.72, o.hp);
}

function bar(s: Stage, x: number, y: number, f: number): void {
  const { g } = s;
  g.fillStyle = '#1e2328';
  g.fillRect(x - 9, y - 1.8, 18, 3.6);
  g.fillStyle = f > 0.6 ? '#7fd66b' : f > 0.3 ? '#ffc46b' : '#ff5a4f';
  g.fillRect(x - 8, y - 1, 16 * clamp(f), 2);
}

function ring(s: Stage, x: number, y: number, r: number, colour: string, alpha: number, fill = 0): void {
  if (alpha <= 0 || r <= 0) return;
  const { g } = s;
  g.save();
  g.globalAlpha *= alpha;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  if (fill) {
    g.fillStyle = colour;
    g.globalAlpha *= fill;
    g.fill();
    g.globalAlpha /= fill;
  }
  g.strokeStyle = colour;
  g.lineWidth = 2;
  g.stroke();
  g.restore();
}

function line(s: Stage, x1: number, y1: number, x2: number, y2: number, colour: string, w: number, alpha = 1): void {
  const { g } = s;
  g.save();
  g.globalAlpha *= alpha;
  g.strokeStyle = colour;
  g.lineWidth = w;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
  g.restore();
}

/** Puffs flying out from (x, y): k 0 to 1. */
function burst(s: Stage, x: number, y: number, k: number, colour: string, reach: number, n = 10, r = 3): void {
  if (k <= 0 || k >= 1) return;
  const { g } = s;
  g.save();
  g.globalAlpha *= 1 - k;
  g.fillStyle = colour;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + i * 0.4;
    const d = reach * (1 - (1 - k) ** 2) * (0.6 + 0.4 * ((i * 7) % 5) / 5);
    g.beginPath();
    g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * (1 - k * 0.6), 0, 7);
    g.fill();
  }
  g.restore();
}

function shout(s: Stage, text: string, x: number, y: number, k: number, colour: string): void {
  if (k <= 0 || k >= 1) return;
  const { g } = s;
  g.save();
  g.globalAlpha *= k < 0.75 ? 1 : (1 - k) / 0.25;
  g.translate(clamp(x, 30, s.w - 30), Math.max(31, y) - 4 * k); // (clear of the tags along the top)
  const z = k < 0.15 ? 0.5 + (k / 0.15) * 0.6 : 1.1;
  g.scale(z, z);
  g.font = '900 9px system-ui, -apple-system, Segoe UI, sans-serif';
  g.textAlign = 'center';
  g.lineJoin = 'round';
  g.lineWidth = 3;
  g.strokeStyle = '#1e2328';
  g.strokeText(text, 0, 0);
  g.fillStyle = colour;
  g.fillText(text, 0, 0);
  g.restore();
}

function saw(s: Stage, x: number, y: number, on: boolean, dim = 0): void {
  sprite(s, 'saw_blade', x, y, T, { rot: on ? s.now * 9 : 0.4, alpha: 1 - dim });
}

/** A lever on the tile beside the house, then a wire along the tiles to the saw at x2 (copper; live, the game's cyan glow and its pulses running out from the lever). */
function wire(s: Stage, _x1: number, x2: number, y: number, live: boolean, gap?: [number, number]): void {
  const lx = s.cx + T;
  const from = lx + T / 2;
  const to = x2 - T / 2;
  const runs = gap ? [[from, gap[0]], [gap[1], to]] : [[from, to]];
  for (const [a, b] of runs as [number, number][]) {
    if (b <= a) continue;
    line(s, a, y, b, y, '#25282c', 5);
    line(s, a, y, b, y, '#d9823b', 2.6);
    if (!live) continue;
    line(s, a, y, b, y, '#3fd8ff', 5.6, 0.16);
    line(s, a, y, b, y, '#d8fbff', 2, 0.35);
    const step = 2;
    for (let x = a; x < b; x += step) {
      const d = (x - from) / T;
      const wave = 0.5 + 0.5 * Math.sin(Math.PI * 2 * (s.now * 1.4 - d * 0.55));
      const k = wave ** 6;
      if (k < 0.03) continue;
      line(s, x, y, Math.min(b, x + step), y, '#3fd8ff', 3.6, 0.18 * k);
      line(s, x, y, Math.min(b, x + step), y, '#d8fbff', 1.4, 0.85 * k);
    }
  }
  sprite(s, 'latch', lx, y, T);
}

/** The lawn's tiles, faintly, in rows round the house's (the same grid the game's on). */
function grid(s: Stage): void {
  const { g } = s;
  g.save();
  g.strokeStyle = 'rgba(255,255,255,0.09)';
  g.lineWidth = 1;
  // (several lanes at once: only each lane's own row, so the grids don't cross)
  const rows = s.shared ? 0.5 : 1.5;
  const top = 50 - T * rows;
  const bottom = 50 + T * rows;
  for (let x = s.cx - T / 2 - Math.ceil(s.cx / T) * T; x <= s.w; x += T) {
    g.beginPath();
    g.moveTo(x, top);
    g.lineTo(x, bottom);
    g.stroke();
  }
  for (let y = top; y <= bottom + 0.1; y += T) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(s.w, y);
    g.stroke();
  }
  g.restore();
}

/** Slow walkers on the left, so it's never one alone. */
function walkers(s: Stage): void {
  for (let i = 0; i < 2; i++) zombie(s, 'shambler', lerp(-12 - i * 20, s.cx - 34 - i * 16, clamp(s.t / SCENE)), i ? 34 : 70, 1, {});
}

const house = (s: Stage, shake = 0) => sprite(s, 'home', s.cx + Math.sin(s.now * 40) * shake, 50, T);
/** Where a trap stands: on a tile toward the right, at least three tiles from the house (lever, wire, saw). */
const far = (s: Stage, from: number) => s.cx + T * Math.max(3, Math.round((s.w - from - s.cx) / T));

/** One scene a kind: what's drawn at time t, and the words under its name. */
const SCENES: Record<string, (s: Stage) => void> = {
  shambler(s) {
    house(s);
    const from: [number, number, number][] = [
      [-1, 40, 0], [-1, 58, 0.5], [1, 36, 0.9], [1, 54, 1.2], [1, 66, 1.7], [-1, 72, 2.1], [-1, 28, 2.4],
    ];
    for (const [side, y, d] of from) {
      const k = clamp((s.t - d * 0.5) / 5.6);
      zombie(s, 'shambler', side < 0 ? lerp(-14 - d * 8, s.cx - 24, k) : lerp(s.w + 14 + d * 8, s.cx + 24, k), lerp(y, 50 + (y - 50) * 0.5, k), -side);
    }
  },
  sprinter(s) {
    house(s);
    walkers(s);
    // walks in, digs in (trembling), then bolts right at the house
    const stop = s.w - 46;
    const t = s.t;
    const dig = t > 2 && t < 3.3;
    const run = seg(t, 3.3, 4.1);
    const x = t < 2 ? lerp(s.w + 14, stop, seg(t, 0, 2)) : lerp(stop, s.cx + 26, ease(run));
    if (dig) {
      burst(s, stop + 8, 56, ((t - 2) * 1.6) % 1, '#cdbb9a', 12, 6, 2.4);
      const k = seg(t, 2, 3.3);
      s.g.fillStyle = '#ff5a4f';
      s.g.beginPath();
      s.g.moveTo(stop + 14, 34);
      s.g.arc(stop + 14, 34, 4.6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k);
      s.g.fill();
    }
    if (run > 0 && run < 1) for (const o of [-6, 0, 6]) line(s, x + 14, 50 + o, x + 40, 50 + o, '#ffe0b0', 2, 0.85);
    burst(s, stop, 54, seg(t, 3.3, 4), '#cdbb9a', 22);
    zombie(s, 'sprinter', x, 50, -1, { still: dig, shake: dig ? 1.2 : 0, sx: dig ? 0.82 : run > 0 && run < 1 ? 1.25 : 1, sy: dig ? 1.14 : run > 0 && run < 1 ? 0.85 : 1 });
    shout(s, 'BOLT!', stop - 10, 32, seg(t, 3.3, 4.6), '#ff8a5a');
  },
  screamer(s) {
    house(s);
    const t = s.t;
    const x = lerp(s.w + 14, s.w - 48, seg(t, 0, 2));
    const yell = t > 2 && t < 3.6;
    for (let i = 0; i < 3; i++) ring(s, x, 50, 44 * seg(t, 2.1 + i * 0.4, 3.1 + i * 0.4), '#d9c2ff', 1 - seg(t, 2.1 + i * 0.4, 3.1 + i * 0.4), 0.15);
    const charge = ease(seg(t, 3.1, 4.6));
    for (const [y, d] of [[32, 0], [70, 0.2]] as const) {
      const sx = lerp(s.w + 10, s.w - 30, seg(t, d, 2.6));
      zombie(s, 'shambler', lerp(sx, s.cx + 24, charge), lerp(y, y > 50 ? 58 : 42, charge), -1, { rage: t > 2.8, sx: charge > 0 && charge < 1 ? 1.15 : 1 });
    }
    zombie(s, 'screamer', x, 50, -1, { still: yell, shake: yell ? 1 : 0, sx: yell ? 1.18 : 1, sy: yell ? 1.18 : 1 });
    shout(s, 'SCREAM!', x - 6, 31, seg(t, 2.1, 3.6), '#ff7ab0');
    if (t > 3) shout(s, 'CHARGE', lerp(s.w - 30, s.cx + 30, charge), 24, seg(t, 3.1, 4.5), '#ff8a5a');
  },
  mender(s) {
    house(s);
    const t = s.t;
    const x = lerp(s.w + 14, s.w - 56, seg(t, 0, 2.2));
    const heals = [2.6, 4.2].map((a) => seg(t, a, a + 0.9));
    ring(s, x, 50, 36, '#7fe6a0', 0.55, 0.2);
    const hp = 0.25 + 0.36 * ease(heals[0] as number) + 0.36 * ease(heals[1] as number);
    for (const [ox, y] of [[-22, 32], [-18, 70], [22, 62]] as const) {
      for (const k of heals) {
        if (k > 0 && k < 1) {
          line(s, x, 50, x + ox, y, '#c8ffd8', 2.4, 1 - k);
          shout(s, '+24', x + ox, y - 12, k, '#7fe6a0');
        }
      }
      zombie(s, 'shambler', x + ox, y, -1, { hp, still: t > 2.2 && t < 5.2 });
    }
    for (const k of heals) ring(s, x, 50, 36 * k, '#7fe6a0', 1 - k);
    zombie(s, 'mender', x, 50, -1, { still: t > 2.2 });
  },
  brute(s) {
    house(s);
    const t = s.t;
    const sx = far(s, 62);
    const x = lerp(s.w + 18, sx + 24, seg(t, 0, 2.2));
    const up = seg(t, 2.4, 3.2);
    const hit = t >= 3.2;
    const jam = hit && t < 6.2;
    wire(s, s.cx + 14, sx, 50, !jam);
    saw(s, sx, 50, !jam, jam ? 0.45 : 0);
    sprite(s, 'wall_stone_ew_a', sx, 50 - T, T);
    if (hit) {
      // the wall cracks
      line(s, sx - 6, 15, sx + 1, 22, '#1e1610', 1.6);
      line(s, sx + 1, 22, sx - 4, 30, '#1e1610', 1.6);
      line(s, sx + 1, 22, sx + 6, 27, '#1e1610', 1.6);
    }
    if (jam)
      for (let i = 0; i < 3; i++) {
        const a = s.now * 5 + (i * Math.PI * 2) / 3;
        s.g.fillStyle = '#ffd34d';
        s.g.beginPath();
        s.g.arc(sx + Math.cos(a) * 11, 40 + Math.sin(a) * 4, 2.2, 0, 7);
        s.g.fill();
      }
    ring(s, x, 50, 44 * ease(seg(t, 3.2, 3.6)), '#ffd9a0', 1 - seg(t, 3.5, 4), 0.2);
    burst(s, x, 54, seg(t, 3.2, 3.9), '#b8ada0', 40, 14, 4);
    const z = 1 + 0.22 * up * (hit ? 1 - seg(t, 3.2, 3.35) : 1);
    zombie(s, 'brute', x, 50 - (hit ? 0 : 5 * up), -1, { still: t > 2.2, sx: z, sy: z, shake: up > 0 && !hit ? 0.9 : 0 });
    shout(s, 'SMASH!', x - 4, 24, seg(t, 3.2, 4.6), '#ffa04f');
    if (jam) shout(s, 'STOPPED', sx, 72, seg(t, 3.5, 6.1), '#ffd34d');
  },
  phantom(s) {
    house(s);
    const t = s.t;
    const sx = far(s, 58);
    wire(s, s.cx + 14, sx, 50, true);
    saw(s, sx, 50, true);
    // it stops just short of the saw and blinks to a clear spot past it (never onto it, on any width)
    const a = sx + 30;
    const b = sx - 34;
    const gone = t > 3 && t < 3.4;
    const x = t < 2.6 ? lerp(s.w + 14, a, seg(t, 0, 2.6)) : t < 3.2 ? a : lerp(b, Math.min(b - 8, s.cx + 26), seg(t, 4, 6.3));
    const k = seg(t, 3, 3.7);
    if (k > 0 && k < 1) {
      line(s, a, 50, b, 50, '#8e6be0', 9, 0.5 * (1 - k));
      line(s, a, 50, b, 50, '#eee6ff', 3, 1 - k);
    }
    burst(s, a, 50, seg(t, 3, 3.6), '#8e6be0', 22);
    burst(s, b, 50, seg(t, 3.2, 3.9), '#c9b0ff', 24);
    ring(s, b, 50, 20 * seg(t, 3.2, 3.8), '#c9b0ff', 1 - seg(t, 3.2, 3.8));
    zombie(s, 'phantom', x, 50, -1, { alpha: gone ? 0.15 : 0.9, still: t > 2.6 && t < 4, shake: t > 2.5 && t < 3 ? 0.8 : 0 });
    shout(s, 'BLINK!', b, 30, seg(t, 3.2, 4.6), '#c9b0ff');
    walkers(s);
  },
  bloater(s) {
    house(s);
    const t = s.t;
    const sx = far(s, 58);
    const x = lerp(s.w + 16, sx, seg(t, 0, 2.2));
    const hurt = seg(t, 2, 3.4);
    const dead = t >= 3.4;
    const eat = dead ? seg(t, 3.4, 6) : 0;
    const broken = t > 5.4;
    wire(s, s.cx + 14, sx, 50, !broken, broken ? [sx - 18, sx - 8] : undefined);
    saw(s, sx, 50, !broken, eat * 0.55);
    if (dead) {
      const r = 26 * ease(seg(t, 3.4, 3.7));
      s.g.fillStyle = 'rgba(159,184,58,0.55)';
      s.g.beginPath();
      s.g.arc(sx, 50, r, 0, 7);
      s.g.fill();
      ring(s, sx, 50, r, '#d4e85a', 0.9);
      for (let i = 0; i < 6; i++) {
        const k = (s.now * 0.9 + i / 6) % 1;
        ring(s, sx + Math.cos(i * 2.1) * 15, 50 + Math.sin(i * 2.6) * 13, 1 + 3 * k, '#eef7a0', 1 - k);
      }
      for (const a of [3.7, 4.4, 5.1]) shout(s, '-6%', sx, 38, seg(t, a, a + 0.8), '#d4e85a');
      // two crawlers scuttle out
      for (const o of [-1, 1]) zombie(s, 'crawler', lerp(sx - 6, s.cx + 24, seg(t, 3.7, 5.8)), 50 + o * lerp(6, 12, seg(t, 3.7, 4.4)), -1, {});
    } else zombie(s, 'bloater', x, 50, -1, { hp: 1 - hurt, sx: 1 + 0.4 * hurt, sy: 1 + 0.4 * hurt, shake: hurt > 0 ? 0.7 : 0, still: hurt > 0 });
    burst(s, sx, 50, seg(t, 3.4, 4.1), '#b9c95f', 38, 16, 4);
    shout(s, 'BURST!', sx, 28, seg(t, 3.4, 4.6), '#d4e85a');
  },
  crawler(s) {
    house(s);
    for (let i = 0; i < 4; i++) {
      const k = (s.t / 2.4 + i * 0.27) % 1.15;
      const side = i % 2 ? 1 : -1;
      zombie(s, 'crawler', side < 0 ? lerp(-10, s.cx - 22, clamp(k)) : lerp(s.w + 10, s.cx + 22, clamp(k)), 38 + i * 8, -side, { alpha: k > 1 ? 0 : 1 });
    }
  },
  brood(s) {
    house(s);
    const t = s.t;
    const sx = far(s, 62);
    const x = lerp(s.w + 16, sx, seg(t, 0, 2.2));
    wire(s, s.cx + 14, sx, 50, true);
    saw(s, sx, 50, true);
    const dead = t >= 3.2;
    const k = seg(t, 3.2, 3.9);
    if (!dead) zombie(s, 'brood', x, 50, -1, { hp: 1 - seg(t, 2, 3.2), shake: seg(t, 2, 3.2) * 1.2 });
    burst(s, sx, 50, k, '#f0b5ae', 30, 14, 3);
    if (dead)
      for (let i = 0; i < 4; i++) {
        const g = seg(t, 3.3, 3.8);
        const go = seg(t, 4, 6);
        zombie(s, 'crawler', lerp(sx + Math.cos(i * 1.6 + 0.7) * 16 * g, s.cx + 24, go), lerp(50 + Math.sin(i * 1.6 + 0.7) * 16 * g, 50 + (i - 1.5) * 5, go), -1, {});
      }
    shout(s, 'THEY HATCH!', sx, 26, seg(t, 3.2, 4.8), '#f0b5ae');
  },
  riot(s) {
    house(s);
    walkers(s);
    const t = s.t;
    const sx = far(s, 60);
    wire(s, s.cx + 14, sx, 50, true);
    saw(s, sx, 50, true);
    const x = t < 2 ? lerp(s.w + 14, sx, seg(t, 0, 2)) : sx;
    const off = t >= 3.8;
    const hp = t < 3.8 ? 1 - 0.5 * seg(t, 2, 3.8) : 0.5 - 0.5 * seg(t, 3.8, 4.8);
    if (t < 5) zombie(s, 'riot', x, 50, -1, { hp, still: t > 2, shake: t > 2 ? 0.7 : 0 });
    if (!off) ring(s, x, 50, 15, '#cfe4f5', t > 2 ? 0.5 + 0.4 * Math.sin(t * 20) : 0.5);
    burst(s, sx, 50, seg(t, 3.8, 4.5), '#aeb6bf', 26, 9, 4);
    if (t > 2 && !off) shout(s, 'HALF DAMAGE', sx, 26, seg(t, 2.1, 3.7), '#cfe4f5');
    shout(s, 'PLATES OFF!', sx, 26, seg(t, 3.8, 5.2), '#ffd34d');
    burst(s, sx, 50, seg(t, 5, 5.6), '#8fc46a', 22);
  },
  digger(s) {
    house(s);
    const t = s.t;
    const sx = far(s, 62);
    wire(s, s.cx + 14, sx, 50, true);
    saw(s, sx, 50, true);
    const x = lerp(s.w + 14, s.cx + 26, seg(t, 0, 6));
    const under = t > 1.6 && t < 4;
    burst(s, x, 54, seg(t, 1.6, 2.2), '#7a5c3c', 18);
    burst(s, x, 54, seg(t, 4, 4.6), '#9a7850', 20);
    if (under) {
      // out of sight: churned soil behind it, the ground cracking over it, clods jumping
      const g = s.g;
      for (let i = 0; i < 8; i++) {
        const px = x + 6 + i * 6;
        g.fillStyle = `rgba(59,44,30,${0.35 * (1 - i / 8)})`;
        g.beginPath();
        g.arc(px, 52 + ((i * 5) % 4) - 2, 2 + (i % 2), 0, 7);
        g.fill();
      }
      g.fillStyle = 'rgba(42,32,24,0.3)';
      g.beginPath();
      g.ellipse(x, 51, 9, 6, 0, 0, 7);
      g.fill();
      g.strokeStyle = 'rgba(42,32,24,0.8)';
      g.lineWidth = 1.2;
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05 + Math.sin(s.now * 3 + i) * 0.15;
        const r = 5 + 3 * (0.5 + 0.5 * Math.sin(s.now * 9 + i * 2));
        g.beginPath();
        g.moveTo(x + Math.cos(a) * 2, 50 + Math.sin(a) * 1.5);
        g.lineTo(x + Math.cos(a) * r, 50 + Math.sin(a) * r * 0.7);
        g.stroke();
      }
      for (let i = 0; i < 3; i++) {
        const k = (s.now * 2.2 + i / 3) % 1;
        g.fillStyle = `rgba(138,107,74,${1 - k})`;
        g.beginPath();
        g.arc(x + Math.cos(i * 2.1) * 6 * k, 50 - 6 * Math.sin(k * Math.PI), 1.4, 0, 7);
        g.fill();
      }
    } else zombie(s, 'digger', x, 50, -1, {});
    shout(s, 'DIG!', x, 28, seg(t, 1.6, 3), '#f0c878');
    walkers(s);
  },
  gnawer(s) {
    house(s);
    const t = s.t;
    const bx = far(s, 56);
    const end = bx + T;
    const cut = t >= 4.3;
    wire(s, s.cx + 14, end, 50 + T, !cut, cut && t > 4.8 ? [bx - 6, bx + 6] : undefined);
    saw(s, end, 50 + T, !cut, cut ? 0.4 : 0);
    const chewing = t > 2 && !cut;
    if (chewing)
      for (let i = 0; i < 4; i++) {
        const a = s.now * 9 + i * 1.6;
        s.g.fillStyle = i % 2 ? '#ffd34d' : '#fff';
        s.g.beginPath();
        s.g.arc(bx + Math.cos(a) * 6, 50 + T + Math.sin(a) * 4, 1.5, 0, 7);
        s.g.fill();
      }
    if (cut && t < 4.8) line(s, bx - 6, 50 + T, bx + 6, 50 + T, Math.sin(t * 60) > 0 ? '#fff6d8' : '#ff2b22', 5);
    const zap = seg(t, 4.3, 4.9);
    if (zap > 0 && zap < 1) {
      for (let i = 0; i < 3; i++) line(s, bx + (i - 1) * 4, 50 + T, bx + Math.sin(s.now * 50 + i * 2) * 8, 50 + T - 14, '#7fe6f0', 1.6, 1 - zap);
    }
    const x = t < 2 ? lerp(s.w + 14, bx, seg(t, 0, 2)) : lerp(bx, s.cx + 26, seg(t, 5.2, 6.5) * 0.5);
    // it turns to the wire, jaws on it, and turns away again
    const turn = seg(t, 1.8, 2.2) * (1 - seg(t, 5, 5.4));
    zombie(s, 'gnawer', x, 50 + (T - 8) * turn, -1, { face: Math.PI - (Math.PI / 2) * ease(turn), still: t > 2 && t < 5.2, shake: chewing ? 1 : 0, sx: chewing ? 1 + 0.08 * Math.sin(s.now * 34) : 1, hp: t > 4.3 ? 0.55 : undefined });
    shout(s, 'CHEW', bx, 32, seg(t, 2, 3.6), '#ffd34d');
    shout(s, 'ZAPPED!', bx, 32, seg(t, 4.3, 5.6), '#7fe6f0');
  },
};

export function AbilityDemo(p: { groups: { type: string; count: number }[]; place: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // every kind tonight, all at once, each in its own lane (so nobody tapping on misses one)
  const list = [...new Set(p.groups.map((g) => g.type).filter((t) => SCENES[t]))];
  if (!list.length) list.push('shambler');
  const count = (t: string) => p.groups.filter((g) => g.type === t).reduce((n, g) => n + g.count, 0);
  useEffect(() => {
    const el = ref.current;
    const g = el?.getContext('2d');
    if (!el || !g) return;
    const pics = new Map<string, HTMLImageElement>();
    const img = (name: string) => {
      let im = pics.get(name);
      if (!im) {
        im = new Image();
        im.src = icon(name);
        pics.set(name, im);
      }
      return im;
    };
    const t0 = performance.now();
    let raf = 0;
    const frame = (ms: number) => {
      raf = requestAnimationFrame(frame);
      if (session.picking.value) return; // the night picker's on top
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      if (!cw || !ch) return;
      if (el.width !== Math.round(cw * dpr) || el.height !== Math.round(ch * dpr)) {
        el.width = Math.round(cw * dpr);
        el.height = Math.round(ch * dpr);
      }
      const now = (ms - t0) / 1000;
      const t = now % SCENE;
      // the whole is 100 units high (a little low: the name tags are along the top); each lane is a scene, shrunk to fit
      const u = (ch * dpr) / 100;
      const w = (cw * dpr) / u;
      const n = list.length;
      // (between the name tags along the top and the night's title along the bottom)
      const top = 14;
      const span = n > 1 ? 56 : 80;
      const lane = span / n;
      const k = Math.min(1, lane / 50);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, el.width, el.height);
      const fade = Math.min(1, t / 0.35, (SCENE - t) / 0.35);
      list.forEach((type, i) => {
        const mid = top + lane * (i + 0.5);
        // (scene point (x, 50) lands at (x * k, mid))
        g.setTransform(u * k, 0, 0, u * k, 0, (mid - 50 * k) * u);
        g.globalAlpha = fade;
        const st: Stage = { g, t, now, w: w / k, cx: w / k / 2, img, shared: n > 1 };
        grid(st);
        (SCENES[type] as (s: Stage) => void)(st);
      });
      g.globalAlpha = 1;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [list.join()]);
  return (
    <div class="ability-demo" style={{ '--place': `url(${p.place})` } as Record<string, string>} aria-hidden="true">
      <canvas ref={ref} class="ad-canvas" />
      <span class="ad-tags">
        {list.map((t) => (
          <span class="ad-tag" key={t}>
            <b>{zombieDef(t).label}</b>
            {count(t) > 0 && <i>×{count(t)}</i>}
          </span>
        ))}
      </span>
    </div>
  );
}
