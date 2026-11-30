// Crusher: in the raid the block hangs high between two rails, its shadow on the ground
// under it. When it's set off it jerks up, the shadow tightens, and it drops with a slam
// (squashed flat, white-hot for a moment), sits there, then winches back up on its chain.
// The dust, cracks and splat of the landing are in render/fx.ts.

import Phaser from 'phaser';
import { PART_SCALE } from '../../core/assets';
import { DEPTH } from '../../render/layers';
import { CRUSHER_COOLDOWN, CRUSHER_DOWN, CRUSHER_FALL } from '@shared/sim/parts/crusher';
import { registerPartView } from '../registry';

/** How high it hangs (px up the screen). */
const HIGH = 24;

function layers(sprite: Phaser.GameObjects.Image): { under: Phaser.GameObjects.Graphics; over: Phaser.GameObjects.Graphics } {
  let l = sprite.getData('crushFx') as ReturnType<typeof layers> | undefined;
  if (!l) {
    const made = { under: sprite.scene.add.graphics(), over: sprite.scene.add.graphics() };
    sprite.setData('crushFx', made);
    sprite.once(Phaser.GameObjects.Events.DESTROY, () => (made.under.destroy(), made.over.destroy()));
    l = made;
  }
  return l;
}

registerPartView({
  type: 'crusher',
  update(sprite, ctx) {
    const { under, over } = layers(sprite);
    under.clear();
    over.clear();
    const home = sprite.getData('home') as { x: number; y: number };
    const base = DEPTH.parts + home.y;
    if (!ctx.sim) {
      sprite.setPosition(home.x, home.y).setScale(PART_SCALE).setDepth(base).setTint(ctx.powered ? 0xffffff : 0xd0d0d0);
      return;
    }
    const a = ctx.alpha ?? 0;
    const fall = ctx.sim.s.fall ?? 0;
    const cool = ctx.sim.s.cool ?? 0;
    // up: 1 hanging, a bit over 1 as it jerks up, 0 on the ground
    let up = 1;
    let squash = 0;
    let hot = 0;
    if (fall > 0) {
      const k = Math.min(1, (CRUSHER_FALL - fall + a) / CRUSHER_FALL);
      // a jerk up for the first half, then it drops, faster and faster
      up = k < 0.5 ? 1 + 0.5 * Math.sin((k / 0.5) * Math.PI * 0.5) : 1.5 * (1 - ((k - 0.5) / 0.5) ** 2);
    } else if (cool > 0) {
      const since = CRUSHER_COOLDOWN - cool + a;
      if (since < CRUSHER_DOWN) {
        up = 0;
        const s = Math.max(0, 1 - since / 3);
        squash = 0.2 * s * Math.cos(since * 2.6);
        hot = Math.max(0, 1 - since / 2);
      } else up = Math.min(1, (since - CRUSHER_DOWN) / (CRUSHER_COOLDOWN - CRUSHER_DOWN));
    } else up = 1 + (ctx.powered ? 0.06 * Math.sin(ctx.time * 6) : 0);
    const winching = cool > 0 && up > 0 && up < 1;
    const y = home.y - HIGH * up + (winching ? Math.sin(ctx.time * 40) * 0.8 : 0);
    // the shadow on the ground: wide and soft when it's high, tight and dark as it lands
    under.setDepth(base - 1);
    under.fillStyle(0x000000, 0.42 - 0.16 * Math.min(1, up)).fillRoundedRect(home.x - 27 - 3 * up, home.y - 25 - 3 * up, 54 + 6 * up, 54 + 6 * up, 8);
    // red corners on the ground while it's armed
    const armed = fall > 0 || (cool <= 0 && ctx.powered);
    under.lineStyle(3, armed ? 0xff5a4f : 0x6b7580, armed ? 0.95 : 0.6);
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const)
      under.lineBetween(home.x + sx * 29, home.y + sy * 29, home.x + sx * 17, home.y + sy * 29).lineBetween(home.x + sx * 29, home.y + sy * 29, home.x + sx * 29, home.y + sy * 17);
    // the rails it runs on, the bar across the top, and the chain to the block
    const top = home.y - HIGH - 32;
    over.setDepth(base + 21_990);
    for (const sx of [-31, 31]) {
      over.fillStyle(0x25282c, 1).fillRoundedRect(home.x + sx - 4.5, top, 9, home.y + 26 - top, 4);
      over.fillStyle(0x8e98a2, 1).fillRoundedRect(home.x + sx - 2.2, top + 2.5, 4.4, home.y + 23 - top, 2);
    }
    over.fillStyle(0x25282c, 1).fillRoundedRect(home.x - 36, top - 6, 72, 13, 5);
    over.fillStyle(0xffd34d, 1).fillRoundedRect(home.x - 33, top - 3.2, 66, 7.4, 3);
    for (let i = 0; i < 4; i++) over.fillStyle(0x25282c, 1).fillRect(home.x - 27 + i * 16, top - 3.2, 7, 7.4);
    const from = top + 6;
    const to = y - 20;
    const links = Math.max(1, Math.round((to - from) / 8));
    for (let i = 0; i <= links; i++) over.fillStyle(i % 2 ? 0x3a4250 : 0xaeb6bf, 1).fillCircle(home.x, from + ((to - from) * i) / links, 3.2);
    sprite
      .setPosition(home.x, y)
      .setDepth(base + 22_000)
      .setScale(PART_SCALE * (0.94 + 0.08 * Math.min(1.5, up)) * (1 + squash), PART_SCALE * (0.94 + 0.08 * Math.min(1.5, up)) * (1 - squash));
    if (hot > 0.3) sprite.setTintFill(0xfff2d8);
    else sprite.setTint(ctx.powered || fall > 0 || cool > 0 ? 0xffffff : 0xc4c4c4);
  },
});
