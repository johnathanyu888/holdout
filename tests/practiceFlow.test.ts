import { afterEach, expect, it, vi } from 'vitest';
import type { SimEvent } from '@shared/sim';
import { powerPreview } from '@shared/sim';
import { PRACTICE_HOUSE, PRACTICE_LEVER, PRACTICE_SAW, PRACTICE_SCHEDULE, PRACTICE_WALLS, PRACTICE_WALL_RUNS, PRACTICE_INLET_MS, practicePlacement } from '../src/client/core/practice';
import { placeHouse, placePart, placeWires } from '@shared/build/rules';
import { dayForNight } from '@shared/demo/days';

vi.mock('phaser', () => ({ default: { Scene: class {} } }));
vi.mock('../src/client/core/audio', () => ({ sfx: { play: vi.fn(), setAmbience: vi.fn() } }));
afterEach(() => vi.unstubAllGlobals());

it('introduces an empty tutorial, teaches inlet and lever power, pauses the forest raid for abilities, then returns to tonight once', async () => {
  const values = new Map<string, string>();
  vi.stubGlobal('location', { search: '?api=mock', href: 'http://localhost/?api=mock' });
  vi.stubGlobal('history', { replaceState: vi.fn() });
  vi.stubGlobal('document', { addEventListener: vi.fn() });
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) });
  const { session } = await import('../src/client/core/session');
  const { BootScene } = await import('../src/client/scenes/BootScene');
  const { WorldScene } = await import('../src/client/scenes/WorldScene');
  const boot = new BootScene();
  boot.scene = { start: vi.fn(), restart: vi.fn() } as never;
  await boot.create();
  expect(session.practice.value).toBe('intro');
  expect(session.day.scene).toBe('meadow');
  expect(session.day.spawns.zombies).toEqual([{ type: 'shambler', count: 6 }]);
  session.setLevel(0, 0);
  expect(session.day.spawns.zombies).toEqual([{ type: 'shambler', count: 6 }]);
  expect(session.day.materials.wood).toBe(24);
  expect(boot.scene.restart).toHaveBeenCalledOnce();
  await boot.create();
  expect(boot.scene.start).toHaveBeenCalledWith('World');
  const world = new WorldScene() as unknown as Record<string, any>;
  world.camera = { current: { cx: 0, cy: 0, zoom: 1 }, size: { w: 800, h: 600 }, fitSmooth: vi.fn() };
  world.time = { now: 0, delayedCall: vi.fn(() => ({ remove: vi.fn() })) };
  world.router = { setTool: (handler: unknown) => { world.input = handler; } };
  world.publishRaid = vi.fn();
  world.beginOpening();
  expect(session.phase.value).toBe('opening');
  expect(session.store.current).toMatchObject({ house: null, parts: [], wires: [], walls: [] });
  world.endOpening();
  expect(session.phase.value).toBe('build');
  expect(session.practice.value).toBe('inlet');
  expect(session.store.current).toMatchObject({ house: null, parts: [], wires: [], walls: [] });
  for (let i = 0; i < 8; i++) {
    const next = practicePlacement(session.store.current)!;
    expect(session.coach.value?.step.tile).toEqual(next.tile);
    const result = next.tool === 'wire' ? placeWires(session.day, session.store.current, [next.tile]) : placePart(session.day, session.store.current, 'saw_blade', next.tile.x, next.tile.y);
    if (!result.ok) throw new Error(result.reason);
    session.store.commit(result.c);
    world.tickPractice();
    if (session.practice.value === 'inlet-slot') {
      expect(session.coach.value?.step.tile).toEqual(session.day.inlet);
      expect(session.coach.value?.step.text).toBe('');
      world.time.now += PRACTICE_INLET_MS + 1;
      world.tickPractice();
    }
  }
  expect(session.practice.value).toBe('limit');
  expect(powerPreview(session.day, session.store.current).loaded).not.toContain(4);
  expect(session.coach.value?.step.text).toBe('Inlet full');
  world.applyTool();
  world.input.onTap({ tile: { x: 0, y: 0 } });
  expect(session.practice.value).toBe('limit');
  world.input.onTap({ tile: PRACTICE_SAW });
  expect(session.practice.value).toBe('card-power');
  expect(session.selected.value).toEqual(PRACTICE_SAW);
  for (const card of ['card-power', 'card-info', 'card-demo'] as const) {
    session.practice.set(card); world.tickPractice();
    expect(session.coach.value?.step.target).toBeTruthy();
  }
  session.selected.set(null); session.practice.set('lever'); world.tickPractice();
  const lever = placePart(session.day, session.store.current, 'latch', PRACTICE_LEVER.x, PRACTICE_LEVER.y);
  if (!lever.ok) throw new Error(lever.reason);
  session.store.load(lever.c);
  world.tickPractice();
  expect(session.practice.value).toBe('flip');
  world.applyTool();
  world.input.onTap({ tile: PRACTICE_LEVER });
  expect(session.practice.value).toBe('flip');
  expect(session.selected.value).toEqual(PRACTICE_LEVER);
  session.store.load({ ...session.store.current, parts: session.store.current.parts.map(p => p.type === 'latch' ? { ...p, config: { on: 1 } } : p) });
  world.camera.set = vi.fn();
  world.tickPractice();
  expect(powerPreview(session.day, session.store.current).leverPowered).toHaveLength(4);
  expect(session.practice.value).toBe('funnel');
  const pointer = (x: number, y: number) => ({ tile: { x, y }, screen: { x: 0, y: 0 }, world: { x: 256 + x * 64, y: 256 + y * 64 } });
  for (const run of PRACTICE_WALL_RUNS) {
    const from = run[0]!, to = run[run.length - 1]!;
    world.applyTool();
    expect(world.input.capturesDragAt(pointer(from.x, from.y))).toBe(true);
    expect(world.input.capturesDragAt(pointer(0, 0))).toBe(false);
    world.input.onDragStart(pointer(from.x, from.y));
    const dx = Math.sign(to.x - from.x), dy = Math.sign(to.y - from.y);
    // Overshooting the edge stays on the guided wall segment.
    world.input.onDragMove(pointer(to.x + dx * 4, to.y + dy * 4));
    world.input.onDragEnd(pointer(to.x + dx * 4, to.y + dy * 4));
  }
  expect(session.store.current.walls).toHaveLength(PRACTICE_WALLS.length);
  expect(session.store.current.walls.some(w => w.x === 3 && w.y === 8)).toBe(false);
  expect(session.practice.value).toBe('house');
  expect(session.placingHouse.value).toBe(true);
  const house = placeHouse(session.day, session.store.current, PRACTICE_HOUSE.x, PRACTICE_HOUSE.y);
  if (!house.ok) throw new Error(house.reason);
  session.store.commit(house.c);
  world.tickPractice();
  expect(session.practice.value).toBe('fight');
  expect(session.coach.value?.step.target).toBe('.fight-saw');
  session.store.undo(); world.tickPractice();
  expect(session.practice.value).toBe('house');
  session.store.undo(); world.tickPractice();
  expect(session.practice.value).toBe('funnel');
  session.store.redo(); world.tickPractice();
  expect(session.practice.value).toBe('house');
  session.store.redo(); world.tickPractice();
  expect(session.practice.value).toBe('fight');

  const { RaidRunner } = await import('../src/client/core/raid');
  const run = vi.spyOn(session.api, 'run');
  world.beginRaid = () => { world.raid = new RaidRunner(session.day, session.store.current, { schedule: PRACTICE_SCHEDULE, protectHouse: true }); session.phase.set('raid'); };
  world.startRaid();
  world.tell('start');
  expect(session.practice.value).toBe('raid');
  let forest = false;
  let lightningKills = 0;
  let boostedHits = 0;
  const advance = () => {
    const events: SimEvent[] = world.raid.update(100);
    if (world.raid.sim.zombies.some((z: { x: number }) => z.x < 0)) forest = true;
    lightningKills += events.filter(e => e.type === 'death' && e.partId === 0).length;
    const saw = world.raid.sim.parts.find((p: { x: number; y: number }) => p.x === PRACTICE_SAW.x && p.y === PRACTICE_SAW.y);
    if (saw?.s.over > 0) boostedHits += events.filter(e => e.type === 'hit' && e.partId === saw.id).length;
    world.practiceSpells(events);
    world.tickPractice();
    return events;
  };
  for (let i = 0; i < 250 && session.practice.value === 'raid'; i++) advance();
  expect(forest).toBe(true);
  expect(session.practice.value).toBe('freeze');
  expect(world.raid.sim.stats.spawned).toBeGreaterThanOrEqual(3);
  const tick = world.raid.sim.tick;
  for (let i = 0; i < 600; i++) advance();
  expect(world.raid.sim.tick).toBe(tick);
  for (const ability of ['freeze', 'lightning', 'overcharge'] as const) {
    if (ability === 'overcharge') {
      for (let i = 0; i < 250 && session.practice.value === 'charge-wait'; i++) advance();
    }
    expect(session.practice.value).toBe(ability);
    expect(world.raid.paused).toBe(true);
    expect(session.coach.value?.step.target).toBe(`[data-ability="${ability}"]`);
    session.raidAim.set(ability);
    world.tickPractice();
    expect(session.coach.value?.step.tile).toEqual(world.practiceTarget());
    world.cast({ x: 0, y: 0 });
    expect(world.raid.paused).toBe(true);
    expect(world.raid.sim.commands).toHaveLength(0);
    world.cast(world.practiceTarget());
    expect(advance()).toContainEqual(expect.objectContaining({ type: 'spell', kind: ability }));
  }
  expect(session.practice.value).toBe('watch');
  for (let i = 0; i < 600 && !world.raid.done; i++) advance();
  expect(world.raid.sim.outcome).toBe('won');
  expect(lightningKills).toBeGreaterThan(0);
  expect(boostedHits).toBeGreaterThan(0);
  world.beginPracticeScore(world.time.now);
  expect(session.practice.value).toBe('score-parts');
  expect(session.practiceScore.value).toMatchObject({ stage: 'parts', count: 1, total: 30, benchmark: 33 });
  world.time.now += 3200; world.tickPractice();
  expect(session.practiceScore.value?.count).toBe(30);
  world.time.now += 1000; world.tickPractice();
  expect(session.practice.value).toBe('score-time');
  expect(session.practiceScore.value?.seconds).toBe(world.raid.sim.tick / 10);
  world.time.now += 1100; world.tickPractice();
  expect(session.practice.value).toBe('score-veteran');
  world.time.now += 2400; world.tickPractice();
  expect(session.practiceScore.value).toBeNull();
  expect(session.phase.value).toBe('result');
  expect(session.practice.value).toBe('won');
  expect(session.result.value).toMatchObject({ outcome: 'won', killed: 6, spawned: 6 });
  expect(session.result.value?.run).toBeUndefined();
  expect(session.me.value).toMatchObject({ tutorialDone: true, fresh: true, stars: 0, wins: 0, tried: false, won: false });
  expect(run).not.toHaveBeenCalled();
  world.playNight = vi.fn((n, day, trial) => {
    session.practice.set(null);
    session.phase.set('boot');
    session.loadNight(n, day, trial);
  });
  world.endPractice();
  expect(world.playNight).toHaveBeenCalledWith(session.tonight, dayForNight(session.tonight), false);
  expect(session.draftPicks.value).toEqual([]);
  expect(session.store.current.parts).toEqual([]);
  const reload = new BootScene();
  reload.scene = { start: vi.fn(), restart: vi.fn() } as never;
  session.init = null;
  await reload.create();
  expect(session.practice.value).toBeNull();
  expect(reload.scene.restart).not.toHaveBeenCalled();
  expect(reload.scene.start).toHaveBeenCalledWith('World');
});

it('keeps danger quiet until zombies are within two tiles of the house', async () => {
  const { session } = await import('../src/client/core/session');
  const { WorldScene } = await import('../src/client/scenes/WorldScene');
  const world = new WorldScene() as unknown as Record<string, any>;
  const z = { x: 8.5, y: 5.5, dead: false, ext: {} };
  world.raid = { sim: { outcome: 'running', house: { x: 5, y: 5 }, zombies: [z] } };
  world.updateDanger(); expect(session.danger.value).toBe(0);
  z.x = 7.6; world.updateDanger(); expect(session.danger.value).toBe(0);
  z.x = 7; world.updateDanger(); expect(session.danger.value).toBeGreaterThan(0);
  session.danger.set(0);
});
