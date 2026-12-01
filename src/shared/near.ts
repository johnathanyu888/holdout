// A night lost, put by how near it was to held.

import { type SimState, zombieDef } from './sim';

export interface Near {
  /** The big words, and the small ones after them. */
  big: string;
  small: string;
  /** How much of the wave was beaten (0 to 99): the dead, and what the hurt had lost. */
  pct: number;
}

export function nearMiss(st: SimState): Near {
  const coming = st.schedule.length - st.scheduleIdx;
  const alive = st.zombies.filter((z) => !z.dead);
  const left = alive.length + coming;
  const total = st.stats.killed + left;
  const hurt = alive.reduce((n, z) => n + Math.max(0, 1 - z.hp / z.maxHp), 0);
  const pct = total ? Math.min(99, Math.floor(((st.stats.killed + hurt) / total) * 100)) : 0;
  if (left >= 1 && left <= 3 && st.stats.killed > 0) return { big: `${left} zombie${left === 1 ? '' : 's'}`, small: 'from holding the night', pct };
  if (pct >= 60) return { big: `${pct}%`, small: 'of the way there', pct };
  const one = st.zombies.find((z) => z.id === st.stats.breachBy);
  const hp = one ? Math.max(1, Math.round((one.hp / one.maxHp) * 100)) : 100;
  if (one && hp <= 40) return { big: `${hp}% health`, small: `left on the ${zombieDef(one.type).label.toLowerCase()} that got in`, pct };
  // (a low figure is no comfort: how long it stood, then)
  if (pct < 35) return { big: `${Math.floor(st.tick / 10)}s`, small: 'held out', pct };
  return { big: `${pct}%`, small: 'of the wave beaten', pct };
}
