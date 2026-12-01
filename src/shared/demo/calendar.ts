// The seeds the nights are made from, in order, and how many pieces the veteran's build takes
// on each (what three stars have to beat). Every one was checked with the build generator:
// all three of its waves can be held from its drafts. scripts/calendar.test.ts makes this.

export const SEEDS: readonly number[] = [10, 5, 7, 2, 3, 4, 1, 3, 3, 12, 8, 3, 14, 1, 17, 22, 4, 7, 6, 4, 1, 1, 25, 1, 1, 7, 1, 3, 3, 2, 1, 12, 7, 1, 1, 11, 1, 3, 4, 2, 1, 4, 1, 1, 5];
export const PARS: readonly number[] = [39, 54, 47, 49, 46, 48, 47, 39, 45, 50, 49, 50, 51, 49, 43, 49, 50, 47, 49, 40, 51, 43, 49, 47, 43, 51, 48, 27, 47, 50, 51, 52, 39, 47, 48, 42, 50, 44, 46, 45, 48, 47, 45, 48, 44];
/** Where the house stands on a player's first nights, by night: the tile nearest the inlet that every wave can be held from with the first kits (scripts/homes.test.ts). */
export const HOMES: readonly (readonly [number, number])[] = [[5, 11], [9, 3], [10, 8], [8, 10], [7, 6], [8, 3], [5, 10], [10, 9], [3, 8], [10, 6], [8, 10], [7, 5], [5, 10], [12, 4], [7, 9], [7, 10], [9, 5], [8, 9], [7, 4], [5, 6], [5, 8], [3, 5], [9, 8], [4, 5], [7, 9], [5, 5], [4, 8], [9, 11], [7, 9], [8, 9], [11, 11], [8, 4], [9, 3], [7, 5], [10, 10], [6, 9], [12, 8], [10, 9], [10, 11], [9, 6], [7, 5], [10, 7], [6, 5], [5, 8], [6, 7]];
