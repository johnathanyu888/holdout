// A run: everything needed to play someone's raid again exactly (the night, the kit they
// drafted, what they built, and what they did during the raid). The sim is deterministic,
// so this is all a replay is, and the server checks a result by playing it.

import { type Pick, draftedKit } from './build/draft';
import { buildSize } from './build/generate';
import { obstacleYield } from './build/rocks';
import { validate } from './build/rules';
import { dayForNight, parFor, variantOf } from './demo/days';
import { GRID } from './grid';
import { type RaidCommand, type SimState, createSim, hasPartDef, step } from './sim';
import { MAX_LEVEL, PART_ORDER, draftAt, waveAt, zombiesAt } from './unlocks';
import { ballChain } from './sim/parts/wrecking_ball';
import type { Contraption, PlacedPart, Rot } from './types/build';
import type { DayConfig } from './types/day';

export const LEGACY_RUN_VERSION = 6;
export const RUN_VERSION = 8;

/** What the player did before the raid's step `t`: parts switched on (or flipped), spells and overcharges. */
export interface RunInput {
  t: number;
  on?: number[];
  do?: RaidCommand[];
}

export interface Run {
  v: number;
  night: number;
  /** Which of the night's three waves it was. */
  variant: number;
  /** How many crates of parts they had (what their draft offered goes by it: see unlocks.ts). */
  level: number;
  /** Parts found (see unlocks.ts): the level's second part is offered only once it's found. Left out: all of the level's. */
  got?: number;
  unlocked?: string[];
  buildBudget?: number;
  picks: Pick[];
  /** Map machines repaired, and rocks and trees cleared (indices into the night's own lists). */
  repaired: number[];
  cleared: number[];
  build: Contraption;
  inputs: RunInput[];
  /** Seconds left on the build clock when the raid began. */
  left: number;
}

export interface RunResult {
  outcome: 'won' | 'lost';
  killed: number;
  spawned: number;
  /** How long the raid took. */
  seconds: number;
  /** Parts, wire tiles and walls. */
  size: number;
  /** The kind that got in, if one did. */
  breach: string | null;
}

/** The player's copy of a night: the kit their picks gave, what they repaired, and what they cleared. */
export function playerDay(base: DayConfig, picks: readonly Pick[], repaired: readonly number[], cleared: readonly number[], level = MAX_LEVEL, got?: number, version = RUN_VERSION, unlocked?: readonly string[]): DayConfig {
  const day: DayConfig = structuredClone(base);
  const k = base.draft ? draftedKit(draftAt(base.draft, level, picks, got, unlocked), picks) : { kit: { ...base.kit }, materials: { ...base.materials } };
  (base.obstacles ?? []).forEach((o, i) => {
    if (!cleared.includes(i)) return;
    const y = obstacleYield(o);
    k.materials[y.material] += y.n;
  });
  day.kit = k.kit;
  day.materials = k.materials;
  day.spawns = { ...day.spawns, zombies: zombiesAt(day.spawns.zombies, level, version === LEGACY_RUN_VERSION) };
  day.obstacles = (day.obstacles ?? []).filter((_, i) => !cleared.includes(i));
  (day.fixtures ?? []).forEach((f, i) => (f.broken = f.broken && !repaired.includes(i)));
  // a machine they haven't got the part for (or the way to power it) would only be a tease: it's a saw, which everyone has
  const owned = new Set(unlocked ?? PART_ORDER.slice(0, got ?? level * 2));
  for (const f of day.fixtures ?? []) {
    if (!PART_ORDER.includes(f.type) || owned.has(f.type)) continue;
    f.type = 'saw_blade';
    delete f.config;
  }
  return day;
}

export const dayForRun = (r: Run): DayConfig => playerDay(dayForNight(r.night, r.variant), r.picks, r.repaired, r.cleared, r.level, r.got, r.v, r.unlocked);

// ---- what comes from outside, checked ---------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const int = (v: unknown, min: number, max: number): number | null => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : null);
const tile = (v: unknown): { x: number; y: number } | null => {
  if (!isObj(v)) return null;
  const x = int(v.x, 0, GRID - 1);
  const y = int(v.y, 0, GRID - 1);
  return x === null || y === null ? null : { x, y };
};
/** Every one of a list, or null if it's too long or any isn't right. */
function all<T>(v: unknown, max: number, one: (x: unknown) => T | null): T[] | null {
  if (!Array.isArray(v) || v.length > max) return null;
  const out: T[] = [];
  for (const x of v) {
    const t = one(x);
    if (t === null) return null;
    out.push(t);
  }
  return out;
}

/** The settings a player can give a part, and nothing else (null: they make no sense). */
function cleanConfig(type: string, raw: unknown): Record<string, number> | undefined | null {
  const c = isObj(raw) ? raw : {};
  if (type === 'mortar') {
    const ammo = int(c.ammo ?? 0, 0, 200);
    return ammo === null ? null : { ammo };
  }
  if (type === 'latch') return { on: Number(c.on) > 0 ? 1 : 0 };
  if (type === 'delay') {
    const delay = Number(c.delay ?? 5);
    return { delay: [5, 10, 20].includes(delay) ? delay : 5, blink: Number(c.blink) > 0 ? 1 : 0 };
  }
  if (type === 'wrecking_ball') return { chain: ballChain({ chain: Number(c.chain ?? Number.NaN) }).reach };
  return undefined;
}

function cleanPart(raw: unknown): PlacedPart | null {
  const t = tile(raw);
  if (!t || !isObj(raw)) return null;
  const id = int(raw.id, 1, 90_000);
  const rot = int(raw.rot, 0, 3);
  if (id === null || rot === null || typeof raw.type !== 'string' || !hasPartDef(raw.type)) return null;
  const config = cleanConfig(raw.type, raw.config);
  if (config === null) return null;
  return { id, type: raw.type, ...t, rot: rot as Rot, ...(config ? { config } : {}) };
}

export function cleanBuild(raw: unknown): Contraption | null {
  if (!isObj(raw)) return null;
  const house = tile(raw.house);
  const parts = all(raw.parts, 200, cleanPart);
  const wires = all(raw.wires, 256, tile);
  const walls = all(raw.walls, 256, (w) => {
    const t = tile(w);
    const m = isObj(w) ? w.material : null;
    return t && (m === 'wood' || m === 'stone') ? { ...t, material: m as 'wood' | 'stone' } : null;
  });
  if (!house || !parts || !wires || !walls) return null;
  return { house, parts, wires, walls, nextId: parts.reduce((n, p) => Math.max(n, p.id + 1), 1) };
}

export function cleanInput(raw: unknown): RunInput | null {
  if (!isObj(raw)) return null;
  const t = int(raw.t, 0, 20_000);
  if (t === null) return null;
  const on = all(raw.on ?? [], 20, (v) => int(v, 1, 200_000));
  const cmds = all<RaidCommand>(raw.do ?? [], 8, (v) => {
    if (!isObj(v)) return null;
    if (v.kind === 'overcharge') {
      const partId = int(v.partId, 1, 200_000);
      return partId === null ? null : { kind: 'overcharge', partId };
    }
    const { x, y } = v;
    if (v.kind === 'mend') return Number.isInteger(x) && Number.isInteger(y) && (x as number) >= 0 && (y as number) >= 0 && (x as number) < GRID && (y as number) < GRID ? { kind: 'mend', x: x as number, y: y as number } : null;
    if (v.kind !== 'lightning' && v.kind !== 'freeze') return null;
    if (typeof x !== 'number' || typeof y !== 'number' || !(x >= 0 && y >= 0 && x <= GRID && y <= GRID)) return null;
    return { kind: v.kind, x, y };
  });
  if (!on || !cmds) return null;
  return { t, ...(on.length ? { on } : {}), ...(cmds.length ? { do: cmds } : {}) };
}

/** A run from outside, checked all through (that it could really have been built, too); null if it couldn't. */
export function cleanRun(raw: unknown): Run | null {
  if (!isObj(raw) || (raw.v !== RUN_VERSION && raw.v !== 7 && raw.v !== LEGACY_RUN_VERSION)) return null;
  const night = int(raw.night, 1, 100_000);
  if (night === null) return null;
  const variant = int(raw.variant, 0, 2);
  const level = int(raw.level, 0, MAX_LEVEL);
  if (level === null) return null;
  // (parts found: one short of all the level's at most)
  const got = raw.got === undefined ? undefined : int(raw.got, Math.max(0, level * 2 - 1), level * 2);
  if (got === null) return null;
  if (variant === null || variant !== variantOf(night)) return null;
  const base = dayForNight(night, variant);
  const unlocked = raw.unlocked === undefined ? undefined : raw.v === RUN_VERSION
    ? all(raw.unlocked, PART_ORDER.length, type => typeof type === 'string' && PART_ORDER.includes(type) ? type : null)
    : null;
  if (unlocked === null || (unlocked && new Set(unlocked).size !== unlocked.length)) return null;
  const buildBudget = raw.buildBudget === undefined ? undefined : raw.v === RUN_VERSION ? int(raw.buildBudget, 60, 240) : null;
  if (buildBudget === null) return null;
  // (each has to be one of what was offered, which the last goes by the ones before)
  const taken = all(raw.picks, 8, (v) => int(v, 0, 7));
  const offered = base.draft && taken ? draftAt(base.draft, level, taken, got, unlocked).rounds : [];
  const rounds = offered.length;
  const picks: Pick[] | null = taken?.every((n, i) => n < (offered[i]?.length ?? 0)) ? taken : null;
  const repaired = all(raw.repaired, 20, (v) => int(v, 0, (base.fixtures?.length ?? 0) - 1));
  const cleared = all(raw.cleared, 60, (v) => int(v, 0, (base.obstacles?.length ?? 0) - 1));
  const build = cleanBuild(raw.build);
  const inputs = all(raw.inputs, 400, cleanInput);
  if (!picks || picks.length !== rounds || !repaired || !cleared || !build || !inputs) return null;
  const run: Run = { v: raw.v, night, variant, level, ...(got !== undefined ? { got } : {}), ...(unlocked ? { unlocked } : {}), ...(buildBudget === undefined ? {} : { buildBudget }), picks, repaired: [...new Set(repaired)], cleared: [...new Set(cleared)], build, inputs, left: 0 };
  // repairs and clearing come off the build clock
  const spent =
    run.repaired.reduce((n, i) => n + (base.fixtures?.[i]?.repairSeconds ?? 0), 0) + run.cleared.reduce((n, i) => n + (base.obstacles?.[i]?.clearSeconds ?? 0), 0);
  const budget = buildBudget ?? base.buildSeconds;
  if (spent > budget) return null;
  if (validate(dayForRun(run), build).length) return null;
  run.left = Math.max(0, Math.min(budget - spent, Math.floor(Number(raw.left)) || 0));
  return run;
}

// ---- playing it -------------------------------------------------------------------

/** Hands the sim what the player did before this step. */
export function feed(st: SimState, inputs: readonly RunInput[]): void {
  for (const i of inputs) {
    if (i.t !== st.tick) continue;
    if (i.on) st.activate.push(...i.on);
    if (i.do) st.commands.push(...i.do);
  }
}

/** Plays a run to its end. */
export function playRun(run: Run): RunResult {
  const day = dayForRun(run);
  const st = createSim(day, run.build);
  let breach: string | null = null;
  while (st.outcome === 'running') {
    feed(st, run.inputs);
    for (const e of step(st)) if (e.type === 'breach') breach = st.zombies.find((z) => z.id === e.id)?.type ?? null;
  }
  return {
    outcome: st.outcome === 'won' ? 'won' : 'lost',
    killed: st.stats.killed,
    spawned: st.stats.spawned,
    seconds: st.tick / 10,
    size: buildSize(run.build),
    breach,
  };
}

/** A short name for what was built (to tell whether two runs are the same build). */
export function buildHash(run: Run): string {
  const fields = [run.night, run.variant, run.level, run.picks, run.repaired, run.cleared, run.build];
  if (run.v !== LEGACY_RUN_VERSION) fields.push(run.v);
  if (run.unlocked) fields.push(run.unlocked.map(type => PART_ORDER.indexOf(type)));
  const s = JSON.stringify(fields);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

// ---- how well ---------------------------------------------------------------------

/** How big the veteran's build is on this night (less, for a smaller wave): what three stars have to beat. */
export const parSize = (night: number, level = MAX_LEVEL): number => Math.round(parFor(night) * (0.35 + 0.65 * waveAt(level)));
/** Two stars: no bigger than this. */
export const twoStarSize = (par: number): number => Math.round(par * 1.25);

/** 0 lost; 1 held; 2 held with a small build; 3 with one smaller than the veteran's. */
export function starsFor(night: number, outcome: 'won' | 'lost', size: number, level = MAX_LEVEL): 0 | 1 | 2 | 3 {
  if (outcome !== 'won') return 0;
  const par = parSize(night, level);
  return size < par ? 3 : size <= twoStarSize(par) ? 2 : 1;
}

/** An ability-assisted win earns one star if the same defense cannot hold on its own. */
export function starsForRun(run: Run, result: { outcome: RunResult['outcome']; size: number }): 0 | 1 | 2 | 3 {
  const stars = starsFor(run.night, result.outcome, result.size, run.level);
  if (run.v < RUN_VERSION || stars < 2 || !run.inputs.some(input => input.do?.length)) return stars;
  const unassisted = playRun({ ...run, inputs: run.inputs.flatMap(({ t, on }) => on?.length ? [{ t, on }] : []) });
  return unassisted.outcome === 'won' ? stars : 1;
}

/** Points for a night held (Build of the Day goes to the most): a small build, a short raid, time to spare, and more for a bigger wave. */
export function scoreFor(r: { outcome: 'won' | 'lost'; size: number; seconds: number }, left: number, level = MAX_LEVEL): number {
  if (r.outcome !== 'won') return 0;
  return Math.max(1, Math.round((2000 - 12 * r.size - 8 * r.seconds + left / 2) * (0.5 + 0.5 * waveAt(level))));
}
