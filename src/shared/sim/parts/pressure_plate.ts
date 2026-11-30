// Pressure plate: constant power (strength 10) while a zombie stands on it, and
// for 3s (30 steps) after the last one steps off: long enough for the traps
// further along the path to keep running while that zombie walks through them.
// Traps on a plate only run (and wear) while zombies are about. It has the power for one
// trap: the nearest one that nothing else runs (see powerPreview's plateTrap).

import { registerPart } from '../core/registry';
import { SOURCE_STRENGTH } from '../core/types';

export const PLATE_HOLD_STEPS = 30;

registerPart({
  type: 'pressure_plate',
  label: 'Pressure plate',
  kind: 'trigger',
  needs: 0,
  oneTrap: true,
  rotatable: false,
  initState: () => ({ hold: 0 }),
  sense(ctx, p) {
    const occupied = ctx.zombiesOn(p.x, p.y).length > 0;
    p.s.hold = occupied ? PLATE_HOLD_STEPS : Math.max(0, (p.s.hold ?? 0) - 1);
    const on = occupied || (p.s.hold ?? 0) > 0;
    if (on && !p.active) ctx.emit({ type: 'partFired', partId: p.id });
    p.active = on;
    return on ? { layer: 'c', strength: SOURCE_STRENGTH } : null;
  },
});
