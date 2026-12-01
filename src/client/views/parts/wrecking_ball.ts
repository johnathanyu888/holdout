// Wrecking ball: the ball hangs beside its post, its chain out further the longer it's set;
// when it swings, the chain runs out and the ball goes right round (a smear behind it),
// then reels in. Setting the chain's length swings it once, to show where it reaches.

import Phaser from 'phaser';
import { TILE } from '@shared/grid';
import { BALL_SWING, ballChain } from '@shared/sim/parts/wrecking_ball';
import { registerPartView } from '../registry';

function layer(sprite: Phaser.GameObjects.Image): Phaser.GameObjects.Graphics {
  let g = sprite.getData('ballFx') as Phaser.GameObjects.Graphics | undefined;
  if (!g) {
    const made = sprite.scene.add.graphics();
    sprite.setData('ballFx', made);
    sprite.once(Phaser.GameObjects.Events.DESTROY, () => made.destroy());
    g = made;
  }
  return g;
}

registerPartView({
  type: 'wrecking_ball',
  update(sprite, ctx) {
    const g = layer(sprite);
    const swing = ctx.sim ? (ctx.sim.s.swing ?? 0) : 0;
    const reach = ballChain(ctx.sim ? { chain: ctx.sim.s.chain ?? Number.NaN } : (sprite.getData('config') as Record<string, number> | undefined)).reach;
    // the length was just changed: a trial swing
    const was = sprite.getData('ballReach') as number | undefined;
    if (was !== reach) {
      sprite.setData('ballReach', reach);
      if (was !== undefined && !ctx.sim) sprite.setData('ballTry', ctx.time);
    }
    const trial = ctx.sim ? 1 : (ctx.time - ((sprite.getData('ballTry') as number | undefined) ?? -9)) / 0.9;
    const on = swing > 0 || trial < 1;
    const k = swing > 0 ? Math.min(1, (BALL_SWING - swing + (ctx.alpha ?? 0)) / BALL_SWING) : on ? trial : 0;
    const restOut = TILE * (0.36 + 0.06 * (reach - 1.5));
    const out = on ? restOut + (reach * TILE - 14 - restOut) * Math.sin(Math.PI * Math.min(1, k * 1.05)) : restOut;
    const a = Math.PI * 0.25 + (on ? Math.PI * 2 * (k * k * (3 - 2 * k)) : ctx.powered ? 0.08 * Math.sin(ctx.time * 2.2) : 0);
    const x = sprite.x + Math.cos(a) * out;
    const y = sprite.y + Math.sin(a) * out;
    g.clear().setDepth(sprite.depth + (on ? 22_000 : 1));
    // the smear behind it
    if (on)
      for (let i = 1; i <= 6; i++) {
        const b = a - i * 0.16;
        g.fillStyle(0x3a4250, 0.2 * (1 - i / 7)).fillCircle(sprite.x + Math.cos(b) * out, sprite.y + Math.sin(b) * out, 17 - i);
      }
    // chain, then the ball with its shadow
    g.lineStyle(6, 0x25282c, 1).lineBetween(sprite.x, sprite.y, x, y);
    const links = Math.max(2, Math.round(out / 9));
    for (let i = 1; i < links; i++) g.fillStyle(i % 2 ? 0xaeb6bf : 0x7e8892, 1).fillCircle(sprite.x + ((x - sprite.x) * i) / links, sprite.y + ((y - sprite.y) * i) / links, 2.6);
    g.fillStyle(0x000000, 0.25).fillCircle(x + 4, y + (on ? 12 : 5), 16);
    g.fillStyle(0x1e2328, 1).fillCircle(x, y, 17);
    g.fillStyle(0x3a4250, 1).fillCircle(x, y, 14.5);
    g.fillStyle(0x566072, 1).fillCircle(x - 4, y - 4, 7);
    g.fillStyle(0x8e98a2, 1).fillCircle(x - 6, y - 6, 2.8);
    sprite.setTint(ctx.powered || on ? 0xffffff : 0xb8b8b8);
  },
});
