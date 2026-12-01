import { describe, expect, it } from 'vitest';
import { INLET, powerLinks } from '@shared/build/links';
import { suggestWires } from '@shared/build/suggest';
import { eraseAt, movePart, placePart, remaining } from '@shared/build/rules';
import { FIXTURE_ID_BASE } from '@shared/build/fixtures';
import { demoDay } from '@shared/demo/demoDay';
import { key } from '@shared/grid';
import { FIELD_INF, blinkerFloods, createSim, partDef, powerPreview, spawnZombie, step, type SimCtx, type SimEvent, type SimState } from '@shared/sim';
import { ROCK_HP } from '@shared/build/rocks';
import { emptyContraption, type Contraption, type PlacedPart } from '@shared/types/build';
import type { DayConfig } from '@shared/types/day';

const wires = (...ps: [number, number][]) => ps.map(([x, y]) => ({ x, y }));
const day = (inlet: { x: number; y: number }): DayConfig => ({ ...demoDay, inlet, raidMaxSeconds: 60, fixtures: [], obstacles: [] });
// One shambler walks in from the north down x = 12.5 to the house at (12, 14).
const one = [{ step: 0, x: 12, y: 0, type: 'shambler' }];
const build = (parts: PlacedPart[], w: { x: number; y: number }[], house = { x: 12, y: 14 }): Contraption => ({
  house,
  parts,
  wires: w,
  walls: [],
  nextId: 100,
});

function run(st: SimState, steps: number, each?: (st: SimState, ev: SimEvent[]) => void): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < steps && st.outcome === 'running'; i++) {
    const ev = step(st);
    all.push(...ev);
    each?.(st, ev);
  }
  return all;
}


describe('delay', () => {
  it('passes constant power on after its delay, refreshed to strength 10', () => {
    const c = build(
      [
        { id: 1, type: 'delay', x: 5, y: 3, rot: 0, config: { delay: 5 } },
        { id: 2, type: 'saw_blade', x: 7, y: 3, rot: 0 },
      ],
      wires([4, 3], [6, 3]),
    );
    const st = createSim(day({ x: 3, y: 3 }), c, { schedule: [] });
    const sawOnAt: number[] = [];
    run(st, 20, (s) => {
      if (s.parts[1]!.active) sawOnAt.push(s.tick);
    });
    expect(sawOnAt[0]).toBeGreaterThanOrEqual(6);
    expect(sawOnAt[0]).toBeLessThanOrEqual(8);
    expect(st.powerC[key(6, 3)]).toBe(9);
    // Directional: the delay never pushes power back into its input wire (the inlet's 6 gives 5 here).
    expect(st.powerC[key(4, 3)]).toBe(5);
  });
  it('is directional: power arriving on its output side does nothing', () => {
    const c = build(
      [
        { id: 1, type: 'delay', x: 5, y: 3, rot: 2 }, // turned around: input east, output west
        { id: 2, type: 'saw_blade', x: 7, y: 3, rot: 0 },
      ],
      wires([4, 3], [6, 3]),
    );
    const st = createSim(day({ x: 3, y: 3 }), c, { schedule: [] });
    run(st, 30);
    expect(st.parts[1]!.active).toBe(false);
  });
  it('shows up in the build preview: constant power through a delay reaches the saw', () => {
    const c = build(
      [
        { id: 1, type: 'delay', x: 5, y: 3, rot: 0 },
        { id: 2, type: 'saw_blade', x: 7, y: 3, rot: 0 },
      ],
      wires([4, 3], [6, 3]),
      { x: 12, y: 12 },
    );
    expect(powerPreview(day({ x: 3, y: 3 }), c).inputs.get(2)).toEqual({ c: 9, t: 0 });
  });
});

describe('delay: blink mode', () => {
  // inlet (3, 3) -> wire (4, 3) -> blinking delay (5, 3) -> wire (6, 3) -> part at (7, 3)
  const blinker = (d: number, target = 'spike_floor') =>
    build(
      [
        { id: 1, type: 'delay', x: 5, y: 3, rot: 0, config: { delay: d, blink: 1 } },
        { id: 2, type: target, x: 7, y: 3, rot: 0 },
      ],
      wires([4, 3], [6, 3]),
    );

  it('turns steady power into a beat: on d steps, off d steps, as ticks', () => {
    const st = createSim(day({ x: 3, y: 3 }), blinker(5), { schedule: [] });
    const out: string[] = [];
    run(st, 40, (s) => out.push(s.powerT[key(6, 3)]! > 0 ? '1' : '0'));
    expect(st.powerC[key(6, 3)]).toBe(0); // never steady power
    const beat = out.join('').replace(/^0+/, '');
    expect(beat.slice(0, 20)).toBe('11111000001111100000');
  });
  it('a spike floor fed by a blinker raises its spikes on every beat', () => {
    const st = createSim(day({ x: 3, y: 3 }), blinker(5), { schedule: [] });
    let ups = 0;
    let was = false;
    run(st, 60, (s) => {
      const on = s.parts[1]!.active;
      if (on && !was) ups++;
      was = on;
    });
    expect(ups).toBeGreaterThanOrEqual(5);
  });
  it('stops when its power goes away, and the build preview shows it as a blinker', () => {
    const c = blinker(10);
    expect(powerPreview(day({ x: 3, y: 3 }), c).inputs.get(2)).toEqual({ c: 0, t: 0 }); // no steady power downstream
    const pv = powerPreview(day({ x: 3, y: 3 }), c);
    const floods = blinkerFloods(c, pv);
    expect(floods).toHaveLength(1);
    expect(floods[0]!.steps).toBe(10);
    expect(floods[0]!.powerT[key(6, 3)]).toBe(9);
    // No inlet next to it: nothing blinks.
    const st = createSim(day({ x: 0, y: 15 }), c, { schedule: [] });
    run(st, 30);
    expect(st.parts[0]!.active).toBe(false);
  });
});

describe('spike floor', () => {
  it('on steady power it punches every second (35 at full power, 19 at the inlet\'s 5), and the zombie crosses at half speed', () => {
    const c = build([{ id: 1, type: 'spike_floor', x: 12, y: 5, rot: 0 }], wires([13, 5]));
    const st = createSim(day({ x: 14, y: 5 }), c, { schedule: one });
    let onTile = 0;
    const ev = run(st, 400, (s) => {
      const z = s.zombies[0];
      if (z && Math.floor(z.x) === 12 && Math.floor(z.y) === 5) onTile++;
    });
    const hits = ev.filter((e) => e.type === 'hit' && e.partId === 1);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect((hits[0] as { amount: number }).amount).toBe(19); // round(35 * 5 / 9)
    // A shambler crosses a tile in ~11 steps; at half speed it takes ~22.
    expect(onTile).toBeGreaterThanOrEqual(18);
  });
  it('a tick only punches once per cooldown', () => {
    // Drive the tick layer directly, with a zombie standing on it the whole time.
    const c = build([{ id: 1, type: 'spike_floor', x: 12, y: 5, rot: 0 }], wires([13, 5]));
    const st = createSim(day({ x: 1, y: 15 }), c, { schedule: [] });
    const p = st.parts[0]!;
    let punches = 0;
    for (let i = 0; i < 12; i++) {
      // rising edge every other step
      p.input = { c: 0, t: i % 2 === 0 ? 9 : 0 };
      const events: SimEvent[] = [];
      // call act through one sim-style ctx
      const z = { slowMul: 1, ext: {} } as unknown as SimState['zombies'][number];
      const ctx: SimCtx = { state: st, emit: (e) => events.push(e), zombiesOn: () => [z], damage: () => {}, wear: () => {} };
      partDef('spike_floor').act?.(ctx, p, p.input);
      if (events.some((e) => e.type === 'partFired')) punches++;
    }
    expect(punches).toBe(2); // at i = 0 and once the 10-step cooldown ends (i = 10)
  });
});

describe('map machines (broken Tesla coil)', () => {
  // A coil at (12, 6), wired straight to an inlet at (14, 6) through (13, 6):
  // the shambler walking down x = 12.5 passes right over it.
  const withCoil = (broken: boolean): DayConfig => ({
    ...day({ x: 14, y: 6 }),
    fixtures: [{ type: 'tesla_coil', x: 12, y: 6, rot: 0, broken, repairSeconds: 120 }],
  });
  const c = build([], wires([13, 6]));

  it('does nothing while broken', () => {
    const st = createSim(withCoil(true), c, { schedule: one });
    const ev = run(st, 400);
    expect(ev.filter((e) => e.type === 'zap')).toHaveLength(0);
  });
  it('once repaired it zaps zombies in reach (70 at full power, 39 on the inlet\'s 5)', () => {
    const st = createSim(withCoil(false), c, { schedule: one });
    const ev = run(st, 400);
    const zaps = ev.filter((e) => e.type === 'zap');
    expect(zaps.length).toBeGreaterThanOrEqual(1);
    const hits = ev.filter((e) => e.type === 'hit' && e.partId === FIXTURE_ID_BASE);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => (h as { amount: number }).amount === 39)).toBe(true);
  });
  it("can't be built on or removed", () => {
    const d = withCoil(true);
    expect(placePart(d, c, 'saw_blade', 12, 6)).toEqual({ ok: false, reason: 'A machine is here' });
    expect(eraseAt(d, c, 12, 6)).toEqual({ ok: false, reason: "You can't remove a machine on the map" });
    expect(eraseAt(d, c, 14, 6)).toEqual({ ok: false, reason: "You can't remove the power inlet" });
  });
});

describe('power inlet: weak and limited', () => {
  // inlet (3, 3), a wire east along y = 3, and four saws under it at strengths 5, 4, 3, 2.
  const four = build(
    [
      { id: 1, type: 'saw_blade', x: 4, y: 4, rot: 0 },
      { id: 2, type: 'saw_blade', x: 5, y: 4, rot: 0 },
      { id: 3, type: 'saw_blade', x: 6, y: 4, rot: 0 },
      { id: 4, type: 'saw_blade', x: 7, y: 4, rot: 0 },
    ],
    wires([4, 3], [5, 3], [6, 3], [7, 3]),
  );
  it('is strength 6 and powers only the 3 parts it reaches strongest', () => {
    const pv = powerPreview(day({ x: 3, y: 3 }), four);
    expect(pv.powerC[key(4, 3)]).toBe(5);
    expect(pv.loaded).toEqual([1, 2, 3]);
    const st = createSim(day({ x: 3, y: 3 }), four, { schedule: [] });
    run(st, 5);
    expect(st.parts.map((p) => p.active)).toEqual([true, true, true, false]);
  });
  it('sensor power has no limit: the 4th saw still runs on a plate', () => {
    const c = build([...four.parts, { id: 5, type: 'pressure_plate', x: 8, y: 4, rot: 0 }], [...four.wires, { x: 8, y: 3 }]);
    const st = createSim(day({ x: 3, y: 3 }), c, { schedule: [] });
    spawnZombie(st, 'shambler', 8, 4);
    st.zombies[0]!.speed = 0;
    run(st, 5);
    expect(st.parts[3]!.active).toBe(true); // saw 4 gets the plate's power
  });
  it('inlet power through a delay still counts toward the limit', () => {
    const c = build(
      [
        { id: 1, type: 'delay', x: 5, y: 3, rot: 0 },
        { id: 2, type: 'saw_blade', x: 7, y: 3, rot: 0 }, // fed by the delay at 9
        { id: 3, type: 'saw_blade', x: 3, y: 5, rot: 0 },
        { id: 4, type: 'saw_blade', x: 2, y: 4, rot: 0 },
        { id: 5, type: 'saw_blade', x: 4, y: 4, rot: 0 },
      ],
      wires([4, 3], [6, 3], [3, 4]),
    );
    const pv = powerPreview(day({ x: 3, y: 3 }), c);
    expect(pv.loaded[0]).toBe(2); // strongest first
    expect(pv.loaded).toHaveLength(3);
  });
});

describe('strength: damage and wear', () => {
  it('a part past its durability wears out and stops for the raid', () => {
    const c = build([{ id: 1, type: 'spike_floor', x: 12, y: 5, rot: 0 }], wires([13, 5]));
    const st = createSim(day({ x: 14, y: 5 }), c, { schedule: one });
    st.parts[0]!.s.wear = 895; // durability 900: the next punch (19 x 5/9 = 10.6 wear) finishes it
    const ev = run(st, 400);
    expect(ev.filter((e) => e.type === 'worn')).toEqual([{ type: 'worn', partId: 1 }]);
    expect(st.parts[0]!.active).toBe(false);
  });
  it('stronger power hits harder: a saw on a plate cuts 6 a step, on the inlet 3', () => {
    const plate = build(
      [
        { id: 1, type: 'pressure_plate', x: 12, y: 4, rot: 0 },
        { id: 2, type: 'saw_blade', x: 12, y: 5, rot: 0 },
      ],
      wires([11, 4], [11, 5]),
    );
    const a = run(createSim(day({ x: 1, y: 15 }), plate, { schedule: one }), 300);
    const amounts = a.filter((e) => e.type === 'hit' && e.partId === 2).map((e) => (e as { amount: number }).amount);
    expect(Math.max(...amounts)).toBe(6); // touching the plate: 10 - 1 = 9, so the full 6
    const inlet = build([{ id: 2, type: 'saw_blade', x: 12, y: 5, rot: 0 }], wires([13, 5]));
    const b = run(createSim(day({ x: 14, y: 5 }), inlet, { schedule: one }), 300);
    expect(b.find((e) => e.type === 'hit' && e.partId === 2)).toMatchObject({ amount: 3 }); // 6 x 5/9
  });
});

describe('piston', () => {
  it('shoves a zombie on the tile in front two tiles on when power arrives, and stuns it', () => {
    // piston (11, 5) facing east, powered by the inlet at (10, 4) through (11, 4)
    const c = build([{ id: 1, type: 'piston', x: 11, y: 5, rot: 0 }], wires([11, 4]));
    const st = createSim(day({ x: 10, y: 4 }), c, { schedule: [] });
    spawnZombie(st, 'shambler', 12, 5);
    const ev = step(st);
    expect(ev.some((e) => e.type === 'push')).toBe(true);
    expect(Math.floor(st.zombies[0]!.x)).toBe(14);
    // dazed: it doesn't move for a moment
    const x = st.zombies[0]!.x;
    const y = st.zombies[0]!.y;
    run(st, 5);
    expect(st.zombies[0]!.x).toBe(x);
    expect(st.zombies[0]!.y).toBe(y);
  });
  it('stopped short by a wall a tile on, it moves one and slams into it', () => {
    const c = { ...build([{ id: 1, type: 'piston', x: 11, y: 5, rot: 0 }], wires([11, 4])), walls: [{ x: 14, y: 5, material: 'stone' as const }] };
    const st = createSim(day({ x: 10, y: 4 }), c, { schedule: [] });
    spawnZombie(st, 'shambler', 12, 5);
    const ev = step(st);
    expect(Math.floor(st.zombies[0]!.x)).toBe(13);
    expect(ev.find((e) => e.type === 'hit')).toMatchObject({ amount: 17 }); // 30 x 5/9
  });
  it('slams a zombie into a wall instead of pushing it through', () => {
    const c = { ...build([{ id: 1, type: 'piston', x: 11, y: 5, rot: 0 }], wires([11, 4])), walls: [{ x: 13, y: 5, material: 'stone' as const }] };
    const st = createSim(day({ x: 10, y: 4 }), c, { schedule: [] });
    spawnZombie(st, 'shambler', 12, 5);
    const ev = step(st);
    expect(ev.some((e) => e.type === 'push')).toBe(false);
    expect(ev.find((e) => e.type === 'hit')).toMatchObject({ amount: 17 }); // 30 x 5/9
  });
});


describe('rocks', () => {
  const rocky: DayConfig = { ...day({ x: 1, y: 15 }), obstacles: [{ type: 'rock', x: 8, y: 8, clearSeconds: 30 }] };
  it("block building, wiring and erasing", () => {
    const c = build([], []);
    expect(placePart(rocky, c, 'saw_blade', 8, 8)).toEqual({ ok: false, reason: 'A rock is in the way' });
    expect(eraseAt(rocky, c, 8, 8)).toEqual({ ok: false, reason: 'Tap the rock to clear it' });
  });
  it('are solid to zombies', () => {
    const st = createSim(rocky, build([], []), { schedule: [] });
    expect(st.wallHp[key(8, 8)]).toBe(ROCK_HP);
    expect(st.field[key(8, 8)]).toBe(FIELD_INF);
  });
});

describe('piston on steady power', () => {
  it('fires on a zombie that walks onto the tile in front', () => {
    // piston (11, 5) facing east onto (12, 5), on the inlet at (10, 4) via (11, 4);
    // the shambler walks down x = 12.5 and gets shoved east to x = 14.
    const c = build([{ id: 1, type: 'piston', x: 11, y: 5, rot: 0 }], wires([11, 4]));
    const st = createSim(day({ x: 10, y: 4 }), c, { schedule: one });
    const ev = run(st, 200);
    const push = ev.find((e) => e.type === 'push');
    expect(push).toBeDefined();
    expect(Math.floor((push as { x: number }).x)).toBe(14);
  });
});

describe('big rocks and moving parts', () => {
  const rocky: DayConfig = { ...day({ x: 1, y: 15 }), obstacles: [{ type: 'rock', x: 8, y: 8, w: 2, h: 2, clearSeconds: 60 }] };
  it('a 2x2 rock covers all four tiles', () => {
    const st = createSim(rocky, build([], []), { schedule: [] });
    for (const [x, y] of [[8, 8], [9, 8], [8, 9], [9, 9]] as const) expect(st.wallHp[key(x, y)]).toBe(ROCK_HP);
    expect(st.wallHp[key(10, 8)]).toBe(0);
    expect(placePart(rocky, build([], []), 'saw_blade', 9, 9)).toEqual({ ok: false, reason: 'A rock is in the way' });
  });
  it('a placed part can move to a free tile, keeping its id and turn, but not onto a rock', () => {
    const c = build([{ id: 7, type: 'piston', x: 3, y: 3, rot: 2 }], []);
    const moved = movePart(rocky, c, 7, 4, 3);
    expect(moved.ok && moved.c.parts[0]).toEqual({ id: 7, type: 'piston', x: 4, y: 3, rot: 2 });
    expect(movePart(rocky, c, 7, 8, 9)).toEqual({ ok: false, reason: 'A rock is in the way' });
  });
});


describe('piston: always out on steady power', () => {
  it('is extended (active) the whole time it has steady power', () => {
    const c = build([{ id: 1, type: 'piston', x: 11, y: 5, rot: 0 }], wires([11, 4]));
    const st = createSim(day({ x: 10, y: 4 }), c, { schedule: [] });
    run(st, 20);
    expect(st.parts[0]!.active).toBe(true);
  });
});

describe('pistons are solid', () => {
  it('zombies path round a piston, never over it', () => {
    const c = build([{ id: 1, type: 'piston', x: 12, y: 6, rot: 0 }], []);
    const st = createSim(day({ x: 1, y: 15 }), c, { schedule: one });
    expect(st.field[key(12, 6)]).toBe(FIELD_INF);
    let onIt = false;
    run(st, 400, (s) => {
      for (const z of s.zombies) if (Math.floor(z.x) === 12 && Math.floor(z.y) === 6) onIt = true;
    });
    expect(onIt).toBe(false);
  });
});

describe('tesla coils are solid', () => {
  it('zombies path round a coil (placed or a map machine, even broken), never over it', () => {
    const placed = createSim(day({ x: 1, y: 15 }), build([{ id: 1, type: 'tesla_coil', x: 12, y: 6, rot: 0 }], []), { schedule: [] });
    expect(placed.field[key(12, 6)]).toBe(FIELD_INF);
    const broken: DayConfig = { ...day({ x: 1, y: 15 }), fixtures: [{ type: 'tesla_coil', x: 12, y: 6, rot: 0, broken: true, repairSeconds: 120 }] };
    expect(createSim(broken, build([], []), { schedule: [] }).field[key(12, 6)]).toBe(FIELD_INF);
  });
});

describe('zombie AI: walls and wires', () => {
  it('walking on a wire wears it down until it breaks and stops carrying power', () => {
    // a wire under the shambler's path (x = 12), fed by the inlet at (13, 3)
    const c = build([], wires([12, 3]));
    const st = createSim(day({ x: 13, y: 3 }), c, { schedule: [] });
    for (let i = 0; i < 8; i++) spawnZombie(st, 'shambler', 12, 0);
    const ev = run(st, 400);
    expect(ev.some((e) => e.type === 'wireBroken')).toBe(true);
    expect(st.wire[key(12, 3)]).toBe(0);
    expect(st.powerC[key(12, 3)]).toBe(0);
  });
  it('a snapped wire says whether it was carrying power (a working circuit broke) or was dead already', () => {
    const snapped = (inlet: { x: number; y: number }) => {
      const st = createSim(day(inlet), build([], wires([12, 3])), { schedule: [] });
      for (let i = 0; i < 8; i++) spawnZombie(st, 'shambler', 12, 0);
      return run(st, 400).find((e) => e.type === 'wireBroken');
    };
    expect(snapped({ x: 13, y: 3 })).toMatchObject({ live: true });
    expect(snapped({ x: 1, y: 15 })).toMatchObject({ live: false });
  });
  it('walled in, zombies all go for the same wall and break through it together', () => {
    // a wood box round the house at (8, 8)
    const walls = [];
    for (let x = 7; x <= 9; x++) for (let y = 7; y <= 9; y++) if (x !== 8 || y !== 8) walls.push({ x, y, material: 'wood' as const });
    const c = { ...build([], [], { x: 8, y: 8 }), walls };
    const st = createSim(day({ x: 1, y: 15 }), c, { schedule: [] });
    for (let i = 0; i < 4; i++) spawnZombie(st, 'shambler', 8, 1);
    const ev = run(st, 900);
    const broken = ev.filter((e) => e.type === 'wallBroken');
    expect(broken.length).toBeGreaterThanOrEqual(1);
    expect(st.outcome).toBe('lost'); // they got through and reached the house
  });
  it('a zombie scraping past a wall chips it', () => {
    // a wall right beside the shambler's lane (x = 12): it brushes the wall at (13, 5)
    const c = { ...build([], []), walls: [{ x: 13, y: 5, material: 'stone' as const }] };
    const st = createSim(day({ x: 1, y: 15 }), c, { schedule: [] });
    spawnZombie(st, 'shambler', 12, 2);
    st.zombies[0]!.x = 12.8; // walking close to its edge
    run(st, 60);
    expect(st.wallHp[key(13, 5)]).toBeLessThan(300);
  });
});

describe('battery', () => {
  // battery (5, 3), wire (6, 3), saw (7, 3); no inlet nearby
  const c = build(
    [
      { id: 1, type: 'battery', x: 5, y: 3, rot: 0 },
      { id: 2, type: 'saw_blade', x: 7, y: 3, rot: 0 },
    ],
    wires([6, 3]),
  );
  it('does nothing until it is activated, then powers its wire until the charge runs out', () => {
    const st = createSim(day({ x: 14, y: 14 }), c, { schedule: [] });
    run(st, 10);
    expect(st.parts[1]!.active).toBe(false);
    st.activate.push(1);
    run(st, 3);
    expect(st.powerC[key(6, 3)]).toBe(9);
    expect(st.parts[1]!.active).toBe(true);
    run(st, 90); // 8s of charge, then it's spent
    expect(st.parts[0]!.s.charge).toBe(0);
    expect(st.powerC[key(6, 3)]).toBe(0);
    st.activate.push(1); // can't be used again
    run(st, 3);
    expect(st.powerC[key(6, 3)]).toBe(0);
  });
});

describe('zombies never punch trees or rocks', () => {
  it('walled in beside a tree, they bash the wall, not the tree', () => {
    // house (8, 8) boxed in: wood on three sides, a tree on the fourth (the north)
    const walls = [];
    for (let x = 7; x <= 9; x++) for (let y = 7; y <= 9; y++) if ((x !== 8 || y !== 8) && !(x === 8 && y === 7)) walls.push({ x, y, material: 'wood' as const });
    const d: DayConfig = { ...day({ x: 1, y: 15 }), obstacles: [{ type: 'tree', x: 8, y: 7, clearSeconds: 20 }] };
    const st = createSim(d, { ...build([], [], { x: 8, y: 8 }), walls }, { schedule: [] });
    for (let i = 0; i < 3; i++) spawnZombie(st, 'shambler', 8, 1);
    let punchedTree = false;
    run(st, 900, (s) => {
      for (const z of s.zombies) if (z.ext.bash && z.ext.bdx === 0 && z.ext.bdy === 1 && Math.floor(z.x) === 8 && Math.floor(z.y) === 6) punchedTree = true;
    });
    expect(punchedTree).toBe(false);
    expect(st.wallHp[key(8, 7)]).toBeGreaterThan(0); // the tree stands
    expect(st.outcome).toBe('lost'); // they went round and broke a wall instead
  });
});

describe('lever', () => {
  // lever (5, 3), wire (6, 3), saw (7, 3); the inlet far away
  const c = (on: number) =>
    build(
      [
        { id: 1, type: 'latch', x: 5, y: 3, rot: 0, config: { on } },
        { id: 2, type: 'saw_blade', x: 7, y: 3, rot: 0 },
      ],
      wires([6, 3]),
    );
  it('flipped on while building, it powers its wire from the start (no inlet slot)', () => {
    const pv = powerPreview(day({ x: 14, y: 14 }), c(1));
    expect(pv.powerC[key(6, 3)]).toBe(9);
    expect(pv.loaded).toEqual([]);
    expect(pv.leverPowered).toEqual([2]);
    const st = createSim(day({ x: 14, y: 14 }), c(1), { schedule: [] });
    run(st, 3);
    expect(st.parts[1]!.active).toBe(true);
    expect(st.sensC[key(6, 3)]).toBe(9); // sensor power, not the inlet's
  });
  it('off, it does nothing; flipped during the raid it turns on, and flipped again off', () => {
    const st = createSim(day({ x: 14, y: 14 }), c(0), { schedule: [] });
    run(st, 3);
    expect(st.parts[1]!.active).toBe(false);
    st.activate.push(1);
    run(st, 3);
    expect(st.parts[1]!.active).toBe(true);
    st.activate.push(1);
    run(st, 3);
    expect(st.powerC[key(6, 3)]).toBe(0);
  });
});

describe('worn wires', () => {
  // lever (5, 3) on, wires (6..8, 3), saw (9, 3)
  const c = build(
    [
      { id: 1, type: 'latch', x: 5, y: 3, rot: 0, config: { on: 1 } },
      { id: 2, type: 'saw_blade', x: 9, y: 3, rot: 0 },
    ],
    wires([6, 3], [7, 3], [8, 3]),
  );
  it('a half-worn wire tile passes on half the power', () => {
    const st = createSim(day({ x: 14, y: 14 }), c, { schedule: [] });
    run(st, 2);
    expect(st.sensC[key(6, 3)]).toBe(9);
    expect(st.sensC[key(8, 3)]).toBe(7);
    st.wireHp[key(6, 3)] = (st.wireHp[key(6, 3)] as number) / 2;
    run(st, 2);
    expect(st.sensC[key(6, 3)]).toBe(5);
    expect(st.sensC[key(8, 3)]).toBe(3);
  });
});

describe('fed by something other than the inlet', () => {
  it('a trap wired to a pressure plate is listed as fed elsewhere (no inlet slot needed)', () => {
    const c = build(
      [
        { id: 1, type: 'pressure_plate', x: 5, y: 3, rot: 0 },
        { id: 2, type: 'saw_blade', x: 7, y: 3, rot: 0 },
      ],
      wires([6, 3]),
    );
    const pv = powerPreview(day({ x: 14, y: 14 }), c);
    expect(pv.otherFed).toEqual([2]);
    expect(pv.loaded).toEqual([]);
  });
});

describe('touching: no wire needed', () => {
  it('a lever right beside a saw powers it (preview and raid), and a plate beside one counts as feeding it', () => {
    const c = build(
      [
        { id: 1, type: 'latch', x: 5, y: 3, rot: 0, config: { on: 1 } },
        { id: 2, type: 'saw_blade', x: 6, y: 3, rot: 0 },
        { id: 3, type: 'pressure_plate', x: 9, y: 3, rot: 0 },
        { id: 4, type: 'spike_floor', x: 9, y: 4, rot: 0 },
      ],
      [],
    );
    const pv = powerPreview(day({ x: 14, y: 14 }), c);
    expect(pv.leverPowered).toContain(2);
    expect(pv.inputs.get(2)).toEqual({ c: 9, t: 0 });
    expect(pv.otherFed).toContain(4);
    const st = createSim(day({ x: 14, y: 14 }), c, { schedule: [] });
    run(st, 4);
    expect(st.parts[1]!.active).toBe(true);
    expect(st.parts[1]!.input.c).toBe(9);
  });
});

describe('zombies learn', () => {
  it('a death makes that spot feared, and zombies that saw it turn wary (ones far off don\'t)', () => {
    const c = build(
      [
        { id: 1, type: 'latch', x: 5, y: 3, rot: 0, config: { on: 1 } },
        { id: 2, type: 'saw_blade', x: 6, y: 3, rot: 0 },
      ],
      [],
    );
    const st = createSim(day({ x: 14, y: 14 }), c, { schedule: [] });
    const victim = spawnZombie(st, 'shambler', 6, 3);
    victim.speed = 0; // stands on the saw
    const near = spawnZombie(st, 'shambler', 6, 6);
    const far = spawnZombie(st, 'shambler', 0, 14);
    run(st, 40);
    expect(victim.dead).toBe(true);
    expect(st.danger[key(6, 3)]).toBeGreaterThan(0);
    expect(near.ext.wary).toBe(1);
    expect(far.ext.wary ?? 0).toBe(0);
    // the wary field charges extra for stepping onto the feared tile: from beside it, the way on costs more
    expect([key(6, 2), key(7, 3), key(6, 4)].some((k) => st.wfield[k]! > st.field[k]!)).toBe(true);
  });
});

describe('zombie movement is smooth', () => {
  it('from the forest to the house, a zombie never snaps its heading more than about 35 degrees in one step', () => {
    const st = createSim(day({ x: 1, y: 1 }), build([], [], { x: 8, y: 8 }), { schedule: [{ step: 0, x: 15, y: 3, type: 'shambler' }] });
    let worst = 0;
    let last: number | null = null;
    run(st, 400, (s) => {
      const z = s.zombies[0];
      if (!z || z.ext.stun) return;
      const sp = Math.hypot(z.vx, z.vy);
      if (sp < 0.02) return;
      const a = Math.atan2(z.vy, z.vx);
      if (last !== null) {
        let d = Math.abs(a - last);
        if (d > Math.PI) d = 2 * Math.PI - d;
        worst = Math.max(worst, d);
      }
      last = a;
    });
    expect((worst * 180) / Math.PI).toBeLessThan(35);
  });
});

describe('mortar', () => {
  const setup = (on: number, ammo = 2) => {
    const c = build(
      [
        { id: 1, type: 'latch', x: 3, y: 3, rot: 0, config: { on } },
        { id: 2, type: 'mortar', x: 4, y: 3, rot: 0, config: { ammo } },
      ],
      [],
    );
    const st = createSim(day({ x: 14, y: 14 }), c, { schedule: [] });
    // a tight clump of three, standing still, 3-4 tiles away
    const zs = [spawnZombie(st, 'shambler', 7, 6), spawnZombie(st, 'shambler', 8, 6), spawnZombie(st, 'shambler', 7, 7)];
    for (const z of zs) z.speed = 0;
    return { st, zs };
  };
  it('charges for 4s of power, lobs one shell, and the blast hits the whole clump', () => {
    const { st, zs } = setup(1);
    const ev = run(st, 60);
    const fired = ev.filter((e) => e.type === 'partFired' && e.partId === 2);
    const blasts = ev.filter((e) => e.type === 'blast');
    expect(fired).toHaveLength(1);
    expect(blasts).toHaveLength(1);
    const hitIds = new Set(ev.filter((e) => e.type === 'hit' && e.partId === 2).map((e) => (e as { id: number }).id));
    for (const z of zs) expect(hitIds.has(z.id)).toBe(true);
  });
  it('never fires without power', () => {
    const { st } = setup(0);
    const ev = run(st, 80);
    expect(ev.some((e) => e.type === 'blast')).toBe(false);
  });
  it('needs stone: with no shells loaded it charges but never fires, and each shot uses one', () => {
    const empty = setup(1, 0);
    expect(run(empty.st, 80).some((e) => e.type === 'blast')).toBe(false);
    const one = setup(1, 1);
    run(one.st, 120);
    expect(one.st.parts[1]!.s.ammo).toBe(0);
  });
  it('comes loaded with up to 3 stone from your stock, which leaves your stone', () => {
    const c = ok(placePart(demoDay, build([], []), 'mortar', 5, 5));
    expect(c.parts[0]!.config?.ammo).toBe(3);
    expect(remaining(demoDay, c).materials.stone).toBe(demoDay.materials.stone - 3);
  });
});

function ok<T>(r: { ok: true; c: T } | { ok: false; reason: string }): T {
  if (!r.ok) throw new Error(r.reason);
  return r.c;
}

describe('screamer', () => {
  it('screams when others are near: it stops, and they rage at 1.6x speed for a while', () => {
    const st = createSim(day({ x: 14, y: 14 }), build([], [], { x: 8, y: 14 }), { schedule: [] });
    const s = spawnZombie(st, 'screamer', 8, 4);
    const near = spawnZombie(st, 'shambler', 9, 4);
    const far = spawnZombie(st, 'shambler', 1, 13);
    const ev = run(st, 60);
    const screams = ev.filter((e) => e.type === 'scream');
    expect(screams.length).toBeGreaterThanOrEqual(1);
    expect((screams[0] as { id: number }).id).toBe(s.id);
    expect(near.ext.rageBoost).toBe(1.8);
    expect(far.ext.rageBoost ?? 0).toBe(0);
  });
});

describe('raid actions: spells and Overcharge', () => {
  const field = () => createSim(day({ x: 14, y: 14 }), build([], [], { x: 8, y: 14 }), { schedule: [] });
  it('Lightning hits zombies near the tile once; the second cast does nothing (one a night)', () => {
    const st = field();
    const a = spawnZombie(st, 'shambler', 5, 5);
    a.speed = 0;
    st.commands.push({ kind: 'lightning', x: 5.5, y: 5.5 });
    const ev = run(st, 1);
    expect(ev.some((e) => e.type === 'spell' && e.kind === 'lightning')).toBe(true);
    expect(a.dead).toBe(true);
    st.commands.push({ kind: 'lightning', x: 5.5, y: 5.5 });
    expect(run(st, 1).some((e) => e.type === 'spell')).toBe(false);
  });
  it('Freeze stops zombies in the circle dead for 3s, then they walk on', () => {
    const st = field();
    const z = spawnZombie(st, 'shambler', 5, 5);
    st.commands.push({ kind: 'freeze', x: 5.5, y: 5.5 });
    run(st, 1);
    const x0 = z.x;
    const y0 = z.y;
    run(st, 10);
    expect(Math.hypot(z.x - x0, z.y - y0)).toBeLessThan(0.01);
    run(st, 30);
    expect(Math.hypot(z.x - x0, z.y - y0)).toBeGreaterThan(0.5);
  });
  it('Freeze also chills a wider ring: zombies there walk on, but slower', () => {
    const go = (cast: boolean) => {
      const st = field();
      const z = spawnZombie(st, 'shambler', 5, 5);
      // 2.5 tiles out: past the frozen circle, inside the chill
      if (cast) st.commands.push({ kind: 'freeze', x: 5.5 + 2.5, y: 5.5 });
      run(st, 1);
      const x0 = z.x;
      const y0 = z.y;
      run(st, 10);
      return Math.hypot(z.x - x0, z.y - y0);
    };
    const chilled = go(true);
    expect(chilled).toBeGreaterThan(0.01);
    expect(chilled).toBeLessThan(go(false) * 0.6);
  });
  it('Overcharge doubles a trap\'s damage for 3s, then needs 15s to come back', () => {
    const c = build(
      [
        { id: 1, type: 'latch', x: 3, y: 3, rot: 0, config: { on: 1 } },
        { id: 2, type: 'saw_blade', x: 4, y: 3, rot: 0 },
      ],
      [],
    );
    const st = createSim(day({ x: 14, y: 14 }), c, { schedule: [] });
    run(st, 4);
    const z = spawnZombie(st, 'shambler', 4, 3);
    z.speed = 0;
    z.hp = 9999;
    const before = run(st, 1).filter((e) => e.type === 'hit').map((e) => (e as { amount: number }).amount)[0]!;
    st.commands.push({ kind: 'overcharge', partId: 2 });
    run(st, 1);
    const during = run(st, 1).filter((e) => e.type === 'hit').map((e) => (e as { amount: number }).amount)[0]!;
    expect(during).toBe(before * 2);
    st.commands.push({ kind: 'overcharge', partId: 2 });
    expect(run(st, 1).some((e) => e.type === 'spell')).toBe(false); // still cooling down
  });
});

describe('combos', () => {
  it('a saw cutting a zombie fresh off the spikes is a Shred: 25% more and a combo event', () => {
    const c = build(
      [
        { id: 1, type: 'latch', x: 3, y: 3, rot: 0, config: { on: 1 } },
        { id: 2, type: 'saw_blade', x: 4, y: 3, rot: 0 },
      ],
      [],
    );
    const st = createSim(day({ x: 14, y: 14 }), c, { schedule: [] });
    run(st, 4);
    const z = spawnZombie(st, 'shambler', 4, 3);
    z.speed = 0;
    z.hp = 9999;
    const plain = run(st, 1).filter((e) => e.type === 'hit').map((e) => (e as { amount: number }).amount)[0]!;
    z.ext.spikedAt = st.tick; // as if it just crossed spikes
    const ev = run(st, 1);
    const shred = ev.filter((e) => e.type === 'hit').map((e) => (e as { amount: number }).amount)[0]!;
    expect(shred).toBe(Math.round(plain * 1.25));
    expect(ev.some((e) => e.type === 'combo' && e.name === 'Shred')).toBe(true);
    expect(st.stats.combos).toBe(1);
  });
});

describe('mortar placed from the item bar', () => {
  it('comes loaded even though the bar passes its default settings (0 shells)', () => {
    const c = ok(placePart(demoDay, build([], []), 'mortar', 5, 5, 0, partDef('mortar').defaultConfig));
    expect(c.parts[0]!.config?.ammo).toBe(3);
  });
});

describe('what powers what', () => {
  const links = (parts: Contraption['parts'], wires: { x: number; y: number }[]) =>
    powerLinks(day({ x: 3, y: 3 }), { ...emptyContraption(), parts, wires: wires as Contraption['wires'], nextId: 99 });
  it('the inlet along its wire, not by touching', () => {
    const l = links([{ id: 1, type: 'saw_blade', x: 6, y: 3, rot: 0 }, { id: 2, type: 'saw_blade', x: 3, y: 4, rot: 0 }], [{ x: 4, y: 3 }, { x: 5, y: 3 }]);
    expect(l).toMatchObject([{ from: INLET, to: 1, live: true }]);
    expect(l[0]!.path.map((t) => t.x)).toEqual([3, 4, 5, 6]);
  });
  it('a lever through wire and by touching, off until it is switched on', () => {
    const parts = (on: number): Contraption['parts'] => [{ id: 1, type: 'latch', x: 8, y: 8, rot: 0, config: { on } }, { id: 2, type: 'saw_blade', x: 9, y: 8, rot: 0 }, { id: 3, type: 'saw_blade', x: 8, y: 11, rot: 0 }];
    const w = [{ x: 8, y: 9 }, { x: 8, y: 10 }];
    expect(links(parts(0), w).map((l) => [l.from, l.to, l.live])).toEqual([[1, 2, false], [1, 3, false]]);
    expect(links(parts(1), w).every((l) => l.live)).toBe(true);
  });
  it('a plate only to the one trap it works', () => {
    const l = links([{ id: 1, type: 'pressure_plate', x: 8, y: 8, rot: 0 }, { id: 2, type: 'spike_floor', x: 9, y: 8, rot: 0 }, { id: 3, type: 'spike_floor', x: 7, y: 8, rot: 0 }], []);
    expect(l.filter((x) => x.from === 1)).toHaveLength(1);
  });
});

describe('wire that is suggested', () => {
  const c = (parts: Contraption['parts'], wires: { x: number; y: number }[] = []): Contraption => ({ ...emptyContraption(), parts, wires: wires as Contraption['wires'], nextId: 99 });
  const d = { ...day({ x: 1, y: 1 }), materials: { wire: 20, wood: 0, stone: 0 }, kit: { saw_blade: 9, latch: 9, pressure_plate: 9, crusher: 9 } };
  const lever = { id: 1, type: 'latch', x: 5, y: 8, rot: 0 as const, config: { on: 1 } };
  const saw = { id: 2, type: 'saw_blade', x: 9, y: 8, rot: 0 as const };
  it('round a sensor with nothing to run yet, then on from the end of its wire', () => {
    const s = suggestWires(d, c([lever]), 1)!;
    expect(s.way).toBe(false);
    expect(s.tiles).toHaveLength(4);
    const t = suggestWires(d, c([lever], [{ x: 6, y: 8 }]), 1)!;
    expect(t.tiles).toContainEqual({ x: 7, y: 8 });
    expect(t.tiles).not.toContainEqual({ x: 4, y: 8 });
  });
  it('the way from a sensor to a trap with no power, from either end, and it works', () => {
    for (const id of [1, 2]) {
      const s = suggestWires(d, c([lever, saw]), id)!;
      expect(s).toMatchObject({ way: true, tiles: [{ x: 6, y: 8 }, { x: 7, y: 8 }, { x: 8, y: 8 }] });
      const done = c([lever, saw], s.tiles);
      expect(powerLinks(d, done)).toMatchObject([{ from: 1, to: 2, live: true }]);
      expect(suggestWires(d, done, id)).toBeNull();
    }
  });
  it('only a plate is suggested for a crusher, and nothing without wire or in reach', () => {
    const crush = { id: 2, type: 'crusher', x: 9, y: 8, rot: 0 as const };
    expect(suggestWires(d, c([lever, crush]), 2)).toBeNull();
    expect(suggestWires(d, c([{ ...lever, type: 'pressure_plate' }, crush]), 2)?.way).toBe(true);
    expect(suggestWires({ ...d, materials: { ...d.materials, wire: 0 } }, c([lever, saw]), 1)).toBeNull();
    expect(suggestWires(d, c([lever, { ...saw, x: 15, y: 1 }]), 2)).toBeNull();
  });
});
