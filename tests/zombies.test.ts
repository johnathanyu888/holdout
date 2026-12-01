import { describe, expect, it } from 'vitest';
import { demoDay } from '@shared/demo/demoDay';
import { WEEK } from '@shared/demo/days';
import { buildSchedule, createSim, hashState, powerPreview, spawnZombie, step, type SimEvent, type SimState, inletMax } from '@shared/sim';
import { key } from '@shared/grid';
import { emptyContraption, type Contraption } from '@shared/types/build';

const bare = { ...demoDay, obstacles: [], fixtures: [], raidMaxSeconds: 400, spawns: { ...demoDay.spawns, zombies: [] } };
const world = (over: Partial<Contraption> = {}): SimState => createSim(bare, { ...emptyContraption(), house: { x: 8, y: 8 }, ...over }, { schedule: [] });
const at = (st: SimState, type: string, x: number, y: number) => spawnZombie(st, type, x, y);
const run = (st: SimState, n: number): SimEvent[] => Array.from({ length: n }, () => step(st)).flat();
const saw = (x: number, y: number) => ({ parts: [{ id: 1, type: 'latch', x: x + 1, y, rot: 0 as const, config: { on: 1 } }, { id: 2, type: 'saw_blade', x, y, rot: 0 as const }], nextId: 3 });

describe('the zombies', () => {
  it('a sprinter digs in, then bolts: faster than anything, spikes or not', () => {
    const st = world();
    const z = at(st, 'sprinter', 1, 2);
    let dug = 0;
    let bolted = 0;
    let best = 0;
    for (let i = 0; i < 60; i++) {
      const [x, y] = [z.x, z.y];
      const ev = step(st);
      if ((z.ext.wind ?? 0) > 0) dug++;
      if (ev.some((e) => e.type === 'ability' && e.name === 'bolt')) bolted++;
      best = Math.max(best, Math.hypot(z.x - x, z.y - y));
    }
    expect(dug).toBeGreaterThan(2);
    expect(bolted).toBeGreaterThan(0);
    expect(best).toBeGreaterThan(0.25); // over 2.5 tiles a second
  });

  it('a mender heals the hurt near it, never past full, and never itself', () => {
    const st = world();
    const m = at(st, 'mender', 2, 2);
    const z = at(st, 'shambler', 2, 3);
    const far = at(st, 'shambler', 13, 13);
    z.hp = z.maxHp - 30;
    far.hp = far.maxHp - 20;
    m.hp = 40;
    let healed = 0;
    for (let i = 0; i < 40; i++) healed += step(st).filter((e) => e.type === 'heal').length;
    expect(healed).toBeGreaterThan(0);
    expect(z.hp).toBe(z.maxHp);
    expect(far.hp).toBe(far.maxHp - 20);
    expect(m.hp).toBe(40);
  });

  it('a bloater bursts into two crawlers and acid that eats the traps round it', () => {
    const st = world({ ...saw(5, 5), wires: [{ x: 5, y: 4 }] });
    const b = at(st, 'bloater', 5, 5);
    b.hp = 1;
    const ev = run(st, 4);
    expect(ev.find((e) => e.type === 'split')).toBeTruthy();
    expect(ev.find((e) => e.type === 'ability' && e.name === 'acid')).toBeTruthy();
    expect(st.zombies.filter((z) => z.type === 'crawler').length).toBe(2);
    expect(st.parts.find((p) => p.type === 'saw_blade')!.s.wear).toBeGreaterThanOrEqual(1200 * 0.06);
    // and the pool it leaves goes on eating, wires too
    const w0 = st.wireHp[key(5, 4)]!;
    for (const z of st.zombies) z.ext.stun = 99;
    run(st, 35);
    expect(st.pools).toHaveLength(0);
    expect(st.parts.find((p) => p.type === 'saw_blade')!.s.wear).toBeGreaterThanOrEqual(1200 * 0.23);
    expect(w0 - st.wireHp[key(5, 4)]!).toBeGreaterThanOrEqual(9);
    expect(st.stats.spawned).toBe(3);
    expect(st.outcome).toBe('running');
  });

  it('a phantom blinks two tiles on along its path, but never right up to the house', () => {
    const st = world();
    const p = at(st, 'phantom', 1, 8);
    const blinks: { x: number; y: number; tx?: number; ty?: number }[] = [];
    for (let i = 0; i < 75 && st.outcome === 'running'; i++) for (const e of step(st)) if (e.type === 'ability' && e.name === 'blink') blinks.push(e);
    expect(blinks.length).toBeGreaterThan(0);
    for (const b of blinks) {
      expect(Math.hypot(b.tx! - b.x, b.ty! - b.y)).toBeGreaterThan(1.2);
      expect(Math.max(Math.abs(Math.floor(b.tx!) - 8), Math.abs(Math.floor(b.ty!) - 8))).toBeGreaterThanOrEqual(3);
    }
    expect(p.type).toBe('phantom');
  });

  it('a phantom never blinks onto a spot another zombie died on', () => {
    const where = (mark: boolean) => {
      const st = world();
      const p = at(st, 'phantom', 1, 8);
      if (mark) {
        const d = at(st, 'shambler', 3, 8);
        d.hp = 1;
        d.ext.burn = 1; // (dies at once, on the tile it'd land on)
        step(st);
        st.zombies = st.zombies.filter((z) => z === p);
        Object.assign(p, { x: 1.5, y: 8.5 });
        p.ext.wary = 0;
      }
      p.ext.cd = 99;
      const e = step(st).find((x) => x.type === 'ability' && x.name === 'blink');
      return e && e.type === 'ability' ? [Math.floor(e.tx!), Math.floor(e.ty!)].join() : null;
    };
    expect(where(false)).toBe('3,8');
    expect(where(true)).not.toBe('3,8');
  });

  it('a brute smashes the ground: traps near it stop for a while, and walls crack', () => {
    const st = world({ ...saw(5, 5), walls: [{ x: 4, y: 4, material: 'stone' }] });
    const z = at(st, 'brute', 5, 4);
    z.ext.cd = 49;
    const wall = st.wallHp[key(4, 4)]!;
    const ev = run(st, 1);
    expect(ev.find((e) => e.type === 'ability' && e.name === 'smash')).toBeTruthy();
    const sawPart = st.parts.find((p) => p.type === 'saw_blade')!;
    expect(sawPart.s.jam).toBeGreaterThan(10);
    expect(st.wallHp[key(4, 4)]!).toBeLessThan(wall);
    run(st, 2);
    expect(sawPart.active).toBe(false);
    at(st, 'shambler', 14, 14);
    z.dead = true;
    run(st, 30);
    expect(sawPart.active).toBe(true);
  });

  it('a gnawer stops and bites the wire beside it, twice at most, and a live wire shocks it', () => {
    const wires = Array.from({ length: 5 }, (_, i) => ({ x: 4 + i, y: 4 }));
    const st = world({ parts: [{ id: 1, type: 'latch', x: 3, y: 4, rot: 0, config: { on: 1 } }], wires, nextId: 2, house: { x: 13, y: 13 } });
    const z = at(st, 'gnawer', 5, 5);
    z.ext.cd = 99;
    const sum = () => wires.reduce((a, w) => a + (st.wireHp[key(w.x, w.y)] ?? 0), 0);
    const full = sum();
    let bites = 0;
    let live = 0;
    for (let i = 0; i < 80; i++) for (const e of step(st)) if (e.type === 'ability' && e.name === 'bite') (bites++, e.live && live++);
    expect(bites).toBeGreaterThan(0);
    expect(bites).toBeLessThanOrEqual(2);
    expect(live).toBe(bites);
    expect(full - sum()).toBeGreaterThanOrEqual(9 * bites);
    expect(full - sum()).toBeLessThan(15 * bites + 20); // (with what its feet do)
    expect(z.maxHp - z.hp).toBe(40 * bites);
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

  it('a brood hatches four crawlers, a riot takes half till its plates are off, a digger goes under', () => {
    const st = world({ parts: [{ id: 1, type: 'latch', x: 4, y: 5, rot: 0, config: { on: 1 } }, { id: 2, type: 'saw_blade', x: 5, y: 5, rot: 0 }], nextId: 3 });
    const hold = (z: { x: number; y: number; dead: boolean }, n: number) => {
      for (let i = 0; i < n && !z.dead; i++) {
        z.x = 5.5;
        z.y = 5.5;
        step(st);
      }
    };
    const b = at(st, 'brood', 5, 5);
    hold(b, 60);
    expect(b.dead).toBe(true);
    expect(st.zombies.filter((z) => z.type === 'crawler' && !z.dead).length).toBe(4);
    st.zombies.length = 0;
    const plain = at(st, 'shambler', 5, 5);
    hold(plain, 6);
    const took = plain.maxHp - plain.hp;
    st.zombies.length = 0;
    const r = at(st, 'riot', 5, 5);
    hold(r, 6);
    expect(r.maxHp - r.hp).toBeLessThan(took * 0.62);
    r.hp = r.maxHp * 0.5; // plates off
    const before = r.hp;
    hold(r, 6);
    expect(before - r.hp).toBeGreaterThan(took * 0.85);
    st.zombies.length = 0;
    const d = at(st, 'digger', 2, 2);
    let under = 0;
    let hit = 0;
    for (let i = 0; i < 120 && !d.dead; i++) {
      const was = d.ext.under ?? 0;
      const hp = d.hp;
      if (was) {
        d.x = 5.5;
        d.y = 5.5;
        under++;
      }
      step(st);
      if (was > 1 && d.hp < hp) hit++;
    }
    expect(under).toBeGreaterThan(8);
    expect(hit).toBe(0);
  });

  it("a night's quirk changes the rule it says", () => {
    const of = (id?: string) => ({ ...bare, ...(id ? { quirk: { id: id as never, name: '', text: '' } } : {}) });
    const make = (id?: string) => createSim(of(id), { ...emptyContraption(), house: { x: 8, y: 8 } }, { schedule: [{ step: 0, x: 0, y: 8, type: 'shambler' }] });
    const z = (id?: string) => {
      const st = make(id);
      step(st);
      return st.zombies[0]!;
    };
    expect(z('frenzy').speed).toBeGreaterThan(z().speed);
    expect(z('frenzy').hp).toBeLessThan(z().hp);
    expect(z('thick').hp).toBeGreaterThan(z().hp);
    expect(z('mud').speed).toBeLessThan(z().speed);
    expect(make('moonlit').spells).toEqual({ lightning: 2, freeze: 2 });
    expect([inletMax(of()), inletMax(of('surge')), inletMax(of('blackout'))]).toEqual([3, 5, 0]);
  });
});

describe('the new traps', () => {
  const powered = (type: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0) => ({ parts: [{ id: 1, type: 'latch', x: x - 1, y, rot: 0 as const, config: { on: 1 } }, { id: 2, type, x, y, rot }], nextId: 3 });
  const hold = (st: SimState, z: { x: number; y: number }, x: number, y: number, n: number) => {
    const ev: SimEvent[] = [];
    for (let i = 0; i < n; i++) {
      z.x = x;
      z.y = y;
      ev.push(...step(st));
    }
    return ev;
  };

  it('a flamethrower burns what is in front of it (not beside or behind), and it burns on', () => {
    const st = world(powered('flame_vent', 4, 4));
    const a = at(st, 'brute', 6, 4);
    const back = at(st, 'shambler', 2, 2);
    for (let i = 0; i < 10; i++) {
      Object.assign(a, { x: 6.5, y: 4.5 });
      Object.assign(back, { x: 4.5, y: 2.5 });
      step(st);
    }
    expect(a.maxHp - a.hp).toBeGreaterThanOrEqual(25);
    expect(back.hp).toBe(back.maxHp);
    const hurt = a.hp;
    hold(st, a, 12.5, 12.5, 12);
    expect(hurt - a.hp).toBeGreaterThanOrEqual(5);
  });

  // a plate beside it, held down
  const onPlate = () => {
    const st = world({ parts: [{ id: 1, type: 'pressure_plate', x: 3, y: 4, rot: 0 }, { id: 2, type: 'crusher', x: 4, y: 4, rot: 0 }], nextId: 3 });
    st.parts.find((p) => p.id === 1)!.s.hold = 999;
    return st;
  };
  it('a crusher lands one huge blow on what is under it, then takes a while to rise', () => {
    const st = onPlate();
    const z = at(st, 'brute', 4, 4);
    hold(st, z, 4.5, 4.5, 20);
    expect(z.maxHp - z.hp).toBeGreaterThanOrEqual(100);
    expect(z.maxHp - z.hp).toBeLessThan(150);
    const st2 = onPlate();
    const s = at(st2, 'shambler', 4, 4);
    hold(st2, s, 4.5, 4.5, 6);
    expect(s.dead).toBe(true);
  });

  it('a crusher only works off a pressure plate: not a lever, a battery or the inlet', () => {
    const c = { ...emptyContraption(), house: { x: 8, y: 8 }, ...powered('crusher', 4, 4) };
    expect(powerPreview(bare, c).otherFed).not.toContain(2);
    const st = world(powered('crusher', 4, 4));
    const z = at(st, 'shambler', 4, 4);
    hold(st, z, 4.5, 4.5, 20);
    expect(z.hp).toBe(z.maxHp);
    // wired to the inlet: no
    const { x, y } = bare.inlet;
    const inlet = { ...emptyContraption(), house: { x: 8, y: 8 }, parts: [{ id: 1, type: 'crusher', x: x - 2, y, rot: 0 as const }], wires: [{ x: x - 1, y }], nextId: 2 };
    expect(powerPreview(bare, inlet).loaded).toEqual([]);
    // through a repeater from a plate: yes
    const rep = {
      ...emptyContraption(),
      house: { x: 8, y: 8 },
      parts: [
        { id: 1, type: 'pressure_plate', x: 2, y: 4, rot: 0 as const },
        { id: 2, type: 'delay', x: 4, y: 4, rot: 0 as const, config: { delay: 5, blink: 0 } },
        { id: 3, type: 'crusher', x: 5, y: 4, rot: 0 as const },
      ],
      wires: [{ x: 3, y: 4 }],
      nextId: 4,
    };
    expect(powerPreview(bare, rep).plateTrap).toEqual({ 1: 3 });
    const st2 = createSim(bare, rep, { schedule: [] });
    st2.parts.find((p) => p.id === 1)!.s.hold = 999;
    const s = at(st2, 'shambler', 5, 4);
    hold(st2, s, 5.5, 4.5, 20);
    expect(s.dead).toBe(true);
  });

  it('a pressure plate runs one trap only: the nearest, and another plate takes the next', () => {
    const saws = [
      { id: 2, type: 'saw_blade', x: 4, y: 4, rot: 0 as const },
      { id: 3, type: 'saw_blade', x: 6, y: 3, rot: 0 as const },
    ];
    const wires = [3, 4, 5, 6].map((y) => ({ x: 5, y }));
    const one = { ...emptyContraption(), house: { x: 12, y: 12 }, parts: [{ id: 1, type: 'pressure_plate', x: 4, y: 5, rot: 0 as const }, ...saws], wires, nextId: 9 };
    const pv = powerPreview(bare, one);
    expect(pv.plateTrap).toEqual({ 1: 2 });
    expect(pv.plateOver).toEqual([3]);
    const st = createSim(bare, one, { schedule: [] });
    st.parts.find((p) => p.id === 1)!.s.hold = 999;
    run(st, 3);
    expect(st.parts.find((p) => p.id === 2)!.active).toBe(true);
    expect(st.parts.find((p) => p.id === 3)!.active).toBe(false);
    const two = { ...one, parts: [...one.parts, { id: 4, type: 'pressure_plate', x: 6, y: 6, rot: 0 as const }] };
    expect(powerPreview(bare, two).plateTrap).toEqual({ 1: 2, 4: 3 });
    expect(powerPreview(bare, two).plateOver).toEqual([]);
  });

  it('a wrecking ball hits everyone round it and knocks them outward, but not a brute', () => {
    const st = world(powered('wrecking_ball', 5, 5));
    const z = at(st, 'screamer', 7, 5);
    const b = at(st, 'brute', 5, 3);
    const d0 = Math.hypot(7.5 - 5.5, 0);
    const ev = hold(st, z, 7.5, 5.5, 4).concat(run(st, 2));
    expect(ev.filter((e) => e.type === 'knock').length).toBe(2);
    expect(z.maxHp - z.hp).toBeGreaterThanOrEqual(40);
    expect(Math.hypot(z.x - 5.5, z.y - 5.5)).toBeGreaterThan(d0 + 0.5);
    expect(Math.hypot(b.x - 5.5, b.y - 5.5)).toBeLessThan(2.4);
  });

  it('a wrecking ball reaches as far as its chain is long, and hits harder the shorter it is', () => {
    const hit = (chain: number | undefined, x: number) => {
      const c: Partial<Contraption> = powered('wrecking_ball', 5, 5);
      c.parts = c.parts!.map((p) => (p.type === 'wrecking_ball' && chain !== undefined ? { ...p, config: { chain } } : p));
      const st = world(c);
      const z = at(st, 'brute', x, 5);
      hold(st, z, x + 0.5, 5.5, 8);
      return z.maxHp - z.hp;
    };
    expect(hit(1.5, 8)).toBe(0);
    expect(hit(2.5, 8)).toBe(0);
    expect(hit(3.5, 8)).toBeGreaterThan(0);
    expect(hit(1.5, 6)).toBeGreaterThan(hit(3.5, 6));
    expect(hit(undefined, 7)).toBe(hit(2.5, 7));
    // (a setting from outside that makes no sense is the nearest one there is)
    expect(hit(99, 13)).toBe(0);
    expect(hit(Number.NaN, 7)).toBe(hit(2.5, 7));
  });

  it('none of them do anything without power', () => {
    for (const type of ['flame_vent', 'crusher', 'wrecking_ball']) {
      const st = world({ parts: [{ id: 2, type, x: 4, y: 4, rot: 0 }], nextId: 3 });
      const z = at(st, 'shambler', 5, 4);
      hold(st, z, type === 'crusher' ? 4.5 : 5.8, 4.5, 15);
      expect(z.hp, type).toBe(z.maxHp);
    }
  });
});
