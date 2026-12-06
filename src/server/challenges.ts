// Open challenges on the server: one a day per player, kept in Redis, played again here before a win
// counts (once per player per challenge, separate from the nights: see shared/challenge.ts).

import { CHALLENGER_AT, type Challenge, type ChallengeInfo, checkChallenge, cleanChallengeRun, playChallenge } from '../shared/challenge';
import { nightNumber } from '../shared/demo/days';
import type { ChallengePost, ChallengeRunResponse } from '../shared/types/api';
import { type Player, type Store, challengesWon, giveBack, takeOnce, wonKey } from './nights';

interface Rec {
  id: string;
  by: string;
  byId: string;
  ch: Challenge;
}
const recKey = (id: string) => `challenge:${id}`;
const winnersKey = (id: string) => `chw:${id}`;
const countKey = (id: string) => `chn:${id}`;
const dayJob = (night: number, userId: string) => `challenge:${night}:${userId}`;
export const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-z0-9]{6,12}$/.test(id);

const winsOf = async (db: Store, id: string): Promise<number> => Number((await db.get(countKey(id))) ?? 0);


export async function getChallenge(db: Store, id: string): Promise<ChallengeInfo | null> {
  if (!validId(id)) return null;
  const raw = await db.get(recKey(id));
  if (!raw) return null;
  const r = JSON.parse(raw) as Rec;
  return { id: r.id, by: r.by, ch: r.ch, wins: await winsOf(db, id) };
}

/** What the post carries (the light card draws it: Devvit keeps post data small). */
export function postOf(i: ChallengeInfo): ChallengePost {
  const z = i.ch.design.gates.length;
  return {
    id: i.id,
    by: i.by,
    name: i.ch.design.name,
    ...(i.ch.design.place ? { place: i.ch.design.place } : {}),
    zombies: i.ch.zombies,
    ways: z,
    kit: Object.entries(i.ch.kit).map(([type, n]) => ({ type, n })).sort((a, b) => b.n - a.n).slice(0, 8),
    wins: i.wins,
  };
}

export type Made = { ok: true; info: ChallengeInfo } | { ok: false; reason: string; status: 400 | 409 };

/** Checks a challenge and keeps it, if the player hasn't made one today. Its post comes next (`dropChallenge` if that fails). */
export async function makeChallenge(db: Store, who: Player, raw: unknown, now: number, newId: () => string): Promise<Made> {
  const c = checkChallenge(raw);
  if (!c.ok) return { ok: false, reason: c.reason, status: 400 };
  const night = nightNumber(now);
  if (!(await takeOnce(db, dayJob(night, who.id)))) return { ok: false, reason: 'One a day. Come back tomorrow', status: 409 };
  const id = newId();
  await db.set(recKey(id), JSON.stringify({ id, by: who.name, byId: who.id, ch: c.ch } satisfies Rec));
  return { ok: true, info: { id, by: who.name, ch: c.ch, wins: 0 } };
}

/** The post didn't go up: the day's one is given back. */
export async function dropChallenge(db: Store, who: Player, id: string, now: number): Promise<void> {
  await db.del(recKey(id));
  await giveBack(db, dayJob(nightNumber(now), who.id));
}

/** Raids a player can have played again here in a minute (each is a whole sim run). */
const RUNS_PER_MINUTE = 12;

/** A raid on a challenge, played again here. Null: no such challenge, or the run can't be; 'slow': too many just now. */
export async function challengeRun(db: Store, who: Player, id: string, raw: unknown): Promise<ChallengeRunResponse | null | 'slow'> {
  const rate = `chrate:${who.id}`;
  if ((await db.incrBy(rate, 1)) === 1) await db.expire(rate, 60);
  else if (Number(await db.get(rate)) > RUNS_PER_MINUTE) return 'slow';
  const stored = validId(id) ? await db.get(recKey(id)) : undefined;
  if (!stored) return null;
  const rec = JSON.parse(stored) as Rec;
  const run = cleanChallengeRun((raw as { run?: unknown } | null)?.run, rec.ch);
  if (!run) return null;
  const r = playChallenge(rec.ch, run);
  const wins = await winsOf(db, id);
  if (r.outcome !== 'won') return { ok: true, outcome: 'lost', wins };
  // (their own wave doesn't count: a win is over somebody else's)
  if (rec.byId === who.id) return { ok: true, outcome: 'won', own: true, n: null, wins };
  let n = 0;
  // (once each: the first to ask for it takes its number)
  if ((await db.hSetNX(winnersKey(id), who.id, '0')) === 1) {
    n = await db.incrBy(countKey(id), 1);
    await db.hSet(winnersKey(id), { [who.id]: String(n) });
  } else n = Number(await db.hGet(winnersKey(id), who.id)) || (await winsOf(db, id));
  // (their profile is found by name: a first visit can be a challenge, so they're listed here too, as the tutorial does)
  await Promise.all([db.hSet('names', { [who.id]: who.name }), db.hSet('ids', { [who.name.toLowerCase()]: who.id })]);
  const had = await challengesWon(db, who.id);
  await db.hSet(wonKey(who.id), { [id]: String(n) });
  const won = await challengesWon(db, who.id);
  return { ok: true, outcome: 'won', own: false, n, wins: await winsOf(db, id), won, ...(had < CHALLENGER_AT && won >= CHALLENGER_AT ? { badge: true } : {}) };
}
