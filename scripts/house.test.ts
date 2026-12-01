// Makes src/shared/demo/house.ts: the build generator's own build for each night of the
// calendar (first wave, first cards), so there's always something to watch. Run after calendar.test.ts.
//   npx vitest run --config vitest.calendar.config.ts scripts/house.test.ts
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateDefence } from '@shared/build/generate';
import { SEEDS } from '@shared/demo/calendar';
import { dayForNight } from '@shared/demo/days';
import { playerDay } from '@shared/run';
import { emptyContraption } from '@shared/types/build';

it('house', () => {
  const out = SEEDS.map((_, i) => {
    const base = dayForNight(i + 1, 0);
    const day = playerDay(base, [2, 1, 0], [], []);
    const total = base.spawns.zombies.reduce((a, g) => a + g.count, 0);
    let r: ReturnType<ReturnType<typeof generateDefence>['next']> | null = null;
    // (a circuit if it can be, any build if not)
    for (const wired of [true, false]) {
      const gen = generateDefence(day, emptyContraption(), total, { exact: true, firstWin: true, wired });
      r = gen.next();
      while (!r.done) r = gen.next();
      if (r.value.report.won) break;
    }
    if (!r?.value.report.won) console.log(`night ${i + 1} isn't held`);
    return `  '${JSON.stringify(r?.value.c)}',`;
  });
  writeFileSync(
    'src/shared/demo/house.ts',
    `// The house's own builds (made by scripts/house.test.ts with the build generator): one for each\n// night of the calendar, so there's always something to watch.\n\nexport const HOUSE = 'Holdout';\nexport const BUILDS: readonly string[] = [\n${out.join('\n')}\n];\n`,
  );
}, 3_600_000);
