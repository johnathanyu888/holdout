// The week's boss. From Monday to Saturday everyone who holds a night adds one part to a field they
// all share; on Sunday the boss comes for the house in the middle of it. Anyone can put a part on
// a free tile, or on one like it to make that one stronger, so it never fills up. The field runs
// off a grid of its own: everything on it has power. Beaten, it leaves something for everyone who helped.

import { SCENES } from './demo/nightGen';
import { type Tile, edgeDistance, inLawn } from './grid';
import { createSim, step } from './sim';
import { type Contraption, type PlacedPart, type Rot, emptyContraption } from './types/build';
import type { BossEdit, BossTile } from './types/api';
import type { DayConfig } from './types/day';

/** Nights a week: it's built on all but the last, and that's when the boss comes. */
export const WEEK_NIGHTS = 7;
export const weekOf = (night: number): number => Math.floor((Math.max(1, night) - 1) / WEEK_NIGHTS) + 1;
export const raidNight = (week: number): number => week * WEEK_NIGHTS;
export const isRaidNight = (night: number): boolean => night % WEEK_NIGHTS === 0;

export const bossSeenKey = (week: number): string => `boss-intro:${week}`;
/** They've watched that week's raid (kept on the server, so it holds across devices and reloads). */
export const bossWatchedKey = (week: number): string => `boss-watched:${week}`;

const NAMES = ['The Colossus', 'The Gravedigger', 'Old Ironhide', 'The Landslide'] as const;
export const bossName = (week: number): string => NAMES[(week - 1) % NAMES.length] as string;

/** A part on the field: how many have been put into it. */
export interface BossPart {
  x: number;
  y: number;
  type: string;
  n: number;
}

/** What can be put on it, by the crate it comes in (walls always). */
const LIST: readonly [type: string, level: number][] = [
  ['saw_blade', 0],
  ['spike_floor', 1],
  ['flame_vent', 2],
  ['tesla_coil', 3],
  ['mortar', 4],
  ['wrecking_ball', 5],
];
export const BOSS_PARTS = [...LIST.map(([type]) => type), 'wall'];
export const isBossPart = (type: string): boolean => type === 'wall' || LIST.some(([t]) => t === type);
/** Whether a player of this level has it. */
export const bossPartOpen = (type: string, level: number, unlocked?: readonly string[]): boolean =>
  type === 'wall' || LIST.some(([t, l]) => t === type && (unlocked ? l === 0 || unlocked.includes(t) : l <= level));
/** What a player of this level is offered on a night: two of what they've got, and a wall. */
export function bossOffers(level: number, night: number, unlocked?: readonly string[]): string[] {
  const got = LIST.flatMap(([type]) => bossPartOpen(type, level, unlocked) ? [type] : []);
  const a = got[night % got.length] as string;
  const b = got[(night + 1 + Math.floor(got.length / 2)) % got.length] as string;
  return [...new Set([a, b, 'wall'])];
}

export const BOSS_HOUSE: Tile = { x: 8, y: 8 };

/** Whether one of these can go here. */
export function bossSpot(parts: readonly BossPart[], x: number, y: number, type: string): boolean {
  if (!inLawn(x, y) || edgeDistance(x, y) < 1 || (x === BOSS_HOUSE.x && y === BOSS_HOUSE.y)) return false;
  const there = parts.find((p) => p.x === x && p.y === y);
  return !there || there.type === type;
}

/** The most that putting more into one counts for. */
export const DEEP = 12;
export const bossLevelLimit = (type: string): number => type === 'wall' ? 2 : DEEP;
/** Validate a single-tile edit against the tile the admin saw. */
export function bossEditTile(raw: unknown, week: number, current: BossTile | undefined, admin: string): { ok: true; tile: BossTile | null } | { ok: false; reason: string } {
  const edit = raw as Partial<BossEdit> | null;
  if (!edit || edit.week !== week) return { ok: false, reason: 'Reload this week’s build.' };
  const { x, y, before, part } = edit;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isInteger(x) || !Number.isInteger(y) || !bossSpot([], x, y, 'wall'))
    return { ok: false, reason: 'Choose a build tile.' };
  if (before?.type !== current?.type || before?.n !== current?.n) return { ok: false, reason: 'Tile changed. Reload and try again.' };
  if (part === null) return { ok: true, tile: null };
  if (!part || !isBossPart(part.type) || !Number.isInteger(part.n) || part.n < 1 || part.n > bossLevelLimit(part.type))
    return { ok: false, reason: 'Choose a valid part and level.' };
  return { ok: true, tile: { x, y, type: part.type, n: part.n, by: current?.type === part.type ? current.by : admin } };
}

/** How much harder a part hits for each one put into it after the first (the sim's boost). */
export const BOSS_BOOST = 0.18;

/** Whether putting another into this one still makes it better. */
export function bossBoostable(p: BossPart): boolean {
  return p.n < bossLevelLimit(p.type);
}

/** What boosting it does, in a line (it's at strength n now). */
export function boostWords(p: BossPart): string {
  if (p.type === 'wall') return p.n < 2 ? 'Wood becomes stone' : 'As strong as it gets';
  if (p.n >= DEEP) return 'As strong as it gets';
  const now = Math.round(BOSS_BOOST * 100 * (p.n - 1));
  const next = Math.round(BOSS_BOOST * 100 * p.n);
  return `Hits +${now}% to +${next}%, lasts longer`;
}

export function bossBuild(parts: readonly BossPart[]): Contraption {
  const c = emptyContraption();
  c.house = { ...BOSS_HOUSE };
  const sorted = [...parts].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const p of sorted) {
    if (p.type === 'wall') {
      c.walls.push({ x: p.x, y: p.y, material: p.n > 1 ? 'stone' : 'wood' });
      continue;
    }
    // (what points somewhere points away from the house, where it comes from)
    const dx = p.x - BOSS_HOUSE.x;
    const dy = p.y - BOSS_HOUSE.y;
    const rot: Rot = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : dy >= 0 ? 1 : 3;
    const part: PlacedPart = { id: c.nextId++, type: p.type, x: p.x, y: p.y, rot: p.type === 'flame_vent' ? rot : 0, config: { boost: Math.min(DEEP, p.n) - 1, ...(p.type === 'mortar' ? { ammo: 6 + 2 * Math.min(DEEP, p.n) } : {}) } };
    c.parts.push(part);
  }
  return c;
}

/** How much it takes to bring down: more, the more there is against it. */
export const bossHp = (parts: readonly BossPart[]): number => 350 + 27 * Math.min(400, parts.reduce((a, p) => a + p.n, 0));

export function bossDay(week: number, parts: readonly BossPart[], variant = week): DayConfig {
  return {
    id: `boss-${week}`,
    mutationName: bossName(variant),
    mutationBlurb: '',
    scene: SCENES[(variant + 2) % SCENES.length] as DayConfig['scene'],
    grid: true,
    bossHp: bossHp(parts),
    houseBand: 0,
    kit: {},
    materials: { wire: 0, wood: 0, stone: 0 },
    buildSeconds: 60,
    raidMaxSeconds: 150,
    spawns: {
      seed: `holdout:boss:${week}`,
      zombies: [
        { type: 'shambler', count: 12 },
        { type: 'colossus', count: 1 },
      ],
      firstStep: 10,
      groupGap: 30,
      groupMin: 1,
      groupMax: 3,
    },
    par: 0,
    fixtures: [],
    obstacles: [],
  };
}

/** Plays it: the same every time, for everyone. */
export function bossOutcome(week: number, parts: readonly BossPart[], variant = week): 'won' | 'lost' {
  const st = createSim(bossDay(week, parts, variant), bossBuild(parts));
  while (st.outcome === 'running') step(st);
  return st.outcome === 'won' ? 'won' : 'lost';
}

/** The house skin a boss leaves. */
export const bossSkin = (week: number): string => `boss${week}`;

/** (for the tests and the stand-in server) A field as a crowd might leave it. */
export function crowd(n: number, rand: () => number): BossPart[] {
  const parts: BossPart[] = [];
  const all = [...LIST.map(([t]) => t), 'wall', 'wall'];
  for (let i = 0; i < n; i++) {
    const type = all[Math.floor(rand() * all.length)] as string;
    // (mostly round the house, and now and then onto someone else's)
    const reach = rand() < 0.75 ? 4 : 7;
    const x = BOSS_HOUSE.x + Math.round((rand() * 2 - 1) * reach);
    const y = BOSS_HOUSE.y + Math.round((rand() * 2 - 1) * reach);
    const there = parts.find((p) => p.x === x && p.y === y);
    if (there) there.n++;
    else if (bossSpot(parts, x, y, type)) parts.push({ x, y, type, n: 1 });
  }
  return parts;
}
