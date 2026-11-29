import { describe, expect, it } from 'vitest';
import { demoDay, sandboxDay } from '@shared/demo/demoDay';
import { WIRED_SHARE, buildSize, generateDefence, runWave, wiredShare } from '@shared/build/generate';
import { remaining } from '@shared/build/rules';
import { type Contraption, emptyContraption } from '@shared/types/build';

const todays = { ...sandboxDay, kit: { ...demoDay.kit }, materials: { ...demoDay.materials }, spawns: { ...sandboxDay.spawns, zombies: demoDay.spawns.zombies } };

function finish(base: Contraption, n: number) {
  const gen = generateDefence(todays, base, n);
  let r = gen.next();
  while (!r.done) r = gen.next();
  return r.value;
}

describe('build generator (today\'s kit)', () => {
  it('finds a build that clears 30 zombies with only the day\'s kit, and it wins when run again', () => {
    const v = finish(emptyContraption(), 30);
    expect(v.done).toBe(true);
    const left = remaining(todays, v.c);
    for (const n of Object.values(left.parts)) expect(n).toBeGreaterThanOrEqual(0);
    for (const n of Object.values(left.materials)) expect(n).toBeGreaterThanOrEqual(0);
    expect(runWave(todays, v.c, 30).won).toBe(true);
  }, 120_000);
  it('trims it down: taking away any one more piece loses', async () => {
    const { eraseAt } = await import('@shared/build/rules');
    const v = finish(emptyContraption(), 30);
    for (const p of v.c.parts) {
      const e = eraseAt(todays, v.c, p.x, p.y);
      if (e.ok) expect(runWave(todays, e.c, 30).won).toBe(false);
    }
    expect(buildSize(v.c)).toBeLessThan(40);
  }, 120_000);
  it('veteran build: from any draft, 70%+ of its traps run on wire and it clears the exact night (30 zombies, its own seed)', async () => {
    const { draftedKit, withBattery } = await import('@shared/build/draft');
    const { createSim, step, buildSchedule } = await import('@shared/sim');
    const total = demoDay.spawns.zombies.reduce((a, g) => a + g.count, 0);
    // (the bit patterns are read lowest round first: 0b1100110 is picks 0110011, one of the tight ones)
    for (const m of [0, 0b0000110, 0b1100110, 0b1110010, 0b1010101, 0b0110011, 0b1111111]) {
      const picks = [0, 1, 2, 3, 4, 5, 6].map((i) => ((m >> i) & 1) as 0 | 1);
      const k = draftedKit(demoDay.draft!, picks);
      const day = { ...demoDay, kit: withBattery(k.kit), materials: k.materials };
      const gen = generateDefence(day, emptyContraption(), total, { exact: true, firstWin: true, wired: true });
      let r = gen.next();
      while (!r.done) r = gen.next();
      expect(r.value.done).toBe(true);
      expect(wiredShare(day, r.value.c)).toBeGreaterThanOrEqual(WIRED_SHARE);
      const left = remaining(day, r.value.c);
      for (const n of Object.values(left.parts)) expect(n).toBeGreaterThanOrEqual(0);
      // and the real night, played as the game plays it, is a win
      const st = createSim(day, r.value.c, { schedule: buildSchedule(day.spawns) });
      while (st.outcome === 'running') step(st);
      expect(st.outcome).toBe('won');
    }
  }, 120_000);
  it('keeps the house where it already is', () => {
    const v = finish({ ...emptyContraption(), house: { x: 9, y: 9 } }, 20);
    expect(v.c.house).toEqual({ x: 9, y: 9 });
  }, 120_000);
});
