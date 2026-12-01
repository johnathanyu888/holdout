// Works out how much each way through the draft comes with (src/shared/amounts.ts): the least of
// its traps the build generator can hold a spread of nights with, and then some to spare (a lot
// at first, less with each night won). Ways that need more get more, so they're all about as easy.
// Slow: AMT_SHARD=0 AMT_OF=6 and so on. Writes "way least" to _amounts.txt; AMT_WRITE=1 makes the file.
//   npx vitest run --config vitest.calendar.config.ts scripts/amounts.test.ts
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { AMOUNTS } from '@shared/amounts';
import { HOUSE_FIXED, homeFor } from '@shared/build/home';
import { generateDefence } from '@shared/build/generate';
import { dayForNight } from '@shared/demo/days';
import { playerDay } from '@shared/run';
import { emptyContraption } from '@shared/types/build';
import { waysAt } from '@shared/unlocks';

const shard = Number(process.env.AMT_SHARD ?? 0);
const of = Number(process.env.AMT_OF ?? 1);
/** How much to spare, by level: 2 is twice what it takes (and never less, or more, than this). */
const LEAST = 1.15;
const MOST = 2.6;
const SPARE = [3.5, 3.2, 3, 2.9, 2.75, 2.65];
const STEPS = [0.35, 0.5, 0.65, 0.8, 1, 1.25, 1.6, 2, 2.6];

function holds(level: number, picks: number[], nights: number[]): boolean {
  return nights.every((n, i) => {
    const base = dayForNight(n, i % 3);
    const day = playerDay(base, picks, [], [], level);
    const total = day.spawns.zombies.reduce((a, g) => a + g.count, 0);
    return [true, false].some((wired) => {
      const gen = generateDefence(day, { ...emptyContraption(), house: level < HOUSE_FIXED ? homeFor(n, day) : null }, total, { exact: true, firstWin: true, wired });
      const t = Date.now();
      let r = gen.next();
      let won = false;
      while (!r.done && Date.now() - t < 9_000) {
        won ||= r.value.report.won || r.value.report.killed >= total;
        if (won) break;
        r = gen.next();
      }
      return won || (!!r.done && r.value.report.won);
    });
  });
}

it('amounts', () => {
  if (process.env.AMT_WRITE) {
    const rows = readFileSync('_amounts.txt', 'utf8').trim().split('\n').map((l) => l.split(' ') as [string, string]);
    const out = rows.sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([way, least]) => `  '${way}': ${Math.round(Math.max(LEAST, Math.min(MOST, Number(least) * (SPARE[Number(way[0])] as number))) * 100) / 100},`);
    writeFileSync(
      'src/shared/amounts.ts',
      `// How much of its traps each way through the draft comes with (times the usual: see unlocks.ts),\n// so that at each level they're all about as easy to hold with. Made by scripts/amounts.test.ts.\n\nexport const AMOUNTS: Record<string, number> = {\n${out.join('\n')}\n};\n`,
    );
    return;
  }
  const all = [0, 1, 2, 3, 4, 5].flatMap((level) => waysAt(level).map((w) => ({ level, ...w })));
  // (what's been done already isn't done again)
  const done = new Set(existsSync('_amounts.txt') ? readFileSync('_amounts.txt', 'utf8').split(/\s*\n/).map((l) => l.split(' ')[0]) : []);
  all.filter((w) => !done.has(w.way)).forEach(({ level, deal, picks, way }, i) => {
    if (i % of !== shard) return;
    const nights = level === 5 ? (deal === 0 ? [2, 4, 8] : [3, 5, 9]) : [3, 4, 8];
    let lo = 0;
    let hi = STEPS.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      AMOUNTS[way] = STEPS[mid] as number;
      if (holds(level, picks, nights)) hi = mid;
      else lo = mid + 1;
    }
    appendFileSync('_amounts.txt', `${way} ${STEPS[lo]}\n`);
  });
}, 20_000_000);
