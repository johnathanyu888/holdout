// A picture of a build on its night's lawn, drawn from the saved run (nothing's stored but the
// build): the ground, rocks and trees, wires, walls, parts and the house.

import { useEffect, useRef } from 'preact/hooks';
import { workingFixtures } from '@shared/build/fixtures';
import { GRID } from '@shared/grid';
import { type Run, dayForRun } from '@shared/run';
import { icon } from './icons';

const GROUND: Record<string, [string, string]> = {
  meadow: ['#6fa04a', '#679844'],
  orchard: ['#b9a04a', '#ae9542'],
  graveyard: ['#5c6b52', '#55644c'],
  canyon: ['#c98a58', '#c0814f'],
  snow: ['#dfe9f0', '#d3dfe8'],
  swamp: ['#56683f', '#4f6139'],
  blight: ['#5b4a78', '#54436f'],
};
const T = 32;

const pics = new Map<string, Promise<HTMLImageElement>>();
function pic(name: string): Promise<HTMLImageElement> {
  let p = pics.get(name);
  if (!p) {
    p = new Promise((ok) => {
      const im = new Image();
      im.onload = im.onerror = () => ok(im);
      im.src = icon(name).replace('_icon', '');
    });
    pics.set(name, p);
  }
  return p;
}

async function draw(g: CanvasRenderingContext2D, run: Run, live: () => boolean): Promise<void> {
  const day = dayForRun(run);
  const scene = day.scene ?? 'meadow';
  const [a, b] = GROUND[scene] as [string, string];
  const c = run.build;
  const names = new Set(['home', 'power_inlet', ...c.parts.map((p) => p.type), ...(day.fixtures ?? []).map((f) => f.type)]);
  const got = new Map<string, HTMLImageElement>();
  await Promise.all([...names].map(async (n) => got.set(n, await pic(n))));
  if (!live()) return;
  // close in on the build (a tile and a half round it), in the picture's own shape
  const all = [...c.parts, ...c.wires, ...c.walls, ...(c.house ? [c.house] : [])];
  const xs = all.map((t) => t.x);
  const ys = all.map((t) => t.y);
  const m = 1.5;
  let x0 = Math.min(...xs) - m;
  let y0 = Math.min(...ys) - m;
  let w0 = Math.max(...xs) + 1 + m - x0;
  let h0 = Math.max(...ys) + 1 + m - y0;
  const ratio = g.canvas.width / g.canvas.height;
  if (w0 / h0 < ratio) {
    x0 -= (h0 * ratio - w0) / 2;
    w0 = h0 * ratio;
  } else {
    y0 -= (w0 / ratio - h0) / 2;
    h0 = w0 / ratio;
  }
  // (kept on the lawn, if it fits on it)
  const keep = (at: number, size: number) => (size >= GRID ? (GRID - size) / 2 : Math.max(0, Math.min(GRID - size, at)));
  x0 = keep(x0, w0);
  y0 = keep(y0, h0);
  const k = g.canvas.width / (w0 * T);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#12171e';
  g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  g.setTransform(k, 0, 0, k, -x0 * T * k, -y0 * T * k);
  for (let y = -8; y < GRID + 8; y++)
    for (let x = -8; x < GRID + 8; x++) {
      g.fillStyle = (x + y) & 1 ? a : b;
      g.fillRect(x * T, y * T, T, T);
    }
  // off the lawn, darker
  g.fillStyle = 'rgba(8, 12, 16, 0.5)';
  g.beginPath();
  g.rect(-8 * T, -8 * T, (GRID + 16) * T, (GRID + 16) * T);
  g.rect(0, 0, GRID * T, GRID * T);
  g.fill('evenodd');
  const at = (n: string, x: number, y: number, size = 1.15, rot = 0, dim = 1) => {
    const im = got.get(n);
    if (!im?.naturalWidth) return;
    g.save();
    g.globalAlpha = dim;
    g.translate((x + 0.5) * T, (y + 0.5) * T);
    g.rotate((rot * Math.PI) / 2);
    g.drawImage(im, (-T * size) / 2, (-T * size) / 2, T * size, T * size);
    g.restore();
  };
  const round = (x: number, y: number, w: number, h: number, r: number, fill: string) => {
    g.fillStyle = fill;
    g.strokeStyle = '#25282c';
    g.lineWidth = 2.5;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
    g.stroke();
  };
  for (const o of day.obstacles ?? []) {
    const w = (o.w ?? 1) * T;
    const h = (o.h ?? 1) * T;
    if (o.type === 'rock') round(o.x * T + 3, o.y * T + 4, w - 6, h - 8, 12, '#9a9fa3');
    else {
      g.fillStyle = scene === 'orchard' ? '#d0752f' : scene === 'snow' ? '#6f93a5' : scene === 'blight' ? '#a04a8e' : '#3f7a3c';
      g.strokeStyle = '#25282c';
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(o.x * T + w / 2, o.y * T + h / 2, Math.min(w, h) * 0.46, 0, 7);
      g.fill();
      g.stroke();
    }
  }
  // wires: joined to each other and to what they touch
  const wires = new Set(c.wires.map((w) => w.y * GRID + w.x));
  const ends = new Set([...c.parts, ...workingFixtures(day), day.inlet].map((p) => p.y * GRID + p.x));
  for (const [width, colour] of [[10, '#25282c'], [5.5, '#d9823b']] as const) {
    g.strokeStyle = colour;
    g.lineWidth = width;
    g.lineCap = 'round';
    for (const w of c.wires)
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
        const k = (w.y + dy) * GRID + w.x + dx;
        const join = wires.has(k) || ends.has(k);
        g.beginPath();
        g.moveTo((w.x + 0.5) * T, (w.y + 0.5) * T);
        g.lineTo((w.x + 0.5 + (join ? dx * 0.5 : 0)) * T, (w.y + 0.5 + (join ? dy * 0.5 : 0)) * T);
        g.stroke();
      }
  }
  for (const w of c.walls) round(w.x * T + 2, w.y * T + 2, T - 4, T - 4, 5, w.material === 'wood' ? '#a8723c' : '#98a0a8');
  at('power_inlet', day.inlet.x, day.inlet.y);
  for (const f of day.fixtures ?? []) at(f.type, f.x, f.y, 1.15, f.rot, f.broken ? 0.4 : 1);
  for (const p of c.parts) at(p.type, p.x, p.y, 1.15, p.rot);
  if (c.house) at('home', c.house.x, c.house.y, 1.4);
}

export function BuildMap(p: { run: Run }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let on = true;
    const el = ref.current;
    const g = el?.getContext('2d');
    const paint = () => {
      if (!el || !g || !el.clientWidth || !el.clientHeight) return;
      const k = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round(el.clientWidth * k);
      el.height = Math.round(el.clientHeight * k);
      void draw(g, p.run, () => on);
    };
    const ro = new ResizeObserver(paint);
    if (el) ro.observe(el);
    return () => {
      on = false;
      ro.disconnect();
    };
  }, [p.run]);
  return <canvas ref={ref} class="build-map" role="img" aria-label="The build, from above" />;
}
