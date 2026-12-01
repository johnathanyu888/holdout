// A player's very first circuit, worked out for tonight's map: the house walled in but for
// one way through, two saws across it, and a lever to them on two tiles of wire. They flip
// it in a short practice (three shamblers), and it's on the lawn already when they start to build.

import { GRID } from '../grid';
import { type SpawnEntry, createSim, step } from '../sim';
import { type Contraption, emptyContraption } from '../types/build';
import type { DayConfig } from '../types/day';
import { type Result, checkHouse, occupantAt, placeHouse, placePart, placeWall, placeWires } from './rules';

type At = { x: number; y: number };

export interface Starter {
  /** House, walls, saws, wire and lever (switched off). */
  build: Contraption;
  /** The saw they reach first. */
  saw: At;
  lever: At & { id: number };
  /** The practice: who comes, and when. */
  schedule: SpawnEntry[];
}

const MID = (GRID - 1) / 2;

/** Lays it on the lawn (in the order a player would); null if it can't all go there. */
function lay(day: DayConfig, house: At, saws: At[], wires: At[], lever: At, walls: At[]): Contraption | null {
  if (checkHouse(day, emptyContraption(), house.x, house.y)) return null;
  let r: Result = placeHouse(day, emptyContraption(), house.x, house.y);
  for (const t of saws) if (r.ok) r = placePart(day, r.c, 'saw_blade', t.x, t.y);
  if (r.ok) r = placeWires(day, r.c, wires);
  if (r.ok) r = placePart(day, r.c, 'latch', lever.x, lever.y, 0, { on: 0 });
  for (const t of walls) if (r.ok) r = placeWall(day, r.c, 'wood', t.x, t.y);
  return r.ok ? r.c : null;
}

const run = (day: DayConfig, c: Contraption, schedule: SpawnEntry[]) => {
  const st = createSim(day, c, { schedule });
  while (st.outcome === 'running') step(st);
  return st.outcome;
};

/** That build with its lever on. */
export const switchedOn = (s: Starter): Contraption => ({ ...s.build, parts: s.build.parts.map((p) => (p.id === s.lever.id ? { ...p, config: { on: 1 } } : p)) });

/** The first circuit on this map, nearest the middle; null if there's nowhere open for it (or the kit hasn't the parts). */
export function starter(day: DayConfig): Starter | null {
  const free = (t: At) => occupantAt(day, emptyContraption(), t.x, t.y).kind === 'empty';
  const spots: { hx: number; hy: number; far: number }[] = [];
  for (let hx = 5; hx <= GRID - 6; hx++) for (let hy = 5; hy <= GRID - 6; hy++) spots.push({ hx, hy, far: Math.abs(hx - MID) + Math.abs(hy - MID) });
  spots.sort((a, b) => a.far - b.far);
  for (const { hx, hy } of spots)
    // which way they come from, and which side of that the wire's on
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, 1], [0, -1]] as const)
      for (const side of [1, -1]) {
        const at = (out: number, off: number): At => ({ x: hx + dx * out - dy * off * side, y: hy + dy * out + dx * off * side });
        const saws = [at(1, 0), at(2, 0)];
        const wires = [at(1, 1), at(2, 1)];
        const lever = at(2, 2);
        const walls = [at(1, -1), at(0, -1), at(-1, -1), at(-1, 0), at(-1, 1), at(0, 1)];
        if (![at(0, 0), ...saws, ...wires, lever, ...walls, at(3, 0), at(4, 0)].every(free)) continue;
        const build = lay(day, at(0, 0), saws, wires, lever, walls);
        const id = build?.parts.find((p) => p.type === 'latch')?.id;
        if (!build || !id) continue;
        const reach = dx < 0 ? hx : dx > 0 ? GRID - 1 - hx : dy < 0 ? hy : GRID - 1 - hy;
        const from = at(reach, 0);
        const schedule: SpawnEntry[] = [0, 12, 24].map((s) => ({ step: 2 + s, x: from.x, y: from.y, type: 'shambler' }));
        const s: Starter = { build, saw: at(2, 0), lever: { ...lever, id }, schedule };
        // only one that really works, and really needs its lever
        if (run(day, switchedOn(s), schedule) === 'won' && run(day, build, schedule) === 'lost') return s;
      }
  return null;
}
