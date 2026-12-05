// A little piece of the lawn, run by the real sim (see shared/demo/lessons.ts): a part doing its
// job over and over on its card, and the player's own go at placing one when it's found.

import { useEffect, useRef, useState } from 'preact/hooks';
import { LESSONS, type Lesson, lessonBuild, lessonDay, lessonFree, lessonSim, lessonStep, lessonWorks } from '@shared/demo/lessons';
import { GRID, key } from '@shared/grid';
import { type SimEvent, type SimState, hasPartDef, partDef, powerPreview } from '@shared/sim';
import { CRUSHER_COOLDOWN, CRUSHER_DOWN, CRUSHER_FALL } from '@shared/sim/parts/crusher';
import { MORTAR_BLAST, MORTAR_FLIGHT_STEPS } from '@shared/sim/parts/mortar';
import { TESLA_RANGE } from '@shared/sim/parts/tesla_coil';
import { BALL_SWING } from '@shared/sim/parts/wrecking_ball';
import { sfx } from '../core/audio';
import { icon } from './icons';

type Ctx = CanvasRenderingContext2D;
type At = { x: number; y: number };

/** Steps of the sim a second. */
const PACE = 12.5;
/** How long it stays as it ended, before it goes again (ms). */
const HOLD = 1100;

const images = new Map<string, HTMLImageElement>();
/** (the lawn's own picture of it, not the hotbar's) */
function pic(name: string): HTMLImageElement {
  let im = images.get(name);
  if (!im) {
    im = new Image();
    im.src = name === 'piston' || name === 'wrecking_ball' ? icon(name).replace('_icon', '') : icon(name);
    images.set(name, im);
  }
  return im;
}

interface Fx {
  kind: 'pop' | 'zap' | 'blast' | 'puff' | 'slam';
  x: number;
  y: number;
  /** When (ms). */
  at: number;
  n?: number;
  id?: number;
  to?: At[];
  r?: number;
}

interface Show {
  lesson: Lesson;
  /** Null: waiting to be played. */
  st: SimState | null;
  /** Where the player's part is (undefined: its own tile). */
  part: At | null | undefined;
  alpha: number;
  /** Steps since the run ended (a swing that was under way still finishes). */
  over: number;
  now: number;
  fx: Fx[];
  hover: At | null;
  /** The right tile lights up. */
  hint: At | null;
  ask: boolean;
}

function put(g: Ctx, name: string, x: number, y: number, size: number, o: { rot?: number; sx?: number; sy?: number; alpha?: number } = {}): void {
  const im = pic(name);
  if (!im.complete || !im.naturalWidth) return;
  g.save();
  g.globalAlpha *= o.alpha ?? 1;
  g.translate(x, y);
  g.rotate(o.rot ?? 0);
  g.scale(o.sx ?? 1, o.sy ?? 1);
  g.drawImage(im, -size / 2, -size / 2, size, size);
  g.restore();
}

function draw(g: Ctx, W: number, H: number, s: Show): void {
  const { lesson: l, st } = s;
  const v = l.view;
  // (a box wider or taller than the lesson: it sits in the middle, the lawn going on round it)
  const T = Math.min(W / v.w, H / v.h);
  const ox = (W - v.w * T) / 2;
  const oy = (H - v.h * T) / 2;
  const t = s.now / 1000;
  const X = (x: number) => (x - v.x) * T;
  const Y = (y: number) => (y - v.y) * T;
  g.clearRect(0, 0, W, H);
  g.translate(ox, oy);
  const mx = Math.ceil(ox / T);
  const my = Math.ceil(oy / T);
  for (let y = -my; y < v.h + my; y++)
    for (let x = -mx; x < v.w + mx; x++) {
      g.fillStyle = (((x + y) % 2) + 2) % 2 ? '#6ea045' : '#78ab4c';
      g.fillRect(x * T, y * T, T + 1, T + 1);
    }
  const c = lessonBuild(l, s.part);
  const pv = st ? null : powerPreview(lessonDay, c);
  const power = (k: number) => (st ? Math.max(st.powerC[k] ?? 0, st.powerT[k] ?? 0) : Math.max(pv?.powerC[k] ?? 0, pv?.powerT[k] ?? 0));

  // where they come from
  if (!st) {
    for (let i = 0; i < 4; i++) {
      const k = (t * 0.7 + i / 4) % 1;
      const x = X(v.x + 1.6) + k * T * (v.w - 2.6);
      const y = Y(8.5);
      g.globalAlpha = 0.5 * Math.sin(Math.PI * k);
      g.strokeStyle = '#fff';
      g.lineWidth = T * 0.09;
      g.lineCap = g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(x - T * 0.1, y - T * 0.16);
      g.lineTo(x + T * 0.06, y);
      g.lineTo(x - T * 0.1, y + T * 0.16);
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  // the wire, to every neighbour it joins
  const joins = new Set<number>([...c.wires.map((w) => key(w.x, w.y)), ...c.parts.map((p) => key(p.x, p.y))]);
  for (const pass of [0, 1, 2])
    for (const w of c.wires) {
      const live = power(key(w.x, w.y)) > 0;
      if (pass === 2 && !live) continue;
      g.strokeStyle = pass === 0 ? '#25282c' : pass === 1 ? (live ? '#f5b26b' : '#a8652f') : `rgba(127,230,240,${0.55 + 0.35 * Math.sin(t * 9 + w.x + w.y)})`;
      g.lineWidth = T * (pass === 0 ? 0.26 : pass === 1 ? 0.15 : 0.07);
      g.lineCap = 'round';
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        if (!joins.has(key(w.x + dx, w.y + dy))) continue;
        g.beginPath();
        g.moveTo(X(w.x + 0.5), Y(w.y + 0.5));
        g.lineTo(X(w.x + 0.5 + dx / 2), Y(w.y + 0.5 + dy / 2));
        g.stroke();
      }
    }

  // where it could go
  if (s.ask && !st)
    for (let y = v.y; y < v.y + v.h; y++)
      for (let x = v.x; x < v.x + v.w; x++) {
        if (!lessonFree(l, x, y) || (s.part && s.part.x === x && s.part.y === y)) continue;
        const lit = s.hint && s.hint.x === x && s.hint.y === y;
        const over = s.hover && s.hover.x === x && s.hover.y === y;
        g.strokeStyle = lit ? `rgba(255,211,77,${0.6 + 0.4 * Math.sin(t * 6)})` : 'rgba(255,255,255,0.2)';
        g.lineWidth = T * (lit ? 0.07 : 0.03);
        g.setLineDash(lit ? [] : [T * 0.12, T * 0.1]);
        g.strokeRect(X(x) + T * 0.1, Y(y) + T * 0.1, T * 0.8, T * 0.8);
        g.setLineDash([]);
        if (lit || over) {
          g.fillStyle = lit ? 'rgba(255,211,77,0.22)' : 'rgba(255,255,255,0.16)';
          g.fillRect(X(x) + T * 0.1, Y(y) + T * 0.1, T * 0.8, T * 0.8);
          if (over) put(g, l.part.type, X(x + 0.5), Y(y + 0.5), T * 1.2, { rot: (l.part.rot * Math.PI) / 2, alpha: 0.65 });
        }
      }

  // the part it's about stands out
  const me = c.parts.find((p) => p.id === l.part.id);
  if (me) {
    const r = T * (0.72 + 0.06 * Math.sin(t * 4));
    const gl = g.createRadialGradient(X(me.x + 0.5), Y(me.y + 0.5), T * 0.2, X(me.x + 0.5), Y(me.y + 0.5), r);
    gl.addColorStop(0, 'rgba(255,211,77,0.75)');
    gl.addColorStop(1, 'rgba(255,211,77,0)');
    g.fillStyle = gl;
    g.fillRect(X(me.x + 0.5) - r, Y(me.y + 0.5) - r, r * 2, r * 2);
  }

  const over: (() => void)[] = [];
  for (const p of c.parts) {
    const sp = st?.parts.find((q) => q.id === p.id);
    const x = X(p.x + 0.5);
    const y = Y(p.y + 0.5);
    const rot = hasPartDef(p.type) && partDef(p.type).rotatable ? (p.rot * Math.PI) / 2 : 0;
    const S = T * 1.2;
    const live = !!sp?.active;
    if (p.type === 'saw_blade') put(g, p.type, x, y, S, { rot: live ? t * 14 : 0 });
    else if (p.type === 'spike_floor') put(g, sp && (sp.s.show ?? 0) > 0 ? 'spike_floor' : live ? 'spike_floor' : 'spike_floor_down', x, y, S * ((sp?.s.show ?? 0) > 0 ? 1.1 : 1));
    else if (p.type === 'pressure_plate') put(g, p.type, x, y, S * (live ? 0.9 : 1));
    else if (p.type === 'latch') put(g, p.type, x, y, S, { sx: (st ? live : (p.config?.on ?? 0) > 0) ? -1 : 1 });
    else if (p.type === 'crusher') {
      const fall = sp?.s.fall ?? 0;
      const cool = sp?.s.cool ?? 0;
      let up = 1;
      if (fall > 0) up = Math.max(0, 1.4 * (1 - (Math.min(1, (CRUSHER_FALL - fall + s.alpha + s.over) / CRUSHER_FALL)) ** 2));
      else if (cool > 0) {
        const since = CRUSHER_COOLDOWN - cool + s.alpha;
        up = since < CRUSHER_DOWN ? 0 : Math.min(1, (since - CRUSHER_DOWN) / (CRUSHER_COOLDOWN - CRUSHER_DOWN));
      }
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(x - T * 0.42, y - T * 0.38, T * 0.84, T * 0.8);
      over.push(() => {
        g.fillStyle = '#25282c';
        for (const sx of [-0.5, 0.42]) g.fillRect(x + T * sx, y - T * 0.95, T * 0.1, T * 1.3);
        g.fillRect(x - T * 0.55, y - T * 1.02, T * 1.1, T * 0.17);
        g.fillStyle = '#ffd34d';
        g.fillRect(x - T * 0.5, y - T * 0.98, T, T * 0.09);
        put(g, p.type, x, y - T * 0.4 * up, S * (0.94 + 0.06 * up));
      });
    } else if (p.type === 'piston') {
      const out = (sp?.s.show ?? 0) > 0 ? 1 : 0;
      put(g, p.type, x, y, S, { rot });
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      const px = T * (0.36 + 0.55 * out);
      g.fillStyle = '#9aa3ad';
      g.fillRect(T * 0.3, -T * 0.06, px - T * 0.3, T * 0.12);
      g.fillStyle = '#2b3038';
      g.fillRect(px, -T * 0.4, T * 0.17, T * 0.8);
      g.fillStyle = '#c9a24a';
      g.fillRect(px + T * 0.03, -T * 0.36, T * 0.11, T * 0.72);
      g.restore();
    } else put(g, p.type, x, y, S, { rot });
    if (p.type === 'battery' && live) {
      g.fillStyle = `rgba(127,230,160,${0.35 + 0.2 * Math.sin(t * 9)})`;
      g.beginPath();
      g.arc(x, y, T * 0.5, 0, 7);
      g.fill();
    }
    if (p.type === 'flame_vent' && live)
      over.push(() => {
        g.save();
        g.translate(x, y);
        g.rotate(rot);
        for (let i = 0; i < 26; i++) {
          const k = (t * 1.9 + i / 26) % 1;
          const ahead = 0.35 + 2.75 * k;
          const side = (((i * 37) % 11) / 5 - 1) * (0.2 + 0.32 * ahead);
          g.globalAlpha = 0.75 * (1 - k);
          g.fillStyle = k < 0.35 ? '#fff0b0' : k < 0.7 ? '#ffb03a' : '#e0482a';
          g.beginPath();
          g.arc(ahead * T, side * T, T * (0.12 + 0.2 * k), 0, 7);
          g.fill();
        }
        g.restore();
        g.globalAlpha = 1;
      });
    if (p.type === 'wrecking_ball') {
      const swing = sp?.s.swing ?? 0;
      const k = swing > 0 ? Math.min(1, (BALL_SWING - swing + s.alpha + s.over) / BALL_SWING) : 0;
      const out = swing > 0 ? T * (0.4 + 1.7 * Math.sin(Math.PI * k)) : T * 0.42;
      const a = Math.PI * 0.25 + (swing > 0 ? Math.PI * 2 * k * k * (3 - 2 * k) : 0);
      over.push(() => {
        const bx = x + Math.cos(a) * out;
        const by = y + Math.sin(a) * out;
        g.strokeStyle = '#25282c';
        g.lineWidth = T * 0.09;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(bx, by);
        g.stroke();
        for (const [r, col] of [[0.27, '#1e2328'], [0.22, '#3a4250']] as const) {
          g.fillStyle = col;
          g.beginPath();
          g.arc(bx, by, T * r, 0, 7);
          g.fill();
        }
        g.fillStyle = '#8e98a2';
        g.beginPath();
        g.arc(bx - T * 0.07, by - T * 0.07, T * 0.06, 0, 7);
        g.fill();
      });
    }
    if (p.type === 'tesla_coil' && live) {
      g.fillStyle = 'rgba(95,216,255,0.1)';
      g.strokeStyle = 'rgba(95,216,255,0.6)';
      g.lineWidth = T * 0.04;
      g.setLineDash([T * 0.16, T * 0.1]);
      g.beginPath();
      g.arc(x, y, T * TESLA_RANGE, 0, 7);
      g.fill();
      g.stroke();
      g.setLineDash([]);
    }
    if (p.type === 'mortar' && (sp?.s.flight ?? 0) > 0 && sp)
      over.push(() => {
        const k = Math.min(1, (MORTAR_FLIGHT_STEPS - (sp.s.flight ?? 0) + s.alpha) / MORTAR_FLIGHT_STEPS);
        const tx = X(sp.s.tx ?? 0);
        const ty = Y(sp.s.ty ?? 0);
        g.fillStyle = `rgba(224,72,58,${0.12 + 0.12 * k})`;
        g.strokeStyle = 'rgba(224,72,58,0.85)';
        g.lineWidth = T * 0.05;
        g.setLineDash([T * 0.16, T * 0.1]);
        g.beginPath();
        g.arc(tx, ty, T * MORTAR_BLAST, 0, 7);
        g.fill();
        g.stroke();
        g.setLineDash([]);
        g.fillStyle = '#25282c';
        g.beginPath();
        g.arc(x + (tx - x) * k, y + (ty - y) * k - Math.sin(Math.PI * k) * T * 1.6, T * 0.17, 0, 7);
        g.fill();
      });
  }

  for (const z of st?.zombies ?? []) {
    if (z.dead) continue;
    const x = X(z.px + (z.x - z.px) * s.alpha);
    const y = Y(z.py + (z.y - z.py) * s.alpha);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath();
    g.ellipse(x + T * 0.05, y + T * 0.12, T * 0.34, T * 0.26, 0, 0, 7);
    g.fill();
    const hit = s.fx.some((f) => f.kind === 'pop' && f.id === z.id && s.now - f.at < 120);
    put(g, z.type, x + (hit ? Math.sin(t * 70) * T * 0.05 : 0), y, T * 1.1, { rot: Math.atan2(z.ext.hy ?? z.vy, z.ext.hx ?? (z.vx || 1)) + Math.sin(t * 6 + z.id) * 0.07 });
    if ((z.ext.burn ?? 0) > 0)
      for (let i = 0; i < 5; i++) {
        const k = (t * 2 + i / 5) % 1;
        g.globalAlpha = 0.7 * (1 - k);
        g.fillStyle = k < 0.5 ? '#ffd24a' : '#f0622a';
        g.beginPath();
        g.arc(x + Math.sin(i * 2.4) * T * 0.2, y - k * T * 0.4, T * 0.12 * (1 - k * 0.5), 0, 7);
        g.fill();
      }
    g.globalAlpha = 1;
    const f = Math.max(0, z.hp / z.maxHp);
    g.fillStyle = '#1e2328';
    g.fillRect(x - T * 0.36, y - T * 0.62, T * 0.72, T * 0.13);
    g.fillStyle = f > 0.6 ? '#7fd66b' : f > 0.3 ? '#ffc46b' : '#ff5a4f';
    g.fillRect(x - T * 0.33, y - T * 0.595, T * 0.66 * f, T * 0.08);
  }
  // (the one that's waiting to set off)
  if (!st) put(g, 'shambler', X(v.x + 0.7) + Math.sin(t * 2) * T * 0.03, Y(8.5), T * 1.1, { rot: Math.sin(t * 2.4) * 0.09 });
  for (const f of over) f();

  for (const f of s.fx) {
    const k = (s.now - f.at) / (f.kind === 'pop' ? 700 : f.kind === 'zap' ? 220 : 460);
    if (k < 0 || k >= 1) continue;
    const x = X(f.x);
    const y = Y(f.y);
    g.globalAlpha = 1 - k * k;
    if (f.kind === 'pop') {
      g.font = `900 ${T * 0.42}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.lineWidth = T * 0.1;
      g.lineJoin = 'round';
      g.strokeStyle = '#25282c';
      g.fillStyle = '#ffe27a';
      const ty = Math.max(T * 0.42, y - T * (0.55 + 0.5 * k));
      g.strokeText(`-${f.n}`, x, ty);
      g.fillText(`-${f.n}`, x, ty);
    } else if (f.kind === 'zap') {
      let from = { x, y };
      for (const q of f.to ?? []) {
        const to = { x: X(q.x), y: Y(q.y) };
        for (const [w, col] of [[0.16, 'rgba(95,216,255,0.6)'], [0.06, '#fff']] as const) {
          g.strokeStyle = col;
          g.lineWidth = T * w;
          g.beginPath();
          g.moveTo(from.x, from.y);
          for (let i = 1; i < 6; i++) g.lineTo(from.x + ((to.x - from.x) * i) / 6 + Math.sin(i * 9 + s.now) * T * 0.13, from.y + ((to.y - from.y) * i) / 6 + Math.cos(i * 7 + s.now) * T * 0.13);
          g.lineTo(to.x, to.y);
          g.stroke();
        }
        from = to;
      }
    } else if (f.kind === 'puff')
      for (let i = 0; i < 9; i++) {
        const a = i * 0.7 + f.at;
        g.fillStyle = i % 2 ? '#8fc46a' : '#6e9a4e';
        g.beginPath();
        g.arc(x + Math.cos(a) * T * 0.7 * k, y + Math.sin(a) * T * 0.7 * k, T * 0.13 * (1 - k), 0, 7);
        g.fill();
      }
    else {
      g.strokeStyle = f.kind === 'slam' ? '#fff2d8' : '#ffb03a';
      g.lineWidth = T * 0.14 * (1 - k);
      g.beginPath();
      g.arc(x, y, T * (f.r ?? 1) * Math.sqrt(k), 0, 7);
      g.stroke();
      if (f.kind === 'blast') {
        g.fillStyle = `rgba(255,150,50,${0.4 * (1 - k)})`;
        g.fill();
      }
    }
    g.globalAlpha = 1;
  }
}

/** What happened this step, as something to see. */
function note(s: Show, events: readonly SimEvent[]): void {
  for (const e of events) {
    if (e.type === 'hit') {
      // (a saw's cuts add up into one number, not one each)
      const was = s.fx.find((f) => f.kind === 'pop' && f.id === e.id && s.now - f.at < 420);
      if (was) was.n = (was.n ?? 0) + e.amount;
      else s.fx.push({ kind: 'pop', x: e.x, y: e.y, at: s.now, n: e.amount, id: e.id });
    } else if (e.type === 'death') s.fx.push({ kind: 'puff', x: e.x, y: e.y, at: s.now });
    else if (e.type === 'zap') s.fx.push({ kind: 'zap', x: e.x, y: e.y, at: s.now, to: e.to });
    else if (e.type === 'blast') s.fx.push({ kind: 'blast', x: e.x, y: e.y, at: s.now, r: e.r });
    else if (e.type === 'slam') s.fx.push({ kind: 'slam', x: e.x + 0.5, y: e.y + 0.5, at: s.now, r: 1 });
  }
  if (s.fx.length > 40) s.fx.splice(0, s.fx.length - 40);
}

/** Runs the canvas: `frame` is called every frame with how long it's been (ms). */
function useCanvas(l: Lesson, s: { current: Show }, frame: (dt: number) => void) {
  const ref = useRef<HTMLCanvasElement>(null);
  // (always the latest render's)
  const each = useRef(frame);
  each.current = frame;
  useEffect(() => {
    const el = ref.current;
    const g = el?.getContext('2d');
    if (!el || !g) return;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = el.clientWidth;
      const h = el.clientHeight || (w * l.view.h) / l.view.w;
      if (!w) return;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      const dt = Math.min(100, now - last);
      last = now;
      s.current.now = now;
      each.current(dt);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(g, w, h, s.current);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [l]);
  return ref;
}

const blank = (lesson: Lesson, ask: boolean): Show => ({ lesson, st: null, part: ask ? null : undefined, alpha: 0, over: 0, now: 0, fx: [], hover: null, hint: null, ask });

/** A part doing its job, over and over. */
export function PartLive(p: { type: string }) {
  const l = LESSONS[p.type];
  return l ? <Loop key={p.type} lesson={l} /> : null;
}

function Loop(p: { lesson: Lesson }) {
  const l = p.lesson;
  const show = useRef<Show>(blank(l, false));
  const acc = useRef(0);
  const ended = useRef(0);
  const ref = useCanvas(l, show, (dt) => {
    const s = show.current;
    if (!s.st || (ended.current && s.now - ended.current > HOLD)) {
      s.st = lessonSim(l);
      s.fx = [];
      acc.current = 0;
      ended.current = 0;
    }
    acc.current += (dt * PACE) / 1000;
    while (acc.current >= 1 && s.st.outcome === 'running') {
      acc.current -= 1;
      note(s, lessonStep(l, s.st));
    }
    if (s.st.outcome !== 'running' && !ended.current) ended.current = s.now;
    s.alpha = s.st.outcome === 'running' ? Math.min(1, acc.current) : 1;
    s.over = ended.current ? ((s.now - ended.current) * PACE) / 1000 : 0;
  });
  return <canvas class="mini-lawn" ref={ref} style={{ aspectRatio: `${l.view.w} / ${l.view.h}` }} aria-hidden="true" />;
}

/** The player's own go: tap a tile, it walks in, and it has to die. */
export function PartTry(p: { type: string; onDone(): void }) {
  const l = LESSONS[p.type] as Lesson;
  const show = useRef<Show>(blank(l, true));
  const acc = useRef(0);
  const [state, setState] = useState<'ask' | 'run' | 'won' | 'lost'>('ask');
  const misses = useRef(0);
  const over = useRef(false);
  const ref = useCanvas(l, show, (dt) => {
    const s = show.current;
    if (s.st && over.current) s.over += (dt * PACE) / 1000;
    if (!s.st || state !== 'run' || over.current) return;
    acc.current += (dt * PACE) / 1000;
    while (acc.current >= 1 && s.st.outcome === 'running') {
      acc.current -= 1;
      const ev = lessonStep(l, s.st);
      note(s, ev);
      if (ev.some((e) => e.type === 'death')) sfx.play('smash');
    }
    s.alpha = s.st.outcome === 'running' ? Math.min(1, acc.current) : 1;
    // (past the end of the field: it's got by)
    const by = s.st.zombies.some((z) => !z.dead && z.x > l.view.x + l.view.w + 0.4);
    if (s.st.outcome === 'won') {
      over.current = true;
      sfx.play('powerOn');
      setState('won');
    } else if (by || s.st.outcome === 'lost') {
      over.current = true;
      misses.current++;
      sfx.play('error');
      setState('lost');
    }
  });
  const tile = (e: PointerEvent): At | null => {
    const el = ref.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const x = l.view.x + Math.floor(((e.clientX - r.left) / r.width) * l.view.w);
    const y = l.view.y + Math.floor(((e.clientY - r.top) / r.height) * l.view.h);
    return x >= 0 && y >= 0 && x < GRID && y < GRID && lessonFree(l, x, y) ? { x, y } : null;
  };
  const place = (e: PointerEvent) => {
    if (state !== 'ask') return;
    const t = tile(e);
    if (!t) return sfx.play('error');
    const s = show.current;
    s.part = t;
    s.hover = null;
    s.fx = [];
    s.st = lessonSim(l, t);
    acc.current = 0;
    over.current = false;
    s.over = 0;
    sfx.play('deal');
    setState('run');
  };
  const again = () => {
    const s = show.current;
    s.st = null;
    s.part = null;
    s.fx = [];
    // (twice wrong: it's pointed out)
    if (misses.current >= 2) s.hint = lessonWorks(l, l.part) ? { x: l.part.x, y: l.part.y } : null;
    setState('ask');
  };
  useEffect(() => {
    if (state !== 'lost') return;
    const t = setTimeout(again, 1300);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <div class={`part-try ${state}`}>
      <canvas
        class="mini-lawn"
        ref={ref}
        style={{ aspectRatio: `${l.view.w} / ${l.view.h}` }}
        aria-label={l.say}
        onPointerMove={(e) => e.pointerType === 'mouse' && state === 'ask' && (show.current.hover = tile(e))}
        onPointerLeave={() => (show.current.hover = null)}
        onPointerDown={place}
      />
      <p role="status">{state === 'won' ? 'That did it!' : state === 'lost' ? 'It got past. Try another tile' : state === 'run' ? 'Here it comes...' : l.say}</p>
      {state === 'won' ? (
        <button class="big-btn" onClick={p.onDone}>
          Got it
        </button>
      ) : (
        <button class="retry-link" onClick={p.onDone}>
          Skip
        </button>
      )}
    </div>
  );
}
