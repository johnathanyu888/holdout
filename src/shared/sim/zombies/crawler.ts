// Crawler: what's inside a bloater. Small, quick, and gone in one good hit.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'crawler',
  label: 'Crawler',
  hp: 30,
  speed: 1.2,
  radius: 0.2,
});
