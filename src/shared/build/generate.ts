// Build generator (sandbox): with only the day's own kit and materials, finds the
// smallest build it can that clears a wave of n zombies without the house being
// touched. Every attempt is checked by running the real sim, which is
// deterministic, so a build that wins here wins the same way when you press Fight.
//
// How it searches:
//   1. Funnels. It tries the open map, and walls ringed round the house (2 or 3
//      tiles out) with one gap, on each side in turn: every zombie then has to
//      come through that gap, so a few traps can cover them all.
//   2. Traps where they walk. For each funnel it runs the raid, counts how many
//      zombie-steps land on each tile, and puts saws (then spikes) on the busiest
//      open tiles. Each trap gets power the cheap way: a pressure plate just up
//      the path from it (with a tile of wire between), so it only runs, and only
//      wears, while zombies come by; failing that, the lever.
//      Then it runs the raid again and repeats until it's cleared or the kit
//      runs out.
//   3. Smallest wins. Of the funnels that clear the wave, it keeps the one that
//      uses the fewest things, then takes away every part, wire and wall the win
//      doesn't need, re-checking each removal with the sim.

import { GRID, TILE_COUNT, edgeDistance, inLawn, key } from '../grid';
import { buildSchedule, createSim, hasPartDef, partDef, powerPreview, step } from '../sim';
import type { Contraption } from '../types/build';
import type { DayConfig, SpawnSpec } from '../types/day';
import { WALL_COST, checkHouse, eraseAt, occupantAt, placeHouse, placePart, placeWall, placeWires, remaining } from './rules';

/**
 * The spawn spec for a wave of `n` zombies in the day's pattern (groups from every
 * side), with the day's mix of types scaled to `n` (all shamblers if it has none).
 */
export function waveSpawns(day: DayConfig, n: number): SpawnSpec {
  const groups = day.spawns.zombies.filter((g) => g.count > 0);
  const total = groups.reduce((a, g) => a + g.count, 0);
  let zombies = [{ type: 'shambler', count: n }];
  if (total > 0) {
    zombies = groups.map((g) => ({ type: g.type, count: Math.round((g.count / total) * n) }));
    const off = n - zombies.reduce((a, g) => a + g.count, 0);
    (zombies[0] as { count: number }).count += off; // rounding leftovers go to the first type
  }
  return { ...day.spawns, seed: `${day.spawns.seed}:wave${n}`, zombies: zombies.filter((g) => g.count > 0) };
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
  /** Distance to the house along the zombies' paths, per tile (bigger = further up the path). */
  field: Int32Array;
}

const runWaveOn = (day: DayConfig, c: Contraption, n: number, exact?: boolean) => runWave(day, c, n, exact);

/** Runs the wave against a build and reports what happened. */
export function runWave(day: DayConfig, c: Contraption, n: number, exact = false): RunReport {
  const d = exact ? day : waveDay(day, n);
  const st = createSim(d, c, { schedule: buildSchedule(d.spawns) });
  const traffic = new Float32Array(TILE_COUNT);
  step(st);
  const field = Int32Array.from(st.field);
  while (st.outcome === 'running') {
    step(st);
    for (const z of st.zombies) {
      if (z.dead || z.ext.enter) continue;
      const x = Math.floor(z.x);
      const y = Math.floor(z.y);
      if (!inLawn(x, y)) continue;
      const k = key(x, y);
      traffic[k] = (traffic[k] ?? 0) + 1;
    }
  }
  return { won: st.outcome === 'won', killed: st.stats.killed, total: n, traffic, field };
}

export interface GenProgress {
  /** Sim runs so far. */
  attempt: number;
  /** What it's doing, in a few words. */
  stage: string;
  report: RunReport;
  c: Contraption;
  /** Finished, and the build clears the wave. */
  done: boolean;
}

/** Things a build uses (parts, wire tiles, walls): what the generator keeps small. */
export function buildSize(c: Contraption): number {
  return c.parts.length + c.wires.length + c.walls.length;
}

/** Floor traps left, best first: saws, crushers (which need a plate of their own), spikes. */
const floorTraps = (left: Record<string, number>): string[] => ['saw_blade', 'crusher', 'spike_floor'].filter((t) => (left[t] ?? 0) > 0);
/** The floor trap to use next. */
const floorTrap = (left: Record<string, number>, crushers = true): string | null => floorTraps(left).find((t) => crushers || t !== 'crusher') ?? null;

/** Will this part get power (the inlet's slots, a lever, a plate that has power for it)? */
function runs(day: DayConfig, c: Contraption, id: number): boolean {
  const pv = powerPreview(day, c);
  return pv.loaded.includes(id) || pv.leverPowered.includes(id) || pv.otherFed.includes(id);
}

const N4: [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** Inside the lawn and off its edge row: zombies walk in over the edge tiles, so nothing goes there. */
function inner(x: number, y: number): boolean {
  return inLawn(x, y) && edgeDistance(x, y) >= 1;
}

const isEmpty = (day: DayConfig, c: Contraption, x: number, y: number) => inner(x, y) && occupantAt(day, c, x, y).kind === 'empty';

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
 * Walls ringed round the house, `r` tiles out, with one gap on side `side`
 * (0 N, 1 E, 2 S, 3 W). Stone goes beside the gap (where the crowd presses),
 * wood elsewhere, while there's material. Null if it can't close the ring.
 */
function funnel(day: DayConfig, c: Contraption, r: number, side: number): Contraption | null {
  if (!c.house) return null;
  const [gx, gy] = N4[side] as [number, number];
  const gap = { x: c.house.x + gx * r, y: c.house.y + gy * r };
  const ring: { x: number; y: number; near: number }[] = [];
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = c.house.x + dx;
      const y = c.house.y + dy;
      if (x === gap.x && y === gap.y) continue;
      ring.push({ x, y, near: Math.abs(x - gap.x) + Math.abs(y - gap.y) });
    }
  ring.sort((a, b) => a.near - b.near);
  let next = c;
  for (const t of ring) {
    const o = inLawn(t.x, t.y) ? occupantAt(day, next, t.x, t.y).kind : 'edge';
    if (o === 'rock' || o === 'fixture' || o === 'wall') continue; // already solid
    if (o !== 'empty' || !inner(t.x, t.y)) return null; // can't close it here
    const left = remaining(day, next).materials;
    const mat = left.stone >= WALL_COST && t.near <= 2 ? 'stone' : left.wood >= WALL_COST ? 'wood' : left.stone >= WALL_COST ? 'stone' : null;
    if (!mat) return null;
    const w = placeWall(day, next, mat, t.x, t.y);
    if (!w.ok) return null;
    next = w.c;
  }
  // the gap itself has to be open ground
  return isEmpty(day, next, gap.x, gap.y) ? next : null;
}

/**
 * A kill lane: the walled ring 2 tiles out (gap on `side`), plus a lane walled on
 * both sides running out from the gap, so every zombie walks one straight line of
 * tiles into the house. Along that line, counting out from the house: traps on
 * the odd tiles, pressure plates on the even ones (the gap is a plate). Each plate
 * touches the trap either side of it, so the zombie stepping on it switches on
 * the trap it's about to cross and the one it just left, and nothing runs (or
 * wears) between waves. No wire at all.
 */
function killLane(day: DayConfig, c: Contraption, side: number): Contraption | null {
  const ring = funnel(day, c, 2, side);
  if (!ring || !ring.house) return null;
  let next: Contraption = ring;
  const house = ring.house;
  const [dx, dy] = N4[side] as [number, number];
  const hx = house.x;
  const hy = house.y;
  // the lane's walls, out from the ring, while there's room and material
  let len = 2;
  for (let k = 3; ; k++) {
    const x = hx + dx * k;
    const y = hy + dy * k;
    if (!isEmpty(day, next, x, y)) break;
    let ok = true;
    for (const sgn of [-1, 1]) {
      const wx = x + -dy * sgn;
      const wy = y + dx * sgn;
      const o = inLawn(wx, wy) ? occupantAt(day, next, wx, wy).kind : 'edge';
      if (o === 'wall' || o === 'rock' || o === 'fixture') continue;
      const left = remaining(day, next).materials;
      const mat = left.stone >= WALL_COST ? 'stone' : left.wood >= WALL_COST ? 'wood' : null;
      const w = mat && inner(wx, wy) && o === 'empty' ? placeWall(day, next, mat, wx, wy) : null;
      if (!w || !w.ok) {
        ok = false;
        break;
      }
      next = w.c;
    }
    if (!ok) break;
    len = k;
  }
  // traps on odd tiles (spikes nearest the door, then saws), plates on even ones
  for (let k = 1; k <= len + 1; k++) {
    const x = hx + dx * k;
    const y = hy + dy * k;
    if (!isEmpty(day, next, x, y)) break;
    const left = remaining(day, next).parts;
    let type: string | null;
    if (k % 2 === 0) type = (left.pressure_plate ?? 0) > 0 ? 'pressure_plate' : null;
    else if (k === 1) type = (left.spike_floor ?? 0) > 0 ? 'spike_floor' : (left.saw_blade ?? 0) > 0 ? 'saw_blade' : null;
    else type = floorTrap(left);
    if (!type) break;
    const p = placePart(day, next, type, x, y);
    if (!p.ok) break;
    next = p.c;
  }
  return next;
}

/** Wire tiles joined (through other wire) to something that makes power: a plate, a lever, a battery or the inlet. */
function feedingWires(day: DayConfig, c: Contraption): Set<number> {
  const wires = new Set(c.wires.map((w) => key(w.x, w.y)));
  const sources = [
    key(day.inlet.x, day.inlet.y),
    ...c.parts.filter((p) => p.type === 'pressure_plate' || p.type === 'latch' || p.type === 'battery').map((p) => key(p.x, p.y)),
  ];
  const out = new Set<number>();
  const queue: number[] = [];
  const visit = (x: number, y: number) => {
    const k = key(x, y);
    if (inLawn(x, y) && wires.has(k) && !out.has(k)) {
      out.add(k);
      queue.push(k);
    }
  };
  for (const s of sources) {
    const sx = s % GRID;
    const sy = (s - sx) / GRID;
    for (const [dx, dy] of N4) visit(sx + dx, sy + dy);
  }
  while (queue.length) {
    const k = queue.pop() as number;
    const x = k % GRID;
    const y = (k - x) / GRID;
    for (const [dx, dy] of N4) visit(x + dx, y + dy);
  }
  return out;
}

/**
 * Puts one powered trap on (x, y): a saw if any are left, else spikes. Power, in
 * order of preference (cheapest first): a powered wire or a plate/lever already
 * touching it; a new plate touching it, on the tile just up the path (so it runs
 * only while zombies come); the same with a tile of wire between; the lever
 * (switched on) touching it, or one wire away. Null if it can't.
 */
function addTrap(day: DayConfig, c: Contraption, x: number, y: number, rep: RunReport, wired = false): Contraption | null {
  if (!isEmpty(day, c, x, y)) return null;
  const left = remaining(day, c).parts;
  for (const type of floorTraps(left)) {
    const r = addTrapOf(day, c, type, x, y, rep, wired);
    if (r) return r;
  }
  return null;
}

function addTrapOf(day: DayConfig, c: Contraption, type: string, x: number, y: number, rep: RunReport, wired: boolean): Contraption | null {
  const placed = placePart(day, c, type, x, y);
  if (!placed.ok) return null;
  const next = placed.c;
  const id = c.nextId;
  const fed = feedingWires(day, next);
  if (N4.some(([dx, dy]) => fed.has(key(x + dx, y + dy))) && runs(day, next, id)) return next;
  const SOURCES = ['pressure_plate', 'latch', 'battery'];
  if (!wired && N4.some(([dx, dy]) => next.parts.some((p) => p.x === x + dx && p.y === y + dy && SOURCES.includes(p.type))) && runs(day, next, id)) return next;
  const traffic = (k: number) => rep.traffic[k] ?? 0;
  const up = (k: number) => rep.field[k] ?? 0;
  const here = up(key(x, y));
  const besideTrap = N4.map(([dx, dy]) => [x + dx, y + dy] as [number, number]).filter(([sx, sy]) => isEmpty(day, next, sx, sy));
  // a plate touching it, up the path
  if (!wired && (remaining(day, next).parts.pressure_plate ?? 0) > 0) {
    const plate = besideTrap
      .filter(([sx, sy]) => up(key(sx, sy)) > here && traffic(key(sx, sy)) > 0)
      .sort((a, b) => traffic(key(b[0], b[1])) - traffic(key(a[0], a[1])))[0];
    if (plate) {
      const p = placePart(day, next, 'pressure_plate', plate[0], plate[1]);
      if (p.ok && runs(day, p.c, id)) return p.c;
    }
  }
  // the wire tile beside the trap: the quietest one
  const spots = N4.map(([dx, dy]) => [x + dx, y + dy] as [number, number])
    .filter(([wx, wy]) => isEmpty(day, next, wx, wy))
    .sort((a, b) => traffic(key(a[0], a[1])) - traffic(key(b[0], b[1])));
  for (const [wx, wy] of spots) {
    const w = placeWires(day, next, [{ x: wx, y: wy }]);
    if (!w.ok) continue;
    const around = N4.map(([dx, dy]) => [wx + dx, wy + dy] as [number, number]).filter(
      ([sx, sy]) => !(sx === x && sy === y) && isEmpty(day, w.c, sx, sy),
    );
    const rest = remaining(day, w.c).parts;
    // a plate up the path, on the busiest tile there
    if ((rest.pressure_plate ?? 0) > 0) {
      const plate = around
        .filter(([sx, sy]) => up(key(sx, sy)) > here && traffic(key(sx, sy)) > 0)
        .sort((a, b) => traffic(key(b[0], b[1])) - traffic(key(a[0], a[1])))[0];
      if (plate) {
        const p = placePart(day, w.c, 'pressure_plate', plate[0], plate[1]);
        if (p.ok && runs(day, p.c, id)) return p.c;
      }
    }
    // else the lever: touching the trap if there's room, else beside this wire
    if ((rest.latch ?? 0) > 0) {
      const touch = wired ? undefined : besideTrap.filter(([sx, sy]) => isEmpty(day, next, sx, sy)).sort((a, b) => traffic(key(a[0], a[1])) - traffic(key(b[0], b[1])))[0];
      if (touch) {
        const l = placePart(day, next, 'latch', touch[0], touch[1], 0, { on: 1 });
        if (l.ok && runs(day, l.c, id)) return l.c;
      }
      const spot = around.sort((a, b) => traffic(key(a[0], a[1])) - traffic(key(b[0], b[1])))[0];
      if (spot) {
        const l = placePart(day, w.c, 'latch', spot[0], spot[1], 0, { on: 1 });
        if (l.ok && runs(day, l.c, id)) return l.c;
      }
    }
  }
  return null;
}

/** A circuit build has at least this share of its traps powered through wire. */
export const WIRED_SHARE = 0.7;

/** Share of the build's traps that sit next to a wire carrying power from a source (0 if it has no traps). */
export function wiredShare(day: DayConfig, c: Contraption): number {
  const traps = c.parts.filter((p) => hasPartDef(p.type) && partDef(p.type).kind === 'action');
  if (!traps.length) return 0;
  const fed = feedingWires(day, c);
  return traps.filter((t) => N4.some(([dx, dy]) => fed.has(key(t.x + dx, t.y + dy)))).length / traps.length;
}

/**
 * A wired kill lane: the walled ring 2 tiles out (gap on `side`), then a lane out
 * from the gap that zombies walk single file over a row of traps. Beside the lane
 * runs a line of wire (walled on its far side), touching every trap, fed at the
 * far end by the lever (switched on): one circuit powering the whole row (a crusher
 * in it has a plate of its own, the tile before it). Inside the ring: a trap by the door and a plate in the gap that
 * touches it and the first lane trap.
 */
function wiredLane(day: DayConfig, c: Contraption, side: number, r = 2): Contraption | null {
  const ring = funnel(day, c, r, side);
  if (!ring || !ring.house) return null;
  let next: Contraption = ring;
  const [dx, dy] = N4[side] as [number, number];
  const [px, py] = [-dy, dx];
  const hx = ring.house.x;
  const hy = ring.house.y;
  const at = (k: number, off: number) => ({ x: hx + dx * k + px * off, y: hy + dy * k + py * off });
  const wall = (t: { x: number; y: number }): boolean => {
    const o = inLawn(t.x, t.y) ? occupantAt(day, next, t.x, t.y).kind : 'edge';
    if (o === 'wall' || o === 'rock' || o === 'fixture') return true;
    if (o !== 'empty' || !inner(t.x, t.y)) return false;
    const left = remaining(day, next).materials;
    const mat = left.stone >= WALL_COST ? 'stone' : left.wood >= WALL_COST ? 'wood' : null;
    const w = mat ? placeWall(day, next, mat, t.x, t.y) : null;
    if (!w || !w.ok) return false;
    next = w.c;
    return true;
  };
  // the lane: path (off 0), wire (off +1), walls either side (off -1 and +2)
  let len = r;
  for (let k = r + 1; k < GRID; k++) {
    const p = at(k, 0);
    const w = at(k, 1);
    if (!isEmpty(day, next, p.x, p.y) || !isEmpty(day, next, w.x, w.y)) break;
    const before = next;
    if (!wall(at(k, -1)) || !wall(at(k, 2))) {
      next = before;
      break;
    }
    const wr = placeWires(day, next, [w]);
    if (!wr.ok) {
      next = before;
      break;
    }
    next = wr.c;
    len = k;
  }
  if (len < r + 3) return null;
  // the feed at the far end of the wire: the lever (past the end, or on the last wire
  // tile if that's blocked)
  let end = at(len + 1, 1);
  const left = remaining(day, next).parts;
  if ((left.latch ?? 0) <= 0) return null;
  {
    if (!isEmpty(day, next, end.x, end.y)) {
      end = at(len, 1);
      const e = eraseAt(day, next, end.x, end.y);
      if (!e.ok) return null;
      next = e.c;
    }
    const l = placePart(day, next, 'latch', end.x, end.y, 0, { on: 1 });
    if (!l.ok) return null;
    next = l.c;
  }
  // traps down the lane (saws first, nearest the door first), then the door trap and the gap's plate
  // (how many tiles it took: a crusher takes two, with the plate that works it; 0: none left)
  const trapAt = (k: number, pairs = true): number => {
    const t = at(k, 0);
    const p = at(k + 1, 0);
    const l = remaining(day, next).parts;
    const pair = pairs && (l.pressure_plate ?? 0) > 0 && isEmpty(day, next, p.x, p.y);
    const type = floorTrap(l, pair);
    if (!type || !isEmpty(day, next, t.x, t.y)) return 0;
    const r = placePart(day, next, type, t.x, t.y);
    if (!r.ok) return 0;
    const plate = type === 'crusher' ? placePart(day, r.c, 'pressure_plate', p.x, p.y) : r;
    if (!plate.ok) return 0;
    next = plate.c;
    return type === 'crusher' ? 2 : 1;
  };
  for (let k = r + 1; k <= len; ) {
    const n = trapAt(k);
    if (!n) break;
    k += n;
  }
  // a mortar, Tesla coil, wrecking ball or flamethrower in the kit is solid: it stands in for a stretch of the outer
  // wall, on the wire (so the circuit runs it too), nearest the house first
  // (a flamethrower faces across the lane)
  const acrossX = -px;
  const acrossY = -py;
  const facing = (acrossX === 1 ? 0 : acrossY === 1 ? 1 : acrossX === -1 ? 2 : 3) as 0 | 1 | 2 | 3;
  for (const type of ['flame_vent', 'wrecking_ball', 'mortar', 'tesla_coil']) {
    for (let k = r + 1; k <= len && (remaining(day, next).parts[type] ?? 0) > 0; k++) {
      const o = at(k, 2);
      const w = at(k, 1);
      if (!inLawn(o.x, o.y) || occupantAt(day, next, o.x, o.y).kind !== 'wall' || occupantAt(day, next, w.x, w.y).kind !== 'wire') continue;
      const e = eraseAt(day, next, o.x, o.y);
      const p = e.ok ? placePart(day, e.c, type, o.x, o.y, type === 'flame_vent' ? facing : 0) : null;
      if (p?.ok) next = p.c;
    }
  }
  // ring 2 out: a trap by the door, and a plate in the gap touching it and the first lane trap
  if (r === 2 && trapAt(1, false)) {
    const g = at(2, 0);
    if ((remaining(day, next).parts.pressure_plate ?? 0) > 0 && isEmpty(day, next, g.x, g.y)) {
      const r = placePart(day, next, 'pressure_plate', g.x, g.y);
      if (r.ok) next = r.c;
    }
  }
  return next;
}

/**
 * Wired lanes to try: with the house already placed, one per side; with no house yet,
 * the house goes near one edge so its lane can run a long way across the lawn
 * (longest lanes first).
 */
function wiredLanes(day: DayConfig, base: Contraption): { name: string; c: Contraption | null }[] {
  const empty: Contraption = { house: base.house, parts: [], wires: [], walls: [], nextId: base.nextId };
  if (base.house)
    return [0, 1, 2, 3].flatMap((s) =>
      [2, 1].map((r) => ({ name: `wired lane ${'NESW'[s]}, ring ${r}`, c: wiredLane(day, empty, s, r) })),
    );
  const out: { name: string; c: Contraption; len: number }[] = [];
  const far = GRID - 1 - 4;
  for (let s = 0; s < 4; s++) {
    const [dx, dy] = N4[s] as [number, number];
    for (let along = 3; along <= GRID - 4; along++) {
      // lane heads in direction s, so the house sits 4 in from the opposite edge
      const hx = dx === 0 ? along : dx > 0 ? 4 : far;
      const hy = dy === 0 ? along : dy > 0 ? 4 : far;
      if (checkHouse(day, empty, hx, hy)) continue;
      const h = placeHouse(day, empty, hx, hy);
      for (const r of [2, 1]) {
        const c = h.ok ? wiredLane(day, h.c, s, r) : null;
        if (c) out.push({ name: `wired lane ${'NESW'[s]} from ${hx},${hy}, ring ${r}`, c, len: c.wires.length });
      }
    }
  }
  return out.sort((a, b) => b.len - a.len);
}

/**
 * Wired from the inlet (always on): every way to run 1 to 5 tiles of wire out from
 * the inlet to a trap on a tile zombies walk, busiest tiles first. Each is a candidate.
 */
function inletTraps(day: DayConfig, c: Contraption, rep: RunReport): Contraption[] {
  const left = remaining(day, c).parts;
  const type = floorTrap(left, false);
  if (!type) return [];
  // shortest wire paths out from the inlet over open tiles
  const prev = new Map<number, number>();
  const dist = new Map<number, number>();
  const queue: number[] = [];
  for (const [dx, dy] of N4) {
    const x = day.inlet.x + dx;
    const y = day.inlet.y + dy;
    if (!isEmpty(day, c, x, y)) continue;
    const k = key(x, y);
    dist.set(k, 1);
    prev.set(k, -1);
    queue.push(k);
  }
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i] as number;
    const d = dist.get(k) as number;
    if (d >= 5) continue;
    const x = k % GRID;
    const y = (k - x) / GRID;
    for (const [dx, dy] of N4) {
      const nk = key(x + dx, y + dy);
      if (dist.has(nk) || !isEmpty(day, c, x + dx, y + dy)) continue;
      dist.set(nk, d + 1);
      prev.set(nk, k);
      queue.push(nk);
    }
  }
  const options: { trap: number; end: number; score: number }[] = [];
  for (const end of queue) {
    const ex = end % GRID;
    const ey = (end - ex) / GRID;
    for (const [dx, dy] of N4) {
      const t = key(ex + dx, ey + dy);
      const traffic = rep.traffic[t] ?? 0;
      if (traffic <= 0 || !isEmpty(day, c, ex + dx, ey + dy)) continue;
      // busy tiles first, and a real run of wire (2+ tiles) before a single one
      const len = dist.get(end) as number;
      options.push({ trap: t, end, score: traffic * (len >= 2 ? 1 : 0.25) });
    }
  }
  options.sort((a, b) => b.score - a.score);
  const out: Contraption[] = [];
  const seen = new Set<number>();
  for (const o of options) {
    if (seen.has(o.trap) || out.length >= 12) continue;
    seen.add(o.trap);
    const path: { x: number; y: number }[] = [];
    for (let k = o.end; k !== -1; k = prev.get(k) as number) {
      if (k === o.trap) break;
      const x = k % GRID;
      path.push({ x, y: (k - x) / GRID });
    }
    if (path.some((p) => key(p.x, p.y) === o.trap)) continue;
    const w = placeWires(day, c, path);
    if (!w.ok) continue;
    const tx = o.trap % GRID;
    const p = placePart(day, w.c, type, tx, (o.trap - tx) / GRID);
    if (p.ok) out.push(p.c);
  }
  return out;
}

/**
 * Generates a build for `n` zombies from the day's kit, starting from `base`
 * (its house is kept if it has one; everything else is built fresh). One sim run
 * per next(), so a page can stay responsive between them.
 */
export interface GenOptions {
  /** Run the day's own night as it is (its spawns and seed), not a wave of n in its pattern. */
  exact?: boolean;
  /** Stop at the first build that wins (no trimming it down). */
  firstWin?: boolean;
  /** A circuit build: at least WIRED_SHARE of its traps get their power through wire, or it doesn't count as a win. */
  wired?: boolean;
}

export function* generateDefence(day: DayConfig, base: Contraption, n: number, opts: GenOptions = {}): Generator<GenProgress, GenProgress> {
  const runWave = (d: DayConfig, c: Contraption, k: number) => runWaveOn(d, c, k, opts.exact);
  const start = centreHouse(day, { house: base.house, parts: [], wires: [], walls: [], nextId: base.nextId });
  let runs = 0;
  type Found = { c: Contraption; report: RunReport };
  let best: Found | null = null;
  let closest: Found | null = null;
  const better = (a: Found, b: Found | null) =>
    !b || (a.report.won && !b.report.won) || (a.report.won === b.report.won && (a.report.won ? buildSize(a.c) < buildSize(b.c) : a.report.killed > b.report.killed));

  // 1 + 2: each funnel, filled with traps until it holds or the kit runs out
  const funnels: { name: string; c: Contraption | null }[] = [
    ...(opts.wired ? wiredLanes(day, base) : []),
    ...(opts.wired ? [] : [0, 1, 2, 3].map((s) => ({ name: `kill lane ${'NESW'[s]}`, c: killLane(day, start, s) }))),
    { name: 'open map', c: start },
    ...[2, 3].flatMap((r) => [0, 1, 2, 3].map((s) => ({ name: `walls ${r} out, gap ${'NESW'[s]}`, c: funnel(day, start, r, s) }))),
  ];
  for (const f of funnels) {
    if (!f.c) continue;
    let c = f.c;
    for (let round = 0; round < 25; round++) {
      const raw = runWave(day, c, n);
      const report = opts.wired && raw.won && wiredShare(day, c) < WIRED_SHARE ? { ...raw, won: false } : raw;
      runs++;
      const cur = { c, report };
      if (better(cur, closest)) closest = cur;
      yield { attempt: runs, stage: f.name, report, c, done: false };
      if (report.won) {
        if (better(cur, best)) best = cur;
        break;
      }
      // a build already as big as the best win can't beat it
      if (best && buildSize(c) >= buildSize(best.c)) break;
      const hk = c.house ? key(c.house.x, c.house.y) : -1;
      const tiles: number[] = [];
      for (let k = 0; k < TILE_COUNT; k++) if (k !== hk && (report.traffic[k] ?? 0) > 0) tiles.push(k);
      tiles.sort((a, b) => (report.traffic[b] ?? 0) - (report.traffic[a] ?? 0));
      let added = 0;
      for (const k of tiles) {
        if (added >= 2) break;
        const x = k % GRID;
        const next = addTrap(day, c, x, (k - x) / GRID, report, opts.wired);
        if (next) {
          c = next;
          added++;
        }
      }
      if (!added) break; // kit spent, or nowhere left to put a trap
    }
    if (best && opts.firstWin) break;
  }

  if (!best) {
    const r = closest ?? { c: start, report: runWave(day, start, n) };
    return { attempt: runs, stage: 'no build clears it with this kit', report: r.report, c: r.c, done: false };
  }


  if (opts.firstWin) return { attempt: runs, stage: 'done', report: best.report, c: best.c, done: true };

  // 3: take away everything the win doesn't need
  let c = best.c;
  let report = best.report;
  const tryWithout = function* (x: number, y: number): Generator<GenProgress, void> {
    const e = eraseAt(day, c, x, y);
    if (!e.ok) return;
    const r = runWave(day, e.c, n);
    runs++;
    yield { attempt: runs, stage: 'trimming', report: r, c: e.c, done: false };
    if (r.won) {
      c = e.c;
      report = r;
      trimmed = true;
    }
  };
  // passes until nothing more can go (taking one thing away can make another spare)
  let trimmed = true;
  for (let pass = 0; trimmed && pass < 4; pass++) {
    trimmed = false;
    for (const p of [...c.parts].reverse()) yield* tryWithout(p.x, p.y);
    for (const w of [...c.walls]) yield* tryWithout(w.x, w.y);
    for (const w of [...c.wires]) yield* tryWithout(w.x, w.y);
  }
  return { attempt: runs, stage: 'done', report, c, done: true };
}
