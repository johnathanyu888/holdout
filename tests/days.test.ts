import { describe, expect, it } from 'vitest';
import { FIRST_NIGHT, WAVE_MAX, WEEK, dayForNight, nightWith, nextNightAt, nightDate, nightNumber } from '@shared/demo/days';
import { draftedKit, withBattery } from '@shared/build/draft';
import { generateDefence } from '@shared/build/generate';
import { nextHint, poweredTraps } from '@shared/build/connect';
import { placePart, placeWires, validate } from '@shared/build/rules';
import { GRID } from '@shared/grid';
import { buildSchedule, createSim, hasPartDef, step } from '@shared/sim';
import { zombieDef } from '@shared/sim/core/registry';
import { type Contraption, emptyContraption } from '@shared/types/build';
import { SHARE_MAX, type ShareRequest, cleanShareText, shareComment, shareText } from '@shared/share';

const DAY = 86_400_000;

describe('the week of nights', () => {
  it('comes round by UTC date, seven nights over and over', () => {
    expect(WEEK).toHaveLength(7);
    expect(nightNumber(FIRST_NIGHT - 5 * DAY)).toBe(1); // before the first night: night 1
    expect(nightNumber(FIRST_NIGHT)).toBe(1);
    expect(nightNumber(FIRST_NIGHT + DAY - 1)).toBe(1);
    expect(nightNumber(FIRST_NIGHT + DAY)).toBe(2);
    expect(dayForNight(8)).toBe(WEEK[0]);
    expect(nextNightAt(FIRST_NIGHT + 5)).toBe(FIRST_NIGHT + DAY);
    expect(nextNightAt(FIRST_NIGHT - 3 * DAY)).toBe(FIRST_NIGHT + DAY);
    expect(nightDate(1)).toBe('Nov 30');
    expect(nightDate(2)).toBe('Dec 1');
  });
  it('every night is its own: id, name, map and wave', () => {
    const uniq = (f: (d: (typeof WEEK)[number]) => unknown) => new Set(WEEK.map((d) => JSON.stringify(f(d)))).size;
    expect(uniq((d) => d.id)).toBe(7);
    expect(uniq((d) => d.mutationName)).toBe(7);
    expect(uniq((d) => [d.inlet, d.obstacles])).toBe(7);
    expect(uniq((d) => buildSchedule(d.spawns))).toBe(7);
  });
  it('nothing on a map overlaps or hangs off the lawn, and every part and zombie exists', () => {
    for (const d of WEEK) {
      const used = new Set<string>();
      const take = (x: number, y: number) => {
        expect(x >= 0 && y >= 0 && x < GRID && y < GRID, `${d.id} ${x},${y} on the lawn`).toBe(true);
        expect(used.has(`${x},${y}`), `${d.id} ${x},${y} free`).toBe(false);
        used.add(`${x},${y}`);
      };
      take(d.inlet.x, d.inlet.y);
      for (const f of d.fixtures ?? []) take(f.x, f.y);
      for (const o of d.obstacles ?? []) for (let i = 0; i < (o.w ?? 1); i++) for (let j = 0; j < (o.h ?? 1); j++) take(o.x + i, o.y + j);
      for (const z of d.spawns.zombies) expect(zombieDef(z.type)).toBeTruthy();
      expect(d.draft!.rounds).toHaveLength(7);
      for (const o of d.draft!.rounds.flat()) for (const t of Object.keys(o.parts ?? {})) expect(hasPartDef(t)).toBe(true);
    }
  });
  it.each(WEEK.map((d) => [d.mutationName, d] as const))('%s can be held: the veteran build clears its exact wave', (_, d) => {
    const total = d.spawns.zombies.reduce((a, g) => a + g.count, 0);
    for (const m of [0, 48, 127]) {
      const k = draftedKit(d.draft!, [0, 1, 2, 3, 4, 5, 6].map((i) => ((m >> i) & 1) as 0 | 1));
      const day = { ...d, kit: withBattery(k.kit), materials: k.materials };
      const gen = generateDefence(day, emptyContraption(), total, { exact: true, firstWin: true, wired: true });
      let r = gen.next();
      while (!r.done) r = gen.next();
      expect(validate(day, r.value.c)).toEqual([]);
      const st = createSim(day, r.value.c, { schedule: buildSchedule(day.spawns) });
      while (st.outcome === 'running') step(st);
      expect(st.outcome).toBe('won');
    }
  }, 120_000);
});

describe('help without the guide', () => {
  const day = { ...WEEK[0]!, obstacles: [], fixtures: [], inlet: { x: 3, y: 3 }, kit: { latch: 1, saw_blade: 2, pressure_plate: 1 }, materials: { wire: 20, wood: 0, stone: 0 } };
  const ok = (r: { ok: boolean; c?: Contraption }) => {
    expect(r.ok).toBe(true);
    return r.c as Contraption;
  };
  const part = (c: Contraption, t: string, x: number, y: number, cfg?: Record<string, number>) => ok(placePart(day, c, t, x, y, 0, cfg) as never);
  it('names what is missing: a trap, its power, the lever, then nothing', () => {
    let c = emptyContraption();
    expect(nextHint(day, c)).toMatch(/Place a trap/);
    c = part(c, 'saw_blade', 8, 8);
    expect(nextHint(day, c)).toMatch(/no power/);
    c = part(c, 'latch', 10, 8, { on: 0 });
    c = ok(placeWires(day, c, [{ x: 9, y: 8 }]) as never);
    expect(nextHint(day, c)).toMatch(/lever/);
    expect(poweredTraps(day, c).size).toBe(0); // an off lever powers nothing
    c = { ...c, parts: c.parts.map((p) => (p.type === 'latch' ? { ...p, config: { on: 1 } } : p)) };
    expect(nextHint(day, c)).toBeNull();
    expect(poweredTraps(day, c).size).toBe(1);
  });
  it('counts the inlet, and a plate beside a trap', () => {
    let c = part(emptyContraption(), 'saw_blade', 5, 3);
    c = ok(placeWires(day, c, [{ x: 4, y: 3 }]) as never);
    expect(nextHint(day, c)).toBeNull();
    c = part(part(emptyContraption(), 'saw_blade', 8, 8), 'pressure_plate', 8, 9);
    expect(nextHint(day, c)).toBeNull();
  });
});

describe('sharing a result', () => {
  const good: ShareRequest = { night: 3, outcome: 'won', killed: 26, spawned: 26, seconds: 48.24, built: { saw_blade: 5, mortar: 1, wire: 12 } };
  it('says the night, the result and the build', () => {
    expect(shareText(good)).toBe('Won Night 3 (The Choir): 26/26 zombies down in 48.2s.\n\nMy build: 5 saws, 1 mortar, 12 wire. Watch it in the game, under Watch builds.');
    expect(shareText({ ...good, outcome: 'lost', killed: 4, built: {} })).toBe('Lost Night 3 (The Choir) after 48.2s: 4/26 zombies down.\n\nWatch it in the game, under Watch builds.');
  });
});

describe("the player's note", () => {
  it("goes under the game's own lines, and can't change them", () => {
    const s: ShareRequest = { night: 3, outcome: 'won', killed: 26, spawned: 26, seconds: 48.24, built: {} };
    expect(shareComment(s, '  I won every night!  ')).toBe(`${shareText(s)}

I won every night!`);
    expect(shareComment(s, null)).toBe(shareText(s));
    expect(shareText({ ...s, veteran: true })).toContain('with the veteran build');
  });
});

describe("the player's own words", () => {
  it('keeps what they wrote, tidied', () => {
    expect(cleanShareText('  Easy night!\r\n\r\n\r\n\r\nGG  ')).toBe('Easy night!\n\nGG');
    expect(cleanShareText('a\u0000b\u202ec')).toBe('abc');
    expect(cleanShareText('x'.repeat(5000))).toHaveLength(SHARE_MAX);
  });
  it("has nothing for anything that isn't words", () => {
    for (const bad of [undefined, null, 5, {}, '', ' \n \u200b ']) expect(cleanShareText(bad)).toBeNull();
  });
});

describe("the demo's chosen waves", () => {
  it('keeps the night, changes who comes, and gives a bigger wave longer', () => {
    const d = nightWith(4, { shambler: 30, brute: 10 });
    expect(d.scene).toBe('canyon');
    expect(d.obstacles).toEqual(WEEK[3]!.obstacles);
    expect(d.spawns.zombies).toEqual([
      { type: 'shambler', count: 30 },
      { type: 'brute', count: 10 },
    ]);
    expect(d.raidMaxSeconds).toBeGreaterThan(WEEK[3]!.raidMaxSeconds);
    expect(buildSchedule(d.spawns)).toHaveLength(40);
    expect(WEEK[3]!.spawns.zombies[0]!.count).not.toBe(30); // the real night is untouched
  });
  it('stays in bounds, and an empty wave is the night as it is', () => {
    const d = nightWith(1, { shambler: 500, gnawer: 500, brute: -3 });
    expect(d.spawns.zombies.reduce((a, z) => a + z.count, 0)).toBe(WAVE_MAX);
    expect(d.spawns.zombies.every((z) => z.count > 0)).toBe(true);
    expect(nightWith(2, {})).toBe(WEEK[1]);
  });
});
