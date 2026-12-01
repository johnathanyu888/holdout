// The map presets: where the power inlet, the broken coil, and the rocks and trees sit. Each
// can be turned and mirrored (eight ways), so there are many more maps than presets. A
// night picks one; what the place looks like is separate (the scene).

import { GRID } from '../grid';
import type { Obstacle } from '../types/day';

export interface MapPreset {
  name: string;
  inlet: [number, number];
  coil: [number, number];
  /** kind, x, y, w, h */
  blocks: ['rock' | 'tree', number, number, number?, number?][];
}

export const MAPS: readonly MapPreset[] = [
  { name: 'Clearing', inlet: [10, 5], coil: [6, 8], blocks: [['tree', 2, 5, 2, 2], ['rock', 12, 10, 2, 1], ['rock', 8, 12, 1, 2], ['tree', 13, 2], ['rock', 5, 11]] },
  { name: 'Scatter', inlet: [5, 9], coil: [9, 6], blocks: [['rock', 7, 2, 2, 1], ['tree', 11, 11, 2, 2], ['rock', 3, 4, 1, 2], ['tree', 4, 13], ['rock', 12, 5]] },
  { name: 'Open ground', inlet: [7, 4], coil: [10, 9], blocks: [['rock', 3, 3], ['tree', 12, 12]] },
  { name: 'Pillars', inlet: [8, 5], coil: [7, 10], blocks: [['rock', 4, 4], ['rock', 11, 4], ['rock', 4, 11], ['rock', 11, 11], ['tree', 7, 2], ['tree', 8, 13]] },
  { name: 'Corridor', inlet: [8, 9], coil: [5, 7], blocks: [['rock', 3, 5, 2, 1], ['rock', 6, 5, 2, 1], ['rock', 9, 5, 2, 1], ['rock', 4, 11, 2, 1], ['rock', 7, 11, 2, 1], ['rock', 10, 11, 2, 1]] },
  { name: 'Horseshoe', inlet: [8, 8], coil: [6, 11], blocks: [['tree', 3, 4, 2, 2], ['tree', 6, 3, 2, 1], ['tree', 9, 3, 2, 1], ['tree', 12, 4, 2, 2], ['rock', 3, 8, 1, 2], ['rock', 13, 8, 1, 2]] },
  { name: 'Diagonal', inlet: [10, 5], coil: [5, 10], blocks: [['rock', 2, 2, 2, 2], ['rock', 5, 5, 1, 1], ['rock', 12, 12, 2, 2], ['rock', 10, 10, 1, 1], ['tree', 3, 12], ['tree', 12, 3]] },
  { name: 'Thicket', inlet: [10, 10], coil: [9, 6], blocks: [['tree', 2, 3, 2, 2], ['tree', 4, 6, 1, 2], ['tree', 2, 9, 2, 2], ['tree', 5, 2], ['tree', 3, 13], ['rock', 12, 4]] },
  { name: 'Crossroads', inlet: [8, 4], coil: [4, 8], blocks: [['rock', 3, 3, 2, 2], ['rock', 11, 3, 2, 2], ['rock', 3, 11, 2, 2], ['rock', 11, 11, 2, 2]] },
  { name: 'The wall', inlet: [8, 10], coil: [5, 5], blocks: [['rock', 2, 7, 2, 1], ['rock', 5, 7, 1, 1], ['rock', 10, 7, 1, 1], ['rock', 12, 7, 2, 1], ['tree', 7, 13], ['tree', 13, 2]] },
  { name: 'Corner rocks', inlet: [6, 6], coil: [10, 10], blocks: [['rock', 1, 1, 2, 2], ['rock', 13, 1, 2, 2], ['tree', 1, 13, 2, 2], ['tree', 13, 13, 2, 2], ['rock', 8, 3]] },
  { name: 'Long stones', inlet: [5, 8], coil: [11, 8], blocks: [['rock', 8, 2, 1, 2], ['rock', 8, 12, 1, 2], ['rock', 3, 5, 2, 1], ['rock', 11, 4, 2, 1], ['tree', 4, 12]] },
  { name: 'Grove', inlet: [4, 8], coil: [8, 12], blocks: [['tree', 9, 3, 2, 2], ['tree', 12, 5, 2, 2], ['tree', 11, 9, 1, 2], ['tree', 13, 11], ['rock', 3, 3], ['rock', 4, 12]] },
  { name: 'Broken ring', inlet: [8, 3], coil: [8, 12], blocks: [['rock', 5, 4, 1, 1], ['rock', 10, 4, 1, 1], ['rock', 4, 6, 1, 2], ['rock', 12, 6, 1, 2], ['rock', 5, 11, 1, 1], ['rock', 11, 11, 1, 1]] },
  { name: 'Riverbed', inlet: [11, 11], coil: [4, 4], blocks: [['rock', 3, 8, 2, 1], ['rock', 6, 9, 1, 1], ['rock', 9, 6, 1, 1], ['rock', 11, 7, 2, 1], ['tree', 2, 13], ['tree', 13, 2]] },
  { name: 'Old orchard', inlet: [7, 7], coil: [11, 10], blocks: [['tree', 3, 3], ['tree', 6, 3], ['tree', 9, 3], ['tree', 12, 3], ['tree', 3, 12], ['tree', 6, 12], ['tree', 9, 12], ['tree', 12, 12]] },
];

/** How long a block takes to clear, by the tiles it covers (s). */
const CLEAR: Record<number, number> = { 1: 8, 2: 15, 4: 22 };
/** How long the coil takes to repair (s). */
export const REPAIR = 45;

/** A preset turned (0 to 3 quarter turns) and, for 4 to 7, mirrored. */
export function layOut(m: MapPreset, turn: number): { inlet: { x: number; y: number }; coil: { x: number; y: number }; obstacles: Obstacle[] } {
  const last = GRID - 1;
  const at = (x: number, y: number) => {
    let px = turn >= 4 ? last - x : x;
    let py = y;
    for (let i = 0; i < turn % 4; i++) [px, py] = [last - py, px];
    return { x: px, y: py };
  };
  return {
    inlet: at(...m.inlet),
    coil: at(...m.coil),
    obstacles: m.blocks.map(([type, x, y, w = 1, h = 1]) => {
      const a = at(x, y);
      const b = at(x + w - 1, y + h - 1);
      const bw = Math.abs(a.x - b.x) + 1;
      const bh = Math.abs(a.y - b.y) + 1;
      // (the art has big trees, and rocks one or two tiles long)
      const kind = bw * bh === 4 ? 'tree' : bw * bh === 2 ? 'rock' : type;
      return { type: kind, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: bw, h: bh, clearSeconds: CLEAR[bw * bh] ?? 22 };
    }),
  };
}
