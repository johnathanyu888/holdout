// Balance report: can today's kit clear the day's wave, and how? Not part of
// `npm test` (its own config); run with `npm run balance`. Environment:
//   BALANCE_ZOMBIES  wave size (default: the demo day's zombie count)
// Prints the generator's smallest winning build (or its best try), then replays
// it and lists how worn every part ended up, so you can see which traps carry
// the raid and which numbers are tight.

import { it } from 'vitest';
import { demoDay, sandboxDay } from '@shared/demo/demoDay';
import { buildSize, generateDefence, waveDay } from '@shared/build/generate';
import { buildSchedule, createSim, partDef, hasPartDef, step } from '@shared/sim';
import { emptyContraption } from '@shared/types/build';
import { GRID } from '@shared/grid';

const n = Number(process.env.BALANCE_ZOMBIES) || demoDay.spawns.zombies.reduce((a, g) => a + g.count, 0);

it(`balance report: today's kit vs ${n} zombies`, () => {
  const day = { ...sandboxDay, kit: { ...demoDay.kit }, materials: { ...demoDay.materials }, spawns: { ...sandboxDay.spawns, zombies: demoDay.spawns.zombies } };
  const t0 = Date.now();
  const gen = generateDefence(day, emptyContraption(), n);
  const stages = new Map<string, number>();
  let r = gen.next();
  while (!r.done) {
    stages.set(r.value.stage, Math.max(stages.get(r.value.stage) ?? 0, r.value.report.killed));
    r = gen.next();
  }
  const v = r.value;
  const lines: string[] = [];
  lines.push(`== Balance: today's kit vs ${n} zombies ==`);
  lines.push(`kit: ${JSON.stringify(day.kit)}  materials: ${JSON.stringify(day.materials)}`);
  lines.push(`result: ${v.done ? 'CLEARS IT' : 'CANNOT CLEAR IT'} (best ${v.report.killed}/${n}), ${v.attempt} sim runs, ${Date.now() - t0} ms`);
  lines.push('best kills per layout tried:');
  for (const [k, kills] of stages) lines.push(`  ${k.padEnd(26)} ${kills}`);
  const count = (t: string) => v.c.parts.filter((p) => p.type === t).length;
  const types = [...new Set(v.c.parts.map((p) => p.type))];
  lines.push(`build: ${buildSize(v.c)} things: ${types.map((t) => `${count(t)} ${t}`).join(', ')}, ${v.c.walls.length} walls, ${v.c.wires.length} wire`);

  // the map: H house, S saw, K spikes, P plate, L lever, B battery, R repeater, T piston, # wall, - wire
  const glyph: Record<string, string> = { saw_blade: 'S', spike_floor: 'K', pressure_plate: 'P', latch: 'L', battery: 'B', delay: 'R', piston: 'T' };
  for (let y = 0; y < GRID; y++) {
    let row = '  ';
    for (let x = 0; x < GRID; x++) {
      const p = v.c.parts.find((q) => q.x === x && q.y === y);
      row += v.c.house?.x === x && v.c.house?.y === y ? 'H' : p ? (glyph[p.type] ?? 'p') : v.c.walls.some((w) => w.x === x && w.y === y) ? '#' : v.c.wires.some((w) => w.x === x && w.y === y) ? '-' : '.';
    }
    lines.push(row);
  }

  // replay it: how worn did each part get?
  if (v.c.house) {
    const d = waveDay(day, n);
    const st = createSim(d, v.c, { schedule: buildSchedule(d.spawns) });
    while (st.outcome === 'running') step(st);
    lines.push(`replay: ${st.outcome} at ${(st.tick / 10).toFixed(1)}s, ${st.stats.killed} killed`);
    for (const p of st.parts) {
      const dur = hasPartDef(p.type) ? partDef(p.type).durability : undefined;
      if (!dur) continue;
      const pct = Math.round((100 * (p.s.wear ?? 0)) / dur);
      lines.push(`  ${p.type.padEnd(12)} at ${p.x},${p.y}  wear ${String(pct).padStart(3)}%${p.s.worn ? '  WORN OUT' : ''}`);
    }
  }
  console.log(lines.join('\n'));
}, 300_000);
