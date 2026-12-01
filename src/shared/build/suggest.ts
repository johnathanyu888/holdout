// Where wire could go next: from a sensor that's just been put down to the nearest trap with no
// power (or from such a trap back to the nearest power), as tiles to tap. With no trap yet,
// the tiles round the sensor (or round the end of its wire).

import { GRID, key } from '../grid';
import { hasPartDef, inletMax, partDef, powerPreview } from '../sim';
import type { Contraption, PlacedPart } from '../types/build';
import type { DayConfig } from '../types/day';
import { workingFixtures } from './fixtures';
import { powerLinks } from './links';
import { occupantAt, remaining } from './rules';

interface At {
  x: number;
  y: number;
}

export interface Suggestion {
  tiles: At[];
  /** It's one way, in order from the power: tapping a tile lays it up to there. Otherwise each is on its own. */
  way: boolean;
}

const D = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
/** The longest way that's suggested. */
const FAR = 8;
/** The inlet's power is gone any further than this. */
const INLET_FAR = 5;

export function suggestWires(day: DayConfig, c: Contraption, id: number): Suggestion | null {
  const me = c.parts.find((p) => p.id === id);
  if (!me || !hasPartDef(me.type)) return null;
  const kind = partDef(me.type).kind;
  const stock = remaining(day, c).materials.wire;
  if (kind === 'chip' || stock <= 0) return null;
  const links = powerLinks(day, c);
  if (links.some((l) => l.from === id || l.to === id)) return null;

  const all = [...c.parts, ...workingFixtures(day)];
  const at = new Map(all.map((p) => [key(p.x, p.y), p]));
  const wires = new Set(c.wires.map((w) => key(w.x, w.y)));
  const kindOf = (p: PlacedPart | undefined) => (p && hasPartDef(p.type) ? partDef(p.type).kind : null);
  const near = (x: number, y: number) => D.map(([dx, dy]) => ({ x: x + dx, y: y + dy })).filter((t) => t.x >= 0 && t.y >= 0 && t.x < GRID && t.y < GRID);
  const empty = (t: At) => occupantAt(day, c, t.x, t.y).kind === 'empty';

  // the wire that's on it already
  const own = new Set<number>();
  const grow = near(me.x, me.y).filter((t) => wires.has(key(t.x, t.y)));
  while (grow.length) {
    const t = grow.pop() as At;
    const k = key(t.x, t.y);
    if (own.has(k)) continue;
    own.add(k);
    grow.push(...near(t.x, t.y).filter((n) => wires.has(key(n.x, n.y))));
  }

  const pv = powerPreview(day, c);
  const mine = partDef(me.type);
  const fed = new Set(links.map((l) => l.to));
  /** Something this could be joined to. */
  const wanted = (p: PlacedPart | undefined): boolean => {
    if (!p || p.id === id || !hasPartDef(p.type)) return false;
    const d = partDef(p.type);
    if (kind === 'trigger') return d.kind === 'action' && !fed.has(p.id) && (!d.sensorOnly || !!mine.oneTrap);
    return d.kind === 'trigger' && (d.oneTrap ? pv.plateTrap[p.id] === undefined : !mine.sensorOnly);
  };
  const inletFree = kind === 'action' && !mine.sensorOnly && pv.loaded.length < inletMax(day);
  const isInlet = (t: At) => t.x === day.inlet.x && t.y === day.inlet.y;
  /** Wire that's on a source this could join (a trap's way can end at one). */
  const joins = new Set<number>();
  if (kind === 'action') {
    const todo: At[] = all.filter(wanted).flatMap((p) => near(p.x, p.y));
    while (todo.length) {
      const t = todo.pop() as At;
      const k = key(t.x, t.y);
      if (!wires.has(k) || joins.has(k) || own.has(k)) continue;
      joins.add(k);
      todo.push(...near(t.x, t.y));
    }
  }
  // (clear of anyone else's circuit)
  const clear = (t: At) =>
    near(t.x, t.y).every((n) => {
      const k = key(n.x, n.y);
      if (wires.has(k)) return own.has(k) || joins.has(k);
      const p = at.get(k);
      if (isInlet(n)) return inletFree;
      return !p || p.id === id || kindOf(p) === 'action' || wanted(p);
    });
  const ends = (t: At): 'inlet' | 'part' | null => {
    for (const n of near(t.x, t.y)) {
      if (wanted(at.get(key(n.x, n.y))) || joins.has(key(n.x, n.y))) return 'part';
      if (inletFree && isInlet(n)) return 'inlet';
    }
    return null;
  };

  // outward, tile by tile, to the nearest
  const before = new Map<number, number>();
  let edge: At[] = [];
  for (const s of [{ x: me.x, y: me.y }, ...[...own].map((k) => ({ x: k % GRID, y: Math.floor(k / GRID) }))])
    for (const n of near(s.x, s.y)) {
      const k = key(n.x, n.y);
      if (before.has(k) || own.has(k) || !empty(n) || !clear(n)) continue;
      before.set(k, -1);
      edge.push(n);
    }
  for (let len = 1; len <= Math.min(FAR, stock) && edge.length; len++) {
    for (const t of edge) {
      const e = ends(t);
      if (!e || (e === 'inlet' && len > INLET_FAR)) continue;
      const tiles: At[] = [];
      for (let k = key(t.x, t.y); k !== -1; k = before.get(k) as number) tiles.push({ x: k % GRID, y: Math.floor(k / GRID) });
      return { tiles: kind === 'trigger' ? tiles.reverse() : tiles, way: true };
    }
    const next: At[] = [];
    for (const t of edge)
      for (const n of near(t.x, t.y)) {
        const k = key(n.x, n.y);
        if (before.has(k) || own.has(k) || !empty(n) || !clear(n)) continue;
        before.set(k, key(t.x, t.y));
        next.push(n);
      }
    edge = next;
  }
  if (kind !== 'trigger') return null;
  // nothing to join it to yet: round it, or on from the end of its wire
  const last = [...c.wires].reverse().find((w) => own.has(key(w.x, w.y)));
  const from = last ?? me;
  const tiles = near(from.x, from.y).filter((t) => empty(t) && clear(t) && (!last || near(t.x, t.y).filter((n) => own.has(key(n.x, n.y))).length === 1));
  return tiles.length ? { tiles, way: false } : null;
}
