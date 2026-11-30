// Is a trap actually wired to something that can power it? Used by the build
// guide that steers new players toward the key idea: traps need wire, run from
// the power inlet (or from a sensor).
//
// Works on wiring alone (no strengths): wires join their 4 neighbours, and
// chips (delays, latches) pass a connection through. A trap counts as wired if
// its group of wires touches the inlet or a sensor.

import { GRID, key } from '../grid';
import { hasPartDef, partDef, powerPreview } from '../sim';
import { workingFixtures } from './fixtures';
import type { Contraption } from '../types/build';
import type { DayConfig } from '../types/day';

const D = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/**
 * Ids of the action parts (traps, pistons) whose wiring reaches the inlet or a
 * sensor; with inletOnly, just the ones whose wiring reaches the inlet itself.
 */
export function wiredTraps(day: DayConfig, c: Contraption, inletOnly = false): Set<number> {
  return wiring(day, c, inletOnly).traps;
}

/** The same, and every wire tile joined to the inlet or a sensor. */
export function wiring(day: DayConfig, c: Contraption, inletOnly = false): { traps: Set<number>; wires: Set<number> } {
  const wires = new Set(c.wires.map((w) => key(w.x, w.y)));
  const partAt = new Map(c.parts.map((p) => [key(p.x, p.y), p]));
  const kind = (k: number) => {
    const p = partAt.get(k);
    return p && hasPartDef(p.type) ? partDef(p.type).kind : null;
  };
  // Flood each connected group of wires (chips join groups), noting what it touches.
  const group = new Map<number, number>();
  const powered: boolean[] = [];
  const inletK = key(day.inlet.x, day.inlet.y);
  let g = 0;
  for (const start of wires) {
    if (group.has(start)) continue;
    let hasPower = false;
    const stack = [start];
    group.set(start, g);
    while (stack.length) {
      const k = stack.pop() as number;
      const x = k % GRID;
      const y = (k - x) / GRID;
      for (const [dx, dy] of D) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
        const n = key(nx, ny);
        if (n === inletK || (!inletOnly && kind(n) === 'trigger')) hasPower = true;
        if (group.has(n)) continue;
        if (wires.has(n) || kind(n) === 'chip') {
          group.set(n, g);
          stack.push(n);
        }
      }
    }
    powered[g] = hasPower;
    g++;
  }
  const out = new Set<number>();
  for (const p of c.parts) {
    if (!hasPartDef(p.type) || partDef(p.type).kind !== 'action') continue;
    for (const [dx, dy] of D) {
      const n = key(p.x + dx, p.y + dy);
      const gi = group.get(n);
      if (gi !== undefined && powered[gi]) out.add(p.id);
      // a sensor or lever right beside it powers it with no wire
      if (!inletOnly && kind(n) === 'trigger') out.add(p.id);
    }
  }
  const fed = new Set([...group].filter(([k, gi]) => wires.has(k) && powered[gi]).map(([k]) => k));
  return { traps: out, wires: fed };
}

/**
 * Is the inlet actually running an attack part? One has to be wired to it, close
 * enough that the signal still meets what it needs, and in one of the inlet's
 * slots. (Pistons don't count: they steer, they don't kill.) Until then the
 * inlet calls for attention.
 */
export function inletInUse(day: DayConfig, c: Contraption): boolean {
  const all = [...c.parts, ...workingFixtures(day)];
  return powerPreview(day, c).loaded.some((id) => {
    const p = all.find((q) => q.id === id);
    return !!p && p.type !== 'piston';
  });
}

/** The three first steps: house placed, a trap placed, a trap wired to the inlet. */
export function buildSteps(day: DayConfig, c: Contraption): { house: boolean; trap: boolean; wired: boolean } {
  const trap = c.parts.some((p) => hasPartDef(p.type) && partDef(p.type).kind === 'action');
  return { house: !!c.house, trap, wired: trap && (inletInUse(day, c) || wiredTraps(day, c).size > 0) };
}

/**
 * Attack parts that will really get power: in one of the inlet's slots, fed by a
 * lever that's on, or beside / wired to a plate or battery. A lever that's off counts
 * for nothing.
 */
export function poweredTraps(day: DayConfig, c: Contraption): Set<number> {
  const on = { ...c, parts: c.parts.filter((p) => p.type !== 'latch' || (p.config?.on ?? 0) > 0) };
  const pv = powerPreview(day, on);
  const all = new Map([...c.parts, ...workingFixtures(day)].map((p) => [p.id, p]));
  const attack = (id: number) => {
    const p = all.get(id);
    return !!p && p.type !== 'piston';
  };
  return new Set([...pv.loaded, ...pv.leverPowered, ...pv.otherFed].filter(attack));
}

/**
 * What to do next, for someone building without the guide: one line at a time, worked
 * out from the build as it is. Null once any attack part will get power.
 */
export function nextHint(day: DayConfig, c: Contraption): string | null {
  if (poweredTraps(day, c).size > 0) return null;
  const isTrap = (p: { type: string }) => p.type !== 'piston' && hasPartDef(p.type) && partDef(p.type).kind === 'action';
  if (!c.parts.some(isTrap)) return 'Place a trap where zombies will walk. Traps do nothing without power';
  const wired = wiredTraps(day, c);
  if (c.parts.some((p) => isTrap(p) && wired.has(p.id))) {
    if (!c.parts.some((p) => isTrap(p) && wired.has(p.id) && !partDef(p.type).sensorOnly)) return 'A crusher only works off a pressure plate: put one beside it, or on its wire';
    if (c.parts.some((p) => p.type === 'latch' && !(p.config?.on ?? 0))) return 'Wired up! Now tap your lever and switch it On';
    return 'The power fades along the wire: use less wire, or start nearer';
  }
  return 'Your trap has no power: run wire to it from the pulsing power inlet, or from a lever';
}
