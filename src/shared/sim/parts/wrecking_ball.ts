// Wrecking ball (action, needs 1). A post with a ball on a chain: while it has power
// and a zombie is in reach, it swings right round (0.8s), and half way round everyone
// in reach is hit (scaled by strength) and knocked a tile outward, stunned for 0.6s.
// The player sets the chain's length (config.chain, tiles): a longer one reaches
// further, but hits softer and takes longer to wind up again. Brutes don't budge. It's solid.

import { GRID, key } from '../../grid';
import { registerPart, zombieDef } from '../core/registry';

/** The chain's lengths (tiles it reaches), and what each does: the hit, and the wind-up (steps). */
export const BALL_CHAINS: readonly { reach: number; damage: number; cooldown: number }[] = [
  { reach: 1.5, damage: 110, cooldown: 24 },
  { reach: 2, damage: 100, cooldown: 27 },
  { reach: 2.5, damage: 90, cooldown: 30 },
  { reach: 3, damage: 80, cooldown: 34 },
  { reach: 3.5, damage: 70, cooldown: 38 },
];
export const BALL_CHAIN = 2.5;
/** The chain a setting means: the nearest length there is (the usual one if it's not set). */
export function ballChain(config?: Record<string, number> | null): (typeof BALL_CHAINS)[number] {
  const want = Number.isFinite(config?.chain) ? (config?.chain as number) : BALL_CHAIN;
  return BALL_CHAINS.reduce((a, b) => (Math.abs(b.reach - want) < Math.abs(a.reach - want) ? b : a));
}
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
  range: BALL_CHAIN,
  defaultConfig: { chain: BALL_CHAIN },
  initState: (p) => ({ cool: 0, swing: 0, chain: ballChain(p.config).reach }),
  act(ctx, p, input) {
    if ((p.s.cool ?? 0) > 0) p.s.cool = (p.s.cool ?? 0) - 1;
    const powered = input.c >= NEEDS || input.t >= NEEDS;
    const cx = p.x + 0.5;
    const cy = p.y + 0.5;
    const st = ctx.state;
    const chain = ballChain({ chain: p.s.chain ?? BALL_CHAIN });
    const near = () => st.zombies.filter((z) => !z.dead && !z.ext.enter && Math.hypot(z.x - cx, z.y - cy) <= chain.reach);
    if (powered && !p.s.cool && !p.s.swing && near().length) {
      p.s.swing = BALL_SWING;
      p.s.cool = chain.cooldown;
      ctx.emit({ type: 'partFired', partId: p.id });
    }
    if ((p.s.swing ?? 0) > 0) {
      p.s.swing = (p.s.swing ?? 0) - 1;
      if (p.s.swing === BALL_SWING / 2)
        for (const z of near()) {
          ctx.emit({ type: 'knock', id: z.id, partId: p.id, x: z.x, y: z.y });
          ctx.damage(z, chain.damage, p.id);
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
