// The nights: a week of hand-made days that come round by date (UTC, so everyone
// everywhere has the same one). Each is only data (where the inlet, rocks, trees and
// the broken coil sit, who comes and from where, and the draft), and tests/days.test.ts
// checks with the generator that every night can be held from its drafts.

import type { Draft, DraftOffer } from '../build/draft';
import type { DayConfig } from '../types/day';
import { demoDay } from './demoDay';

/** Night 1 (midnight UTC). */
export const FIRST_NIGHT = Date.UTC(2026, 10, 30);
const DAY_MS = 86_400_000;

const baseDraft = demoDay.draft as Draft;

/** The same base kit with other cards. */
const draftOf = (...rounds: [DraftOffer, DraftOffer][]): Draft => ({ base: baseDraft.base, rounds });

/** Spikes come early, stone is a choice. */
const spikeDraft = draftOf(
  [{ parts: { spike_floor: 5 } }, { parts: { saw_blade: 4 } }],
  [{ materials: { wire: 14 } }, { materials: { wood: 9 } }],
  [{ parts: { mortar: 1 } }, { parts: { piston: 1, pressure_plate: 1 } }],
  [{ parts: { saw_blade: 3 } }, { parts: { spike_floor: 4 } }],
  [{ parts: { pressure_plate: 3 } }, { parts: { latch: 1, delay: 1 } }],
  [{ parts: { saw_blade: 3 } }, { parts: { spike_floor: 3, pressure_plate: 1 } }],
  [{ materials: { wood: 9, stone: 5 } }, { materials: { wire: 12 }, parts: { pressure_plate: 1 } }],
);

/** Mortars on offer twice: big hits, but every shell is a stone. */
const mortarDraft = draftOf(
  [{ parts: { saw_blade: 4 } }, { parts: { spike_floor: 5 } }],
  [{ parts: { mortar: 1 }, materials: { stone: 4 } }, { parts: { saw_blade: 3 } }],
  [{ parts: { latch: 1 } }, { parts: { pressure_plate: 3 } }],
  [{ parts: { spike_floor: 4, pressure_plate: 1 } }, { parts: { saw_blade: 3, pressure_plate: 1 } }],
  [{ parts: { mortar: 1 } }, { parts: { piston: 1, delay: 1 } }],
  [{ parts: { saw_blade: 3 } }, { materials: { wire: 20 } }],
  [{ materials: { wood: 6, stone: 8 } }, { materials: { wire: 12, wood: 4 } }],
);

const night = (id: string, name: string, over: Partial<DayConfig>): DayConfig => ({ ...demoDay, id, mutationName: name, ...over });
const coil = (x: number, y: number): DayConfig['fixtures'] => [{ type: 'tesla_coil', x, y, rot: 0, broken: true, repairSeconds: 120 }];
const swarm = (text: string, rank: 'common' | 'uncommon' | 'rare' = 'common'): DayConfig['mutation'] => ({
  zombie: 'shambler',
  rank,
  ability: { name: 'Swarm', text },
});
const wave = (seed: string, shamblers: number, screamers: number, over: Partial<DayConfig['spawns']> = {}): DayConfig['spawns'] => ({
  ...demoDay.spawns,
  seed: `holdout:${seed}`,
  zombies: [
    { type: 'shambler', count: shamblers },
    { type: 'screamer', count: screamers },
  ],
  ...over,
});

export const WEEK: DayConfig[] = [
  night('night-first', 'First Dusk', {}),

  // two fronts: nearly all of them come from the east and the west
  night('night-crossfire', 'Crossfire', {
    inlet: { x: 5, y: 9 },
    mutation: swarm('Groups of 2 or 3, mostly from the east and the west.'),
    spawns: wave('crossfire', 25, 4, { sideWeights: [1, 5, 1, 5] }),
    draft: spikeDraft,
    fixtures: coil(9, 6),
    obstacles: [
      { type: 'rock', x: 7, y: 2, w: 2, h: 1, clearSeconds: 35 },
      { type: 'tree', x: 11, y: 11, w: 2, h: 2, clearSeconds: 50 },
      { type: 'rock', x: 3, y: 4, w: 1, h: 2, clearSeconds: 35 },
      { type: 'tree', x: 4, y: 13, clearSeconds: 20 },
      { type: 'rock', x: 12, y: 5, clearSeconds: 15 },
    ],
  }),

  // the screaming night: fewer shamblers, twice the screamers
  night('night-choir', 'The Choir', {
    inlet: { x: 8, y: 11 },
    mutation: swarm('Groups of 2 or 3, from every side. Listen for the screams.', 'uncommon'),
    spawns: wave('choir', 18, 8, { groupGap: 20 }),
    draft: mortarDraft,
    fixtures: coil(10, 8),
    obstacles: [
      { type: 'tree', x: 11, y: 3, w: 2, h: 2, clearSeconds: 50 },
      { type: 'rock', x: 3, y: 10, w: 2, h: 1, clearSeconds: 35 },
      { type: 'rock', x: 6, y: 3, w: 1, h: 2, clearSeconds: 35 },
      { type: 'tree', x: 13, y: 12, clearSeconds: 20 },
      { type: 'rock', x: 2, y: 6, clearSeconds: 15 },
    ],
  }),

  // big packs with a long breath between them
  night('night-stampede', 'Stampede', {
    inlet: { x: 10, y: 10 },
    mutation: swarm('Packs of 4 or 5, with a pause between them.', 'uncommon'),
    spawns: wave('stampede', 26, 3, { groupMin: 4, groupMax: 5, groupGap: 38 }),
    draft: baseDraft,
    fixtures: coil(6, 7),
    obstacles: [
      { type: 'rock', x: 3, y: 12, w: 2, h: 1, clearSeconds: 35 },
      { type: 'tree', x: 2, y: 2, w: 2, h: 2, clearSeconds: 50 },
      { type: 'rock', x: 12, y: 7, w: 1, h: 2, clearSeconds: 35 },
      { type: 'rock', x: 9, y: 3, clearSeconds: 15 },
      { type: 'tree', x: 13, y: 13, clearSeconds: 20 },
    ],
  }),

  // one front: the north
  night('night-north', 'North Wind', {
    inlet: { x: 6, y: 5 },
    mutation: swarm('Groups of 2 or 3, most of them out of the north.'),
    spawns: wave('north', 27, 3, { sideWeights: [6, 1, 1, 1] }),
    draft: mortarDraft,
    fixtures: coil(9, 9),
    obstacles: [
      { type: 'tree', x: 11, y: 5, w: 2, h: 2, clearSeconds: 50 },
      { type: 'rock', x: 4, y: 8, w: 1, h: 2, clearSeconds: 35 },
      { type: 'rock', x: 9, y: 12, w: 2, h: 1, clearSeconds: 35 },
      { type: 'tree', x: 2, y: 13, clearSeconds: 20 },
      { type: 'rock', x: 13, y: 10, clearSeconds: 15 },
    ],
  }),

  // a long trickle: more of them, in ones and twos
  night('night-trickle', 'Slow Drip', {
    inlet: { x: 5, y: 6 },
    mutation: swarm('In ones and twos, from every side, and they keep on coming.'),
    spawns: wave('trickle', 30, 3, { groupMin: 1, groupMax: 2, groupGap: 13 }),
    draft: spikeDraft,
    fixtures: coil(10, 6),
    obstacles: [
      { type: 'rock', x: 2, y: 9, w: 2, h: 1, clearSeconds: 35 },
      { type: 'tree', x: 11, y: 12, w: 2, h: 2, clearSeconds: 50 },
      { type: 'rock', x: 13, y: 3, w: 1, h: 2, clearSeconds: 35 },
      { type: 'rock', x: 7, y: 13, clearSeconds: 15 },
      { type: 'tree', x: 3, y: 3, clearSeconds: 20 },
    ],
  }),

  // the week's hardest
  night('night-fullmoon', 'Full Moon', {
    inlet: { x: 9, y: 4 },
    mutation: swarm('Groups of 3 or 4, from every side. The worst night of the week.', 'rare'),
    spawns: wave('fullmoon', 26, 4, { groupMin: 3, groupMax: 4, groupGap: 32 }),
    draft: baseDraft,
    fixtures: coil(6, 9),
    obstacles: [
      { type: 'tree', x: 2, y: 11, w: 2, h: 2, clearSeconds: 50 },
      { type: 'rock', x: 12, y: 9, w: 2, h: 1, clearSeconds: 35 },
      { type: 'rock', x: 4, y: 3, w: 1, h: 2, clearSeconds: 35 },
      { type: 'tree', x: 13, y: 4, clearSeconds: 20 },
      { type: 'rock', x: 8, y: 13, clearSeconds: 15 },
    ],
  }),
];

/** Tonight's number (1 on the first night; earlier dates are night 1 too). */
export function nightNumber(now: number): number {
  return Math.max(1, Math.floor((now - FIRST_NIGHT) / DAY_MS) + 1);
}

/** The day for a night's number: the week, over and over. */
export function dayForNight(n: number): DayConfig {
  return WEEK[(Math.max(1, n) - 1) % WEEK.length] as DayConfig;
}

/** When the next night begins (ms): the next midnight UTC, or night 2 if we're before the first. */
export function nextNightAt(now: number): number {
  return FIRST_NIGHT + nightNumber(now) * DAY_MS;
}

/** A night's date as "Nov 30" (UTC, like the night itself). */
export function nightDate(n: number): string {
  return new Date(FIRST_NIGHT + (n - 1) * DAY_MS).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
