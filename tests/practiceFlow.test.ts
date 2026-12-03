import { afterEach, expect, it, vi } from 'vitest';
import type { SimEvent } from '@shared/sim';
import { powerPreview } from '@shared/sim';
import { PRACTICE_HOUSE, PRACTICE_LEVER, PRACTICE_SAW, PRACTICE_SCHEDULE, practicePlacement } from '../src/client/core/practice';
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
    session.store.load(result.c);
    world.tickPractice();
  }
  expect(session.practice.value).toBe('limit');
  expect(powerPreview(session.day, session.store.current).loaded).not.toContain(4);
  expect(session.coach.value?.step.text).toContain('open its detail card');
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
  expect(session.practice.value).toBe('house');
  expect(session.placingHouse.value).toBe(true);
  const house = placeHouse(session.day, session.store.current, PRACTICE_HOUSE.x, PRACTICE_HOUSE.y);
  if (!house.ok) throw new Error(house.reason);
  session.store.load(house.c);
  world.tickPractice();
  expect(session.practice.value).toBe('fight');
  expect(session.coach.value?.step.target).toBe('.fight-saw');

  const { RaidRunner } = await import('../src/client/core/raid');
  const run = vi.spyOn(session.api, 'run');
  world.beginRaid = () => { world.raid = new RaidRunner(session.day, session.store.current, { schedule: PRACTICE_SCHEDULE, protectHouse: true }); session.phase.set('raid'); };
  world.startRaid();
  world.tell('start');
  expect(session.practice.value).toBe('raid');
  let forest = false;
  const advance = () => {
    const events: SimEvent[] = world.raid.update(100);
    if (world.raid.sim.zombies.some((z: { x: number }) => z.x < 0)) forest = true;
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
  world.showResult();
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