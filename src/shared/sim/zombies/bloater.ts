// Bloater: swells as it's hurt, and bursts when it dies: acid eats at every trap and wire
// within 1.6 tiles, and the pool it leaves goes on eating them for 3 more seconds; and two
// crawlers come out. Kill it away from your machine.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'bloater',
  label: 'Bloater',
  hp: 170,
  speed: 0.7,
  radius: 0.36,
  split: { type: 'crawler', count: 2 },
  acid: { range: 1.6, wear: 0.06, wire: 3, pool: 3 },
});
