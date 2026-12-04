import { isAdminAction, isTestingAdmin } from '../shared/admin';
import { nightNumber } from '../shared/demo/days';
import { ALL_FOUND } from '../shared/unlocks';
import type { AdminResponse } from '../shared/types/api';
import { type Player, type Store, firstKey, standing, userKey } from './nights';

/** Only the authenticated administrator's own records can be changed. */
export async function testAccount(db: Store, who: Player | null, action: unknown, now: number): Promise<AdminResponse> {
  if (!who || !isTestingAdmin(who.name)) return { ok: false, reason: 'Access denied.' };
  if (!isAdminAction(action)) return { ok: false, reason: 'Unknown control.' };
  const id = who.id, key = userKey(id), night = nightNumber(now);
  if (action === 'reset-tutorial') await db.hSet(key, { tutorial: 'reset' });
  if (action === 'unlock-parts') await db.hSet(key, { got: String(ALL_FOUND), bit: '0', seen: String(ALL_FOUND * 100) });
  if (action === 'reset-tonight' || action === 'reset-progression') {
    const u = await db.hGetAll(key);
    const nights = action === 'reset-tonight' ? [night] : Array.from({ length: Math.min(night, 14) }, (_, i) => night - i);
    for (const n of nights) {
      await Promise.all([
        ...[firstKey(n), `win:${n}`, `bestrun:${n}`, `board:${n}:how`].map(k => db.hDel(k, [id])),
        ...[`board:${n}`, `best:${n}`].map(k => db.zRem(k, [id])),
        db.del(`runs:${n}:${id}`),
      ]);
    }
    if (action === 'reset-progression') {
      await db.del(key);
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
