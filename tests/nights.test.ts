import { playerReplays } from '../src/server/nights';
// Runs (replays), scoring, first tries, the midnight results and the loss tip.

import { beforeAll, describe, expect, it } from 'vitest';
import { generateDefence } from '@shared/build/generate';
import { remaining, validate } from '@shared/build/rules';
import { starter } from '@shared/build/starter';
import { SEEDS } from '@shared/demo/calendar';
import { FIRST_NIGHT, WEEK, dayForNight, leadsFor, setVariant, variantOf } from '@shared/demo/days';
import { bestTitle, reportText, reportTitle } from '@shared/report';
import { type Run, cleanRun, dayForRun, parSize, playRun, playerDay, RUN_VERSION, scoreFor, starsFor, starsForRun, twoStarSize } from '@shared/run';
import { challengeLine, isImproved, targetOf, undefeated } from '@shared/challenge';
import { nearMiss } from '@shared/near';
import { AMOUNTS } from '@shared/amounts';
import { ALL_FOUND, MAX_LEVEL, draftAt, dailyBuildTime, levelFor, rewardFor, lockedAt, lockedFrom, waysAt } from '@shared/unlocks';
import { createSim, snapshot, step } from '@shared/sim';
import { type Contraption, emptyContraption } from '@shared/types/build';
import { LossWatch } from '@shared/why';
import { badgesOf } from '@shared/badges';
import { bossOutcome } from '@shared/boss';
import { boss, claimBoss, claimTestBoss, editBoss, giveBoss, markBossSeen, startBoss } from '../src/server/boss';
import { duels, laterDuel, seenDuels, sendDuel, street, tryDuel } from '../src/server/duels';
import { RaidRunner } from '../src/client/core/raid';
import { completeTutorial } from '../src/server/nights';
import { playerProgress, testAccount } from '../src/server/admin';
import { needsPractice } from '../src/client/core/practice';
import { type Store, getRun, giveBack, profile, beatRun, beaten, board, castVote, loadVariants, maySee, nightEnding, mourned, nightReport, openCrates, recordRun, shareRun, standing, takeOnce, unshareRun, watchList, winOf } from '../src/server/nights';

const DAY = 86_400_000;
const at = (night: number, hours = 12) => FIRST_NIGHT + (night - 1) * DAY + hours * 3_600_000;

it('remembers tutorial completion on the account without spending a nightly try or granting progress', async () => {
  const db = fakeDb();
  const before = await standing(db, 'new-player', at(4));
  expect(before).toMatchObject({ fresh: true, tutorialDone: false, tried: false, won: false, stars: 0, wins: 0 });
  await completeTutorial(db, 'new-player');
  await completeTutorial(db, 'new-player');
  expect(await standing(db, 'new-player', at(4))).toEqual({ ...before, tutorialDone: true });
  expect(await standing(db, 'another-player', at(4))).toMatchObject({ tutorialDone: false });
  expect(await standing(db, 'new-player', at(5))).toMatchObject({ tutorialDone: true, fresh: true, tried: false });
});

it('rejects testing commands from signed-out and unapproved players without changing storage', async () => {
  const db = fakeDb();
  await db.hSet('user:other', { stars: '12', tutorial: '1' });
  expect(await testAccount(db, null, 'reset-progression', at(4))).toMatchObject({ ok: false });
  expect(await testAccount(db, { id: 'other', name: 'ordinary-player' }, 'reset-progression', at(4))).toMatchObject({ ok: false });
  expect(await db.hGetAll('user:other')).toEqual({ stars: '12', tutorial: '1' });
  expect(await testAccount(db, { id: 'admin', name: 'sacred_fight' }, 'unknown', at(4))).toMatchObject({ ok: false });
});

it('resets the administrator tutorial despite prior play and a browser completion flag', async () => {
  const db = fakeDb(), who = { id: 'admin', name: 'Sacred_Fight' };
  await db.hSet('user:admin', { played: '1', tutorial: '1', stars: '8', got: '3' });
  const result = await testAccount(db, who, 'reset-tutorial', at(4));
  expect(result).toMatchObject({ ok: true, me: { fresh: false, tutorialDone: false, tutorialPending: true, stars: 8, got: 3 } });
  expect(needsPractice(await standing(db, who.id, at(4)), 1, true)).toBe(true);
  await completeTutorial(db, who.id);
  expect(needsPractice(await standing(db, who.id, at(4)), 1, true)).toBe(false);
});

it('resets only the administrator night and reconciles stars without removing unlocked parts', async () => {
  const db = fakeDb(), who = { id: 'admin', name: 'sacred_fight' };
  await db.hSet('user:admin', { played: '1', tutorial: '1', stars: '8', s4: '3', w4: '1', wins: '2', got: '3', last: '4', streak: '2' });
  for (const k of ['first:4', 'win:4', 'bestrun:4', 'board:4:how']) await db.hSet(k, { admin: 'old', other: 'keep' });
  for (const k of ['stars', 'best:4', 'board:4']) await db.zAdd(k, { member: 'admin', score: 8 }, { member: 'other', score: 12 });
  expect(await testAccount(db, who, 'reset-tonight', at(4))).toMatchObject({ ok: true, me: { tried: false, won: false, stars: 5, tonight: 0, wins: 1, got: 3, streak: 1 } });
  expect(await db.hGet('first:4', 'admin')).toBeUndefined();
  expect(await db.hGet('first:4', 'other')).toBe('keep');
  expect(await db.zScore('board:4', 'other')).toBe(12);
  expect(await db.zScore('stars', 'admin')).toBe(5);
});

it('unlocks and resets personal progression without clearing other players or the wave', async () => {
  const db = fakeDb(), who = { id: 'admin', name: 'sacred_fight' };
  await db.hSet('user:other', { stars: '42', got: '4' });
  await db.set('wave:4', 'keep');
  expect(await testAccount(db, who, 'unlock-parts', at(4))).toMatchObject({ ok: true, me: { got: ALL_FOUND, level: MAX_LEVEL, bit: 0 } });
  expect(await testAccount(db, who, 'reset-progression', at(4))).toMatchObject({ ok: true, me: { fresh: true, tutorialDone: false, got: 0, stars: 0, streak: 0, wins: 0 } });
  expect(await db.hGetAll('user:other')).toEqual({ stars: '42', got: '4' });
  expect(await db.get('wave:4')).toBe('keep');
});

it('lets only the admin update a selected player and reconciles their stars and unlocks', async () => {
  const db = fakeDb();
  const admin = { id: 'admin', name: 'sacred_fight' };
  const target = { id: 'target', name: 'test-player' };
  const now = at(4);
  const edit = { stars: 30, wins: 6, streak: 3, parts: 275, duelsWon: 4, duelStreak: 3, duelBest: 4 };
  await db.hSet('user:admin', { stars: '12' });
  expect(await playerProgress(db, target, target, 'save', edit, now)).toMatchObject({ ok: false });
  expect(await playerProgress(db, admin, target, 'save', { ...edit, parts: -1 }, now)).toMatchObject({ ok: false });
  expect(await playerProgress(db, admin, target, 'save', edit, now)).toMatchObject({ ok: true, username: target.name, progress: edit });
  expect(await standing(db, target.id, now)).toMatchObject({ got: 2, bit: 75, streak: 3 });
  expect(await db.zScore('stars', target.id)).toBe(30);
  expect(await playerProgress(db, admin, target, 'reset', null, now)).toMatchObject({ ok: true, progress: { stars: 0, wins: 0, streak: 0, parts: 0, duelsWon: 0, duelStreak: 0, duelBest: 0 } });
  expect(await db.zScore('stars', target.id)).toBeUndefined();
  expect(await db.hGetAll('user:admin')).toEqual({ stars: '12' });
});

/** Redis, in memory. */
function fakeDb(): Store {
  const s = new Map<string, string>();
  const h = new Map<string, Map<string, string>>();
  const z = new Map<string, Map<string, number>>();
  const of = <T>(m: Map<string, Map<string, T>>, k: string) => m.get(k) ?? m.set(k, new Map()).get(k)!;
  return {
    get: async (k) => s.get(k),
    set: async (k, v) => s.set(k, v),
    del: async (...ks) => ks.forEach((k) => { s.delete(k); h.delete(k); z.delete(k); }),
    incrBy: async (k, n) => (s.set(k, String(Number(s.get(k) ?? 0) + n)), Number(s.get(k))),
    expire: async () => {},
    hGet: async (k, f) => of(h, k).get(f),
    hSet: async (k, fs) => (Object.entries(fs).forEach(([f, v]) => of(h, k).set(f, v)), 1),
    hSetNX: async (k, f, v) => (of(h, k).has(f) ? 0 : (of(h, k).set(f, v), 1)),
    hDel: async (k, fs) => (fs.forEach((f) => of(h, k).delete(f)), fs.length),
    hGetAll: async (k) => Object.fromEntries(of(h, k)),
    // (two pages, with a repeat, as a scan can)
    hScan: async (k, cursor) => {
      const all = [...of(h, k)].map(([field, value]) => ({ field, value }));
      return cursor === 0 ? { cursor: 7, fieldValues: all.slice(0, 2) } : { cursor: 0, fieldValues: all.slice(1) };
    },
    zAdd: async (k, ...ms) => (ms.forEach((m) => of(z, k).set(m.member, m.score)), ms.length),
    zRange: async (k, a, b, o) => {
      const l = [...of(z, k)].map(([member, score]) => ({ member, score })).sort((p, q) => p.score - q.score || (p.member < q.member ? -1 : 1));
      if (o?.reverse) l.reverse();
      return l.slice(a, b + 1);
    },
    zScore: async (k, m) => of(z, k).get(m),
    zRank: async (k, m) => {
      const i = [...of(z, k)].sort((p, q) => p[1] - q[1]).findIndex(([x]) => x === m);
      return i < 0 ? undefined : i;
    },
    zCard: async (k) => of(z, k).size,
    zRem: async (k, ms) => (ms.forEach((m) => of(z, k).delete(m)), ms.length),
  };
}

const PICKS: Run['picks'] = [2, 1, 1];
const run = (night: number, build: Contraption, over: Partial<Run> = {}): Run => ({ v: 6, night, variant: 0, level: MAX_LEVEL, picks: PICKS, repaired: [], cleared: [], build, inputs: [], left: 100, ...over });
const NIGHT = 2;
/** A build that holds night 2. */
let good: Contraption;
const bad = (x = 8): Contraption => ({ ...emptyContraption(), house: { x, y: 8 }, parts: [{ id: 1, type: 'saw_blade', x: 5, y: 12, rot: 0 }], nextId: 2 });

beforeAll(() => {
  const d = dayForNight(NIGHT);
  const day = playerDay(d, PICKS, [], []);
  const gen = generateDefence(day, emptyContraption(), d.spawns.zombies.reduce((a, g) => a + g.count, 0), { exact: true, firstWin: true, wired: true });
  let r = gen.next();
  while (!r.done) r = gen.next();
  good = r.value.c;
}, 60_000);

describe('a run', { timeout: 60_000 }, () => {
  it('plays the same every time, and the same as the raid it was taken from', () => {
    const r = cleanRun(run(NIGHT, good))!;
    const a = playRun(r);
    expect(a.outcome).toBe('won');
    expect(playRun(r)).toEqual(a);
    // a raid with spells and a switch, recorded, then played again from the recording
    const raid = new RaidRunner(dayForRun(r), r.build);
    for (let i = 0; i < 4000 && !raid.done; i++) {
      if (raid.sim.tick === 60) raid.sim.commands.push({ kind: 'lightning', x: 6.3, y: 7.1 });
      if (raid.sim.tick === 95) raid.sim.commands.push({ kind: 'freeze', x: 4.5, y: 9.5 }, { kind: 'overcharge', partId: r.build.parts.find((p) => p.type === 'saw_blade')!.id });
      if (raid.sim.tick === 120) raid.sim.activate.push(r.build.parts.find((p) => p.type === 'latch')!.id);
      raid.update(100);
    }
    expect(raid.inputs.length).toBeGreaterThanOrEqual(3);
    const back = cleanRun(JSON.parse(JSON.stringify(run(NIGHT, good, { inputs: raid.inputs }))))!;
    const p = playRun(back);
    expect([p.outcome, p.killed, p.seconds]).toEqual([raid.sim.outcome, raid.sim.stats.killed, raid.sim.tick / 10]);
    // and watched in the game
    const seen = new RaidRunner(dayForRun(back), back.build, undefined, back.inputs);
    for (let i = 0; i < 4000 && !seen.done; i++) seen.update(100);
    expect([seen.sim.outcome, seen.sim.tick, seen.sim.stats.killed]).toEqual([raid.sim.outcome, raid.sim.tick, raid.sim.stats.killed]);
  });

  it("isn't taken if it couldn't have been built", () => {
    expect(cleanRun(run(NIGHT, good))).not.toBeNull();
    const no = (r: unknown) => expect(cleanRun(r)).toBeNull();
    for (const x of [null, 'x', {}, { ...run(NIGHT, good), v: 9 }, { ...run(NIGHT, good), night: 0 }]) no(x);
    no(run(NIGHT, good, { picks: [0, 0] }));
    no(run(NIGHT, { ...good, house: null }));
    // more than the kit holds, more stone than there is, off the lawn, a part that doesn't exist
    no(run(NIGHT, { ...bad(), parts: Array.from({ length: 60 }, (_, i) => ({ id: i + 1, type: 'saw_blade', x: 1 + (i % 14), y: 1 + Math.floor(i / 14), rot: 0 as const })) }));
    no(run(NIGHT, { ...bad(), parts: [{ id: 1, type: 'mortar', x: 5, y: 12, rot: 0, config: { ammo: 150 } }] }));
    no(run(NIGHT, { ...bad(), parts: [{ id: 1, type: 'mortar', x: 5, y: 12, rot: 0, config: { ammo: -5 } }] }));
    no(run(NIGHT, { ...bad(), parts: [{ id: 1, type: 'saw_blade', x: 99, y: 3, rot: 0 }] }));
    no(run(NIGHT, { ...bad(), parts: [{ id: 1, type: 'nuke', x: 5, y: 12, rot: 0 }] }));
    const d = dayForNight(NIGHT);
    no(run(NIGHT, bad(), { inputs: [{ t: 5, do: [{ kind: 'nuke', x: 1, y: 1 } as never] }] }));
    // settings that make no sense are put right, and time left can't be more than there was
    const c = cleanRun(run(NIGHT, { ...bad(), parts: [{ id: 1, type: 'saw_blade', x: 5, y: 12, rot: 0, config: { charge: 99999 } }] }, { left: 9999 }))!;
    expect(c.build.parts[0]!.config).toBeUndefined();
    expect(c.left).toBe(d.buildSeconds);
  });
});

describe('stars and points', () => {
  it('three for beating the veteran, two for a small build, one for holding, none for losing', () => {
    const par = parSize(NIGHT);
    expect(par).toBeGreaterThan(20);
    expect(starsFor(NIGHT, 'won', par - 1)).toBe(3);
    expect(starsFor(NIGHT, 'won', par)).toBe(2);
    expect(starsFor(NIGHT, 'won', twoStarSize(par))).toBe(2);
    expect(starsFor(NIGHT, 'won', twoStarSize(par) + 1)).toBe(1);
    expect(starsFor(NIGHT, 'lost', 1)).toBe(0);
  });
  it('more points for smaller, faster and sooner; none for a loss', () => {
    const s = (size: number, seconds: number, left: number) => scoreFor({ outcome: 'won', size, seconds }, left);
    expect(s(30, 50, 60)).toBeGreaterThan(s(31, 50, 60));
    expect(s(30, 49, 60)).toBeGreaterThan(s(30, 50, 60));
    expect(s(30, 50, 80)).toBeGreaterThan(s(30, 50, 60));
    expect(scoreFor({ outcome: 'lost', size: 5, seconds: 5 }, 240)).toBe(0);
  });
});

describe('a night for everyone', { timeout: 60_000 }, () => {
  const who = (n: string) => ({ id: `t2_${n}`, name: n });
  const send = async (db: Store, n: string, r: Run, stage: 'start' | 'end', over: object = {}, t = at(r.night)) => {
    if (r.level === MAX_LEVEL) await db.hSetNX(`user:t2_${n}`, 'wins', String(MAX_LEVEL)); // (someone with every part)
    return recordRun(db, who(n), { run: r, stage, veteran: false, peeked: false, ...over }, t);
  };
  const play = async (db: Store, n: string, r: Run, over: object = {}, t = at(r.night)) => {
    await send(db, n, { ...r, inputs: [] }, 'start', over, t);
    return send(db, n, r, 'end', over, t);
  };

  it('counts only the first try, and only once', async () => {
    const db = fakeDb();
    expect((await play(db, 'ann', run(NIGHT, bad())))!.first).toBe(true);
    // held the second time: stars and the streak, but the first try stands
    const again = (await play(db, 'ann', run(NIGHT, good)))!;
    expect(again.first).toBe(false);
    expect(again.me).toMatchObject({ streak: 1, tried: true });
    expect(again.me!.tonight).toBeGreaterThan(0);
    const rep = await nightReport(db, NIGHT, true);
    expect(rep).toMatchObject({ held: 0, overrun: 1, best: null });
    expect(rep.deadliest?.n).toBe(1);
    expect((await profile(db, 'ann', at(NIGHT)))?.feats.daysPlayed).toBe(1);
    await testAccount(db, { ...who('ann'), name: 'sacred_fight' }, 'reset-tonight', at(NIGHT));
    await send(db, 'ann', run(NIGHT, bad()), 'start');
    expect((await profile(db, 'ann', at(NIGHT)))?.feats.daysPlayed).toBe(1);
  });

  it('a raid left half way still counts, as it would have gone', async () => {
    const db = fakeDb();
    await send(db, 'bob', run(NIGHT, bad()), 'start');
    await play(db, 'bob', run(NIGHT, good));
    expect(await nightReport(db, NIGHT, false)).toMatchObject({ held: 0, overrun: 1, best: null });
  });

  it("the veteran's build keeps the streak, counts for nothing else, and spends the first try", async () => {
    const db = fakeDb();
    const r = (await play(db, 'cat', run(NIGHT, good), { veteran: true }))!;
    expect(r.first).toBe(false);
    expect(r.me).toMatchObject({ streak: 1, tonight: 0, tried: true });
    await play(db, 'cat', run(NIGHT, good));
    // (and one who's only looked at it)
    await play(db, 'dan', run(NIGHT, good), { peeked: true });
    expect(await nightReport(db, NIGHT, false)).toMatchObject({ held: 0, overrun: 0, best: null });
  });

  it('a claim is played again: what really happens is what counts', async () => {
    const db = fakeDb();
    const r = (await send(db, 'eve', { ...run(NIGHT, bad()), outcome: 'won', killed: 999 } as Run, 'end'))!;
    expect(r.me!.tonight).toBe(0);
    expect((await nightReport(db, NIGHT, false)).held).toBe(0);
    // another night's, a nonsense one
    expect(await send(db, 'eve', run(NIGHT + 3, bad()), 'end', {}, at(NIGHT))).toBeNull();
    expect(await recordRun(db, who('eve'), { run: 'x', stage: 'end' }, at(NIGHT))).toBeNull();
    // a raid begun just before midnight
    expect(await send(db, 'fay', run(NIGHT, bad()), 'end', {}, at(NIGHT + 1, 0) + 60_000)).not.toBeNull();
    expect(await send(db, 'fay', run(NIGHT, bad()), 'end', {}, at(NIGHT + 1, 2))).toBeNull();
  });

  it('adds everyone up, and the Build of the Day is the best first try', async () => {
    const db = fakeDb();
    for (const n of ['a', 'b', 'c', 'd']) await play(db, n, run(NIGHT, bad(n === 'd' ? 9 : 8)));
    await play(db, 'slow', run(NIGHT, good, { left: 5 }));
    await play(db, 'quick', run(NIGHT, good, { left: 180 }));
    for (let i = 0; i < 8; i++) await play(db, `more${i}`, run(NIGHT, good, { left: 20 + i }));
    const rep = await nightReport(db, NIGHT, true);
    expect(rep).toMatchObject({ held: 10, overrun: 4 });
    expect(rep.best).toMatchObject({ by: 'quick', size: good.parts.length + good.wires.length + good.walls.length });
    expect(rep.killed).toBeGreaterThan(0);
    // (asked again, it's the same: the same saved build)
    expect(await nightReport(db, NIGHT, true)).toEqual(rep);
    const s = (await getRun(db, rep.best!.runId))!;
    expect(s.by).toBe('quick');
    expect(playRun(s.run).outcome).toBe('won');
    expect(reportTitle(rep)).toMatch(/^Night 2, .+: 10 held, 4 overrun\. Deadliest zombie: the /);
    expect(reportText({ ...rep, held: 1234567 })).toContain('1,234,567 held');
    expect(bestTitle(rep)).toContain('u/quick held with');
    // and it's there to watch the next night
    expect((await watchList(db, NIGHT + 1))[0]).toMatchObject({ by: 'quick', best: true, outcome: 'won' });
  });

  it('keeps a streak over nights held, and ends it on a missed one', async () => {
    const db = fakeDb();
    const builds: Record<number, Contraption> = { [NIGHT]: good };
    const n2 = (await play(db, 'gus', run(NIGHT, builds[NIGHT]!)))!.me!;
    expect(n2.streak).toBe(1);
    expect((await standing(db, 't2_gus', at(NIGHT + 1))).streak).toBe(1); // still good till tomorrow's over
    expect((await standing(db, 't2_gus', at(NIGHT + 2))).streak).toBe(0);
    // the same night again, when the calendar's come round (the same build holds it): a new streak, more stars
    const later = (await play(db, 'gus', run(NIGHT + SEEDS.length, good)))!.me!;
    expect(later.streak).toBe(1);
    expect(later.stars).toBe(n2.stars * 2);
  });

  it('only nights really won can be shared, and only winners can watch them', async () => {
    const db = fakeDb();
    const now = at(NIGHT);
    // (whatever anyone says, it's played again: a loss isn't shared)
    expect(await shareRun(db, who('liar'), cleanRun(run(NIGHT, bad()))!, now)).toBeNull();
    const s = (await shareRun(db, who('hal'), cleanRun(run(NIGHT, good))!, now))!;
    expect(await maySee(db, 't2_ivy', NIGHT, now)).toBe(false);
    expect(await maySee(db, null, NIGHT, now)).toBe(false);
    expect((await play(db, 'ivy', run(NIGHT, bad())))!.me!.won).toBe(false);
    expect(await maySee(db, 't2_ivy', NIGHT, now)).toBe(false);
    expect((await play(db, 'ivy', run(NIGHT, good)))!.me!.won).toBe(true);
    expect(await maySee(db, 't2_ivy', NIGHT, now)).toBe(true);
    expect(await maySee(db, null, NIGHT, at(NIGHT + 1))).toBe(true);
    expect(await watchList(db, NIGHT)).toMatchObject([{ id: s.id, by: 'hal', outcome: 'won' }]);
    await unshareRun(db, s);
    expect(await watchList(db, NIGHT)).toEqual([]);
    expect(await getRun(db, 'first:2')).toBeNull();
  });

  it('the leaderboard takes a first win, not a veteran one, and not a later better one', async () => {
    const db = fakeDb();
    await play(db, 'ann', run(NIGHT, bad()));
    expect((await board(db, 't2_ann', at(NIGHT))).mine.tonight).toBeNull();
    await play(db, 'ann', run(NIGHT, good, { left: 10 }));
    await play(db, 'ann', run(NIGHT, good, { left: 200 }));
    await play(db, 'bob', run(NIGHT, good, { left: 100 }));
    await play(db, 'cat', run(NIGHT, good, { left: 240 }), { veteran: true });
    await play(db, 'cat', run(NIGHT, good, { left: 240 }));
    const b = await board(db, 't2_ann', at(NIGHT));
    expect(b.tonight.map((r) => r.by)).toEqual(['bob', 'ann']);
    expect(b.mine.tonight).toMatchObject({ rank: 2, of: 2 });
    expect(b.tonight[1]!.me).toBe(true);
    expect(b.stars.map((r) => r.by).sort()).toEqual(['ann', 'bob', 'cat']);
    expect((await board(db, null, at(NIGHT))).mine.tonight).toBeNull();
  });

  it('a build is beaten by winning its night with its kit and fewer pieces', async () => {
    const db = fakeDb();
    const now = at(NIGHT);
    // (one with a wall that does nothing, so there's room to beat it)
    let fat: Contraption = good;
    const spare = Object.entries(remaining(dayForRun(run(NIGHT, good)), good).parts).find(([, n]) => n > 0)![0];
    for (let y = 1; y < 15 && fat === good; y++) for (let x = 1; x < 15 && fat === good; x++) if (!good.parts.concat(good.wires as never, good.walls as never).some((p) => Math.abs(p.x - x) < 3 && Math.abs(p.y - y) < 3)) fat = { ...good, parts: [...good.parts, { id: good.nextId, type: spare, x, y, rot: 0 }], nextId: good.nextId + 1 };
    expect(cleanRun(run(NIGHT, fat))).not.toBeNull();
    const s = (await shareRun(db, who('hal'), cleanRun(run(NIGHT, fat))!, now))!;
    expect(s).not.toBeNull();
    // (made bigger, so the good one's a tenth smaller: it's the same build improved)
    await db.set(`run:${s.id}`, JSON.stringify({ ...s, result: { ...s.result, size: s.result.size + 12 } }));
    const tryIt = (n: string, r: unknown, stage = 'end') => beatRun(db, who(n), { id: s.id, run: r, stage }, now);
    expect(challengeLine(await beaten(db, s.id))).toBe('Nobody has dared to try yet');
    expect(await tryIt('ivy', run(NIGHT, good))).toBeNull(); // not won tonight yet: can't have seen it
    await play(db, 'ivy', run(NIGHT, good));
    // kay gives up half way through a losing first try, then beats it: it's the first that counts
    await play(db, 'kay', run(NIGHT, good));
    expect(await tryIt('kay', run(NIGHT, bad()), 'start')).toMatchObject({ beaten: false, first: true, stats: { tries: 1, n: 0, mine: 'lost' } });
    expect(undefeated(await beaten(db, s.id))).toBe(true);
    expect(await tryIt('kay', run(NIGHT, good))).toMatchObject({ beaten: true, first: false, stats: { tries: 1, n: 0, mine: 'lost' } });
    await tryIt('ivy', run(NIGHT, good), 'start');
    expect(await tryIt('ivy', run(NIGHT, good))).toMatchObject({ beaten: true, first: true, stats: { tries: 2, n: 1, mine: 'won', best: { by: 'ivy' } } });
    expect(await tryIt('ivy', run(NIGHT, bad()))).toMatchObject({ beaten: false, first: false, stats: { tries: 2, n: 1, mine: 'won' } });
    expect(await tryIt('ivy', run(NIGHT, good, { level: 0 }))).toBeNull();
    expect(await tryIt('ivy', run(NIGHT, good, { picks: [1, 1, 0] }))).toBeNull();
    await play(db, 'hal', run(NIGHT, good));
    expect((await tryIt('hal', run(NIGHT, good)))!.beaten).toBe(false); // their own
    expect(await beaten(db, s.id)).toMatchObject({ tries: 2, n: 1, best: { by: 'ivy' } }); // (not hal's own)
    expect((await watchList(db, NIGHT, true, 't2_kay'))[0]!.beaten).toMatchObject({ n: 1, mine: 'lost' });
  });

  it("the week's boss: a part each for every night held, the raid on Sunday, and what it leaves", async () => {
    const db = fakeDb();
    const now = at(NIGHT);
    const put = (n: string, x: number, y: number, type = 'saw_blade', t = now) => giveBoss(db, who(n), { x, y, type }, t);
    expect((await put('ann', 5, 5)).ok).toBe(false); // (not held tonight)
    for (const n of ['ann', 'bob']) await play(db, n, run(NIGHT, good));
    expect((await put('ann', 8, 8)).ok).toBe(false); // (the house)
    expect((await put('ann', 5, 5, 'nuke')).ok).toBe(false);
    const r = await put('ann', 5, 5);
    expect(r).toMatchObject({ ok: true, boss: { week: 1, given: true, mine: 1, players: 1, parts: [{ x: 5, y: 5, type: 'saw_blade', n: 1, by: 'ann' }] } });
    expect((await put('ann', 6, 6)).ok).toBe(false); // (one a night)
    // (on a tile that's taken, whatever's put in boosts what's there)
    expect((await put('bob', 5, 5, 'wall')).boss!.parts).toMatchObject([{ type: 'saw_blade', n: 2, by: 'ann' }]);
    expect((await boss(db, who('bob'), now)).raid).toBeNull();
    expect(await claimTestBoss(db, who('bob'), 1, now)).toBe(false);
    const admin = who('sacred_fight');
    expect(await claimTestBoss(db, admin, 2, now)).toBe(false);
    const field = (await boss(db, admin, now)).parts;
    expect(await claimTestBoss(db, admin, 1, now)).toBe(bossOutcome(1, field) === 'won');
    expect((await boss(db, admin, now)).raid).toBeNull();
    // Sunday: it's closed, and it's come
    const sunday = at(7);
    expect((await put('bob', 4, 4, 'wall', sunday)).ok).toBe(false);
    const raid = (await boss(db, who('bob'), sunday)).raid!;
    expect(raid).toMatchObject({ week: 1, mine: 1, claimed: false, outcome: bossOutcome(1, raid.parts) });
    expect(await claimBoss(db, who('bob'), sunday)).toBe(raid.outcome === 'won');
    // (beaten: those who helped get what it leaves, and nobody else does)
    await db.set('boss:1:out', 'won');
    expect(await claimBoss(db, who('cat'), at(8))).toBe(false);
    expect(await claimBoss(db, who('bob'), at(8))).toBe(true);
    expect((await boss(db, who('bob'), at(8))).raid!.claimed).toBe(true);
    const p = (await profile(db, 'BOB', at(8)))!;
    expect(p).toMatchObject({ name: 'bob', skin: 'boss1', feats: { wins: 6, furthest: NIGHT, bosses: [1] } });
    expect(badgesOf(p.feats)).toEqual(expect.arrayContaining(['first', 'boss']));
    expect(await profile(db, 'nobody', at(8))).toBeNull();
  });

  describe('challenges between players', () => {
    const now = at(NIGHT);
    const held = async (...names: string[]) => {
      const db = fakeDb();
      for (const n of names) await play(db, n, run(NIGHT, good));
      return db;
    };
    /** Sends one, and gives its id. */
    const dare = async (db: Store, a: string, b: string) => {
      expect(await sendDuel(db, who(a), b, now)).toEqual({ ok: true });
      return (await duels(db, who(b), now)).open.find((d) => d.by === a)!.id;
    };
    const end = (db: Store, n: string, id: string, beat: boolean, first = true) => tryDuel(db, who(n), id, 'end', { beaten: beat, first }, now);

    it('only between two who have held tonight, once each way', async () => {
      const db = await held('ann', 'bob');
      await play(db, 'cat', run(NIGHT, bad()));
      expect((await sendDuel(db, who('ann'), 'cat', now)).ok).toBe(false);
      expect((await sendDuel(db, who('cat'), 'ann', now)).ok).toBe(false);
      expect((await sendDuel(db, who('ann'), 'ann', now)).ok).toBe(false);
      expect((await sendDuel(db, who('ann'), 'nobody', now)).ok).toBe(false);
      await dare(db, 'ann', 'BOB'.toLowerCase());
      expect((await sendDuel(db, who('ann'), 'bob', now)).ok).toBe(false);
      await dare(db, 'bob', 'ann');
    });

    it('the first try settles it, for both records', async () => {
      const db = await held('ann', 'bob', 'cat');
      const id = await dare(db, 'ann', 'bob');
      expect(await end(db, 'cat', id, true)).toBeNull(); // (not sent to them)
      expect(await end(db, 'bob', id, true, false)).toBeNull(); // (not a first try)
      expect(await end(db, 'bob', id, true)).toEqual({ won: true, streak: 1 });
      expect(await end(db, 'bob', id, false)).toBeNull();
      expect(await duels(db, who('bob'), now)).toMatchObject({ open: [], won: 1, lost: 0, streak: 1 });
      const ann = await duels(db, who('ann'), now);
      expect(ann).toMatchObject({ won: 0, lost: 1, streak: 0, news: [{ id, who: 'bob', won: false }] });
      await seenDuels(db, who('ann'), [id]);
      expect((await duels(db, who('ann'), now)).news).toEqual([]);
      // the next one's beaten off: bob's streak ends, cat's begins
      expect(await end(db, 'bob', await dare(db, 'cat', 'bob'), false)).toEqual({ won: false, streak: 0 });
      expect(await duels(db, who('cat'), now)).toMatchObject({ won: 1, streak: 1, news: [{ who: 'bob', won: true, streak: 1 }] });
    });

    it('not now is remembered, by the one it was sent to, and it can still be taken up', async () => {
      const db = await held('ann', 'bob');
      const id = await dare(db, 'ann', 'bob');
      await laterDuel(db, who('ann'), id, now);
      expect((await duels(db, who('bob'), now)).open[0]!.later).toBeUndefined();
      await laterDuel(db, who('bob'), id, now);
      expect((await duels(db, who('bob'), now)).open).toMatchObject([{ id, later: true }]);
      expect(await end(db, 'bob', id, true)).toEqual({ won: true, streak: 1 });
    });

    it('one begun and left is lost', async () => {
      const db = await held('ann', 'bob');
      const id = await dare(db, 'ann', 'bob');
      await tryDuel(db, who('bob'), id, 'start', { beaten: false, first: true }, now);
      expect(await duels(db, who('bob'), now)).toMatchObject({ open: [], lost: 0 });
      const later = now + 30 * 60_000;
      expect(await duels(db, who('ann'), later)).toMatchObject({ won: 1, streak: 1 });
      expect(await duels(db, who('bob'), later)).toMatchObject({ lost: 1 });
    });

    it('the street: who held, who has challenged you, and anyone by name', async () => {
      const db = await held('ann', 'bob');
      await play(db, 'cat', run(NIGHT, bad()));
      const id = await dare(db, 'ann', 'bob');
      const all = await street(db, who('bob'), '', now);
      expect(all.rows.find((r) => r.name === 'ann')).toMatchObject({ held: true });
      expect(all.rows.find((r) => r.name === 'cat')).toMatchObject({ held: false });
      expect(all.rows.some((r) => r.name === 'bob')).toBe(false);
      expect((await street(db, who('ann'), 'u/BO', now)).rows).toMatchObject([{ name: 'bob', sent: 'open' }]);
      expect((await street(db, who('ann'), 'zzz', now)).rows).toEqual([]);
      await end(db, 'bob', id, false);
      expect((await street(db, who('ann'), 'bob', now)).rows).toMatchObject([{ sent: 'won' }]);
    });
  });

  it('improving a build takes a tenth off it, an empty field one piece', () => {
    expect([targetOf(31, true), targetOf(31, false), targetOf(54, true), targetOf(3, true)]).toEqual([27, 30, 48, 2]);
    expect(isImproved({ ...good, parts: good.parts.slice(1) }, good)).toBe(true);
    expect(isImproved(bad(), good)).toBe(false);
  });

  it('says how a challenge stands', () => {
    const b = (tries: number, n: number) => challengeLine({ tries, n, best: null });
    expect([b(1, 0), b(8, 0), b(8, 2), b(40, 12), b(3, 3)]).toEqual(['1 tried and lost', 'All 8 who tried lost', '75% lost', '12 players have beaten it', '3 players have beaten it']);
    expect([undefeated({ tries: 0, n: 0, best: null }), undefeated({ tries: 5, n: 0, best: null })]).toEqual([false, true]);
  });

  it('a win is kept, the best of them, to come back to that night', async () => {
    const db = fakeDb();
    expect(await winOf(db, 't2_ann', at(NIGHT))).toBeNull();
    await play(db, 'ann', run(NIGHT, bad()));
    expect(await winOf(db, 't2_ann', at(NIGHT))).toBeNull();
    await play(db, 'ann', run(NIGHT, good, { left: 90 }));
    await play(db, 'ann', run(NIGHT, good, { left: 5 }));
    expect((await winOf(db, 't2_ann', at(NIGHT)))!.left).toBe(90);
    expect(await winOf(db, 't2_ann', at(NIGHT + 1))).toBeNull();
  });

  it('a streak that is lost is told of once', async () => {
    const db = fakeDb();
    await db.hSet('user:t2_ann', { streak: '6', last: '4' });
    expect(await standing(db, 't2_ann', at(5))).toMatchObject({ streak: 6, lost: 0 });
    expect(await standing(db, 't2_ann', at(6))).toMatchObject({ streak: 0, lost: 6 });
    await mourned(db, 't2_ann');
    expect(await standing(db, 't2_ann', at(7))).toMatchObject({ streak: 0, lost: 0 });
  });

  it('a chest for each night won holds a piece of one part, bigger for a better night', async () => {
    // (a level comes with its first part; its second is offered once it's found)
    expect([0, 1, 2, 3, 10].map(levelFor)).toEqual([0, 1, 1, 2, MAX_LEVEL]);
    const d = dayForNight(NIGHT).draft!;
    for (let l = 1; l <= MAX_LEVEL; l++)
      for (const { deal } of waysAt(l)) {
        const rounds = draftAt({ ...d, deal }, l, [0, 0, 0], l * 2 - 1).rounds;
        for (const offers of rounds) {
          expect(offers.length).toBeGreaterThan(0);
          for (const o of offers) for (const t of Object.keys(o.parts ?? {})) expect(lockedFrom(l * 2 - 1).has(t)).toBe(false);
        }
      }
    // A win's chest, on the server
    const db = fakeDb();
    const me = (await play(db, 'ann', run(NIGHT, good, { level: 0, picks: [0, 0, 0] })))!.me!;
    expect(me.got).toBe(0);
    expect(me.bit).toBe(70);
    expect(me.seen).toBe(0);
  });

  it('a crate for each night won, and no raid with more than that, or an easier night than theirs', async () => {
    const db = fakeDb();
    const lose = run(NIGHT, bad(), { level: 0, picks: [0, 0, 0] });
    expect(await send(db, 'new', { ...lose, level: 1 }, 'end')).toBeNull();
    expect((await play(db, 'new', lose))!.me).toMatchObject({ level: 0, wins: 0 });
    expect(await standing(db, 't2_new', at(NIGHT + 1))).toMatchObject({ level: 0, got: 0, bit: 0, seen: 0 }); // (played isn't won)
    // (one who won two nights when a night was a whole crate keeps both crates' parts)
    await db.hSet('user:t2_new', { wins: '2' });
    expect(await standing(db, 't2_new', at(NIGHT + 1))).toMatchObject({ level: 2, got: 4, bit: 0 });
    expect((await openCrates(db, 't2_new', 999, at(NIGHT + 1))).seen).toBe(400);
    const next = (level: number) => send(db, 'new', { ...lose, night: NIGHT + 1, level }, 'end');
    expect(await next(1)).toBeNull();
    expect(await next(3)).toBeNull();
    expect((await next(2))!.me!.level).toBe(2);
    // (won tonight as they were, a level down: still theirs to play)
    await db.hSet('user:t2_new', { [`w${NIGHT + 1}`]: '1' });
    expect(await next(1)).not.toBeNull();
    // the wave, the stars and the points go by it
    const n = (l: number) => dayForRun(run(NIGHT, good, { level: l })).spawns.zombies.reduce((a, z) => a + z.count, 0);
    for (let l = 1; l <= MAX_LEVEL; l++) expect(n(l)).toBeGreaterThan(n(l - 1));
    expect(n(0)).toBeLessThanOrEqual(n(MAX_LEVEL) / 2);
    expect(parSize(NIGHT, 0)).toBeLessThan(parSize(NIGHT));
    expect(scoreFor({ outcome: 'won', size: 30, seconds: 40 }, 60, 0)).toBeLessThan(scoreFor({ outcome: 'won', size: 30, seconds: 40 }, 60));
    // only what they've got is offered, and every part comes in the end
    const d = dayForNight(NIGHT).draft!;
    for (let l = 0; l <= MAX_LEVEL; l++)
      for (const { deal, picks, way } of waysAt(l)) {
        const rounds = draftAt({ ...d, deal }, l, picks).rounds;
        expect(rounds).toHaveLength(3);
        for (const offers of rounds) {
          expect(new Set(offers.map((o) => JSON.stringify(o))).size).toBe(offers.length);
          for (const o of offers) for (const t of Object.keys(o.parts ?? {})) expect(lockedAt(l).has(t)).toBe(false);
        }
        // (and how much of it has been evened out)
        expect(AMOUNTS[way], way).toBeGreaterThan(0);
      }
  });

  it('a lost night is put by how near it was', () => {
    const st = createSim(dayForRun(run(NIGHT, bad())), bad());
    while (st.outcome === 'running') step(st);
    const n = nearMiss(st);
    expect(n.pct).toBeGreaterThanOrEqual(0);
    expect(n.pct).toBeLessThan(100);
    st.scheduleIdx = st.schedule.length;
    st.zombies = st.zombies.filter((z) => !z.dead).slice(0, 1);
    st.stats.killed = 20;
    expect(nearMiss(st)).toMatchObject({ big: '1 zombie', small: 'from holding the night' });
  });

  it('winners vote for who leads tomorrow, and the most votes it is, settled once', async () => {
    const db = fakeDb();
    const now = at(NIGHT);
    expect(await castVote(db, who('ann'), 1, now)).toBeNull(); // not won tonight
    for (const n of ['ann', 'bob', 'cat']) await play(db, n, run(NIGHT, good));
    await castVote(db, who('ann'), 0, now);
    await castVote(db, who('bob'), 2, now);
    expect(await castVote(db, who('cat'), 7, now)).toBeNull();
    expect(await castVote(db, who('cat'), 2, now)).toMatchObject({ night: NIGHT + 1, counts: [1, 0, 2], mine: 2, leads: leadsFor(NIGHT + 1) });
    expect(await castVote(db, who('ann'), 1, now)).toMatchObject({ counts: [1, 0, 2], mine: 0 }); // once, and that's it
    await loadVariants(db, at(NIGHT + 1, 0));
    expect(variantOf(NIGHT + 1)).toBe(2);
    await db.hSet(`vote:${NIGHT + 1}`, { late: '0', later: '0', latest: '0' });
    await loadVariants(db, at(NIGHT + 1, 5));
    expect(variantOf(NIGHT + 1)).toBe(2);
    expect(variantOf(NIGHT)).toBe(0); // nobody voted
    // a run has to be of the wave it was
    expect(cleanRun(run(NIGHT + 1, bad(), { variant: 0 }))).toBeNull();
    expect(cleanRun(run(NIGHT + 1, bad(), { variant: 2 }))).not.toBeNull();
    setVariant(NIGHT + 1, 0);
  });

  it('posts the night that is ending at 11:59 pm, and the same one if it tries again', () => {
    const end = at(NIGHT + 1, 0);
    expect(nightEnding(end - 60_000)).toBe(NIGHT);
    expect(nightEnding(end - 1)).toBe(NIGHT);
    expect(nightEnding(end + 5 * 60_000)).toBe(NIGHT);
    expect(nightEnding(end + 15 * 60_000)).toBe(NIGHT);
  });

  it('each midnight post is made once, unless it failed', async () => {
    const db = fakeDb();
    expect(await takeOnce(db, '2:report')).toBe(true);
    expect(await takeOnce(db, '2:report')).toBe(false);
    await giveBack(db, '2:report');
    expect(await takeOnce(db, '2:report')).toBe(true);
  });
});

describe('a first night', { timeout: 60_000 }, () => {
  it.each(WEEK.map((d, i) => [d.mutationName, i + 1] as const))('%s has a starter circuit that works, with the first kit', (_, n) => {
    const day = dayForRun(run(n, good));
    const s = starter(day)!;
    expect(s).not.toBeNull();
    expect(validate(day, s.build)).toEqual([]);
    // switched off, they get in: the lever's what does it
    const st = createSim(day, s.build, { schedule: s.schedule });
    while (st.outcome === 'running') step(st);
    expect(st.outcome).toBe('lost');
    // flipped when they reach it, it holds
    const on = createSim(day, s.build, { schedule: s.schedule });
    while (on.outcome === 'running') {
      if (on.zombies.some((z) => Math.hypot(z.x - s.saw.x - 0.5, z.y - s.saw.y - 0.5) < 2.4) && !on.parts.find((p) => p.id === s.lever.id)!.s.on) on.activate.push(s.lever.id);
      step(on);
    }
    expect(on.outcome).toBe('won');
    expect(on.stats.killed).toBe(3);
  });
});

describe('what went wrong', { timeout: 60_000 }, () => {
  const why = (c: Contraption) => {
    const day = dayForRun(run(NIGHT, c));
    const st = createSim(day, c);
    const w = new LossWatch(day, c);
    while (st.outcome === 'running') w.note(step(st), st);
    expect(st.outcome).toBe('lost');
    expect(snapshot(st)).toBeTruthy();
    return w.wrong(st);
  };
  it('is something to show: what it was, and the way the one that got in came', () => {
    expect(why({ ...emptyContraption(), house: { x: 8, y: 8 } })).toMatchObject({ kind: 'bare', traps: [] });
    expect(why(bad())).toMatchObject({ kind: 'power', traps: [{ x: 5, y: 12 }] });
    const far: Contraption = { ...bad(), parts: [{ id: 1, type: 'saw_blade', x: 1, y: 14, rot: 0 }, { id: 2, type: 'latch', x: 1, y: 13, rot: 0, config: { on: 1 } }], nextId: 3 };
    const w = why(far);
    expect(['missed', 'worn', 'past']).toContain(w.kind);
    expect(w.path.length).toBeGreaterThan(20);
    const end = w.path[w.path.length - 1]!;
    expect(Math.hypot(end.x - 8.5, end.y - 8.5)).toBeLessThan(1.2);
    for (let i = 1; i < w.path.length; i++) expect(w.path[i]!.t).toBeGreaterThan(w.path[i - 1]!.t - 1);
    // (and in order, all that broke on the way)
    for (let i = 1; i < w.marks.length; i++) expect(w.marks[i]!.t).toBeGreaterThanOrEqual(w.marks[i - 1]!.t);
    // (the traps that got it, each on a trap's tile, with what they took)
    if (w.kind !== 'missed') expect(w.hits.length).toBeGreaterThan(0);
    for (const h of w.hits) {
      expect(far.parts.some((p) => p.x === h.x && p.y === h.y)).toBe(true);
      expect(h.n).toBeGreaterThan(0);
    }
  });
});

it('edits individual blueprints and badge overrides, and shows tutorial-only completion', async () => {
  const db = fakeDb(), admin = { id: 'admin', name: 'sacred_fight' }, target = { id: 'other', name: 'tester' }, now = at(4);
  await completeTutorial(db, target.id);
  const loaded = await playerProgress(db, admin, target, 'load', null, now);
  expect(loaded).toMatchObject({ ok: true, progress: { tutorialDone: true, tonightWon: false, wins: 0 } });
  if (!loaded.ok) throw new Error(loaded.reason);
  const saved = await playerProgress(db, admin, target, 'save', {
    ...loaded.progress, tonightWon: true, partProgress: { mortar: 100, battery: 59 }, badges: { boss: true, first: false },
  }, now);
  expect(saved).toMatchObject({ ok: true, progress: { partProgress: { mortar: 100, battery: 59, pressure_plate: 0 }, parts: 159, tonightWon: true, tutorialDone: true } });
  expect(await standing(db, target.id, now)).toMatchObject({ adminRevision: String(now), won: true, got: 1, seen: 159 });
  const draft = draftAt(dayForNight(NIGHT).draft!, 1, [], 1, ['mortar']);
  expect(draft.rounds[1]?.some(offer => offer.type === 'mortar')).toBe(true);
  expect(draft.rounds[0]?.map(offer => offer.type)).toEqual(['latch']);
  expect(await profile(db, target.name, now)).toMatchObject({ feats: { badgeOverrides: { boss: true, first: false } } });
  expect(await playerProgress(db, admin, target, 'save', { ...loaded.progress, partProgress: { mortar: 101 } }, now)).toMatchObject({ ok: false });
});

it('starts with four minutes, floors at two, and gives truthful per-part chest gains', () => {
  expect([0, 3, 8, 30].map(dailyBuildTime)).toEqual([240, 195, 120, 120]);
  const first = rewardFor({ got: 0, bit: 0 }, 0, 1);
  expect(first.reward).toEqual({ type: 'pressure_plate', from: 0, to: 70, first: true });
  const second = rewardFor(first, 1, 3);
  expect(second.reward).toMatchObject({ type: 'spike_floor', from: 0, to: 50 });
  expect(rewardFor(second, 2, 3).parts).toMatchObject({ pressure_plate: 100, spike_floor: 50 });
  expect(rewardFor(first, 9, 3).reward).toMatchObject({ from: 70, to: 80 });
});

it('allows a ranked rerun by the authenticated admin only', async () => {
  const now = at(NIGHT);
  const db = fakeDb();
  const admin = { id: 'test-admin', name: 'sacred_fight' };
  const other = { id: 'test-player', name: 'ordinary-user' };
  for (const who of [admin, other]) {
    await db.hSet(`user:${who.id}`, { got: String(ALL_FOUND), wins: '12' });
    await recordRun(db, who, { run: run(NIGHT, good, { left: 20 }), stage: 'end' }, now);
  }
  const key = `board:${NIGHT}`;
  const starting = (await db.zScore(key, admin.id))!;
  for (const who of [admin, other]) {
    await recordRun(db, who, { run: run(NIGHT, good, { left: 110 }), stage: 'end', rankedRerun: true }, now);
  }
  expect(await db.zScore(key, admin.id)).toBeGreaterThan(starting);
  expect(await db.zScore(key, other.id)).toBe(starting);
  expect(await standing(db, admin.id, now)).toMatchObject({ wins: 13 });
});

it('caps stars at one when the defense would lose without its abilities', () => {
  const runWithHelp = run(1, bad(), { v: RUN_VERSION, inputs: [{ t: 50, do: [{ kind: 'lightning', x: 8, y: 8 }] }] });
  expect(playRun({ ...runWithHelp, inputs: [] }).outcome).toBe('lost');
  const won = { outcome: 'won' as const, size: 0 };
  expect(starsForRun(runWithHelp, won)).toBe(1);
  expect(starsForRun({ ...runWithHelp, v: 7 }, won)).toBe(3);
});

it('lets the admin skip the tutorial without marking it completed', async () => {
  const db = fakeDb(), admin = { id: 'admin', name: 'sacred_fight' };
  expect(await testAccount(db, admin, 'skip-tutorial', at(4))).toMatchObject({
    ok: true, me: { fresh: true, tutorialDone: false, tutorialSkipped: true, tutorialPending: false },
  });
  expect(await testAccount(db, admin, 'reset-tutorial', at(4))).toMatchObject({
    ok: true, me: { tutorialSkipped: false, tutorialPending: true },
  });
  await completeTutorial(db, admin.id);
  expect(await testAccount(db, admin, 'skip-tutorial', at(4))).toMatchObject({
    ok: true, me: { tutorialDone: true, tutorialSkipped: false },
  });
});

it('lets only the admin place, level and remove weekly boss parts', async () => {
  const db = fakeDb(), admin = { id: 'admin', name: 'sacred_fight' }, other = { id: 'other', name: 'ordinary' }, now = at(4);
  const edit = { week: 1, x: 4, y: 5, before: null, part: { type: 'mortar', n: 3 } };
  expect(await editBoss(db, other, edit, now)).toMatchObject({ ok: false });
  expect(await editBoss(db, admin, { ...edit, week: 2 }, now)).toMatchObject({ ok: false });
  expect(await editBoss(db, admin, edit, now)).toMatchObject({ ok: true, boss: { parts: [{ x: 4, y: 5, type: 'mortar', n: 3 }], players: 0 } });
  expect(await editBoss(db, admin, edit, now)).toMatchObject({ ok: false });
  const change = { ...edit, before: edit.part };
  expect(await editBoss(db, admin, { ...change, part: { type: 'wall', n: 3 } }, now)).toMatchObject({ ok: false });
  expect(await editBoss(db, admin, { ...change, part: { type: 'mortar', n: 7 } }, now)).toMatchObject({ ok: true, boss: { parts: [{ n: 7 }] } });
  expect(await editBoss(db, admin, { ...edit, before: { type: 'mortar', n: 7 }, part: null }, now)).toMatchObject({ ok: true, boss: { parts: [] } });
});

it('opens the scheduled boss exactly at the deadline, even with an empty field', async () => {
  const db = fakeDb();
  const admin = { id: 'admin', name: 'sacred_fight' };
  const player = { id: 'ordinary', name: 'ordinary' };
  const deadline = at(7, 0);
  expect(await boss(db, player, deadline - 1)).toMatchObject({ raidNight: 7, raid: null });
  expect(await boss(db, player, deadline)).toMatchObject({
    night: 7, raid: { week: 1, parts: [], mine: 0, outcome: 'lost' },
  });
  const tile = { week: 1, x: 4, y: 5, before: null, part: { type: 'mortar', n: 1 } };
  expect(await editBoss(db, admin, tile, deadline)).toMatchObject({ ok: false });
  expect(await boss(db, player, at(8, 0))).toMatchObject({ week: 2, raid: { week: 1, parts: [] } });
});

it('tracks weekly boss page views and lets the admin reset the current week', async () => {
  const db = fakeDb(), admin = { id: 'admin', name: 'sacred_fight' }, other = { id: 'other', name: 'ordinary' }, now = at(4);
  expect(await markBossSeen(db, other.id, now, 2)).toBe(false);
  expect(await markBossSeen(db, other.id, now, 1)).toBe(true);
  const loaded = await playerProgress(db, admin, other, 'load', null, now);
  expect(loaded).toMatchObject({ ok: true, progress: { bossSeen: true } });
  if (!loaded.ok) throw Error(loaded.reason);
  expect(await playerProgress(db, admin, other, 'save', { ...loaded.progress, bossSeen: false }, now)).toMatchObject({ ok: true, progress: { bossSeen: false } });
  expect(await boss(db, other, now)).toMatchObject({ seen: false });
  expect((await boss(db, other, at(8))).seen).toBeUndefined();
});

it('archives a forced weekly raid, clears the new field, and restarts its timer with the same boss', async () => {
  const db = fakeDb(), admin = { id: 'admin', name: 'sacred_fight' }, other = { id: 'other', name: 'ordinary' }, now = at(5);
  const tile = { week: 1, x: 4, y: 5, before: null, part: { type: 'mortar', n: 3 } };
  await editBoss(db, admin, tile, now);
  expect(await startBoss(db, other, 1, now)).toBeNull();
  const first = await startBoss(db, admin, 1, now);
  expect(first).toMatchObject({ week: 1, name: 'The Colossus', parts: [{ x: 4, y: 5, n: 3 }] });
  expect(await boss(db, other, now)).toMatchObject({ week: 2, name: 'The Colossus', raidNight: 12, parts: [], players: 0, raid: { week: 1 } });
  expect(await startBoss(db, admin, 1, now)).toEqual(first);
  expect(await editBoss(db, admin, tile, now)).toMatchObject({ ok: false });
  expect(await editBoss(db, admin, { ...tile, week: 2 }, now)).toMatchObject({ ok: true });
  expect(await boss(db, other, at(13))).toMatchObject({ week: 3, name: 'The Colossus', raidNight: 19, parts: [], raid: { week: 2 } });
});

it('runs an assigned night as the player’s active wave without entering the nightly contest', async () => {
  const db = fakeDb(), admin = { id: 'admin', name: 'sacred_fight' }, other = { id: 'other', name: 'ordinary' }, now = at(5);
  const loaded = await playerProgress(db, admin, other, 'load', null, now);
  if (!loaded.ok) throw Error(loaded.reason);
  await playerProgress(db, admin, other, 'save', { ...loaded.progress, assignedNight: NIGHT, partProgress: undefined, parts: ALL_FOUND * 100 }, now);
  expect(await standing(db, other.id, now)).toMatchObject({ assignedNight: NIGHT, won: false });
  expect(await recordRun(db, other, { run: run(5, good), stage: 'end' }, now)).toBeNull();
  expect(await recordRun(db, other, { run: run(NIGHT, good), stage: 'end' }, now)).toMatchObject({ ok: true, me: { assignedNight: NIGHT, won: true, wins: 1, streak: 0 } });
  expect(await db.zScore(`board:${NIGHT}`, other.id)).toBeUndefined();
  expect(await db.hGet(`first:${NIGHT}`, other.id)).toBeUndefined();
  expect(await winOf(db, other.id, now, NIGHT)).toMatchObject({ night: NIGHT });
  const current = await playerProgress(db, admin, other, 'load', null, now);
  if (!current.ok) throw Error(current.reason);
  await playerProgress(db, admin, other, 'save', { ...current.progress, assignedNight: null }, now);
  expect(await standing(db, other.id, now)).toMatchObject({ won: false, wins: 1, streak: 0 });
});

it('lists player replays newest first and respects the current night gate', async () => {
  const db = fakeDb();
  await db.hSet('ids', { 'night_owl': 'owl' });
  await db.hSet('names', { owl: 'Night_Owl' });
  for (const night of [2, 4, 5]) {
    await db.hSet('win:' + night, { owl: JSON.stringify({ score: 10, run: run(night, good) }) });
  }
  const now = at(5);
  const locked = await playerReplays(db, 'night_owl', 'viewer', now);
  expect(locked?.by).toBe('Night_Owl');
  expect(locked?.runs.map(raid => raid.night)).toEqual([4, 2]);
  await db.hSet('user:viewer', { w5: '1' });
  expect((await playerReplays(db, 'night_owl', 'viewer', now))?.runs.map(raid => raid.night)).toEqual([5, 4, 2]);
  expect(await playerReplays(db, 'missing', 'viewer', now)).toBeNull();
});
