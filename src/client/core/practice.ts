import { demoDay } from '@shared/demo/demoDay';
import type { Contraption } from '@shared/types/build';
import type { Tile } from '@shared/grid';
import type { DayConfig } from '@shared/types/day';
import type { SpawnEntry } from '@shared/sim';
import type { Standing } from '@shared/types/api';

export type PracticeStep = 'intro' | 'place' | 'lever' | 'flip' | 'powered' | 'funnel' | 'house' | 'fight' | 'raid' | 'freeze' | 'lightning' | 'charge-wait' | 'overcharge' | 'watch' | 'trap-wear' | 'wire-wear' | 'score-parts' | 'score-time' | 'score-veteran' | 'won';

export interface PracticeScore {
  stage: 'parts' | 'time' | 'veteran';
  count: number;
  total: number;
  seconds: number;
  benchmark: number;
  elapsed: number;
  pieces: RewardPiece[];
  view: { cx: number; cy: number; zoom: number; w: number; h: number };
}

export interface RewardPiece {
  x: number;
  y: number;
  src: string;
  rotation: number;
  kind: 'part' | 'wall' | 'wire';
  scale: number;
  alpha: number;
  tint: number;
  flipX: boolean;
  flipY: boolean;
}

/** The score plays this many times faster than its timeline below (which is in design time). */
export const PRACTICE_SCORE_SPEED = 2.2;
export const PRACTICE_SCORE_TIME = { lead: 900, time: 6200, veteran: 9500, handoff: 13800, end: 15300 } as const;

/** A separate, tiny first night. The real nightly challenge never supplies its map or kit. */
export const practiceDay = (): DayConfig => ({
  ...structuredClone(demoDay),
  id: 'first-night',
  scene: 'meadow',
  mutationName: 'Tutorial',
  mutationBlurb: 'Build a funnel. Defend your house.',
  mutation: undefined,
  quirk: undefined,
  draft: undefined,
  fixtures: [],
  obstacles: [],
  kit: { saw_blade: 3, latch: 1 },
  materials: { wire: 3, wood: 20, stone: 0 },
  buildSeconds: 60,
  raidMaxSeconds: 40,
  spawns: { seed: 'first-night', zombies: [{ type: 'shambler', count: 6 }], firstStep: 10, groupGap: 40, groupMin: 3, groupMax: 3 },
});

/** The tutorial stops for the three powers and the two wear lessons (off: it's wire, saws, lever, house, fight, win; the powers come as a hint in the first real night). */
export const TEACH_POWERS = false;

export const PRACTICE_SAWS = [6, 5, 4].map(x => ({ x, y: 8 }));
/** The saw zombies reach first. */
export const PRACTICE_SAW = PRACTICE_SAWS[2]!;
export const PRACTICE_LEVER = { x: 4, y: 6 };
/** Right behind the last saw. */
export const PRACTICE_HOUSE = { x: 7, y: 8 };
export const PRACTICE_WIRES = [6, 5, 4].map(x => ({ x, y: 7 }));
/** A small enclosure round the saws and the house, with one gap in front of the first saw. */
export const PRACTICE_WALL_RUNS: Tile[][] = [
  [7, 6, 5].map(y => ({ x: 3, y })),
  [4, 5, 6, 7, 8].map(x => ({ x, y: 5 })),
  [6, 7, 8, 9].map(y => ({ x: 8, y })),
  [7, 6, 5, 4, 3].map(x => ({ x, y: 9 })),
];
export const PRACTICE_WALLS = PRACTICE_WALL_RUNS.flat();

export function practiceFunnelRun(c: Contraption): Tile[] | null {
  return PRACTICE_WALL_RUNS.find(run => run.some(tile => !c.walls.some(w => w.x === tile.x && w.y === tile.y))) ?? null;
}

/** The wire, laid in one drag along its row (null once it's all down). */
export function practiceWireRun(c: Contraption): Tile[] | null {
  return PRACTICE_WIRES.some(t => !c.wires.some(w => w.x === t.x && w.y === t.y)) ? PRACTICE_WIRES : null;
}

/** Leave a one-tile entrance in front of the first saw. */
export function practiceFunnelPlacement(c: Contraption): Tile | null {
  return PRACTICE_WALLS.find(tile => !c.walls.some(w => w.x === tile.x && w.y === tile.y)) ?? null;
}

/** The next placement, always performed by the player on an initially empty lawn: every wire, then every saw. */
export function practicePlacement(c: Contraption): { tool: string; tile: Tile; text: string } | null {
  const wire = PRACTICE_WIRES.find(t => !c.wires.some(w => w.x === t.x && w.y === t.y));
  // (one tile left, from a tap instead of a drag: nothing to drag)
  if (wire) return { tool: 'wire', tile: wire, text: PRACTICE_WIRES.filter(t => !c.wires.some(w => w.x === t.x && w.y === t.y)).length > 1 ? 'Drag left.' : 'Tap.' };
  const saw = PRACTICE_SAWS.find(t => !c.parts.some(p => p.x === t.x && p.y === t.y));
  return saw ? { tool: 'part:saw_blade', tile: saw, text: `Saw ${PRACTICE_SAWS.filter(t => c.parts.some(p => p.x === t.x && p.y === t.y)).length + 1}/${PRACTICE_SAWS.length}` } : null;
}

/** Reference layout for tests; the tutorial never loads a prebuilt circuit. */
export const practiceBuild = (): Contraption => ({
  house: { ...PRACTICE_HOUSE },
  parts: [
    ...PRACTICE_SAWS.map((tile, i) => ({ id: i + 1, type: 'saw_blade', ...tile, rot: 0 as const })),
    { ...PRACTICE_LEVER, id: PRACTICE_SAWS.length + 1, type: 'latch', rot: 0, config: { on: 0 } },
  ],
  wires: PRACTICE_WIRES.map(w => ({ ...w })),
  walls: PRACTICE_WALLS.map(tile => ({ ...tile, material: 'wood' })),
  nextId: PRACTICE_SAWS.length + 2,
});

/** An overbuilt, valid reference for the tutorial's scoring comparison. */
export function practiceVeteranBuild(): Contraption {
  const c = practiceBuild();
  return { ...c,
    parts: c.parts.map(p => p.type === 'latch' ? { ...p, config: { on: 1 } } : p),
    walls: [...c.walls, ...[{ x: 6, y: 6 }, { x: 7, y: 6 }, { x: 7, y: 7 }].map(tile => ({ ...tile, material: 'wood' as const }))],
  };
}
const veteran = practiceVeteranBuild();
export const PRACTICE_VETERAN_SIZE = veteran.parts.length + veteran.wires.length + veteran.walls.length;

/** A real forest walk-in from all four sides, with separated entry points. */
export const PRACTICE_SCHEDULE: SpawnEntry[] = [
  { step: 10, x: 0, y: 6, type: 'shambler' },
  { step: 20, x: 6, y: 0, type: 'shambler' },
  { step: 30, x: 15, y: 6, type: 'shambler' },
  { step: 65, x: 7, y: 15, type: 'shambler' },
  { step: 75, x: 0, y: 11, type: 'shambler' },
  { step: 85, x: 15, y: 11, type: 'shambler' },
];

/** The kinds the first night's small build can beat (checked in tests/practice.test.ts): the screamer, brute and bloater would overrun it, so they wait for the real night. */
export const PRACTICE_KINDS = ['sprinter', 'mender', 'phantom', 'crawler', 'gnawer', 'brood', 'riot', 'digger'];

/** The same four ways in, with tonight's other zombie kinds (up to three) in place of the last shamblers: a first taste of what is coming. */
export function practiceSchedule(kinds: readonly string[]): SpawnEntry[] {
  const extra = [...new Set(kinds)].filter(t => PRACTICE_KINDS.includes(t)).slice(0, 3);
  return PRACTICE_SCHEDULE.map((e, i) => (i >= 3 && extra[i - 3] ? { ...e, type: extra[i - 3] as SpawnEntry['type'] } : e));
}

export const tutorialKey = (name: string | null | undefined): string => `tutorial-done:${name?.toLowerCase() ?? 'anonymous'}`;

/** Account progress takes priority over this browser's played flag. */
export const needsPractice = (me: Standing | null, played: unknown, done: unknown): boolean =>
  me?.tutorialPending === true || (me ? me.fresh : played === null) && !me?.tutorialDone && !me?.tutorialSkipped && done !== true;
