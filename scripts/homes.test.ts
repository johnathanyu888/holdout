// Finds where the house stands on a player's first nights (HOMES in src/shared/demo/calendar.ts):
// for each night, the tile nearest the inlet from which every wave can be held with the first
// kits. Slow: HOM_SHARD=0 HOM_OF=3 and so on. Writes "night x y" to _homes.txt.
//   npx vitest run --config vitest.calendar.config.ts scripts/homes.test.ts
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateDefence } from '@shared/build/generate';
import { checkHouse } from '@shared/build/rules';
import { dayForNight } from '@shared/demo/days';
import { GRID, edgeDistance } from '@shared/grid';
import { playerDay } from '@shared/run';
import { emptyContraption } from '@shared/types/build';

const shard = Number(process.env.HOM_SHARD ?? 0);
const of = Number(process.env.HOM_OF ?? 1);
const CASES: [number, number][] = [[0, 0], [0, 31], [1, 0], [1, 31], [0, 10], [0, 21], [1, 10], [1, 21]];

function holds(n: number, house: { x: number; y: number }): boolean {
  for (const [level, mask] of CASES)
    for (let v = 0; v < 3; v++) {
      const base = dayForNight(n, v);
      const day = playerDay(base, [0, 1, 2, 3, 4].map((i) => ((mask >> i) & 1) as 0 | 1), [], [], level);
      if (checkHouse(day, emptyContraption(), house.x, house.y)) return false;
      const total = base.spawns.zombies.reduce((a, g) => a + g.count, 0);
      const won = [true, false].some((wired) => {
        const gen = generateDefence(day, { ...emptyContraption(), house }, total, { exact: true, firstWin: true, wired });
        const t = Date.now();
        let r = gen.next();
        while (!r.done && Date.now() - t < 12_000) r = gen.next();
        return !!r.done && r.value.report.won;
      });
      if (!won) return false;
    }
  return true;
}

it('homes', () => {
  for (let n = Number(process.env.HOM_FROM ?? 1); n <= Number(process.env.HOM_TO ?? 45); n++) {
    if (n % of !== shard) continue;
    const { inlet } = dayForNight(n, 0);
    const spots: { x: number; y: number; d: number }[] = [];
    for (let y = 0; y < GRID; y++)
      for (let x = 0; x < GRID; x++) {
        const d = Math.hypot(x - inlet.x, y - inlet.y);
        if (d >= 2 && edgeDistance(x, y) >= 2) spots.push({ x, y, d });
      }
    spots.sort((a, b) => a.d - b.d);
    const got = spots.slice(0, 70).find((s) => holds(n, s));
    appendFileSync('_homes.txt', got ? `${n} ${got.x} ${got.y} ${got.d.toFixed(1)}\n` : `${n} none\n`);
  }
}, 20_000_000);
