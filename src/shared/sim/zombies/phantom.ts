// Phantom: every 3.5s it blinks 2 tiles ahead along its path, past whatever traps are
// there, and never onto a spot where another zombie died. Spread your traps out.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'phantom',
  label: 'Phantom',
  hp: 70,
  speed: 0.9,
  radius: 0.28,
  blink: { every: 35, tiles: 2, ghost: 4 },
});
