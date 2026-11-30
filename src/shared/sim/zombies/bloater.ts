// Bloater: bursts when it dies, and two crawlers come out. Kill it early, with traps
// still ahead of what's inside.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'bloater',
  label: 'Bloater',
  hp: 110,
  speed: 0.7,
  radius: 0.36,
  split: { type: 'crawler', count: 2 },
});
