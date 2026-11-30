// Phantom: every 4s it fades for 1.2s, and while it's faded nothing touches it. Give
// it a long gauntlet, not one big trap.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'phantom',
  label: 'Phantom',
  hp: 75,
  speed: 0.95,
  radius: 0.28,
  phase: { every: 40, dur: 12 },
});
