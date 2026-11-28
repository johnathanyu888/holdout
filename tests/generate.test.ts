import { describe, expect, it } from 'vitest';
import { demoDay, sandboxDay } from '@shared/demo/demoDay';
import { buildSize, generateDefence, runWave } from '@shared/build/generate';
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
  it('keeps the house where it already is', () => {
    const v = finish({ ...emptyContraption(), house: { x: 9, y: 9 } }, 20);
    expect(v.c.house).toEqual({ x: 9, y: 9 });
  }, 120_000);
});
