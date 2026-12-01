// "Share result": the comment's text. The first lines are the game's own, made by the server
// from the raid (played again there), so they can't say anything that didn't happen. Under
// them goes the player's note, if they write one, tidied (cleanShareText).

import { dayForNight } from './demo/days';
import type { Run, RunResult } from './run';

export interface ShareRequest {
  night: number;
  outcome: 'won' | 'lost';
  killed: number;
  spawned: number;
  seconds: number;
  /** The veteran's build, or made from it. */
  veteran?: boolean;
  /** What was on the field: part type to count, plus wire and wall tiles. */
  built: Record<string, number>;
}

/** Singular, plural, in the order they're listed. */
const NAMES: [string, string, string][] = [
  ['saw_blade', 'saw', 'saws'],
  ['spike_floor', 'spike floor', 'spike floors'],
  ['mortar', 'mortar', 'mortars'],
  ['tesla_coil', 'Tesla coil', 'Tesla coils'],
  ['flame_vent', 'flamethrower', 'flamethrowers'],
  ['crusher', 'crusher', 'crushers'],
  ['wrecking_ball', 'wrecking ball', 'wrecking balls'],
  ['piston', 'piston', 'pistons'],
  ['latch', 'lever', 'levers'],
  ['pressure_plate', 'pressure plate', 'pressure plates'],
  ['battery', 'battery', 'batteries'],
  ['delay', 'repeater', 'repeaters'],
  ['wire', 'wire', 'wire'],
  ['wall', 'wall', 'walls'],
];

/** A run and how it went, for the line. */
export function shareOf(run: Run, r: Pick<RunResult, 'outcome' | 'killed' | 'spawned' | 'seconds'>): ShareRequest {
  const built: Record<string, number> = {};
  for (const p of run.build.parts) built[p.type] = (built[p.type] ?? 0) + 1;
  if (run.build.wires.length) built.wire = run.build.wires.length;
  if (run.build.walls.length) built.wall = run.build.walls.length;
  return { night: run.night, outcome: r.outcome, killed: r.killed, spawned: r.spawned, seconds: r.seconds, built };
}

export function shareText(s: ShareRequest): string {
  const name = dayForNight(s.night).mutationName;
  const head =
    s.outcome === 'won'
      ? `Won Night ${s.night} (${name}): ${s.killed}/${s.spawned} zombies down in ${s.seconds.toFixed(1)}s${s.veteran ? ', with the veteran build' : ''}.`
      : `Lost Night ${s.night} (${name}) after ${s.seconds.toFixed(1)}s: ${s.killed}/${s.spawned} zombies down.`;
  const list = NAMES.filter(([t]) => s.built[t]).map(([t, one, many]) => `${s.built[t]} ${s.built[t] === 1 ? one : many}`);
  const watch = 'Think you can hold it with less? Beat it in the game, under Watch builds.';
  return list.length ? `${head}\n\nMy build: ${list.join(', ')}. ${watch}` : `${head}\n\n${watch}`;
}

/** The longest note a player can add. */
export const SHARE_MAX = 300;

/** The player's own words, tidied: no control characters, no towers of blank lines, not too long. Null if nothing's left. */
export function cleanShareText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw
    .slice(0, SHARE_MAX * 4)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, SHARE_MAX)
    .trim();
  return text || null;
}

/** The whole comment: the game's lines, then the player's note. */
export function shareComment(s: ShareRequest, note: unknown): string {
  const words = cleanShareText(note);
  return words ? `${shareText(s)}\n\n${words}` : shareText(s);
}
