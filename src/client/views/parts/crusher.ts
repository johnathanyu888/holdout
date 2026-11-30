// Crusher: the block hangs high (big, with a wide shadow) and drops on its tile with a
// slam (small, flat), then winches slowly back up.

import { PART_SCALE } from '../../core/assets';
import { CRUSHER_COOLDOWN, CRUSHER_DOWN } from '@shared/sim/parts/crusher';
import { registerPartView } from '../registry';

registerPartView({
  type: 'crusher',
  update(sprite, ctx) {
    const cool = ctx.sim ? (ctx.sim.s.cool ?? 0) - (ctx.alpha ?? 0) : 0;
    const since = ctx.sim && cool > 0 ? CRUSHER_COOLDOWN - cool : 99;
    // 0 = up, 1 = down
    const down = since < 1 ? since : since < CRUSHER_DOWN ? 1 : since < CRUSHER_COOLDOWN ? 1 - (since - CRUSHER_DOWN) / (CRUSHER_COOLDOWN - CRUSHER_DOWN) : 0;
    const bob = down === 0 && ctx.powered ? 0.012 * Math.sin(ctx.time * 5) : 0;
    sprite.setScale(PART_SCALE * (1.08 + bob - 0.24 * down));
    sprite.setTint(down > 0.95 ? 0xffd9c9 : ctx.powered ? 0xffffff : 0xb8b8b8);
  },
});
