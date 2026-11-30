// Crusher (action, needs 1). A heavy block over its tile: while it has power and a
// zombie is under it, it slams down for 120 damage to every zombie on the tile
// (scaled by strength), stuns what survives for 0.5s, and takes 2.2s to winch back
// up. One big hit: best on tough zombies, wasted on a lone crawler.

import { registerPart } from '../core/registry';

export const CRUSHER_DAMAGE = 120;
export const CRUSHER_COOLDOWN = 22;
/** Steps the block stays down. */
export const CRUSHER_DOWN = 5;
const STUN = 5;
const NEEDS = 1;

registerPart({
  type: 'crusher',
  label: 'Crusher',
  kind: 'action',
  needs: NEEDS,
  rotatable: false,
  durability: 1500,
  initState: () => ({ cool: 0 }),
  act(ctx, p, input) {
    if ((p.s.cool ?? 0) > 0) p.s.cool = (p.s.cool ?? 0) - 1;
    const powered = input.c >= NEEDS || input.t >= NEEDS;
    if (powered && !p.s.cool) {
      // well under it, not just clipping the edge
      const on = ctx.zombiesOn(p.x, p.y).filter((z) => Math.max(Math.abs(z.x - p.x - 0.5), Math.abs(z.y - p.y - 0.5)) < 0.38);
      if (on.length) {
        p.s.cool = CRUSHER_COOLDOWN;
        ctx.emit({ type: 'partFired', partId: p.id });
        for (const z of ctx.zombiesOn(p.x, p.y)) {
          ctx.damage(z, CRUSHER_DAMAGE, p.id);
          z.ext.stun = Math.max(z.ext.stun ?? 0, STUN);
        }
      }
    }
    p.active = powered;
  },
});
