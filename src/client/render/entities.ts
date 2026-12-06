// Draws the build: house, parts, wires, walls. Diffs the contraption on
// every change (create / update / destroy sprites by key) and refreshes the
// powered look every frame from either the build-mode power preview or the
// running sim.
//
// Joins: wires and walls draw at JOIN_SCALE so neighbouring tiles overlap by a
// texel (no hairline seams). Where a wire meets a part, a short wire
// stub runs from the shared edge into the part's tile, under the part, so the
// wire visibly plugs into it instead of stopping at the tile edge.

import Phaser from 'phaser';
import { wearCrack } from './wearCracks';
import { GRID, LAWN_ORIGIN, TILE, TILE_COUNT, key, tileToWorld } from '@shared/grid';
import { workingFixtures } from '@shared/build/fixtures';
import {
  blinkerFloods,
  hasPartDef,
  partDef,
  partInput,
  WALL_HP,
  WIRE_HP,
  powerPreview,
  type SimState,
} from '@shared/sim';
import type { PlacedPart } from '@shared/types/build';
import type { Contraption } from '@shared/types/build';
import type { DayConfig } from '@shared/types/day';
import { JOIN_SCALE, PART_SCALE, TEX } from '../core/assets';
import { partView } from '../views/registry';
import { maskOf, wallSprite, wireSprite } from './autotile';
import { DEPTH } from './layers';
import { drawReach, glowTexture, reachColour, reaches } from './reach';

/** Wire damage is baked at this many texture px per world px (crisp when zoomed in). */
const WIRE_DMG_RES = 2;
const WIRE_DIM = 0x8c7a6c;

/** Neighbour offsets with the quarter turns that point a west-facing wire_end at them. */
/** A small round warning badge with a wrench: "broken, tap to repair". */
function brokenBadge(scene: Phaser.Scene): string {
  const key = 'broken-badge';
  if (scene.textures.exists(key)) return key;
  const g = scene.add.graphics();
  g.fillStyle(0x0d1116, 1).fillCircle(13, 13, 13);
  g.fillStyle(0xf2b544, 1).fillCircle(13, 13, 10.5);
  // wrench: a handle and an open jaw
  g.lineStyle(3.2, 0x2a1d05, 1).lineBetween(8, 18, 15, 11);
  g.fillStyle(0x2a1d05, 1).fillCircle(16.5, 9.5, 4);
  g.fillStyle(0xf2b544, 1).fillCircle(18.5, 7.5, 2.2);
  g.generateTexture(key, 26, 26);
  g.destroy();
  return key;
}

const SIDES: [dx: number, dy: number, turns: number][] = [
  [-1, 0, 0],
  [0, -1, 1],
  [1, 0, 2],
  [0, 1, 3],
];

/**
 * 0..1 brightness for a wire at this signal strength: 1 at full power (9+, next
 * to a sensor or delay), falling toward dim at strength 1; 0 when unpowered.
 */
function wireBrightness(strength: number): number {
  if (strength <= 0) return 0;
  return 0.06 + 0.94 * Math.min(1, (strength - 1) / 8) ** 1.3;
}

/**
 * A tree from above, drawn once per size into a texture: a soft shadow, then a
 * lumpy canopy (a ring of leafy lobes round a centre) in three greens, lit from
 * the top left. Bigger trees get more lobes.
 */
function treeTexture(scene: Phaser.Scene, w: number, h: number, seed: number): string {
  const key = `map-tree-${w}x${h}-${seed % 3}`;
  if (scene.textures.exists(key)) return key;
  const T = 64;
  const W = w * T;
  const H = h * T;
  const g = scene.add.graphics();
  const cx = W / 2;
  const cy = H / 2;
  const R = Math.min(W, H) * 0.44;
  const lobes = w * h >= 4 ? 9 : 7;
  const turn = (seed % 3) * 0.7;
  // shadow, offset down-right
  g.fillStyle(0x000000, 0.3).fillCircle(cx + R * 0.12, cy + R * 0.18, R * 1.02);
  const ring = (r: number, lr: number, col: number, dx = 0, dy = 0) => {
    g.fillStyle(col, 1);
    for (let i = 0; i < lobes; i++) {
      const a = turn + (i / lobes) * Math.PI * 2;
      g.fillCircle(cx + dx + Math.cos(a) * r, cy + dy + Math.sin(a) * r, lr);
    }
    g.fillCircle(cx + dx, cy + dy, r);
  };
  ring(R * 0.62, R * 0.4, 0x2f5a24); // dark outer leaves
  ring(R * 0.46, R * 0.34, 0x3f7a2e, -R * 0.06, -R * 0.06);
  ring(R * 0.26, R * 0.26, 0x5a9a3a, -R * 0.16, -R * 0.16); // lit crown
  g.fillStyle(0x7cbf52, 0.8).fillCircle(cx - R * 0.3, cy - R * 0.32, R * 0.14);
  g.generateTexture(key, W, H);
  g.destroy();
  return key;
}

/** One boulder from above: shadow, body in three tones, cracks. Centre (cx, cy), size rx x ry. */
function drawBoulder(g: Phaser.GameObjects.Graphics, cx: number, cy: number, rx: number, ry: number): void {
  g.fillStyle(0x000000, 0.28).fillEllipse(cx + rx * 0.08, cy + ry * 0.3, rx * 2.05, ry * 1.75);
  g.fillStyle(0x5d5a55, 1).fillEllipse(cx, cy, rx * 2, ry * 2);
  g.fillStyle(0x76726b, 1).fillEllipse(cx - rx * 0.07, cy - ry * 0.13, rx * 1.7, ry * 1.65);
  g.fillStyle(0x8f8a82, 1).fillEllipse(cx - rx * 0.25, cy - ry * 0.35, rx * 0.95, ry * 0.8);
  g.fillStyle(0x6a6660, 1).fillEllipse(cx + rx * 0.42, cy + ry * 0.22, rx * 0.65, ry * 0.5);
  g.lineStyle(1.6, 0x45423e, 0.9)
    .lineBetween(cx - rx * 0.03, cy - ry * 0.65, cx + rx * 0.14, cy - ry * 0.13)
    .lineBetween(cx + rx * 0.14, cy - ry * 0.13, cx + rx * 0.04, cy + ry * 0.35);
  g.lineStyle(1.4, 0x45423e, 0.7).lineBetween(cx - rx * 0.57, cy + ry * 0.04, cx - rx * 0.25, cy + ry * 0.17);
}

/**
 * A rock covering w x h tiles, from above, drawn once per size into a texture:
 * one big boulder filling the block, with smaller stones round it on the
 * bigger sizes and a tuft of moss.
 */
function rockTexture(scene: Phaser.Scene, w: number, h: number, seed: number): string {
  // Loose stones round it: none to three (one at most on a single tile), picked per rock.
  const big = w * h > 1;
  const stones = big ? seed % 4 : seed % 3 === 0 ? 1 : 0;
  const first = Math.floor(seed / 4) % 4;
  const key = `map-rock-${w}x${h}-${stones}-${first}`;
  if (scene.textures.exists(key)) return key;
  const T = 64;
  const W = w * T;
  const H = h * T;
  const g = scene.add.graphics();
  drawBoulder(g, W / 2, H / 2 - 2, W * (big ? 0.4 : 0.42), H * (big ? 0.38 : 0.36));
  // corner spots for loose stones (fraction of the block), taken in turn from `first`
  const spots: [number, number, number][] = [
    [0.17, 0.8, 0.16],
    [0.86, 0.2, 0.13],
    [0.84, 0.82, 0.12],
    [0.15, 0.18, 0.11],
  ];
  for (let i = 0; i < stones; i++) {
    const [sx, sy, r] = spots[(first + i) % 4] as [number, number, number];
    const k = big ? 1 : 0.7;
    drawBoulder(g, W * sx, H * sy, T * r * k, T * r * 0.82 * k);
  }
  if (seed % 2 === 0) g.fillStyle(0x4f7a3a, 0.9).fillEllipse(W * 0.22, H * 0.86, 12, 5); // moss
  g.generateTexture(key, W, H);
  g.destroy();
  return key;
}

/** Linear blend between two 0xRRGGBB colours. */
function lerpColour(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const ch = (shift: number) => {
    const x = (a >> shift) & 0xff;
    const y = (b >> shift) & 0xff;
    return Math.round(x + (y - x) * k) << shift;
  };
  return ch(16) | ch(8) | ch(0);
}

/** How long a snapped wire flashes before it's gone. */
const SNAP_SECONDS = 1.1;
const NONE: Set<number> = new Set();

interface Stub {
  sprite: Phaser.GameObjects.Image;
  /** Tile key of the wire it continues (its power is what it shows). */
  from: number;
}

/** A five-pointed star. */
function fillStar(g: Phaser.GameObjects.Graphics, x: number, y: number, inner: number, outer: number): void {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? inner : outer;
    return new Phaser.Geom.Point(x + Math.cos(a) * r, y + Math.sin(a) * r);
  });
  g.fillPoints(pts, true);
}

export interface Gone {
  kind: 'part' | 'wall' | 'wire';
  x: number;
  y: number;
  tex: string;
  frame: string;
  angle: number;
  scale: number;
}

export class EntityLayer {
  private readonly parts = new Map<number, Phaser.GameObjects.Image>();
  private readonly wires = new Map<number, Phaser.GameObjects.Image>();
  private readonly walls = new Map<number, Phaser.GameObjects.Image>();
  private readonly stubs = new Map<string, Stub>();
  private house: Phaser.GameObjects.Image | null = null;
  /** A red glow under the house, beating: it's what has to be kept safe. */
  private houseGlow: Phaser.GameObjects.Image | null = null;
  private allParts: PlacedPart[] = [];
  /** Broken map machines: the dark machine, a warning badge, and its sputtering sparks. */
  private readonly broken = new Map<number, { sprite: Phaser.GameObjects.Image; badge: Phaser.GameObjects.Image; nextSpark: number }>();
  private c: Contraption | null = null;
  private preview: ReturnType<typeof powerPreview> | null = null;
  /** Wire tile key -> neighbour mask (N1 E2 S4 W8), for the electricity overlay. */
  private readonly wireMask = new Map<number, number>();
  /** Additive overlay: current running along powered wires. */
  private readonly zap: Phaser.GameObjects.Graphics;
  /** Trampled wires: scuffs, cuts, frayed copper and scorch, drawn over the cable. */
  /** Wire damage is drawn with this (off the display list) and baked into wireDmgRT. */
  private readonly wireDmg: Phaser.GameObjects.Graphics;
  /** The baked wire damage over the lawn (one quad to draw, not thousands of shapes each frame). */
  private readonly wireDmgRT: Phaser.GameObjects.RenderTexture;
  /** What the wire damage was last drawn from (it's only redrawn when this changes). */
  private wireDmgSig = '';
  /** Wires cut off by a snapped one, still standing (the scene fills this in): they glow red. */
  readonly cut = new Set<number>();
  /** Wires that snapped this raid, and when (they flash, then they're gone). */
  private readonly snapped = new Map<number, number>();
  /** Which wires the joins were last drawn for (those standing). */
  private wireJoins = 'all';
  private sparks: { x: number; y: number; until: number; seed: number }[] = [];
  /** Cracks drawn over parts as they wear out (raid only), by part id. */
  private readonly cracks = new Map<number, Phaser.GameObjects.Graphics>();
  /** Cracks on walls that have been hit, and the outline of ones knocked down that could be mended. */
  private wallCracks: Phaser.GameObjects.Graphics | null = null;
  /** Blinking delays in the build preview, and a scratch tick layer to combine them into. */
  private blinkers: ReturnType<typeof blinkerFloods> = [];
  private readonly livePowerT = new Uint8Array(TILE_COUNT);
  /** Rocks on the map, by tile key. */
  private readonly rocks = new Map<number, Phaser.GameObjects.Image>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly day: DayConfig,
  ) {
    this.zap = scene.add.graphics().setDepth(DEPTH.wires + 5_000).setBlendMode(Phaser.BlendModes.ADD);
    this.wireDmg = scene.make.graphics({}, false).setScale(WIRE_DMG_RES);
    this.wireDmgRT = scene.add
      .renderTexture(LAWN_ORIGIN, LAWN_ORIGIN, GRID * TILE * WIRE_DMG_RES, GRID * TILE * WIRE_DMG_RES)
      .setOrigin(0, 0)
      .setScale(1 / WIRE_DMG_RES)
      .setDepth(DEPTH.wires + 4_000)
      .setVisible(false);
  }

  /** The build-mode power preview (for the teaching overlays). */
  get previewData(): ReturnType<typeof powerPreview> | null {
    return this.preview;
  }

  /** The player's parts plus the map's working machines. */
  get placedParts(): PlacedPart[] {
    return this.allParts;
  }

  /** Sprite of a placed part (for effects). */
  /** Told which parts were just put down (not the first load of a build). */
  onAdded?: (ids: number[]) => void;
  private synced = false;
  /** Parts just picked up (when), for the lift. */
  private readonly lifts = new Map<number, number>();
  liftPart(id: number): void {
    this.lifts.set(id, performance.now());
  }
  /** Told about walls, wires and the house just put down (after they're styled), few at a time. */
  onLaid?: (kind: 'wall' | 'wire' | 'house', sprites: Phaser.GameObjects.Image[]) => void;
  private fresh: { kind: 'wall' | 'wire' | 'house'; s: Phaser.GameObjects.Image }[] = [];
  /** Told about parts, walls and wires just taken away (a copy of how each looked). */
  onGone?: (items: Gone[]) => void;
  private gone: Gone[] = [];
  private goneOf(kind: Gone['kind'], s: Phaser.GameObjects.Image): void {
    if (this.synced) this.gone.push({ kind, x: s.x, y: s.y, tex: s.texture.key, frame: s.frame.name, angle: s.angle, scale: s.scaleX });
  }

  /** Is this trap getting the power it needs right now (as drawn last frame)? */
  isPowered(id: number): boolean {
    return this.poweredIds.has(id);
  }

  /** A random live wire tile's centre in the world (for sparks), or null. */
  livePoint(sim: SimState | null): { x: number; y: number } | null {
    const c = sim ? sim.powerC : this.preview?.powerC;
    const t = sim ? sim.powerT : this.preview?.powerT;
    if (!c || this.wires.size === 0) return null;
    const keys = [...this.wires.keys()];
    for (let i = 0; i < 6; i++) {
      const k = keys[Math.floor(Math.random() * keys.length)] as number;
      if (Math.max(c[k] ?? 0, t?.[k] ?? 0) > 0) {
        const s = this.wires.get(k) as Phaser.GameObjects.Image;
        return { x: s.x, y: s.y };
      }
    }
    return null;
  }

  partSprite(id: number): Phaser.GameObjects.Image | undefined {
    return this.parts.get(id);
  }

  buildSprite(kind: 'wire' | 'wall', x: number, y: number): Phaser.GameObjects.Image | undefined {
    return (kind === 'wire' ? this.wires : this.walls).get(key(x, y));
  }

  houseSprite(): Phaser.GameObjects.Image | null {
    return this.house;
  }

  /** Rebuilds sprites to match the contraption. */
  sync(c: Contraption): void {
    this.c = c;
    this.preview = powerPreview(this.day, c);
    // The player's parts plus the map's repaired machines; broken ones draw apart.
    this.allParts = [...c.parts, ...workingFixtures(this.day)];
    this.syncBroken();
    this.syncRocks();
    this.blinkers = blinkerFloods(c, this.preview, this.day);

    // House
    if (c.house) {
      const p = tileToWorld(c.house.x, c.house.y);
      if (!this.house) {
        this.house = this.scene.add.image(0, 0, TEX.structures, 'home').setScale(PART_SCALE);
        if (this.synced) this.fresh.push({ kind: 'house', s: this.house });
      }
      this.house.setPosition(p.x, p.y).setDepth(DEPTH.parts + p.y);
      this.houseGlow ??= this.scene.add.image(0, 0, glowTexture(this.scene)).setTint(0xe8281c);
      this.houseGlow.setPosition(p.x, p.y).setDepth(DEPTH.parts + p.y - 1);
    } else if (this.house) {
      this.house.destroy();
      this.house = null;
      this.houseGlow?.destroy();
      this.houseGlow = null;
    }

    // Parts (keyed by id)
    const seen = new Set<number>();
    const added: number[] = [];
    for (const part of this.allParts) {
      seen.add(part.id);
      const p = tileToWorld(part.x, part.y);
      const frame = partView(part.type).frame ?? part.type;
      let s = this.parts.get(part.id);
      // (another build loaded over this one can use the same number for another kind of part)
      if (s && s.getData('type') !== part.type) {
        s.destroy();
        s = undefined;
      }
      if (!s) {
        s = this.scene.add.image(p.x, p.y, TEX.parts, frame).setScale(PART_SCALE).setData('type', part.type);
        this.parts.set(part.id, s);
        added.push(part.id);
      }
      const rotatable = hasPartDef(part.type) && partDef(part.type).rotatable;
      // The frame is set once at creation: views may swap it (e.g. spikes up/down).
      s.setPosition(p.x, p.y).setDepth(DEPTH.parts + p.y).setData('blink', part.config?.blink ?? 0).setData('home', { x: p.x, y: p.y }).setData('leverOn', (part.config?.on ?? 0) > 0).setData('config', part.config);
      // Spinning parts manage their own rotation; only set it for rotatable ones.
      if (rotatable) s.setAngle(part.rot * 90);
    }
    for (const [id, s] of this.parts)
      if (!seen.has(id)) {
        this.goneOf('part', s);
        s.destroy();
        this.parts.delete(id);
      }
    if (this.synced && added.length) this.onAdded?.(added);
    this.synced = true;

    // Wires: connect to wires and parts.
    const wireSet = new Set(c.wires.map((w) => key(w.x, w.y)));
    const fixtureTiles = (this.day.fixtures ?? []).map((f) => ({ x: f.x, y: f.y }));
    const linkSet = new Set<number>([
      ...c.parts.map((p) => key(p.x, p.y)),
      ...fixtureTiles.map((f) => key(f.x, f.y)),
    ]);
    const inGrid = (x: number, y: number) => x >= 0 && y >= 0 && x < GRID && y < GRID;
    const linked = (x: number, y: number) => inGrid(x, y) && (wireSet.has(key(x, y)) || linkSet.has(key(x, y)));
    this.wireMask.clear();
    this.wireJoins = 'all';
    this.snapped.clear();
    this.cut.clear();
    this.syncTiles('wire', this.wires, c.wires, (w, s) => {
      const mask = maskOf(w.x, w.y, linked);
      this.wireMask.set(key(w.x, w.y), mask);
      const { frame, turns } = wireSprite(mask);
      s.setFrame(frame).setAngle(turns * 90).setDepth(DEPTH.wires + w.y);
    });

    // Stubs: from each wire into a neighbouring part.
    const want = new Map<string, { x: number; y: number; turns: number; from: number }>();
    for (const t of [...c.parts, ...fixtureTiles])
      for (const [dx, dy, turns] of SIDES) {
        const nx = t.x + dx;
        const ny = t.y + dy;
        if (inGrid(nx, ny) && wireSet.has(key(nx, ny))) want.set(`${t.x},${t.y},${turns}`, { x: t.x, y: t.y, turns, from: key(nx, ny) });
      }
    for (const [k, st] of this.stubs)
      if (!want.has(k)) {
        st.sprite.destroy();
        this.stubs.delete(k);
      }
    for (const [k, w] of want) {
      let st = this.stubs.get(k);
      if (!st) {
        const p = tileToWorld(w.x, w.y);
        st = { sprite: this.scene.add.image(p.x, p.y, TEX.parts, 'wire_end').setScale(JOIN_SCALE), from: w.from };
        this.stubs.set(k, st);
      }
      st.from = w.from;
      st.sprite.setAngle(w.turns * 90).setDepth(DEPTH.wires + w.y + 0.5);
    }

    // Walls: connect to walls of either material.
    this.wallJoins = 'all';
    const wallSet = new Set(c.walls.map((w) => key(w.x, w.y)));
    const walled = (x: number, y: number) => inGrid(x, y) && wallSet.has(key(x, y));
    this.syncTiles('wall', this.walls, c.walls, (w, s) => {
      s.setFrame(wallSprite(w.material, maskOf(w.x, w.y, walled), w.x, w.y)).setDepth(
        DEPTH.walls + tileToWorld(w.x, w.y).y,
      );
    });
    const gone = this.gone.splice(0);
    if (gone.length && gone.length <= 40) this.onGone?.(gone);
    // (a few at a time: loading a whole build isn't "putting it down")
    const fresh = this.fresh.splice(0);
    for (const kind of ['house', 'wall', 'wire'] as const) {
      const of = fresh.filter((f) => f.kind === kind).map((f) => f.s);
      if (of.length && of.length <= (kind === 'house' ? 1 : 80)) this.onLaid?.(kind, of);
    }
  }

  private syncTiles<T extends { x: number; y: number }>(
    kind: 'wall' | 'wire',
    map: Map<number, Phaser.GameObjects.Image>,
    items: readonly T[],
    style: (item: T, s: Phaser.GameObjects.Image) => void,
  ): void {
    const seen = new Set<number>();
    for (const it of items) {
      const k = key(it.x, it.y);
      seen.add(k);
      let s = map.get(k);
      if (!s) {
        const p = tileToWorld(it.x, it.y);
        s = this.scene.add.image(p.x, p.y, TEX.parts, '__DEFAULT').setScale(JOIN_SCALE);
        map.set(k, s);
        if (this.synced) this.fresh.push({ kind, s });
      }
      style(it, s);
    }
    for (const [k, s] of map)
      if (!seen.has(k)) {
        this.goneOf(kind, s);
        s.destroy();
        map.delete(k);
      }
  }

  /** Which walls the current joins were drawn for (a key per standing set), so they're only redone on a change. */
  private wallJoins = '';

  /**
   * Re-picks each wall's joined sprite from the walls still standing: in the raid
   * that's the ones the sim hasn't broken; while building, all of them.
   */
  private rejoinWalls(sim: SimState | null): void {
    const c = this.c;
    if (!c) return;
    const standing = c.walls.filter((w) => !sim || (sim.wallHp[key(w.x, w.y)] ?? 0) > 0);
    const sig = standing.length === c.walls.length ? 'all' : standing.map((w) => key(w.x, w.y)).join(',');
    if (sig === this.wallJoins) return;
    this.wallJoins = sig;
    const set = new Set(standing.map((w) => key(w.x, w.y)));
    const has = (x: number, y: number) => x >= 0 && y >= 0 && x < GRID && y < GRID && set.has(key(x, y));
    for (const w of standing) this.walls.get(key(w.x, w.y))?.setFrame(wallSprite(w.material, maskOf(w.x, w.y, has), w.x, w.y));
  }

  /** In the raid: cracks across each wall that's been hit (more, the more it's lost), and a dashed outline where one was knocked down and a spare could put it back. */
  private drawWallCracks(sim: SimState | null, time: number): void {
    const g = (this.wallCracks ??= this.scene.add.graphics().setDepth(DEPTH.walls + 900));
    g.clear();
    if (!sim || !this.c) return;
    for (const w of this.c.walls) {
      const k = key(w.x, w.y);
      const hp = sim.wallHp[k] ?? 0;
      const at = tileToWorld(w.x, w.y);
      if (hp <= 0) {
        if (sim.spare[w.material] <= 0) continue;
        const a = 0.35 + 0.25 * Math.sin(time * 4);
        g.lineStyle(2.5, 0xffffff, a);
        const h = TILE * 0.38;
        for (const [x1, y1, x2, y2] of [[-h, -h, h, -h], [h, -h, h, h], [h, h, -h, h], [-h, h, -h, -h]] as const)
          for (let d = 0; d < 1; d += 0.25) g.lineBetween(at.x + x1 + (x2 - x1) * d, at.y + y1 + (y2 - y1) * d, at.x + x1 + (x2 - x1) * (d + 0.14), at.y + y1 + (y2 - y1) * (d + 0.14));
        continue;
      }
      const n = Math.min(5, Math.ceil((1 - hp / WALL_HP[w.material]) * 6) - 1);
      for (let i = 0; i < n; i++) {
        const [x, y, mx, my, ex, ey] = wearCrack(i, k, TILE * 0.36);
        g.lineStyle(2.4, 0x1a1210, 0.9).lineBetween(at.x + x, at.y + y, at.x + mx, at.y + my);
        g.lineBetween(at.x + mx, at.y + my, at.x + ex, at.y + ey);
      }
    }
  }

  /** Creates / removes rock sprites to match the day's rocks (cleared ones go). */
  private syncRocks(): void {
    const want = new Set<number>();
    for (const o of this.day.obstacles ?? []) {
      const k = key(o.x, o.y);
      want.add(k);
      if (this.rocks.has(k)) continue;
      const w = o.w ?? 1;
      const h = o.h ?? 1;
      // Centre of the block it covers.
      const a = tileToWorld(o.x, o.y);
      const b = tileToWorld(o.x + w - 1, o.y + h - 1);
      // No turning or flipping: the shadow is drawn into the art (down and to the
      // right), so every rock and tree must stay upright for the light to agree.
      // Variety comes from the size and the loose stones instead.
      const v = (o.x * 7 + o.y * 13) % 5;
      const seed = o.x * 7 + o.y * 13 + w * 5;
      const tree = o.type === 'tree';
      const place = this.day.scene ?? 'meadow';
      const at = [(a.x + b.x) / 2, (a.y + b.y) / 2 + 2] as const;
      const s =
        place === 'meadow'
          ? this.scene.add
              .image(...at, tree ? treeTexture(this.scene, w, h, seed) : rockTexture(this.scene, w, h, seed))
              .setScale(w === 1 && h === 1 ? 0.92 + v * 0.03 : 1)
          : // elsewhere: the place's own tree and rocks (baked at 2x on 96 units a tile)
            this.scene.add.image(...at, TEX.structures, tree ? `obs_${place}_tree` : `obs_${place}_rock_${w}x${h}`).setScale((tree ? Math.min(w, h) : 1) / 3);
      s.setDepth(DEPTH.parts + b.y);
      this.rocks.set(k, s);
    }
    for (const [k, s] of this.rocks)
      if (!want.has(k)) {
        // Cleared or cut down: shrink away.
        this.scene.tweens.add({ targets: s, alpha: 0, scale: s.scale * 0.6, duration: 280, onComplete: () => s.destroy() });
        this.rocks.delete(k);
      }
  }

  /** Creates / removes the broken-machine sprites to match the day's fixtures. */
  private syncBroken(): void {
    const fixtures = this.day.fixtures ?? [];
    // (gone, or moved: while tomorrow's being made, the machine can)
    for (const [i, have] of this.broken) {
      const f = fixtures[i];
      const at = f && tileToWorld(f.x, f.y);
      if (f && at && at.x === have.sprite.x && at.y === have.sprite.y && (partView(f.type).frame ?? f.type) === have.sprite.frame.name) continue;
      have.sprite.destroy();
      have.badge.destroy();
      this.broken.delete(i);
    }
    fixtures.forEach((f, i) => {
      const have = this.broken.get(i);
      if (!f.broken) {
        if (have) {
          have.sprite.destroy();
          have.badge.destroy();
          this.broken.delete(i);
        }
        return;
      }
      if (have) return;
      const p = tileToWorld(f.x, f.y);
      const frame = partView(f.type).frame ?? f.type;
      const sprite = this.scene.add
        .image(p.x, p.y, TEX.parts, frame)
        .setScale(PART_SCALE)
        .setAngle(f.rot * 90 - 8)
        .setTint(0x6d6560)
        .setDepth(DEPTH.parts + p.y);
      const badge = this.scene.add
        .image(p.x + 20, p.y - 20, brokenBadge(this.scene))
        .setDepth(DEPTH.parts + p.y + 1);
      this.broken.set(i, { sprite, badge, nextSpark: 0 });
    });
  }

  /** Broken machines sputter: a dim flicker and the odd spark; the badge bobs. */
  private updateBroken(time: number): void {
    for (const [, b] of this.broken) {
      const flicker = Math.sin(time * 23) > 0.92 ? 0x9a8f86 : 0x6d6560;
      b.sprite.setTint(flicker);
      b.badge.setScale(1 + 0.08 * Math.sin(time * 4)).setY(b.sprite.y - 20 + Math.sin(time * 2.2) * 1.5);
      if (time > b.nextSpark) {
        b.nextSpark = time + 0.7 + Math.random() * 1.6;
        this.sparks.push({ x: b.sprite.x + (Math.random() - 0.5) * 30, y: b.sprite.y + (Math.random() - 0.5) * 30, until: time + 0.12, seed: Math.random() * 100 });
      }
    }
  }

  /** The parts on a cut-off stretch of wire (they glow red with it). */
  private cutParts(sim: SimState | null): Set<number> {
    if (!sim) this.cut.clear();
    if (!sim || !this.cut.size) return NONE;
    return new Set(sim.parts.filter((p) => SIDES.some(([dx, dy]) => this.cut.has(key(p.x + dx, p.y + dy)))).map((p) => p.id));
  }

  /** Wires re-join round the ones that have gone, so none points at a gap (raid only). */
  private rejoinWires(sim: SimState | null, time: number): void {
    const c = this.c;
    if (!c) return;
    if (!sim) this.snapped.clear();
    else for (const k of this.wires.keys()) if (!sim.wire[k] && !this.snapped.has(k)) this.snapped.set(k, time);
    const gone = [...this.snapped].filter(([, t]) => time - t >= SNAP_SECONDS).map(([k]) => k);
    const sig = gone.length ? gone.join(',') : 'all';
    if (sig === this.wireJoins) return;
    this.wireJoins = sig;
    const out = new Set(gone);
    const set = new Set([
      ...c.wires.map((w) => key(w.x, w.y)).filter((k) => !out.has(k)),
      ...c.parts.map((p) => key(p.x, p.y)),
      ...(this.day.fixtures ?? []).map((f) => key(f.x, f.y)),
    ]);
    const has = (x: number, y: number) => x >= 0 && y >= 0 && x < GRID && y < GRID && set.has(key(x, y));
    for (const w of c.wires) {
      const k = key(w.x, w.y);
      if (out.has(k)) {
        this.wireMask.delete(k);
        continue;
      }
      const mask = maskOf(w.x, w.y, has);
      this.wireMask.set(k, mask);
      const { frame, turns } = wireSprite(mask);
      this.wires.get(k)?.setFrame(frame).setAngle(turns * 90);
    }
  }

  /** Per-frame powered look. Pass the sim during a raid, null in build mode. */
  update(time: number, sim: SimState | null, alpha = 1): void {
    if (!this.c) return;
    if (this.houseGlow) {
      const beat = 0.5 + 0.5 * Math.sin(time * 3.2);
      this.houseGlow.setAlpha(0.3 + 0.45 * beat).setScale((TILE * (1.6 + 0.4 * beat)) / 128);
    }
    const powerC = sim ? sim.powerC : this.preview?.powerC;
    let powerT = sim ? sim.powerT : this.preview?.powerT;
    // Build preview: blinking delays beat on the clock (10 steps a second, like the raid).
    const blinkOn = new Set<number>();
    if (!sim && this.preview && this.blinkers.length) {
      const t = this.livePowerT;
      t.set(this.preview.powerT);
      for (const b of this.blinkers) {
        if (Math.floor((time * 10) / b.steps) % 2 !== 0) continue;
        blinkOn.add(b.id);
        for (let i = 0; i < t.length; i++) if ((b.powerT[i] ?? 0) > (t[i] ?? 0)) t[i] = b.powerT[i] ?? 0;
      }
      powerT = t;
    }
    this.rejoinWires(sim, time);
    const cutParts = this.cutParts(sim);
    const redPulse = 0.5 + 0.5 * Math.sin(time * 5);
    const RED = lerpColour(0xa8322a, 0xff5a4a, redPulse);
    const wireLook = (s: Phaser.GameObjects.Image, k: number) => {
      const strength = Math.max(powerC?.[k] ?? 0, powerT?.[k] ?? 0);
      // it snapped: it flashes, white and red, and then it's gone
      const t0 = this.snapped.get(k);
      if (t0 !== undefined) {
        const f = (time - t0) / SNAP_SECONDS;
        if (f >= 1) s.setVisible(false);
        else {
          const on = 0.5 - 0.5 * Math.cos(f * Math.PI * 2 * 5);
          s.setVisible(true).setTintFill(lerpColour(0xff2b22, 0xfff6d8, on)).setAlpha((0.35 + 0.65 * on) * (f > 0.75 ? (1 - f) / 0.25 : 1));
        }
        return;
      }
      s.setVisible(true);
      // part of a circuit a snapped wire just cut off: it glows red
      if (this.cut.has(k)) {
        s.setTint(RED).setAlpha(1);
        return;
      }
      const worn = sim && this.wires.has(k) ? 1 - (sim.wireHp[k] ?? WIRE_HP) / WIRE_HP : 0;
      if (worn > 0.05 && strength <= 0) {
        s.setTint(lerpColour(WIRE_DIM, 0x6a5040, worn * 0.6)).setAlpha(1);
        return;
      }
      if (strength > 0) {
        // Copper brightness follows strength: full bright next to the source (15),
        // fading toward the dull unpowered colour as the signal weakens tile by
        // tile. A gentle shimmer so live wires read as live.
        const f = wireBrightness(strength);
        const pulse = 0.94 + 0.06 * Math.sin(time * 6 - k * 0.7);
        s.setTint(lerpColour(WIRE_DIM, 0xffffff, f * pulse)).setAlpha(1);
      } else {
        s.setTint(WIRE_DIM).setAlpha(1);
      }
    };
    for (const [k, s] of this.wires) wireLook(s, k);
    this.drawWireDamage(sim, time, powerC, powerT);
    // Walls: in the raid they darken as they take damage, and vanish once broken;
    // the walls either side of a gap re-join without it (so no stubs point into it).
    if (this.c) this.rejoinWalls(sim);
    if (this.c) {
      const mats = sim ? new Map(this.c.walls.map((w) => [key(w.x, w.y), w.material])) : null;
      for (const [k, s] of this.walls) {
        if (!sim || !mats) {
          s.setVisible(true).clearTint();
          continue;
        }
        const hp = sim.wallHp[k] ?? 0;
        if (hp <= 0) {
          s.setVisible(false);
          continue;
        }
        const max = WALL_HP[mats.get(k) ?? 'wood'];
        const lost = 1 - Math.min(1, hp / max);
        s.setVisible(true).setTint(lerpColour(0xffffff, 0x5a4636, lost * 0.85));
      }
    }
    this.drawWallCracks(sim, time);
    for (const st of this.stubs.values()) wireLook(st.sprite, st.from);
    this.updateBroken(time);
    this.drawCurrent(time, powerC, powerT);

    const lit = new Set(this.preview?.leverPowered ?? []);

    const simParts = sim ? new Map(sim.parts.map((p) => [p.id, p])) : null;
    this.poweredIds.clear();
    this.jamG.clear();
    for (const part of this.allParts) {
      const s = this.parts.get(part.id);
      if (!s) continue;
      const sp = simParts?.get(part.id) ?? null;
      const input = sp
        ? sp.input
        : this.blinkers.length && powerC && powerT
          ? partInput(part, powerC, powerT)
          : (this.preview?.inputs.get(part.id) ?? { c: 0, t: 0 });
      const def = hasPartDef(part.type) ? partDef(part.type) : null;
      // Jammed by a smash: it rattles, grey, with stars round it.
      const home = s.getData('home') as { x: number; y: number };
      if (s.x !== home.x) s.x = home.x;
      if ((sp?.s.jam ?? 0) > 0) {
        s.setTint(0x8a93a3);
        s.x = home.x + Math.sin(time * 44 + part.id) * 2;
        for (let i = 0; i < 3; i++) {
          const a = time * 5 + (i * Math.PI * 2) / 3;
          fillStar(this.jamG.fillStyle(0x1e2328, 1), home.x + Math.cos(a) * 22, home.y - 18 + Math.sin(a) * 9, 4, 9.5);
          fillStar(this.jamG.fillStyle(0xffd34d, 1), home.x + Math.cos(a) * 22, home.y - 18 + Math.sin(a) * 9, 3, 7.5);
        }
        continue;
      }
      // Worn out: dark and still for the rest of the raid.
      if (sp?.s.worn) {
        s.setTint(0x55504c).setScale(PART_SCALE * 0.96);
        continue;
      }
      // Build preview: an action only shows powered if an on lever runs it.
      const capped = !sp && def?.kind === 'action' && !lit.has(part.id);
      const powered = !def || def.kind !== 'action' || (!capped && Math.max(input.c, input.t) >= def.needs);
      if (powered && def?.kind === 'action') this.poweredIds.add(part.id);
      const view = partView(part.type);
      // (a part just picked up lifts: its own view sets its size, then the lift swells that)
      const lifted = this.lifts.get(part.id);
      const lk = lifted === undefined ? 1 : (performance.now() - lifted) / 260;
      if (lk >= 1) {
        this.lifts.delete(part.id);
        s.setScale(PART_SCALE);
      } else if (lifted !== undefined) s.setScale(PART_SCALE);
      if (view.update) view.update(s, { time, powered, sim: sp, alpha, on: sp ? sp.active : blinkOn.has(part.id) });
      else s.setTint(powered || sp?.active ? 0xffffff : 0xb8b8b8);
      if (lk < 1 && lifted !== undefined) {
        const f = 1 + Math.sin(lk * Math.PI) * 0.18;
        s.setScale(s.scaleX * f, s.scaleY * f);
      }
      this.showWear(part.id, s, sp && def?.durability ? (sp.s.wear ?? 0) / def.durability : 0, time);
      // on a cut circuit: red with it
      if (cutParts.has(part.id) && !powered) s.setTint(RED);
      // overcharged: a hot gold pulse
      if (sp && (sp.s.over ?? 0) > 0) {
        const k = 0.5 + 0.5 * Math.sin(time * 20);
        s.setTint(Phaser.Display.Color.GetColor(255, Math.round(200 + 40 * k), Math.round(90 + 60 * k)));
      }
    }
    if (!sim) for (const [id, g] of this.cracks) (g.destroy(), this.cracks.delete(id));
  }

  /**
   * A part looks more and more busted as it wears (0 = new, 1 = worn out): it
   * darkens toward rust, cracks spread across it (turning with it, so a saw's
   * cracks spin), it starts to wobble, and near the end it throws sparks.
   */
  private showWear(id: number, s: Phaser.GameObjects.Image, f: number, time: number): void {
    if (f <= 0.02) {
      const g = this.cracks.get(id);
      if (g && g.getData('n') !== 0) g.clear().setData('n', 0);
      return;
    }
    const k = Math.min(1, f);
    s.setTint(lerpColour(0xffffff, 0x8a5e44, k * 0.75));
    s.setRotation(s.rotation + Math.sin(time * 37 + id) * 0.06 * k * k);
    let g = this.cracks.get(id);
    if (!g) {
      g = this.scene.add.graphics();
      this.cracks.set(id, g);
    }
    g.setPosition(s.x, s.y).setRotation(s.rotation).setDepth(s.depth + 0.4);
    const n = Math.min(6, Math.floor(k * 7));
    if (g.getData('n') !== n) {
      g.setData('n', n);
      g.clear();
      const r = TILE * 0.34;
      for (let i = 0; i < n; i++) {
        // fixed crack shapes per part: a main split from the middle, then a kink
        const [x, y, mx, my, endX, endY] = wearCrack(i, id, r);
        g.lineStyle(2.4, 0x1a1210, 0.85).lineBetween(x, y, mx, my);
        g.lineBetween(mx, my, endX, endY);
      }
    }
    if (k > 0.7 && Math.random() < 0.04 * k)
      this.sparks.push({ x: s.x + (Math.random() - 0.5) * 34, y: s.y + (Math.random() - 0.5) * 34, until: time + 0.1, seed: Math.random() * 100 });
  }

  /**
   * Wires zombies have walked over look it: scuffed dirt first, then the cable's
   * insulation splits (dark cuts with frayed copper strands poking out). A badly
   * damaged wire that still carries power spits the odd spark. A broken one is gone,
   * but for a scorch mark.
   */
  private drawWireDamage(
    sim: { wire: Uint8Array; wireHp: Int16Array } | null | undefined,
    time: number,
    powerC?: Uint8Array,
    powerT?: Uint8Array,
  ): void {
    const g = this.wireDmg;
    if (!sim) {
      if (this.wireDmgSig) this.wireDmgRT.clear().setVisible(false);
      this.wireDmgSig = '';
      return;
    }
    const half = TILE / 2;
    // how worn each wire looks, to a twentieth; sparks still roll every frame
    let sig = '';
    const all = new Map([...[...this.snapped.keys()].map((k) => [k, 0] as const), ...this.wireMask]);
    for (const [k, mask] of all) {
      const broken = !sim.wire[k];
      const f = broken ? 1 : 1 - Math.max(0, sim.wireHp[k] ?? WIRE_HP) / WIRE_HP;
      if (f < 0.08) continue;
      sig += `${k}.${mask}.${broken ? 'x' : Math.round(f * 20)},`;
      if (!broken && f > 0.5 && Math.max(powerC?.[k] ?? 0, powerT?.[k] ?? 0) > 0 && Math.random() < 0.03 * f) {
        const c = tileToWorld(k % GRID, Math.floor(k / GRID));
        this.sparks.push({ x: c.x + (Math.random() - 0.5) * 20, y: c.y + (Math.random() - 0.5) * 20, until: time + 0.1, seed: Math.random() * 100 });
      }
    }
    if (sig === this.wireDmgSig) return;
    this.wireDmgSig = sig;
    g.clear();
    // drawn in world px, then baked into the texture (which starts at the lawn's corner)
    const bake = () => {
      // (an empty one still costs a screenful to draw)
      this.wireDmgRT.clear().setVisible(!!sig);
      if (sig) this.wireDmgRT.draw(g, -LAWN_ORIGIN * WIRE_DMG_RES, -LAWN_ORIGIN * WIRE_DMG_RES);
    };
    // the four arms: N E S W as unit vectors
    const ARMS: [number, number, number][] = [
      [1, 0, -1],
      [2, 1, 0],
      [4, 0, 1],
      [8, -1, 0],
    ];
    const rnd = (k: number, i: number) => {
      const v = Math.sin(k * 12.9898 + i * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    for (const [k, mask] of all) {
      const broken = !sim.wire[k];
      const f = broken ? 1 : 1 - Math.max(0, sim.wireHp[k] ?? WIRE_HP) / WIRE_HP;
      if (f < 0.08) continue;
      const c = tileToWorld(k % GRID, Math.floor(k / GRID));
      const arms = ARMS.filter(([bit]) => mask & bit);
      if (!arms.length) arms.push([0, 1, 0]);
      // scuffs: muddy footprints across the tile
      const scuffs = broken ? 3 : Math.min(5, 1 + Math.floor(f * 6));
      for (let i = 0; i < scuffs; i++) {
        const sx = c.x + (rnd(k, i) - 0.5) * TILE * 0.7;
        const sy = c.y + (rnd(k, i + 9) - 0.5) * TILE * 0.7;
        g.fillStyle(0x3b2a1c, 0.18 + 0.2 * f).fillEllipse(sx, sy, 9 + 5 * rnd(k, i + 3), 5 + 3 * rnd(k, i + 4));
      }
      // cuts along the cable: one at 35% worn, two at 65%
      const cuts = broken ? 0 : f > 0.65 ? 2 : f > 0.35 ? 1 : 0;
      for (let i = 0; i < cuts; i++) {
        const [, ax, ay] = arms[Math.floor(rnd(k, 20 + i) * arms.length)] as [number, number, number];
        const along = 0.22 + 0.5 * rnd(k, 30 + i);
        const px = c.x + ax * half * along;
        const py = c.y + ay * half * along;
        // across the cable
        const nx = -ay;
        const ny = ax;
        const w = 4 + 3 * f;
        // the split in the insulation
        g.fillStyle(0x16100c, 0.95).fillRect(px - Math.abs(ax) * w / 2 - Math.abs(nx) * 9, py - Math.abs(ay) * w / 2 - Math.abs(ny) * 9, Math.abs(ax) * w + Math.abs(nx) * 18, Math.abs(ay) * w + Math.abs(ny) * 18);
        // frayed copper strands poking out of both lips of the cut
        for (let j = 0; j < 5; j++) {
          const o = (j - 2) * 3;
          const side = j % 2 ? 1 : -1;
          const len = 4 + 5 * rnd(k, 40 + i * 7 + j);
          const bx0 = px + nx * o + ax * side * (w / 2);
          const by0 = py + ny * o + ay * side * (w / 2);
          const spread = (rnd(k, 50 + j) - 0.5) * 1.4;
          g.lineStyle(1.6, 0xe08a3a, 1).lineBetween(bx0, by0, bx0 + (ax * side + nx * spread) * len, by0 + (ay * side + ny * spread) * len);
        }
      }
      if (broken) {
        // scorched where it snapped
        g.fillStyle(0x120c08, 0.35).fillCircle(c.x, c.y, TILE * 0.3);
        g.fillStyle(0x120c08, 0.35).fillCircle(c.x + 4, c.y - 3, TILE * 0.18);
      }
    }
    bake();
  }

  /**
   * Electricity on powered wires: bright pulses that run away from the power
   * source (strength falls 1 per tile, so "distance from the source" is
   * 16 - strength and the pulses travel down that gradient), plus the odd spark
   * crackling at a random live tile.
   */
  private drawCurrent(time: number, powerC?: Uint8Array, powerT?: Uint8Array): void {
    const g = this.zap;
    g.clear();
    const strength = (k: number) => Math.max(powerC?.[k] ?? 0, powerT?.[k] ?? 0);
    const live: number[] = [];
    const half = TILE / 2;
    const SEGS = 4;
    for (const [k, mask] of this.wireMask) {
      const s = strength(k);
      if (s <= 0) continue;
      live.push(k);
      // Constant power runs cyan; a tick (a repeater beat) runs amber.
      const tick = (powerT?.[k] ?? 0) > (powerC?.[k] ?? 0);
      const glow = tick ? 0xffa53a : 0x3fd8ff;
      const core = tick ? 0xfff0c8 : 0xd8fbff;
      // Weaker signal, fainter current; strong wires also glow steadily.
      const bright = wireBrightness(s);
      const fade = 0.1 + 0.9 * bright;
      const halo = bright * bright;
      const x = k % GRID;
      const y = Math.floor(k / GRID);
      const c = tileToWorld(x, y);
      const d0 = 16 - s;
      for (const [bit, dx, dy] of [
        [1, 0, -1],
        [2, 1, 0],
        [4, 0, 1],
        [8, -1, 0],
      ] as const) {
        if (!(mask & bit)) continue;
        const nk = key(x + dx, y + dy);
        const ns = this.wireMask.has(nk) ? strength(nk) : 0;
        const dir = ns > s ? -1 : 1; // toward a stronger neighbour = back toward the source
        // Steady glow along the whole arm, strong near the source, gone at the far end.
        if (halo > 0.02) {
          const ex = c.x + dx * half;
          const ey = c.y + dy * half;
          g.lineStyle(14, glow, 0.16 * halo).lineBetween(c.x, c.y, ex, ey);
          g.lineStyle(5, core, 0.35 * halo).lineBetween(c.x, c.y, ex, ey);
        }
        for (let i = 0; i < SEGS; i++) {
          const u0 = i / SEGS;
          const u1 = (i + 1) / SEGS;
          const d = d0 + dir * 0.5 * ((u0 + u1) / 2);
          const wave = 0.5 + 0.5 * Math.sin(Math.PI * 2 * (time * 1.4 - d * 0.55));
          const a = wave ** 6;
          if (a < 0.03) continue;
          const ax = c.x + dx * half * u0;
          const ay = c.y + dy * half * u0;
          const bx = c.x + dx * half * u1;
          const by = c.y + dy * half * u1;
          g.lineStyle(9, glow, 0.18 * a * fade).lineBetween(ax, ay, bx, by);
          g.lineStyle(3.5, core, 0.85 * a * fade).lineBetween(ax, ay, bx, by);
        }
      }
    }
    // Sparks: a short zigzag that flickers for ~0.15s.
    if (live.length && Math.random() < 0.06 + live.length * 0.004) {
      const k = live[Math.floor(Math.random() * live.length)] as number;
      const c = tileToWorld(k % GRID, Math.floor(k / GRID));
      this.sparks.push({ x: c.x, y: c.y, until: time + 0.15, seed: Math.random() * 100 });
    }
    this.sparks = this.sparks.filter((sp) => sp.until > time);
    for (const sp of this.sparks) {
      const flick = Math.floor(time * 30 + sp.seed);
      const r = (n: number) => Math.sin(sp.seed * 12.9 + n * 78.2 + flick) * 0.5;
      g.lineStyle(2, 0xffffff, 0.9).beginPath();
      g.moveTo(sp.x + r(1) * 10, sp.y + r(2) * 10);
      for (let i = 3; i < 8; i += 2) g.lineTo(sp.x + r(i) * 22, sp.y + r(i + 1) * 22);
      g.strokePath();
    }
  }

  private glow: Phaser.GameObjects.Image | null = null;
  private jamGraphics: Phaser.GameObjects.Graphics | null = null;
  /** Stars over jammed traps. */
  private get jamG(): Phaser.GameObjects.Graphics {
    return (this.jamGraphics ??= this.scene.add.graphics().setDepth(DEPTH.fx + 15));
  }
  private rangeG: Phaser.GameObjects.Graphics | null = null;
  private rangeFx: Phaser.GameObjects.Graphics | null = null;
  /** The glow under each reaching trap, in its colour. */
  private readonly reachGlows = new Map<number, Phaser.GameObjects.Image>();
  /** Action parts with enough power this frame (only these show a range circle). */
  private readonly poweredIds = new Set<number>();

  /**
   * What each reaching trap covers (see reach.ts): drawn while it's powered, or selected.
   * The selected one stands out and the others fade back.
   */
  private drawRanges(sel: { x: number; y: number } | null, time: number): void {
    this.rangeG ??= this.scene.add.graphics().setDepth(DEPTH.parts - 50);
    this.rangeFx ??= this.scene.add.graphics().setDepth(DEPTH.parts - 49).setBlendMode(Phaser.BlendModes.ADD);
    const g = this.rangeG;
    const fx = this.rangeFx;
    g.clear();
    fx.clear();
    const list = this.allParts.filter((p) => reaches(p.type));
    const picked = list.some((p) => sel && sel.x === p.x && sel.y === p.y);
    for (const [id, glow] of this.reachGlows)
      if (!list.some((p) => p.id === id)) {
        glow.destroy();
        this.reachGlows.delete(id);
      }
    list.forEach((p, i) => {
      const selected = !!sel && sel.x === p.x && sel.y === p.y;
      const powered = this.poweredIds.has(p.id);
      let glow = this.reachGlows.get(p.id);
      glow?.setVisible(powered || selected);
      if (!powered && !selected) return;
      const c = tileToWorld(p.x, p.y);
      const k = selected ? 1.6 : picked ? 0.45 : 1;
      drawReach(g, { type: p.type, config: p.config, x: c.x, y: c.y, rot: p.rot, colour: reachColour(i), k, time, id: p.id });
      // the trap itself breathes a soft glow of its colour
      if (!glow) {
        glow = this.scene.add.image(c.x, c.y, glowTexture(this.scene));
        this.reachGlows.set(p.id, glow);
      }
      const breath = 0.5 + 0.5 * Math.sin(time * 2.6 + i * 1.3);
      glow
        .setPosition(c.x, c.y)
        .setTint(reachColour(i))
        .setDepth(DEPTH.parts - 48)
        .setScale(0.86 + 0.16 * breath)
        .setAlpha((0.4 + 0.4 * breath) * Math.min(1.2, k));
      if (p.type === 'tesla_coil' && powered) this.drawRimArcs(fx, c.x, c.y, (partDef(p.type).range ?? 0) * TILE, time, p.id, k);
    });
  }

  /**
   * Tesla coils crackle round the edge of their reach: a few short jagged arcs
   * that crawl along the rim, re-rolled several times a second.
   */
  private drawRimArcs(g: Phaser.GameObjects.Graphics, cx: number, cy: number, r: number, time: number, id: number, boost: number): void {
    const frame = Math.floor(time * 14);
    const rnd = (n: number) => {
      const x = Math.sin((frame * 12.9898 + id * 78.233 + n * 37.719) * 43758.5453);
      return x - Math.floor(x);
    };
    const arcs = 4;
    for (let a = 0; a < arcs; a++) {
      const start = (a / arcs) * Math.PI * 2 + time * 0.9 + rnd(a) * 0.8;
      const span = 0.35 + rnd(a + 10) * 0.35;
      const pts: { x: number; y: number }[] = [];
      const n = 8;
      for (let i = 0; i <= n; i++) {
        const t = start + (span * i) / n;
        const jitter = i === 0 || i === n ? 0 : (rnd(a * 20 + i) - 0.5) * 9;
        pts.push({ x: cx + Math.cos(t) * (r + jitter), y: cy + Math.sin(t) * (r + jitter) });
      }
      const flicker = 0.55 + 0.45 * rnd(a + 40);
      g.lineStyle(5, 0x5fd8ff, 0.18 * flicker * boost).strokePoints(pts);
      g.lineStyle(1.8, 0xe8fbff, 0.8 * flicker * Math.min(1, boost)).strokePoints(pts);
    }
  }

  /**
   * Selection glow: an additive copy of the sprite on the selected tile (part,
   * or house) that breathes bright, fade, bright.
   */
  highlight(tile: { x: number; y: number } | null, time: number): void {
    this.drawRanges(tile, time);
    let s: Phaser.GameObjects.Image | null | undefined = null;
    if (tile && this.c) {
      const part = this.allParts.find((p) => p.x === tile.x && p.y === tile.y);
      const bi = (this.day.fixtures ?? []).findIndex((f) => f.broken && f.x === tile.x && f.y === tile.y);
      if (part) s = this.parts.get(part.id);
      else if (bi >= 0) s = this.broken.get(bi)?.sprite;
      else if (this.c.house && this.c.house.x === tile.x && this.c.house.y === tile.y) s = this.house;
    }
    if (!s) {
      this.glow?.setVisible(false);
      return;
    }
    this.glow ??= this.scene.add.image(0, 0, s.texture.key, s.frame.name).setBlendMode(Phaser.BlendModes.ADD);
    const pulse = 0.5 + 0.5 * Math.sin(time * 4.2);
    this.glow
      .setTexture(s.texture.key, s.frame.name)
      .setPosition(s.x, s.y)
      .setRotation(s.rotation)
      .setScale(s.scaleX * (1.02 + 0.03 * pulse), s.scaleY * (1.02 + 0.03 * pulse))
      .setDepth(s.depth + 0.5)
      .setTintFill(0xffffff)
      .setAlpha(0.08 + 0.22 * pulse)
      .setVisible(true);
  }

  destroy(): void {
    for (const g of this.cracks.values()) g.destroy();
    this.wireDmg.destroy();
    this.wireDmgRT.destroy();
    for (const g of this.reachGlows.values()) g.destroy();
    this.rangeG?.destroy();
    this.rangeFx?.destroy();
    for (const s of this.rocks.values()) s.destroy();
    for (const b of this.broken.values()) {
      b.sprite.destroy();
      b.badge.destroy();
    }
    this.glow?.destroy();
    this.zap.destroy();
    for (const m of [this.parts, this.wires, this.walls]) for (const s of m.values()) s.destroy();
    for (const st of this.stubs.values()) st.sprite.destroy();
    this.house?.destroy();
  }
}
