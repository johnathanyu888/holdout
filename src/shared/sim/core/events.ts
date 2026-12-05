import type { WallMaterial } from '../../types/build';
// Events the sim emits each step. The renderer turns them into effects; the
// result/replay screens read them too. Add a variant by appending one line.

export type SimEvent =
  | { type: 'spawn'; id: number; zombieType: string; x: number; y: number }
  | { type: 'hit'; id: number; partId: number; amount: number; x: number; y: number }
  | { type: 'death'; id: number; partId: number; x: number; y: number }
  | { type: 'partFired'; partId: number }
  | { type: 'zap'; partId: number; x: number; y: number; to: { x: number; y: number }[] }
  | { type: 'worn'; partId: number }
  | { type: 'wallBroken'; x: number; y: number }
  | { type: 'wallMended'; x: number; y: number; material: WallMaterial }
  /** live: the wire was carrying power when it snapped (a working circuit just broke). */
  | { type: 'wireBroken'; x: number; y: number; live: boolean }
  | { type: 'push'; id: number; partId: number; fromX: number; fromY: number; x: number; y: number }
  | { type: 'breach'; id: number }
  | { type: 'blast'; partId: number; x: number; y: number; r: number }
  | { type: 'scream'; id: number; x: number; y: number; r: number }
  | { type: 'heal'; id: number; x: number; y: number; r: number; amount: number; to: { x: number; y: number }[] }
  /** A zombie's ability going off: at (x, y), toward (tx, ty) if it has somewhere to. */
  | { type: 'ability'; name: 'bolt' | 'blink' | 'smash' | 'chew' | 'bite' | 'acid' | 'dig' | 'surface'; id: number; x: number; y: number; tx?: number; ty?: number; r?: number; live?: boolean }
  /** Acid ate at a trap or a wire (tile x, y), taking this share of what it can take (0 to 1). */
  | { type: 'corrode'; x: number; y: number; f: number; wire: boolean }
  /** Set alight by a flamethrower. */
  | { type: 'ignite'; id: number; x: number; y: number }
  /** A crusher lands on its tile (x, y), on this many zombies. */
  | { type: 'slam'; partId: number; x: number; y: number; hit: number }
  /** A wrecking ball's hit, at a zombie. */
  | { type: 'knock'; id: number; partId: number; x: number; y: number }
  | { type: 'split'; x: number; y: number; ids: number[] }
  | { type: 'spell'; kind: 'lightning' | 'freeze' | 'overcharge'; x: number; y: number; r: number; partId?: number }
  | { type: 'combo'; id: number; name: string; x: number; y: number }
  | { type: 'end'; outcome: 'won' | 'lost'; reason: 'cleared' | 'breach' | 'timeout' };
