// An open challenge: a player designs a whole wave (the place, the zombies and where they come in, the
// kit and materials they hand over) and posts it. Anyone can play it with that kit. It stands apart from
// the nights: no streak, stars or board. What comes from outside goes through checkChallenge.

import { type Design, NAME_MAX, checkDesign, designedNight } from './design';
import { demoDay } from './demo/demoDay';
import { homeOf } from './demo/days';
import { HOMES } from './demo/calendar';
import { MAPS, layOut } from './demo/maps';
import { validate } from './build/rules';
import { type RunInput, cleanBuild, cleanInput, feed } from './run';
import { allPartDefs, createSim, step, zombieDef } from './sim';
import type { Contraption } from './types/build';
import type { DayConfig, Materials, ZombieGroupSpec } from './types/day';

/** Hard limits, so a replay on the server can't run away (the owner sets none beyond these). */
export const MAX_ZOMBIES = 3000;
export const MAX_PARTS = 1000;
export const MAX_MATERIAL = 1000;
/** More than this and the game will slow down: the builder and the opening card say so. */
export const BIG_HORDE = 300;
export { CHALLENGER_AT } from './badges';

const homes = new Map<number, readonly [number, number]>();
/** Where the house starts on a place's map (the player can move it): the first of the nights' own spots with its rocks and trees clear. */
export function homeFor(map: number): readonly [number, number] {
  let h = homes.get(map);
  if (!h) {
    const rocks = layOut(MAPS[map] as (typeof MAPS)[number], 0).obstacles;
    const free = (t: readonly [number, number]) => !rocks.some((o) => t[0] + 2 >= o.x && t[0] - 2 < o.x + (o.w ?? 1) && t[1] + 2 >= o.y && t[1] - 2 < o.y + (o.h ?? 1));
    h = HOMES.find(free) ?? homeOf(1);
    homes.set(map, h);
  }
  return h;
}

export interface Challenge {
  /** The place, the kinds, the ways in, rocks and trees, the broken machine; its name is the challenge's. */
  design: Design;
  zombies: ZombieGroupSpec[];
  kit: Record<string, number>;
  materials: Materials;
  /** The dotted red guide for where they'll walk is shown to players. */
  paths: boolean;
}

/** A challenge being made: the counts, a place, the ways in on the lawn, then its name (kept while the lawn is up). */
export interface ChallengeDraft {
  design: Design;
  zombies: Record<string, number>;
  kit: Record<string, number>;
  materials: Materials;
  paths: boolean;
  step: 'place' | 'lawn' | 'name';
}

/** What the server keeps and sends: a challenge, who made it, and how many have won it. */
export interface ChallengeInfo {
  id: string;
  by: string;
  ch: Challenge;
  wins: number;
}

/** What a player did on a challenge: what they built, and what they did in the raid. */
export interface ChallengeRun {
  build: Contraption;
  inputs: RunInput[];
}

/** The kinds of part a kit can hold. */
export const KIT_PARTS: readonly string[] = allPartDefs().map((d) => d.type);

/**
 * The kit a wave deserves when its maker hasn't set one: it grows with the horde's total health, and a wave
 * that is very hard gets heavy parts too. A backup so the attempter always has a fair, generous chance.
 */
export function suggestKit(zombies: Record<string, number>): { kit: Record<string, number>; materials: Materials } {
  let load = 0;
  for (const [type, n] of Object.entries(zombies)) if (n > 0) load += n * zombieDef(type).hp;
  const s = Math.max(0.6, load / 2800); // (2800 is 40 shamblers: the starting kit's wave)
  const scaled = (base: number, power = 0.85) => Math.min(MAX_PARTS, Math.ceil(base * 1.3 * s ** power));
  const kit: Record<string, number> = { saw_blade: scaled(8), pressure_plate: scaled(6), battery: scaled(2), latch: scaled(1) };
  const heavy = Math.ceil(s ** 0.7);
  if (load > 5000) kit.spike_floor = scaled(3);
  if (load > 8000) Object.assign(kit, { crusher: heavy, flame_vent: heavy });
  if (load > 15000) Object.assign(kit, { mortar: heavy, tesla_coil: heavy, piston: heavy });
  if (load > 30000) kit.wrecking_ball = heavy;
  // (the heavy parts need power to run)
  if (load > 8000) kit.battery = Math.min(MAX_PARTS, (kit.battery ?? 0) + Math.ceil(heavy * 2));
  const m = (base: number) => Math.min(MAX_MATERIAL, Math.ceil(base * 1.3 * s ** 0.8));
  return { kit, materials: { wire: m(60), wood: m(12), stone: m(6) } };
}

export const totalZombies = (c: { zombies: readonly ZombieGroupSpec[] }): number => c.zombies.reduce((n, z) => n + z.count, 0);
export const totalParts = (c: { kit: Record<string, number> }): number => Object.values(c.kit).reduce((n, v) => n + v, 0);

// ---- the name ---------------------------------------------------------------------

/** Always out, even inside another word (checked with the spaces taken out). */
const NEVER = ['fuck', 'shit', 'cunt', 'nigg', 'fagg', 'whore', 'slut', 'bitch', 'porn', 'rapist', 'nazi', 'hitler', 'retard', 'dildo', 'penis', 'vagina', 'twat', 'wank', 'bastard', 'molest', 'kkk', 'jizz'];
/** Out only as a word of its own (so "Peacock" and "Scunthorpe" pass). */
const WORDS = ['ass', 'dick', 'cock', 'fag', 'rape', 'piss', 'sex', 'crap', 'tit', 'coon', 'spic', 'kike', 'chink', 'dyke'];
const LEET: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' };

/** Why a name can't be used, or null if it can. */
export function nameProblem(raw: unknown): string | null {
  const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (!name) return 'Name it';
  if (name.length > NAME_MAX) return `${NAME_MAX} letters at most`;
  if (!/^[A-Za-z0-9 ]+$/.test(name)) return 'Letters and numbers only';
  const plain = name.toLowerCase().replace(/[0-9]/g, (d) => LEET[d] ?? d);
  const words = plain.split(' ');
  // (also the squashed run, "f u c k", and the letters with a number as itself)
  const squashed = [plain.replace(/ /g, ''), name.toLowerCase().replace(/ /g, '')];
  if (NEVER.some((w) => squashed.some((s) => s.includes(w))) || words.some((w) => WORDS.includes(w))) return 'Pick another name';
  return null;
}

// ---- checking one from outside -----------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const count = (v: unknown, max: number): number | null => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max ? (v as number) : null);

export type Checked = { ok: true; ch: Challenge } | { ok: false; reason: string };
const no = (reason: string): Checked => ({ ok: false, reason });

/** The challenge, if it can be played; else a short reason. */
export function checkChallenge(raw: unknown): Checked {
  if (!isObj(raw)) return no("That can't be posted");
  const bad = nameProblem(isObj(raw.design) ? raw.design.name : null);
  if (bad) return no(bad);
  // (no fairness cap: a challenge can be as hard as its maker likes)
  const map = isObj(raw.design) ? raw.design.map : null;
  const design = typeof map === 'number' && MAPS[map] ? checkDesign(raw.design, homeFor(map), false) : null;
  if (!design) return no('Check the ways in');
  const zs = Array.isArray(raw.zombies) ? raw.zombies : null;
  if (!zs || zs.length !== design.kinds.length) return no('Check the zombies');
  const zombies: ZombieGroupSpec[] = [];
  for (const z of zs) {
    const n = isObj(z) ? count(z.count, MAX_ZOMBIES) : null;
    if (!isObj(z) || typeof z.type !== 'string' || !design.kinds.includes(z.type) || !n || zombies.some((g) => g.type === z.type)) return no('Check the zombies');
    zombies.push({ type: z.type, count: n });
  }
  if (totalZombies({ zombies }) > MAX_ZOMBIES) return no(`${MAX_ZOMBIES} zombies at most`);
  const k = isObj(raw.kit) && !Array.isArray(raw.kit) ? raw.kit : null;
  if (!k) return no('Check the kit');
  const kit: Record<string, number> = {};
  for (const [type, v] of Object.entries(k)) {
    const n = count(v, MAX_PARTS);
    if (n === null || !KIT_PARTS.includes(type)) return no('Check the kit');
    if (n > 0) kit[type] = n;
  }
  if (totalParts({ kit }) > MAX_PARTS) return no(`${MAX_PARTS} parts at most`);
  const m = isObj(raw.materials) ? raw.materials : null;
  const wire = m && count(m.wire, MAX_MATERIAL);
  const wood = m && count(m.wood, MAX_MATERIAL);
  const stone = m && count(m.stone, MAX_MATERIAL);
  if (wire === null || wood === null || stone === null || !m) return no('Check the materials');
  if (typeof raw.paths !== 'boolean') return no("That can't be posted");
  return { ok: true, ch: { design, zombies, kit, materials: { wire, wood, stone }, paths: raw.paths } };
}

// ---- playing it ---------------------------------------------------------------------

/** The night a challenge is played on: its map and places, its kit, its zombies coming over about a minute or two. */
export function challengeDay(c: Challenge): DayConfig {
  const base = designedNight({ ...demoDay, draft: undefined }, { by: '', design: c.design });
  const total = totalZombies(c);
  // (big hordes come in big groups, so the wave is never longer than a couple of minutes)
  const groups = Math.max(1, Math.min(Math.ceil(total / 2.5), 50));
  const avg = total / groups;
  const groupMin = Math.max(1, Math.floor(avg * 0.7));
  const groupMax = Math.max(groupMin, Math.ceil(avg * 1.3));
  const gap = 18;
  return {
    ...base,
    id: 'challenge',
    mutationBlurb: '',
    mutation: undefined,
    kit: { ...c.kit },
    materials: { ...c.materials },
    buildSeconds: 3600,
    raidMaxSeconds: Math.ceil((10 + (groups + 2) * gap + groupMax * 3) / 10) + 90,
    spawns: { ...base.spawns, seed: `challenge:${c.design.name}:${total}`, zombies: c.zombies.map((z) => ({ ...z })), firstStep: 10, groupGap: gap, groupMin, groupMax },
  };
}

/** A run of a challenge from outside, checked all through (null: it couldn't have been). */
export function cleanChallengeRun(raw: unknown, c: Challenge): ChallengeRun | null {
  if (!isObj(raw)) return null;
  const build = cleanBuild(raw.build);
  const inputs = Array.isArray(raw.inputs) && raw.inputs.length <= 400 ? raw.inputs.map(cleanInput) : null;
  if (!build || !inputs || inputs.some((i) => i === null)) return null;
  if (validate(challengeDay(c), build).length) return null;
  return { build, inputs: inputs as RunInput[] };
}

/** Plays a run of a challenge to its end: did it hold? */
export function playChallenge(c: Challenge, run: ChallengeRun): { outcome: 'won' | 'lost'; killed: number; spawned: number; seconds: number } {
  const st = createSim(challengeDay(c), run.build);
  while (st.outcome === 'running') {
    feed(st, run.inputs);
    step(st);
  }
  return { outcome: st.outcome === 'won' ? 'won' : 'lost', killed: st.stats.killed, spawned: st.stats.spawned, seconds: st.tick / 10 };
}

/** The post's title. */
export const challengeTitle = (by: string, name: string): string => `u/${by} challenges you: ${name}`;
