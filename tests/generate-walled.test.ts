import { expect, it } from 'vitest';
import { sandboxDay } from '@shared/demo/demoDay';
import { generateDefence } from '@shared/build/generate';
import type { Contraption } from '@shared/types/build';
const walled: Contraption = {
  house: { x: 10, y: 8 },
  parts: [],
  wires: [],
  walls: [[9, 9], [10, 9], [11, 9], [11, 8], [11, 7], [10, 7], [9, 7], [9, 8]].map(([x, y]) => ({ x: x!, y: y!, material: 'wood' as const })),
  nextId: 1,
};
it('clears a wave even when the house is walled in (no edge tiles built on)', () => {
  const gen = generateDefence(sandboxDay, walled, 30);
  let r = gen.next();
  while (!r.done) r = gen.next();
  expect(r.value.done).toBe(true);
}, 120000);
