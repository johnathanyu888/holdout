// How far a trap reaches, drawn softly on the ground: a see-through circle for the ranged
// ones, a fan for the flamethrower. Each trap has a quiet colour of its own (and the trap
// glows in it, see EntityLayer), so two side by side can be told apart on any ground.

import Phaser from 'phaser';
import { TILE } from '@shared/grid';
import { hasPartDef, partDef } from '@shared/sim';
import { FLAME_REACH, flameHalfWidth } from '@shared/sim/parts/flame_vent';
import { ballChain } from '@shared/sim/parts/wrecking_ball';

const COLOURS = [0xff9a3c, 0xd65ac4, 0x52a83a, 0x7d5ae0, 0xe0b21f, 0xf0606a, 0x3a9fe0, 0x2fae96];

/** The colour of the i-th reaching trap on the map. */
export const reachColour = (i: number): number => COLOURS[i % COLOURS.length] as number;

/** Does this part reach out over the ground (so it has an area to draw)? */
export function reaches(type: string): boolean {
  return type === 'flame_vent' || (hasPartDef(type) && !!partDef(type).range);
}

/** How far it reaches, in tiles (a wrecking ball's chain is set by the player). */
export function reachOf(type: string, config?: Record<string, number>): number {
  if (type === 'wrecking_ball') return ballChain(config).reach;
  return hasPartDef(type) ? (partDef(type).range ?? 0) : 0;
}

/** The flamethrower's fan out to `len` tiles, with a rounded end (world px). */
function fan(cx: number, cy: number, rot: number, len: number): { x: number; y: number }[] {
  const c = [1, 0, -1, 0][rot] as number;
  const s = [0, 1, 0, -1][rot] as number;
  const at = (ahead: number, side: number) => ({ x: cx + (ahead * c - side * s) * TILE, y: cy + (ahead * s + side * c) * TILE });
  const w = flameHalfWidth(len);
  const n = 14;
  const end = Array.from({ length: n + 1 }, (_, i) => {
    const u = (i / n) * 2 - 1;
    return at(len - 0.22 * len * u * u, w * u);
  });
  const root = flameHalfWidth(0.4) * 0.7;
  return [at(0.4, root), at(0.4, -root), ...end];
}

/**
 * Draws one trap's reach. `k` is how strongly: 1 as usual, more when it's the selected
 * one, less when another is. A faint pulse runs out from the trap to the edge and fades.
 */
export function drawReach(g: Phaser.GameObjects.Graphics, o: { type: string; config?: Record<string, number>; x: number; y: number; rot: number; colour: number; k: number; time: number; id: number }): void {
  const { colour, k, time } = o;
  const period = 2.4;
  const u = ((((time + o.id * 0.37) % period) + period) % period) / period;
  const e = 1 - (1 - u) ** 3;
  const fade = u < 0.5 ? 1 : 1 - (u - 0.5) / 0.5;
  if (o.type === 'flame_vent') {
    // strongest by the nozzle, melting into the ground at the far end: no outline
    for (const f of [1, 0.84, 0.66, 0.46]) g.fillStyle(colour, 0.05 * k).fillPoints(fan(o.x, o.y, o.rot, FLAME_REACH * f), true);
    g.fillStyle(colour, 0.06 * fade * k).fillPoints(fan(o.x, o.y, o.rot, 0.5 + (FLAME_REACH - 0.5) * e), true);
    return;
  }
  const r = reachOf(o.type, o.config) * TILE;
  g.fillStyle(colour, 0.055 * k).fillCircle(o.x, o.y, r);
  g.lineStyle(1.6, colour, 0.32 * k).strokeCircle(o.x, o.y, r);
  g.fillStyle(colour, 0.05 * fade * k).fillCircle(o.x, o.y, r * e);
  g.lineStyle(1.8, colour, 0.3 * fade * k).strokeCircle(o.x, o.y, r * e);
}

const GLOW_KEY = 'reach-glow';
/** A soft round glow (white, to be tinted): bright in the middle, nothing at the edge. */
export function glowTexture(scene: Phaser.Scene): string {
  if (!scene.textures.exists(GLOW_KEY)) {
    const t = scene.textures.createCanvas(GLOW_KEY, 128, 128);
    const c = t?.getContext();
    if (t && c) {
      const grad = c.createRadialGradient(64, 64, 18, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.55, 'rgba(255,255,255,0.45)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = grad;
      c.fillRect(0, 0, 128, 128);
      t.refresh();
    }
  }
  return GLOW_KEY;
}
