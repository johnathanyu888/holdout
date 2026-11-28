// Mortar: a ring round it fills as it charges (and glows when ready); when it
// fires, the barrel kicks, and the shell arcs through the air to where it lands
// (a growing shadow on the ground marks the spot). The blast itself is an fx.

import Phaser from 'phaser';
import { TILE } from '@shared/grid';
import { MORTAR_CHARGE_STEPS, MORTAR_FLIGHT_STEPS } from '@shared/sim/parts/mortar';
import { PART_SCALE } from '../../core/assets';
import { tileUnitToWorld } from '../../render/layers';
import { registerPartView } from '../registry';

function layer(sprite: Phaser.GameObjects.Image): Phaser.GameObjects.Graphics {
  let g = sprite.getData('mortarFx') as Phaser.GameObjects.Graphics | undefined;
  if (!g) {
    const made = sprite.scene.add.graphics();
    sprite.setData('mortarFx', made);
    sprite.once(Phaser.GameObjects.Events.DESTROY, () => made.destroy());
    g = made;
  }
  return g;
}

registerPartView({
  type: 'mortar',
  update(sprite, ctx) {
    const g = layer(sprite);
    g.clear().setDepth(sprite.depth + 2000);
    const sp = ctx.sim;
    // between sim steps, carry on smoothly (the sim moves 10 times a second, the screen 60)
    const a = ctx.alpha ?? 1;
    const rawCharge = sp ? (sp.s.charge ?? 0) + (sp.active && (sp.s.charge ?? 0) < MORTAR_CHARGE_STEPS ? a : 0) : 0;
    const charge = sp ? rawCharge / MORTAR_CHARGE_STEPS : ctx.powered ? 1 : 0;
    const ready = charge >= 1;
    // the charge ring
    const r = TILE * 0.44;
    g.lineStyle(5, 0x1e2328, 0.55).strokeCircle(sprite.x, sprite.y, r);
    if (charge > 0) {
      const glow = ready ? 0.75 + 0.25 * Math.sin(ctx.time * 8) : 1;
      g.lineStyle(4, ready ? 0xffd34d : 0xd9823b, glow);
      g.beginPath().arc(sprite.x, sprite.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, charge)).strokePath();
    }
    // recoil when it fires
    const flight = sp ? (sp.s.flight ?? 0) : 0;
    const kick = flight > MORTAR_FLIGHT_STEPS - 3 ? 0.9 : 1;
    sprite.setScale(PART_SCALE * kick);
    sprite.setTint(ctx.powered || flight ? 0xffffff : 0xb8b8b8);
    // the shell in the air
    if (sp && flight > 0) {
      const t = Math.min(1, (MORTAR_FLIGHT_STEPS - flight + a) / MORTAR_FLIGHT_STEPS);
      const tx = tileUnitToWorld(sp.s.tx ?? 0);
      const ty = tileUnitToWorld(sp.s.ty ?? 0);
      const x = sprite.x + (tx - sprite.x) * t;
      const yGround = sprite.y + (ty - sprite.y) * t;
      const h = Math.sin(Math.PI * t) * TILE * 1.6;
      // where it will land: a shadow that tightens as it falls
      g.fillStyle(0x000000, 0.18 + 0.25 * t).fillEllipse(tx, ty, TILE * (1.2 - 0.6 * t), TILE * (0.6 - 0.3 * t));
      g.lineStyle(2, 0xe0483a, 0.35 + 0.4 * t).strokeCircle(tx, ty, TILE * 1.5 * (1.1 - 0.4 * t));
      g.fillStyle(0x000000, 0.25).fillEllipse(x, yGround, 14, 7);
      g.fillStyle(0x1e2328, 1).fillCircle(x, yGround - h, 8);
      g.fillStyle(0x4a5260, 1).fillCircle(x, yGround - h, 6);
      g.fillStyle(0xffd34d, 1).fillCircle(x + 2, yGround - h - 2, 2);
    }
  },
});
