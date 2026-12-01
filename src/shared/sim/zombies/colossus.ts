// Colossus: the week's boss. Huge and slow; every 6s it smashes the ground, stopping the traps
// near it and cracking walls. Nothing shifts it. (Its health is the field's: see boss.ts.)

import { registerZombie } from '../core/registry';

registerZombie({
  type: 'colossus',
  label: 'Colossus',
  hp: 1500,
  speed: 0.5,
  radius: 0.42,
  smash: { every: 60, range: 2, jam: 16, wall: 80 },
  wallMul: 6,
  heavy: true,
});
