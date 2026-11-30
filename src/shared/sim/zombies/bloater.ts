// Bloater: swells as it's hurt, and bursts when it dies: acid eats a fifth of every trap
// within 1.4 tiles (and wires), and two crawlers come out. Kill it away from your machine.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'bloater',
  label: 'Bloater',
  hp: 120,
  speed: 0.7,
  radius: 0.36,
  split: { type: 'crawler', count: 2 },
  acid: { range: 1.4, wear: 0.2, wire: 12 },
});
