// A tiny field for each part, run by the real sim: the part wired up the way it's meant to be,
// and a zombie or two walking into it. The part cards loop one; a new part's crate has the
// player put the part down themselves (its own tile left out), and one zombie has to die.

import { type SimEvent, type SimState, createSim, step } from '../sim';
import { type Contraption, type PlacedPart, type Rot, emptyContraption } from '../types/build';
import type { DayConfig } from '../types/day';
import { demoDay } from './demoDay';

type At = [x: number, y: number];

export interface Lesson {
  /** The part it's about. */
  part: PlacedPart;
  others: PlacedPart[];
  wires: At[];
  /** Switched on (or flipped) as it runs: at this step, this part. */
  flips: { step: number; id: number }[];
  /** Who walks in, and when. */
  zombies: { step: number; x: number; y: number; type: string }[];
  /** What's shown of the field (tiles). */
  view: { x: number; y: number; w: number; h: number };
  /** For the player's own go: what to do. */
  say: string;
}

const ROW = 8;
const HOUSE = { x: 12, y: ROW };
const VIEW = { x: 2, y: 6, w: 8, h: 4 };
const ME = 1;

/** The field it's all on: nothing in the way, and enough of everything. */
export const lessonDay: DayConfig = {
  ...demoDay,
  id: 'lesson',
  inlet: { x: 0, y: 0 },
  fixtures: [],
  obstacles: [],
  raidMaxSeconds: 40,
  kit: {},
  materials: { wire: 99, wood: 99, stone: 99 },
  draft: undefined,
};

const p = (id: number, type: string, x: number, y: number, config?: Record<string, number>, rot: Rot = 0): PlacedPart => ({ id, type, x, y, rot, ...(config ? { config } : {}) });
const walk = (...steps: number[]) => steps.map((s) => ({ step: s, x: 2, y: ROW, type: 'shambler' }));
const on = { on: 1 };

type Make = Pick<Lesson, 'part' | 'others' | 'say'> & Partial<Lesson>;
const lesson = (m: Make): Lesson => ({ view: VIEW, zombies: walk(2), flips: [], wires: [], ...m });

export const LESSONS: Record<string, Lesson> = {
  saw_blade: lesson({
    part: p(ME, 'saw_blade', 6, ROW),
    others: [p(2, 'latch', 4, 7), p(3, 'saw_blade', 7, ROW)],
    wires: [[5, 7], [6, 7], [7, 7]],
    flips: [{ step: 12, id: 2 }],
    say: 'Put the saw in its way, touching the wire',
  }),
  latch: lesson({
    part: p(ME, 'latch', 4, 7),
    others: [p(2, 'saw_blade', 6, ROW), p(3, 'saw_blade', 7, ROW)],
    wires: [[5, 7], [6, 7], [7, 7]],
    flips: [{ step: 22, id: ME }],
    say: 'Put the lever at the end of the wire',
  }),
  spike_floor: lesson({
    part: p(ME, 'spike_floor', 5, ROW),
    others: [p(2, 'latch', 4, 7, on)],
    wires: [[5, 7], [6, 7]],
    say: 'Put the spikes in its way, touching the wire',
  }),
  pressure_plate: lesson({
    part: p(ME, 'pressure_plate', 5, ROW),
    others: [p(2, 'saw_blade', 6, ROW)],
    say: 'Put the plate where it will step, right before the saw',
  }),
  battery: lesson({
    part: p(ME, 'battery', 4, 7),
    others: [p(2, 'saw_blade', 6, ROW), p(3, 'saw_blade', 7, ROW)],
    wires: [[5, 7], [6, 7], [7, 7]],
    flips: [{ step: 28, id: ME }],
    say: 'Put the battery at the end of the wire',
  }),
  flame_vent: lesson({
    part: p(ME, 'flame_vent', 7, 7, undefined, 1),
    others: [p(2, 'latch', 8, 7, on), p(3, 'flame_vent', 4, 7, undefined, 1), p(4, 'latch', 4, 6, on)],
    say: 'Put it by the spare lever. It burns 3 tiles ahead',
  }),
  crusher: lesson({
    part: p(ME, 'crusher', 6, ROW),
    others: [p(2, 'pressure_plate', 5, ROW)],
    say: 'Put it in its way, beside the plate',
  }),
  tesla_coil: lesson({
    part: p(ME, 'tesla_coil', 6, 7),
    others: [p(2, 'latch', 4, 6, on)],
    wires: [[5, 6], [6, 6]],
    say: 'Put it on the wire, near the path',
  }),
  mortar: lesson({
    part: p(ME, 'mortar', 8, 6, { ammo: 4 }),
    others: [p(2, 'latch', 9, 6, on)],
    zombies: walk(2, 9, 16),
    say: 'Put it by the lever. It shells from far away',
  }),
  delay: lesson({
    part: p(ME, 'delay', 6, 7),
    others: [p(2, 'latch', 3, 7, on), p(3, 'saw_blade', 8, ROW), p(4, 'saw_blade', 9, ROW)],
    wires: [[4, 7], [5, 7], [7, 7], [8, 7], [9, 7]],
    say: 'Put it in the gap, pointing at the saws',
  }),
  piston: lesson({
    part: p(ME, 'piston', 6, 7, undefined, 1),
    others: [p(2, 'latch', 5, 7, on), p(3, 'latch', 5, 10, on), p(4, 'saw_blade', 6, 10)],
    view: { x: 2, y: 6, w: 8, h: 5 },
    say: 'Put it by the lever, so it shoves it onto the saw',
  }),
  wrecking_ball: lesson({
    part: p(ME, 'wrecking_ball', 6, 7),
    others: [p(2, 'latch', 6, 6, on)],
    say: 'Put it by the lever, near the path',
  }),
};

/** The field with the part on it: its own tile, or wherever it's been put (null: nowhere yet). */
export function lessonBuild(l: Lesson, at?: { x: number; y: number } | null): Contraption {
  const me = at === null ? [] : [{ ...l.part, ...(at ?? {}) }];
  return { ...emptyContraption(), house: { ...HOUSE }, parts: [...me, ...l.others].map((q) => ({ ...q })), wires: l.wires.map(([x, y]) => ({ x, y })), nextId: 50 };
}

export function lessonSim(l: Lesson, at?: { x: number; y: number } | null): SimState {
  return createSim(lessonDay, lessonBuild(l, at), { schedule: l.zombies });
}

/** One step of it, with whatever gets switched on then. */
export function lessonStep(l: Lesson, st: SimState): SimEvent[] {
  for (const f of l.flips) if (f.step === st.tick) st.activate.push(f.id);
  return step(st);
}

/** Whether nothing's on this tile yet. */
export function lessonFree(l: Lesson, x: number, y: number): boolean {
  const v = l.view;
  if (x < v.x || y < v.y || x >= v.x + v.w || y >= v.y + v.h) return false;
  return !l.others.some((q) => q.x === x && q.y === y) && !l.wires.some(([wx, wy]) => wx === x && wy === y);
}

/** Whether the part, put there, does it: every zombie dead, before any gets to the house. */
export function lessonWorks(l: Lesson, at: { x: number; y: number }): boolean {
  const st = lessonSim(l, at);
  for (let i = 0; i < 400 && st.outcome === 'running'; i++) lessonStep(l, st);
  return st.outcome === 'won';
}
