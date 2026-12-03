import { afterEach, expect, it, vi } from 'vitest';
import { InputRouter } from '../src/client/core/input';

afterEach(() => vi.unstubAllGlobals());

it('shows the placement preview throughout a touch drag and clears it on release', () => {
  const handlers = new Map<string, (event: unknown) => void>();
  const target = { style: {}, addEventListener: (name: string, fn: (event: unknown) => void) => handlers.set(name, fn), removeEventListener: vi.fn(), setPointerCapture: vi.fn(), getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  const hover = vi.fn(), drag = vi.fn(), cancel = vi.fn();
  const camera = { toWorld: (x: number, y: number) => ({ x, y }), current: { cx: 0, cy: 0, zoom: 1 }, panBy: vi.fn() };
  const router = new InputRouter(target as never, camera as never, { hover });
  router.setTool({ capturesDrag: true, onDragMove: drag, onCancel: cancel });
  const send = (type: string, x: number, id = 1) => handlers.get(type)!({ pointerType: 'touch', pointerId: id, button: 0, clientX: x, clientY: 320 });
  send('pointerdown', 320);
  expect(hover).toHaveBeenLastCalledWith(expect.objectContaining({ screen: { x: 320, y: 320 } }));
  send('pointermove', 350);
  send('pointermove', 400);
  expect(drag).toHaveBeenLastCalledWith(expect.objectContaining({ screen: { x: 400, y: 320 } }));
  expect(hover).toHaveBeenLastCalledWith(expect.objectContaining({ screen: { x: 400, y: 320 } }));
  send('pointerup', 400);
  expect(hover).toHaveBeenLastCalledWith(null);
  send('pointerdown', 320);
  send('pointermove', 350);
  send('pointerdown', 400, 2);
  expect(cancel).toHaveBeenCalledOnce();
  expect(hover).toHaveBeenLastCalledWith(null);
  expect(router.gesture).toBe('pinch');
  router.destroy();
});
