// Mender: every 1.8s everyone hurt within 2.6 tiles of it gets 24 health back. It
// can't heal itself: kill it first.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'mender',
  label: 'Mender',
  hp: 95,
  speed: 0.85,
  radius: 0.3,
  heal: { every: 18, range: 2.6, amount: 24 },
});
