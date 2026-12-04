// The week's boss, kept: the field everyone adds to, who has, and what came of it (see shared/boss.ts).

import { type BossPart, bossBoostable, bossEditTile, bossSeenKey, bossName, bossOutcome, bossPartOpen, bossSkin, bossSpot, isBossPart, isRaidNight, raidNight, weekOf } from '../shared/boss';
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

function storedTile(key: string, raw: string): BossTile {
  const [x, y] = key.split(',').map(Number) as [number, number];
  const { t, n, by } = JSON.parse(raw) as { t: string; n: number; by: string };
  return { x, y, type: t, n, by };
}

async function field(db: Store, week: number): Promise<BossTile[]> {
  return Object.entries(await db.hGetAll(atKey(week))).map(([key, raw]) => storedTile(key, raw));
}

async function writeTile(db: Store, week: number, key: string, before: string | undefined, tile: BossTile | null): Promise<boolean> {
  const board = atKey(week);
  const tx = await db.watch?.(board);
  const value = tile ? JSON.stringify({ t: tile.type, n: tile.n, by: tile.by }) : null;
  if (await db.hGet(board, key) !== before) {
    await tx?.unwatch();
    return false;
  }
  if (!tx) {
    if (value) await db.hSet(board, { [key]: value });
    else await db.hDel(board, [key]);
    return true;
  }
  try {
    await tx.multi();
    if (value) await tx.hSet(board, { [key]: value });
    else await tx.hDel(board, [key]);
    return (await tx.exec()).length > 0;
  } catch (error) {
    await tx.discard().catch(() => {});
    throw error;
  }
}

/** Match a cached outcome to the build that produced it. */
async function outcome(db: Store, week: number, parts: readonly BossPart[]): Promise<'won' | 'lost'> {
  const build = parts.map(p => `${p.x},${p.y},${p.type},${p.n}`).sort().join(';');
  const cached = await db.get(outKey(week));
  if (cached === 'won' || cached === 'lost') return cached;
  if (cached?.startsWith(build + '|')) return cached.endsWith('|won') ? 'won' : 'lost';
  const out = bossOutcome(week, parts);
  await db.set(outKey(week), build + '|' + out, { expiration: new Date(Date.now() + KEEP * 1000) });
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
  const seen = who ? await db.hGet(userKey(who.id), bossSeenKey(week)) : undefined;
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
    ...(seen === undefined ? {} : { seen: seen === '1' }),
    raid: await raid(db, who?.id ?? null, night),
  };
}

export async function markBossSeen(db: Store, userId: string, now: number, week: unknown): Promise<boolean> {
  if (week !== weekOf(nightNumber(now))) return false;
  await db.hSet(userKey(userId), { [bossSeenKey(week)]: '1' });
  return true;
}

export async function editBoss(db: Store, admin: Player | null, raw: unknown, now: number): Promise<BossGive> {
  if (!admin || !isTestingAdmin(admin.name)) return { ok: false, reason: 'Access denied.' };
  const week = weekOf(nightNumber(now));
  const { x, y } = (raw ?? {}) as { x?: unknown; y?: unknown };
  const key = `${x},${y}`;
  const before = await db.hGet(atKey(week), key);
  const result = bossEditTile(raw, week, before ? storedTile(key, before) : undefined, admin.name);
  if (!result.ok) return result;
  if (!await writeTile(db, week, key, before, result.tile)) return { ok: false, reason: 'Build changed. Try again.' };
  if (result.tile) await db.expire(atKey(week), KEEP);
  await db.del(outKey(week));
  return { ok: true, boss: await boss(db, admin, now) };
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
  const k = `${x},${y}`;
  const before = await db.hGet(atKey(week), k);
  const there = before ? storedTile(k, before) : undefined;
  if (there && !bossBoostable(there)) return no("That one's as strong as it gets.");
  if (!there && !bossPartOpen(type, me.level, unlockedParts(me))) return no("You haven't found that part yet.");
  if (!bossSpot([], x as number, y as number, there?.type ?? type)) return no("That can't go there.");
  const contribution = `${who.id}:${night}`;
  if ((await db.hSetNX(gaveKey(week), contribution, k)) !== 1) return no("You've added yours tonight.");
  const tile = there ? { ...there, n: there.n + 1 } : { x: x as number, y: y as number, type, n: 1, by: who.name };
  if (!await writeTile(db, week, k, before, tile)) {
    await db.hDel(gaveKey(week), [contribution]);
    return no('Build changed. Try again.');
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
