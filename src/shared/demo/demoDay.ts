// The demo's one fixed day. Hand-authored data only; everything derived from it
// (spawn schedule, flow fields, power) is computed by the sim.
//
// Placeholder values to tune: inlet tile, kit, zombie count, par.

import type { DayConfig } from '../types/day';

export const demoDay: DayConfig = {
  id: 'demo-1',
  mutationName: 'Shamblers',
  mutationBlurb: 'Slow. Hungry. They come from every side.',
  mutation: {
    zombie: 'shambler',
    rank: 'common',
    ability: { name: 'Swarm', text: 'Groups of 2 or 3, from every side.' },
  },
  inlet: { x: 10, y: 5 },
  houseBand: 2,
  kit: {
    pressure_plate: 6,
    delay: 2,
    saw_blade: 3,
    spike_floor: 3,
    piston: 2,
    latch: 1,
    battery: 1,
    mortar: 1,
    flame_vent: 1,
    crusher: 1,
    wrecking_ball: 1,
  },
  materials: { wire: 36, wood: 18, stone: 8 },
  buildSeconds: 240,
  raidMaxSeconds: 90,
  spawns: {
    seed: 'holdout:demo-1',
    zombies: [
      { type: 'shambler', count: 26 },
      { type: 'screamer', count: 4 },
    ],
    firstStep: 10,
    groupGap: 18,
    groupMin: 2,
    groupMax: 3,
  },
  par: 1000,
  // Everyone drafts from the same offers: a small base, then 7 picks of left or right.
  // Rounds 1 and 4 are attack against attack, round 6 is attack against wire: so
  // every draft ends with 2 or 3 attack cards.
  draft: {
    base: { kit: { latch: 1, pressure_plate: 3, battery: 1 }, materials: { wire: 24, wood: 12, stone: 6 } },
    rounds: [
      [{ parts: { saw_blade: 4 } }, { parts: { spike_floor: 5 } }],
      [{ parts: { mortar: 1 } }, { parts: { flame_vent: 1 } }],
      [{ parts: { pressure_plate: 3 } }, { parts: { battery: 1, pressure_plate: 1 } }],
      [{ parts: { saw_blade: 3, pressure_plate: 1 } }, { parts: { spike_floor: 4, pressure_plate: 1 } }],
      [{ parts: { latch: 1, delay: 1 } }, { parts: { piston: 1, pressure_plate: 1 } }],
      [{ parts: { saw_blade: 3 } }, { materials: { wire: 20 } }],
      [{ materials: { wood: 9, stone: 5 } }, { materials: { wire: 12 }, parts: { pressure_plate: 1 } }],
    ],
  },
  // A broken Tesla coil near the inlet: 2:00 of build time to bring it back.
  fixtures: [{ type: 'tesla_coil', x: 6, y: 8, rot: 0, broken: true, repairSeconds: 120 }],
  // Rocks bend the paths in; clearing one costs 0:30 of build time.
  obstacles: [
    { type: 'tree', x: 2, y: 5, w: 2, h: 2, clearSeconds: 50 },
    { type: 'rock', x: 12, y: 10, w: 2, h: 1, clearSeconds: 35 },
    { type: 'rock', x: 8, y: 12, w: 1, h: 2, clearSeconds: 35 },
    { type: 'tree', x: 13, y: 2, clearSeconds: 20 },
    { type: 'rock', x: 5, y: 11, clearSeconds: 15 },
  ],
};

/** Sandbox: same map and inlet, effectively unlimited kit and materials, no clock pressure. */
export const sandboxDay: DayConfig = {
  ...demoDay,
  id: 'sandbox',
  mutationName: 'Sandbox',
  mutationBlurb: 'Unlimited parts. Spawn zombies by hand.',
  kit: Object.fromEntries(Object.keys(demoDay.kit).map((k) => [k, 999])),
  materials: { wire: 999, wood: 999, stone: 999 },
  buildSeconds: 99_999,
  raidMaxSeconds: 120,
  spawns: { ...demoDay.spawns, zombies: [] },
  draft: undefined, // no draft: everything, unlimited
};
