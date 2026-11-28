// Screamer: tougher and a little slower than a shambler. Every 5s, if other
// zombies are within 3 tiles, it stops for 1s and screams; everyone who hears it
// is enraged for 3s and moves 60% faster. Kill it first, or keep it apart.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'screamer',
  label: 'Screamer',
  hp: 140,
  speed: 0.8,
  radius: 0.32,
  scream: { every: 50, range: 3, boost: 1.6, dur: 30, pause: 10 },
});
