// A night, made from its number and a seed: the place, the map, tonight's quirk, who comes and
// how, and the draft. Everything is drawn from lists here, so every night is its own; which
// seeds are used is in calendar.ts, where each has been checked to be winnable.
//
// Each night has three waves it could be, by which kind leads it: the players vote for one
// the night before (the first if nobody does).

import type { Draft, DraftOffer } from '../build/draft';
import { type RngState, nextInt, seedRng, shuffle } from '../sim/core/rng';
import { GRID } from '../grid';
import type { DayConfig, Fixture, Rank, SceneName, SpawnSpec } from '../types/day';
import { MAPS, layOut } from './maps';

export const SCENES: readonly SceneName[] = ['meadow', 'orchard', 'graveyard', 'canyon', 'snow', 'swamp', 'blight'];
const PLACE: Record<SceneName, string> = { meadow: 'Green', orchard: 'Amber', graveyard: 'Hollow', canyon: 'Red', snow: 'White', swamp: 'Drowned', blight: 'Black' };

/** The broken machine each place has: what would be left standing there. */
const MACHINES: Record<SceneName, Pick<Fixture, 'type' | 'repairSeconds' | 'config'>> = {
  meadow: { type: 'saw_blade', repairSeconds: 20 }, // the sawmill's
  orchard: { type: 'crusher', repairSeconds: 25 }, // a cider press
  graveyard: { type: 'tesla_coil', repairSeconds: 45 }, // somebody was raising the dead
  canyon: { type: 'mortar', repairSeconds: 40, config: { ammo: 6 } }, // the miners', still loaded
  snow: { type: 'flame_vent', repairSeconds: 35 }, // the camp's burner
  swamp: { type: 'wrecking_ball', repairSeconds: 40 }, // off a sunken salvage crane
  blight: { type: 'spike_floor', repairSeconds: 15 }, // grown through with crystal
};

/** The kinds that can lead a wave: how many come, beside how many shamblers, and what it's called. */
const LEADS: Record<string, { n: number; shamblers: number; name: string; rank: Rank }> = {
  sprinter: { n: 9, shamblers: 18, name: 'Rush', rank: 'common' },
  screamer: { n: 4, shamblers: 20, name: 'Choir', rank: 'uncommon' },
  mender: { n: 4, shamblers: 18, name: 'Vigil', rank: 'uncommon' },
  brute: { n: 3, shamblers: 16, name: 'Quake', rank: 'rare' },
  phantom: { n: 8, shamblers: 18, name: 'Veil', rank: 'uncommon' },
  bloater: { n: 3, shamblers: 16, name: 'Rot', rank: 'rare' },
  gnawer: { n: 5, shamblers: 17, name: 'Feast', rank: 'uncommon' },
  brood: { n: 4, shamblers: 16, name: 'Brood', rank: 'rare' },
  riot: { n: 4, shamblers: 16, name: 'March', rank: 'rare' },
  digger: { n: 6, shamblers: 17, name: 'Tremor', rank: 'uncommon' },
};
export const LEAD_KINDS = Object.keys(LEADS);

/** How they come. */
const PATTERNS: { text: string; spawn: Partial<SpawnSpec> }[] = [
  { text: 'Groups of 2 or 3, from every side.', spawn: { groupMin: 2, groupMax: 3, groupGap: 19 } },
  { text: 'Groups of 2 or 3, mostly from the east and the west.', spawn: { groupMin: 2, groupMax: 3, groupGap: 19, sideWeights: [1, 5, 1, 5] } },
  { text: 'Groups of 2 or 3, mostly from the north and the south.', spawn: { groupMin: 2, groupMax: 3, groupGap: 19, sideWeights: [5, 1, 5, 1] } },
  { text: 'Packs of 4 or 5, with a pause between them.', spawn: { groupMin: 4, groupMax: 5, groupGap: 42 } },
  { text: 'In ones and twos, and they keep on coming.', spawn: { groupMin: 1, groupMax: 2, groupGap: 13 } },
  { text: 'Most of them out of the north.', spawn: { groupMin: 2, groupMax: 3, groupGap: 20, sideWeights: [6, 1, 1, 1] } },
  { text: 'Most of them out of the south.', spawn: { groupMin: 2, groupMax: 3, groupGap: 20, sideWeights: [1, 1, 6, 1] } },
  { text: 'Groups of 3 or 4, from every side.', spawn: { groupMin: 3, groupMax: 4, groupGap: 32 } },
];

/** A night's one odd rule (see the sim for what each does). */
export interface Quirk {
  id: 'surge' | 'blackout' | 'mud' | 'frenzy' | 'brittle' | 'thick' | 'moonlit';
  name: string;
  text: string;
}
export const QUIRKS: readonly Quirk[] = [
  { id: 'surge', name: 'Power surge', text: 'The inlet runs 5 traps' },
  { id: 'blackout', name: 'Blackout', text: 'The inlet is dead' },
  { id: 'mud', name: 'Deep mud', text: 'Slower zombies, wires wear faster' },
  { id: 'frenzy', name: 'Frenzy', text: 'Faster zombies, less health' },
  { id: 'brittle', name: 'Rust', text: 'Traps wear out faster' },
  { id: 'thick', name: 'Thick skins', text: 'Tougher zombies, but slower' },
  { id: 'moonlit', name: 'Full moon', text: 'Two of each spell' },
];

const SPECIALS: DraftOffer[] = [
  { parts: { mortar: 1 }, materials: { stone: 4 } },
  { parts: { flame_vent: 1 } },
  { parts: { wrecking_ball: 1 } },
  { parts: { crusher: 2, pressure_plate: 2 } },
  { parts: { tesla_coil: 1 } },
];
const HELP: DraftOffer[] = [{ parts: { pressure_plate: 3 } }, { parts: { latch: 1, delay: 1 } }, { parts: { battery: 1, pressure_plate: 1 } }, { parts: { piston: 1, pressure_plate: 1 } }];

const pick = <T>(r: RngState, list: readonly T[]): T => list[nextInt(r, 0, list.length - 1)] as T;
const two = (r: RngState, list: readonly DraftOffer[]): [DraftOffer, DraftOffer] => {
  const [a, b] = shuffle(r, [...list]);
  return [a as DraftOffer, b as DraftOffer];
};

function draft(r: RngState): Draft {
  const first: [DraftOffer, DraftOffer] = [{ parts: { saw_blade: 4 } }, { parts: { spike_floor: 5 } }];
  const fourth: [DraftOffer, DraftOffer] = nextInt(r, 0, 1)
    ? [{ parts: { saw_blade: 3, pressure_plate: 1 } }, { parts: { spike_floor: 4, pressure_plate: 1 } }]
    : [{ parts: { saw_blade: 3 } }, { parts: { crusher: 2, pressure_plate: 2 } }];
  return {
    base: { kit: { latch: 1, pressure_plate: 4, battery: 1, saw_blade: 3 }, materials: { wire: 28, wood: 20, stone: 9 } },
    rounds: [nextInt(r, 0, 1) ? first : [first[1], first[0]], two(r, SPECIALS), two(r, HELP), fourth, [{ materials: { wood: 9, stone: 5 } }, { materials: { wire: 14, wood: 6 } }]],
  };
}

/** The three kinds that could lead night `n` with this seed: what's voted on. */
export function leadsOf(n: number, seed: number): [string, string, string] {
  const r = seedRng(`holdout:night:${n}:${seed}:leads`);
  return shuffle(r, [...LEAD_KINDS]).slice(0, 3) as [string, string, string];
}

/** Where night `n` is: never the same place twice running. */
export function sceneOf(n: number): SceneName {
  const block = Math.floor((n - 1) / SCENES.length);
  const of = (b: number) => shuffle(seedRng(`holdout:scenes:${b}`), [...SCENES]);
  const order = of(block);
  if (block > 0 && order[0] === of(block - 1)[SCENES.length - 1]) order.push(order.shift() as SceneName);
  return order[(n - 1) % SCENES.length] as SceneName;
}

/** A place's machine, on a free tile a little way in from the edge and off the inlet. */
function machine(r: RngState, scene: SceneName, map: ReturnType<typeof layOut>): Fixture {
  const taken = (x: number, y: number) =>
    Math.abs(x - map.inlet.x) + Math.abs(y - map.inlet.y) <= 1 || map.obstacles.some((o) => x >= o.x && x < o.x + (o.w ?? 1) && y >= o.y && y < o.y + (o.h ?? 1));
  for (;;) {
    const x = nextInt(r, 2, GRID - 3);
    const y = nextInt(r, 2, GRID - 3);
    const rot = nextInt(r, 0, 3) as Fixture['rot'];
    if (!taken(x, y)) return { ...MACHINES[scene], x, y, rot, broken: true };
  }
}

/** Night `n` from this seed, led by the variant-th of its three kinds. */
export function makeNight(n: number, seed: number, variant: number): DayConfig {
  const r = seedRng(`holdout:night:${n}:${seed}`);
  const scene = sceneOf(n);
  const map = layOut(pick(r, MAPS), nextInt(r, 0, 7));
  const pattern = pick(r, PATTERNS);
  const quirk = nextInt(r, 0, 9) < 3 ? undefined : pick(r, QUIRKS);
  const lead = leadsOf(n, seed)[variant] as string;
  const l = LEADS[lead] as (typeof LEADS)[string];
  // now and then a couple of another kind with them
  const zombies = [
    { type: 'shambler', count: l.shamblers },
    { type: lead, count: l.n },
  ];
  const guest = nextInt(r, 0, 2) === 0 ? pick(r, ['sprinter', 'phantom', 'digger'].filter((t) => t !== lead)) : null;
  if (guest) {
    (zombies[0] as { count: number }).count -= 3;
    zombies.push({ type: guest, count: 3 });
  }
  const total = zombies.reduce((a, z) => a + z.count, 0);
  const groups = Math.ceil(total / (((pattern.spawn.groupMin ?? 2) + (pattern.spawn.groupMax ?? 3)) / 2));
  const rank = l.rank;
  // (the draft is the same whichever kind leads)
  const d = draft(seedRng(`holdout:night:${n}:${seed}:draft`));
  return {
    id: `night-${n}-${seed}-${variant}`,
    mutationName: `${PLACE[scene]} ${l.name}`,
    mutationBlurb: pattern.text,
    mutation: { zombie: 'shambler', rank, ability: { name: 'Swarm', text: pattern.text } },
    scene,
    ...(quirk ? { quirk } : {}),
    inlet: map.inlet,
    houseBand: 2,
    kit: {},
    materials: { wire: 0, wood: 0, stone: 0 },
    buildSeconds: 120,
    raidMaxSeconds: Math.max(90, Math.ceil((10 + groups * (pattern.spawn.groupGap ?? 19)) / 10) + 45),
    spawns: { seed: `holdout:${n}:${seed}:${variant}`, zombies, firstStep: 10, groupGap: 19, groupMin: 2, groupMax: 3, ...pattern.spawn },
    par: 0,
    draft: d,
    fixtures: [machine(seedRng(`holdout:night:${n}:${seed}:machine`), scene, map)],
    obstacles: map.obstacles,
  };
}
