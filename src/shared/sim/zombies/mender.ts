// Mender: every 2s it heals the hurt zombies within 2.2 tiles of it. It can't heal
// itself, so it's the one to kill first.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'mender',
  label: 'Mender',
  hp: 90,
  speed: 0.85,
  radius: 0.3,
  heal: { every: 20, range: 2.2, amount: 14 },
});
