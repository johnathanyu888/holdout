// Sprinter: fast and frail. Nearly twice a shambler's pace, so it's off a trap before
// the trap has done much: slow it (spikes, Freeze) or hit it all at once.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'sprinter',
  label: 'Sprinter',
  hp: 45,
  speed: 1.6,
  radius: 0.27,
});
