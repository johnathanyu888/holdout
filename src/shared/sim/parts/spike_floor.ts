// Spike floor (action, needs 1). While it has power (steady, or a tick), the
// spikes punch up every 1s (10 steps): 35 damage to every zombie on the tile,
// scaled by strength. Zombies on powered spikes move at half speed, so they
// take more punches (and longer on a saw beside them). Wears with each punch.
// `active` = spikes up (powered).

import { registerPart } from '../core/registry';

export const SPIKE_PUNCH = 35;
export const SPIKE_COOLDOWN = 10;
export const SPIKE_SLOW = 0.5;
const NEEDS = 1;
const SHOW_STEPS = 3;

registerPart({
  type: 'spike_floor',
  label: 'Spike floor',
  kind: 'action',
  needs: NEEDS,
  rotatable: false,
  durability: 900,
  initState: () => ({ cool: 0, show: 0 }),
  act(ctx, p, input) {
    if ((p.s.cool ?? 0) > 0) p.s.cool = (p.s.cool ?? 0) - 1;
    if ((p.s.show ?? 0) > 0) p.s.show = (p.s.show ?? 0) - 1;
    const powered = input.c >= NEEDS || input.t >= NEEDS;
    const on = ctx.zombiesOn(p.x, p.y);
    if (powered) {
      for (const z of on) {
        z.slowMul = Math.min(z.slowMul, SPIKE_SLOW);
        z.ext.spikedAt = ctx.state.tick; // for the Shred combo (a saw right after spikes)
      }
      if (!p.s.cool && on.length) {
        p.s.cool = SPIKE_COOLDOWN;
        p.s.show = SHOW_STEPS;
        ctx.emit({ type: 'partFired', partId: p.id });
        for (const z of on) ctx.damage(z, SPIKE_PUNCH, p.id);
      }
    }
    p.active = powered || (p.s.show ?? 0) > 0;
  },
});
