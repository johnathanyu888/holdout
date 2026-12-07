import { bossClock } from './boss';
import { bossSeenKey } from '../shared/boss';
import { isAdminAction, isTestingAdmin } from '../shared/admin';
import { nightNumber } from '../shared/demo/days';
import { BADGES, badgesOf } from '../shared/badges';
import { ALL_FOUND, PART_ORDER, foundAt, foundOf, fromParts, partProgress } from '../shared/unlocks';
import type { AdminResponse, ProgressEdit, ProgressResponse } from '../shared/types/api';
import { type Player, type Store, bestSeenKey, boardKey, firstKey, privateFirstKey, playedDayKey, profile, standing, userKey, foundIn, assignedNightOf } from './nights';

/** Only the authenticated administrator's own records can be changed. */
export async function testAccount(db: Store, who: Player | null, action: unknown, now: number): Promise<AdminResponse> {
  if (!who || !isTestingAdmin(who.name)) return { ok: false, reason: 'Access denied.' };
  return changeAccount(db, who.id, action, now);
}

async function changeAccount(db: Store, id: string, action: unknown, now: number): Promise<AdminResponse> {
  if (!isAdminAction(action)) return { ok: false, reason: 'Unknown control.' };
  const key = userKey(id), calendar = nightNumber(now);
  if (action === 'skip-tutorial' && await db.hGet(key, 'tutorial') !== '1') await db.hSet(key, { tutorial: 'skip' });
  if (action === 'reset-tutorial') await db.hSet(key, { tutorial: 'reset' });
  if (action === 'unlock-parts') {
    await db.hSet(key, { got: String(ALL_FOUND), bit: '0', seen: String(ALL_FOUND * 100) });
    await db.hDel(key, ['parts', 'reward']);
  }
  if (action === 'reset-tonight' || action === 'reset-progression') {
    const u = await db.hGetAll(key);
    const night = assignedNightOf(u) ?? calendar;
    const nights = action === 'reset-tonight' ? [night] : [...new Set([night, ...Array.from({ length: Math.min(calendar, 14) }, (_, i) => calendar - i)])];
    for (const n of nights) {
      if (action === 'reset-progression') await db.hDel(playedDayKey(n), [id]);
      else if (await db.hGet(firstKey(n), id) !== undefined) {
        await db.hSetNX(playedDayKey(n), id, '1');
        await db.expire(playedDayKey(n), 864_000);
      }
      await Promise.all([
        ...[firstKey(n), privateFirstKey(n), `win:${n}`, `bestrun:${n}`, `board:${n}:how`].map(k => db.hDel(k, [id])),
        ...[`board:${n}`, `best:${n}`].map(k => db.zRem(k, [id])),
        db.del(`runs:${action === 'reset-tonight' ? calendar : n}:${id}`),
      ]);
    }
    // (the night they made for tomorrow goes with it)
    await db.hDel(`made:${calendar + 1}`, [id]);
    if (action === 'reset-progression') {
      await db.del(key);
      await db.hSet(key, { tutorial: 'reset' });
      await db.zRem('stars', [id]);
    } else {
      await db.hDel(key, [`w${night}`, `s${night}`]);
      const stars = Math.max(0, Number(u.stars ?? 0) - Number(u[`s${night}`] ?? 0));
      await db.hSet(key, { stars: String(stars), wins: String(Math.max(0, Number(u.wins ?? 0) - (u[`w${night}`] === undefined ? 0 : 1))), ...(Number(u.last) === night ? { last: String(night - 1), streak: String(Math.max(0, Number(u.streak ?? 0) - 1)) } : {}) });
      if (stars) await db.zAdd('stars', { member: id, score: stars });
      else await db.zRem('stars', [id]);
    }
  }
  await db.hSet(key, { adminRevision: String(now) });
  return { ok: true, me: await standing(db, id, now) };
}

export async function playerProgress(db: Store, admin: Player | null, target: Player, action: unknown, raw: unknown, now: number): Promise<ProgressResponse> {
  if (!admin || !isTestingAdmin(admin.name)) return { ok: false, reason: 'Access denied.' };
  const clock = await bossClock(db, nightNumber(now));
  if (action === 'reset' || action === 'reset-night') await changeAccount(db, target.id, action === 'reset' ? 'reset-progression' : 'reset-tonight', now);
  else if (action === 'save') {
    const edit = raw as Partial<ProgressEdit> | null;
    const valid = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max;
    if (!edit || !valid(edit.stars, 1_000_000) || !valid(edit.wins, 1_000_000) ||
        !valid(edit.streak, 1_000_000) || !valid(edit.parts, ALL_FOUND * 100) ||
        (edit.partProgress !== undefined && (!edit.partProgress || typeof edit.partProgress !== 'object' ||
          !Object.entries(edit.partProgress).every(([type, amount]) => PART_ORDER.includes(type) && valid(amount, 100)))) ||
        (edit.badges !== undefined && (!edit.badges || typeof edit.badges !== 'object' ||
          !Object.entries(edit.badges).every(([badge, value]) => BADGES.some(b => b.id === badge) && typeof value === 'boolean'))) ||
        (edit.assignedNight !== undefined && edit.assignedNight !== null && (!valid(edit.assignedNight, 100_000) || edit.assignedNight < 1)) ||
        (edit.bossSeen !== undefined && typeof edit.bossSeen !== 'boolean') ||
        (edit.bestSeen !== undefined && typeof edit.bestSeen !== 'boolean') ||
        (edit.score !== undefined && edit.score !== null && !valid(edit.score, 1_000_000)) ||
        (edit.tonightWon !== undefined && typeof edit.tonightWon !== 'boolean') ||
        (edit.tutorialDone !== undefined && typeof edit.tutorialDone !== 'boolean')) {
      return { ok: false, reason: 'Enter valid whole numbers.' };
    }
    const key = userKey(target.id);
    const current = await db.hGetAll(key);
    const night = assignedNightOf(current) ?? nightNumber(now);
    if (edit.tonightWon !== false && edit.stars < Number(current[`s${night}`] ?? 0)) return { ok: false, reason: 'Stars cannot be below tonight’s stars. Reset progress to clear both.' };
    const parts = edit.partProgress ? fromParts(edit.partProgress) : foundOf(edit.parts);
    if (edit.tonightWon === true) await db.hSet(key, { [`w${night}`]: '1', played: '1' });
    if (edit.tonightWon === false && current[`w${night}`] !== undefined) {
      await Promise.all([
        db.hDel(key, [`w${night}`, `s${night}`]),
        ...[`win:${night}`, `bestrun:${night}`, `board:${night}:how`].map(k => db.hDel(k, [target.id])),
        ...[`board:${night}`, `best:${night}`].map(k => db.zRem(k, [target.id])),
      ]);
    }
    // (the first night is the tutorial: done is '1', unchecked puts it back to be played again)
    if (edit.tutorialDone !== undefined && edit.tutorialDone !== (current.tutorial === '1')) await db.hSet(key, { tutorial: edit.tutorialDone ? '1' : 'reset' });
    const prior = partProgress(foundIn(current));
    const after = partProgress(parts);
    const partsChanged = PART_ORDER.some(type => prior[type] !== after[type]);
    if (partsChanged) await db.hDel(key, ['reward']);
    if (!parts.parts) await db.hDel(key, ['parts']);
    await db.hSet(key, {
      stars: String(edit.stars), wins: String(edit.wins), streak: String(edit.streak),
      best: String(Math.max(edit.streak, Number(current.best ?? 0))),
      last: String(edit.streak ? Math.max(nightNumber(now) - 1, Number(current.last ?? 0)) : 0),
      got: String(parts.got), bit: String(parts.bit), seen: String(partsChanged ? foundAt(parts) : Math.min(foundAt(parts), Number(current.seen ?? 0))),
      adminRevision: String(now),
      ...(edit.assignedNight === undefined ? {} : { assignedNight: edit.assignedNight === null ? '' : String(edit.assignedNight) }),
      ...(edit.bossSeen === undefined ? {} : { [bossSeenKey(clock.week)]: edit.bossSeen ? '1' : '0' }),
      ...(edit.bestSeen === undefined ? {} : { [bestSeenKey(nightNumber(now))]: edit.bestSeen ? '1' : '0' }),
      ...(parts.parts ? { parts: JSON.stringify(parts.parts) } : {}),
      ...(edit.badges ? { badges: JSON.stringify(edit.badges) } : {}),
    });
    if (edit.score !== undefined) {
      // (tonight's board: the score as given, the old tie-break for fewer pieces kept)
      const was = await db.zScore(boardKey(night), target.id);
      if (edit.score === null) await db.zRem(boardKey(night), [target.id]);
      else await db.zAdd(boardKey(night), { member: target.id, score: edit.score + (was === undefined ? 0 : was - Math.floor(was)) });
    }
    await db.hSet('names', { [target.id]: target.name });
    await db.hSet('ids', { [target.name.toLowerCase()]: target.id });
    if (edit.stars) await db.zAdd('stars', { member: target.id, score: edit.stars });
    else await db.zRem('stars', [target.id]);
  } else if (action !== 'load') return { ok: false, reason: 'Unknown control.' };
  const me = await standing(db, target.id, now);
  const [data, player, score] = await Promise.all([db.hGetAll(userKey(target.id)), profile(db, target.name, now), db.zScore(boardKey(me.assignedNight ?? nightNumber(now)), target.id)]);
  return { ok: true, username: target.name, progress: {
    stars: me.stars, wins: me.wins, streak: me.streak, parts: foundAt(me),
    partProgress: partProgress(me), badges: data.badges ? JSON.parse(data.badges) : {}, earnedBadges: player ? badgesOf(player.feats) : [], tutorialDone: me.tutorialDone === true, tutorialSkipped: me.tutorialSkipped === true, bossSeen: data[bossSeenKey(clock.week)] === '1', bestSeen: me.bestSeen === true, tonightWon: me.won,
    score: score === undefined ? null : Math.floor(score), assignedNight: me.assignedNight ?? null, activeNight: me.assignedNight ?? nightNumber(now),
  } };
}
