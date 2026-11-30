// Brute: a wall on legs. Slow and very tough, punches through walls four times as
// hard, and pistons can't shove it.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'brute',
  label: 'Brute',
  hp: 230,
  speed: 0.65,
  radius: 0.38,
  wallMul: 4,
  heavy: true,
});
