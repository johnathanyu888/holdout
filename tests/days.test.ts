import { LEGACY_RUN_VERSION, RUN_VERSION, dayForRun, playerDay, type Run } from '@shared/run';
import { MAX_LEVEL, draftAt, zombiesAt } from '@shared/unlocks';
import { describe, expect, it } from 'vitest';
import { PARS, SEEDS } from '@shared/demo/calendar';
import { FIRST_NIGHT, WAVE_MAX, WEEK, dayForNight, leadsFor, nextNightAt, nightDate, nightNumber, nightWith, setVariant } from '@shared/demo/days';
import { MAPS, layOut } from '@shared/demo/maps';
import { generateDefence } from '@shared/build/generate';
import { homeFor } from '@shared/build/home';
import { nextHint, poweredTraps } from '@shared/build/connect';
import { placePart, placeWires, validate } from '@shared/build/rules';
import { GRID } from '@shared/grid';
import { buildSchedule, createSim, hasPartDef, spawnZombie, step } from '@shared/sim';
import { zombieDef } from '@shared/sim/core/registry';
import { type Contraption, emptyContraption } from '@shared/types/build';
import type { DayConfig } from '@shared/types/day';
import { SHARE_MAX, type ShareRequest, cleanShareText, shareComment, shareText } from '@shared/share';

const DAY = 86_400_000;
const CAL = SEEDS.map((_, i) => i + 1);
/** A stretch of it, for the slower checks. */
const SOME = CAL.slice(0, 5);

describe('the nights', () => {
  it('introduces specials gradually and reproduces the old rookie wave from a saved run', () => {
    const specialCount = (groups: DayConfig['spawns']['zombies']) =>
      groups.filter(group => group.type !== 'shambler').reduce((sum, group) => sum + group.count, 0);
    const night = 5;
    const run: Run = { v: RUN_VERSION, night, variant: 0, level: 0, picks: [0, 0, 0],
      repaired: [], cleared: [], build: emptyContraption(), inputs: [], left: 0 };
    const original = dayForNight(night, 0).spawns.zombies;
    const current = dayForRun(run).spawns.zombies;
    const legacy = dayForRun({ ...run, v: LEGACY_RUN_VERSION }).spawns.zombies;
    expect(specialCount(current)).toBe(1);
    expect(specialCount(legacy)).toBe(2);
    expect(current.reduce((sum, g) => sum + g.count, 0)).toBe(legacy.reduce((sum, g) => sum + g.count, 0));
    const mixed = [{ type: 'shambler', count: 10 }, { type: 'phantom', count: 12 }, { type: 'brute', count: 8 }];
    expect([0, 1, 2].map(level => specialCount(zombiesAt(mixed, level)))).toEqual([1, 2, 4]);
    expect(zombiesAt(original, MAX_LEVEL)).toEqual(original);
  });
  it('clears the new rookie wave on Night 5 with the starter draft and fixed house', () => {
    const night = 5;
    const day = playerDay(dayForNight(night, 0), [0, 0, 0], [], [], 0, 0);
    const total = day.spawns.zombies.reduce((sum, group) => sum + group.count, 0);
    const search = generateDefence(day, { ...emptyContraption(), house: homeFor(night, day) }, total, {
      exact: true, firstWin: true, wired: true,
    });
    let result = search.next();
    while (!result.done) result = search.next();
    expect(result.value.report).toMatchObject({ won: true, killed: total });
  }, 60_000);
  it('come round by UTC date', () => {
    expect(nightNumber(FIRST_NIGHT - 5 * DAY)).toBe(1); // before the first night: night 1
    expect(nightNumber(FIRST_NIGHT)).toBe(1);
    expect(nightNumber(FIRST_NIGHT + DAY - 1)).toBe(1);
    expect(nightNumber(FIRST_NIGHT + DAY)).toBe(2);
    expect(nextNightAt(FIRST_NIGHT + 5)).toBe(FIRST_NIGHT + DAY);
    expect(nextNightAt(FIRST_NIGHT - 3 * DAY)).toBe(FIRST_NIGHT + DAY);
    expect(nightDate(1)).toBe('Nov 30');
    expect(nightDate(2)).toBe('Dec 1');
  });
  it('are each their own, all through the calendar', () => {
    expect(SEEDS.length).toBeGreaterThanOrEqual(21);
    expect(PARS).toHaveLength(SEEDS.length);
    const uniq = (f: (d: DayConfig) => unknown) => new Set(CAL.map((n) => JSON.stringify(f(dayForNight(n, 0))))).size;
    expect(uniq((d) => d.id)).toBe(SEEDS.length);
    expect(uniq((d) => d.obstacles)).toBeGreaterThan(SEEDS.length * 0.7);
    expect(uniq((d) => buildSchedule(d.spawns))).toBe(SEEDS.length);
    // never the same place twice running, and all seven each week
    for (const n of CAL.slice(1)) expect(dayForNight(n, 0).scene).not.toBe(dayForNight(n - 1, 0).scene);
    for (let w = 0; w + 7 <= SEEDS.length; w += 7) expect(new Set(CAL.slice(w, w + 7).map((n) => dayForNight(n, 0).scene)).size).toBe(7);
  });
  it('have three waves to vote on, and are the one that was voted', () => {
    for (const n of CAL) {
      const leads = leadsFor(n);
      expect(new Set(leads).size).toBe(3);
      for (const v of [0, 1, 2]) expect(dayForNight(n, v).spawns.zombies[1]!.type).toBe(leads[v]);
      // the same map, draft and quirk whoever leads
      for (const k of ['obstacles', 'draft', 'quirk'] as const) expect(dayForNight(n, 2)[k]).toEqual(dayForNight(n, 0)[k]);
    }
    setVariant(5, 2);
    expect(dayForNight(5)).toBe(dayForNight(5, 2));
    setVariant(5, 0);
  });
  it('the rocks and trees are only of sizes there is art for', () => {
    for (const n of CAL) for (const o of dayForNight(n, 0).obstacles ?? []) expect(o.type === 'tree' ? [1, 4] : [1, 2]).toContain((o.w ?? 1) * (o.h ?? 1));
  });
  it('nothing on any map, turned any way, overlaps or hangs off the lawn, and every part and zombie exists', () => {
    for (const m of MAPS)
      for (let t = 0; t < 8; t++) {
        const l = layOut(m, t);
        const used = new Set<string>();
        const take = (x: number, y: number) => {
          expect(x >= 0 && y >= 0 && x < GRID && y < GRID, `${m.name} ${t}: ${x},${y} on the lawn`).toBe(true);
          expect(used.has(`${x},${y}`), `${m.name} ${t}: ${x},${y} free`).toBe(false);
          used.add(`${x},${y}`);
        };
        for (const o of l.obstacles) for (let i = 0; i < (o.w ?? 1); i++) for (let j = 0; j < (o.h ?? 1); j++) take(o.x + i, o.y + j);
      }
    expect(new Set(CAL.map((n) => dayForNight(n, 1).fixtures![0]!.type)).size).toBe(7);
    for (const n of CAL) {
      const d = dayForNight(n, 1);
      // one broken machine, the place's own, on a free tile
      const [f, ...more] = d.fixtures!;
      expect(more).toEqual([]);
      expect(hasPartDef(f!.type) && f!.broken).toBe(true);
      for (const o of d.obstacles ?? []) expect(f!.x >= o.x && f!.x < o.x + (o.w ?? 1) && f!.y >= o.y && f!.y < o.y + (o.h ?? 1)).toBe(false);
      for (const z of d.spawns.zombies) expect(zombieDef(z.type)).toBeTruthy();
      const rounds = draftAt(d.draft!, MAX_LEVEL).rounds;
      expect(rounds).toHaveLength(3);
      for (const o of rounds.flat()) for (const t of Object.keys(o.parts ?? {})) expect(hasPartDef(t)).toBe(true);
      // no one repair or clearing takes half the time there is
      expect(Math.max(...(d.obstacles ?? []).map((o) => o.clearSeconds), d.fixtures![0]!.repairSeconds)).toBeLessThan(d.buildSeconds / 2);
    }
  });
  it('the machine of each place, repaired, hurts what comes near it (and the ones on the floor are walked over)', () => {
    for (let n = 1; n <= 7; n++) {
      const d = dayForNight(n, 0);
      const f = { ...d.fixtures![0]!, x: 8, y: 8, rot: 0 as const, broken: false };
      const day: DayConfig = { ...d, quirk: undefined, obstacles: [], fixtures: [f] };
      const c: Contraption = { ...emptyContraption(), house: { x: 13, y: 13 }, parts: [{ id: 1, type: f.type === 'crusher' ? 'pressure_plate' : 'latch', x: 8, y: 9, rot: 0, config: { on: 1 } }], nextId: 2 };
      const st = createSim(day, c, { schedule: [] });
      const on = !['saw_blade', 'spike_floor', 'crusher'].includes(f.type);
      expect(st.wallHp[8 * GRID + 8]! > 0, f.type).toBe(on);
      const z = spawnZombie(st, 'shambler', 8, 8);
      for (let i = 0; i < 80 && !z.dead; i++) {
        // (stood on it, beside it, or on its plate, whichever it needs)
        z.ext.enter = 0;
        z.x = f.type === 'flame_vent' || f.type === 'wrecking_ball' || f.type === 'tesla_coil' ? 9.6 : f.type === 'mortar' ? 11.5 : 8.5;
        z.y = f.type === 'crusher' && i % 30 < 12 ? 9.5 : 8.5;
        step(st);
      }
      expect(z.hp, f.type).toBeLessThan(z.maxHp);
    }
  });
  it.each(SOME.map((n) => [dayForNight(n, 0).mutationName, n] as const))(
    '%s can be held, whoever leads it',
    (_, n) => {
      for (const [v, m] of [
        [0, [2, 1, 1]],
        [1, [1, 1, 0]],
        [2, [0, 1, 1]],
      ] as const) {
        const d = dayForNight(n, v);
        const total = d.spawns.zombies.reduce((a, g) => a + g.count, 0);
        const day = playerDay(d, m, [], []);
        const gen = generateDefence(day, emptyContraption(), total, { exact: true, firstWin: true, wired: true });
        let r = gen.next();
        while (!r.done) r = gen.next();
        expect(validate(day, r.value.c)).toEqual([]);
        const st = createSim(day, r.value.c, { schedule: buildSchedule(day.spawns) });
        while (st.outcome === 'running') step(st);
        expect(st.outcome).toBe('won');
      }
    },
    120_000,
  );
});

describe('help without the guide', () => {
  const day = { ...WEEK[0]!, quirk: undefined, obstacles: [], fixtures: [], kit: { latch: 1, saw_blade: 2, pressure_plate: 1 }, materials: { wire: 20, wood: 0, stone: 0 } };
  const ok = (r: { ok: boolean; c?: Contraption }) => {
    expect(r.ok).toBe(true);
    return r.c as Contraption;
  };
  const part = (c: Contraption, t: string, x: number, y: number, cfg?: Record<string, number>) => ok(placePart(day, c, t, x, y, 0, cfg) as never);
  it('names what is missing: a trap, its power, the lever, then nothing', () => {
    let c = emptyContraption();
    expect(nextHint(day, c)).toMatch(/Place a trap/);
    c = part(c, 'saw_blade', 8, 8);
    expect(nextHint(day, c)).toMatch(/No power/);
    c = part(c, 'latch', 10, 8, { on: 0 });
    c = ok(placeWires(day, c, [{ x: 9, y: 8 }]) as never);
    expect(nextHint(day, c)).toMatch(/lever/);
    expect(poweredTraps(day, c).size).toBe(0); // an off lever powers nothing
    c = { ...c, parts: c.parts.map((p) => (p.type === 'latch' ? { ...p, config: { on: 1 } } : p)) };
    expect(nextHint(day, c)).toBeNull();
    expect(poweredTraps(day, c).size).toBe(1);
  });
  it('counts a plate beside a trap', () => {
    const c = part(part(emptyContraption(), 'saw_blade', 8, 8), 'pressure_plate', 8, 9);
    expect(nextHint(day, c)).toBeNull();
  });
});

describe('sharing a result', () => {
  const name = dayForNight(3, 0).mutationName;
  const good: ShareRequest = { night: 3, outcome: 'won', killed: 26, spawned: 26, seconds: 48.24, built: { saw_blade: 5, mortar: 1, wire: 12 } };
  it('says the night, the result and the build', () => {
    expect(shareText(good)).toBe(`Won Night 3 (${name}): 26/26 zombies down in 48.2s.\n\nMy build: 5 saws, 1 mortar, 12 wire. Think you can hold it with less?`);
    expect(shareText({ ...good, outcome: 'lost', killed: 4, built: {} })).toBe(`Lost Night 3 (${name}) after 48.2s: 4/26 zombies down.\n\nThink you can hold it with less?`);
  });
});

describe("the player's note", () => {
  it("goes under the game's own lines, and can't change them", () => {
    const s: ShareRequest = { night: 3, outcome: 'won', killed: 26, spawned: 26, seconds: 48.24, built: {} };
    expect(shareComment(s, '  I won every night!  ')).toBe(`${shareText(s)}\n\nI won every night!`);
    expect(shareComment(s, null)).toBe(shareText(s));
    expect(shareText({ ...s, veteran: true })).toContain('with the veteran build');
  });
  it('is kept, tidied', () => {
    expect(cleanShareText('  Easy night!\r\n\r\n\r\n\r\nGG  ')).toBe('Easy night!\n\nGG');
    expect(cleanShareText('a\u0000b‮c')).toBe('abc');
    expect(cleanShareText('x'.repeat(5000))).toHaveLength(SHARE_MAX);
  });
  it("is nothing for anything that isn't words", () => {
    for (const bad of [undefined, null, 5, {}, '', ' \n ​ ']) expect(cleanShareText(bad)).toBeNull();
  });
});

describe("the test picker's chosen waves", () => {
  it('keeps the night, changes who comes, and gives a bigger wave longer', () => {
    const d = nightWith(4, { shambler: 40, brute: 12 });
    expect(d.scene).toBe(WEEK[3]!.scene);
    expect(d.obstacles).toEqual(WEEK[3]!.obstacles);
    expect(d.spawns.zombies).toEqual([
      { type: 'shambler', count: 40 },
      { type: 'brute', count: 12 },
    ]);
    expect(d.raidMaxSeconds).toBeGreaterThan(WEEK[3]!.raidMaxSeconds);
    expect(buildSchedule(d.spawns)).toHaveLength(52);
    expect(WEEK[3]!.spawns.zombies[0]!.count).not.toBe(40); // the real night is untouched
  });
  it('stays in bounds, and an empty wave is the night as it is', () => {
    const d = nightWith(1, { shambler: 500, gnawer: 500, brute: -3 });
    expect(d.spawns.zombies.reduce((a, z) => a + z.count, 0)).toBe(WAVE_MAX);
    expect(d.spawns.zombies.every((z) => z.count > 0)).toBe(true);
    expect(nightWith(2, {})).toBe(WEEK[1]);
  });
});

describe('a map machine', () => {
  it("is a saw when they haven't the part for it, and itself once they have", () => {
    const base = { ...dayForNight(1), fixtures: [{ type: 'crusher', x: 5, y: 5, rot: 0 as const, broken: true, repairSeconds: 25 }] };
    expect(playerDay(base, [], [], [], 0).fixtures![0]!.type).toBe('saw_blade');
    expect(playerDay(base, [], [], [], 1).fixtures![0]!.type).toBe('saw_blade'); // (a crate's two parts: not it yet)
    expect(playerDay(base, [], [], [], 3).fixtures![0]!.type).toBe('crusher');
    expect(playerDay(base, [], [], [], MAX_LEVEL).fixtures![0]!.type).toBe('crusher');
    expect(playerDay(base, [], [], [], 3, 4).fixtures![0]!.type).toBe('saw_blade'); // (found 4 of 10)
  });
});
