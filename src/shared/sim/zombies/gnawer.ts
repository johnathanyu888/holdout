// Gnawer: chews the wire it walks over, five times as fast as anyone else's feet.
// Keep it off your wires.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'gnawer',
  label: 'Gnawer',
  hp: 80,
  speed: 0.95,
  radius: 0.29,
  wireMul: 5,
});
