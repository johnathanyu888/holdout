import { demoDay } from '@shared/demo/demoDay';
import type { Contraption } from '@shared/types/build';
import type { Tile } from '@shared/grid';
import type { DayConfig } from '@shared/types/day';
import type { SpawnEntry } from '@shared/sim';
import type { Standing } from '@shared/types/api';

export type PracticeStep = 'intro' | 'inlet' | 'limit' | 'card-power' | 'card-info' | 'card-demo' | 'lever' | 'flip' | 'powered' | 'house' | 'fight' | 'raid' | 'freeze' | 'lightning' | 'charge-wait' | 'overcharge' | 'watch' | 'won';

/** A separate, tiny first night. The real nightly challenge never supplies its map or kit. */
export const practiceDay = (): DayConfig => ({
  ...structuredClone(demoDay),
  id: 'first-night',
  scene: 'meadow',
  mutationName: 'Tutorial',
  mutationBlurb: 'Power your traps, then defend your house.',
  mutation: undefined,
  quirk: undefined,
  draft: undefined,
  fixtures: [],
  obstacles: [],
  inlet: { x: 8, y: 7 },
  kit: { saw_blade: 4, latch: 1 },
  materials: { wire: 4, wood: 0, stone: 0 },
  buildSeconds: 60,
  raidMaxSeconds: 40,
  spawns: { seed: 'first-night', zombies: [{ type: 'shambler', count: 6 }], firstStep: 10, groupGap: 40, groupMin: 3, groupMax: 3 },
});

export const PRACTICE_SAWS = [7, 6, 5, 4].map(x => ({ x, y: 8 }));
export const PRACTICE_SAW = PRACTICE_SAWS[3]!;
export const PRACTICE_LEVER = { x: 3, y: 7 };
export const PRACTICE_HOUSE = { x: 9, y: 8 };
export const PRACTICE_WIRES = [7, 6, 5, 4].map(x => ({ x, y: 7 }));

/** The next placement, always performed by the player on an initially empty lawn. */
export function practicePlacement(c: Contraption): { tool: string; tile: Tile; text: string } | null {
  for (let i = 0; i < PRACTICE_SAWS.length; i++) {
    const wire = PRACTICE_WIRES[i]!;
    const saw = PRACTICE_SAWS[i]!;
    if (!c.wires.some(w => w.x === wire.x && w.y === wire.y))
      return { tool: 'wire', tile: wire, text: i === 0 ? 'The inlet supplies power. Place wire here.' : 'Extend the wire to the next trap.' };
    if (!c.parts.some(p => p.x === saw.x && p.y === saw.y))
      return { tool: 'part:saw_blade', tile: saw, text: i === 3 ? 'Connect a fourth saw. Watch what happens.' : `Connect saw ${i + 1} to the inlet.` };
  }
  return null;
}

/** Reference layout for tests; the tutorial never loads a prebuilt circuit. */
export const practiceBuild = (): Contraption => ({
  house: { ...PRACTICE_HOUSE },
  parts: [
    ...PRACTICE_SAWS.map((tile, i) => ({ id: i + 1, type: 'saw_blade', ...tile, rot: 0 as const })),
    { ...PRACTICE_LEVER, id: 5, type: 'latch', rot: 0, config: { on: 0 } },
  ],
  wires: PRACTICE_WIRES.map(w => ({ ...w })),
  walls: [],
  nextId: 6,
});

/** Two groups of three use the normal forest walk-in from the west edge. */
export const PRACTICE_SCHEDULE: SpawnEntry[] = [10, 20, 30, 65, 75, 85].map((step, i) => ({ step, x: 0, y: 7 + i % 3, type: 'shambler' }));

export const tutorialKey = (name: string | null | undefined): string => `tutorial-done:${name?.toLowerCase() ?? 'anonymous'}`;

/** Account progress takes priority over this browser's played flag. */
export const needsPractice = (me: Standing | null, played: unknown, done: unknown): boolean =>
  (me ? me.fresh : played === null) && !me?.tutorialDone && done !== true;
