// Sandbox build generator: given the current build and a number of zombies, it
// adds to the build until a raid of that many zombies is cleared without the
// house being touched, checking every attempt by running the real sim.
//
// How it builds: it runs the raid and counts how much zombie traffic crosses
// each tile (with extra weight on the route of whichever zombie reached the
// house). Then it puts saw blades on the busiest open tiles of those routes, each
// with power: either a live wire already beside it, or a short spur of wire to a
// lever switched on (levers power any number of parts, and don't use an inlet
// slot). Saws don't block, so the zombies keep their routes and walk through more
// and more blades, until a run comes back clean. Since the sim is deterministic,
// the same wave in the sandbox plays out exactly as it did here.

import { GRID, TILE_COUNT, edgeDistance, inLawn, key } from '../grid';
import { buildSchedule, createSim, powerPreview, step } from '../sim';
import type { Contraption } from '../types/build';
import type { DayConfig, SpawnSpec } from '../types/day';
import { checkHouse, eraseAt, occupantAt, placeHouse, placePart, placeWall, placeWires } from './rules';

/** The spawn spec for a wave of `n` shamblers, in the day's pattern (groups from every side). */
export function waveSpawns(day: DayConfig, n: number): SpawnSpec {
  return { ...day.spawns, seed: `${day.spawns.seed}:wave${n}`, zombies: [{ type: 'shambler', count: n }] };
}

/** The day the generator (and a sandbox wave) runs on: long enough for the whole wave. */
export function waveDay(day: DayConfig, n: number): DayConfig {
  const s = waveSpawns(day, n);
  const groups = Math.ceil(n / Math.max(1, s.groupMin));
  const needs = Math.ceil((s.firstStep + groups * s.groupGap) / 10) + 60;
  return { ...day, spawns: s, raidMaxSeconds: Math.max(day.raidMaxSeconds, needs) };
}

export interface RunReport {
  won: boolean;
  killed: number;
  total: number;
  /** Zombie-steps spent on each tile. */
  traffic: Float32Array;
  /** Tiles the zombie that reached the house walked over. */
  breach: Set<number>;
}

/** Runs the wave against a build and reports what happened. */
export function runWave(day: DayConfig, c: Contraption, n: number): RunReport {
  const d = waveDay(day, n);
  const st = createSim(d, c, { schedule: buildSchedule(d.spawns) });
  const traffic = new Float32Array(TILE_COUNT);
  const walked = new Map<number, Set<number>>();
  while (st.outcome === 'running') {
    step(st);
    for (const z of st.zombies) {
      if (z.dead || z.ext.enter) continue;
      const x = Math.floor(z.x);
      const y = Math.floor(z.y);
      if (!inLawn(x, y)) continue;
      const k = key(x, y);
      traffic[k] = (traffic[k] ?? 0) + 1;
      let w = walked.get(z.id);
      if (!w) walked.set(z.id, (w = new Set()));
      w.add(k);
    }
  }
  const breachBy = st.stats.breachBy;
  return {
    won: st.outcome === 'won',
    killed: st.stats.killed,
    total: n,
    traffic,
    breach: breachBy !== null ? (walked.get(breachBy) ?? new Set()) : new Set(),
  };
}

export interface GenProgress {
  attempt: number;
  report: RunReport;
  c: Contraption;
  done: boolean;
}

/** Inside the lawn and off its edge row: zombies walk in over the edge tiles, so nothing goes there. */
function inner(x: number, y: number): boolean {
  return inLawn(x, y) && edgeDistance(x, y) >= 1;
}

const N4: [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** Where the house goes if there isn't one yet: the open tile nearest the middle. */
function centreHouse(day: DayConfig, c: Contraption): Contraption {
  if (c.house) return c;
  const mid = (GRID - 1) / 2;
  const tiles: [number, number][] = [];
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) tiles.push([x, y]);
  tiles.sort((a, b) => Math.hypot(a[0] - mid, a[1] - mid) - Math.hypot(b[0] - mid, b[1] - mid));
  for (const [x, y] of tiles) {
    if (checkHouse(day, c, x, y) || edgeDistance(x, y) < 4) continue;
    const r = placeHouse(day, c, x, y);
    if (r.ok) return r.c;
  }
  return c;
}

/**
 * The core of the defence, in rings around the house (only on open tiles):
 *   ring 1: saw blades (the last thing before the door)
 *   ring 2: a loop of wire, with a lever switched on at each corner
 *   ring 3: saw blades, fed by ring 2 (stone walls on the corners, which no wire reaches)
 *   ring 4: another wire loop with corner levers
 *   ring 5: saw blades fed by ring 4 (walls on the corners)
 * so every zombie walks through three rings of spinning blades.
 */
export function fortress(day: DayConfig, c: Contraption, rings = 5): Contraption {
  if (!c.house) return c;
  const hx = c.house.x;
  const hy = c.house.y;
  const ring = (d: number) => {
    const out: [number, number, boolean][] = [];
    for (let dy = -d; dy <= d; dy++)
      for (let dx = -d; dx <= d; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === d) out.push([hx + dx, hy + dy, Math.abs(dx) === d && Math.abs(dy) === d]);
    return out;
  };
  let next = c;
  const open = (x: number, y: number) => inner(x, y) && occupantAt(day, next, x, y).kind === 'empty';
  const put = (r: { ok: true; c: Contraption } | { ok: false }) => {
    if (r.ok) next = r.c;
  };
  for (let d = 1; d <= rings; d++) {
    const wireRing = d % 2 === 0;
    for (const [x, y, corner] of ring(d)) {
      if (!open(x, y)) continue;
      if (wireRing) put(corner ? placePart(day, next, 'latch', x, y, 0, { on: 1 }) : placeWires(day, next, [{ x, y }]));
      else if (corner && d > 1) put(placeWall(day, next, 'stone', x, y));
      else put(placePart(day, next, 'saw_blade', x, y));
    }
  }
  return next;
}

/** How many saw blades have power. */
function poweredSaws(day: DayConfig, c: Contraption): number {
  const pv = powerPreview(day, c);
  return c.parts.filter((p) => p.type === 'saw_blade' && (pv.inputs.get(p.id)?.c ?? 0) > 0).length;
}

/**
 * Adds one powered saw on tile (x, y): fed by a live wire beside it if there is
 * one, else by a new wire spur to a lever that's switched on. `quiet(k)` ranks
 * tiles for the wire and lever (lower = fewer zombies walk there). Null if it
 * doesn't fit.
 */
function addSaw(day: DayConfig, c: Contraption, x: number, y: number, live: Uint8Array, quiet: (k: number) => number): Contraption | null {
  const empty = (tx: number, ty: number) => inner(tx, ty) && occupantAt(day, c, tx, ty).kind === 'empty';
  // A busy wire tile (zombies stand on it, say, punching a wall) can become a saw,
  // as long as every saw that had power still has it and the new one gets some.
  if (inner(x, y) && occupantAt(day, c, x, y).kind === 'wire') {
    const before = poweredSaws(day, c);
    const e = eraseAt(day, c, x, y);
    if (!e.ok) return null;
    const p = placePart(day, e.c, 'saw_blade', x, y);
    if (!p.ok) return null;
    return poweredSaws(day, p.c) > before ? p.c : null;
  }
  if (!empty(x, y)) return null;
  const placed = placePart(day, c, 'saw_blade', x, y);
  if (!placed.ok) return null;
  let next = placed.c;
  // already a live wire beside it: nothing else needed
  if (N4.some(([dx, dy]) => inLawn(x + dx, y + dy) && (live[key(x + dx, y + dy)] ?? 0) > 0)) return next;
  const byQuiet = (tiles: [number, number][]) => tiles.sort((a, b) => quiet(key(a[0], a[1])) - quiet(key(b[0], b[1])));
  const spots = byQuiet(N4.map(([dx, dy]) => [x + dx, y + dy] as [number, number]).filter(([tx, ty]) => empty(tx, ty)));
  for (const [wx, wy] of spots) {
    const lever = byQuiet(
      N4.map(([dx, dy]) => [wx + dx, wy + dy] as [number, number]).filter(
        ([lx, ly]) => !(lx === x && ly === y) && inner(lx, ly) && occupantAt(day, next, lx, ly).kind === 'empty',
      ),
    )[0];
    if (!lever) continue;
    const w = placeWires(day, next, [{ x: wx, y: wy }]);
    if (!w.ok) continue;
    const l = placePart(day, w.c, 'latch', lever[0], lever[1], 0, { on: 1 });
    if (!l.ok) continue;
    next = l.c;
    return next;
  }
  return null;
}

/**
 * Builds up a defence against `n` zombies, one attempt per call of the returned
 * iterator's next() (so the caller can keep its page responsive between them).
 * Stops when a run is won, or after `maxAttempts`.
 */
export function* generateDefence(day: DayConfig, base: Contraption, n: number, maxAttempts = 60): Generator<GenProgress, GenProgress> {
  let c = centreHouse(day, base);
  // Start from the fortress unless it's already strong enough without it.
  if (!runWave(day, c, n).won) c = fortress(day, c);
  let last: GenProgress | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (!c.house) break;
    const report = runWave(day, c, n);
    last = { attempt, report, c, done: report.won };
    if (report.won) return last;
    yield last;
    // Rank the open tiles by traffic, the breaching zombie's route counting triple.
    const score = (k: number) => (report.traffic[k] ?? 0) * (report.breach.has(k) ? 3 : 1);
    const hk = key(c.house.x, c.house.y);
    const tiles: number[] = [];
    for (let k = 0; k < TILE_COUNT; k++) if (k !== hk && (report.traffic[k] ?? 0) > 0) tiles.push(k);
    tiles.sort((a, b) => score(b) - score(a));
    // More saws per attempt the more zombies got through.
    const want = Math.min(8, 2 + Math.floor((report.total - report.killed) / 4));
    let added = 0;
    for (const k of tiles) {
      if (added >= want) break;
      const x = k % GRID;
      const y = (k - x) / GRID;
      const live = powerPreview(day, c).powerC;
      const next = addSaw(day, c, x, y, live, (q) => report.traffic[q] ?? 0);
      if (next) {
        c = next;
        added++;
      }
    }
    if (!added) break; // nowhere left to put anything
  }
  const report = last?.report ?? runWave(day, c, n);
  return { attempt: last?.attempt ?? 0, report, c, done: report.won };
}
