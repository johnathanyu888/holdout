// Riot: armoured all over. It takes half damage until it's down to half its health, when the
// plates come off. Big hits, or a lot of small ones.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'riot',
  label: 'Riot',
  hp: 105,
  speed: 0.8,
  radius: 0.33,
  armor: { mul: 0.5, until: 0.5 },
  heavy: true,
});
