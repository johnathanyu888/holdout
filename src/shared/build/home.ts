// Where the house stands on a player's first nights: it's put down for them, by the power
// inlet, and it stays there. (Later, where it goes is theirs to choose.)

import { homeOf } from '../demo/days';
import type { Tile } from '../grid';
import { emptyContraption } from '../types/build';
import type { DayConfig } from '../types/day';
import { checkHouse } from './rules';

/** How many crates' worth of nights the house is placed for them. */
export const HOUSE_FIXED = 2;

/** The tile for it on night `n` (null: something's in the way). */
export function homeFor(n: number, day: DayConfig): Tile | null {
  const [x, y] = homeOf(n);
  return checkHouse(day, emptyContraption(), x, y) ? null : { x, y };
}
