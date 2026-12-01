// Brood: a walking nest. It's slow and not so tough, but when it dies four crawlers come out.
// Kill it well before the house.

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'brood',
  label: 'Brood',
  hp: 110,
  speed: 0.75,
  radius: 0.34,
  split: { type: 'crawler', count: 4 },
});
