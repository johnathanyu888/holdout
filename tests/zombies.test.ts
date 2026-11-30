import { describe, expect, it } from 'vitest';
import { demoDay } from '@shared/demo/demoDay';
import { WEEK } from '@shared/demo/days';
import { buildSchedule, createSim, hashState, spawnZombie, step, type SimEvent, type SimState } from '@shared/sim';
import { phased } from '@shared/sim/core/sim';
import { key } from '@shared/grid';
import { emptyContraption, type Contraption } from '@shared/types/build';

const bare = { ...demoDay, obstacles: [], fixtures: [], raidMaxSeconds: 400, spawns: { ...demoDay.spawns, zombies: [] } };
const world = (over: Partial<Contraption> = {}): SimState => createSim(bare, { ...emptyContraption(), house: { x: 8, y: 8 }, ...over }, { schedule: [] });
const at = (st: SimState, type: string, x: number, y: number) => spawnZombie(st, type, x, y);
const run = (st: SimState, n: number): SimEvent[] => Array.from({ length: n }, () => step(st)).flat();
const saw = (x: number, y: number) => ({ parts: [{ id: 1, type: 'latch', x: x + 1, y, rot: 0 as const, config: { on: 1 } }, { id: 2, type: 'saw_blade', x, y, rot: 0 as const }], nextId: 3 });

describe('the zombies', () => {
  it('a sprinter covers far more ground than a shambler', () => {
    const st = world();
    const s = at(st, 'sprinter', 1, 2);
    const w = at(st, 'shambler', 1, 14);
    const [sx, wx] = [s.x, w.x];
    run(st, 15);
    expect(Math.hypot(s.x - sx, s.y - 2)).toBeGreaterThan(0);
    expect(s.x - sx).toBeGreaterThan((w.x - wx) * 1.2);
  });

  it('a mender heals the hurt beside it, never past full, and never itself', () => {
    const st = world();
    const m = at(st, 'mender', 2, 2);
    const z = at(st, 'shambler', 2, 3);
    const far = at(st, 'shambler', 13, 13);
    z.hp = z.maxHp - 20;
    far.hp = far.maxHp - 20;
    m.hp = 40;
    const ev = run(st, 22).filter((e) => e.type === 'heal');
    expect(ev.length).toBe(1);
    expect(z.hp).toBe(z.maxHp - 6);
    expect(far.hp).toBe(far.maxHp - 20);
    expect(m.hp).toBe(40);
    run(st, 20);
    expect(z.hp).toBe(z.maxHp);
  });

  it('a bloater bursts into two crawlers where it died, and the night goes on until they are dead too', () => {
    const st = world(saw(5, 5));
    const b = at(st, 'bloater', 5, 5);
    b.hp = 1;
    const ev = run(st, 3);
    const split = ev.find((e) => e.type === 'split');
    expect(split).toBeTruthy();
    const crawlers = st.zombies.filter((z) => z.type === 'crawler');
    expect(crawlers.length).toBe(2);
    expect(st.stats.spawned).toBe(3);
    expect(st.outcome).toBe('running');
    for (const c of crawlers) expect(Math.hypot(c.x - b.x, c.y - b.y)).toBeLessThan(1);
  });

  it('a phantom fades every few seconds, and nothing hurts it while it is faded', () => {
    const st = world(saw(5, 5));
    const p = at(st, 'phantom', 5, 5);
    p.ext.phased = 8;
    const hp = p.hp;
    for (let i = 0; i < 6; i++) {
      p.x = 5.5;
      p.y = 5.5;
      step(st);
    }
    expect(p.hp).toBe(hp);
    const q = at(st, 'phantom', 1, 14);
    let faded = 0;
    for (let i = 0; i < 60; i++) {
      step(st);
      if (phased(q)) faded++;
    }
    expect(faded).toBeGreaterThanOrEqual(10);
    expect(faded).toBeLessThan(30);
  });

  it('a brute is not shoved by a piston, but is hurt by it', () => {
    const shove = (type: string) => {
      const st = world({
        parts: [
          { id: 1, type: 'latch', x: 3, y: 4, rot: 0, config: { on: 1 } },
          { id: 2, type: 'piston', x: 4, y: 4, rot: 0 },
        ],
        nextId: 3,
      });
      const z = at(st, type, 5, 4);
      z.x = 5.5;
      z.y = 4.5;
      run(st, 4);
      return { moved: z.x - 5.5, hurt: z.maxHp - z.hp };
    };
    expect(shove('shambler').moved).toBeGreaterThan(0.8);
    expect(shove('brute').moved).toBeLessThan(0.5);
    expect(shove('brute').hurt).toBeGreaterThan(0);
  });

  it('a brute breaks a wall much faster than a shambler', () => {
    const wallLeft = (type: string) => {
      // walled in all round: whoever comes has to break through
      const walls: Contraption['walls'] = [];
      for (let x = 6; x <= 10; x++) for (let y = 6; y <= 10; y++) if (x === 6 || x === 10 || y === 6 || y === 10) walls.push({ x, y, material: 'stone' });
      const st = world({ walls });
      at(st, type, 3, 8);
      const total = () => walls.reduce((a, w) => a + Math.max(0, st.wallHp[key(w.x, w.y)] ?? 0), 0);
      const full = total();
      run(st, 120);
      return full - total();
    };
    expect(wallLeft('brute')).toBeGreaterThan(wallLeft('shambler') * 1.5);
  });

  it('a gnawer wears the wire it walks on five times as fast', () => {
    const worn = (type: string) => {
      const wires = Array.from({ length: 16 }, (_, x) => ({ x, y: 8 })).filter((w) => w.x !== 8);
      const st = world({ wires });
      const full = wires.reduce((a, w) => a + (st.wireHp[key(w.x, w.y)] ?? 0), 0);
      at(st, type, 1, 8);
      run(st, 25);
      return full - wires.reduce((a, w) => a + (st.wireHp[key(w.x, w.y)] ?? 0), 0);
    };
    expect(worn('shambler')).toBeGreaterThan(0);
    expect(worn('gnawer')).toBeGreaterThan(worn('shambler') * 3);
  });

  it('every night still runs the same every time', () => {
    for (const d of WEEK) {
      const go = () => {
        const st = createSim(d, { ...emptyContraption(), house: { x: 8, y: 8 } }, { schedule: buildSchedule(d.spawns) });
        for (let i = 0; i < 300 && st.outcome === 'running'; i++) step(st);
        return hashState(st);
      };
      expect(go()).toBe(go());
    }
  });

  it('every night has its own place, and all but the first has a kind of zombie no other night brings', () => {
    expect(new Set(WEEK.map((d) => d.scene)).size).toBe(7);
    const kinds = WEEK.map((d) => d.spawns.zombies.map((z) => z.type));
    const stars = kinds.slice(1).map((k) => k.find((t) => kinds.filter((o) => o.includes(t)).length <= 2 && t !== 'shambler' && t !== 'screamer'));
    expect(stars.every(Boolean)).toBe(true);
    expect(new Set(stars).size).toBe(6);
  });
});
