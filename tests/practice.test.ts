import { afterEach, describe, expect, it, vi } from 'vitest';
import { needsPractice, practiceVeteranBuild, PRACTICE_VETERAN_SIZE, practiceBuild, practiceDay, practicePlacement, PRACTICE_SAW, PRACTICE_SCHEDULE, PRACTICE_KINDS, practiceSchedule, tutorialKey } from '../src/client/core/practice';
import { createApi } from '../src/client/core/api';
import { placePart, placeWires, validate } from '@shared/build/rules';
import { createSim, powerPreview, snapshot, step } from '@shared/sim';
import { nextTile } from '@shared/sim/core/pathing';
import { RaidRunner } from '../src/client/core/raid';
import type { Standing } from '@shared/types/api';

const newcomer: Standing = { fresh: true, streak: 0, stars: 0, tonight: 0, tried: false, won: false, wins: 0, level: 0, got: 0, bit: 0, seen: 0, lost: 0 };
afterEach(() => vi.unstubAllGlobals());

describe('the guided first night', () => {
  it('builds every component from an empty lawn, and the lever powers every saw', () => {
    const day = practiceDay();
    expect(day.scene).toBe('meadow');
    expect(day.draft).toBeUndefined();
    expect(day.obstacles).toEqual([]);
    let build = { house: null, parts: [], wires: [], walls: [], nextId: 1 } as ReturnType<typeof practiceBuild>;
    for (let i = 0; i < 6; i++) {
      const next = practicePlacement(build)!;
      const result = next.tool === 'wire' ? placeWires(day, build, [next.tile]) : placePart(day, build, 'saw_blade', next.tile.x, next.tile.y);
      if (!result.ok) throw new Error(result.reason);
      build = result.c;
    }
    expect(practicePlacement(build)).toBeNull();
    expect(build.parts).toHaveLength(3);
    expect(build.house).toBeNull();
    // no lever yet: nothing has power
    const unpowered = createSim(day, { ...build, house: practiceBuild().house }, { schedule: [] });
    step(unpowered);
    expect(unpowered.parts.every(p => p.input.c === 0)).toBe(true);
    const ready = practiceBuild();
    ready.parts.find(p => p.type === 'latch')!.config = { on: 1 };
    expect(validate(day, ready)).toEqual([]);
    const after = powerPreview(day, ready);
    expect(after.leverPowered).toHaveLength(3);
    expect(after.inputs.get(3)!.c).toBeGreaterThan(0);
  });

  it('spawns six zombies outside the checkerboard using the normal forest walk-in', () => {
    const sim = createSim(practiceDay(), practiceBuild(), { schedule: PRACTICE_SCHEDULE });
    while (sim.stats.spawned < 1) step(sim);
    expect(sim.zombies[0]!.x).toBeLessThan(0);
    expect(sim.zombies[0]!.ext.enter).toBe(1);
    expect(PRACTICE_SCHEDULE).toHaveLength(6);
    expect(PRACTICE_SCHEDULE.some(z => z.x === 0)).toBe(true);
    expect(PRACTICE_SCHEDULE.some(z => z.x === 15)).toBe(true);
    expect(PRACTICE_SCHEDULE.some(z => z.y === 0)).toBe(true);
    expect(PRACTICE_SCHEDULE.some(z => z.y === 15)).toBe(true);
  });

  it('routes every edge of the map through the enclosure entrance and its first saw', () => {
    const sim = createSim(practiceDay(), practiceBuild(), { schedule: PRACTICE_SCHEDULE });
    const edges: [number, number][] = Array.from({ length: 16 }, (_, i) => [[0, i], [15, i], [i, 0], [i, 15]] as [number, number][]).flat();
    for (const entry of edges) {
      const route: [number, number][] = [entry];
      for (let i = 0; i < 256; i++) {
        const tile = route[route.length - 1]!;
        const next = nextTile(sim.field, sim.wallHp, ...tile);
        if (!next) break;
        route.push(next);
      }
      expect(route).toContainEqual([3, 8]);
      expect(route).toContainEqual([PRACTICE_SAW.x, PRACTICE_SAW.y]);
    }
  });

  it('uses a valid, winning veteran reference with more pieces than the guided build', () => {
    const build = practiceVeteranBuild();
    expect(validate(practiceDay(), build)).toEqual([]);
    expect(PRACTICE_VETERAN_SIZE).toBe(27);
    const sim = createSim(practiceDay(), build, { schedule: PRACTICE_SCHEDULE });
    for (let i = 0; i < 600 && sim.outcome === 'running'; i++) step(sim);
    expect(sim.outcome).toBe('won');
  });

  it('cannot lose even with no traps, and keeps that protection in replay snapshots', () => {
    const build = { ...practiceBuild(), parts: [], wires: [] };
    const safe = createSim(practiceDay(), build, { schedule: PRACTICE_SCHEDULE, protectHouse: true });
    for (let i = 0; i < 600 && safe.outcome === 'running'; i++) step(safe);
    expect(safe.outcome).toBe('won');
    expect(safe.stats.killed).toBe(6);
    expect(safe.stats.breachBy).toBeNull();
    expect(snapshot(safe).protectedHouse).toBe(true);
    const normal = createSim(practiceDay(), build, { schedule: PRACTICE_SCHEDULE });
    for (let i = 0; i < 600 && normal.outcome === 'running'; i++) step(normal);
    expect(normal.outcome).toBe('lost');
    const cap = { ...practiceDay(), raidMaxSeconds: 0.2 };
    const timeout = createSim(cap, build, { schedule: [{ step: 0, type: 'shambler', x: 0, y: 8 }], protectHouse: true });
    for (let i = 0; i < 10 && timeout.outcome === 'running'; i++) step(timeout);
    expect(timeout.outcome).toBe('won');
  });
  it('only offers practice to a first-time player who has not completed it', () => {
    expect(needsPractice(newcomer, null, null)).toBe(true);
    expect(needsPractice({ ...newcomer, fresh: false }, null, null)).toBe(false);
    expect(needsPractice({ ...newcomer, tutorialDone: true }, null, null)).toBe(false);
    expect(needsPractice(newcomer, null, true)).toBe(false);
    expect(needsPractice(null, null, null)).toBe(true);
    expect(needsPractice(null, 1, null)).toBe(false);
    expect(needsPractice(null, null, true)).toBe(false);
    expect(tutorialKey('Ann')).toBe(tutorialKey('ann'));
    expect(tutorialKey('Ann')).not.toBe(tutorialKey('Bob'));
  });

  it('remembers completion across local reloads without spending tonight or granting rewards', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('location', { search: '?api=mock' });
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) });
    const api = createApi();
    const before = (await api.init()).me!;
    await api.completeTutorial();
    const after = (await createApi().init()).me!;
    expect(after).toMatchObject({ ...before, tutorialDone: true });
    expect(needsPractice(after, null, null)).toBe(false);
  });

  it('tonight zombie kinds join the first raid, and the small build beats every combination of them', () => {
    expect(practiceSchedule(['shambler', 'sprinter']).map(z => z.type)).toEqual(['shambler', 'shambler', 'shambler', 'sprinter', 'shambler', 'shambler']);
    expect(practiceSchedule(['screamer', 'brute']).map(z => z.type)).toEqual(PRACTICE_SCHEDULE.map(z => z.type));
    const lever = (() => { const b = practiceBuild(); return { ...b, parts: b.parts.map(p => p.type === 'latch' ? { ...p, config: { on: 1 } } : p) }; })();
    for (let i = 0; i < PRACTICE_KINDS.length; i++) {
      const kinds = [0, 1, 2].map(k => PRACTICE_KINDS[(i + k) % PRACTICE_KINDS.length]!);
      const sim = createSim(practiceDay(), lever, { schedule: practiceSchedule(kinds) });
      for (let n = 0; n < 2400 && sim.outcome === undefined; n++) step(sim);
      expect(sim.stats.breachBy, kinds.join()).toBeNull();
      expect(sim.stats.killed, kinds.join()).toBe(sim.stats.spawned);
    }
  });
});
