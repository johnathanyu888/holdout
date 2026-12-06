// The nights, by date (UTC, so everyone everywhere has the same one). Each is made from its
// number by nightGen.ts, with a seed from the calendar that's been checked to be winnable.
// Which of its three waves it is, the players voted on (setVariant, from the server).

import type { DayConfig } from '../types/day';
import { type Made, designedNight } from '../design';
import { HOMES, PARS, SEEDS } from './calendar';
import { leadsOf, makeNight } from './nightGen';

/** Night 1 (midnight UTC). */
export const FIRST_NIGHT = Date.UTC(2026, 10, 30);
const DAY_MS = 86_400_000;

const variants = new Map<number, number>();
/** Which wave night `n` turned out to be. */
export function setVariant(n: number, v: number): void {
  variants.set(n, v);
}
export const variantOf = (n: number): number => variants.get(n) ?? 0;

const designs = new Map<number, Made>();
const designed = new Map<number, DayConfig>();
/** Night `n` was made by a player (null: it wasn't). */
export function setDesign(n: number, m: Made | null): void {
  designed.delete(n);
  if (m) designs.set(n, m);
  else designs.delete(n);
}
export const designOf = (n: number): Made | null => designs.get(n) ?? null;

const at = (n: number) => (Math.max(1, n) - 1) % SEEDS.length;
const made = new Map<string, DayConfig>();

/** The day for a night's number (as it was voted, unless a variant is asked for). */
export function dayForNight(n: number, variant = variantOf(n)): DayConfig {
  const m = designs.get(n);
  if (m) {
    let d = designed.get(n);
    if (!d) designed.set(n, (d = designedNight(generated(n, 0), m)));
    return d;
  }
  return generated(n, variant);
}

/** Night `n` as the calendar makes it (no player's design). */
function generated(n: number, variant: number): DayConfig {
  const i = at(n);
  const id = `${i}:${variant}`;
  let d = made.get(id);
  if (!d) made.set(id, (d = makeNight(i + 1, SEEDS[i] as number, variant)));
  return d;
}

/** The three kinds that could lead night `n`. */
export const leadsFor = (n: number): [string, string, string] => leadsOf(at(n) + 1, SEEDS[at(n)] as number);

/** How many pieces the veteran's build takes on night `n`. */
export const parFor = (n: number): number => PARS[at(n)] ?? 40;

/** Where the house stands on night `n`, when it's placed for the player. */
export const homeOf = (n: number): readonly [number, number] => HOMES[at(n)] as readonly [number, number];

/** The first week, for the dev night picker. */
export const WEEK: DayConfig[] = Array.from({ length: 7 }, (_, i) => dayForNight(i + 1, 0));

/** Tonight's number (1 on the first night; earlier dates are night 1 too). */
export function nightNumber(now: number): number {
  return Math.max(1, Math.floor((now - FIRST_NIGHT) / DAY_MS) + 1);
}

/** The UTC start of a calendar night (ms). */
export const nightStartsAt = (night: number): number => FIRST_NIGHT + (night - 1) * DAY_MS;

/** When the next night begins (ms): the next midnight UTC, or night 2 if we're before the first. */
export function nextNightAt(now: number): number {
  return nightStartsAt(nightNumber(now) + 1);
}

/** A night's date as "Nov 30" (UTC, like the night itself). */
export function nightDate(n: number): string {
  return new Date(nightStartsAt(n)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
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
