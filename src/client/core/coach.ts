// The first-night guide: walks a new player through their first circuit, one
// step at a time, with a bobbing finger and a highlight on what to tap next:
//
//   1. pick a sensor (the pressure plate in the hotbar)
//   2. place it on the grass
//   3. grab the wire
//   4. lay wire next to the plate
//   5. pick a trap (a saw blade)
//   6. place it against the wire
//
// Each step is worked out from the build as it is (nothing to keep in sync): the
// guide always points at whatever's missing next, and it's done the moment a
// trap is wired to the sensor. If the kit can't finish the circuit any more (the
// last wire or trap went somewhere else), the guide ends ('end') instead of
// asking for something that isn't there.

import { GRID, type Tile, key } from '@shared/grid';
import { occupantAt, remaining } from '@shared/build/rules';
import { wiredTraps } from '@shared/build/connect';
import type { Contraption } from '@shared/types/build';
import type { DayConfig } from '@shared/types/day';

export interface CoachStep {
  id: 'sensor' | 'placeSensor' | 'flip' | 'wire' | 'connect' | 'trap' | 'placeTrap' | 'end' | 'practice';
  /** What the bubble says. */
  text: string;
  /** Point at this hotbar slot... */
  slot?: string;
  /** ...or at this lawn tile (the item in hand can only go here). */
  tile?: Tile;
  /** An existing game control to point at (Fight or a raid ability). */
  target?: string;
}

const D4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** The next step, or null once a trap is wired to a sensor (done). */
export function coachStep(day: DayConfig, c: Contraption, tool: string): CoachStep | null {
  // the lever: flipped on it makes power at once, so the circuit lights up as it's built
  const sensor = 'latch';
  const left = remaining(day, c);
  // a trap there's still one of (saws first)
  const trap = (left.parts.saw_blade ?? 0) > 0 ? 'saw_blade' : (left.parts.spike_floor ?? 0) > 0 ? 'spike_floor' : null;
  const end = (why: string): CoachStep => ({ id: 'end', text: why });
  const sensorName = 'lever';
  const trapName = trap === 'saw_blade' ? 'saw blade' : 'spike floor';
  const free = (x: number, y: number) => x >= 1 && y >= 1 && x < GRID - 1 && y < GRID - 1 && occupantAt(day, c, x, y).kind === 'empty';

  const wireSet = new Set(c.wires.map((w) => key(w.x, w.y)));
  // the lever, if there's more than one: the one the circuit's growing from (else the first)
  const levers = c.parts.filter((p) => p.type === sensor);
  const plate = levers.find((p) => D4.some(([dx, dy]) => wireSet.has(key(p.x + dx, p.y + dy)))) ?? levers[0];
  if (!plate) {
    if ((left.parts[sensor] ?? 0) <= 0) return end('No levers left, so the guide stops here. Build your own way!');
    // no tile picked for them: the forest greys out and the whole lawn is theirs to choose from
    if (tool === `part:${sensor}`) return { id: 'placeSensor', text: 'Place it strategically: where you want your circuit to run' };
    return { id: 'sensor', text: `Pick the ${sensorName}: switched on, it makes power`, slot: `part:${sensor}` };
  }

  // the wire touching the plate, and everything joined to it
  const wires = new Set(c.wires.map((w) => key(w.x, w.y)));
  const start = D4.map(([dx, dy]) => key(plate.x + dx, plate.y + dy)).filter((k) => wires.has(k));
  if (!start.length) {
    if (left.materials.wire <= 0) return end('Out of wire, so the guide stops here. Build your own way!');
    const t = D4.map(([dx, dy]) => ({ x: plate.x + dx, y: plate.y + dy })).find((q) => free(q.x, q.y));
    if (!t) return end('No room around the lever for wire, so the guide stops here. Build your own way!');
    if (tool === 'wire') return { id: 'connect', text: 'Lay wire on the glowing square', tile: t };
    return { id: 'wire', text: 'Grab the wire: it carries the power', slot: 'wire' };
  }

  // the circuit's built: last, switch the lever on and watch the power run through it
  if (wiredTraps(day, c).size > 0)
    return (plate.config?.on ?? 0) > 0 ? null : { id: 'flip', text: 'Now tap your lever and switch it On', tile: { x: plate.x, y: plate.y } };

  // the wire's far end, where a trap should go
  const group = new Set(start);
  const queue = [...start];
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i] as number;
    for (const [dx, dy] of D4) {
      const n = key((k % GRID) + dx, Math.floor(k / GRID) + dy);
      if (wires.has(n) && !group.has(n)) {
        group.add(n);
        queue.push(n);
      }
    }
  }
  if (!trap) return end('No traps left, so the guide stops here. Build your own way!');
  let spot: Tile | undefined;
  for (const k of [...group].reverse()) {
    const x = k % GRID;
    const y = Math.floor(k / GRID);
    spot = D4.map(([dx, dy]) => ({ x: x + dx, y: y + dy })).find((q) => free(q.x, q.y) && !(q.x === plate.x && q.y === plate.y));
    if (spot) break;
  }
  if (!spot) return end('No room beside the wire for a trap, so the guide stops here. Build your own way!');
  if (tool === `part:${trap}`) return { id: 'placeTrap', text: 'Place it on the glowing square, touching the wire', tile: spot };
  return { id: 'trap', text: `Now pick a ${trapName}`, slot: `part:${trap}` };
}

/** The free tile nearest (x, y), searching outward. */
function nearestFree(free: (x: number, y: number) => boolean, x: number, y: number): Tile | undefined {
  for (let r = 0; r < GRID; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (free(x + dx, y + dy)) return { x: x + dx, y: y + dy };
      }
  return undefined;
}
