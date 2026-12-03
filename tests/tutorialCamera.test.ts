import { expect, it, vi } from 'vitest';
import { CameraController } from '../src/client/core/camera';

it('lets the player pan away before returning smoothly to the tutorial focus', () => {
  const cam = { setZoom: vi.fn(), centerOn: vi.fn() };
  const camera = new CameraController(cam as never, { w: 1100, h: 700 }, 1);
  const target = { ...camera.current, zoom: 0.8 };
  camera.guide(target, 2000, false);
  camera.tick(2850);
  expect(camera.current.zoom).toBeCloseTo(0.8);
  camera.panBy(70, 0);
  const panned = { ...camera.current };
  camera.guide(target, 3000, true);
  camera.tick(3100);
  expect(camera.current).toEqual(panned);
  camera.guide(target, 4500, false);
  camera.tick(5350);
  expect(camera.current.cx).toBeCloseTo(target.cx);
  expect(camera.current.zoom).toBeCloseTo(target.zoom);
});
