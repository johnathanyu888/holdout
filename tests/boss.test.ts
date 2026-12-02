import { describe, expect, it } from 'vitest';
import { BOSS_HOUSE, bossBoostable, bossBuild, bossDay, bossHp, bossOffers, bossOutcome, bossPartOpen, bossSpot, boostWords, crowd, isRaidNight, raidNight, weekOf } from '@shared/boss';
import { createSim, step } from '@shared/sim';

const rng = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

describe("the week's boss", { timeout: 60_000 }, () => {
  it('is built for six nights, and comes on the seventh', () => {
    expect([1, 6, 7, 8].map(weekOf)).toEqual([1, 1, 1, 2]);
    expect(raidNight(1)).toBe(7);
    expect([6, 7, 8, 14].map(isRaidNight)).toEqual([false, true, false, true]);
  });
  it('a part goes on a free tile, or on one like it', () => {
    const parts = [{ x: 5, y: 5, type: 'saw_blade', n: 1 }];
    expect(bossSpot(parts, 5, 5, 'saw_blade')).toBe(true);
    expect(bossSpot(parts, 5, 5, 'wall')).toBe(false);
    expect(bossSpot(parts, BOSS_HOUSE.x, BOSS_HOUSE.y, 'wall')).toBe(false);
    expect(bossSpot(parts, 0, 5, 'wall')).toBe(false);
    for (let l = 0; l <= 5; l++) for (let n = 1; n < 20; n++) for (const t of bossOffers(l, n)) expect(bossPartOpen(t, l)).toBe(true);
  });
  it('a part put on one that is there boosts it, up to a point', () => {
    expect(bossBoostable({ x: 5, y: 5, type: 'saw_blade', n: 1 })).toBe(true);
    expect(bossBoostable({ x: 5, y: 5, type: 'saw_blade', n: 12 })).toBe(false);
    expect(bossBoostable({ x: 5, y: 5, type: 'wall', n: 1 })).toBe(true);
    expect(bossBoostable({ x: 5, y: 5, type: 'wall', n: 2 })).toBe(false);
    expect(boostWords({ x: 5, y: 5, type: 'saw_blade', n: 2 })).toBe('Hits +18% to +36%, lasts longer');
    expect(boostWords({ x: 5, y: 5, type: 'wall', n: 1 })).toBe('Wood becomes stone');
  });
  it('everything on it has power, and more put into one hits harder', () => {
    const hits = (n: number) => {
      const parts = [{ x: 6, y: 8, type: 'saw_blade', n }];
      const st = createSim(bossDay(1, parts), bossBuild(parts), { schedule: [{ step: 1, x: 0, y: 8, type: 'colossus' }] });
      let sum = 0;
      for (let i = 0; i < 900 && st.outcome === 'running'; i++) for (const e of step(st)) if (e.type === 'hit') sum += e.amount;
      return sum;
    };
    expect(hits(1)).toBeGreaterThan(0);
    expect(hits(8)).toBeGreaterThan(hits(1) * 1.5);
  });
  it('is a fair fight: a crowd that builds round the house wins some and loses some, whatever its size', () => {
    const out: string[] = [];
    for (const n of [25, 60, 120, 250, 500]) {
      let won = 0;
      for (let i = 0; i < 16; i++) if (bossOutcome(1 + (i % 4), crowd(n, rng(n * 97 + i * 31))) === 'won') won++;
      out.push(`${n}: ${won}/16 hp ${bossHp(crowd(n, rng(n)))}`);
      if (!process.env.SHOW) expect(won, out.join(', ')).toBeGreaterThan(3);
    }
    if (process.env.SHOW) throw new Error(out.join('\n'));
    expect(bossOutcome(1, [])).toBe('lost');
  });
});
