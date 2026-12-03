import { demoDay } from '@shared/demo/demoDay';
import type { Contraption } from '@shared/types/build';
import type { DayConfig } from '@shared/types/day';
import type { SpawnEntry } from '@shared/sim';
import type { Standing } from '@shared/types/api';

export type PracticeStep = 'trap' | 'wire' | 'flip' | 'fight' | 'freeze' | 'lightning' | 'overcharge' | 'watch' | 'won';

/** A separate, tiny first night. The real nightly challenge never supplies its map or kit. */
export const practiceDay = (): DayConfig => ({
  ...structuredClone(demoDay),
  id: 'first-night',
  scene: 'meadow',
  mutationName: 'Your first night',
  mutationBlurb: 'One circuit. Three abilities. You can do this.',
  mutation: undefined,
  quirk: undefined,
  draft: undefined,
  fixtures: [],
  obstacles: [],
  inlet: { x: 2, y: 2 },
  kit: { saw_blade: 2, latch: 1 },
  materials: { wire: 2, wood: 6, stone: 0 },
  buildSeconds: 60,
  raidMaxSeconds: 30,
  spawns: { seed: 'first-night', zombies: [{ type: 'shambler', count: 2 }], firstStep: 2, groupGap: 3, groupMin: 1, groupMax: 1 },
});

export const PRACTICE_SAW = { x: 8, y: 8 };
export const PRACTICE_LEVER = { x: 8, y: 6, id: 3 };
export const practiceBuild = (): Contraption => ({
  house: { x: 10, y: 8 },
  parts: [
    { id: 1, type: 'saw_blade', ...PRACTICE_SAW, rot: 0 },
    { id: 2, type: 'saw_blade', x: 9, y: 8, rot: 0 },
    { ...PRACTICE_LEVER, type: 'latch', rot: 0, config: { on: 0 } },
  ],
  wires: [{ x: 9, y: 7 }, { x: 8, y: 7 }],
  walls: [{ x: 9, y: 9 }, { x: 10, y: 9 }, { x: 11, y: 9 }, { x: 11, y: 8 }, { x: 11, y: 7 }, { x: 10, y: 7 }].map(t => ({ ...t, material: 'wood' })),
  nextId: 4,
});

export const PRACTICE_SCHEDULE: SpawnEntry[] = [
  { step: 2, x: 4, y: 8, type: 'shambler' },
  { step: 5, x: 6, y: 8, type: 'shambler' },
];

export const tutorialKey = (name: string | null | undefined): string => `tutorial-done:${name?.toLowerCase() ?? 'anonymous'}`;

/** Account progress takes priority over this browser's played flag. */
export const needsPractice = (me: Standing | null, played: unknown, done: unknown): boolean =>
  (me ? me.fresh : played === null) && !me?.tutorialDone && done !== true;
