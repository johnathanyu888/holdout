// A night made by a player: whoever holds the top score at midnight designs the next one. They pick
// the map, which zombies come, which edge tile each comes out of, extra rocks and trees, the broken
// machine. How many zombies, how fast and how tough, and the parts on offer (not everyone has
// the same ones unlocked), stay the night's own.

import { GRID } from './grid';
import { MAPS, layOut } from './demo/maps';
import { LEADS, MACHINES, SCENES } from './demo/nightGen';
import type { DayConfig, Fixture, Obstacle, SceneName } from './types/day';

export interface Gate { x: number; y: number; type: string }
export interface Design {
  /** Index into MAPS (the rocks and trees it starts with). */
  map: number;
  /** The place it's in (its ground, trees and name); unset: the night's own. */
  place?: SceneName;
  name: string;
  /** 1 to 3 kinds. */
  kinds: string[];
  /** Edge tiles they come out of, each with its kind. */
  gates: Gate[];
  /** Extra one-tile rocks and trees. */
  blocks: { type: 'rock' | 'tree'; x: number; y: number }[];
  /** The broken machine, if there's one. */
  machine: { type: string; x: number; y: number } | null;
}
/** A design, and who made it. */
export interface Made { by: string; design: Design }

export const DESIGN_KINDS = ['shambler', ...Object.keys(LEADS)];
export const DESIGN_MACHINES = [...new Set(Object.values(MACHINES).map((m) => m.type))];
export const MAX_KINDS = 3;
export const MAX_GATES = 6;
export const MAX_BLOCKS = 8;
export const NAME_MAX = 18;
/** How hard it can be and still be published (see hardness). */
export const FAIR = 75;

const last = GRID - 1;
export const isEdge = (x: number, y: number) => x === 0 || y === 0 || x === last || y === last;
const inside = (x: number, y: number) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x <= last && y <= last;
/** Around the house, kept clear. */
export const nearHome = (home: readonly [number, number], x: number, y: number) => Math.abs(x - home[0]) <= 2 && Math.abs(y - home[1]) <= 2;

export function mapObstacles(d: Pick<Design, 'map' | 'blocks'>): Obstacle[] {
  const base = layOut(MAPS[d.map] as (typeof MAPS)[number], 0).obstacles;
  return [...base, ...d.blocks.map((b) => ({ type: b.type, x: b.x, y: b.y, w: 1, h: 1, clearSeconds: 3 }))];
}
const covered = (obs: Obstacle[], x: number, y: number) => obs.some((o) => x >= o.x && x < o.x + (o.w ?? 1) && y >= o.y && y < o.y + (o.h ?? 1));

/**
 * How hard a design looks, 0 to 100 (FAIR and over can't be published). Not the build generator:
 * shortcut: a rough score from the design's shape, until there's time to run the generator on it.
 */
export function hardness(d: Design): number {
  const sides = new Set(d.gates.map((g) => (g.y === 0 ? 'n' : g.y === last ? 's' : g.x === 0 ? 'w' : 'e')));
  const others = d.kinds.filter((k) => k !== 'shambler').length;
  let h = 12 + d.gates.length * 5 + sides.size * 8 + others * 9 + d.blocks.length * 2 - (d.machine ? 6 : 0);
  if (!d.kinds.includes('shambler')) h += 15;
  if (d.kinds.includes('digger') && d.kinds.includes('phantom')) h += 20;
  return Math.max(0, Math.min(100, h));
}

/** The design, if it's one that can be played (anything sent to the server goes through this). */
/** `fair` false: any hardness will do (an open challenge has no cap). */
export function checkDesign(raw: unknown, home: readonly [number, number], fair = true): Design | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const map = r.map;
  if (typeof map !== 'number' || !Number.isInteger(map) || map < 0 || map >= MAPS.length) return null;
  const name = typeof r.name === 'string' ? r.name.replace(/\s+/g, ' ').trim() : '';
  // (it goes in posts: letters, numbers and spaces only)
  if (!name || name.length > NAME_MAX || !/^[A-Za-z0-9 ]+$/.test(name)) return null;
  const kinds = Array.isArray(r.kinds) ? [...new Set(r.kinds)] : [];
  if (!kinds.length || kinds.length > MAX_KINDS || !kinds.every((k) => typeof k === 'string' && DESIGN_KINDS.includes(k))) return null;
  const pts = (v: unknown, max: number) => (Array.isArray(v) && v.length <= max && v.every((p) => typeof p === 'object' && p !== null && inside((p as Gate).x, (p as Gate).y)) ? (v as Gate[]) : null);
  const gates = pts(r.gates, MAX_GATES);
  const blocks = pts(r.blocks, MAX_BLOCKS);
  if (!gates || !blocks || !gates.length) return null;
  const at = new Set<string>();
  for (const g of gates) {
    if (!isEdge(g.x, g.y) || !kinds.includes(g.type) || at.has(`${g.x},${g.y}`)) return null;
    at.add(`${g.x},${g.y}`);
  }
  // (every kind needs somewhere to come from)
  if (!kinds.every((k) => gates.some((g) => g.type === k))) return null;
  const base = layOut(MAPS[map] as (typeof MAPS)[number], 0).obstacles;
  for (const b of blocks) {
    const t = (b as unknown as { type: unknown }).type;
    if ((t !== 'rock' && t !== 'tree') || isEdge(b.x, b.y) || nearHome(home, b.x, b.y) || covered(base, b.x, b.y) || at.has(`${b.x},${b.y}`)) return null;
    at.add(`${b.x},${b.y}`);
  }
  const place = r.place === undefined ? undefined : SCENES.find((s) => s === r.place);
  if (r.place !== undefined && !place) return null;
  let machine: Design['machine'] = null;
  if (r.machine !== null && r.machine !== undefined) {
    const m = r.machine as Gate;
    if (typeof m !== 'object' || !inside(m.x, m.y) || !DESIGN_MACHINES.includes(m.type) || isEdge(m.x, m.y) || nearHome(home, m.x, m.y) || covered(base, m.x, m.y) || at.has(`${m.x},${m.y}`)) return null;
    machine = { type: m.type, x: m.x, y: m.y };
  }
  const d: Design = {
    map, name, kinds: kinds as string[], ...(place ? { place } : {}),
    gates: gates.map((g) => ({ x: g.x, y: g.y, type: g.type })),
    blocks: blocks.map((b) => ({ type: (b as unknown as { type: 'rock' | 'tree' }).type, x: b.x, y: b.y })),
    machine,
  };
  return !fair || hardness(d) < FAIR ? d : null;
}

/** How many of each kind come: the night's own total, shamblers taking what's left (with none, a smaller night). */
export function designCounts(total: number, kinds: readonly string[]): { type: string; count: number }[] {
  const others = kinds.filter((k) => k !== 'shambler');
  const n = (k: string) => LEADS[k]?.n ?? 4;
  if (kinds.includes('shambler')) {
    const out = others.map((k) => ({ type: k, count: Math.min(n(k), Math.floor(total / kinds.length)) }));
    return [{ type: 'shambler', count: total - out.reduce((a, z) => a + z.count, 0) }, ...out];
  }
  // (no shamblers: just the ones that would lead, as many as would come with a night of theirs)
  return others.map((k) => ({ type: k, count: n(k) }));
}

/** The night `base`, as `made` has it. */
export function designedNight(base: DayConfig, made: Made): DayConfig {
  const d = made.design;
  const total = base.spawns.zombies.reduce((a, z) => a + z.count, 0);
  const machine = d.machine ? Object.values(MACHINES).find((m) => m.type === d.machine?.type) : undefined;
  const fixtures: Fixture[] = d.machine && machine ? [{ ...machine, x: d.machine.x, y: d.machine.y, rot: 0, broken: true }] : [];
  return {
    ...base,
    id: `${base.id}-made`,
    ...(d.place ? { scene: d.place } : {}),
    mutationName: d.name,
    maker: { by: made.by, name: d.name },
    spawns: { ...base.spawns, zombies: designCounts(total, d.kinds), gates: d.gates, sideWeights: undefined },
    obstacles: mapObstacles(d),
    fixtures,
  };
}

/**
 * A tap on tile (x, y) of the lawn while making a night, with `tool` ('gate:<kind>', 'rock', 'tree' or
 * 'machine:<type>'): the design after it, a reason it can't be done, or null where a tap does nothing.
 * A tile that has a thing of the tool's sort takes it away; an empty one gets it.
 */
export function tapDesign(d: Design, home: readonly [number, number], tool: string, x: number, y: number): Design | string | null {
  const k = (t: { x: number; y: number }) => t.x === x && t.y === y;
  const next = structuredClone(d);
  if (tool.startsWith('gate:')) {
    if (!isEdge(x, y)) return null;
    const i = next.gates.findIndex(k);
    if (i >= 0) next.gates.splice(i, 1);
    else {
      const type = tool.slice(5);
      if (!DESIGN_KINDS.includes(type)) return null;
      if (next.gates.length >= MAX_GATES) return `Up to ${MAX_GATES} ways in`;
      if (!next.gates.some((g) => g.type === type) && new Set(next.gates.map((g) => g.type)).size >= MAX_KINDS) return `Up to ${MAX_KINDS} kinds`;
      next.gates.push({ x, y, type });
    }
    // (the kinds that come are the ones with a way in)
    next.kinds = [...new Set(next.gates.map((g) => g.type))];
    return next;
  }
  const base = layOut(MAPS[d.map] as (typeof MAPS)[number], 0).obstacles;
  if (isEdge(x, y) || nearHome(home, x, y) || covered(base, x, y)) return null;
  if (tool.startsWith('machine:')) {
    const type = tool.slice(8);
    if (!DESIGN_MACHINES.includes(type)) return null;
    next.machine = next.machine && k(next.machine) ? null : { type, x, y };
    next.blocks = next.blocks.filter((b) => !k(b));
    return next;
  }
  if (tool !== 'rock' && tool !== 'tree') return null;
  const i = next.blocks.findIndex(k);
  if (i >= 0) next.blocks.splice(i, 1);
  else {
    if (next.blocks.length >= MAX_BLOCKS) return `Up to ${MAX_BLOCKS} rocks and trees`;
    next.blocks.push({ type: tool, x, y });
    if (next.machine && k(next.machine)) next.machine = null;
  }
  return next;
}
