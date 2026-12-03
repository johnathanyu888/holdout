import { afterEach, describe, expect, it, vi } from 'vitest';
import { needsPractice, practiceBuild, practiceDay, PRACTICE_SAW, PRACTICE_SCHEDULE, tutorialKey } from '../src/client/core/practice';
import { createApi } from '../src/client/core/api';
import { placePart, placeWires, validate } from '@shared/build/rules';
import { createSim, step } from '@shared/sim';
import { RaidRunner } from '../src/client/core/raid';
import type { Standing } from '@shared/types/api';

const newcomer: Standing = { fresh: true, streak: 0, stars: 0, tonight: 0, tried: false, won: false, wins: 0, level: 0, got: 0, bit: 0, seen: 0, lost: 0 };
afterEach(() => vi.unstubAllGlobals());

describe('the guided first night', () => {
  it('uses a fixed grass field and exactly the parts needed for the guided circuit', () => {
    const day = practiceDay();
    expect(day.scene).toBe('meadow');
    expect(day.draft).toBeUndefined();
    expect(day.obstacles).toEqual([]);
    const build = practiceBuild();
    const initial = { ...build, parts: build.parts.filter(p => p.id !== 1), wires: [] };
    expect(validate(day, initial)).toEqual([]);
    const placed = placePart(day, initial, 'saw_blade', PRACTICE_SAW.x, PRACTICE_SAW.y);
    if (!placed.ok) throw new Error(placed.reason);
    const wired = placeWires(day, placed.c, build.wires);
    if (!wired.ok) throw new Error(wired.reason);
    expect(validate(day, wired.c)).toEqual([]);
    // A new tutorial always gets clean objects, even after the previous one was edited.
    day.kit.saw_blade = 0;
    expect(practiceDay().kit.saw_blade).toBe(2);
  });

  it('shows all three real abilities, waits safely at each prompt, and wins in under ten simulated seconds', () => {
    const build = practiceBuild();
    build.parts.find(p => p.type === 'latch')!.config = { on: 1 };
    const raid = new RaidRunner(practiceDay(), build, { schedule: PRACTICE_SCHEDULE });
    while (raid.sim.tick < 3) raid.update(100);
    const z = raid.sim.zombies[0]!;
    raid.paused = true;
    for (let i = 0; i < 600; i++) raid.update(100);
    expect(raid.sim.tick).toBe(3);
    expect(z.dead).toBe(false);
    raid.paused = false;
    raid.sim.commands.push({ kind: 'freeze', x: z.x, y: z.y });
    expect(raid.update(100)).toContainEqual(expect.objectContaining({ type: 'spell', kind: 'freeze' }));
    expect(z.ext.freeze).toBeGreaterThan(0);
    raid.sim.commands.push({ kind: 'lightning', x: z.x, y: z.y });
    expect(raid.update(100)).toContainEqual(expect.objectContaining({ type: 'spell', kind: 'lightning' }));
    expect(z.dead).toBe(true);
    raid.sim.commands.push({ kind: 'overcharge', partId: 1 });
    expect(raid.update(100)).toContainEqual(expect.objectContaining({ type: 'spell', kind: 'overcharge', partId: 1 }));
    for (let i = 0; i < 100 && !raid.done; i++) raid.update(100);
    expect(raid.sim.outcome).toBe('won');
    expect(raid.sim.tick).toBeLessThan(100);
    expect(raid.sim.stats.killed).toBe(2);
  });

  it('is forgiving: the powered circuit alone can stop the tiny wave', () => {
    const build = practiceBuild();
    build.parts.find(p => p.type === 'latch')!.config = { on: 1 };
    const sim = createSim(practiceDay(), build, { schedule: PRACTICE_SCHEDULE });
    for (let i = 0; i < 300 && sim.outcome === 'running'; i++) step(sim);
    expect(sim.outcome).toBe('won');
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
});
