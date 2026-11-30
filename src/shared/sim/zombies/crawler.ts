// Crawler: what's inside a bloater. Small, quick, and gone in one good hit.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'crawler',
  label: 'Crawler',
  hp: 28,
  speed: 1.3,
  radius: 0.2,
});
