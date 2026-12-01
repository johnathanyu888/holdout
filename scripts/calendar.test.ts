// Finds the calendar's seeds (src/shared/demo/calendar.ts): for each night, the first seed
// whose three waves can all be held from a spread of its drafts, and that has room for the
// practice circuit. Slow: run with CAL_SHARD=0 of CAL_OF=3 and so on, after a balance change.
//   npx vitest run --config vitest.calendar.config.ts
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { buildSize, generateDefence } from '@shared/build/generate';
import { starter } from '@shared/build/starter';
import { makeNight } from '@shared/demo/nightGen';
import { playerDay } from '@shared/run';
import { emptyContraption } from '@shared/types/build';

const NIGHTS = 45;
const MASKS = [0, 31, 10, 21, 6, 25];
const shard = Number(process.env.CAL_SHARD ?? 0);
const of = Number(process.env.CAL_OF ?? 1);

function tryNight(n: number, seed: number): number | null {
  const sizes: number[] = [];
  for (const mask of MASKS)
    for (let v = 0; v < 3; v++) {
      const base = makeNight(n, seed, v);
      const day = playerDay(base, [0, 1, 2, 3, 4].map((i) => ((mask >> i) & 1) as 0 | 1), [], []);
      if (mask === 0 && v === 0 && !starter(day)) return null;
      const total = base.spawns.zombies.reduce((a, g) => a + g.count, 0);
      const gen = generateDefence(day, emptyContraption(), total, { exact: true, firstWin: true, wired: true });
      let r = gen.next();
      const t = Date.now();
      while (!r.done && Date.now() - t < 12_000) r = gen.next();
      if (!r.done || !r.value.report.won) return null;
      sizes.push(buildSize(r.value.c));
    }
  sizes.sort((a, b) => a - b);
  return sizes[sizes.length >> 1] as number;
}

it('calendar', () => {
  for (let n = 1; n <= NIGHTS; n++) {
    if (n % of !== shard) continue;
    for (let seed = 1; seed < 60; seed++) {
      const par = tryNight(n, seed);
      if (par === null) continue;
      appendFileSync('_calendar.txt', `${n} ${seed} ${par}\n`);
      break;
    }
  }
}, 7_200_000);
