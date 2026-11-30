// Brute: slow and very tough. Every 5s it smashes the ground: traps within 1.5 tiles
// stop for 1.8s and walls crack. Pistons and wrecking balls can't shift it.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'brute',
  label: 'Brute',
  hp: 200,
  speed: 0.65,
  radius: 0.38,
  smash: { every: 50, range: 1.5, jam: 18, wall: 30 },
  wallMul: 3,
  heavy: true,
});
