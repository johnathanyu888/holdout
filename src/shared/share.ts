// "Share my result": the comment's text. It starts as a line made from the result, and
// the player can edit it before it's posted (as them). The server tidies their words
// (cleanShareText), and makes the line itself from checked numbers if there are none.

import { dayForNight } from './demo/days';

export interface ShareRequest {
  night: number;
  outcome: 'won' | 'lost';
  killed: number;
  spawned: number;
  seconds: number;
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

const int = (v: unknown, max: number): number => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0;
};

/** A request from outside, checked and clamped; null if it isn't one. */
export function cleanShare(raw: unknown): ShareRequest | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.outcome !== 'won' && r.outcome !== 'lost') return null;
  const night = int(r.night, 100_000);
  const spawned = int(r.spawned, 200);
  if (night < 1 || spawned < 1) return null;
  const src = typeof r.built === 'object' && r.built !== null ? (r.built as Record<string, unknown>) : {};
  const built: Record<string, number> = {};
  for (const [type] of NAMES) {
    const n = int(src[type], 256);
    if (n) built[type] = n;
  }
  const secs = Number(r.seconds);
  return {
    night,
    outcome: r.outcome,
    spawned,
    killed: Math.min(int(r.killed, 200), spawned),
    seconds: Number.isFinite(secs) ? Math.max(0, Math.min(600, secs)) : 0,
    built,
  };
}

export function shareText(s: ShareRequest): string {
  const name = dayForNight(s.night).mutationName;
  const head =
    s.outcome === 'won'
      ? `Held out on Night ${s.night} (${name}): ${s.killed}/${s.spawned} zombies down in ${s.seconds.toFixed(1)}s.`
      : `Overrun on Night ${s.night} (${name}) after ${s.seconds.toFixed(1)}s: ${s.killed}/${s.spawned} zombies down.`;
  const list = NAMES.filter(([t]) => s.built[t]).map(([t, one, many]) => `${s.built[t]} ${s.built[t] === 1 ? one : many}`);
  return list.length ? `${head}\n\nMy build: ${list.join(', ')}.` : head;
}

/** The longest comment a player can share. */
export const SHARE_MAX = 600;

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
