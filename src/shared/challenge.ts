// Open challenges: every shared build is one. Anyone can try to hold the same night with the
// same kit and fewer pieces, and only their first try counts. These are its words.

import type { Beaten } from './types/api';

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
