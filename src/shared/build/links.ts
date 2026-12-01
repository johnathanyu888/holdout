// What powers what: every source (the inlet, plates, levers, batteries) and each trap it runs, with
// the tiles between them, so the building screen can show which wire works which trap.

import { GRID, key } from '../grid';
import { hasPartDef, partDef, powerPreview } from '../sim';
import type { Contraption, PlacedPart } from '../types/build';
import type { DayConfig } from '../types/day';
import { workingFixtures } from './fixtures';

export interface Link {
  /** The source's part id (-1: the inlet). */
  from: number;
  /** The trap's part id. */
  to: number;
  /** Every tile from the source to the trap, both included. */
  path: { x: number; y: number }[];
  /** It's on, or will be when it's stepped on or switched on (an off lever isn't). */
  live: boolean;
}

const D = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
export const INLET = -1;

export function powerLinks(day: DayConfig, c: Contraption): Link[] {
  const all = [...c.parts, ...workingFixtures(day)];
  const at = new Map(all.map((p) => [key(p.x, p.y), p]));
  const wires = new Set(c.wires.map((w) => key(w.x, w.y)));
  const pv = powerPreview(day, c);
  const kind = (p: PlacedPart | undefined) => (p && hasPartDef(p.type) ? partDef(p.type).kind : null);
  const out: Link[] = [];

  /** Every trap this can reach, by the shortest way: along wires and through chips (a part touches its neighbours without any). */
  const reach = (sx: number, sy: number, touches: boolean): { trap: PlacedPart; path: { x: number; y: number }[] }[] => {
    const start = key(sx, sy);
    const before = new Map<number, number>([[start, -1]]);
    const queue = [start];
    const got: { trap: PlacedPart; path: { x: number; y: number }[] }[] = [];
    while (queue.length) {
      const k = queue.shift() as number;
      const x = k % GRID;
      const y = (k - x) / GRID;
      for (const [dx, dy] of D) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
        const n = key(nx, ny);
        if (before.has(n)) continue;
        const p = at.get(n);
        if (kind(p) === 'action') {
          // (the inlet only runs traps along wire)
          if (k === start && !touches) continue;
          before.set(n, k);
          const path: { x: number; y: number }[] = [];
          for (let q = n; q !== -1; q = before.get(q) as number) path.push({ x: q % GRID, y: (q - (q % GRID)) / GRID });
          got.push({ trap: p as PlacedPart, path: path.reverse() });
        } else if (wires.has(n) || kind(p) === 'chip') {
          before.set(n, k);
          queue.push(n);
        }
      }
    }
    return got;
  };

  for (const r of reach(day.inlet.x, day.inlet.y, false)) if (pv.loaded.includes(r.trap.id) && !pv.leverPowered.includes(r.trap.id)) out.push({ from: INLET, to: r.trap.id, path: r.path, live: true });
  for (const s of all) {
    if (kind(s) !== 'trigger') continue;
    const one = partDef(s.type).oneTrap;
    for (const r of reach(s.x, s.y, true)) {
      if (one ? pv.plateTrap[s.id] !== r.trap.id : partDef(r.trap.type).sensorOnly) continue;
      out.push({ from: s.id, to: r.trap.id, path: r.path, live: s.type !== 'latch' || (s.config?.on ?? 0) > 0 });
    }
  }
  return out;
}
