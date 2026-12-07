// What the server remembers of each night: everyone's first try, the best builds, the
// builds shared to watch, and each player's stars and streak. Every result is played
// again here before it counts. Storage is Redis (a small slice of it, so tests can
// stand in for it); anything about one night goes after a while.

import { isTestingAdmin } from '../shared/admin';
import { dayForNight, designOf, homeOf, leadsFor, nightNumber, setDesign, setVariant } from '../shared/demo/days';
import { type Made, checkDesign } from '../shared/design';
import { type Run, buildHash, cleanRun, playRun, scoreFor, starsForRun } from '../shared/run';
import { type Found, PART_ORDER, dailyBuildTime, foundAt, levelFor, levelOf, rewardFor, unlockedParts } from '../shared/unlocks';
import type { BestBuild, Board, BoardRow, MakeInfo, NightReport, RunResponse, SavedRun, Standing, VoteInfo, WatchItem, Profile } from '../shared/types/api';

/** The part of Redis this uses. */
export interface Store {
  get(key: string): Promise<string | undefined>;
  watch?(...keys: string[]): Promise<{
    multi(): Promise<void>;
    hSet(key: string, values: Record<string, string>): Promise<unknown>;
    hDel(key: string, fields: string[]): Promise<unknown>;
    exec(): Promise<unknown[]>;
    discard(): Promise<void>;
    unwatch(): Promise<unknown>;
  }>;
  set(key: string, value: string, o?: { expiration?: Date }): Promise<unknown>;
  del(...keys: string[]): Promise<void>;
  incrBy(key: string, n: number): Promise<number>;
  expire(key: string, seconds: number): Promise<void>;
  hGet(key: string, field: string): Promise<string | undefined>;
  hSet(key: string, fields: Record<string, string>): Promise<number>;
  hSetNX(key: string, field: string, value: string): Promise<number>;
  hDel(key: string, fields: string[]): Promise<number>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hScan(key: string, cursor: number, pattern?: string, count?: number): Promise<{ cursor: number; fieldValues: { field: string; value: string }[] }>;
  zAdd(key: string, ...members: { member: string; score: number }[]): Promise<number>;
  zRange(key: string, start: number, stop: number, o?: { by: 'rank'; reverse?: boolean }): Promise<{ member: string; score: number }[]>;
  zRem(key: string, members: string[]): Promise<number>;
  zScore(key: string, member: string): Promise<number | undefined>;
  zRank(key: string, member: string): Promise<number | undefined>;
  zCard(key: string): Promise<number>;
}

export interface Player {
  id: string;
  name: string;
}

const DAYS = 86_400;
/** How long a night's own records are kept, and the builds there are to watch (s). */
const KEEP_NIGHT = 10 * DAYS;
const KEEP_RUN = 60 * DAYS;
/** How long after midnight a raid begun before it still counts for its night (ms). */
const LATE_MS = 10 * 60_000;
/** Builds kept in the running for Build of the Day. */
const TOP = 5;
/** Raids a player can send in a day. */
const MAX_RUNS = 300;
const LISTED = 24;

/** A first try, as it's kept: o 1 held, 0 overrun; k killed; b what got in; p still going (counted as it would go with no help); v the veteran's (not counted). */
interface First {
  o: 0 | 1;
  k: number;
  b: string | null;
  h: string;
  p?: 1;
  v?: 1;
}

export const firstKey = (n: number) => `first:${n}`;
export const playedDayKey = (n: number) => `played-day:${n}`;
const bestKey = (n: number) => `best:${n}`;
const bestRunKey = (n: number) => `bestrun:${n}`;
const sharedKey = (n: number) => `shared:${n}`;
export const winKey = (n: number) => `win:${n}`;
export const boardKey = (n: number) => `board:${n}`;
export const userKey = (id: string) => `user:${id}`;

/** Tutorial progress is separate from nightly attempts, stars and unlocks. */
export async function completeTutorial(db: Store, userId: string): Promise<void> {
  await db.hSet(userKey(userId), { tutorial: '1' });
}
const runKey = (id: string) => `run:${id}`;

/** Is this the night it is now (or was, a few minutes ago)? */
export function nightIsOn(night: number, now: number): boolean {
  return night === nightNumber(now) || night === nightNumber(now - LATE_MS);
}

/** The parts a player's found (for one who played when a night won was a whole crate: theirs, as they were). */
export const foundIn = (u: Record<string, string>): Found & { seen: number } => {
  if (u.got !== undefined) return { got: Number(u.got), bit: Number(u.bit ?? 0), seen: Number(u.seen ?? 0), ...(u.parts ? { parts: JSON.parse(u.parts) } : {}), ...(u.reward ? { reward: JSON.parse(u.reward) } : {}) };
  const got = levelOf(Number(u.wins ?? 0)) * 2;
  return { got, bit: 0, seen: Math.min(got, Number(u.opened ?? 0) * 2) * 100 };
};
/** The level their parts put them at. */
const levelIn = (u: Record<string, string>) => levelFor(foundIn(u).got);

/** They've seen the streak they lost go. */
export async function mourned(db: Store, userId: string): Promise<void> {
  const last = await db.hGet(userKey(userId), 'last');
  if (last !== undefined) await db.hSet(userKey(userId), { mourned: last });
}

/** They've opened their chest, and seen this far. */
export async function openCrates(db: Store, userId: string, raw: unknown, now: number): Promise<Standing> {
  const me = await standing(db, userId, now);
  const n = Math.min(foundAt(me), Math.floor(Number(raw)) || 0);
  if (n <= me.seen) return me;
  await db.hSet(userKey(userId), { got: String(me.got), bit: String(me.bit), seen: String(n) });
  return { ...me, seen: n };
}

/** An administrator-assigned night is the player's active wave until cleared. */
export const assignedNightOf = (u: Record<string, string>): number | undefined => Number(u.assignedNight) || undefined;
export const privateFirstKey = (night: number) => `assigned:${firstKey(night)}`;

export async function standing(db: Store, userId: string, now: number): Promise<Standing> {
  const calendar = nightNumber(now);
  const u = await db.hGetAll(userKey(userId));
  const assignedNight = assignedNightOf(u);
  const night = assignedNight ?? calendar;
  const [first, playedToday] = await Promise.all([
    db.hGet(assignedNight && night !== calendar ? privateFirstKey(night) : firstKey(night), userId),
    db.hGet(playedDayKey(calendar), userId),
  ]);
  const last = Number(u.last ?? 0);
  return {
    ...(assignedNight ? { assignedNight } : {}),
    daysPlayed: Number(u.nights ?? 0),
    buildDays: Math.max(0, Number(u.nights ?? 0) - (playedToday === undefined ? 0 : 1)),
    ...(u.adminRevision ? { adminRevision: u.adminRevision } : {}),
    streak: last >= calendar - 1 ? Number(u.streak ?? 0) : 0,
    stars: Number(u.stars ?? 0),
    tonight: Number(u[`s${night}`] ?? 0),
    tried: first !== undefined,
    fresh: u.played === undefined,
    tutorialDone: u.tutorial === '1',
    tutorialSkipped: u.tutorial === 'skip',
    tutorialPending: u.tutorial === 'reset',
    won: u[`w${night}`] !== undefined,
    wins: Number(u.wins ?? 0),
    level: levelIn(u),
    ...foundIn(u),
    lost: last > 0 && last < calendar - 1 && u.mourned !== String(last) && Number(u.streak ?? 0) >= 2 ? Number(u.streak) : 0,
    bestSeen: u[bestSeenKey(calendar)] === '1',
  };
}

export const bestSeenKey = (night: number) => `b${night}`;
/** They've been shown last night's best build, tonight. */
export async function markBestSeen(db: Store, userId: string, now: number): Promise<void> {
  await db.hSet(userKey(userId), { [bestSeenKey(nightNumber(now))]: '1' });
}

/** The nights a player made that were played, and how many beat them (each night's share, worked out once it's over). */
async function madeFeats(db: Store, id: string, u: Record<string, string>, tonight: number): Promise<{ made?: number; beatRate?: number }> {
  const nights = Object.keys(u).filter((f) => /^made\d+$/.test(f)).map((f) => Number(f.slice(4)));
  if (!nights.length) return {};
  const rates: number[] = [];
  for (const n of nights) {
    let rate = u[`beat${n}`] === undefined ? undefined : Number(u[`beat${n}`]);
    if (rate === undefined) {
      const firsts = Object.values(await db.hGetAll(firstKey(n))).map((v) => JSON.parse(v) as First);
      rate = firsts.length ? firsts.filter((f) => f.o === 1).length / firsts.length : -1;
      if (n < tonight) await db.hSet(userKey(id), { [`beat${n}`]: String(rate) });
    }
    if (rate >= 0) rates.push(rate);
  }
  return { made: nights.length, ...(rates.length ? { beatRate: rates.reduce((a, b) => a + b, 0) / rates.length } : {}) };
}

/** The open challenges a player has won (id to their number), and how many. */
export const wonKey = (userId: string) => `chwon:${userId}`;
export const challengesWon = async (db: Store, userId: string): Promise<number> => Object.keys(await db.hGetAll(wonKey(userId))).length;

/** A player and all they've done, by name (null: nobody's played by it). */
export async function profile(db: Store, name: string, now: number): Promise<Profile | null> {
  const id = await db.hGet('ids', name.toLowerCase().replace(/^u\//, ''));
  if (!id) return null;
  const u = await db.hGetAll(userKey(id));
  const night = nightNumber(now);
  const last = Number(u.last ?? 0);
  const streak = Number(u.streak ?? 0);
  return {
    ok: true,
    name: (await db.hGet('names', id)) ?? name,
    skin: u.skin ?? '',
    feats: {
      wins: Number(u.wins ?? 0),
      streak: last >= night - 1 ? streak : 0,
      best: Math.max(streak, Number(u.best ?? 0)),
      stars: Number(u.stars ?? 0),
      furthest: last,
      daysPlayed: Number(u.nights ?? 0),
      level: levelIn(u),
      partsFound: foundIn(u).got,
      ...(u.badges ? { badgeOverrides: JSON.parse(u.badges) } : {}),
      bosses: Object.keys(u)
        .filter((f) => /^boss\d+$/.test(f))
        .map((f) => Number(f.slice(4))),
      ...(await madeFeats(db, id, u, night)),
      challenges: await challengesWon(db, id),
    },
  };
}

/** A night held: its stars (the most of any try), and the streak. */
async function held(db: Store, userId: string, night: number, stars: number, streak = true): Promise<void> {
  const key = userKey(userId);
  const u = await db.hGetAll(key);
  const before = Number(u[`s${night}`] ?? 0);
  const set: Record<string, string> = {};
  if (stars > before) {
    set[`s${night}`] = String(stars);
    set.stars = String(Number(u.stars ?? 0) + stars - before);
    await db.zAdd('stars', { member: userId, score: Number(set.stars) });
  }
  const last = Number(u.last ?? 0);
  if (streak && night > last) {
    set.streak = String(last === night - 1 ? Number(u.streak ?? 0) + 1 : 1);
    set.last = String(night);
    if (Number(set.streak) > Number(u.best ?? 0)) set.best = set.streak;
  }
  if (Object.keys(set).length) await db.hSet(key, set);
  // (the older nights' own stars are in the total)
  const old = Object.keys(u).filter((f) => /^[sw]\d+$/.test(f) && Number(f.slice(1)) < night - 14);
  if (streak && old.length) await db.hDel(key, old);
}

/** Keeps a build in the running for Build of the Day, if it's one of the best. */
async function enter(db: Store, who: Player, run: Run, score: number, size: number): Promise<void> {
  // Of two with the same score, keep the smaller.
  const points = score + (999 - Math.min(999, size)) / 1000;
  if (((await db.zScore(bestKey(run.night), who.id)) ?? 0) >= points) return;
  await db.hSet(bestRunKey(run.night), { [who.id]: JSON.stringify({ by: who.name, run }) });
  await db.zAdd(bestKey(run.night), { member: who.id, score: points });
  const below = await db.zRange(bestKey(run.night), TOP, TOP + 50, { by: 'rank', reverse: true });
  if (below.length) {
    await db.zRem(bestKey(run.night), below.map((m) => m.member));
    await db.hDel(bestRunKey(run.night), below.map((m) => m.member));
  }
  await db.expire(bestKey(run.night), KEEP_NIGHT);
  await db.expire(bestRunKey(run.night), KEEP_NIGHT);
}

/** The leaderboard: a player's first win of the night (before they can watch anyone's build), and nothing after it. */
async function onBoard(db: Store, who: Player, run: Run, score: number, size: number, seconds: number, replace = false): Promise<void> {
  const points = score + (999 - Math.min(999, size)) / 1000;
  const previous = await db.zScore(boardKey(run.night), who.id);
  if (previous !== undefined && (!replace || previous >= points)) return;
  await db.zAdd(boardKey(run.night), { member: who.id, score: points });
  await db.hSet(boardKey(run.night) + ':how', { [who.id]: JSON.stringify([size, seconds]) });
  await db.expire(boardKey(run.night), KEEP_NIGHT);
  await db.expire(boardKey(run.night) + ':how', KEEP_NIGHT);
}

const BOARD = 10;

/** The house crews: a few marks on the all-time board for a new player to climb (marked as the house's own, never as players). */
const HOUSE_CREWS: [string, number][] = [['Holdout: Sawmill', 15], ['Holdout: Night Shift', 12], ['Holdout: Gatekeepers', 9], ['Holdout: Last Light', 6], ['Holdout: First Watch', 3]];
export const isHouseId = (id: string): boolean => id.startsWith('house:');

/** Puts the house crews on the all-time board (once; later calls change nothing). */
export async function seedHouseBoard(db: Store): Promise<void> {
  for (const [i, [name, stars]] of HOUSE_CREWS.entries()) {
    const id = `house:${i + 1}`;
    if ((await db.zScore('stars', id)) !== undefined) continue;
    await Promise.all([db.hSet('names', { [id]: name }), db.zAdd('stars', { member: id, score: stars })]);
  }
}

export async function board(db: Store, userId: string | null, now: number): Promise<Board> {
  const night = nightNumber(now);
  const read = async (key: string, how: boolean): Promise<BoardRow[]> => {
    const top = await db.zRange(key, 0, BOARD - 1, { by: 'rank', reverse: true });
    return Promise.all(
      top.map(async ({ member, score }) => {
        const [by, did] = await Promise.all([db.hGet('names', member), how ? db.hGet(key + ':how', member) : undefined]);
        const [size, seconds] = did ? (JSON.parse(did) as [number, number]) : [];
        return { by: by ?? 'someone', score: Math.floor(score), ...(isHouseId(member) ? { house: true } : {}), ...(size !== undefined ? { size, seconds } : {}), ...(member === userId ? { me: true } : {}) };
      }),
    );
  };
  const mine = async (key: string) => {
    if (!userId) return null;
    const [score, up, of] = await Promise.all([db.zScore(key, userId), db.zRank(key, userId), db.zCard(key)]);
    return score === undefined || up === undefined ? null : { rank: of - up, of, score: Math.floor(score) };
  };
  const [tonight, stars, a, b] = await Promise.all([read(boardKey(night), true), read('stars', false), mine(boardKey(night)), mine('stars')]);
  return { ok: true, night, tonight, stars, mine: { tonight: a, stars: b } };
}

/** A player's best win of a night, to come back to. */
async function keepWin(db: Store, userId: string, run: Run, score: number): Promise<void> {
  const had = await db.hGet(winKey(run.night), userId);
  if (had && (JSON.parse(had) as { score: number }).score >= score) return;
  await db.hSet(winKey(run.night), { [userId]: JSON.stringify({ score, run }) });
  await db.expire(winKey(run.night), KEEP_NIGHT);
}
export async function winOf(db: Store, userId: string, now: number, night = nightNumber(now)): Promise<Run | null> {
  const had = await db.hGet(winKey(night), userId);
  return had ? cleanRun((JSON.parse(had) as { run: unknown }).run) : null;
}

/**
 * A raid began, or ended. The first one a player begins in a night is their first try: it's
 * written down as it begins (with how it would go with no help), so leaving half way
 * doesn't undo it, and settled when that same build's raid ends.
 */
export async function recordRun(db: Store, who: Player, raw: unknown, now: number): Promise<RunResponse | null> {
  if (typeof raw !== 'object' || raw === null) return null;
  const req = raw as { run?: unknown; stage?: unknown; veteran?: unknown; peeked?: unknown; rankedRerun?: unknown };
  const u = await db.hGetAll(userKey(who.id));
  const assigned = assignedNightOf(u);
  if (assigned) setVariant(assigned, Number(await db.hGet('chosen', String(assigned)) ?? 0));
  const run = cleanRun(req.run);
  if (!run || (req.stage !== 'start' && req.stage !== 'end') ||
      (assigned ? run.night !== assigned : !nightIsOn(run.night, now))) return null;
  const privateWave = assigned !== undefined && assigned !== nightNumber(now);
  const count = `runs:${nightNumber(now)}:${who.id}`;
  if ((await db.incrBy(count, 1)) > MAX_RUNS) return null;
  await db.expire(count, 2 * DAYS);

  // (no parts they haven't got)
  // (nor an easier night than theirs: a win tonight puts them up one, and they may be playing it as they were)
  const level = levelIn(u);
  if (run.level > level || run.level < level - (u[`w${run.night}`] === undefined ? 0 : 1)) return null;
  if (run.level === level && (run.got ?? run.level * 2) > foundIn(u).got) return null;
  const owned = unlockedParts(foundIn(u));
  if (run.unlocked && !run.unlocked.every(type => (owned ?? PART_ORDER.slice(0, foundIn(u).got)).includes(type))) return null;
  if (owned && !run.unlocked && !PART_ORDER.slice(0, run.got ?? run.level * 2).every(type => owned.includes(type))) return null;
  const budget = dailyBuildTime(Math.max(0, Number(u.nights ?? 0) - (await db.hGet(playedDayKey(privateWave ? nightNumber(now) : run.night), who.id) === undefined ? 0 : 1)));
  if (run.buildBudget !== undefined && run.buildBudget > budget) return null;
  const ranked = req.rankedRerun === true && isTestingAdmin(who.name);
  const ended = req.stage === 'end';
  if (!ended) run.inputs = [];
  const veteran = req.veteran === true;
  const counts = !veteran && req.peeked !== true;
  const r = playRun(run);
  const stars = ended && !veteran ? starsForRun(run, r) : 0;
  const key = privateWave ? privateFirstKey(run.night) : firstKey(run.night);
  const entry: First = { o: r.outcome === 'won' ? 1 : 0, k: r.killed, b: r.breach, h: buildHash(run), ...(ended ? {} : { p: 1 as const }), ...(counts ? {} : { v: 1 as const }) };
  let first = (await db.hSetNX(key, who.id, JSON.stringify(entry))) === 1;
  if (first) {
    await db.expire(key, KEEP_NIGHT);
    const played = playedDayKey(privateWave ? nightNumber(now) : run.night);
    if (await db.hSetNX(played, who.id, '1')) {
      await db.expire(played, KEEP_NIGHT);
      await db.hSet(userKey(who.id), { nights: String(Number(u.nights ?? 0) + 1) });
    }
  }
  else if (ended) {
    const was = JSON.parse((await db.hGet(key, who.id)) ?? 'null') as First | null;
    if (was?.p && was.h === entry.h) {
      first = true;
      if (was.v) entry.v = 1;
      await db.hSet(key, { [who.id]: JSON.stringify(entry) });
    }
  }
  const settled = first && ended && !entry.v;
  if (!privateWave && ended && (settled || ranked && !veteran) && r.outcome === 'won') await enter(db, who, run, scoreFor(r, run.left, run.level), r.size);
  await db.hSet(userKey(who.id), { played: '1' });
  await db.hSet('names', { [who.id]: who.name });
  await db.hSet('ids', { [who.name.toLowerCase()]: who.id });
  // the leaderboard's for a win of their own, before they've seen anyone else's
  if (!privateWave && ended && r.outcome === 'won' && !veteran && (ranked || (counts && u[`w${run.night}`] === undefined))) await onBoard(db, who, run, scoreFor(r, run.left, run.level), r.size, r.seconds, ranked);
  // (won at all: the night's builds can be watched)
  if (ended && r.outcome === 'won' && (await db.hSetNX(userKey(who.id), `w${run.night}`, '1')) === 1) {
    const was = foundIn(u);
    const next = rewardFor(was, Number(u.wins ?? 0), stars);
    await db.hSet(userKey(who.id), { wins: String(Number(u.wins ?? 0) + 1), got: String(next.got), bit: String(next.bit), seen: String(was.seen), ...(next.parts ? { parts: JSON.stringify(next.parts) } : {}), ...(next.reward ? { reward: JSON.stringify(next.reward) } : {}) });
  }
  if (ended && r.outcome === 'won') await keepWin(db, who.id, run, scoreFor(r, run.left, run.level));
  // (a veteran's keeps the streak, with no stars)
  if (ended && r.outcome === 'won') await held(db, who.id, run.night, stars, !privateWave);
  return { ok: true, first: settled, me: await standing(db, who.id, now) };
}

// ---- builds to watch ---------------------------------------------------------------

const newId = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);

async function save(db: Store, by: string, run: Run, veteran = false): Promise<SavedRun> {
  // (a made night's design goes with it, so it plays the same once the night's gone)
  const made = designOf(run.night);
  const saved: SavedRun = { id: newId(), by, run, result: playRun(run), ...(veteran ? { veteran } : {}), ...(made ? { made } : {}) };
  await db.set(runKey(saved.id), JSON.stringify(saved), { expiration: new Date(Date.now() + KEEP_RUN * 1000) });
  return saved;
}

/** Saves a run its player is sharing, and lists it with its night's. Null if it didn't really win (it's played again here). */
export async function shareRun(db: Store, who: Player, run: Run, now: number, veteran = false): Promise<SavedRun | null> {
  if (playRun(run).outcome !== 'won') return null;
  const saved = await save(db, who.name, run, veteran);
  await db.zAdd(sharedKey(run.night), { member: saved.id, score: now });
  await db.expire(sharedKey(run.night), KEEP_NIGHT);
  return saved;
}

/** Sharing it failed after all: it's not listed. */
export async function unshareRun(db: Store, s: SavedRun): Promise<void> {
  await db.zRem(sharedKey(s.run.night), [s.id]);
  await db.del(runKey(s.id));
}

export async function getRun(db: Store, id: string): Promise<SavedRun | null> {
  if (!/^[a-z0-9]{6,16}$/.test(id)) return null;
  const raw = await db.get(runKey(id));
  return raw ? (JSON.parse(raw) as SavedRun) : null;
}

/** Can they see this night's builds? Tonight's only once they've won it themselves. */
export async function maySee(db: Store, userId: string | null, night: number, now: number): Promise<boolean> {
  if (night < nightNumber(now)) return true;
  return !!userId && (await db.hGet(userKey(userId), `w${night}`)) !== undefined;
}

const item = (s: SavedRun, best = false): WatchItem => ({
  id: s.id,
  by: s.by,
  night: s.run.night,
  outcome: s.result.outcome,
  killed: s.result.killed,
  spawned: s.result.spawned,
  size: s.result.size,
  seconds: s.result.seconds,
  stars: s.veteran ? 0 : starsForRun(s.run, s.result),
  build: s.run.build,
  ...(best ? { best: true } : {}),
});

/** The Builds of the Day of the last few nights (newest first), then, once `all`, the builds shared tonight. */
export async function watchList(db: Store, night: number, all = true): Promise<WatchItem[]> {
  const out: WatchItem[] = [];
  const seen = new Set<string>();
  const add = (s: SavedRun | null | undefined, best = false) => {
    if (!s || seen.has(s.id)) return;
    seen.add(s.id);
    out.push(item(s, best));
  };
  // (the best of each of the last five nights: a list to browse even before tonight is won)
  for (let n = night - 1; n >= Math.max(1, night - 5); n--) {
    const last = await db.get(`report:${n}`);
    const best = last ? (JSON.parse(last) as NightReport).best : null;
    if (best) add(await getRun(db, best.runId), true);
  }
  if (!all) return out;
  const ids = await db.zRange(sharedKey(night), 0, LISTED - 1, { by: 'rank', reverse: true });
  for (const s of await Promise.all(ids.map((m) => getRun(db, m.member)))) add(s);
  return out;
}

// ---- the vote for tomorrow -----------------------------------------------------------

const voteKey = (n: number) => `vote:${n}`;

async function countVotes(db: Store, night: number): Promise<[number, number, number]> {
  const counts: [number, number, number] = [0, 0, 0];
  for (const v of Object.values(await db.hGetAll(voteKey(night)))) if (v === '0' || v === '1' || v === '2') counts[Number(v) as 0 | 1 | 2]++;
  return counts;
}

/** Which wave each night is, settled the first time anyone asks once it's begun (the most votes; the first if it's a tie, or nobody voted). */
export async function loadVariants(db: Store, now: number): Promise<void> {
  const tonight = nightNumber(now);
  for (const n of [tonight - 1, tonight]) {
    if (n < 1) continue;
    let v = await db.hGet('chosen', String(n));
    if (v === undefined) {
      const c = await countVotes(db, n);
      const most = c.indexOf(Math.max(...c));
      await db.hSetNX('chosen', String(n), String(most));
      v = (await db.hGet('chosen', String(n))) ?? '0';
    }
    setVariant(n, Number(v));
    // (and whether a player made it: the design of whoever held the top score the night before)
    let made = await db.hGet('designed', String(n));
    if (made === undefined) {
      const top = await leaderOf(db, n - 1);
      const theirs = top ? await db.hGet(madeKey(n), top) : undefined;
      // (the one who made it gets it on their record, once)
      if ((await db.hSetNX('designed', String(n), theirs ?? '')) === 1 && theirs && top) await db.hSet(userKey(top), { [`made${n}`]: '1' });
      made = (await db.hGet('designed', String(n))) ?? '';
    }
    setDesign(n, made ? (JSON.parse(made) as Made) : null);
  }
}

// ---- making tomorrow ---------------------------------------------------------------

const madeKey = (night: number) => `made:${night}`;
/** Who holds a night's top score (undefined: nobody's won it). */
async function leaderOf(db: Store, night: number): Promise<string | undefined> {
  if (night < 1) return undefined;
  return (await db.zRange(boardKey(night), 0, 0, { by: 'rank', reverse: true }))[0]?.member;
}

export async function makeInfo(db: Store, userId: string | null, now: number): Promise<MakeInfo> {
  const night = nightNumber(now) + 1;
  const [top, mine] = await Promise.all([leaderOf(db, night - 1), userId ? db.hGet(madeKey(night), userId) : undefined]);
  return { night, can: !!userId && top === userId, mine: mine ? (JSON.parse(mine) as Made) : null };
}

/** Tonight's leader makes tomorrow (again, if they like, till midnight). Null if they're not the leader or it's not a fair design. */
export async function makeNight(db: Store, who: Player, raw: unknown, now: number): Promise<MakeInfo | null> {
  const night = nightNumber(now) + 1;
  if ((await leaderOf(db, night - 1)) !== who.id) return null;
  const design = checkDesign(raw, homeOf(night));
  if (!design) return null;
  const made: Made = { by: who.name, design };
  await db.hSet(madeKey(night), { [who.id]: JSON.stringify(made) });
  await db.expire(madeKey(night), KEEP_NIGHT);
  return { night, can: true, mine: made };
}

/** The made nights the client needs: tonight's and last night's (for its replays). */
export function designsNow(now: number): Record<number, Made> {
  const out: Record<number, Made> = {};
  for (const n of [nightNumber(now) - 1, nightNumber(now)]) {
    const m = designOf(n);
    if (m) out[n] = m;
  }
  return out;
}

export async function voteInfo(db: Store, userId: string | null, now: number): Promise<VoteInfo> {
  const night = nightNumber(now) + 1;
  const [counts, mine] = await Promise.all([countVotes(db, night), userId ? db.hGet(voteKey(night), userId) : undefined]);
  return { night, leads: leadsFor(night), counts, mine: mine === undefined ? null : Number(mine) };
}

/** A winner's vote for who leads tomorrow (one each, and that's it). Null if they haven't won tonight, or it's no choice. */
export async function castVote(db: Store, who: Player, choice: unknown, now: number): Promise<VoteInfo | null> {
  if (choice !== 0 && choice !== 1 && choice !== 2) return null;
  const tonight = nightNumber(now);
  if ((await db.hGet(userKey(who.id), `w${tonight}`)) === undefined) return null;
  await db.hSetNX(voteKey(tonight + 1), who.id, String(choice));
  await db.expire(voteKey(tonight + 1), KEEP_NIGHT);
  return voteInfo(db, who.id, now);
}

// ---- the night's end ---------------------------------------------------------------

/** How a night went, from everyone's first try. `keep`: it's over (its best build is saved to watch). */
export async function nightReport(db: Store, night: number, keep: boolean): Promise<NightReport> {
  const done = keep ? await db.get(`report:${night}`) : undefined;
  if (done) return JSON.parse(done) as NightReport;
  const rep: NightReport = { night, name: dayForNight(night).mutationName, held: 0, overrun: 0, killed: 0, deadliest: null, best: null };
  const by = new Map<string, number>();
  const seen = new Set<string>(); // (a scan can give the same field twice)
  let cursor = 0;
  do {
    const page = await db.hScan(firstKey(night), cursor, undefined, 500);
    cursor = Number(page.cursor);
    for (const { field, value } of page.fieldValues) {
      if (seen.has(field)) continue;
      seen.add(field);
      const f = JSON.parse(value) as First;
      if (f.v) continue;
      if (f.o) rep.held++;
      else rep.overrun++;
      rep.killed += f.k;
      if (!f.o && f.b) by.set(f.b, (by.get(f.b) ?? 0) + 1);
    }
  } while (cursor !== 0);
  for (const [type, n] of by) if (!rep.deadliest || n > rep.deadliest.n || (n === rep.deadliest.n && type < rep.deadliest.type)) rep.deadliest = { type, n };
  const top = (await db.zRange(bestKey(night), 0, 0, { by: 'rank', reverse: true }))[0];
  const raw = top ? await db.hGet(bestRunKey(night), top.member) : undefined;
  if (raw) {
    const { by: name, run } = JSON.parse(raw) as { by: string; run: Run };
    const s = await save(db, name, run);
    rep.best = { runId: s.id, by: name, score: scoreFor(s.result, run.left, run.level), size: s.result.size, seconds: s.result.seconds } satisfies BestBuild;
  }
  if (keep) await db.set(`report:${night}`, JSON.stringify(rep), { expiration: new Date(Date.now() + KEEP_RUN * 1000) });
  return rep;
}

/** The night that's ending (or just ended) when its results are posted: 11:59 pm, or a retry soon after. */
export function nightEnding(now: number): number {
  return nightNumber(now - 20 * 60_000);
}

/** The post a night's shared results go under, once it's been made. */
export const getThread = (db: Store, night: number) => db.get(`thread:${night}`);
export const setThread = (db: Store, night: number, id: string) => db.set(`thread:${night}`, id, { expiration: new Date(Date.now() + KEEP_NIGHT * 1000) });
export async function dropThread(db: Store, night: number): Promise<void> {
  await db.del(`thread:${night}`);
  await giveBack(db, `${night}:thread`);
}

/** Takes a once-only job (posting a night's results): false if it's been taken. `drop` gives it back. */
export async function takeOnce(db: Store, job: string): Promise<boolean> {
  return (await db.hSetNX('posted', job, '1')) === 1;
}
export async function giveBack(db: Store, job: string): Promise<void> {
  await db.hDel('posted', [job]);
}

/** The recent nightly wins the viewer is allowed to see. */
export async function playerReplays(db: Store, name: string, viewer: string | null, now: number) {
  const id = await db.hGet('ids', name);
  if (!id) return null;
  const by = await db.hGet('names', id) ?? name;
  const today = nightNumber(now);
  const nights = Array.from({ length: Math.min(today, KEEP_NIGHT / DAYS) }, (_, i) => today - i);
  const wins = await Promise.all(nights.map(async night => {
    if (!(await maySee(db, viewer, night, now))) return [];
    const raw = await db.hGet(winKey(night), id);
    if (!raw) return [];
    const { run } = JSON.parse(raw) as { run: Run };
    return [run];
  }));
  return { by, runs: wins.flat() };
}
