// Parts come a few at a time: a new player has the simplest, and each night won (or just
// played, so nobody's stuck) brings a crate with more. A night's draft is the same for
// everyone but for the parts a player hasn't got yet, which are swapped for ones they have.

import type { Draft, DraftOffer } from './build/draft';

/** What each crate holds, in order. */
export const CRATES: readonly (readonly string[])[] = [['flame_vent', 'crusher'], ['tesla_coil', 'delay'], ['mortar', 'piston'], ['wrecking_ball']];
/** Every crate's been opened. */
export const MAX_LEVEL = CRATES.length;

/** The parts a player who's had `level` crates hasn't got yet. */
export const lockedAt = (level: number): Set<string> => new Set(CRATES.slice(Math.max(0, level)).flat());

/** How many crates a player's had: one for each night won, or each night played before tonight. */
export const levelOf = (wins: number, playedBefore: number): number => Math.max(0, Math.min(MAX_LEVEL, Math.max(wins, playedBefore)));

/** What's offered instead of a part that's locked, by round: [left, right]. */
const INSTEAD: readonly [DraftOffer, DraftOffer][] = [
  [{ parts: { saw_blade: 4 } }, { parts: { spike_floor: 5 } }],
  [{ parts: { saw_blade: 2, latch: 1 } }, { parts: { spike_floor: 3, pressure_plate: 2 } }],
  [{ parts: { latch: 1 }, materials: { wire: 8 } }, { parts: { pressure_plate: 2 }, materials: { wood: 6 } }],
  [{ parts: { saw_blade: 3 } }, { parts: { spike_floor: 4, pressure_plate: 1 } }],
  [{ materials: { wood: 9, stone: 5 } }, { materials: { wire: 14, wood: 6 } }],
];

/** A night's draft, for a player who's had this many crates. */
export function draftAt(draft: Draft, level: number): Draft {
  if (level >= MAX_LEVEL) return draft;
  const locked = lockedAt(level);
  const swap = (o: DraftOffer, round: number, side: 0 | 1): DraftOffer => (Object.keys(o.parts ?? {}).some((t) => locked.has(t)) ? (INSTEAD[round]?.[side] ?? { materials: { wire: 10 } }) : o);
  return { ...draft, rounds: draft.rounds.map(([a, b], i) => [swap(a, i, 0), swap(b, i, 1)]) };
}
