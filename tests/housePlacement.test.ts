import { afterEach, expect, it, vi } from 'vitest';
import { MAX_LEVEL } from '@shared/unlocks';
import { emptyContraption } from '@shared/types/build';

vi.mock('phaser', () => ({ default: { Scene: class {} } }));
vi.mock('../src/client/core/audio', () => ({ sfx: { play: vi.fn() } }));
afterEach(() => vi.unstubAllGlobals());

it('removes an existing house before reopening placement and preserves the rest of the build', async () => {
  vi.stubGlobal('location', { search: '?api=mock' });
  vi.stubGlobal('document', { addEventListener: vi.fn() });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
  const { session } = await import('../src/client/core/session');
  const { WorldScene } = await import('../src/client/scenes/WorldScene');
  const world = new WorldScene() as unknown as Record<string, any>;
  world.camera = { size: { w: 1280, h: 720 }, set: vi.fn(), fitSmooth: vi.fn() };
  world.time = { now: 0 };
  world.beginRaid = vi.fn();
  session.setLevel(MAX_LEVEL);
  session.phase.set('build');
  session.clock.reset(120);
  const original = { ...emptyContraption(), house: { x: 5, y: 5 }, wires: [{ x: 6, y: 5 }] };
  session.store.load(original);
  world.askHouse();
  expect(session.store.current).toMatchObject({ house: null, wires: original.wires });
  expect(session.placingHouse.value).toBe(true);
  expect(session.tool.value).toBe('house');
  session.store.commit({ ...session.store.current, house: { x: 8, y: 8 } });
  world.houseLanded();
  expect(session.placingHouse.value).toBe(false);
  expect(world.beginRaid).not.toHaveBeenCalled();
  world.askHouse();
  expect(session.store.current.house).toBeNull();
  expect(session.placingHouse.value).toBe(true);
  session.store.undo();
  expect(session.store.current.house).toEqual({ x: 8, y: 8 });
});
