import { afterEach, expect, it, vi } from 'vitest';
import type { SimEvent } from '@shared/sim';
import { PRACTICE_LEVER, PRACTICE_SCHEDULE, practiceBuild } from '../src/client/core/practice';
import { placePart, placeWires } from '@shared/build/rules';
import { dayForNight } from '@shared/demo/days';

vi.mock('phaser', () => ({ default: { Scene: class {} } }));
vi.mock('../src/client/core/audio', () => ({ sfx: { play: vi.fn(), setAmbience: vi.fn() } }));
afterEach(() => vi.unstubAllGlobals());

it('runs the actual scene tutorial from first boot through every guided action to tonight, then does not replay it', async () => {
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
  expect(session.practice.value).toBe('trap');
  expect(session.day.scene).toBe('meadow');
  expect(boot.scene.restart).toHaveBeenCalledOnce();
  await boot.create();
  expect(boot.scene.start).toHaveBeenCalledWith('World');

  // Render objects are irrelevant here; exercise the real scene methods and session with the real sim.
  const world = new WorldScene() as unknown as Record<string, any>;
  world.camera = { current: { cx: 0, cy: 0, zoom: 1 }, size: { w: 800, h: 600 } };
  world.publishRaid = vi.fn();
  world.beginPractice();
  world.tickPractice(0);
  expect(session.tool.value).toBe('part:saw_blade');
  const first = practiceBuild();
  const placed = placePart(session.day, session.store.current, 'saw_blade', 8, 8);
  if (!placed.ok) throw new Error(placed.reason);
  session.store.load(placed.c);
  world.tickPractice(1);
  expect(session.practice.value).toBe('wire');
  const wired = placeWires(session.day, session.store.current, first.wires);
  if (!wired.ok) throw new Error(wired.reason);
  session.store.load(wired.c);
  world.tickPractice(2);
  expect(session.practice.value).toBe('flip');
  world.flipPractice();
  expect(session.practice.value).toBe('fight');
  expect(session.phase.value).toBe('build');
  expect(session.store.current.parts.find(p => p.id === PRACTICE_LEVER.id)?.config?.on).toBe(1);

  // Pressing Fight is the only way to begin. Use the real runner while stubbing rendering at its boundary.
  const { RaidRunner } = await import('../src/client/core/raid');
  const run = vi.spyOn(session.api, 'run');
  world.beginRaid = () => { world.raid = new RaidRunner(session.day, session.store.current, { schedule: PRACTICE_SCHEDULE }); session.phase.set('raid'); };
  world.startRaid();
  world.tell('start');
  expect(session.practice.value).toBe('freeze');
  while (world.raid.sim.tick < 3) world.raid.update(100);
  world.tickPractice(3);
  expect(world.raid.paused).toBe(true);
  const tick = world.raid.sim.tick;
  for (let i = 0; i < 100; i++) world.raid.update(100);
  expect(world.raid.sim.tick).toBe(tick);

  for (const ability of ['freeze', 'lightning', 'overcharge'] as const) {
    expect(session.practice.value).toBe(ability);
    session.raidAim.set(ability);
    world.cast({ x: 0, y: 0 }); // wrong targets neither consume the ability nor resume the raid
    expect(world.raid.paused).toBe(true);
    expect(world.raid.sim.commands).toHaveLength(0);
    const target = world.practiceTarget();
    world.cast(target);
    expect(world.raid.paused).toBe(false);
    const events: SimEvent[] = world.raid.update(100);
    expect(events).toContainEqual(expect.objectContaining({ type: 'spell', kind: ability }));
    world.practiceSpells(events);
  }
  expect(session.practice.value).toBe('watch');
  for (let i = 0; i < 100 && !world.raid.done; i++) world.raid.update(100);
  expect(world.raid.sim.outcome).toBe('won');
  world.showResult();
  expect(session.phase.value).toBe('result');
  expect(session.practice.value).toBe('won');
  expect(session.result.value).toMatchObject({ outcome: 'won', killed: 2, spawned: 2 });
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
