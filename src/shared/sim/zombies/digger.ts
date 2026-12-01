// Digger: every 4.5s it goes under the ground for a second and a half and walks on: no trap
// touches it down there. Spread your traps along its path.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'digger',
  label: 'Digger',
  hp: 75,
  speed: 0.9,
  radius: 0.28,
  dig: { every: 45, dur: 15 },
});
