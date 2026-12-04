// What a player gets goes by the nights they've won: a crate of parts for each, a bigger kit,
// and a bigger wave. (Night by night, it's the map and its quirk that change.) Someone new
// has saws, levers, wire and wood, and a handful of zombies; with every crate won it's the
// whole wave. Everyone of a level is offered the same, and whoever picks the same gets the same.

import { AMOUNTS } from './amounts';
import type { Draft, DraftOffer, Pick } from './build/draft';
import type { ZombieGroupSpec } from './types/day';

/** What each crate holds, in order. */
export const CRATES: readonly (readonly string[])[] = [['pressure_plate', 'spike_floor'], ['battery', 'flame_vent'], ['crusher', 'tesla_coil'], ['mortar', 'delay'], ['piston', 'wrecking_ball']];
/** Every crate's been opened. */
export const MAX_LEVEL = CRATES.length;

/** The parts a player who's had `level` crates hasn't got yet. */
export const lockedAt = (level: number): Set<string> => new Set(CRATES.slice(Math.max(0, level)).flat());

/** How many crates a player's had: one for each night won. (How it was, before parts came a bit at a time: for those who played then.) */
export const levelOf = (wins: number): number => Math.max(0, Math.min(MAX_LEVEL, Math.floor(wins)));

// ---- a part at a time --------------------------------------------------------------------
// Every night won is a chest, and a chest holds a piece of one part: more of it, the better
// the night went. Once it's all there it's theirs, and the next chest starts on the next.

/** The parts, in the order they're found. */
export const PART_ORDER: readonly string[] = CRATES.flat();
/** All of them found. */
export const ALL_FOUND = PART_ORDER.length;

/** How much of a part a chest holds (per cent), by the night's stars (none: a veteran's). */
export const GAINS = [20, 25, 40, 60] as const;
export const gainFor = (stars: number): number => GAINS[Math.max(0, Math.min(3, Math.round(stars)))] as number;

/** Where they've got to: parts found, and how much of the next (per cent). */
export interface Found {
  got: number;
  bit: number;
}

/** A chest opened: more of the part they're on, and it's theirs at 100 (what's over is lost: one part a chest). */
export function advance(f: Found, stars: number): Found {
  if (f.got >= ALL_FOUND) return { got: ALL_FOUND, bit: 0 };
  const bit = f.bit + gainFor(stars);
  return bit >= 100 ? { got: f.got + 1, bit: 0 } : { got: f.got, bit };
}

/** Where they've got to, as one number (parts found times 100, plus the bit of the next). */
export const foundAt = (f: Found): number => f.got * 100 + f.bit;
export const foundOf = (n: number): Found => ({ got: Math.max(0, Math.min(ALL_FOUND, Math.floor(n / 100))), bit: Math.max(0, Math.round(n % 100)) });

/** The level parts found put them at: a level's draft comes with its first part, the rest of it when the second's found. */
export const levelFor = (got: number): number => Math.max(0, Math.min(MAX_LEVEL, Math.ceil(got / 2)));

/** The parts not found yet. */
export const lockedFrom = (got: number): Set<string> => new Set(PART_ORDER.slice(Math.max(0, got)));

/** How much of a night's wave comes, by level. */
const WAVES = [0.3, 0.4, 0.5, 0.62, 0.76, 1] as const;
export const waveAt = (level: number): number => WAVES[Math.max(0, Math.min(MAX_LEVEL, level))] as number;

/** A night's wave for a player of this level: fewer of each kind (and no guests for someone new), but always some of what leads it. */
export function zombiesAt(zombies: readonly ZombieGroupSpec[], level: number, legacy = false): ZombieGroupSpec[] {
  if (level >= MAX_LEVEL) return zombies.map((z) => ({ ...z }));
  const k = waveAt(level);
  const out = zombies.flatMap((z, i) => {
    if (i > 1 && level < 2) return [];
    return [{ ...z, count: Math.max(1, Math.round(z.count * k)) }];
  });
  // (on the first nights only a couple can do anything special: the rest just walk)
  const cap = (legacy ? LEGACY_SPECIALS : SPECIALS)[level];
  if (cap === undefined) return out;
  let left = cap;
  let walk = 0;
  for (const z of out) {
    if (z.type === 'shambler') continue;
    const keep = Math.min(z.count, left);
    walk += z.count - keep;
    z.count = keep;
    left -= keep;
  }
  const kept = out.filter((z) => z.count > 0);
  if (!walk) return kept;
  const plain = kept.find((z) => z.type === 'shambler');
  if (plain) plain.count += walk;
  else kept.unshift({ ...(out[0] as ZombieGroupSpec), type: 'shambler', count: walk });
  return kept;
}

/** How many with an ability come on a night, at the first levels (by level). */
const LEGACY_SPECIALS: readonly number[] = [2, 3];
const SPECIALS: readonly number[] = [1, 2, 4];

// ---- the draft: power, what kills, a backup ----------------------------------------------

/** What each round asks. */
export const ASKS = ['Choose power', 'Choose a trap', 'Choose a backup'] as const;

interface Deal {
  power: readonly string[];
  kill: readonly string[];
  /** What's offered after (the one taken to kill with left out). */
  backup: readonly string[];
}

/** What's offered at each level; with every part, it goes by the night. */
const DEALS: readonly (readonly Deal[])[] = [
  [{ power: ['latch'], kill: ['saw_blade'], backup: ['walls', 'latch', 'saw_blade+'] }],
  [{ power: ['pressure_plate', 'latch'], kill: ['spike_floor', 'saw_blade'], backup: ['saw_blade', 'spike_floor', 'walls', 'latch'] }],
  [{ power: ['battery', 'pressure_plate', 'latch'], kill: ['flame_vent', 'spike_floor', 'saw_blade'], backup: ['flame_vent', 'saw_blade', 'spike_floor', 'walls'] }],
  [{ power: ['battery', 'pressure_plate', 'latch'], kill: ['tesla_coil', 'crusher', 'saw_blade'], backup: ['spike_floor', 'flame_vent', 'walls'] }],
  [{ power: ['battery', 'pressure_plate', 'latch'], kill: ['mortar', 'tesla_coil', 'spike_floor'], backup: ['delay', 'saw_blade', 'crusher'] }],
  [
    { power: ['battery', 'pressure_plate', 'latch'], kill: ['wrecking_ball', 'saw_blade', 'tesla_coil'], backup: ['piston', 'spike_floor', 'flame_vent'] },
    { power: ['battery', 'pressure_plate', 'latch'], kill: ['flame_vent', 'spike_floor', 'mortar'], backup: ['saw_blade', 'delay', 'crusher'] },
  ],
];

const p = (type: string, parts: Record<string, number>, materials?: DraftOffer['materials']): DraftOffer => ({ type, parts, ...(materials ? { materials } : {}) });

/** How each way to power it comes. */
const POWER: Record<string, DraftOffer> = {
  latch: p('latch', { latch: 2 }),
  pressure_plate: p('pressure_plate', { pressure_plate: 7 }),
  battery: p('battery', { battery: 3, latch: 1 }),
};
/** How many of each to kill with, before it's evened out (see AMOUNTS), and what it can't do without. */
const KILL: Record<string, { n: number; plates?: number; stone?: number }> = {
  saw_blade: { n: 10 },
  spike_floor: { n: 12 },
  flame_vent: { n: 3 },
  crusher: { n: 5, plates: 6 },
  tesla_coil: { n: 3 },
  mortar: { n: 2, stone: 10 },
  wrecking_ball: { n: 3 },
};
/** Half as much of it, as a backup. */
const HALF = 0.5;

function trap(type: string, k: number): DraftOffer {
  const t = KILL[type] as (typeof KILL)[string];
  const many = (n: number) => Math.max(1, Math.round(n * k));
  return { type, parts: { [type]: many(t.n), ...(t.plates ? { pressure_plate: many(t.plates) } : {}) }, ...(t.stone ? { materials: { stone: many(t.stone) } } : {}) };
}

function backup(type: string, k: number): DraftOffer {
  if (type === 'walls') return { type, materials: { wood: 16, stone: 8 } };
  if (type === 'latch') return p(type, { latch: 2 }, { wire: 8 });
  if (type === 'delay') return p(type, { delay: 2, latch: 1, saw_blade: Math.max(2, Math.round(4 * k)) }, { wire: 8 });
  if (type === 'piston') return p(type, { piston: 2, saw_blade: Math.max(2, Math.round(4 * k)) }, { wood: 6 });
  return { ...trap(type.replace('+', ''), k * HALF), type: type.replace('+', '') };
}

/** A way through the draft, as it's known in AMOUNTS. */
export const wayOf = (level: number, deal: number, power: string, kill: string, back: string): string => `${level}.${deal}:${power}:${kill}:${back}`;

const BASE: Draft['base'] = { kit: { latch: 1 }, materials: { wire: 32, wood: 28, stone: 4 } };

/** Every way through the draft at a level. */
export function waysAt(level: number): { deal: number; picks: number[]; way: string }[] {
  const out: { deal: number; picks: number[]; way: string }[] = [];
  (DEALS[level] as readonly Deal[]).forEach((d, deal) => {
    d.power.forEach((pw, i) =>
      d.kill.forEach((kl, j) => after(d, kl).forEach((bk, l) => out.push({ deal, picks: [i, j, l], way: wayOf(level, deal, pw, kl, bk) }))),
    );
  });
  return out;
}

/** A deal with what isn't found yet taken out (there's always something left in each round). */
function without(d: Deal, locked: Set<string>): Deal {
  const keep = (list: readonly string[]) => {
    const left = list.filter((t) => !locked.has(t.replace('+', '')));
    return left.length ? left : list.slice(-1);
  };
  return { power: keep(d.power), kill: keep(d.kill), backup: keep(d.backup) };
}

const after = (d: Deal, kill: string): string[] => d.backup.filter((t) => t !== kill).slice(0, 3);

/** A night's draft, for a player of this level who's picked this much. How much they get of each is evened out for the whole of what they've picked. */
export function draftAt(draft: Draft, level: number, picks: readonly Pick[] = [], got?: number): Draft {
  const at = Math.max(0, Math.min(MAX_LEVEL, level));
  const deals = DEALS[at] as readonly Deal[];
  const deal = (draft.deal ?? 0) % deals.length;
  const d = without(deals[deal] as Deal, got === undefined ? new Set() : lockedFrom(got));
  const pw = d.power[picks[0] ?? -1];
  const kl = d.kill[picks[1] ?? -1];
  const backs = after(d, kl ?? '');
  const bk = backs[picks[2] ?? -1];
  const k = pw && kl && bk ? (AMOUNTS[wayOf(at, deal, pw, kl, bk)] ?? 1) : 1;
  return { base: BASE, rounds: [d.power.map((t) => POWER[t] as DraftOffer), d.kill.map((t) => trap(t, k)), backs.map((t) => backup(t, k))], asks: ASKS };
}
