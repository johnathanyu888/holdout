import { isAdminAction, isTestingAdmin } from '../shared/admin';
import { nightNumber } from '../shared/demo/days';
import { ALL_FOUND, foundAt, foundOf } from '../shared/unlocks';
import type { AdminResponse, ProgressEdit, ProgressResponse } from '../shared/types/api';
import { type Player, type Store, firstKey, playedDayKey, standing, userKey } from './nights';

/** Only the authenticated administrator's own records can be changed. */
export async function testAccount(db: Store, who: Player | null, action: unknown, now: number): Promise<AdminResponse> {
  if (!who || !isTestingAdmin(who.name)) return { ok: false, reason: 'Access denied.' };
  return changeAccount(db, who.id, action, now);
}

async function changeAccount(db: Store, id: string, action: unknown, now: number): Promise<AdminResponse> {
  if (!isAdminAction(action)) return { ok: false, reason: 'Unknown control.' };
  const key = userKey(id), night = nightNumber(now);
  if (action === 'reset-tutorial') await db.hSet(key, { tutorial: 'reset' });
  if (action === 'unlock-parts') await db.hSet(key, { got: String(ALL_FOUND), bit: '0', seen: String(ALL_FOUND * 100) });
  if (action === 'reset-tonight' || action === 'reset-progression') {
    const u = await db.hGetAll(key);
    const nights = action === 'reset-tonight' ? [night] : Array.from({ length: Math.min(night, 14) }, (_, i) => night - i);
    for (const n of nights) {
      if (action === 'reset-progression') await db.hDel(playedDayKey(n), [id]);
      else if (await db.hGet(firstKey(n), id) !== undefined) {
        await db.hSetNX(playedDayKey(n), id, '1');
        await db.expire(playedDayKey(n), 864_000);
      }
      await Promise.all([
        ...[firstKey(n), `win:${n}`, `bestrun:${n}`, `board:${n}:how`].map(k => db.hDel(k, [id])),
        ...[`board:${n}`, `best:${n}`].map(k => db.zRem(k, [id])),
        db.del(`runs:${n}:${id}`),
      ]);
    }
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
  return { ok: true, me: await standing(db, id, now) };
}

export async function playerProgress(db: Store, admin: Player | null, target: Player, action: unknown, raw: unknown, now: number): Promise<ProgressResponse> {
  if (!admin || !isTestingAdmin(admin.name)) return { ok: false, reason: 'Access denied.' };
  if (action === 'reset') await changeAccount(db, target.id, 'reset-progression', now);
  else if (action === 'save') {
    const edit = raw as Partial<ProgressEdit> | null;
    const valid = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max;
    if (!edit || !valid(edit.stars, 1_000_000) || !valid(edit.wins, 1_000_000) ||
        !valid(edit.streak, 1_000_000) || !valid(edit.parts, ALL_FOUND * 100) ||
        [edit.duelsWon, edit.duelStreak, edit.duelBest].some(n => n !== undefined && !valid(n, 1_000_000))) {
      return { ok: false, reason: 'Enter valid whole numbers.' };
    }
    const key = userKey(target.id);
    const current = await db.hGetAll(key);
    if (edit.stars < Number(current[`s${nightNumber(now)}`] ?? 0)) return { ok: false, reason: 'Stars cannot be below tonight’s stars. Reset progress to clear both.' };
    const parts = foundOf(edit.parts);
    await db.hSet(key, {
      stars: String(edit.stars), wins: String(edit.wins), streak: String(edit.streak),
      best: String(Math.max(edit.streak, Number(current.best ?? 0))),
      last: String(edit.streak ? Math.max(nightNumber(now) - 1, Number(current.last ?? 0)) : 0),
      got: String(parts.got), bit: String(parts.bit), seen: String(Math.min(edit.parts, Number(current.seen ?? 0))),
      ...(edit.duelsWon !== undefined ? { dw: String(edit.duelsWon) } : {}),
      ...(edit.duelStreak !== undefined ? { ds: String(edit.duelStreak) } : {}),
      ...(edit.duelBest !== undefined ? { dbest: String(edit.duelBest) } : {}),
    });
    await db.hSet('names', { [target.id]: target.name });
    await db.hSet('ids', { [target.name.toLowerCase()]: target.id });
    if (edit.stars) await db.zAdd('stars', { member: target.id, score: edit.stars });
    else await db.zRem('stars', [target.id]);
  } else if (action !== 'load') return { ok: false, reason: 'Unknown control.' };
  const me = await standing(db, target.id, now);
  const data = await db.hGetAll(userKey(target.id));
  return { ok: true, username: target.name, progress: {
    stars: me.stars, wins: me.wins, streak: me.streak, parts: foundAt(me),
    duelsWon: Number(data.dw ?? 0), duelStreak: Number(data.ds ?? 0), duelBest: Math.max(Number(data.ds ?? 0), Number(data.dbest ?? 0)),
  } };
}
