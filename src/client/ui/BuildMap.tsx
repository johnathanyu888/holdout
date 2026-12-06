// A picture of a build on its night's lawn, drawn from the saved run (nothing's stored but the
// build) with the game's own textures: the place's ground and trees, and every part, wire and wall
// as it stands in the game.

import { useEffect, useRef } from 'preact/hooks';
import { GRID, LAWN_END, LAWN_ORIGIN, LAWN_PX, MAP_PX, TILE, key } from '@shared/grid';
import { type Run, dayForRun, feed } from '@shared/run';
import { createSim, step } from '@shared/sim';
import type { DayConfig, Obstacle } from '@shared/types/day';
import type { Contraption } from '@shared/types/build';
import { ASSET_FILES, FAR_SCALE, JOIN_SCALE, MAP_SCALE, PART_SCALE, SPRITE_SCALE, canopyChunks, farChunks, mapChunks } from '../core/assets';
import { maskOf, wallSprite, wireSprite } from '../render/autotile';

/** Parts whose sprite in the game is put together from pieces. */
const WHOLE: Record<string, string> = { piston: 'piston_icon', wrecking_ball: 'wrecking_ball_icon', spike_floor: 'spike_floor' };

interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

const pics = new Map<string, Promise<HTMLImageElement | null>>();
function pic(src: string): Promise<HTMLImageElement | null> {
  let p = pics.get(src);
  if (!p) {
    p = new Promise((ok) => {
      const im = new Image();
      im.onload = () => ok(im);
      im.onerror = () => ok(null);
      im.src = src;
    });
    pics.set(src, p);
  }
  return p;
}

interface Atlas {
  im: HTMLImageElement;
  frames: Map<string, Frame>;
}
const atlases = new Map<string, Promise<Atlas | null>>();
function atlas(name: 'parts' | 'structures'): Promise<Atlas | null> {
  let a = atlases.get(name);
  if (!a) {
    const file = ASSET_FILES[name];
    a = Promise.all([pic(file.image), fetch(file.json).then((r) => r.json() as Promise<{ frames: Record<string, { frame: Frame }> }>)])
      .then(([im, j]) => (im ? { im, frames: new Map(Object.entries(j.frames).map(([k, v]) => [k, v.frame])) } : null))
      .catch(() => null);
    atlases.set(name, a);
  }
  return a;
}

type G = CanvasRenderingContext2D;

// ---- the meadow's own trees and rocks, which the game draws in code (see render/entities.ts)

function disc(g: G, x: number, y: number, rx: number, ry: number, fill: string, alpha = 1): void {
  g.globalAlpha = alpha;
  g.fillStyle = fill;
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = 1;
}

function meadowTree(g: G, cx: number, cy: number, w: number, h: number, seed: number): void {
  const R = Math.min(w, h) * TILE * 0.44;
  const lobes = w * h >= 4 ? 9 : 7;
  const turn = (seed % 3) * 0.7;
  disc(g, cx + R * 0.12, cy + R * 0.18, R * 1.02, R * 1.02, '#000', 0.3);
  const ring = (r: number, lr: number, col: string, dx = 0, dy = 0) => {
    for (let i = 0; i < lobes; i++) {
      const a = turn + (i / lobes) * Math.PI * 2;
      disc(g, cx + dx + Math.cos(a) * r, cy + dy + Math.sin(a) * r, lr, lr, col);
    }
    disc(g, cx + dx, cy + dy, r, r, col);
  };
  ring(R * 0.62, R * 0.4, '#2f5a24');
  ring(R * 0.46, R * 0.34, '#3f7a2e', -R * 0.06, -R * 0.06);
  ring(R * 0.26, R * 0.26, '#5a9a3a', -R * 0.16, -R * 0.16);
  disc(g, cx - R * 0.3, cy - R * 0.32, R * 0.14, R * 0.14, '#7cbf52', 0.8);
}

function meadowRock(g: G, cx: number, cy: number, w: number, h: number): void {
  const big = w * h > 1;
  const rx = w * TILE * (big ? 0.4 : 0.42);
  const ry = h * TILE * (big ? 0.38 : 0.36);
  disc(g, cx + rx * 0.08, cy + ry * 0.3, rx * 1.02, ry * 0.88, '#000', 0.28);
  disc(g, cx, cy, rx, ry, '#5d5a55');
  disc(g, cx - rx * 0.07, cy - ry * 0.13, rx * 0.85, ry * 0.82, '#76726b');
  disc(g, cx - rx * 0.25, cy - ry * 0.35, rx * 0.48, ry * 0.4, '#8f8a82');
  disc(g, cx + rx * 0.42, cy + ry * 0.22, rx * 0.32, ry * 0.25, '#6a6660');
}

/** What's shown: the build and a tile and a half round it, in the picture's own shape (world px). */
function viewOf(run: Run, ratio: number): { x: number; y: number; w: number; h: number } {
  const c = run.build;
  const all: { x: number; y: number }[] = [...c.parts, ...c.wires, ...c.walls, ...(c.house ? [c.house] : [])];
  if (!all.length) all.push({ x: 1, y: 1 }, { x: GRID - 2, y: GRID - 2 }); // (nothing built: all of the lawn)
  const xs = all.map((t) => t.x);
  const ys = all.map((t) => t.y);
  const m = 1.5 * TILE;
  let x = LAWN_ORIGIN + Math.min(...xs) * TILE - m;
  let y = LAWN_ORIGIN + Math.min(...ys) * TILE - m;
  let w = LAWN_ORIGIN + (Math.max(...xs) + 1) * TILE + m - x;
  let h = LAWN_ORIGIN + (Math.max(...ys) + 1) * TILE + m - y;
  if (w / h < ratio) {
    x -= (h * ratio - w) / 2;
    w = h * ratio;
  } else {
    y -= (w / ratio - h) / 2;
    h = w / ratio;
  }
  // (kept on the lawn, if it fits on it, or else on the map)
  const keep = (at: number, size: number) =>
    size <= LAWN_PX ? Math.max(LAWN_ORIGIN, Math.min(LAWN_END - size, at)) : size <= MAP_PX ? Math.max(0, Math.min(MAP_PX - size, at)) : (MAP_PX - size) / 2;
  return { x: keep(x, w), y: keep(y, h), w, h };
}

function draw(g: G, run: Run, live: () => boolean): Promise<void> {
  return drawLawn(g, dayForRun(run), run.build, viewOf(run, g.canvas.width / g.canvas.height), live);
}

/** A day's lawn with a build on it, as the game draws them, `v` (world px) filling the canvas. */
export async function drawLawn(g: G, day: DayConfig, c: Contraption, v: { x: number; y: number; w: number; h: number }, live: () => boolean): Promise<void> {
  const scene = day.scene ?? 'meadow';
  const seen = (k: { x: number; y: number; width: number; height: number }, scale = MAP_SCALE) => k.x < v.x + v.w && k.y < v.y + v.h && k.x + k.width / scale > v.x && k.y + k.height / scale > v.y;
  const ground = mapChunks(scene).filter((k) => seen(k));
  const trees = canopyChunks(scene).filter((k) => seen(k));
  // (past the map's edge, the woods round it)
  const woods = v.x < 0 || v.y < 0 || v.x + v.w > MAP_PX || v.y + v.h > MAP_PX ? farChunks(scene).filter((k) => seen(k, FAR_SCALE)) : [];
  const [parts, structures, groundPics, treePics, woodPics] = await Promise.all([
    atlas('parts'),
    atlas('structures'),
    Promise.all(ground.map((k) => pic(k.file))),
    Promise.all(trees.map((k) => pic(k.file))),
    Promise.all(woods.map((k) => pic(k.file))),
  ]);
  if (!live() || !parts || !structures) return;
  const k = g.canvas.width / v.w;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#12171e';
  g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  g.setTransform(k, 0, 0, k, -v.x * k, -v.y * k);
  g.imageSmoothingQuality = 'high';
  woods.forEach((ch, i) => {
    const im = woodPics[i];
    if (im) g.drawImage(im, ch.x, ch.y, ch.width / FAR_SCALE, ch.height / FAR_SCALE);
  });
  ground.forEach((ch, i) => {
    const im = groundPics[i];
    if (im) g.drawImage(im, ch.x, ch.y, ch.width / MAP_SCALE, ch.height / MAP_SCALE);
  });
  const sprite = (a: Atlas, frame: string, x: number, y: number, scale: number, turns = 0, dim = 1, tilt = 0) => {
    const f = a.frames.get(frame);
    if (!f) return;
    g.save();
    g.globalAlpha = dim;
    g.translate(x, y);
    g.rotate(((turns * 90 + tilt) * Math.PI) / 180);
    g.drawImage(a.im, f.x, f.y, f.w, f.h, (-f.w * scale) / 2, (-f.h * scale) / 2, f.w * scale, f.h * scale);
    g.restore();
  };
  const mid = (t: number) => LAWN_ORIGIN + (t + 0.5) * TILE;
  const part = (type: string, x: number, y: number, rot: number, dim = 1, tilt = 0) => sprite(parts, WHOLE[type] ?? type, mid(x), mid(y), PART_SCALE, rot, dim, tilt);

  // wires, joined to each other and to what they run into
  const inGrid = (x: number, y: number) => x >= 0 && y >= 0 && x < GRID && y < GRID;
  const wires = new Set(c.wires.map((w) => key(w.x, w.y)));
  const ends = [...c.parts, ...(day.fixtures ?? [])];
  const linked = new Set([...wires, ...ends.map((p) => key(p.x, p.y))]);
  for (const t of ends)
    for (const [dx, dy, turns] of [[-1, 0, 0], [0, -1, 1], [1, 0, 2], [0, 1, 3]] as const)
      if (inGrid(t.x + dx, t.y + dy) && wires.has(key(t.x + dx, t.y + dy))) sprite(parts, 'wire_end', mid(t.x), mid(t.y), JOIN_SCALE, turns);
  for (const w of c.wires) {
    const { frame, turns } = wireSprite(maskOf(w.x, w.y, (x, y) => inGrid(x, y) && linked.has(key(x, y))));
    sprite(parts, frame, mid(w.x), mid(w.y), JOIN_SCALE, turns);
  }
  const walls = new Set(c.walls.map((w) => key(w.x, w.y)));
  for (const w of c.walls) sprite(parts, wallSprite(w.material, maskOf(w.x, w.y, (x, y) => inGrid(x, y) && walls.has(key(x, y))), w.x, w.y), mid(w.x), mid(w.y), JOIN_SCALE);
  const block = (o: Obstacle) => {
    const w = o.w ?? 1;
    const h = o.h ?? 1;
    const x = LAWN_ORIGIN + (o.x + w / 2) * TILE;
    const y = LAWN_ORIGIN + (o.y + h / 2) * TILE + 2;
    const seed = o.x * 7 + o.y * 13 + w * 5;
    if (scene === 'meadow') o.type === 'tree' ? meadowTree(g, x, y, w, h, seed) : meadowRock(g, x, y, w, h);
    else sprite(structures, o.type === 'tree' ? `obs_${scene}_tree` : `obs_${scene}_rock_${w}x${h}`, x, y, (o.type === 'tree' ? Math.min(w, h) : 1) * SPRITE_SCALE);
  };
  for (const o of day.obstacles ?? []) block(o);
  for (const f of day.fixtures ?? []) part(f.type, f.x, f.y, f.rot, f.broken ? 0.5 : 1, f.broken ? -8 : 0);
  for (const p of [...c.parts].sort((a, b) => a.y - b.y)) part(p.type, p.x, p.y, p.rot);
  if (c.house) sprite(structures, 'home', mid(c.house.x), mid(c.house.y), PART_SCALE);
  trees.forEach((ch, i) => {
    const im = treePics[i];
    if (im) g.drawImage(im, ch.x, ch.y, ch.width / MAP_SCALE, ch.height / MAP_SCALE);
  });
}

export function BuildMap(p: { run: Run; live?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let on = true;
    const el = ref.current;
    const g = el?.getContext('2d');
    // (live: the board's drawn once, off screen, and the raid plays over it)
    const board = p.live ? document.createElement('canvas') : null;
    let raf = 0;
    const paint = () => {
      if (!el || !g || !el.clientWidth || !el.clientHeight) return;
      const k = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round(el.clientWidth * k);
      el.height = Math.round(el.clientHeight * k);
      if (!board) return void draw(g, p.run, () => on);
      board.width = el.width;
      board.height = el.height;
      const bg = board.getContext('2d');
      if (bg) void draw(bg, p.run, () => on).then(() => { if (on && !raf) raf = requestAnimationFrame(play); });
    };
    // the raid, played again and again: 10 steps a second, a moment's pause at the end
    const day = dayForRun(p.run);
    let st = createSim(day, p.run.build);
    let last = 0;
    let over = 0;
    const puffs: { x: number; y: number; at: number }[] = [];
    const play = (t: number) => {
      raf = requestAnimationFrame(play);
      if (!el || !g || !board) return;
      if (!last) last = t;
      while (t - last >= 100) {
        last += 100;
        if (st.outcome === 'running') {
          feed(st, p.run.inputs);
          for (const e of step(st)) if (e.type === 'death') puffs.push({ x: e.x, y: e.y, at: t });
        } else if (!over) over = t;
        else if (t - over > 1500) {
          st = createSim(day, p.run.build);
          over = 0;
          puffs.length = 0;
        }
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(board, 0, 0);
      const v = viewOf(p.run, el.width / el.height);
      const k = el.width / v.w;
      g.setTransform(k, 0, 0, k, -v.x * k, -v.y * k);
      for (const z of st.zombies) {
        if (z.dead || z.ext.enter) continue;
        const im = zombiePic(z.type);
        if (!im.complete || !im.naturalWidth) continue;
        const size = TILE * 0.85;
        g.drawImage(im, LAWN_ORIGIN + z.x * TILE - size / 2, LAWN_ORIGIN + z.y * TILE - size / 2, size, size);
      }
      for (const f of puffs) {
        const a = (t - f.at) / 450;
        if (a >= 1) continue;
        g.globalAlpha = 1 - a;
        g.strokeStyle = '#ffd34d';
        g.lineWidth = 5;
        g.beginPath();
        g.arc(LAWN_ORIGIN + f.x * TILE, LAWN_ORIGIN + f.y * TILE, TILE * (0.3 + a * 0.6), 0, 7);
        g.stroke();
        g.globalAlpha = 1;
      }
    };
    const ro = new ResizeObserver(paint);
    if (el) ro.observe(el);
    return () => {
      on = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [p.run]);
  return <canvas ref={ref} class="build-map" role="img" aria-label="The build, from above" />;
}

const zombiePics = new Map<string, HTMLImageElement>();
function zombiePic(type: string): HTMLImageElement {
  let im = zombiePics.get(type);
  if (!im) {
    im = new Image();
    im.src = `assets/icons/${type}.svg`;
    zombiePics.set(type, im);
  }
  return im;
}

/** The whole of a day's lawn, with a build on it (redrawn as either changes). */
/** The part of the lawn a build covers, with a margin, in the shape (w by h) of the picture it's drawn in. */
function buildView(c: Contraption, aspect: number): { x: number; y: number; w: number; h: number } {
  const pts = [...c.parts, ...c.walls, ...c.wires, ...(c.house ? [c.house] : [])];
  if (!pts.length) return { x: LAWN_ORIGIN, y: LAWN_ORIGIN, w: LAWN_PX, h: LAWN_PX / aspect };
  const x0 = Math.min(...pts.map((q) => q.x)) - 2;
  const x1 = Math.max(...pts.map((q) => q.x)) + 3;
  const y0 = Math.min(...pts.map((q) => q.y)) - 2;
  const y1 = Math.max(...pts.map((q) => q.y)) + 5; // (the name sits over the bottom of the picture)
  const w = Math.min(LAWN_PX, Math.max((x1 - x0) * TILE, (y1 - y0) * TILE * aspect, 8 * TILE));
  const h = w / aspect;
  const cx = LAWN_ORIGIN + ((x0 + x1) / 2) * TILE;
  const cy = LAWN_ORIGIN + ((y0 + y1) / 2) * TILE;
  const clamp = (v: number, size: number) => Math.min(Math.max(v - size / 2, LAWN_ORIGIN), Math.max(LAWN_ORIGIN, LAWN_ORIGIN + LAWN_PX - size));
  return { x: clamp(cx, w), y: clamp(cy, h), w, h };
}

export function LawnPic(p: { day: DayConfig; c: Contraption; focus?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const sig = JSON.stringify([p.day.scene, p.day.obstacles, p.day.fixtures, p.c, p.focus]);
  useEffect(() => {
    const el = ref.current;
    const g = el?.getContext('2d');
    let n = 0;
    const paint = () => {
      if (!el || !g || !el.clientWidth) return;
      const k = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round(el.clientWidth * k);
      el.height = Math.round(el.clientHeight * k);
      const mine = ++n;
      const view = p.focus ? buildView(p.c, el.clientWidth / el.clientHeight) : { x: LAWN_ORIGIN, y: LAWN_ORIGIN, w: LAWN_PX, h: LAWN_PX };
      void drawLawn(g, p.day, p.c, view, () => mine === n);
    };
    paint();
    const ro = new ResizeObserver(paint);
    if (el) ro.observe(el);
    return () => {
      n = -1;
      ro.disconnect();
    };
  }, [sig]);
  return <canvas ref={ref} class="lawn-pic" aria-hidden="true" />;
}
