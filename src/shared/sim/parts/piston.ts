// Piston (action, needs 1, rotatable). Shoves every zombie on the tile in front
// of it two tiles further on, in the direction it faces, and stuns it for 1s
// (it can't move). If a wall, rock or the lawn edge stops it short, it slams
// into it and takes 30; a clean shove does 10 (both scaled by strength).
// Shove them onto a saw or spikes and they sit there, stunned, being cut.
//  Steady power: armed. It fires whenever a zombie is on the front tile, then
//    needs 1s (10 steps) to reset.
//  Tick: one shot on the rising edge, if anything is in front.
// Each push wears it a little.
// The point: shove zombies into spikes, saws or a Tesla coil's reach.
// It's solid: zombies walk round it, never over it.

import { zombieDef } from '../core/registry';
import { phased } from '../core/sim';
import { GRID, key } from '../../grid';
import { registerPart } from '../core/registry';
import { powerMul } from '../core/types';

export const PISTON_SLAM = 30;
/** Tiles a shove moves a zombie. */
export const PISTON_REACH = 2;
/** Steps a shoved zombie stands dazed (1s). */
export const PISTON_STUN = 10;
/** Every shove hurts a little too (scaled by strength). */
export const PISTON_SHOVE = 10;
export const PISTON_COOLDOWN = 10;
const PISTON_WEAR = 10;
const NEEDS = 1;
const SHOW_STEPS = 4;
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

registerPart({
  type: 'piston',
  label: 'Piston',
  kind: 'action',
  needs: NEEDS,
  rotatable: true,
  solid: true, // zombies walk round a piston, not over it
  durability: 300,
  initState: () => ({ last: 0, cool: 0, show: 0 }),
  act(ctx, p, input) {
    if ((p.s.cool ?? 0) > 0) p.s.cool = (p.s.cool ?? 0) - 1;
    if ((p.s.show ?? 0) > 0) p.s.show = (p.s.show ?? 0) - 1;
    const held = input.c >= NEEDS;
    const tickOn = input.t >= NEEDS;
    const rising = tickOn && !p.s.last;
    p.s.last = tickOn ? 1 : 0;
    const dx = DX[p.rot] as number;
    const dy = DY[p.rot] as number;
    const fx = p.x + dx;
    const fy = p.y + dy;
    const inFront = fx >= 0 && fy >= 0 && fx < GRID && fy < GRID ? ctx.zombiesOn(fx, fy).filter((z) => !z.ext.enter) : [];
    if ((held || rising) && !p.s.cool && inFront.length) {
      p.s.cool = PISTON_COOLDOWN;
      p.s.show = SHOW_STEPS;
      ctx.emit({ type: 'partFired', partId: p.id });
      const st = ctx.state;
      const blockedAt = (n: number) => {
        const tx = fx + dx * n;
        const ty = fy + dy * n;
        return tx < 0 || ty < 0 || tx >= GRID || ty >= GRID || (st.wallHp[key(tx, ty)] ?? 0) > 0;
      };
      // how far it can go: up to PISTON_REACH tiles, stopping short of anything solid
      let reach = 0;
      while (reach < PISTON_REACH && !blockedAt(reach + 1)) reach++;
      const slam = reach < PISTON_REACH;
      for (const z of inFront) {
        if (zombieDef(z.type).heavy || phased(z)) {
          ctx.damage(z, PISTON_SHOVE, p.id); // too heavy to shove, or not quite there
          continue;
        }
        z.ext.stun = PISTON_STUN;
        if (reach === 0) {
          ctx.damage(z, PISTON_SLAM, p.id);
          continue;
        }
        const fromX = z.x;
        const fromY = z.y;
        // Remember where it was, so this step's motion (and the slide on screen) starts there.
        if (!z.ext.pushed) {
          z.ext.pushed = 1;
          z.ext.pfx = fromX;
          z.ext.pfy = fromY;
        }
        z.x += dx * reach;
        z.y += dy * reach;
        ctx.emit({ type: 'push', id: z.id, partId: p.id, fromX, fromY, x: z.x, y: z.y });
        ctx.damage(z, slam ? PISTON_SLAM : PISTON_SHOVE, p.id);
      }
      ctx.wear(p, PISTON_WEAR * powerMul(p.s.pw ?? 0));
    }
    // Steady power keeps the head out; a tick shows it punched out for a moment.
    p.active = held || (p.s.show ?? 0) > 0;
  },
});
