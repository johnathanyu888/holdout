// The words of the midnight posts: how the night went for everyone, and its Build of the Day.

import { dayForNight } from './demo/days';
import type { NightReport } from './types/api';

/** 1,204 */
export const num = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const nightName = (n: number): string => `Night ${n}, ${dayForNight(n).mutationName}`;
const kind = (type: string): string => type; // (a kind's id is its name)

/** "312 held, 1,204 overrun" */
export const tally = (r: NightReport): string => `${num(r.held)} held, ${num(r.overrun)} overrun`;

/** "The sprinter got into the most houses: 640." */
export const deadliestLine = (r: NightReport): string | null =>
  r.deadliest ? `Deadliest: the ${kind(r.deadliest.type)}, ${num(r.deadliest.n)} ${r.deadliest.n === 1 ? 'house' : 'houses'}` : null;

export const reportTitle = (r: NightReport): string => `${nightName(r.night)}: ${tally(r)}${r.deadliest ? `. Deadliest zombie: the ${kind(r.deadliest.type)}` : ''}`;

export const bestTitle = (r: NightReport): string =>
  r.best ? `Build of the Day, ${nightName(r.night)}: u/${r.best.by} held with ${r.best.size} pieces in ${r.best.seconds.toFixed(1)}s` : `Build of the Day, ${nightName(r.night)}`;

/** The same for old Reddit, where the game can't be shown. */
export function reportText(r: NightReport): string {
  const lines = [`**${nightName(r.night)}**, by first tries: ${tally(r)}.`, `${num(r.killed)} zombies killed.`];
  const d = deadliestLine(r);
  if (d) lines.push(`${d}.`);
  if (r.best) lines.push(`Build of the Day: u/${r.best.by}, ${r.best.size} pieces, ${r.best.seconds.toFixed(1)}s, ${num(r.best.score)} points.`);
  return lines.join('\n\n');
}
