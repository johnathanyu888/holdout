// Mortar (action, needs 1). Ranged and slow: while it has power it charges, and
// a full charge takes 4s (40 steps) of power. Charged, it waits for zombies in
// range (5 tiles), lobs a shell at the spot that catches the most of them, and
// 0.8s (8 steps) later the shell bursts: 90 damage to every zombie within 0.6
// tiles, falling off to 40% at the edge of a 1.5-tile blast, and everyone caught
// is staggered for 0.4s. Damage scales with strength, as for every trap.
// Charge holds while unpowered, so a lever flipped early has it ready; a plate's
// short bursts of power charge it slowly. It is solid (zombies walk round it).
// Ammo: every shell is one block of stone, loaded during the build
// (config.ammo); with none left it charges but can't fire.
//
// State: charge (steps), and while a shell is in the air: flight (steps left),
// tx, ty (where it lands, tile units). The view draws the arc from these.

import { dist } from '../../grid';
import { registerPart } from '../core/registry';
import type { Zombie } from '../core/types';

export const MORTAR_CHARGE_STEPS = 40;
export const MORTAR_RANGE = 5;
export const MORTAR_FLIGHT_STEPS = 8;
export const MORTAR_BLAST = 1.5;
export const MORTAR_DAMAGE = 90;
const CORE = 0.6;
const STAGGER = 4;
const WEAR_PER_SHOT = 70;
const NEEDS = 1;

/** The zombie the most others are clustered round (ties: lowest id), among those in reach. */
function bestTarget(list: Zombie[], cx: number, cy: number): Zombie | null {
  let best: Zombie | null = null;
  let bestN = 0;
  for (const z of list) {
    const d = dist(z.x - cx, z.y - cy);
    if (d > MORTAR_RANGE) continue;
    let n = 0;
    for (const o of list) if (dist(o.x - z.x, o.y - z.y) <= MORTAR_BLAST) n++;
    if (n > bestN || (n === bestN && best && z.id < best.id)) {
      best = z;
      bestN = n;
    }
  }
  return best;
}

registerPart({
  type: 'mortar',
  label: 'Mortar',
  kind: 'action',
  needs: NEEDS,
  rotatable: false,
  solid: true,
  durability: 1200,
  range: MORTAR_RANGE,
  defaultConfig: { ammo: 0 },
  initState: (p) => ({ charge: 0, flight: 0, tx: 0, ty: 0, ammo: p.config.ammo ?? 0 }),
  act(ctx, p, input) {
    const powered = input.c >= NEEDS || input.t >= NEEDS;
    // a shell in the air: land it
    if ((p.s.flight ?? 0) > 0) {
      p.s.flight = (p.s.flight ?? 0) - 1;
      if (!p.s.flight) {
        const x = p.s.tx ?? 0;
        const y = p.s.ty ?? 0;
        ctx.emit({ type: 'blast', partId: p.id, x, y, r: MORTAR_BLAST });
        const live = ctx.state.zombies.filter((z) => !z.dead && !z.ext.enter);
        for (const z of live) {
          const d = dist(z.x - x, z.y - y);
          if (d > MORTAR_BLAST) continue;
          const f = d <= CORE ? 1 : 1 - 0.6 * ((d - CORE) / (MORTAR_BLAST - CORE));
          z.ext.dazed = (z.ext.stun ?? 0) > 0 ? 1 : 0; // already stunned: a critical hit
          ctx.damage(z, MORTAR_DAMAGE * f, p.id);
          z.ext.dazed = 0;
          z.ext.stun = Math.max(z.ext.stun ?? 0, STAGGER);
        }
      }
    }
    if (powered && (p.s.charge ?? 0) < MORTAR_CHARGE_STEPS) p.s.charge = (p.s.charge ?? 0) + 1;
    p.active = powered;
    if ((p.s.charge ?? 0) < MORTAR_CHARGE_STEPS || (p.s.flight ?? 0) > 0 || !powered || (p.s.ammo ?? 0) <= 0) return;
    const live = ctx.state.zombies.filter((z) => !z.dead && !z.ext.enter);
    const target = bestTarget(live, p.x + 0.5, p.y + 0.5);
    if (!target) return;
    // fire: aim where it will be (a little ahead along its heading)
    p.s.charge = 0;
    p.s.ammo = (p.s.ammo ?? 0) - 1;
    p.s.flight = MORTAR_FLIGHT_STEPS;
    p.s.tx = target.x + (target.ext.hx ?? 0) * target.speed * 0.6;
    p.s.ty = target.y + (target.ext.hy ?? 0) * target.speed * 0.6;
    ctx.emit({ type: 'partFired', partId: p.id });
    ctx.wear(p, WEAR_PER_SHOT);
  },
});
