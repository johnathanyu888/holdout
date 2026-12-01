// Checks that every night can be held with the drafts of players who haven't got every part yet
// (see src/shared/unlocks.ts). Slow: UNL_SHARD=0 UNL_OF=3 and so on. Writes what can't be to _unlocks.txt.
//   npx vitest run --config vitest.calendar.config.ts scripts/unlocks.test.ts
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateDefence } from '@shared/build/generate';
import { dayForNight } from '@shared/demo/days';
import { playerDay } from '@shared/run';
import { HOUSE_FIXED, homeFor } from '@shared/build/home';
import { emptyContraption } from '@shared/types/build';

const shard = Number(process.env.UNL_SHARD ?? 0);
const of = Number(process.env.UNL_OF ?? 1);

it('unlocks', () => {
  for (let n = Number(process.env.UNL_FROM ?? 1); n <= Number(process.env.UNL_TO ?? 45); n++) {
    if (n % of !== shard) continue;
    for (const [level, masks] of (process.env.UNL_LEVELS ? JSON.parse(process.env.UNL_LEVELS) : [[0, [0, 31, 10, 21]], [1, [0, 31]], [2, [10, 21]], [3, [21]], [4, [10]]]) as [number, number[]][])
      for (const mask of masks)
        for (let v = 0; v < 3; v++) {
          const base = dayForNight(n, v);
          const day = playerDay(base, [0, 1, 2, 3, 4].map((i) => ((mask >> i) & 1) as 0 | 1), [], [], level);
          const total = base.spawns.zombies.reduce((a, g) => a + g.count, 0);
          const gen = generateDefence(day, { ...emptyContraption(), house: level < HOUSE_FIXED ? homeFor(n, day) : null }, total, { exact: true, firstWin: true, wired: true });
          const t = Date.now();
          let r = gen.next();
          while (!r.done && Date.now() - t < 60_000) r = gen.next();
          if (!r.done || !r.value.report.won) appendFileSync('_unlocks.txt', `night ${n} wave ${v} level ${level} picks ${mask}\n`);
        }
    appendFileSync('_unlocks.txt', `done ${n}\n`);
  }
}, 7_200_000);
