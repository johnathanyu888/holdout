// Teaching overlays drawn over the board in build mode, so players can read what
// parts do from the board itself:
//
//  - Direction arrows: for the selected part, or the part about to be placed, if
//    it points somewhere (a piston's push, a delay's or latch's output), a white
//    arrow that slides out that way and back, over and over.
//  - Power trace: for a selected part (or wire), the wire route back to whatever
//    powers it, with the signal strength on every tile (it drops 1 per tile).
//  - Strength numbers on every powered wire while the Wire tool is out.
//  - Hint badges: an amber "!" on a trap that won't work (no power / too weak).
//  - The inlet's 3 slots: three lights above the inlet, lit per part it powers;
//    each powered part wears a numbered plug badge; a part the inlet can reach
//    but has no slot for wears a red unplugged badge.
//  - Sandbox only: the routes zombies would take from the edges to the house.

import Phaser from 'phaser';
import { GRID, TILE, key, tileOrigin, tileToWorld, type Tile } from '@shared/grid';
import { covers } from '@shared/build/rocks';
import { FIELD_INF, buildSchedule, hasPartDef, inletMax, partDef, powerMul, type PowerIn } from '@shared/sim';
import { computeBashField, computeField, nextTile } from '@shared/sim/core/pathing';
import { ROCK_HP, rockTiles } from '@shared/build/rocks';
import type { Contraption, PlacedPart } from '@shared/types/build';
import type { DayConfig, SpawnSpec } from '@shared/types/day';
import { DEPTH } from './layers';
import { LinkLayer } from './links';
import { drawReach, reachColour, reaches } from './reach';

const SIDE_DX = [1, 0, -1, 0];
const SIDE_DY = [0, 1, 0, -1];
const CYAN = 0x5fd8ff;
const AMBER = 0xffb43c;
const RED = 0xff5a4f;


/** The tiles a selection covers: a rock's whole block, else the one tile. */
export function footprint(day: DayConfig, t: Tile): { x: number; y: number; w: number; h: number } {
  const r = (day.obstacles ?? []).find((o) => covers(o, t.x, t.y));
  return r ? { x: r.x, y: r.y, w: r.w ?? 1, h: r.h ?? 1 } : { x: t.x, y: t.y, w: 1, h: 1 };
}

export interface PreviewInfo {
  powerC: Uint8Array;
  powerT: Uint8Array;
  inputs: Map<number, PowerIn>;
  loaded: number[];
  leverPowered: number[];
  otherFed: number[];
  plateTrap: Record<number, number>;
  plateOver: number[];
}

export interface GuideInput {
  /** Show the strength numbers on wires. */
  strengths: boolean;
  time: number;
  /** One screen pixel in world units. */
  px: number;
  building: boolean;
  sel: Tile | null;
  c: Contraption;
  parts: PlacedPart[];
  preview: PreviewInfo | null;
  /** The active tool id, and the tile under the pointer (for placement guides). */
  tool: string;
  hover: Tile | null;
  rot: number;
  showPaths: boolean;
  /** Tonight's wave (its arrows on the lawn's edges), or null for none. */
  spawns?: SpawnSpec | null;
  /** One way in's path, tapped (its index, and how far through showing it, 0 to 1). */
  pathFor?: { i: number; k: number } | null;
  /** Something's being placed: every path shows, faintly. */
  placing?: boolean;
  /** The house is being placed. */
  housing?: boolean;
  /** A trap is placed but nothing powers it: point at the inlet, where the wire should start. */
  wireHint?: boolean;
  /** The first-night guide's target tile (where to place the next thing). */
  coachTile?: Tile | null;
  /** First-night close-up of the inlet's three trap slots. */
  inletLesson?: boolean;
  inletAge?: number;
  tutorial?: boolean;
  funnelRun?: Tile[] | null;
}

/** Where a group comes in: its side (0 north, 1 east, 2 south, 3 west), how many, its edge tile, and its arrow (world px). */
export interface Gate {
  side: number;
  n: number;
  tile: Tile;
  /** The stretch of edge they come out of (along it, in tiles). */
  lo: number;
  hi: number;
  x: number;
  y: number;
}
/** Which way is into the lawn, from each side. */
const INWARD = [[0, 1], [-1, 0], [0, -1], [1, 0]] as const;

export class GuideLayer {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly under: Phaser.GameObjects.Graphics;
  /** What powers what. */
  private readonly glow: Phaser.GameObjects.Graphics;
  private readonly labels: Phaser.GameObjects.Text[] = [];
  private used = 0;
  private readonly links: LinkLayer;
  private readonly bulbs: Phaser.GameObjects.Image[];
  private paths: { key: string; lines: { x: number; y: number }[][] } | null = null;
  /** Where tonight's zombies come in (for the spawns they were worked out from), and the paths from each. */
  private gates: { of: SpawnSpec; list: Gate[] } | null = null;
  private gatePaths: { key: string; lines: { x: number; y: number }[][] } | null = null;
  /** How much the paths show while placing (eases in and out). */
  private placingA = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly day: DayConfig,
  ) {
    this.under = scene.add.graphics().setDepth(DEPTH.wires + 6_000);
    this.g = scene.add.graphics().setDepth(DEPTH.ghost + 10);
    this.glow = scene.add.graphics().setDepth(DEPTH.wires + 5_900);
    this.links = new LinkLayer(day);
    const key = 'inlet-round-bulb';
    if (!scene.textures.exists(key)) {
      const tex = scene.textures.createCanvas(key, 64, 64)!;
      const ctx = tex.getContext();
      ctx.beginPath(); ctx.arc(32, 32, 28, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff'; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = '#0d1116'; ctx.stroke(); tex.refresh();
    }
    this.bulbs = Array.from({ length: inletMax(day) }, () => scene.add.image(0, 0, key).setDepth(DEPTH.ghost + 11).setVisible(false));
  }

  draw(o: GuideInput): void {
    this.g.clear();
    this.under.clear();
    this.glow.clear();
    for (const bulb of this.bulbs) bulb.setVisible(false);
    this.used = 0;
    if (o.building && !o.housing) this.links.draw(this.glow, o.c, o.sel ?? (o.tool === 'select' ? o.hover : null), o.time);
    if (o.showPaths) this.drawPaths(o);
    if (o.building && o.spawns) this.drawGates(o, o.spawns);
    if (o.building && o.coachTile) this.drawCoachTile(o.coachTile, o.time);
    if (o.funnelRun?.length && o.coachTile) {
      for (const tile of o.funnelRun) {
        if (o.c.walls.some(w => w.x === tile.x && w.y === tile.y)) continue;
        const p = tileOrigin(tile.x, tile.y);
        this.g.lineStyle(2, AMBER, .7).strokeRoundedRect(p.x + 5, p.y + 5, TILE - 10, TILE - 10, 5);
      }
      const start = tileToWorld(o.coachTile.x, o.coachTile.y);
      const last = o.funnelRun[o.funnelRun.length - 1]!;
      const end = tileToWorld(last.x, last.y);
      const dx = Math.sign(end.x - start.x), dy = Math.sign(end.y - start.y);
      this.g.lineStyle(3, AMBER, .8).lineBetween(start.x, start.y, end.x, end.y)
        .lineBetween(end.x, end.y, end.x - dx * 14 - dy * 10, end.y - dy * 14 + dx * 10)
        .lineBetween(end.x, end.y, end.x - dx * 14 + dy * 10, end.y - dy * 14 - dx * 10);
    }
    if (o.building && o.preview) {
      if (o.wireHint) this.drawWireHint();
      this.drawInletSlots(o);
      if (o.strengths && o.tool === 'wire') this.drawAllStrengths(o);
      const sel = o.sel;
      const selPart = sel ? o.parts.find((p) => p.x === sel.x && p.y === sel.y) : undefined;
      if (selPart) {
        this.drawPartGuide(selPart.type, selPart.x, selPart.y, selPart.rot, o.time);
        if (o.strengths) this.drawTrace(o, selPart);
      } else if (sel && o.c.wires.some((w) => w.x === sel.x && w.y === sel.y)) {
        this.drawTraceFrom(o, key(sel.x, sel.y));
      }
      // Placing a part: show what it will do at the tile under the pointer.
      if (o.tool.startsWith('part:') && o.hover) {
        const type = o.tool.slice(5);
        const rot = hasPartDef(type) && partDef(type).rotatable ? o.rot : 0;
        if (reaches(type)) {
          const w = tileToWorld(o.hover.x, o.hover.y);
          const colour = reachColour(o.parts.filter((p) => reaches(p.type)).length);
          drawReach(this.under, { type, x: w.x, y: w.y, rot, colour, k: 1, time: o.time, id: 0 });
        }
        this.drawPartGuide(type, o.hover.x, o.hover.y, rot, o.time);
      }
    }
    for (let i = this.used; i < this.labels.length; i++) this.labels[i]?.setVisible(false);
  }

  // ---- direction arrows ----------------------------------------------------------

  /** Which way a part acts, as a side (0 E, 1 S, 2 W, 3 N, before turning), or null if it doesn't point anywhere. */
  private facing(type: string): number | null {
    if (!hasPartDef(type)) return null;
    const def = partDef(type);
    if (type === 'piston' || type === 'flame_vent') return 0;
    return def.pins?.out[0] ?? null;
  }

  /**
   * A white arrow off the side the part acts toward, sliding out that way and
   * back again in a loop (ease in and out), so you read which way it goes.
   */
  private drawPartGuide(type: string, x: number, y: number, rot: number, time: number): void {
    const side = this.facing(type);
    if (side === null) return;
    const d = (side + rot) % 4;
    const dx = SIDE_DX[d] as number;
    const dy = SIDE_DY[d] as number;
    const c = tileToWorld(x, y);
    // 0..1..0: out along the facing, then back.
    const swing = 0.5 - 0.5 * Math.cos(time * 4.4);
    const base = TILE * 0.5 + swing * TILE * 0.3;
    const len = TILE * 0.42;
    const x1 = c.x + dx * base;
    const y1 = c.y + dy * base;
    const x2 = c.x + dx * (base + len);
    const y2 = c.y + dy * (base + len);
    this.arrow(x1, y1, x2, y2, 0xffffff, 0.95);
  }

  private arrow(x1: number, y1: number, x2: number, y2: number, col: number, a: number): void {
    const g = this.g;
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    const h = 15;
    const shaftEnd = { x: x2 - ux * (h - 2), y: y2 - uy * (h - 2) };
    const head = (grow: number, col2: number, a2: number) =>
      g.fillStyle(col2, a2).fillTriangle(
        x2 + ux * grow,
        y2 + uy * grow,
        x2 - ux * (h + grow) - uy * (h * 0.72 + grow),
        y2 - uy * (h + grow) + ux * (h * 0.72 + grow),
        x2 - ux * (h + grow) + uy * (h * 0.72 + grow),
        y2 - uy * (h + grow) - ux * (h * 0.72 + grow),
      );
    // dark outline first, so it reads on grass, wire and parts alike
    g.lineStyle(9, 0x0d1116, 0.45).lineBetween(x1, y1, shaftEnd.x, shaftEnd.y);
    head(2.5, 0x0d1116, 0.45);
    g.lineStyle(5, col, a).lineBetween(x1, y1, shaftEnd.x, shaftEnd.y);
    head(0, col, a);
  }

  // ---- power trace and strength numbers ---------------------------------------------

  private drawTrace(o: GuideInput, part: PlacedPart): void {
    const pv = o.preview;
    if (!pv) return;
    const def = hasPartDef(part.type) ? partDef(part.type) : null;
    const sides = def?.pins ? def.pins.in.map((s) => (s + part.rot) % 4) : [0, 1, 2, 3];
    let best = -1;
    let bestS = 0;
    for (const d of sides) {
      const nx = part.x + (SIDE_DX[d] as number);
      const ny = part.y + (SIDE_DY[d] as number);
      if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
      const s = Math.max(pv.powerC[key(nx, ny)] ?? 0, pv.powerT[key(nx, ny)] ?? 0);
      if (s > bestS) {
        bestS = s;
        best = key(nx, ny);
      }
    }
    if (best >= 0) this.drawTraceFrom(o, best, part);
  }

  /** Walks from a wire tile up the strength gradient to its source, drawing the route and numbers. */
  private drawTraceFrom(o: GuideInput, start: number, end?: PlacedPart): void {
    const pv = o.preview;
    if (!pv) return;
    const s = (k: number) => Math.max(pv.powerC[k] ?? 0, pv.powerT[k] ?? 0);
    if (s(start) <= 0) return;
    const wires = new Set(o.c.wires.map((w) => key(w.x, w.y)));
    const route: number[] = [start];
    let k = start;
    for (let i = 0; i < 40; i++) {
      const x = k % GRID;
      const y = (k - x) / GRID;
      let next = -1;
      for (let d = 0; d < 4; d++) {
        const nx = x + (SIDE_DX[d] as number);
        const ny = y + (SIDE_DY[d] as number);
        if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
        const n = key(nx, ny);
        if (wires.has(n) && s(n) === s(k) + 1) next = n;
      }
      if (next < 0) break;
      route.push(next);
      k = next;
    }
    // Glow along the route, from the source end to the part.
    const pts = route.map((q) => tileToWorld(q % GRID, Math.floor(q / GRID)));
    if (end) pts.unshift(tileToWorld(end.x, end.y));
    const flow = (o.time * 2) % 1;
    this.under.lineStyle(14, 0xfff2b0, 0.18).strokePoints(pts);
    this.under.lineStyle(4, 0xfff2b0, 0.55).strokePoints(pts);
    // A bead running from the source to the part shows which way the power flows.
    const n = pts.length - 1;
    if (n >= 1) {
      const f = (1 - flow) * n;
      const i = Math.min(n - 1, Math.floor(f));
      const a = pts[i] as { x: number; y: number };
      const b = pts[i + 1] as { x: number; y: number };
      const t = f - i;
      this.under.fillStyle(0xffffff, 0.9).fillCircle(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 6);
    }
    if (o.strengths) for (const q of route) this.strengthLabel(q % GRID, Math.floor(q / GRID), s(q));
  }

  private drawAllStrengths(o: GuideInput): void {
    const pv = o.preview;
    if (!pv) return;
    for (const w of o.c.wires) {
      const v = Math.max(pv.powerC[key(w.x, w.y)] ?? 0, pv.powerT[key(w.x, w.y)] ?? 0);
      if (v > 0) this.strengthLabel(w.x, w.y, v);
    }
  }

  /** The number on a wire tile, coloured from dim (weak) to bright (full power). */
  private strengthLabel(x: number, y: number, v: number): void {
    const m = Math.min(1, powerMul(v));
    const col = m >= 0.85 ? 0xfff2b0 : m >= 0.5 ? 0xffc46b : 0xff8a5c;
    const c = tileToWorld(x, y);
    this.labelAt(c.x, c.y, String(v), col, 17);
  }

  // ---- inlet slots and hint badges ------------------------------------------------

  private drawInletSlots(o: GuideInput): void {
    const pv = o.preview;
    if (!pv) return;
    const g = this.g;
    const loaded = pv.loaded;
    const ic = tileToWorld(this.day.inlet.x, this.day.inlet.y);
    // Three bulbs on the inlet itself, along its bottom edge: lit = a slot in use.
    const r = o.inletLesson ? 7 : 5;
    const gap = 5;
    const slots = inletMax(this.day);
    const span = slots * 2 * r + (slots - 1) * gap;
    const left = ic.x - span / 2 + r;
    const by0 = ic.y + TILE * 0.3;
    g.fillStyle(0x0d1116, 0.9).fillRoundedRect(ic.x - span / 2 - 4, by0 - r - 3, span + 8, 2 * r + 6, r + 3);
    const count = o.parts.filter(p => hasPartDef(p.type) && partDef(p.type).kind === 'action').length;
    const age = o.inletAge;
    if (age !== undefined && age < 700) {
      const glow = Math.sin(Math.PI * Math.max(0, age) / 700);
      for (const tile of [...o.c.wires, ...o.c.parts, this.day.inlet]) {
        const at = tileOrigin(tile.x, tile.y);
        this.glow.fillStyle(CYAN, .35 * glow).fillRoundedRect(at.x - 5, at.y - 5, TILE + 10, TILE + 10, 14);
        this.glow.lineStyle(4, CYAN, .9 * glow).strokeRoundedRect(at.x - 3, at.y - 3, TILE + 6, TILE + 6, 12);
      }
    }
    for (let i = 0; i < slots; i++) {
      const lit = i < loaded.length;
      const newest = lit && age !== undefined && count <= slots && i === loaded.length - 1;
      const reveal = newest ? Math.max(0, Math.min(1, (age! - 900) / 300)) * (.65 + .35 * Math.sin(age! / 150) ** 2) : lit ? 1 : 0;
      const bx0 = left + i * (2 * r + gap);
      this.bulbs[i]?.setPosition(bx0, by0).setDisplaySize(r * 2 * 64 / 56, r * 2 * 64 / 56).setTint(reveal > 0 ? CYAN : 0x3a4250).setAlpha(reveal > 0 ? .35 + reveal * .65 : 1).setVisible(true);
      if (reveal > 0) {
        g.fillStyle(CYAN, .35 * reveal).fillEllipse(bx0, by0, (r + 5) * 2, (r + 5) * 2, 96);
        g.fillStyle(0xffffff, .6 * reveal).fillEllipse(bx0 - 1.5, by0 - 1.5, 3.6, 3.6, 64);
      }
      if (o.inletLesson) {
        const trap = o.parts.find(p => p.id === loaded[i]);
        if (trap) this.drawInletLink(trap, i, bx0, by0, CYAN);
      }
    }
    if (o.inletLesson && loaded.length === slots) {
      const rejected = o.parts.find(p => hasPartDef(p.type) && partDef(p.type).kind === 'action' && !loaded.includes(p.id));
      if (rejected) {
        const pulse = .5 + .5 * Math.sin(o.time * 7);
        for (const tile of [this.day.inlet, rejected]) {
          const at = tileOrigin(tile.x, tile.y);
          this.glow.fillStyle(RED, .12 + pulse * .22).fillRoundedRect(at.x - 8, at.y - 8, TILE + 16, TILE + 16, 16);
          this.glow.lineStyle(3, RED, .3 + pulse * .6).strokeRoundedRect(at.x - 3, at.y - 3, TILE + 6, TILE + 6, 12);
        }
      }
    }
    const loadedSet = new Set(loaded);
    for (const p of o.parts) {
      if (!hasPartDef(p.type)) continue;
      const def = partDef(p.type);
      if (def.kind !== 'action') continue;
      const got = pv.inputs.get(p.id) ?? { c: 0, t: 0 };
      const s = Math.max(got.c, got.t);
      const c = tileToWorld(p.x, p.y);
      const bx = c.x + TILE * 0.36;
      const by = c.y - TILE * 0.36;
      const slot = loaded.indexOf(p.id);
      if (slot >= 0) {
        if (o.tutorial) continue;
        // Plugged into the inlet: a numbered cyan badge (which of its 3 slots).
        g.fillStyle(0x0d1116, 0.9).fillCircle(bx, by, 11);
        g.fillStyle(CYAN, 1).fillCircle(bx, by, 8.5);
        this.labelAt(bx, by, String(slot + 1), 0x0d1116, 13, false);
      } else if (pv.leverPowered.includes(p.id) || pv.otherFed.includes(p.id)) {
        // fed by a lever or a sensor: no inlet slot needed, no badge
      } else if (pv.plateOver.includes(p.id) || (s >= def.needs && !loadedSet.has(p.id))) {
        // Reachable, but the inlet has no slot left (or its plate runs another trap): a red unplugged badge.
        g.fillStyle(0x0d1116, 0.9).fillCircle(bx, by, 11);
        g.fillStyle(RED, 1).fillCircle(bx, by, 8.5);
        g.lineStyle(2.6, 0xffffff, 1).lineBetween(bx - 4, by - 4, bx + 4, by + 4).lineBetween(bx + 4, by - 4, bx - 4, by + 4);
      } else if (s < def.needs) {
        // Won't work: an amber "!" (the card says why).
        const bob = Math.sin(o.time * 4 + p.id) * 1.5;
        g.fillStyle(0x0d1116, 0.9).fillCircle(bx, by + bob, 11);
        g.fillStyle(AMBER, 1).fillCircle(bx, by + bob, 8.5);
        g.fillStyle(0x2a1d05, 1).fillRoundedRect(bx - 1.6, by + bob - 5.5, 3.2, 7, 1.2).fillCircle(bx, by + bob + 4.2, 1.7);
      }
    }
  }

  /** Thin rounded brackets below the traps, drawn behind all part sprites. */
  private drawInletLink(trap: Tile, slot: number, bx: number, by: number, colour: number): void {
    const from = tileToWorld(trap.x, trap.y);
    const inlet = tileToWorld(this.day.inlet.x, this.day.inlet.y);
    const lane = from.y + TILE * (.8 + slot * .16);
    const right = inlet.x + TILE * (.7 + slot * .16);
    const points = [{ x: from.x, y: from.y + TILE * .46 }, { x: from.x, y: lane }, { x: right, y: lane }, { x: right, y: by }, { x: bx, y: by }];
    const path = new Phaser.Curves.Path(points[0]!.x, points[0]!.y);
    for (let i = 1; i < points.length - 1; i++) {
      const prev = points[i - 1]!, p = points[i]!, next = points[i + 1]!;
      const d0 = Math.hypot(prev.x - p.x, prev.y - p.y), d1 = Math.hypot(next.x - p.x, next.y - p.y);
      const r = Math.min(12, d0 / 2, d1 / 2);
      path.lineTo(p.x + (prev.x - p.x) * r / d0, p.y + (prev.y - p.y) * r / d0);
      path.quadraticBezierTo(p.x + (next.x - p.x) * r / d1, p.y + (next.y - p.y) * r / d1, p.x, p.y);
    }
    path.lineTo(bx, by);
    this.glow.lineStyle(6, colour, .14); path.draw(this.glow, 96);
    this.glow.lineStyle(1.7, colour, .95); path.draw(this.glow, 96);
  }

  /** A static badge when no trap is wired to the inlet. */
  private drawWireHint(): void {
    const c = tileToWorld(this.day.inlet.x, this.day.inlet.y);
    const g = this.g;
    const bx = c.x + TILE * 0.38;
    const by = c.y - TILE * 0.38;
    const r = 14;
    g.fillStyle(0x0d1116, 0.9).fillCircle(bx, by, r + 2.5);
    g.fillStyle(0xe8574a, 1).fillCircle(bx, by, r);
    g.fillStyle(0xffffff, 1).fillRoundedRect(bx - 2.3, by - 8.5, 4.6, 10.5, 1.8).fillCircle(bx, by + 6.2, 2.6);
  }

  /** The guide's target tile: a gold square that pulses. */
  private drawCoachTile(t: Tile, time: number): void {
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    const o = tileToWorld(t.x, t.y);
    this.under.fillStyle(0xf2c14e, 0.16 + 0.2 * pulse).fillRoundedRect(o.x - TILE / 2 + 4, o.y - TILE / 2 + 4, TILE - 8, TILE - 8, 8);
    this.under.lineStyle(4, 0xf2c14e, 0.6 + 0.4 * pulse).strokeRoundedRect(o.x - TILE / 2 + 4, o.y - TILE / 2 + 4, TILE - 8, TILE - 8, 8);
  }

  // ---- sandbox: zombie routes ----------------------------------------------------------

  private drawPaths(o: GuideInput): void {
    if (!o.c.house) return;
    const solids = o.c.parts.filter((p) => hasPartDef(p.type) && partDef(p.type).solid).map((p) => `${p.x},${p.y}`);
    const sig = `${o.c.house.x},${o.c.house.y}|${o.c.walls.map((w) => `${w.x},${w.y}`).join(';')}|${rockTiles(this.day).join(',')}|${solids.join(';')}`;
    if (!this.paths || this.paths.key !== sig) this.paths = { key: sig, lines: this.routes(o.c) };
    const dash = (o.time * 40) % 24;
    for (const line of this.paths.lines) {
      for (let i = 0; i < line.length - 1; i++) {
        const a = line[i] as { x: number; y: number };
        const b = line[i + 1] as { x: number; y: number };
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        for (let d = -dash; d < len; d += 24) {
          const t0 = Math.max(0, d) / len;
          const t1 = Math.min(len, d + 12) / len;
          if (t1 <= t0) continue;
          this.under
            .lineStyle(3, 0xff6a55, 0.55)
            .lineBetween(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0, a.x + (b.x - a.x) * t1, a.y + (b.y - a.y) * t1);
        }
      }
    }
  }

  // ---- where they come in: arrows on the edges, and the way they'll walk ------------------

  /** The ways in tonight: each stretch of edge a group comes out of (groups close together are one). */
  gatesFor(spawns: SpawnSpec): Gate[] {
    if (this.gates?.of === spawns) return this.gates.list;
    const along = (e: { x: number; y: number }) => (e.y === 0 || e.y === GRID - 1 ? e.x : e.y);
    const sideOf = (e: { x: number; y: number }) => (e.y === 0 ? 0 : e.x === GRID - 1 ? 1 : e.y === GRID - 1 ? 2 : 3);
    const list: (Gate & { sum: number })[] = [];
    const entries = buildSchedule(spawns).map((e) => ({ side: sideOf(e), at: along(e) })).sort((a, b) => a.side - b.side || a.at - b.at);
    for (const e of entries) {
      const g = list[list.length - 1];
      if (g && g.side === e.side && e.at - g.hi <= 3) {
        g.hi = e.at;
        g.n++;
        g.sum += e.at;
      } else list.push({ side: e.side, n: 1, lo: e.at, hi: e.at, sum: e.at, tile: { x: 0, y: 0 }, x: 0, y: 0 });
    }
    const last = GRID - 1;
    for (const g of list) {
      const a = Math.round(g.sum / g.n);
      g.tile = g.side === 0 ? { x: a, y: 0 } : g.side === 1 ? { x: last, y: a } : g.side === 2 ? { x: a, y: last } : { x: 0, y: a };
      const w = tileToWorld(g.tile.x, g.tile.y);
      const [dx, dy] = INWARD[g.side] as [number, number];
      g.x = w.x - dx * TILE * 0.95;
      g.y = w.y - dy * TILE * 0.95;
    }
    this.gates = { of: spawns, list };
    return list;
  }

  /** The way in whose arrow is at this point (world px), if any. */
  gateAt(spawns: SpawnSpec, x: number, y: number): number {
    return this.gatesFor(spawns).findIndex((g) => this.gateArrows(g).some((p) => Math.hypot(p.x - x, p.y - y) < TILE * 0.6));
  }

  private drawGates(o: GuideInput, spawns: SpawnSpec): void {
    const gates = this.gatesFor(spawns);
    this.placingA += ((o.placing ? 1 : 0) - this.placingA) * 0.12;
    const tapped = o.pathFor && o.pathFor.k < 1 ? o.pathFor : null;
    if ((this.placingA > 0.02 || tapped) && o.c.house) {
      const sig = `${this.blockSig(o.c)}|${gates.length}`;
      if (!this.gatePaths || this.gatePaths.key !== sig) this.gatePaths = { key: sig, lines: this.routes(o.c, gates.map((g) => g.tile)) };
      const lines = this.gatePaths.lines;
      lines.forEach((line, i) => {
        // (a tapped one shows strongly, fading out at the end (i -1: all of them, just after a part's put down); while placing, all of them faintly)
        const tap = tapped && (tapped.i === i || tapped.i < 0) ? Math.min(1, (1 - tapped.k) * 4) * (tapped.i < 0 ? 0.8 : 1) : 0;
        const a = Math.max(tap, this.placingA * 0.6);
        if (a > 0.02) this.dashes(line, o.time, 0xff3b30, a, tap > 0 ? 5 : 4);
      });
    }
    const slide = Math.sin(o.time * 5) * 5;
    const pulse = 0.75 + Math.sin(o.time * 4) * 0.25;
    const RED = 0xff2a1f;
    gates.forEach((g, i) => {
      const [dx, dy] = INWARD[g.side] as [number, number];
      // the edge tiles they come out of glow red: strongest at the edge, a smooth fade in to the tile's middle,
      // and a fade at both ends of the stretch
      const along = g.side === 0 || g.side === 2;
      const tiles = this.gateTiles(g);
      const first = tileToWorld(tiles[0]!.x, tiles[0]!.y);
      const last = tileToWorld(tiles[tiles.length - 1]!.x, tiles[tiles.length - 1]!.y);
      const a = 0.55 * pulse;
      const depth = TILE * 0.6;
      const span = [-0.5, 0, 1, 1.5] as const; // (fade in over half a tile, full along the stretch, fade out)
      for (let k = 0; k < 3; k++) {
        const u0 = span[k]!;
        const u1 = span[k + 1]!;
        const a0 = k === 0 ? 0 : a;
        const a1 = k === 2 ? 0 : a;
        // (u: 0 at the first tile's outer side, 1 at the last's)
        const lo = along ? first.x - TILE / 2 + (last.x - first.x + TILE) * u0 : first.y - TILE / 2 + (last.y - first.y + TILE) * u0;
        const hi = along ? first.x - TILE / 2 + (last.x - first.x + TILE) * u1 : first.y - TILE / 2 + (last.y - first.y + TILE) * u1;
        const edge = along ? first.y - (dy * TILE) / 2 : first.x - (dx * TILE) / 2;
        const inner = edge + (along ? dy : dx) * depth;
        if (along) {
          const [y0, y1] = edge < inner ? [edge, inner] : [inner, edge];
          const top = edge < inner; // (the edge is the top side)
          this.under.fillGradientStyle(RED, RED, RED, RED, top ? a0 : 0, top ? a1 : 0, top ? 0 : a0, top ? 0 : a1).fillRect(lo, y0, hi - lo, y1 - y0);
        } else {
          const [x0, x1] = edge < inner ? [edge, inner] : [inner, edge];
          const left = edge < inner;
          this.under.fillGradientStyle(RED, RED, RED, RED, left ? a0 : 0, left ? 0 : a0, left ? a1 : 0, left ? 0 : a1).fillRect(x0, lo, x1 - x0, hi - lo);
        }
      }
      // a red arrow pointing in on every one of those tiles
      const lit = tapped?.i === i || tapped?.i === -1;
      for (const p of this.gateArrows(g)) {
        const x = p.x + dx * slide;
        const y = p.y + dy * slide;
        const sz = 14;
        const tip = { x: x + dx * sz, y: y + dy * sz };
        const l = { x: x - dx * sz * 0.6 - dy * sz, y: y - dy * sz * 0.6 + dx * sz };
        const r = { x: x - dx * sz * 0.6 + dy * sz, y: y - dy * sz * 0.6 - dx * sz };
        this.g.fillStyle(0x0d1116, 1).fillTriangle(tip.x + dx * 4, tip.y + dy * 4, l.x - dy * 4 - dx * 3, l.y + dx * 4 - dy * 3, r.x + dy * 4 - dx * 3, r.y - dx * 4 - dy * 3);
        this.g.fillStyle(lit ? 0xff7a6a : 0xff3b30, 1).fillTriangle(tip.x, tip.y, l.x, l.y, r.x, r.y);
      }
    });
  }

  /** The edge tiles a way in covers. */
  private gateTiles(g: Gate): Tile[] {
    const out: Tile[] = [];
    for (let t = g.lo; t <= g.hi; t++) out.push(g.side === 0 || g.side === 2 ? { x: t, y: g.tile.y } : { x: g.tile.x, y: t });
    return out;
  }

  /** Where its arrows sit (world px): one off each of its tiles, just outside the lawn. */
  private gateArrows(g: Gate): { x: number; y: number }[] {
    const [dx, dy] = INWARD[g.side] as [number, number];
    return this.gateTiles(g).map((t) => {
      const w = tileToWorld(t.x, t.y);
      return { x: w.x - dx * TILE * 0.95, y: w.y - dy * TILE * 0.95 };
    });
  }

  /** What zombies walk round (for knowing when the paths need working out again). */
  private blockSig(c: Contraption): string {
    const solids = c.parts.filter((p) => hasPartDef(p.type) && partDef(p.type).solid).map((p) => `${p.x},${p.y}`);
    return `${c.house?.x},${c.house?.y}|${c.walls.map((w) => `${w.x},${w.y}`).join(';')}|${solids.join(';')}`;
  }

  /** A path as marching dashes. */
  private dashes(line: readonly { x: number; y: number }[], time: number, col: number, a: number, w: number): void {
    const dash = (time * 40) % 24;
    for (let i = 0; i < line.length - 1; i++) {
      const p = line[i] as { x: number; y: number };
      const q = line[i + 1] as { x: number; y: number };
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      for (let d = -dash; d < len; d += 24) {
        const t0 = Math.max(0, d) / len;
        const t1 = Math.min(len, d + 12) / len;
        if (t1 > t0) this.under.lineStyle(w, col, a).lineBetween(p.x + (q.x - p.x) * t0, p.y + (q.y - p.y) * t0, p.x + (q.x - p.x) * t1, p.y + (q.y - p.y) * t1);
      }
    }
  }

  private routes(c: Contraption, from?: readonly Tile[]): { x: number; y: number }[][] {
    const house = c.house;
    if (!house) return [];
    const blocked = new Int16Array(GRID * GRID);
    for (const w of c.walls) blocked[key(w.x, w.y)] = 1;
    for (const k of rockTiles(this.day)) blocked[k] = ROCK_HP;
    for (const p of c.parts) if (hasPartDef(p.type) && partDef(p.type).solid) blocked[key(p.x, p.y)] = ROCK_HP;
    for (const f of this.day.fixtures ?? []) if (f.broken || (hasPartDef(f.type) && partDef(f.type).solid)) blocked[key(f.x, f.y)] = ROCK_HP;
    const field = new Int32Array(GRID * GRID);
    computeField(blocked, house.x, house.y, field);
    const starts: Tile[] = from ? [...from] : [];
    if (!from) for (let i = 1; i < GRID - 1; i += 3) starts.push({ x: i, y: 0 }, { x: i, y: GRID - 1 }, { x: 0, y: i }, { x: GRID - 1, y: i });
    const lines: { x: number; y: number }[][] = [];
    // (walled off: the way they'll beat through, the cheapest walls to break, as the sim works it out)
    let bash: Int32Array | null = null;
    const bashFrom = (s: Tile) => {
      if (!bash) {
        bash = new Int32Array(GRID * GRID);
        const wall = new Map(c.walls.map((w) => [key(w.x, w.y), w.material === 'stone' ? 300 : 120]));
        computeBashField((k) => (wall.has(k) ? 20 + Math.floor((wall.get(k) as number) / 5) : (blocked[k] ?? 0) > 0 ? -1 : 0), house.x, house.y, bash);
      }
      const f = bash;
      const pts = [tileToWorld(s.x, s.y)];
      let x = s.x;
      let y = s.y;
      for (let i = 0; i < 80 && !(x === house.x && y === house.y); i++) {
        let best: [number, number] | null = null;
        let bd = f[key(x, y)] ?? FIELD_INF;
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
          const d = f[key(nx, ny)] ?? FIELD_INF;
          if (d < bd) [bd, best] = [d, [nx, ny]];
        }
        if (!best) break;
        [x, y] = best;
        pts.push(tileToWorld(x, y));
      }
      return pts;
    };
    for (const s of starts) {
      if ((field[key(s.x, s.y)] ?? FIELD_INF) >= FIELD_INF || blocked[key(s.x, s.y)]) {
        if (from) lines.push(bashFrom(s));
        continue;
      }
      const pts = [tileToWorld(s.x, s.y)];
      let x = s.x;
      let y = s.y;
      for (let i = 0; i < 60 && !(x === house.x && y === house.y); i++) {
        const n = nextTile(field, blocked, x, y);
        if (!n) break;
        [x, y] = n;
        pts.push(tileToWorld(x, y));
      }
      lines.push(pts);
    }
    return lines;
  }

  // ---- text ------------------------------------------------------------------------


  private labelAt(x: number, y: number, text: string, col: number, size = 12, outline = true): void {
    let t = this.labels[this.used];
    if (!t) {
      t = this.scene.add
        .text(0, 0, '', { fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif', fontStyle: '900', color: '#ffffff' })
        .setOrigin(0.5)
        .setResolution(3)
        .setDepth(DEPTH.ghost + 11);
      this.labels.push(t);
    }
    this.used++;
    t.setText(text)
      .setFontSize(size)
      .setColor(`#${col.toString(16).padStart(6, '0')}`)
      .setStroke('#0d1116', outline ? 4 : 0)
      .setPosition(x, y)
      .setVisible(true);
  }

  destroy(): void {
    for (const bulb of this.bulbs) bulb.destroy();
    this.g.destroy();
    this.under.destroy();
    for (const t of this.labels) t.destroy();
  }
}
