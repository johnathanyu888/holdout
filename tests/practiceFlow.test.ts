import { afterEach, expect, it, vi } from 'vitest';
import type { SimEvent } from '@shared/sim';
import { powerPreview } from '@shared/sim';
import { PRACTICE_HOUSE, PRACTICE_LEVER, PRACTICE_SAW, PRACTICE_SCHEDULE, PRACTICE_WALLS, PRACTICE_WALL_RUNS, practicePlacement } from '../src/client/core/practice';
import { placeHouse, placePart, placeWires } from '@shared/build/rules';
import { dayForNight } from '@shared/demo/days';

vi.mock('phaser', () => ({ default: { Scene: class {} } }));
vi.mock('../src/client/core/audio', () => ({ sfx: { play: vi.fn(), setAmbience: vi.fn() } }));
afterEach(() => vi.unstubAllGlobals());

it('introduces an empty tutorial, teaches wire, saws and lever power, pauses the forest raid for abilities, then returns to tonight once', async () => {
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
  expect(session.day.materials.wood).toBe(20);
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
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  world.endOpening();
  // (no sound yet, as on a phone before a tap: it waits for one)
  expect(session.audioGate.value).toBe(true);
  expect(session.phase.value).toBe('opening');
  session.audioGate.set(false);
  expect(session.phase.value).toBe('build');
  expect(session.practice.value).toBe('place');
  expect(session.store.current).toMatchObject({ house: null, parts: [], wires: [], walls: [] });
  for (let i = 0; i < 6; i++) {
    const next = practicePlacement(session.store.current)!;
    // each tool is picked once: every wire, then every saw
    if (session.tool.value !== next.tool) expect(session.coach.value?.step.slot).toBe(next.tool);
    session.tool.set(next.tool);
    world.tickPractice();
    expect(session.coach.value?.step.tile).toEqual(next.tile);
    const result = next.tool === 'wire' ? placeWires(session.day, session.store.current, [next.tile]) : placePart(session.day, session.store.current, 'saw_blade', next.tile.x, next.tile.y);
    if (!result.ok) throw new Error(result.reason);
    session.store.commit(result.c);
    world.tickPractice();
  }
  expect(session.practice.value).toBe('lever');
  expect(session.coach.value?.step.slot).toBe('part:latch');
  session.tool.set('part:latch');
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
  expect(powerPreview(session.day, session.store.current).leverPowered).toHaveLength(3);
  expect(session.practice.value).toBe('funnel');
  expect(session.coach.value?.step.slot).toBe('wall:wood');
  session.tool.set('wall:wood');
  world.tickPractice();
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
  // (streamlined: no pauses for the powers or the wear lessons, the raid just runs and is won)
  expect(session.practice.value).toBe('watch');
  let forest = false;
  for (let i = 0; i < 1500 && !world.raid.done; i++) {
    world.raid.update(100);
    if (world.raid.sim.zombies.some((z: { x: number }) => z.x < 0)) forest = true;
    world.practiceSpells([]);
    world.tickPractice();
    expect(world.raid.paused).toBeFalsy();
  }
  expect(forest).toBe(true);
  expect(world.raid.sim.outcome).toBe('won');
  // (straight to the same big win as any night: no scoring scene first)
  world.showResult();
  expect(session.phase.value).toBe('result');
  expect(session.practice.value).toBe('won');
  expect(session.practiceScore.value).toBeNull();
  expect(session.phase.value).toBe('result');
  expect(session.practice.value).toBe('won');
  expect(session.result.value).toMatchObject({ outcome: 'won', killed: 6, spawned: 6 });
  expect(session.result.value?.run).toBeUndefined();
  expect(session.me.value).toMatchObject({ tutorialDone: true, fresh: true, stars: 0, wins: 0, tried: false, won: false });
  expect(run).not.toHaveBeenCalled();
  world.endRaidVisuals = vi.fn();
  world.scene = { start: vi.fn(), stop: vi.fn() };
  const playNight = vi.spyOn(world, 'playNight');
  world.endPractice();
  expect(playNight).toHaveBeenCalledWith(session.tonight, dayForNight(session.tonight), false, true);
  expect(world.scene.start).toHaveBeenCalledWith('Boot');
  expect(session.openingPending).toBe(true);
  expect(session.draftPicks.value).toEqual([]);
  expect(session.store.current.parts).toEqual([]);
  world.endPractice();
  expect(playNight).toHaveBeenCalledOnce();
  world.cameras = { main: { fadeIn: vi.fn() } };
  world.intro = vi.fn();
  world.beginNight();
  expect(session.phase.value).toBe('opening');
  expect(session.openingPending).toBe(false);
  world.endOpening();
  expect(session.phase.value).toBe('briefing');
  // Picking another night keeps its normal, shorter transition.
  session.loadNight(session.tonight, dayForNight(session.tonight), false);
  world.beginNight();
  expect(session.phase.value).toBe('briefing');
  expect(world.intro).toHaveBeenCalledOnce();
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
