// Shambler: the standard zombie. Slow and plain; comes in groups.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'shambler',
  label: 'Shambler',
  hp: 70,
  speed: 0.9,
  radius: 0.3,
});
