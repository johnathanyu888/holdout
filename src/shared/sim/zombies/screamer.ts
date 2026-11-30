// Screamer: stops and screams, and every zombie within 3 tiles charges for 3s.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'screamer',
  label: 'Screamer',
  hp: 130,
  speed: 0.8,
  radius: 0.32,
  scream: { every: 45, range: 3.2, boost: 1.8, dur: 30, pause: 10 },
});
