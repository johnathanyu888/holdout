// Checks that every night can be held with the drafts of players who haven't got every part yet
// (see src/shared/unlocks.ts). Slow: UNL_SHARD=0 UNL_OF=3 and so on. Writes what can't be to _unlocks.txt.
//   npx vitest run --config vitest.calendar.config.ts scripts/unlocks.test.ts
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateDefence } from '@shared/build/generate';
import { dayForNight } from '@shared/demo/days';
import { playerDay } from '@shared/run';
import { MAX_LEVEL, waysAt } from '@shared/unlocks';
import { HOUSE_FIXED, homeFor } from '@shared/build/home';
import { emptyContraption } from '@shared/types/build';

const shard = Number(process.env.UNL_SHARD ?? 0);
const of = Number(process.env.UNL_OF ?? 1);

it('unlocks', () => {
  for (let n = Number(process.env.UNL_FROM ?? 1); n <= Number(process.env.UNL_TO ?? 45); n++) {
    if (n % of !== shard) continue;
    for (const level of [0, 1, 2, 3, 4, 5])
      for (const { picks, way } of waysAt(level).filter((w, i) => (level < MAX_LEVEL || w.deal === n % 2) && i % 5 === n % 5))
        for (let v = 0; v < 3; v++) {
          const base = dayForNight(n, v);
          const day = playerDay(base, picks, [], [], level);
          const total = day.spawns.zombies.reduce((a, g) => a + g.count, 0);
          const won = [true, false].some((wired) => {
            const gen = generateDefence(day, { ...emptyContraption(), house: level < HOUSE_FIXED ? homeFor(n, day) : null }, total, { exact: true, firstWin: true, wired });
            const t = Date.now();
            let r = gen.next();
            while (!r.done && Date.now() - t < 20_000) r = gen.next();
            return !!r.done && r.value.report.won;
          });
          if (!won) appendFileSync('_unlocks.txt', `night ${n} wave ${v} ${way}\n`);
        }
    appendFileSync('_unlocks.txt', `done ${n}\n`);
  }
}, 7_200_000);
