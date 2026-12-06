// The week's boss, kept: the field everyone adds to, who has, and what came of it (see shared/boss.ts).

import { type BossPart, WEEK_NIGHTS, bossBoostable, bossEditTile, bossSeenKey, bossWatchedKey, bossName, bossOutcome, bossPartOpen, bossSkin, bossSpot, isBossPart, raidNight, weekOf } from '../shared/boss';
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
const CLOCK = 'boss:clock';
interface BossClock {
  week: number;
  due: number;
  variant: number;
  last?: Omit<BossRaid, 'mine' | 'claimed'>;
}
export async function bossClock(db: Store, night: number): Promise<BossClock> {
  const raw = await db.hGet(CLOCK, 'active');
  if (!raw) {
    const week = weekOf(night);
    return { week, due: raidNight(week), variant: week };
  }
  const clock = JSON.parse(raw) as BossClock;
  const elapsed = Math.max(0, Math.ceil((night - clock.due) / WEEK_NIGHTS));
  return { ...clock, week: clock.week + elapsed, due: clock.due + elapsed * WEEK_NIGHTS };
}

function storedTile(key: string, raw: string): BossTile {
  const [x, y] = key.split(',').map(Number) as [number, number];
  const { t, n, by } = JSON.parse(raw) as { t: string; n: number; by: string };
  return { x, y, type: t, n, by };
}

async function field(db: Store, week: number): Promise<BossTile[]> {
  return Object.entries(await db.hGetAll(atKey(week))).map(([key, raw]) => storedTile(key, raw));
}

async function writeTile(db: Store, week: number, key: string, before: string | undefined, tile: BossTile | null, night: number): Promise<boolean> {
  const board = atKey(week);
  const tx = await db.watch?.(board, CLOCK);
  const value = tile ? JSON.stringify({ t: tile.type, n: tile.n, by: tile.by }) : null;
  if ((await bossClock(db, night)).week !== week || await db.hGet(board, key) !== before) {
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
async function outcome(db: Store, week: number, parts: readonly BossPart[], variant: number): Promise<'won' | 'lost'> {
  const build = parts.map(p => `${p.x},${p.y},${p.type},${p.n}`).sort().join(';');
  const cached = await db.get(outKey(week));
  if (cached === 'won' || cached === 'lost') return cached;
  if (cached?.startsWith(build + '|')) return cached.endsWith('|won') ? 'won' : 'lost';
  const out = bossOutcome(week, parts, variant);
  await db.set(outKey(week), build + '|' + out, { expiration: new Date(Date.now() + KEEP * 1000) });
  return out;
}

async function playerRaid(db: Store, userId: string | null, result: Omit<BossRaid, 'mine' | 'claimed'>): Promise<BossRaid> {
  const mine = userId ? Number((await db.zScore(whoKey(result.week), userId)) ?? 0) : 0;
  const claimed = userId ? (await db.hGet(userKey(userId), bossSkin(result.week))) !== undefined : false;
  return { ...result, mine, claimed };
}

/** This round on raid night, or the most recently finished round. */
async function raid(db: Store, userId: string | null, night: number, clock: BossClock): Promise<BossRaid | null> {
  const week = night === clock.due ? clock.week : clock.week - 1;
  if (week < 1) return null;
  if (clock.last?.week === week) return playerRaid(db, userId, clock.last);
  const parts = await field(db, week);
  const variant = clock.last ? clock.variant : week;
  return playerRaid(db, userId, {
    week, variant, name: bossName(variant), parts, players: await db.zCard(whoKey(week)),
    outcome: await outcome(db, week, parts, variant),
  });
}

/** Close the current round, freeze its field, and start an empty seven-day round. */
export async function startBoss(db: Store, admin: Player | null, expected: unknown, now: number): Promise<BossRaid | null> {
  if (!admin || !isTestingAdmin(admin.name) || !Number.isInteger(expected)) return null;
  const night = nightNumber(now);
  const current = await bossClock(db, night);
  if (current.last && current.last.week === expected) {
    const result = await playerRaid(db, admin.id, current.last);
    return { ...result, test: 'reward', mine: Math.max(1, result.mine) };
  }
  if (current.week !== expected) return null;
  const tx = await db.watch?.(CLOCK, atKey(current.week));
  const clock = await bossClock(db, night);
  if (clock.week !== expected) { await tx?.unwatch(); return null; }
  const parts = await field(db, clock.week);
  const archived = {
    week: clock.week, variant: clock.variant, name: bossName(clock.variant), parts,
    players: await db.zCard(whoKey(clock.week)), outcome: bossOutcome(clock.week, parts, clock.variant),
  };
  const next = { week: clock.week + 1, due: night + WEEK_NIGHTS, variant: clock.variant, last: archived };
  const fields = { active: JSON.stringify(next) };
  if (tx) {
    await tx.multi();
    await tx.hSet(CLOCK, fields);
    if (!(await tx.exec()).length) return null;
  } else await db.hSet(CLOCK, fields);
  const result = await playerRaid(db, admin.id, archived);
  return { ...result, test: 'reward', mine: Math.max(1, result.mine) };
}

export async function boss(db: Store, who: Player | null, now: number): Promise<Boss> {
  const night = nightNumber(now);
  const clock = await bossClock(db, night);
  const { week, variant } = clock;
  const parts = await field(db, week);
  const gave = who ? await db.hGet(gaveKey(week), `${who.id}:${night}`) : undefined;
  const seen = who ? await db.hGet(userKey(who.id), bossSeenKey(week)) : undefined;
  const shown = await raid(db, who?.id ?? null, night, clock);
  const watched = who && shown ? await db.hGet(userKey(who.id), bossWatchedKey(shown.week)) : undefined;
  return {
    ok: true,
    week,
    night,
    raidNight: clock.due,
    name: bossName(variant),
    variant,
    parts,
    players: await db.zCard(whoKey(week)),
    mine: who ? Number((await db.zScore(whoKey(week), who.id)) ?? 0) : 0,
    given: gave !== undefined,
    ...(seen === undefined ? {} : { seen: seen === '1' }),
    ...(watched === '1' ? { watched: true } : {}),
    raid: shown,
  };
}

export async function markBossSeen(db: Store, userId: string, now: number, week: unknown, watched = false): Promise<boolean> {
  const current = (await bossClock(db, nightNumber(now))).week;
  // (a raid watched just after the week turned over is still last week's)
  if (typeof week !== 'number' || !(watched ? Number.isInteger(week) && week >= current - 1 && week <= current : week === current)) return false;
  await db.hSet(userKey(userId), { [watched ? bossWatchedKey(week) : bossSeenKey(week)]: '1' });
  return true;
}

export async function editBoss(db: Store, admin: Player | null, raw: unknown, now: number): Promise<BossGive> {
  if (!admin || !isTestingAdmin(admin.name)) return { ok: false, reason: 'Access denied.' };
  const night = nightNumber(now);
  const { week, due } = await bossClock(db, night);
  if (night === due) return { ok: false, reason: 'The raid has started.' };
  const { x, y } = (raw ?? {}) as { x?: unknown; y?: unknown };
  const key = `${x},${y}`;
  const before = await db.hGet(atKey(week), key);
  const result = bossEditTile(raw, week, before ? storedTile(key, before) : undefined, admin.name);
  if (!result.ok) return result;
  if (!await writeTile(db, week, key, before, result.tile, night)) return { ok: false, reason: 'Build changed. Try again.' };
  if (result.tile) await db.expire(atKey(week), KEEP);
  await db.del(outKey(week));
  return { ok: true, boss: await boss(db, admin, now) };
}

/** Adds a player's part for tonight (one for each night they hold). */
export async function giveBoss(db: Store, who: Player, raw: unknown, now: number): Promise<BossGive> {
  const no = (reason: string): BossGive => ({ ok: false, reason });
  const { x, y, type } = (raw ?? {}) as { x?: unknown; y?: unknown; type?: unknown };
  const night = nightNumber(now);
  const { week, due } = await bossClock(db, night);
  if (night === due) return no("It's here. The build is closed.");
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
  if (!await writeTile(db, week, k, before, tile, night)) {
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
  const night = nightNumber(now);
  const r = await raid(db, who.id, night, await bossClock(db, night));
  if (!r || r.outcome !== 'won' || r.mine < 1) return false;
  await giveBossReward(db, who.id, r.week);
  return true;
}

/** Early test claims use the real field and award the normal badge to the admin. */
export async function claimTestBoss(db: Store, who: Player, week: unknown, now: number): Promise<boolean> {
  if (!isTestingAdmin(who.name) || typeof week !== 'number') return false;
  const clock = await bossClock(db, nightNumber(now));
  const parts = week === clock.week ? await field(db, week) : [];
  const won = clock.last?.week === week ? clock.last.outcome === 'won' : !!parts.length && bossOutcome(week, parts, clock.variant) === 'won';
  if (!won) return false;
  await giveBossReward(db, who.id, week);
  await db.hSet('ids', { [who.name.toLowerCase()]: who.id });
  await db.hSet('names', { [who.id]: who.name });
  return true;
}

async function giveBossReward(db: Store, userId: string, week: number): Promise<void> {
  const skin = bossSkin(week);
  await db.hSet(userKey(userId), { [skin]: '1', skin });
}
