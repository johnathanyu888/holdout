// Flamethrower: a pilot flame while it has power; when someone's in front, a roaring
// cone of fire out of the nozzle, the shape the sim burns (FLAME_REACH, flameHalfWidth).

import Phaser from 'phaser';
import { TILE } from '@shared/grid';
import { FLAME_REACH, flameHalfWidth } from '@shared/sim/parts/flame_vent';
import { registerPartView } from '../registry';

function layer(sprite: Phaser.GameObjects.Image): Phaser.GameObjects.Graphics {
  let g = sprite.getData('flameFx') as Phaser.GameObjects.Graphics | undefined;
  if (!g) {
    const made = sprite.scene.add.graphics();
    sprite.setData('flameFx', made);
    sprite.once(Phaser.GameObjects.Events.DESTROY, () => made.destroy());
    g = made;
  }
  return g;
}

registerPartView({
  type: 'flame_vent',
  update(sprite, ctx) {
    const g = layer(sprite);
    g.clear().setPosition(sprite.x, sprite.y).setRotation(sprite.rotation);
    const want = ctx.sim?.active ? 1 : 0;
    const cur = (sprite.getData('roar') as number | undefined) ?? 0;
    const roar = cur + (want - cur) * 0.25;
    sprite.setData('roar', roar);
    sprite.setTint(ctx.powered || want ? 0xffffff : 0xb8b8b8);
    if (!ctx.powered && roar < 0.02) return;
    const t = ctx.time;
    const nozzle = TILE * 0.5;
    // the pilot light
    g.fillStyle(0xff8a2e, 0.7).fillCircle(nozzle + 3, 0, 5 + Math.sin(t * 17));
    g.fillStyle(0xffe07a, 0.9).fillCircle(nozzle + 2, 0, 2.6);
    if (roar < 0.02) return;
    g.setDepth(sprite.depth + 22_000);
    // the fire: puffs racing out, small and white-hot at the nozzle, wide and red at the end
    const len = FLAME_REACH * TILE * roar;
    for (let i = 0; i < 30; i++) {
      const k = (i / 30 + t * 1.5) % 1;
      const x = nozzle + (len - nozzle) * k;
      const half = flameHalfWidth(x / TILE) * TILE * 0.8;
      const y = Math.sin(i * 12.9 + t * 6) * half * (0.35 + 0.65 * k);
      const r = (7 + 19 * k) * (0.8 + 0.3 * Math.sin(i * 5.1 + t * 11)) * roar;
      const col = k < 0.3 ? 0xfff0b0 : k < 0.65 ? 0xffa836 : 0xe0482a;
      g.fillStyle(col, 0.85 * (1 - k * 0.6)).fillCircle(x, y, r);
    }
  },
});
