// Why a night was lost, in one short line: watched as the raid runs, and worked out from
// what happened (a wire that snapped, traps that wore out, zombies that never met a trap).

import { poweredTraps, wiring } from './build/connect';
import { workingFixtures } from './build/fixtures';
import { key } from './grid';
import { type SimEvent, type SimState, hasPartDef, partDef, zombieDef } from './sim';
import type { Contraption } from './types/build';
import type { DayConfig } from './types/day';

const some = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const attacks = (type: string) => type !== 'piston' && hasPartDef(type) && partDef(type).kind === 'action';

export class LossWatch {
  private readonly hit = new Set<number>();
  private readonly worn = new Set<number>();
  private walls = 0;
  private readonly wired: Set<number>;
  private readonly powered: number;

  constructor(
    private readonly day: DayConfig,
    private readonly c: Contraption,
  ) {
    this.wired = this.joined(c.wires);
    this.powered = poweredTraps(day, c).size;
  }

  /** The traps joined to power, with these wires standing. */
  private joined(wires: Contraption['wires']): Set<number> {
    return wiring(this.day, { ...this.c, parts: [...this.c.parts, ...workingFixtures(this.day)], wires }).traps;
  }

  note(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'hit') this.hit.add(e.id);
      else if (e.type === 'worn') this.worn.add(e.partId);
      else if (e.type === 'wallBroken') this.walls++;
    }
  }

  /** The line, once the raid is lost. */
  why(st: SimState): string {
    const traps = st.parts.filter((p) => attacks(p.type));
    if (!traps.length) return 'You had no traps.';
    if (!this.powered) return 'None of your traps had power.';
    const now = this.joined(this.c.wires.filter((w) => st.wire[key(w.x, w.y)]));
    const cut = traps.filter((p) => this.wired.has(p.id) && !now.has(p.id)).length;
    if (cut) return `A snapped wire cut off ${some(cut, 'trap')}.`;
    const worn = traps.filter((p) => this.worn.has(p.id)).length;
    if (worn * 3 >= traps.length) return `${some(worn, 'trap')} wore out.`;
    const one = st.zombies.find((z) => z.id === st.stats.breachBy);
    if (!one) return 'Some were still out there at dawn.';
    if (!this.hit.has(one.id)) {
      if (this.walls) return 'They broke through a wall.';
      const missed = st.zombies.filter((z) => !z.dead && !this.hit.has(z.id) && !z.ext.enter).length;
      return `${some(Math.max(1, missed), 'zombie')} never met a trap.`;
    }
    if (traps.length <= 4 && traps.some((p) => p.type === 'mortar' && (p.s.ammo ?? 0) <= 0)) return 'Your mortar ran out of stone.';
    if (worn) return `${some(worn, 'trap')} wore out.`;
    const pct = Math.max(1, Math.round((one.hp / one.maxHp) * 100));
    return `A ${zombieDef(one.type).label.toLowerCase()} got in with ${pct}% health left.`;
  }
}
