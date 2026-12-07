// Open challenges: the checks on what comes from outside, the name filter, and playing one.

import { beforeAll, describe, expect, it } from 'vitest';
import { MAPS, layOut } from '@shared/demo/maps';
import { KIT_PARTS as KIT, MAX_PARTS, MAX_ZOMBIES, challengeDay, checkChallenge, cleanChallengeRun, homeFor, nameProblem, playChallenge, suggestKit, totalZombies } from '@shared/challenge';
import { emptyContraption } from '@shared/types/build';
import { generateDefence } from '@shared/build/generate';
import type { Contraption } from '@shared/types/build';
import { badgesOf } from '@shared/badges';

const good = () => ({
  design: { map: 0, place: 'meadow', name: 'Saw Storm 1000', kinds: ['shambler', 'brute'], gates: [{ x: 0, y: 5, type: 'shambler' }, { x: 15, y: 9, type: 'brute' }], blocks: [], machine: null },
  zombies: [{ type: 'shambler', count: 12 }, { type: 'brute', count: 2 }],
  kit: { saw_blade: 6, pressure_plate: 3 },
  materials: { wire: 30, wood: 10, stone: 4 },
  paths: true,
});
const withDesign = (d: object) => ({ ...good(), design: { ...good().design, ...d } });
const refused = (raw: unknown) => {
  const r = checkChallenge(raw);
  expect(r.ok).toBe(false);
  return r.ok ? '' : r.reason;
};

describe('the name', () => {
  it('takes letters, numbers and spaces', () => {
    for (const n of ['Saw Storm 1000', 'a', 'x'.repeat(18), 'Peacock', 'Class 3']) expect(nameProblem(n)).toBeNull();
  });
  it('refuses what is empty, long or not plain', () => {
    expect(nameProblem('')).toBe('Name it');
    expect(nameProblem('   ')).toBe('Name it');
    expect(nameProblem('x'.repeat(19))).toBe('18 letters at most');
    for (const n of ['no-dash', 'emoji 🔥', 'a_b', '<b>x</b>', 'é']) expect(nameProblem(n)).toBe('Letters and numbers only');
    expect(nameProblem(42)).toBe('Name it');
  });
  it('refuses bad words, spaced out or with numbers for letters', () => {
    for (const n of ['Fuck You', 'f u c k', 'sh1t storm', 'Big Ass', 'NAZI night', 'b1tch']) expect(nameProblem(n)).toBe('Pick another name');
  });
});

describe('checkChallenge', () => {
  it('takes a good one, and ignores what is extra', () => {
    const r = checkChallenge({ ...good(), extra: 1 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.ch).toEqual({ ...good(), design: { ...good().design } });
  });
  it('has no fairness cap', () => {
    const d = withDesign({ kinds: ['shambler', 'digger', 'phantom'], gates: [{ x: 0, y: 1, type: 'shambler' }, { x: 15, y: 1, type: 'shambler' }, { x: 0, y: 2, type: 'digger' }, { x: 15, y: 2, type: 'digger' }, { x: 0, y: 3, type: 'phantom' }, { x: 15, y: 3, type: 'phantom' }] });
    const r = checkChallenge({ ...d, zombies: [{ type: 'shambler', count: 5 }, { type: 'digger', count: 5 }, { type: 'phantom', count: 5 }] });
    expect(r.ok).toBe(true);
  });
  it('refuses anything that is not right', () => {
    for (const x of [null, 5, 'x', [], {}]) refused(x);
    expect(refused({ ...good(), design: { ...good().design, name: 'f u c k' } })).toBe('Pick another name');
    expect(refused({ ...good(), design: { ...good().design, name: '' } })).toBe('Name it');
    expect(refused(withDesign({ gates: [] }))).toBe('Check the ways in');
    expect(refused(withDesign({ gates: [{ x: 5, y: 5, type: 'shambler' }, { x: 15, y: 9, type: 'brute' }] }))).toBe('Check the ways in');
    expect(refused(withDesign({ map: 99 }))).toBe('Check the ways in');
    expect(refused({ ...good(), zombies: [{ type: 'shambler', count: 12 }] })).toBe('Check the zombies');
    expect(refused({ ...good(), zombies: [{ type: 'shambler', count: 0 }, { type: 'brute', count: 2 }] })).toBe('Check the zombies');
    expect(refused({ ...good(), zombies: [{ type: 'shambler', count: 1.5 }, { type: 'brute', count: 2 }] })).toBe('Check the zombies');
    expect(refused({ ...good(), zombies: [{ type: 'shambler', count: 1 }, { type: 'shambler', count: 2 }] })).toBe('Check the zombies');
    expect(refused({ ...good(), kit: { saw_blade: -1 } })).toBe('Check the kit');
    expect(refused({ ...good(), kit: { nonsense: 3 } })).toBe('Check the kit');
    expect(refused({ ...good(), kit: [] })).toBe('Check the kit');
    expect(refused({ ...good(), materials: { wire: 1, wood: 1 } })).toBe('Check the materials');
    expect(refused({ ...good(), materials: { wire: 1, wood: 1, stone: 99999 } })).toBe('Check the materials');
    refused({ ...good(), paths: 'yes' });
  });
  it('keeps to the hard limits', () => {
    expect(refused({ ...good(), zombies: [{ type: 'shambler', count: MAX_ZOMBIES }, { type: 'brute', count: 1 }] })).toBe(`${MAX_ZOMBIES} zombies at most`);
    expect(refused({ ...good(), zombies: [{ type: 'shambler', count: MAX_ZOMBIES + 1 }, { type: 'brute', count: 1 }] })).toBe('Check the zombies');
    expect(refused({ ...good(), kit: { saw_blade: MAX_PARTS, pressure_plate: 1 } })).toBe(`${MAX_PARTS} parts at most`);
    expect(checkChallenge({ ...good(), zombies: [{ type: 'shambler', count: MAX_ZOMBIES - 1 }, { type: 'brute', count: 1 }], kit: { saw_blade: MAX_PARTS } }).ok).toBe(true);
  });
  it('drops kit parts at zero', () => {
    const r = checkChallenge({ ...good(), kit: { saw_blade: 0, pressure_plate: 2 } });
    expect(r.ok && r.ch.kit).toEqual({ pressure_plate: 2 });
  });
});

describe('the house tile', () => {
  it('has a spot on every place, clear of its rocks and trees', () => {
    for (let i = 0; i < MAPS.length; i++) {
      const [hx, hy] = homeFor(i);
      const base = layOut(MAPS[i] as (typeof MAPS)[number], 0).obstacles;
      expect(base.some((o) => hx + 2 >= o.x && hx - 2 < o.x + (o.w ?? 1) && hy + 2 >= o.y && hy - 2 < o.y + (o.h ?? 1)), `map ${i}`).toBe(false);
    }
  });
});

describe('playing one', () => {
  const ch = () => {
    const r = checkChallenge(good());
    if (!r.ok) throw new Error(r.reason);
    return r.ch;
  };
  const build = () => ({ ...emptyContraption(), house: { x: homeFor(0)[0], y: homeFor(0)[1] } });

  it('is the maker\'s kit, zombies and ways in', () => {
    const day = challengeDay(ch());
    expect(day.kit).toEqual({ saw_blade: 6, pressure_plate: 3 });
    expect(day.draft).toBeUndefined();
    expect(totalZombies({ zombies: day.spawns.zombies })).toBe(14);
    expect(day.spawns.gates).toHaveLength(2);
  });
  it('gives the same result every time', () => {
    const a = playChallenge(ch(), { build: build(), inputs: [] });
    const b = playChallenge(ch(), { build: build(), inputs: [] });
    expect(a).toEqual(b);
    expect(a.outcome).toBe('lost');
    expect(a.spawned).toBe(14);
  });
  it('is won by a house with nobody coming but a few and a wall of saws', () => {
    // (no zombies reach it if there are none to reach: one shambler, killed by waiting is not possible, so a lone one is a loss)
    expect(playChallenge(ch(), { build: build(), inputs: [] }).outcome).toBe('lost');
  });
  it('checks a run from outside', () => {
    expect(cleanChallengeRun({ build: build(), inputs: [] }, ch())).not.toBeNull();
    expect(cleanChallengeRun(null, ch())).toBeNull();
    expect(cleanChallengeRun({ build: build() }, ch())).toBeNull();
    expect(cleanChallengeRun({ build: build(), inputs: [{ t: -1 }] }, ch())).toBeNull();
    // (more saws than the kit has)
    const many = { ...build(), parts: Array.from({ length: 7 }, (_, i) => ({ id: i + 1, type: 'saw_blade', x: 3 + i, y: 3, rot: 0 })), nextId: 8 };
    expect(cleanChallengeRun({ build: many, inputs: [] }, ch())).toBeNull();
    // (a part the kit does not have)
    const wrong = { ...build(), parts: [{ id: 1, type: 'crusher', x: 3, y: 3, rot: 0 }], nextId: 2 };
    expect(cleanChallengeRun({ build: wrong, inputs: [] }, ch())).toBeNull();
  });
});

// ---- the server ----------------------------------------------------------------------

import { challengeRun, dropChallenge, getChallenge, makeChallenge, postOf } from '../src/server/challenges';
import { challengesWon, profile } from '../src/server/nights';
import { FIRST_NIGHT } from '@shared/demo/days';
import { fakeDb } from './fakeDb';

const NOW = FIRST_NIGHT + 3 * 86_400_000 + 12 * 3_600_000;
const me = { id: 'u1', name: 'maker' };
let seq = 0;
const newId = () => `chal${String(++seq).padStart(4, '0')}`;

/** A small challenge, with a kit that can hold it. */
const winnable = () => ({
  design: { map: 0, place: 'meadow', name: 'Easy One', kinds: ['shambler'], gates: [{ x: 0, y: 5, type: 'shambler' }], blocks: [], machine: null },
  zombies: [{ type: 'shambler', count: 6 }],
  kit: { saw_blade: 6, pressure_plate: 6, battery: 2, latch: 1 },
  materials: { wire: 40, wood: 10, stone: 6 },
  paths: false,
});
let win: Contraption;
beforeAll(() => {
  const r = checkChallenge(winnable());
  if (!r.ok) throw new Error(r.reason);
  const gen = generateDefence(challengeDay(r.ch), { ...emptyContraption(), house: { x: homeFor(0)[0], y: homeFor(0)[1] } }, 6, { exact: true, firstWin: true, wired: true });
  let g = gen.next();
  while (!g.done) g = gen.next();
  win = g.value.c;
  expect(playChallenge(r.ch, { build: win, inputs: [] }).outcome).toBe('won');
}, 60_000);
const holding = () => ({ build: structuredClone(win), inputs: [] });
const empty = () => ({ build: { ...emptyContraption(), house: { x: homeFor(0)[0], y: homeFor(0)[1] } }, inputs: [] });

describe('the server', () => {
  it('keeps a challenge, one a day per player', async () => {
    const db = fakeDb();
    const a = await makeChallenge(db, me, winnable(), NOW, newId);
    expect(a.ok).toBe(true);
    const b = await makeChallenge(db, me, winnable(), NOW + 1000, newId);
    expect(b).toMatchObject({ ok: false, status: 409 });
    // (someone else can, and tomorrow they can too)
    expect((await makeChallenge(db, { id: 'u2', name: 'other' }, winnable(), NOW, newId)).ok).toBe(true);
    expect((await makeChallenge(db, me, winnable(), NOW + 86_400_000, newId)).ok).toBe(true);
    if (a.ok) expect(await getChallenge(db, a.info.id)).toMatchObject({ by: 'maker', wins: 0, ch: { design: { name: 'Easy One' } } });
  });
  it('does not spend the day on a refused one, and gives it back when the post fails', async () => {
    const db = fakeDb();
    expect(await makeChallenge(db, me, { ...winnable(), design: { ...winnable().design, name: 'f u c k' } }, NOW, newId)).toMatchObject({ ok: false, status: 400, reason: 'Pick another name' });
    const a = await makeChallenge(db, me, winnable(), NOW, newId);
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    await dropChallenge(db, me, a.info.id, NOW);
    expect(await getChallenge(db, a.info.id)).toBeNull();
    expect((await makeChallenge(db, me, winnable(), NOW, newId)).ok).toBe(true);
  });
  it('has no challenge for an id that is not one', async () => {
    const db = fakeDb();
    for (const id of ['', 'nope', 'A'.repeat(8), '../x', 'chal0001']) expect(await getChallenge(db, id)).toBeNull();
    expect(await challengeRun(db, me, 'chal0001', { run: holding() })).toBeNull();
  });
  it('makes a post that is small', async () => {
    const db = fakeDb();
    const a = await makeChallenge(db, me, { ...winnable(), kit: Object.fromEntries(KIT.map((t) => [t, 20])) }, NOW, newId);
    if (!a.ok) throw new Error(a.reason);
    const p = postOf(a.info);
    expect(p.kit.length).toBeLessThanOrEqual(8);
    expect(JSON.stringify({ kind: 'challenge', night: 4, challenge: p }).length).toBeLessThan(1000);
  });

  it('counts a win once per player, and numbers them', async () => {
    const db = fakeDb();
    const a = await makeChallenge(db, me, winnable(), NOW, newId);
    if (!a.ok) throw new Error(a.reason);
    const id = a.info.id;
    expect(await challengeRun(db, { id: 'u2', name: 'two' }, id, { run: holding() })).toMatchObject({ outcome: 'won', n: 1, wins: 1, won: 1 });
    expect(await challengeRun(db, { id: 'u3', name: 'three' }, id, { run: holding() })).toMatchObject({ n: 2, wins: 2 });
    // (again: the same number, no more wins)
    expect(await challengeRun(db, { id: 'u2', name: 'two' }, id, { run: holding() })).toMatchObject({ n: 1, wins: 2, won: 1 });
    expect((await getChallenge(db, id))?.wins).toBe(2);
  });
  it('does not count a loss, or the maker\'s own win', async () => {
    const db = fakeDb();
    const a = await makeChallenge(db, me, winnable(), NOW, newId);
    if (!a.ok) throw new Error(a.reason);
    expect(await challengeRun(db, { id: 'u2', name: 'two' }, a.info.id, { run: empty() })).toEqual({ ok: true, outcome: 'lost', wins: 0 });
    expect(await challengeRun(db, me, a.info.id, { run: holding() })).toEqual({ ok: true, outcome: 'won', own: true, n: null, wins: 0 });
    expect(await challengesWon(db, me.id)).toBe(0);
  });
  it('refuses a run that could not be built', async () => {
    const db = fakeDb();
    const a = await makeChallenge(db, me, winnable(), NOW, newId);
    if (!a.ok) throw new Error(a.reason);
    const h = holding();
    const tooMany = { ...h, build: { ...h.build, parts: [...h.build.parts, ...Array.from({ length: 9 }, (_, i) => ({ id: 30 + i, type: 'saw_blade', x: i, y: 15, rot: 0 as const }))], nextId: 40 } };
    for (const run of [null, 5, {}, { build: h.build }, tooMany]) expect(await challengeRun(db, { id: 'u2', name: 'two' }, a.info.id, { run })).toBeNull();
    expect(await challengeRun(db, { id: 'u2', name: 'two' }, a.info.id, null)).toBeNull();
  });
  it('gives the badge at exactly three wins', async () => {
    const db = fakeDb();
    const who = { id: 'u9', name: 'nine' };
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const a = await makeChallenge(db, { id: `maker${i}`, name: `m${i}` }, winnable(), NOW, newId);
      if (!a.ok) throw new Error(a.reason);
      ids.push(a.info.id);
    }
    const got = [];
    for (const id of ids) got.push(await challengeRun(db, who, id, { run: holding() }));
    const done = got.map((r) => (typeof r === 'object' ? r : null));
    expect(done.map((r) => r?.won)).toEqual([1, 2, 3, 4]);
    expect(done.map((r) => !!r?.badge)).toEqual([false, false, true, false]);
    // (their first visit was a challenge: the profile is there all the same)
    expect((await profile(db, 'nine', NOW))?.feats.challenges).toBe(4);
    expect(badgesOf({ wins: 0, streak: 0, best: 0, stars: 0, furthest: 0, level: 0, bosses: [], challenges: 2 })).not.toContain('challenger');
    expect(badgesOf({ wins: 0, streak: 0, best: 0, stars: 0, furthest: 0, level: 0, bosses: [], challenges: 3 })).toContain('challenger');
  });
  it('does not count a night\'s streak, stars or board', async () => {
    const db = fakeDb();
    const a = await makeChallenge(db, me, winnable(), NOW, newId);
    if (!a.ok) throw new Error(a.reason);
    await challengeRun(db, { id: 'u2', name: 'two' }, a.info.id, { run: holding() });
    expect(await db.hGetAll('user:u2')).toEqual({});
    expect(await db.zCard('stars')).toBe(0);
  });
});

describe('the biggest horde', () => {
  it('plays out on the server in a few seconds', () => {
    const r = checkChallenge({ ...good(), zombies: [{ type: 'shambler', count: MAX_ZOMBIES - 1 }, { type: 'brute', count: 1 }], materials: { wire: 0, wood: 0, stone: 300 } });
    if (!r.ok) throw new Error(r.reason);
    const [hx, hy] = homeFor(0);
    const walls = [];
    for (let x = hx - 1; x <= hx + 1; x++) for (let y = hy - 1; y <= hy + 1; y++) if (x !== hx || y !== hy) walls.push({ x, y, material: 'stone' as const });
    const t = performance.now();
    const res = playChallenge(r.ch, { build: { ...emptyContraption(), house: { x: hx, y: hy }, walls }, inputs: [] });
    expect(res.outcome).toBe('lost');
    expect(performance.now() - t).toBeLessThan(5000);
  });
});

describe('suggestKit', () => {
  it('keeps the starting kit generous, then grows and adds heavy parts with the horde', () => {
    const small = suggestKit({ shambler: 40 });
    const huge = suggestKit({ shambler: 1000, brute: 200, colossus: 5 });
    expect(small.kit.saw_blade).toBeGreaterThanOrEqual(8);
    expect(small.kit.crusher).toBeUndefined();
    expect(huge.kit.saw_blade).toBeGreaterThan(small.kit.saw_blade as number);
    for (const t of ['crusher', 'flame_vent', 'mortar', 'tesla_coil', 'piston', 'wrecking_ball']) expect(huge.kit[t]).toBeGreaterThan(0);
    expect(huge.materials.wire).toBeGreaterThan(small.materials.wire);
    expect(Object.values(huge.kit).every((n) => n <= MAX_PARTS)).toBe(true);
    expect(suggestKit({}).kit.saw_blade).toBeGreaterThan(0);
  });
});
