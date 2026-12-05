import { describe, expect, it } from 'vitest';
import { WALL_HP, createSim, step } from '@shared/sim';
import { demoDay } from '@shared/demo/demoDay';
import { key } from '@shared/grid';
import type { Contraption } from '@shared/types/build';

const build = (): Contraption => ({ house: { x: 8, y: 8 }, parts: [], wires: [], walls: [{ x: 5, y: 5, material: 'wood' }], nextId: 1 });
const day = () => ({ ...structuredClone(demoDay), materials: { wire: 0, wood: 3, stone: 0 } });

describe('mending walls in the raid', () => {
  it('a spare block puts a hit or knocked-down wall back, and is used up', () => {
    const st = createSim(day(), build());
    expect(st.spare).toEqual({ wood: 2, stone: 0 });
    const k = key(5, 5);
    st.wallHp[k] = 10;
    st.commands.push({ kind: 'mend', x: 5, y: 5 });
    step(st);
    expect(st.wallHp[k]).toBe(WALL_HP.wood);
    expect(st.spare.wood).toBe(1);
    // knocked down: it comes back as the same wall
    st.wallHp[k] = 0;
    st.wallMat[k] = null;
    st.commands.push({ kind: 'mend', x: 5, y: 5 });
    step(st);
    expect(st.wallMat[k]).toBe('wood');
    expect(st.spare.wood).toBe(0);
    // none left: nothing happens
    st.wallHp[k] = 10;
    st.commands.push({ kind: 'mend', x: 5, y: 5 });
    step(st);
    expect(st.wallHp[k]).toBe(10);
  });

  it('only mends walls the player built', () => {
    const st = createSim(day(), build());
    st.commands.push({ kind: 'mend', x: 2, y: 2 });
    step(st);
    expect(st.spare.wood).toBe(2);
  });
});
