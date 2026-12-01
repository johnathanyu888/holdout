// Why a night was lost: watched as the raid runs, and worked out from what happened (a wire
// that snapped, traps that wore out, zombies that never met a trap), as what to show of it.

import { poweredTraps, wiring } from './build/connect';
import { workingFixtures } from './build/fixtures';
import { key } from './grid';
import { type SimEvent, type SimState, hasPartDef, partDef } from './sim';
import type { Contraption } from './types/build';
import type { DayConfig } from './types/day';

interface At {
  x: number;
  y: number;
}

export interface Wrong {
  /** What it was: no traps at all, none with power, some cut off by a snapped wire, worn out, out of stone; a wall broken; or one that just got by (met by a trap, or not). */
  kind: 'bare' | 'power' | 'cut' | 'worn' | 'stone' | 'wall' | 'missed' | 'past' | 'dawn';
  /** The traps it was (tiles). */
  traps: At[];
  /** What broke: wires or walls (tiles). */
  broke: At[];
  /** The way the one that got in came (tile units), and what it was. */
  path: At[];
  type: string | null;
  /** The ones still out there (tile units), at dawn. */
  left: At[];
}

const attacks = (type: string) => type !== 'piston' && hasPartDef(type) && partDef(type).kind === 'action';
/** Where each one's been is kept this often (steps). */
const EVERY = 2;

export class LossWatch {
  private readonly hit = new Set<number>();
  private readonly worn = new Set<number>();
  private readonly walls: At[] = [];
  private readonly wired: Set<number>;
  private readonly powered: number;
  private readonly trails = new Map<number, At[]>();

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

  note(events: readonly SimEvent[], st?: SimState): void {
    for (const e of events) {
      if (e.type === 'hit') this.hit.add(e.id);
      else if (e.type === 'worn') this.worn.add(e.partId);
      else if (e.type === 'wallBroken') this.walls.push({ x: e.x, y: e.y });
    }
    if (!st || (st.tick % EVERY && st.outcome === 'running')) return;
    for (const z of st.zombies) {
      if (z.dead) continue;
      const t = this.trails.get(z.id);
      if (t) t.push({ x: z.x, y: z.y });
      else this.trails.set(z.id, [{ x: z.x, y: z.y }]);
    }
  }

  /** What went wrong, once the raid is lost. */
  wrong(st: SimState): Wrong {
    const one = st.zombies.find((z) => z.id === st.stats.breachBy);
    const path = one ? (this.trails.get(one.id) ?? []) : [];
    const is = (kind: Wrong['kind'], traps: At[] = [], broke: At[] = []): Wrong => ({
      kind,
      traps: traps.map((p) => ({ x: p.x, y: p.y })),
      broke,
      path,
      type: one?.type ?? null,
      left: one ? [] : st.zombies.filter((z) => !z.dead).map((z) => ({ x: z.x, y: z.y })),
    });
    const traps = st.parts.filter((p) => attacks(p.type));
    if (!traps.length) return is('bare');
    if (!this.powered) return is('power', traps);
    const now = this.joined(this.c.wires.filter((w) => st.wire[key(w.x, w.y)]));
    const cut = traps.filter((p) => this.wired.has(p.id) && !now.has(p.id));
    if (cut.length)
      return is(
        'cut',
        cut,
        this.c.wires.filter((w) => !st.wire[key(w.x, w.y)]).map((w) => ({ x: w.x, y: w.y })),
      );
    const worn = traps.filter((p) => this.worn.has(p.id));
    if (worn.length * 3 >= traps.length) return is('worn', worn);
    if (!one) return is('dawn');
    if (!this.hit.has(one.id)) return this.walls.length ? is('wall', [], this.walls) : is('missed', traps);
    const dry = traps.filter((p) => p.type === 'mortar' && (p.s.ammo ?? 0) <= 0);
    if (traps.length <= 4 && dry.length) return is('stone', dry);
    if (worn.length) return is('worn', worn);
    return is('past', traps);
  }
}
