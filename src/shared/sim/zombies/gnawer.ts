// Gnawer: stops beside a wire for a second and takes a third of it in one bite, twice.
// If the wire is live it gets a shock.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'gnawer',
  label: 'Gnawer',
  hp: 85,
  speed: 0.95,
  radius: 0.29,
  chew: { steps: 10, bite: 20, max: 2, shock: 35, rest: 12 },
});
