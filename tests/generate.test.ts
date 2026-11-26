import { describe, expect, it } from 'vitest';
import { sandboxDay } from '@shared/demo/demoDay';
import { generateDefence, runWave } from '@shared/build/generate';
import { type Contraption, emptyContraption } from '@shared/types/build';

const empty: Contraption = emptyContraption();

describe('build generator', () => {
  it('builds up until the wave is cleared, and the build wins when run again', () => {
    const gen = generateDefence(sandboxDay, empty, 30);
    let r = gen.next();
    let attempts = 0;
    while (!r.done) {
      attempts++;
      r = gen.next();
    }
    expect(r.value.done).toBe(true);
    expect(runWave(sandboxDay, r.value.c, 30).won).toBe(true);
  }, 120_000);
});

describe('build generator with a house already placed', () => {
  it('keeps the house where it is and still clears 20 zombies', () => {
    const base: Contraption = { ...emptyContraption(), house: { x: 9, y: 9 } };
    const gen = generateDefence(sandboxDay, base, 20);
    let r = gen.next();
    while (!r.done) r = gen.next();
    expect(r.value.c.house).toEqual({ x: 9, y: 9 });
    expect(r.value.done).toBe(true);
  }, 120_000);
});
