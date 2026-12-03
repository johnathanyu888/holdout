import { describe, expect, it } from 'vitest';
import { practiceDay } from '../src/client/core/practice';
import { starter, switchedOn } from '@shared/build/starter';
import { placePart, placeWires, validate } from '@shared/build/rules';
import { SEEDS } from '@shared/demo/calendar';
import { dayForNight } from '@shared/demo/days';
import { createSim, step } from '@shared/sim';

describe('a new player’s practice', () => {
  for (let n = 1; n <= SEEDS.length; n++) {
    it(`can be built and won on night ${n}, with any voted wave`, () => {
      for (let variant = 0; variant < 3; variant++) {
        const base = dayForNight(n, variant);
        const before = structuredClone(base);
        const day = practiceDay(base);
        const first = starter(day);
        expect(first, `wave ${variant}`).not.toBeNull();
        const { build, saw, schedule } = first!;
        const initial = { ...build, parts: build.parts.filter(p => p.x !== saw.x || p.y !== saw.y), wires: [] };
        expect(validate(day, initial)).toEqual([]);
        const placed = placePart(day, initial, 'saw_blade', saw.x, saw.y);
        expect(placed.ok).toBe(true);
        if (!placed.ok) throw new Error(placed.reason);
        const wired = placeWires(day, placed.c, build.wires);
        expect(wired.ok).toBe(true);
        if (!wired.ok) throw new Error(wired.reason);
        expect(validate(day, wired.c)).toEqual([]);
        for (const on of [false, true]) {
          const sim = createSim(day, on ? switchedOn({ ...first!, build: wired.c }) : wired.c, { schedule });
          for (let i = 0; i < 4000 && sim.outcome === 'running'; i++) step(sim);
          expect(sim.outcome).toBe(on ? 'won' : 'lost');
          if (on) expect(sim.stats.killed).toBe(3);
        }
        expect(base).toEqual(before);
      }
    }, 30_000);
  }
});
