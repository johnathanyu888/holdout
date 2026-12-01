import { describe, expect, it } from 'vitest';
import { LESSONS, type Lesson, lessonFree, lessonSim, lessonStep, lessonWorks } from '@shared/demo/lessons';
import { CRATES } from '@shared/unlocks';
import { homeFor } from '@shared/build/home';
import { SEEDS } from '@shared/demo/calendar';
import { dayForNight } from '@shared/demo/days';

const play = (l: Lesson, at?: { x: number; y: number } | null) => {
  const st = lessonSim(l, at);
  const log: string[] = [];
  while (st.outcome === 'running' && st.tick < 400) for (const e of lessonStep(l, st)) if (e.type === 'partFired' || e.type === 'death') log.push(`${st.tick}:${e.type}:${e.partId}`);
  return { st, log };
};

describe("the parts' own little fields", { timeout: 60_000 }, () => {
  it('there is one for every part in a crate', () => {
    for (const t of ['saw_blade', 'latch', ...CRATES.flat()]) expect(LESSONS[t]?.part.type).toBe(t);
  });
  for (const [type, l] of Object.entries(LESSONS))
    it(`${type}: it works, it is needed, and not just anywhere will do`, () => {
      const { st, log } = play(l);
      const ok: string[] = [];
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (lessonFree(l, x, y) && lessonWorks(l, { x, y })) ok.push(`${x},${y}`);
      const without = play(l, null).st;
      if (process.env.SHOW) console.log(type, st.outcome, st.tick, log.slice(0, 9).join(' '), 'without:', without.outcome, 'works at', ok.join(' '));
      expect(st.outcome).toBe('won');
      expect(st.tick).toBeLessThan(140);
      expect(without.outcome).toBe('lost');
      expect(ok).toContain(`${l.part.x},${l.part.y}`);
      expect(ok.length).toBeLessThan(16);
    });
});

describe("a first night's house", () => {
  it('has somewhere to stand every night, near the inlet', () => {
    for (let n = 1; n <= SEEDS.length; n++) {
      const day = dayForNight(n, 0);
      const h = homeFor(n, day);
      expect(h, `night ${n}`).not.toBeNull();
      expect(Math.hypot(h!.x - day.inlet.x, h!.y - day.inlet.y)).toBeLessThan(6);
    }
  });
});
