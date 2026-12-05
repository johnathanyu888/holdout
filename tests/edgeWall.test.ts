import { describe, expect, it } from 'vitest';
import { createSim, step } from '@shared/sim';
import { buildSchedule } from '@shared/sim/core/spawn';
import { demoDay } from '@shared/demo/demoDay';
import { key } from '@shared/grid';
import type { Contraption } from '@shared/types/build';

describe('a wall on the edge tile they walk in from', () => {
  it('is beaten down, not walked into and stuck in', () => {
    const day = structuredClone(demoDay);
    const ins = [...new Map(buildSchedule(day.spawns).map((e) => [key(e.x, e.y), { x: e.x, y: e.y }])).values()];
    const c: Contraption = { house: { x: 9, y: 4 }, parts: [], wires: [], walls: ins.map((t) => ({ ...t, material: 'stone' as const })), nextId: 1 };
    const st = createSim({ ...day, materials: { wire: 0, wood: 0, stone: 40 } }, c);
    for (let i = 0; i < 400 && st.outcome === 'running'; i++) step(st);
    const hit = ins.filter((t) => (st.wallHp[key(t.x, t.y)] ?? 0) < 300);
    expect(hit.length).toBeGreaterThan(ins.length / 2);
  });
});
