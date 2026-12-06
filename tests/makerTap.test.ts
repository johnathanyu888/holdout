import { describe, expect, it } from 'vitest';
import { type Design, MAX_KINDS, checkDesign, tapDesign } from '@shared/design';

const home = [8, 8] as const;
const blank = (): Design => ({ map: 2, name: 'Open ground', kinds: [], gates: [], blocks: [], machine: null });
const tap = (d: Design, tool: string, x: number, y: number) => {
  const r = tapDesign(d, home, tool, x, y);
  if (!r || typeof r === 'string') throw new Error(`no change: ${r}`);
  return r;
};

describe('making a night on the lawn', () => {
  it('a way in goes on an edge tile, and a second tap takes it off', () => {
    const d = tap(blank(), 'gate:shambler', 0, 5);
    expect(d.gates).toEqual([{ x: 0, y: 5, type: 'shambler' }]);
    expect(d.kinds).toEqual(['shambler']);
    expect(tapDesign(d, home, 'gate:shambler', 6, 6)).toBeNull(); // (not an edge)
    const off = tap(d, 'gate:sprinter', 0, 5);
    expect(off.gates).toEqual([]);
    expect(off.kinds).toEqual([]);
  });
  it('no more kinds than the most', () => {
    let d = blank();
    const kinds = ['shambler', 'sprinter', 'phantom', 'gnawer'];
    kinds.slice(0, MAX_KINDS).forEach((k, i) => (d = tap(d, `gate:${k}`, i + 1, 0)));
    expect(typeof tapDesign(d, home, `gate:${kinds[MAX_KINDS]}`, 9, 0)).toBe('string');
  });
  it('rocks toggle, never on an edge or by the house, and the design it makes is publishable', () => {
    let d = tap(blank(), 'gate:shambler', 0, 5);
    d = tap(d, 'rock', 4, 5);
    expect(d.blocks).toEqual([{ type: 'rock', x: 4, y: 5 }]);
    expect(tapDesign(d, home, 'rock', 0, 5)).toBeNull();
    expect(tapDesign(d, home, 'tree', 9, 9)).toBeNull();
    expect(checkDesign(d, home)).not.toBeNull();
    expect(tap(d, 'tree', 4, 5).blocks).toEqual([]);
  });
});
