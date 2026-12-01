// Build tools. Each turns router gestures (tap / drag on tiles) into store edits
// through the shared build rules, and describes its ghost preview.
//
//   select       the default (no hotbar slot): tap a tile to select it (rotate with R)
//                Placing tools also select a placed part when you tap it (auto-select).
//                Select, house and part tools: press on a placed part or the house
//                and drag to move it.
//   Tapping off the lawn puts any tool away (back to select).
//   house        tap to place or move the house
//   part:<type>  tap to place a part at the current rotation
//   wire         tap one tile, or drag an L-shaped path (one undo step)
//   wall:<mat>   tap, or drag a straight-ish line of walls (one undo step)
//   erase        tap or drag over things to remove them (refunds)

import { extendPath, lPath } from '@shared/build/path';
import {
  WALL_COST,
  checkHouse,
  checkPart,
  checkMovePart,
  checkWall,
  eraseAt,
  movePart,
  occupantAt,
  placeHouse,
  placePart,
  placeWall,
  placeWires,
} from '@shared/build/rules';
import { GRID, type Tile, key, worldToTile } from '@shared/grid';
import { hasPartDef, partDef } from '@shared/sim';
import type { Contraption, Rot, WallMaterial } from '@shared/types/build';
import type { DayConfig } from '@shared/types/day';
import { TEX } from '../core/assets';
import type { PointerInfo, ToolHandler } from '../core/input';
import type { BuildStore } from '../core/store';
import { maskOf, wallSprite, wireSprite } from '../render/autotile';
import type { Ghost, GhostTile } from '../render/ghost';
import { partView } from '../views/registry';
import { sfx } from '../core/audio';

export interface BuildTool extends ToolHandler {
  readonly id: string;
  /** Preview for the tile under the pointer (and any drag in progress). */
  ghost(hover: Tile | null): Ghost | null;
}

export interface ToolEnv {
  day: DayConfig;
  store: BuildStore;
  rot(): Rot;
  select(t: Tile | null): void;
  toast(text: string): void;
  /** Put the active tool away (back to tap-to-select). */
  putAway(): void;
  /** After Fight: picking the house's tile, so taps do nothing else. */
  pickingHouse?(): boolean;
  /** The house can't be moved or taken away (it was placed for them). */
  houseStays?(): boolean;
  /** The first-night guide's square for the item in hand (wire, then the trap): it can only go there. */
  guideTile?(): Tile | null;
}

const OFF_GUIDE = 'Put it on the glowing square';
/** The guide is holding this item to one square and `t` isn't it. */
function offGuide(env: ToolEnv, t: Tile): boolean {
  const g = env.guideTile?.();
  return !!g && (g.x !== t.x || g.y !== t.y);
}

export function createTool(id: string, env: ToolEnv): BuildTool {
  const tool = makeTool(id, env);
  // Tapping off the lawn always puts the tool away.
  const tap = tool.onTap;
  return {
    ...tool,
    onTap: (p) => {
      if (!p.tile) {
        if (id === 'house' && env.pickingHouse?.()) return refuse(env, 'Pick an open tile on the lawn for your house');
        return id === 'select' ? env.select(null) : env.putAway();
      }
      tap?.(p);
    },
  };
}

function refuse(env: ToolEnv, why: string): void {
  env.toast(why);
  sfx.play('error');
}

function makeTool(id: string, env: ToolEnv): BuildTool {
  if (id === 'house' && env.pickingHouse?.()) return pickHouseTool(env);
  if (id === 'house') return withMove(env, houseTool(env));
  if (id === 'wire') return wireTool(env);
  if (id === 'erase') return eraseTool(env);
  if (id.startsWith('wall:')) return wallTool(env, id.slice(5) as WallMaterial);
  if (id.startsWith('part:')) return withMove(env, partTool(env, id.slice(5)));
  return withMove(env, selectTool(env));
}

/**
 * Drag-to-move: a press on a placed part (or the house) that turns into a drag
 * picks it up; it follows the finger as a ghost and drops on release (if the
 * tile is free). A drag that starts anywhere else does what the tool did before
 * (pans the camera).
 */
function withMove(env: ToolEnv, tool: BuildTool): BuildTool {
  type Held = { kind: 'part'; id: number; type: string; rot: number } | { kind: 'house' };
  let held: Held | null = null;
  let at: Tile | null = null;
  let from: Tile | null = null;
  const grab = (t: Tile | null): Held | null => {
    if (!t) return null;
    const o = occupantAt(env.day, env.store.current, t.x, t.y);
    if (o.kind === 'part') return { kind: 'part', id: o.part.id, type: o.part.type, rot: o.part.rot };
    if (o.kind === 'house' && !env.houseStays?.()) return { kind: 'house' };
    return null;
  };
  const valid = (h: Held, t: Tile) =>
    h.kind === 'part' ? !checkMovePart(env.day, env.store.current, h.id, t.x, t.y) : !checkHouse(env.day, env.store.current, t.x, t.y);
  return {
    ...tool,
    capturesDragAt: (p) => grab(p.tile) !== null,
    onDragStart: (p) => {
      held = grab(p.tile);
      at = p.tile;
      from = p.tile;
    },
    onDragMove: (p) => {
      if (p.tile) at = p.tile;
    },
    onDragEnd: () => {
      const h = held;
      const t = at;
      held = null;
      at = null;
      if (!h || !t) return;
      const r =
        h.kind === 'part'
          ? env.store.apply((c) => movePart(env.day, c, h.id, t.x, t.y))
          : env.store.apply((c) => placeHouse(env.day, c, t.x, t.y));
      report(env, r);
      if (!r) env.select(t);
    },
    onCancel: () => {
      held = null;
      at = null;
    },
    ghost: (hover) => {
      if (!held || !at) return tool.ghost(hover);
      const ok = valid(held, at);
      const line = from ? { from, to: at } : undefined;
      if (held.kind === 'house') return { tiles: [{ ...at, tex: TEX.structures, frame: 'home', angle: 0, valid: ok }], line };
      const frame = partView(held.type).frame ?? held.type;
      const angle = hasPartDef(held.type) && partDef(held.type).rotatable ? held.rot * 90 : 0;
      return { tiles: [{ ...at, tex: TEX.parts, frame, angle, valid: ok }], line };
    },
  };
}

function report(env: ToolEnv, reason: string | null): void {
  if (!reason) return;
  env.toast(reason);
  sfx.play('error');
}

/**
 * Auto-select: a placing tool tapped on something already there with a card (a
 * placed part, a map machine, the power inlet, a rock or tree) puts the tool away
 * and opens that card instead of refusing to place there. Returns true if it did.
 */
function autoSelect(env: ToolEnv, t: Tile): boolean {
  const k = occupantAt(env.day, env.store.current, t.x, t.y).kind;
  if (k !== 'part' && k !== 'fixture' && k !== 'inlet' && k !== 'rock') return false;
  // Put the hotbar item away first (that clears any selection), then open this one's card.
  env.putAway();
  env.select(t);
  return true;
}

function selectTool(env: ToolEnv): BuildTool {
  return {
    id: 'select',
    capturesDrag: false,
    onTap: (p) => env.select(p.tile),
    ghost: () => null,
  };
}

function houseTool(env: ToolEnv): BuildTool {
  return {
    id: 'house',
    capturesDrag: false,
    onTap: (p) => {
      if (!p.tile || autoSelect(env, p.tile)) return;
      const reason = env.store.apply((c) => placeHouse(env.day, c, p.tile!.x, p.tile!.y));
      report(env, reason);
      // Placed: put the tool away, so the next tap selects instead of moving the house.
      if (!reason) env.putAway();
    },
    ghost: (t) =>
      t && {
        tiles: [
          { ...t, tex: TEX.structures, frame: 'home', angle: 0, valid: !checkHouse(env.day, env.store.current, t.x, t.y) },
        ],
      },
  };
}

/** Picking the house's tile after Fight: no selecting or dragging, a bad tile just says why. */
function pickHouseTool(env: ToolEnv): BuildTool {
  const house = houseTool(env);
  return {
    ...house,
    onTap: (p) => {
      if (!p.tile) return;
      const why = checkHouse(env.day, env.store.current, p.tile.x, p.tile.y);
      if (why) return refuse(env, why);
      env.store.apply((c) => placeHouse(env.day, c, p.tile!.x, p.tile!.y));
      env.putAway();
    },
  };
}

function partTool(env: ToolEnv, type: string): BuildTool {
  const frame = partView(type).frame ?? type;
  const angle = () => (hasPartDef(type) && partDef(type).rotatable ? env.rot() * 90 : 0);
  return {
    id: `part:${type}`,
    capturesDrag: false,
    onTap: (p) => {
      if (p.tile && offGuide(env, p.tile)) return refuse(env, OFF_GUIDE);
      if (!p.tile || autoSelect(env, p.tile)) return;
      // Used the last one: the next tap just puts the tool away.
      if ((env.store.inventory.parts[type] ?? 0) <= 0) return env.putAway();
      const cfg = hasPartDef(type) ? partDef(type).defaultConfig : undefined;
      report(env, env.store.apply((c) => placePart(env.day, c, type, p.tile!.x, p.tile!.y, env.rot(), cfg)));
      // That was the last one: put the tool away (no red "none left" preview).
      if ((env.store.inventory.parts[type] ?? 0) <= 0) env.putAway();
    },
    ghost: (t) =>
      t && {
        tiles: [
          { ...t, tex: TEX.parts, frame, angle: angle(), valid: !checkPart(env.day, env.store.current, type, t.x, t.y) },
        ],
      },
  };
}

/** Shared drag-path plumbing for wire / wall / erase. */
function pathTool(
  env: ToolEnv,
  id: string,
  opts: {
    /** How the drag extends: wires follow the finger, walls snap to one L from the start. */
    follow: boolean;
    commit(path: Tile[]): string | null;
    preview(path: Tile[], c: Contraption): GhostTile[];
    /** Nothing left to lay: a tap puts the tool away instead. */
    outOfStock?(): boolean;
  },
): BuildTool {
  let path: Tile[] | null = null;
  let start: Tile | null = null;
  const clamp = (t: Tile): Tile => ({ x: Math.max(0, Math.min(GRID - 1, t.x)), y: Math.max(0, Math.min(GRID - 1, t.y)) });
  const tileOf = (p: PointerInfo): Tile | null => p.tile;
  return {
    id,
    capturesDrag: true,
    onTap: (p) => {
      if (!p.tile) return;
      if (id === 'wire' && offGuide(env, p.tile)) return refuse(env, OFF_GUIDE);
      if (id !== 'erase' && autoSelect(env, p.tile)) return;
      if (opts.outOfStock?.()) return env.putAway();
      // The eraser tapped on an empty tile: put it away.
      if (id === 'erase' && occupantAt(env.day, env.store.current, p.tile.x, p.tile.y).kind === 'empty') return env.putAway();
      report(env, opts.commit([p.tile]));
      // Used up the last of it (wire, or wood/stone for walls): put the tool away.
      if (opts.outOfStock?.()) env.putAway();
    },
    onDragStart: (p) => {
      const t = tileOf(p);
      start = t;
      path = t ? [t] : null;
    },
    onDragMove: (p) => {
      // Off the lawn mid-drag: keep following along the nearest edge tile.
      const raw = p.tile ?? (start ? clamp(worldToTile(p.world.x, p.world.y)) : null);
      if (!raw) return;
      if (!start) {
        start = raw;
        path = [raw];
        return;
      }
      path = opts.follow ? extendPath(path ?? [start], raw) : lPath(start, raw);
    },
    onDragEnd: () => {
      if (path?.length) report(env, opts.commit(path));
      if (path?.length && opts.outOfStock?.()) env.putAway();
      path = null;
      start = null;
    },
    onCancel: () => {
      path = null;
      start = null;
    },
    ghost: (hover) => {
      const c = env.store.current;
      if (path) return { tiles: opts.preview(path, c) };
      return hover ? { tiles: opts.preview([hover], c) } : null;
    },
  };
}

function wireTool(env: ToolEnv): BuildTool {
  return pathTool(env, 'wire', {
    follow: true,
    outOfStock: () => env.store.inventory.materials.wire <= 0,
    commit: (path) => {
      // the guide wants one square of wire: only that square is laid (anything else is refused)
      const g = env.guideTile?.();
      if (g) {
        if (!path.some((t) => t.x === g.x && t.y === g.y)) return OFF_GUIDE;
        return env.store.apply((c) => placeWires(env.day, c, [g]));
      }
      return env.store.apply((c) => placeWires(env.day, c, path));
    },
    preview: (path, c) => {
      // Simulate the placement so the preview shows the real joined shapes and where Wire runs out.
      const r = placeWires(env.day, c, path);
      const after = r.ok ? r.c : c;
      const wires = new Set(after.wires.map((w) => key(w.x, w.y)));
      const links = new Set([
        key(env.day.inlet.x, env.day.inlet.y),
        ...after.parts.map((p) => key(p.x, p.y)),
        ...(env.day.fixtures ?? []).map((f) => key(f.x, f.y)),
      ]);
      const linked = (x: number, y: number) => wires.has(key(x, y)) || links.has(key(x, y));
      return path.map((t) => {
        const valid = wires.has(key(t.x, t.y));
        const { frame, turns } = wireSprite(maskOf(t.x, t.y, linked));
        return { ...t, tex: TEX.parts, frame: valid ? frame : null, angle: turns * 90, valid };
      });
    },
  });
}

function wallTool(env: ToolEnv, material: WallMaterial): BuildTool {
  const placeAll = (c: Contraption, path: Tile[]): { c: Contraption; ok: Set<number>; reason: string | null } => {
    let cur = c;
    const ok = new Set<number>();
    let reason: string | null = null;
    for (const t of path) {
      const r = placeWall(env.day, cur, material, t.x, t.y);
      if (r.ok) {
        cur = r.c;
        ok.add(key(t.x, t.y));
      } else reason ??= r.reason;
    }
    return { c: cur, ok, reason };
  };
  return pathTool(env, `wall:${material}`, {
    follow: false,
    outOfStock: () => env.store.inventory.materials[material] < WALL_COST,
    commit: (path) => {
      const { c, ok, reason } = placeAll(env.store.current, path);
      if (ok.size) env.store.commit(c);
      return ok.size ? null : reason;
    },
    preview: (path, c) => {
      const { c: after, ok } = placeAll(c, path);
      const walls = new Set(after.walls.map((w) => key(w.x, w.y)));
      const has = (x: number, y: number) => walls.has(key(x, y));
      return path.map((t) => {
        const valid = ok.has(key(t.x, t.y)) || (path.length === 1 && !checkWall(env.day, c, material, t.x, t.y));
        return {
          ...t,
          tex: TEX.parts,
          frame: valid ? wallSprite(material, maskOf(t.x, t.y, has), t.x, t.y) : null,
          angle: 0,
          valid,
        };
      });
    },
  });
}

function eraseTool(env: ToolEnv): BuildTool {
  const eraseAll = (c: Contraption, path: Tile[]) => {
    let cur = c;
    let n = 0;
    let reason: string | null = null;
    for (const t of path) {
      if (env.houseStays?.() && occupantAt(env.day, cur, t.x, t.y).kind === 'house') {
        reason ??= 'Your house stays here tonight';
        continue;
      }
      const r = eraseAt(env.day, cur, t.x, t.y);
      if (r.ok) {
        cur = r.c;
        n++;
      } else reason ??= r.reason;
    }
    return { c: cur, n, reason };
  };
  return pathTool(env, 'erase', {
    follow: true,
    commit: (path) => {
      const { c, n, reason } = eraseAll(env.store.current, path);
      if (n) env.store.commit(c);
      // A single tap says why ("Nothing here", "You can't remove the power inlet"...).
      return n || path.length > 1 ? null : reason;
    },
    preview: (path, c) =>
      path.map((t) => {
        const o = occupantAt(env.day, c, t.x, t.y).kind;
        return { ...t, tex: TEX.parts, frame: null, angle: 0, valid: o !== 'empty' && o !== 'inlet' && o !== 'fixture' };
      }),
  });
}
