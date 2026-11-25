// Lever (type id "latch", kept so saves still load): a switch that makes power,
// like a lever in Minecraft. Flip it on and it sends steady power (strength 10)
// into its wires on every side; flip it off and it stops. Flip it while
// building (from its card) to choose how the raid starts, and flip it again any
// time during the raid. Its power counts as sensor power (no inlet limit).
//
// Flips during the raid reach the sim through SimState.activate (part ids),
// applied at the start of the next step, so runs stay deterministic.

import { registerPart } from '../core/registry';
import { SOURCE_STRENGTH } from '../core/types';

registerPart({
  type: 'latch',
  label: 'Lever',
  kind: 'trigger',
  needs: 0,
  rotatable: false,
  defaultConfig: { on: 0 },
  // In the build preview a lever that's on powers its wires like any source.
  previewSource: (p) => (p.config?.on ?? 0) > 0,
  initState: (p) => ({ on: (p.config.on ?? 0) > 0 ? 1 : 0, go: 0 }),
  sense(ctx, p) {
    if (p.s.go) {
      p.s.go = 0;
      p.s.on = p.s.on ? 0 : 1;
      ctx.emit({ type: 'partFired', partId: p.id });
    }
    p.active = p.s.on === 1;
    return p.active ? { layer: 'c', strength: SOURCE_STRENGTH } : null;
  },
});
