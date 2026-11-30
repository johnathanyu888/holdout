// The nights: a week of hand-made days that come round by date (UTC, so everyone
// everywhere has the same one). Each has its own place (scripts/scenes.ts), its own kind
// of zombie and its own map. It's only data (the place, where the inlet, rocks, trees and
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

/** Spikes come early; a wrecking ball or fire, and crushers against more saws. */
const spikeDraft = draftOf(
  [{ parts: { spike_floor: 5 } }, { parts: { saw_blade: 4 } }],
  [{ materials: { wire: 14 } }, { materials: { wood: 9 } }],
  [{ parts: { wrecking_ball: 1 } }, { parts: { flame_vent: 1 } }],
  [{ parts: { saw_blade: 3 } }, { parts: { crusher: 2, pressure_plate: 2 } }],
  [{ parts: { pressure_plate: 3 } }, { parts: { latch: 1, delay: 1 } }],
  [{ parts: { saw_blade: 3 } }, { parts: { spike_floor: 3, pressure_plate: 1 } }],
  [{ materials: { wood: 9, stone: 5 } }, { materials: { wire: 12, wood: 6 }, parts: { pressure_plate: 1 } }],
);

/** Crushers on offer twice: one huge hit at a time, for the tough ones. */
const crushDraft = draftOf(
  [{ parts: { saw_blade: 4 } }, { parts: { spike_floor: 5 } }],
  [{ parts: { mortar: 1 } }, { parts: { flame_vent: 1 } }],
  [{ parts: { pressure_plate: 3 } }, { parts: { battery: 1, pressure_plate: 1 } }],
  [{ parts: { crusher: 2, pressure_plate: 2 } }, { parts: { saw_blade: 3, pressure_plate: 1 } }],
  [{ parts: { latch: 1, delay: 1 } }, { parts: { piston: 1, pressure_plate: 1 } }],
  [{ parts: { saw_blade: 3 } }, { parts: { crusher: 2, pressure_plate: 2 } }],
  [{ materials: { wood: 9, stone: 5 } }, { materials: { wire: 12, wood: 8 }, parts: { pressure_plate: 1 } }],
);

/** A mortar (every shell is a stone), then crushers and a wrecking ball: big hits. */
const mortarDraft = draftOf(
  [{ parts: { saw_blade: 4 } }, { parts: { spike_floor: 5 } }],
  [{ parts: { mortar: 1 }, materials: { stone: 4 } }, { parts: { saw_blade: 3 } }],
  [{ parts: { latch: 1 } }, { parts: { pressure_plate: 3 } }],
  [{ parts: { crusher: 2, pressure_plate: 2 } }, { parts: { saw_blade: 3, pressure_plate: 1 } }],
  [{ parts: { wrecking_ball: 1 } }, { parts: { piston: 1, delay: 1 } }],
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
const wave = (seed: string, zombies: Record<string, number>, over: Partial<DayConfig['spawns']> = {}): DayConfig['spawns'] => ({
  ...demoDay.spawns,
  seed: `holdout:${seed}`,
  zombies: Object.entries(zombies).map(([type, count]) => ({ type, count })),
  ...over,
});

export const WEEK: DayConfig[] = [
  night('night-first', 'First Dusk', { scene: 'meadow' }),

  // an autumn orchard, two fronts (east and west), and sprinters among them
  night('night-crossfire', 'Crossfire', {
    scene: 'orchard',
    inlet: { x: 5, y: 9 },
    mutation: swarm('Groups of 2 or 3, mostly from the east and the west.'),
    spawns: wave('crossfire', { shambler: 18, sprinter: 10 }, { sideWeights: [1, 5, 1, 5] }),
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

  // a graveyard: screamers to hurry them on and menders to patch them up
  night('night-choir', 'The Choir', {
    scene: 'graveyard',
    inlet: { x: 8, y: 11 },
    mutation: swarm('Groups of 2 or 3, from every side.', 'uncommon'),
    spawns: wave('choir', { shambler: 15, screamer: 4, mender: 3 }, { groupGap: 20 }),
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

  // a red canyon: big packs with a long breath between them, and brutes in the packs
  night('night-stampede', 'Stampede', {
    scene: 'canyon',
    inlet: { x: 10, y: 10 },
    mutation: swarm('Packs of 4 or 5, with a pause between them.', 'uncommon'),
    spawns: wave('stampede', { shambler: 16, brute: 3 }, { groupMin: 4, groupMax: 5, groupGap: 44 }),
    draft: crushDraft,
    fixtures: coil(6, 7),
    obstacles: [
      { type: 'rock', x: 3, y: 12, w: 2, h: 1, clearSeconds: 35 },
      { type: 'tree', x: 2, y: 2, w: 2, h: 2, clearSeconds: 50 },
      { type: 'rock', x: 12, y: 7, w: 1, h: 2, clearSeconds: 35 },
      { type: 'rock', x: 9, y: 3, clearSeconds: 15 },
      { type: 'tree', x: 13, y: 13, clearSeconds: 20 },
    ],
  }),

  // deep snow, one front (the north), and phantoms that fade
  night('night-north', 'North Wind', {
    scene: 'snow',
    inlet: { x: 6, y: 5 },
    mutation: swarm('Groups of 2 or 3, most of them out of the north.'),
    spawns: wave('north', { shambler: 18, phantom: 9 }, { sideWeights: [6, 1, 1, 1] }),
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

  // a swamp: a long trickle of ones and twos, and bloaters that burst into crawlers
  night('night-trickle', 'Slow Drip', {
    scene: 'swamp',
    inlet: { x: 5, y: 6 },
    mutation: swarm('In ones and twos, from every side, and they keep on coming.'),
    spawns: wave('trickle', { shambler: 15, bloater: 3 }, { groupMin: 1, groupMax: 2, groupGap: 13 }),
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

  // the blight, the week's hardest: gnawers that eat the wire, sprinters and screamers
  night('night-fullmoon', 'Full Moon', {
    scene: 'blight',
    inlet: { x: 9, y: 4 },
    mutation: swarm('Groups of 3 or 4, from every side. The worst night of the week.', 'rare'),
    spawns: wave('fullmoon', { shambler: 16, gnawer: 5, sprinter: 3, screamer: 2 }, { groupMin: 3, groupMax: 4, groupGap: 32 }),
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

/** The most zombies of one kind, and in all, a chosen wave can have. */
export const WAVE_MAX_KIND = 40;
export const WAVE_MAX = 60;

/** A night with a wave of the player's choosing (the demo's "Try another night"): type to count. */
export function nightWith(n: number, counts: Record<string, number>): DayConfig {
  const base = dayForNight(n);
  let room = WAVE_MAX;
  const zombies = Object.entries(counts).flatMap(([type, c]) => {
    const count = Math.max(0, Math.min(WAVE_MAX_KIND, room, Math.floor(c) || 0));
    room -= count;
    return count ? [{ type, count }] : [];
  });
  const total = WAVE_MAX - room;
  const usual = base.spawns.zombies.reduce((a, z) => a + z.count, 0);
  if (!total) return base;
  return {
    ...base,
    id: `${base.id}-own`,
    spawns: { ...base.spawns, zombies },
    // a bigger wave takes longer to walk in, so dawn comes later
    raidMaxSeconds: base.raidMaxSeconds + Math.max(0, total - usual) * 3,
  };
}
