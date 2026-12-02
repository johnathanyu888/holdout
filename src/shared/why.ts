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

/** Something that happened on the way: an ability going off, or something breaking. */
export interface Mark {
  /** When (steps). */
  t: number;
  kind: 'bolt' | 'blink' | 'smash' | 'chew' | 'bite' | 'acid' | 'dig' | 'surface' | 'scream' | 'heal' | 'split' | 'part' | 'wire' | 'wall';
  /** Where (tile units; a part, wire or wall: its middle). */
  x: number;
  y: number;
  /** What it was aimed at, how far it reached, and who did it (and whether that's the one that got in). */
  tx?: number;
  ty?: number;
  r?: number;
  who?: string;
  self?: boolean;
}

export interface Wrong {
  /** What it was: no traps at all, none with power, some cut off by a snapped wire, worn out, out of stone; a wall broken; or one that just got by (met by a trap, or not). */
  kind: 'bare' | 'power' | 'cut' | 'worn' | 'stone' | 'wall' | 'missed' | 'past' | 'dawn';
  /** The traps it was (tiles). */
  traps: At[];
  /** What broke: wires or walls (tiles). */
  broke: At[];
  /** The way the one that got in came (tile units), and what it was. */
  path: (At & { t: number })[];
  type: string | null;
  /** The ones still out there (tile units), at dawn. */
  left: At[];
  /** Abilities and breakages, in order. */
  marks: Mark[];
  /** The traps that got the one that got in (the trap's tile), when, and how much they took off it. */
  hits: (At & { t: number; n: number })[];
}

const attacks = (type: string) => type !== 'piston' && hasPartDef(type) && partDef(type).kind === 'action';
/** Where each one's been is kept this often (steps). */
const EVERY = 2;
/** The most abilities that are kept for showing (breakages all are). */
const MOST = 26;
/** Hits from one trap this close together (steps) count as one. */
const TOGETHER = 8;

export class LossWatch {
  private readonly hit = new Set<number>();
  private readonly worn = new Set<number>();
  private readonly walls: At[] = [];
  private readonly wired: Set<number>;
  private readonly powered: number;
  private readonly trails = new Map<number, (At & { t: number })[]>();
  private readonly kinds = new Map<number, string>();
  private readonly marks: (Mark & { id?: number })[] = [];
  /** Who was hit by what, and when (by zombie). */
  private readonly hits = new Map<number, { t: number; part: number; n: number }[]>();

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
      if (e.type === 'hit') {
        this.hit.add(e.id);
        const t = st?.tick ?? 0;
        const list = this.hits.get(e.id) ?? [];
        const last = [...list].reverse().find((h) => h.part === e.partId);
        if (last && t - last.t < TOGETHER) last.n += e.amount;
        else if (list.length < 60) list.push({ t, part: e.partId, n: e.amount });
        this.hits.set(e.id, list);
      }
      else if (e.type === 'worn') this.worn.add(e.partId);
      else if (e.type === 'wallBroken') this.walls.push({ x: e.x, y: e.y });
    }
    if (st) this.mark(events, st);
    if (!st || (st.tick % EVERY && st.outcome === 'running')) return;
    for (const z of st.zombies) {
      if (z.dead) continue;
      const t = this.trails.get(z.id);
      if (t) t.push({ x: z.x, y: z.y, t: st.tick });
      else this.trails.set(z.id, [{ x: z.x, y: z.y, t: st.tick }]);
    }
  }

  private mark(events: readonly SimEvent[], st: SimState): void {
    for (const z of st.zombies) if (!this.kinds.has(z.id)) this.kinds.set(z.id, z.type);
    const t = st.tick;
    const by = (id: number) => ({ id, ...(this.kinds.has(id) ? { who: this.kinds.get(id) as string } : {}) });
    for (const e of events) {
      if (e.type === 'spawn') this.kinds.set(e.id, e.zombieType);
      else if (e.type === 'ability') this.marks.push({ t, kind: e.name, x: e.x, y: e.y, ...(e.tx !== undefined && e.ty !== undefined ? { tx: e.tx, ty: e.ty } : {}), ...(e.r !== undefined ? { r: e.r } : {}), ...by(e.id) });
      else if (e.type === 'scream' || e.type === 'heal') this.marks.push({ t, kind: e.type, x: e.x, y: e.y, r: e.r, ...by(e.id) });
      else if (e.type === 'split') this.marks.push({ t, kind: 'split', x: e.x, y: e.y, who: 'brood' });
      else if (e.type === 'worn') {
        const p = st.parts.find((q) => q.id === e.partId);
        if (p) this.marks.push({ t, kind: 'part', x: p.x + 0.5, y: p.y + 0.5 });
      } else if (e.type === 'wireBroken') this.marks.push({ t, kind: 'wire', x: e.x + 0.5, y: e.y + 0.5 });
      else if (e.type === 'wallBroken') this.marks.push({ t, kind: 'wall', x: e.x + 0.5, y: e.y + 0.5 });
    }
  }

  /** What there is to show of the raid: everything that broke, and the abilities nearest to why it was lost. */
  private shown(breach: number | null): Mark[] {
    const broke = this.marks.filter((m) => m.kind === 'part' || m.kind === 'wire' || m.kind === 'wall');
    // (the one that got in comes first, then what did damage, then the latest)
    const worth = (m: Mark & { id?: number }) =>
      (m.id !== undefined && m.id === breach ? 1e6 : 0) + (['smash', 'chew', 'bite', 'acid'].includes(m.kind) && broke.some((b) => Math.abs(b.t - m.t) < 40 && Math.hypot(b.x - (m.tx ?? m.x), b.y - (m.ty ?? m.y)) < (m.r ?? 1) + 1) ? 1e5 : 0) + m.t;
    const acts = this.marks.filter((m) => !broke.includes(m)).sort((a, b) => worth(b) - worth(a)).slice(0, MOST);
    return [...broke, ...acts].sort((a, b) => a.t - b.t).map(({ id, ...m }) => ({ ...m, ...(id !== undefined && id === breach ? { self: true } : {}) }));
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
      marks: this.shown(st.stats.breachBy),
      hits: one
        ? (this.hits.get(one.id) ?? []).flatMap((h) => {
            const p = st.parts.find((q) => q.id === h.part);
            return p ? [{ x: p.x, y: p.y, t: h.t, n: Math.round(h.n) }] : [];
          })
        : [],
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
