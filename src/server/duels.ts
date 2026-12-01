// Challenges between players: someone who's held tonight sends their win to someone else who has,
// to be beaten. The first try settles it (see beatRun in nights.ts): whoever wins adds to their
// record and their streak of challenges won.

import { buildSize } from '../shared/build/generate';
import { nightNumber } from '../shared/demo/days';
import type { Run } from '../shared/run';
import type { DuelIn, DuelNews, DuelResponse, Duels, Street, StreetRow } from '../shared/types/api';
import { type Player, type Store, boardKey, firstKey, saveWin, userKey, winKey, winOf } from './nights';

const DAYS = 86_400;
const KEEP = 4 * DAYS;
/** A try that's begun and never ended counts as lost after this (ms). */
const LEFT_MS = 20 * 60_000;
/** Houses on the street, and how many challenges a player can send in a night. */
const SHOWN = 15;
const MAX_SENT = 20;

interface Duel {
  id: string;
  night: number;
  from: Player;
  to: Player;
  size: number;
  state: 'open' | 'won' | 'lost';
  /** They've said not now to it. */
  later?: boolean;
  /** When its try began. */
  began?: number;
}

const duelKey = (id: string) => `duel:${id}`;
const inKey = (userId: string) => `duels:in:${userId}`;
const sentKey = (night: number, userId: string) => `duels:sent:${night}:${userId}`;
const newsKey = (userId: string) => `duels:news:${userId}`;

const load = async (db: Store, id: string): Promise<Duel | null> => {
  const raw = await db.get(duelKey(id));
  return raw ? (JSON.parse(raw) as Duel) : null;
};
const put = (db: Store, d: Duel, now: number) => db.set(duelKey(d.id), JSON.stringify(d), { expiration: new Date(now + KEEP * 1000) });

/** Someone's record, with one more won or lost: the streak it leaves. */
async function score(db: Store, userId: string, won: boolean): Promise<number> {
  const u = await db.hGetAll(userKey(userId));
  const streak = won ? Number(u.ds ?? 0) + 1 : 0;
  await db.hSet(userKey(userId), { ds: String(streak), ...(streak > Number(u.dbest ?? 0) ? { dbest: String(streak) } : {}), ...(won ? { dw: String(Number(u.dw ?? 0) + 1) } : { dl: String(Number(u.dl ?? 0) + 1) }) });
  return streak;
}

/** A challenge is over: the one it was sent to beat it, or didn't. Their streak (null: it was over already). */
async function settle(db: Store, d: Duel, beaten: boolean, now: number): Promise<number | null> {
  if ((await db.hSetNX('duels:done', d.id, '1')) !== 1) return null;
  await put(db, { ...d, state: beaten ? 'won' : 'lost' }, now);
  await db.hDel(inKey(d.to.id), [d.id]);
  const theirs = await score(db, d.to.id, beaten);
  const news: DuelNews = { id: d.id, who: d.to.name, won: !beaten, streak: await score(db, d.from.id, !beaten) };
  await db.hSet(newsKey(d.from.id), { [d.id]: JSON.stringify(news) });
  await db.expire(newsKey(d.from.id), KEEP);
  return theirs;
}

/** A try at a build that was sent as a challenge began, or ended. */
export async function tryDuel(db: Store, who: Player, id: unknown, stage: unknown, r: { beaten: boolean; first: boolean }, now: number): Promise<{ won: boolean; streak: number } | null> {
  const d = typeof id === 'string' ? await load(db, id) : null;
  if (!d || d.to.id !== who.id || d.state !== 'open' || !r.first) return null;
  if (stage === 'start') {
    await put(db, { ...d, began: now }, now);
    return null;
  }
  const streak = await settle(db, d, r.beaten, now);
  return streak === null ? null : { won: r.beaten, streak };
}

const sizeOf = async (db: Store, userId: string, night: number): Promise<number | null> => {
  const raw = await db.hGet(winKey(night), userId);
  return raw ? buildSize((JSON.parse(raw) as { run: Run }).run.build) : null;
};

/** The street: the night's best, and some it got (or whoever the search finds). */
export async function street(db: Store, who: Player, q: string, now: number): Promise<Street> {
  const night = nightNumber(now);
  const ids = new Set<string>();
  const find = q.trim().toLowerCase().replace(/^u\//, '').replace(/[^a-z0-9_-]/g, '');
  if (find) {
    const exact = await db.hGet('ids', find);
    if (exact) ids.add(exact);
    let cursor = 0;
    for (let i = 0; i < 12 && ids.size < SHOWN; i++) {
      const page = await db.hScan('ids', cursor, `${find}*`, 400);
      for (const f of page.fieldValues) if (f.field.startsWith(find)) ids.add(f.value);
      cursor = Number(page.cursor);
      if (cursor === 0) break;
    }
  } else {
    // (whoever's challenged them first)
    for (const d of await Promise.all(Object.keys(await db.hGetAll(inKey(who.id))).map((id) => load(db, id)))) if (d?.state === 'open' && ids.size < SHOWN) ids.add(d.from.id);
    for (const m of await db.zRange(boardKey(night), 0, SHOWN - 5, { by: 'rank', reverse: true })) ids.add(m.member);
    let cursor = 0;
    for (let i = 0; i < 4 && ids.size < SHOWN + 1; i++) {
      const page = await db.hScan(firstKey(night), cursor, undefined, 60);
      for (const f of page.fieldValues) if (ids.size < SHOWN + 1) ids.add(f.field);
      cursor = Number(page.cursor);
      if (cursor === 0) break;
    }
  }
  ids.delete(who.id);
  const sent = await db.hGetAll(sentKey(night, who.id));
  const rows = await Promise.all(
    [...ids].slice(0, SHOWN).map(async (id): Promise<StreetRow | null> => {
      const [name, size, d, skin] = await Promise.all([db.hGet('names', id), sizeOf(db, id, night), sent[id] ? load(db, sent[id] as string) : null, db.hGet(userKey(id), 'skin')]);
      return name ? { name, held: size !== null, ...(skin ? { skin } : {}), ...(size !== null ? { size } : {}), ...(d ? { sent: d.state === 'open' ? ('open' as const) : d.state === 'lost' ? ('won' as const) : ('lost' as const) } : {}) } : null;
    }),
  );
  return { ok: true, rows: rows.filter((r): r is StreetRow => !!r).sort((a, b) => Number(b.held) - Number(a.held)) };
}

/** Sends the player's win tonight to someone who's held it too. */
export async function sendDuel(db: Store, who: Player, to: unknown, now: number): Promise<DuelResponse> {
  const no = (reason: string): DuelResponse => ({ ok: false, reason });
  const night = nightNumber(now);
  if (typeof to !== 'string') return no('Who to?');
  const id = await db.hGet('ids', to.toLowerCase());
  if (!id || id === who.id) return no("They can't be challenged.");
  const win = await winOf(db, who.id, now);
  if (!win) return no('Hold tonight first.');
  if ((await sizeOf(db, id, night)) === null) return no("They haven't held tonight yet.");
  const sent = sentKey(night, who.id);
  if (Object.keys(await db.hGetAll(sent)).length >= MAX_SENT) return no("That's enough challenges for one night.");
  if ((await db.hSetNX(sent, id, '')) !== 1) return no("You've challenged them tonight.");
  await db.expire(sent, KEEP);
  const saved = await saveWin(db, who.name, win);
  await db.hSet(sent, { [id]: saved.id });
  await put(db, { id: saved.id, night, from: { id: who.id, name: who.name }, to: { id, name: (await db.hGet('names', id)) ?? to }, size: saved.result.size, state: 'open' }, now);
  await db.hSet(inKey(id), { [saved.id]: '1' });
  return { ok: true };
}

/** What's waiting for the player, what's been decided, and their record. */
export async function duels(db: Store, who: Player, now: number): Promise<Duels> {
  const open: DuelIn[] = [];
  for (const id of Object.keys(await db.hGetAll(inKey(who.id)))) {
    const d = await load(db, id);
    if (!d || d.state !== 'open' || d.night < nightNumber(now) - 1) await db.hDel(inKey(who.id), [id]);
    else if (d.began !== undefined) {
      if (now - d.began > LEFT_MS) await settle(db, d, false, now);
    } else open.push({ id, by: d.from.name, size: d.size, ...(d.later ? { later: true } : {}) });
  }
  // (their own that were begun and never finished)
  for (const id of Object.values(await db.hGetAll(sentKey(nightNumber(now), who.id)))) {
    const d = id ? await load(db, id) : null;
    if (d?.state === 'open' && d.began !== undefined && now - d.began > LEFT_MS) await settle(db, d, false, now);
  }
  const news = Object.values(await db.hGetAll(newsKey(who.id))).map((v) => JSON.parse(v) as DuelNews);
  const u = await db.hGetAll(userKey(who.id));
  return { open, news, won: Number(u.dw ?? 0), lost: Number(u.dl ?? 0), streak: Number(u.ds ?? 0) };
}

/** They've seen this news. */
export async function seenDuels(db: Store, who: Player, ids: unknown): Promise<void> {
  if (!Array.isArray(ids)) return;
  const list = ids.filter((x): x is string => typeof x === 'string').slice(0, 50);
  if (list.length) await db.hDel(newsKey(who.id), list);
}

/** They've said not now to this one. */
export async function laterDuel(db: Store, who: Player, id: unknown, now: number): Promise<void> {
  const d = typeof id === 'string' ? await load(db, id) : null;
  if (d && d.to.id === who.id && d.state === 'open' && !d.later) await put(db, { ...d, later: true }, now);
}
