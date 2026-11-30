// Sprinter: every 3s it digs in for half a second, then bolts: nearly a tile every
// step of the way for 0.8s, and nothing slows it while it runs. Frail: catch it digging in.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'sprinter',
  label: 'Sprinter',
  hp: 55,
  speed: 1,
  radius: 0.27,
  bolt: { every: 30, wind: 5, dur: 8, mul: 3.4 },
});
