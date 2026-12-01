// What a player gets goes by the nights they've won: a crate of parts for each, a bigger kit,
// and a bigger wave. (Night by night, it's the map and its quirk that change.) Someone new
// has saws, levers, wire and wood, and a handful of zombies; with every crate won it's the
// night's own draft and its whole wave.

import type { Draft, DraftOffer } from './build/draft';
import type { ZombieGroupSpec } from './types/day';

/** What each crate holds, in order. */
export const CRATES: readonly (readonly string[])[] = [['pressure_plate', 'spike_floor'], ['battery', 'flame_vent'], ['crusher', 'tesla_coil'], ['mortar', 'delay'], ['piston', 'wrecking_ball']];
/** Every crate's been opened. */
export const MAX_LEVEL = CRATES.length;

/** The parts a player who's had `level` crates hasn't got yet. */
export const lockedAt = (level: number): Set<string> => new Set(CRATES.slice(Math.max(0, level)).flat());

/** How many crates a player's had: one for each night won. */
export const levelOf = (wins: number): number => Math.max(0, Math.min(MAX_LEVEL, Math.floor(wins)));

/** How much of a night's wave comes, by level. */
const WAVES = [0.25, 0.35, 0.5, 0.65, 0.8, 1] as const;
export const waveAt = (level: number): number => WAVES[Math.max(0, Math.min(MAX_LEVEL, level))] as number;

/** A night's wave for a player of this level: fewer of each kind (and no guests for someone new), but always some of what leads it. */
export function zombiesAt(zombies: readonly ZombieGroupSpec[], level: number): ZombieGroupSpec[] {
  if (level >= MAX_LEVEL) return zombies.map((z) => ({ ...z }));
  const k = waveAt(level);
  return zombies.flatMap((z, i) => {
    if (i > 1 && level < 2) return [];
    return [{ ...z, count: Math.max(1, Math.round(z.count * k)) }];
  });
}

const p = (parts: Record<string, number>, materials?: DraftOffer['materials']): DraftOffer => ({ parts, ...(materials ? { materials } : {}) });
const m = (materials: DraftOffer['materials']): DraftOffer => ({ materials });

/** The draft at each level, till they've every part: what they've got, with the newest of it to the fore. */
const DRAFTS: readonly Draft[] = [
  {
    base: { kit: { latch: 3, saw_blade: 6 }, materials: { wire: 28, wood: 30, stone: 0 } },
    rounds: [
      [p({ saw_blade: 3 }), p({ saw_blade: 2 }, { wood: 8 })],
      [p({ saw_blade: 2 }), p({ latch: 1 }, { wood: 8 })],
      [p({ saw_blade: 2 }, { wire: 6 }), m({ wood: 12 })],
      [p({ saw_blade: 2 }), p({ saw_blade: 1 }, { wood: 8 })],
      [m({ wood: 12 }), m({ wire: 12, wood: 4 })],
    ],
  },
  {
    base: { kit: { latch: 2, pressure_plate: 4, saw_blade: 4 }, materials: { wire: 28, wood: 28, stone: 4 } },
    rounds: [
      [p({ spike_floor: 4 }), p({ saw_blade: 3, pressure_plate: 1 })],
      [p({ pressure_plate: 2, spike_floor: 2 }), p({ latch: 1, saw_blade: 2 })],
      [p({ saw_blade: 3 }), p({ spike_floor: 4 })],
      [p({ pressure_plate: 3 }), p({ latch: 1 }, { wood: 8 })],
      [m({ wood: 10, stone: 5 }), m({ wire: 14, wood: 6 })],
    ],
  },
  {
    base: { kit: { latch: 2, pressure_plate: 4, battery: 1, saw_blade: 4 }, materials: { wire: 28, wood: 26, stone: 6 } },
    rounds: [
      [p({ flame_vent: 1 }), p({ saw_blade: 4 })],
      [p({ saw_blade: 3, pressure_plate: 1 }), p({ spike_floor: 5 })],
      [p({ battery: 1, pressure_plate: 1 }), p({ pressure_plate: 3 })],
      [p({ spike_floor: 4, pressure_plate: 1 }), p({ flame_vent: 1, pressure_plate: 1 })],
      [m({ wood: 10, stone: 5 }), m({ wire: 14, wood: 6 })],
    ],
  },
  {
    base: { kit: { latch: 2, pressure_plate: 4, battery: 1, saw_blade: 4 }, materials: { wire: 28, wood: 24, stone: 8 } },
    rounds: [
      [p({ saw_blade: 4 }), p({ spike_floor: 5 })],
      [p({ tesla_coil: 1 }), p({ crusher: 2, pressure_plate: 2 })],
      [p({ pressure_plate: 3 }), p({ flame_vent: 1 })],
      [p({ saw_blade: 3, pressure_plate: 1 }), p({ crusher: 2, pressure_plate: 2 })],
      [m({ wood: 10, stone: 5 }), m({ wire: 14, wood: 6 })],
    ],
  },
  {
    base: { kit: { latch: 2, pressure_plate: 4, battery: 1, saw_blade: 3 }, materials: { wire: 28, wood: 22, stone: 9 } },
    rounds: [
      [p({ saw_blade: 4 }), p({ spike_floor: 5 })],
      [p({ mortar: 1 }, { stone: 4 }), p({ tesla_coil: 1 })],
      [p({ latch: 1, delay: 1 }), p({ pressure_plate: 3 })],
      [p({ saw_blade: 3, pressure_plate: 1 }), p({ spike_floor: 4, pressure_plate: 1 })],
      [m({ wood: 9, stone: 5 }), m({ wire: 14, wood: 6 })],
    ],
  },
];

/** A night's draft, for a player of this level (with every part, it's the night's own). */
export function draftAt(draft: Draft, level: number): Draft {
  return level >= MAX_LEVEL ? draft : (DRAFTS[Math.max(0, level)] as Draft);
}
