// The week's boss, kept: the field everyone adds to, who has, and what came of it (see shared/boss.ts).

import { type BossPart, bossBoostable, bossName, bossOutcome, bossPartOpen, bossSkin, bossSpot, isBossPart, isRaidNight, raidNight, weekOf } from '../shared/boss';
import { nightNumber } from '../shared/demo/days';
import { unlockedParts } from '../shared/unlocks';
import { isTestingAdmin } from '../shared/admin';
import type { Boss, BossGive, BossRaid, BossTile } from '../shared/types/api';
import { type Player, type Store, standing, userKey } from './nights';

const KEEP = 30 * 86_400;
const atKey = (week: number) => `boss:${week}:at`;
const gaveKey = (week: number) => `boss:${week}:gave`;
const whoKey = (week: number) => `boss:${week}:who`;
const outKey = (week: number) => `boss:${week}:out`;

async function field(db: Store, week: number): Promise<BossTile[]> {
  return Object.entries(await db.hGetAll(atKey(week))).map(([k, raw]) => {
    const [x, y] = k.split(',').map(Number) as [number, number];
    const { t, n, by } = JSON.parse(raw) as { t: string; n: number; by: string };
    return { x, y, type: t, n, by };
  });
}

/** What came of a week's raid: worked out once, and kept. */
async function outcome(db: Store, week: number, parts: readonly BossPart[]): Promise<'won' | 'lost'> {
  const had = await db.get(outKey(week));
  if (had === 'won' || had === 'lost') return had;
  const out = bossOutcome(week, parts);
  await db.set(outKey(week), out, { expiration: new Date(Date.now() + KEEP * 1000) });
  return out;
}

/** The raid that's come (this week's, on its night; otherwise last week's), if there was anything to raid. */
async function raid(db: Store, userId: string | null, night: number): Promise<BossRaid | null> {
  const week = isRaidNight(night) ? weekOf(night) : weekOf(night) - 1;
  if (week < 1) return null;
  const parts = await field(db, week);
  if (!parts.length) return null;
  const mine = userId ? Number((await db.zScore(whoKey(week), userId)) ?? 0) : 0;
  const claimed = userId ? (await db.hGet(userKey(userId), bossSkin(week))) !== undefined : false;
  return { week, name: bossName(week), parts, players: await db.zCard(whoKey(week)), outcome: await outcome(db, week, parts), mine, claimed };
}

export async function boss(db: Store, who: Player | null, now: number): Promise<Boss> {
  const night = nightNumber(now);
  const week = weekOf(night);
  const parts = await field(db, week);
  const gave = who ? await db.hGet(gaveKey(week), `${who.id}:${night}`) : undefined;
  return {
    ok: true,
    week,
    night,
    raidNight: raidNight(week),
    name: bossName(week),
    parts,
    players: await db.zCard(whoKey(week)),
    mine: who ? Number((await db.zScore(whoKey(week), who.id)) ?? 0) : 0,
    given: gave !== undefined,
    raid: await raid(db, who?.id ?? null, night),
  };
}

/** Adds a player's part for tonight (one for each night they hold). */
export async function giveBoss(db: Store, who: Player, raw: unknown, now: number): Promise<BossGive> {
  const no = (reason: string): BossGive => ({ ok: false, reason });
  const { x, y, type } = (raw ?? {}) as { x?: unknown; y?: unknown; type?: unknown };
  const night = nightNumber(now);
  const week = weekOf(night);
  if (isRaidNight(night)) return no("It's here. The build is closed.");
  if (!Number.isInteger(x) || !Number.isInteger(y) || typeof type !== 'string' || !isBossPart(type)) return no("That can't go there.");
  const me = await standing(db, who.id, now);
  if (!me.won) return no('Hold tonight first.');
  const parts = await field(db, week);
  // (on a tile that's taken, it's that part made stronger, whatever it is)
  const there = parts.find((p) => p.x === x && p.y === y);
  if (there && !bossBoostable(there)) return no("That one's as strong as it gets.");
  if (!there && !bossPartOpen(type, me.level, unlockedParts(me))) return no("You haven't found that part yet.");
  if (!bossSpot(parts, x as number, y as number, there ? there.type : type)) return no("That can't go there.");
  if ((await db.hSetNX(gaveKey(week), `${who.id}:${night}`, `${x},${y}`)) !== 1) return no("You've added yours tonight.");
  const k = `${x},${y}`;
  // (two at once on one tile: the second only counts if it's the same)
  const first = await db.hSetNX(atKey(week), k, JSON.stringify({ t: type, n: 1, by: who.name }));
  if (first !== 1) {
    const was = JSON.parse((await db.hGet(atKey(week), k)) ?? 'null') as { t: string; n: number; by: string } | null;
    if (!was) {
      await db.hDel(gaveKey(week), [`${who.id}:${night}`]);
      return no('Someone else just took that tile.');
    }
    await db.hSet(atKey(week), { [k]: JSON.stringify({ ...was, n: was.n + 1 }) });
  }
  const had = Number((await db.zScore(whoKey(week), who.id)) ?? 0);
  await db.zAdd(whoKey(week), { member: who.id, score: had + 1 });
  for (const key of [atKey(week), gaveKey(week), whoKey(week)]) await db.expire(key, KEEP);
  return { ok: true, boss: await boss(db, who, now) };
}

/** Takes what a beaten boss left, if they helped. */
export async function claimBoss(db: Store, who: Player, now: number): Promise<boolean> {
  const r = await raid(db, who.id, nightNumber(now));
  if (!r || r.outcome !== 'won' || r.mine < 1) return false;
  await giveBossReward(db, who.id, r.week);
  return true;
}

/** Early test claims use the real field and award the normal badge to the admin. */
export async function claimTestBoss(db: Store, who: Player, week: unknown, now: number): Promise<boolean> {
  if (!isTestingAdmin(who.name) || week !== weekOf(nightNumber(now))) return false;
  const parts = await field(db, week);
  if (!parts.length || bossOutcome(week, parts) !== 'won') return false;
  await giveBossReward(db, who.id, week);
  await db.hSet('ids', { [who.name.toLowerCase()]: who.id });
  await db.hSet('names', { [who.id]: who.name });
  return true;
}

async function giveBossReward(db: Store, userId: string, week: number): Promise<void> {
  const skin = bossSkin(week);
  await db.hSet(userKey(userId), { [skin]: '1', skin });
}
