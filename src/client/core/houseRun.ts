// "How last night was won" when there's no Build of the Day to show: the house's own build.

import { BUILDS, HOUSE } from '@shared/demo/house';
import { RUN_VERSION, type Run, playRun, starsFor } from '@shared/run';
import { MAX_LEVEL } from '@shared/unlocks';
import type { SavedRun, WatchItem } from '@shared/types/api';
import type { Contraption } from '@shared/types/build';

let made: { saved: SavedRun; item: WatchItem } | null = null;

/** The house's build for the night before `tonight` (the last of the calendar's, on the first night). */
export function houseRun(tonight: number): typeof made {
  if (made || !BUILDS.length) return made;
  const night = tonight > 1 ? tonight - 1 : BUILDS.length;
  const raw = BUILDS[(night - 1) % BUILDS.length];
  if (!raw) return null;
  const run: Run = { v: RUN_VERSION, night, variant: 0, level: MAX_LEVEL, picks: [0, 0, 0, 0, 0], repaired: [], cleared: [], build: JSON.parse(raw) as Contraption, inputs: [], left: 0 };
  const result = playRun(run);
  const saved: SavedRun = { id: 'house', by: HOUSE, run, result };
  made = {
    saved,
    item: { id: 'house', by: HOUSE, night, outcome: result.outcome, killed: result.killed, spawned: result.spawned, size: result.size, seconds: result.seconds, stars: starsFor(night, result.outcome, result.size), best: true, beaten: { n: 0, tries: 0, best: null } },
  };
  return made;
}
