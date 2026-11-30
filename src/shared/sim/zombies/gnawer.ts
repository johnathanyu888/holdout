// Gnawer: stops beside a wire for a second and a half and takes a bite out of it, twice at
// most, always the soundest one in reach. If the wire is live it gets a shock.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'gnawer',
  label: 'Gnawer',
  hp: 85,
  speed: 0.95,
  radius: 0.29,
  chew: { steps: 15, bite: 9, max: 2, shock: 40, rest: 24 },
});
