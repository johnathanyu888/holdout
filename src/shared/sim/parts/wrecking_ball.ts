// Wrecking ball (action, needs 1). A post with a ball on a chain: while it has power
// and a zombie is within 2.2 tiles, it swings right round (0.8s), and half way round
// everyone in reach takes 50 (scaled by strength) and is knocked a tile outward,
// stunned for 0.6s. Then 2.2s to wind up again. Brutes don't budge. It's solid.

import { GRID, key } from '../../grid';
import { registerPart, zombieDef } from '../core/registry';

export const BALL_DAMAGE = 50;
export const BALL_REACH = 2.2;
export const BALL_COOLDOWN = 30;
export const BALL_SWING = 8;
const STUN = 6;
const NEEDS = 1;

registerPart({
  type: 'wrecking_ball',
  label: 'Wrecking ball',
  kind: 'action',
  needs: NEEDS,
  rotatable: false,
  solid: true,
  durability: 1200,
  range: BALL_REACH,
  initState: () => ({ cool: 0, swing: 0 }),
  act(ctx, p, input) {
    if ((p.s.cool ?? 0) > 0) p.s.cool = (p.s.cool ?? 0) - 1;
    const powered = input.c >= NEEDS || input.t >= NEEDS;
    const cx = p.x + 0.5;
    const cy = p.y + 0.5;
    const st = ctx.state;
    const near = () => st.zombies.filter((z) => !z.dead && !z.ext.enter && Math.hypot(z.x - cx, z.y - cy) <= BALL_REACH);
    if (powered && !p.s.cool && !p.s.swing && near().length) {
      p.s.swing = BALL_SWING;
      p.s.cool = BALL_COOLDOWN;
      ctx.emit({ type: 'partFired', partId: p.id });
    }
    if ((p.s.swing ?? 0) > 0) {
      p.s.swing = (p.s.swing ?? 0) - 1;
      if (p.s.swing === BALL_SWING / 2)
        for (const z of near()) {
          ctx.emit({ type: 'knock', id: z.id, partId: p.id, x: z.x, y: z.y });
          ctx.damage(z, BALL_DAMAGE, p.id);
          if (z.dead || zombieDef(z.type).heavy || (z.ext.phased ?? 0) > 0) continue;
          z.ext.stun = Math.max(z.ext.stun ?? 0, STUN);
          const d = Math.hypot(z.x - cx, z.y - cy) || 1;
          const nx = Math.max(0.3, Math.min(GRID - 0.3, z.x + (z.x - cx) / d));
          const ny = Math.max(0.3, Math.min(GRID - 0.3, z.y + (z.y - cy) / d));
          if ((st.wallHp[key(Math.floor(nx), Math.floor(ny))] ?? 0) > 0) continue;
          if (!z.ext.pushed) {
            z.ext.pushed = 1;
            z.ext.pfx = z.x;
            z.ext.pfy = z.y;
          }
          z.x = nx;
          z.y = ny;
        }
    }
    p.active = powered || (p.s.swing ?? 0) > 0;
  },
});
