// Turns what happens in the game into sound: sim events during the raid (a plate
// clicking and the power surging, every trap, zombies dying, walls and wires
// breaking), zombies punching walls, and edits to the build (placing, wiring,
// walls, erasing). Kept apart from the visual effects so either can change alone.

import type { SimEvent, SimState } from '@shared/sim';
import type { Contraption } from '@shared/types/build';
import { zombieDef } from '@shared/sim/core/registry';
import { sfx } from './audio';

/** The sounds a part makes when it fires (partFired). Sources also surge down the wire. */
const FIRE: Record<string, Parameters<typeof sfx.play>[0][]> = {
  pressure_plate: ['plate', 'surge'],
  battery: ['battery', 'surge'],
  spike_floor: ['spike'],
  piston: ['piston'],
  mortar: ['mortar'],
  flame_vent: ['flame'],
  crusher: ['crushDrop'],
  wrecking_ball: ['swing'],
  saw_blade: ['saw'],
  delay: ['click'],
  latch: ['click'],
};

/** Each zombie's kind (a dead one has left the sim by the time its death is heard). */
const kinds = new Map<number, string>();

const DEATH_PITCH: Record<string, number> = { colossus: 0.45, brute: 0.62, bloater: 0.72, mender: 1.12, sprinter: 1.2, screamer: 1.35, phantom: 1.25, gnawer: 1.4, crawler: 1.7, brood: 0.85, riot: 0.75, digger: 1.1 };

/** Sprinters digging in and brutes rearing up, heard once as they start. */
const winding = new Set<number>();

function soundForTells(sim: SimState): void {
  for (const z of sim.zombies) {
    const def = zombieDef(z.type);
    const on = (def.bolt && (z.ext.wind ?? 0) > 0) || (def.smash && (z.ext.cd ?? 0) > def.smash.every * 0.82);
    if (!on) winding.delete(z.id);
    else if (!winding.has(z.id)) {
      winding.add(z.id);
      sfx.play(def.bolt ? 'digIn' : 'rearUp');
    }
  }
}

export function soundForEvents(events: readonly SimEvent[], sim: SimState): void {
  for (const e of events) {
    switch (e.type) {
      case 'spawn':
        kinds.set(e.id, e.zombieType);
        if (Math.random() < 0.15) sfx.play('groan', { pitch: 0.85 + Math.random() * 0.3 });
        break;
      case 'hit': {
        const p = sim.parts.find((q) => q.id === e.partId);
        if (p?.type === 'saw_blade') sfx.play('saw', { vol: 0.8 });
        sfx.play('hit', { pitch: 0.8 + Math.random() * 0.4, vol: 0.7 });
        break;
      }
      case 'death': {
        // its own voice (deep for the big, high for the small) and a wet thud
        const z = sim.zombies.find((q) => q.id === e.id);
        sfx.play('death', { pitch: (DEATH_PITCH[kinds.get(e.id) ?? z?.type ?? ''] ?? 1) * (0.9 + Math.random() * 0.2) });
        kinds.delete(e.id);
        break;
      }
      case 'partFired': {
        const p = sim.parts.find((q) => q.id === e.partId);
        for (const s of FIRE[p?.type ?? ''] ?? []) sfx.play(s);
        break;
      }
      case 'zap':
        sfx.play('zap');
        break;
      case 'wallBroken':
        sfx.play('wallBreak');
        break;
      case 'wallMended':
        sfx.play('wall');
        sfx.play('place', { pitch: 0.8 });
        break;
      case 'wireBroken':
        sfx.play('wireSnap');
        if (e.live) sfx.play('circuitBreak');
        break;
      case 'worn':
        sfx.play('worn');
        break;
      case 'blast':
        sfx.play('blast');
        break;
      case 'heal':
        sfx.play('heal');
        break;
      case 'split':
        sfx.play('splat');
        break;
      case 'scream':
        sfx.play('scream', { pitch: 0.9 + Math.random() * 0.2 });
        break;
      case 'breach':
        break; // the house's collapse (after the replay) makes the noise
    }
  }
  soundForTells(sim);
  // fists on walls
  if (sim.zombies.some((z) => (z.ext.hit ?? 0) > 0)) sfx.play('punch', { vol: 0.7, pitch: 0.9 + Math.random() * 0.2 });
  // now and then a zombie groans or growls (more of them, more often)
  const n = sim.zombies.length;
  if (n && Math.random() < 0.0009 * Math.min(6, n))
    sfx.play(Math.random() < 0.5 ? 'roar' : 'groan', { pitch: 0.85 + Math.random() * 0.3, vol: 0.8 });
}

/** A build edit's sound: placing a part, laying wire, raising a wall, or removing something. */
export function soundForEdit(prev: Contraption, next: Contraption): void {
  if (next.parts.length > prev.parts.length || (!prev.house && next.house)) sfx.play('place');
  else if (next.walls.length > prev.walls.length) sfx.play('wall');
  else if (next.wires.length > prev.wires.length) sfx.play('wire');
  else if (
    next.parts.length < prev.parts.length ||
    next.walls.length < prev.walls.length ||
    next.wires.length < prev.wires.length ||
    (prev.house && !next.house)
  )
    sfx.play('erase');
  else if (prev.house && next.house && (prev.house.x !== next.house.x || prev.house.y !== next.house.y)) sfx.play('place');
  else if (next.parts.some((p, i) => prev.parts[i] && (prev.parts[i]!.x !== p.x || prev.parts[i]!.y !== p.y))) sfx.play('place');
}
