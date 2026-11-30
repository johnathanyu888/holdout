// "Share my result": the comment's text, made here so the player's preview and what
// the server posts are the same words. The server makes it again from checked numbers
// (it never posts text sent by the client).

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
