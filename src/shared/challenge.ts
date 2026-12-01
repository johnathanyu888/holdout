// Open challenges: every shared build is one. Anyone can try to hold the same night with the
// same kit and fewer pieces, and only their first try counts. It can be tried from an empty field
// (one piece fewer will do) or by improving the build itself (a tenth fewer).

import type { Beaten } from './types/api';
import type { Contraption } from './types/build';

/** The most pieces that beat a build of this size. */
export const targetOf = (size: number, improving: boolean): number => (improving ? Math.min(size - 1, Math.floor(size * 0.9)) : size - 1);

/** Is this build the other one, improved (at least half of it's still there)? */
export function isImproved(mine: Contraption, theirs: Contraption): boolean {
  const pieces = (c: Contraption) => [...c.parts.map((p) => `${p.type}:${p.x},${p.y}`), ...c.wires.map((w) => `wire:${w.x},${w.y}`), ...c.walls.map((w) => `${w.material}:${w.x},${w.y}`)];
  const have = new Set(pieces(mine));
  const of = pieces(theirs);
  return of.length > 0 && of.filter((p) => have.has(p)).length * 2 >= of.length;
}

/** From here on it's said how many have beaten it, not how many lost. */
const MANY = 10;

/** Its title, if it has one: nobody's beaten it, though some have tried. */
export const undefeated = (b: Beaten): boolean => b.tries > 0 && b.n === 0;

/** How it stands, in a line. */
export function challengeLine(b: Beaten): string {
  if (!b.tries) return 'Nobody has dared to try yet';
  if (!b.n) return b.tries === 1 ? '1 tried and lost' : `All ${b.tries.toLocaleString('en-US')} who tried lost`;
  const lost = Math.round(((b.tries - b.n) / b.tries) * 100);
  if (b.n >= MANY || lost === 0) return `${b.n.toLocaleString('en-US')} ${b.n === 1 ? 'player has' : 'players have'} beaten it`;
  return `${lost}% lost`;
}
