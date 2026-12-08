// "How last night was won" when there's no Build of the Day to show: the house's own build.

import { BUILDS, HOUSE } from '@shared/demo/house';
import { RUN_VERSION, type Run, playRun, starsFor } from '@shared/run';
import { MAX_LEVEL } from '@shared/unlocks';
import type { SavedRun, WatchItem } from '@shared/types/api';
import type { Contraption } from '@shared/types/build';

type Made = { saved: SavedRun; item: WatchItem };
const made = new Map<number, Made>();

/** The house's build `back` nights before `tonight`, wrapping round the calendar's builds (one back is last night). */
export function houseRun(tonight: number, back = 1): Made | null {
  if (!BUILDS.length) return null;
  const night = (((tonight - back - 1) % BUILDS.length) + BUILDS.length) % BUILDS.length + 1;
  const had = made.get(night);
  if (had) return had;
  const raw = BUILDS[(night - 1) % BUILDS.length];
  if (!raw) return null;
  const run: Run = { v: RUN_VERSION, night, variant: 0, level: MAX_LEVEL, picks: [2, 1, 0], repaired: [], cleared: [], build: JSON.parse(raw) as Contraption, inputs: [], left: 0 };
  const result = playRun(run);
  const saved: SavedRun = { id: 'house', by: HOUSE, run, result };
  const got: Made = {
    saved,
    item: { id: 'house', by: HOUSE, night, outcome: result.outcome, killed: result.killed, spawned: result.spawned, size: result.size, seconds: result.seconds, stars: starsFor(night, result.outcome, result.size), best: true, build: run.build },
  };
  made.set(night, got);
  return got;
}
