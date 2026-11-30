// Flamethrower (action, needs 1, rotatable). While it has power and a zombie is in
// front of it, it throws a widening cone of fire 3 tiles long: 3 damage a step (30 a
// second) to everyone in it, scaled by strength, and whoever it touches burns on for
// 2s after (5 damage every half second). It's solid, and its fire goes over walls and
// wire. Wears by the damage it does (so it costs nothing while no one is there).

import { registerPart } from '../core/registry';
import type { Zombie } from '../core/types';

export const FLAME_DAMAGE = 3;
export const FLAME_REACH = 3.2;
export const FLAME_BURN_STEPS = 20;
const NEEDS = 1;
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

/** How wide the fire is (to either side) this far out. */
export const flameHalfWidth = (ahead: number): number => 0.3 + 0.36 * ahead;

export function inFlame(z: Zombie, x: number, y: number, rot: number): boolean {
  const dx = z.x - (x + 0.5);
  const dy = z.y - (y + 0.5);
  const ahead = dx * (DX[rot] as number) + dy * (DY[rot] as number);
  const side = Math.abs(dx * (DY[rot] as number) - dy * (DX[rot] as number));
  return ahead > 0.3 && ahead <= FLAME_REACH && side <= flameHalfWidth(ahead);
}

registerPart({
  type: 'flame_vent',
  label: 'Flamethrower',
  kind: 'action',
  needs: NEEDS,
  rotatable: true,
  solid: true,
  durability: 1300,
  initState: () => ({ on: 0 }),
  act(ctx, p, input) {
    const powered = input.c >= NEEDS || input.t >= NEEDS;
    const hit = powered ? ctx.state.zombies.filter((z) => !z.dead && !z.ext.enter && inFlame(z, p.x, p.y, p.rot)) : [];
    // (it keeps roaring a moment after the last one, so it doesn't flicker)
    if (hit.length) {
      if (!p.s.on) ctx.emit({ type: 'partFired', partId: p.id });
      p.s.on = 4;
    } else if ((p.s.on ?? 0) > 0) p.s.on = (p.s.on ?? 0) - 1;
    for (const z of hit) {
      if (!(z.ext.burn ?? 0)) ctx.emit({ type: 'ignite', id: z.id, x: z.x, y: z.y });
      z.ext.burn = FLAME_BURN_STEPS;
      ctx.damage(z, FLAME_DAMAGE, p.id);
    }
    p.active = powered && (p.s.on ?? 0) > 0;
  },
});
