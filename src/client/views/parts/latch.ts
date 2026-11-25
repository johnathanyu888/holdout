// Lever (type "latch"): the handle is thrown to the left when off; when on, the
// sprite flips so the handle sits thrown to the right, and it glows warm.

import { PART_SCALE } from '../../core/assets';
import { registerPartView } from '../registry';

registerPartView({
  type: 'latch',
  update(sprite, ctx) {
    const on = ctx.sim ? ctx.sim.active : ((sprite.getData('leverOn') as boolean | undefined) ?? false);
    const was = sprite.getData('shownOn') === true;
    if (on !== was) {
      sprite.setFlipX(on).setData('shownOn', on).setData('flipAt', ctx.time);
    }
    // a quick pop as it's thrown
    const since = ctx.time - ((sprite.getData('flipAt') as number | undefined) ?? -9);
    const pop = since < 0.18 ? 1 + 0.1 * (1 - since / 0.18) : 1;
    const glow = 0.5 + 0.5 * Math.sin(ctx.time * 3);
    sprite.setScale(PART_SCALE * pop);
    sprite.setTint(on ? (255 << 16) | (Math.round(228 + 20 * glow) << 8) | Math.round(170 + 30 * glow) : 0xffffff);
  },
});
