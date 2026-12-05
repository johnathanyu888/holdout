// Sim types and the extension contracts (PartDef, ZombieDef).
//
// Determinism rules for everything under src/shared/sim:
//  - time is the integer `tick` (10 steps per second), never wall-clock
//  - randomness only from the state's RngState, never Math.random
//  - floats only through + - * / and Math.sqrt (no sin/cos/atan2/pow/exp)
//  - iterate in a stable order (ids ascending), never object-key order
//  - SimState is plain data (structuredClone-able): no functions, no class instances

import type { Tile } from '../../grid';
import type { Rot, WallMaterial } from '../../types/build';
import type { DayConfig } from '../../types/day';
import type { SimEvent } from './events';
import type { RngState } from './rng';

export const STEPS_PER_SECOND = 10;
export const STEP_SECONDS = 1 / STEPS_PER_SECOND;

/** Signal strength from the power inlet and from triggers/chips. */
export const INLET_STRENGTH = 6;
export const SOURCE_STRENGTH = 10;
/** The inlet powers at most this many action parts (the ones it reaches strongest). */
export const INLET_MAX_LOAD = 3;
/** How many traps tonight's inlet runs (a quirk can change it). */
export const inletMax = (day: DayConfig): number => (day.quirk?.id === 'surge' ? 5 : day.quirk?.id === 'blackout' ? 0 : INLET_MAX_LOAD);
/**
 * Strength that counts as full power (a sensor one wire tile away). Damage and
 * wear scale with strength / FULL_POWER.
 */
export const FULL_POWER = 9;

/** Damage multiplier for a part running at `strength`. */
export function powerMul(strength: number): number {
  return Math.min(SOURCE_STRENGTH, Math.max(0, strength)) / FULL_POWER;
}

export type Layer = 'c' | 't';

/** A source's output this step: constant ('c') or tick ('t') power at a strength. */
export interface Signal {
  layer: Layer;
  strength: number;
  /** Power that started at the inlet (directly or through chips). Only inlet power is capped. */
  inlet?: boolean;
  /** Chips: passing on this pressure plate's power (its part id, 0 or absent: not a plate's). */
  plate?: number;
}

/** Power arriving at a part this step, per layer (0 = none). */
export interface PowerIn {
  c: number;
  t: number;
}

export interface Zombie {
  id: number;
  type: string;
  /** Position in tile units: tile (x, y) spans [x, x+1); its centre is x + 0.5. */
  x: number;
  y: number;
  /** Position at the start of the current step (for interpolation and edge-crossing). */
  px: number;
  py: number;
  hp: number;
  maxHp: number;
  /** Tiles per second. */
  speed: number;
  radius: number;
  /** Speed multiplier for this step; reset to 1 each step, parts lower it. */
  slowMul: number;
  /** Last movement (tiles per step), for facing. */
  vx: number;
  vy: number;
  dead: boolean;
  /** Per-feature extra state (keyed by feature name). */
  ext: Record<string, number>;
}

export interface SimPart {
  id: number;
  type: string;
  x: number;
  y: number;
  rot: Rot;
  config: Record<string, number>;
  /** The part's own state (its PartDef owns the shape). */
  s: Record<string, number>;
  /** Power that reached the part in the latest flood (inlet power only if the part is on the inlet's load). */
  input: PowerIn;
  /** The sensor-made part of `input` (chips use it to tell where their power came from). */
  sens: PowerIn;
  /** The part of it a pressure plate made (sensor-only traps need it). */
  plate: PowerIn;
  /** Chips: the plate whose power reaches it (its part id, 0: none, or other power too). */
  plateId: number;
  /** What the part emits into the next flood (triggers this step, chips one step later). */
  output: Signal | null;
  /** True while the part is visibly working (for the renderer: spinning, spikes up...). */
  active: boolean;
}

export interface SpawnEntry {
  step: number;
  x: number;
  y: number;
  type: string;
}

export type Outcome = 'running' | 'won' | 'lost';

export interface SimState {
  day: DayConfig;
  tick: number;
  rng: RngState;
  house: Tile;
  parts: SimPart[]; // sorted by id
  /** Index into `parts` per tile, -1 if none. */
  partAt: Int16Array;
  wire: Uint8Array;
  /** Wall HP per tile (0 = no wall). */
  wallHp: Int16Array;
  /** Wire HP per tile: zombies walking on a wire wear it down; at 0 it breaks (and stops carrying power). */
  wireHp: Int16Array;
  /** The bash-through field (walls passable at a cost), for zombies with no open route. */
  bashField: Int32Array;
  wallMat: (WallMaterial | null)[];
  /** What each wall was built of (kept once it's knocked down, so it can be mended). */
  wallWas: (WallMaterial | null)[];
  /** Wood and stone left over from building: each mends one wall of its kind in the raid. */
  spare: { wood: number; stone: number };
  /** Latest flood: strength per tile, per layer (inlet and sensor power combined). */
  powerC: Uint8Array;
  powerT: Uint8Array;
  /** The same flood split by origin: sensor-made, and inlet-made. */
  sensC: Uint8Array;
  sensT: Uint8Array;
  inletC: Uint8Array;
  inletT: Uint8Array;
  /** Ids of the action parts the inlet powers (fixed for the raid, from the build preview). */
  inletLoad: number[];
  /** Each pressure plate's one trap: plate id to trap id (fixed for the raid, see powerPreview). */
  plateTrap: Record<number, number>;
  /** Pools of acid on the ground: what's in them keeps losing durability till they dry up. */
  pools: { x: number; y: number; r: number; left: number; wear: number; wire: number }[];
  zombies: Zombie[]; // sorted by id
  nextZombieId: number;
  schedule: SpawnEntry[];
  scheduleIdx: number;
  /** Flow-field distance to the house per tile (FIELD_INF = unreachable). */
  field: Int32Array;
  /** How much zombies have learned to fear each tile (they saw others die there). */
  danger: Int16Array;
  /** The flow field for wary zombies: the same, with feared tiles costing extra. */
  wfield: Int32Array;
  /** The danger map changed: recompute wfield. */
  dangerDirty: boolean;
  fieldDirty: boolean;
  outcome: Outcome;
  /** Client-only first-night safety; normal and server-validated runs leave this off. */
  protectedHouse?: boolean;
  stats: { spawned: number; killed: number; breachBy: number | null; combos: number };
  /** Parts the player switched on this step (batteries), by id: applied at the start of the next step. */
  activate: number[];
  /** The player's raid actions this step (spells, overcharge): applied at the start of the next step. */
  commands: RaidCommand[];
  /** Spells left tonight. */
  spells: { lightning: number; freeze: number };
  /** Steps until Overcharge can be used again. */
  overCool: number;
}

/** Something the player does during the raid, applied by the sim on its next step. */
export type RaidCommand = { kind: 'lightning' | 'freeze'; x: number; y: number } | { kind: 'overcharge'; partId: number } | { kind: 'mend'; x: number; y: number };

/** Spells and Overcharge: the numbers. */
export const SPELLS = {
  lightning: { damage: 80, radius: 1.1 },
  /** radius: frozen solid; chillRadius: slowed to `chill` of their speed, for the same 3s. */
  freeze: { radius: 1.8, steps: 30, slow: 0, chillRadius: 3.2, chill: 0.45 },
  overcharge: { steps: 30, cooldown: 150, damage: 2, wear: 1.5 },
} as const;

/** Helpers handed to part and zombie code each step. */
export interface SimCtx {
  readonly state: SimState;
  emit(e: SimEvent): void;
  /** Live zombies whose centre is in tile (x, y), in id order. */
  zombiesOn(x: number, y: number): Zombie[];
  /**
   * Deals damage from a part: scaled by the strength powering it (powerMul), and
   * wears the part by the damage dealt times that same multiplier. Emits hit / death.
   */
  damage(z: Zombie, amount: number, partId: number): void;
  /** Wears a part by `amount` (already scaled by the caller); it stops for good past its durability. */
  wear(part: SimPart, amount: number): void;
}

/**
 * A part's behaviour. Register one per file in src/shared/sim/parts/ with
 * registerPart(); the sim picks it up automatically.
 */
export interface PartDef {
  type: string;
  label: string;
  kind: 'trigger' | 'chip' | 'action';
  /** Minimum signal strength an action needs to work. */
  needs: number;
  rotatable: boolean;
  /** Default config for new parts (e.g. { delay: 5 }). */
  defaultConfig?: Record<string, number>;
  /**
   * Directional pins (chips). Sides are quarter turns for rot 0: 0 = east, 1 = south,
   * 2 = west, 3 = north, turned with the part. With pins, the part only reads power
   * from the wires on its `in` sides and only emits into the wires on its `out`
   * sides (so a chip can't feed its own output back into its input). Without pins,
   * a part reads the strongest wire on any side and emits into all of them.
   */
  pins?: { in: number[]; out: number[] };
  /** Triggers: its power runs one trap only (a pressure plate). */
  oneTrap?: boolean;
  /** Actions: only a pressure plate's power works it (a crusher): not the inlet, a lever or a battery. */
  sensorOnly?: boolean;
  /** Solid: zombies can't walk over it (they path round, like a wall). */
  solid?: boolean;
  /** Wear a part can take before it stops for the raid (see SimCtx.damage). Absent = never wears out. */
  durability?: number;
  /** Ranged parts: how far (tiles, from the tile centre) they reach zombies. Drawn as a range circle. */
  range?: number;
  /** Chips: in the build preview, does constant power in mean constant power out? (default true) */
  passesConstant?: boolean | ((config: Record<string, number>) => boolean);
  /** Chips: build preview override, from the steady flood (e.g. a latch reads its set and reset pins). */
  previewOn?(part: { x: number; y: number; rot: number; config?: Record<string, number> }, powerC: Uint8Array): boolean;
  /** Sources that can be on before the raid (a lever): in the build preview, does it power its wires? */
  previewSource?(part: { config?: Record<string, number> }): boolean;
  /** Chips: the strength it sends in the build preview (default SOURCE_STRENGTH). */
  previewStrength?(part: { x: number; y: number; rot: number; config?: Record<string, number> }, powerC: Uint8Array): number;
  initState(part: SimPart): Record<string, number>;
  /** Triggers: read the world, return what to emit into this step's flood. */
  sense?(ctx: SimCtx, part: SimPart): Signal | null;
  /** Chips: return the output from last step's input (1-step latency). */
  chip?(ctx: SimCtx, part: SimPart, lastInput: PowerIn): Signal | null;
  /** Actions: act on this step's input. */
  act?(ctx: SimCtx, part: SimPart, input: PowerIn): void;
}

export interface ZombieDef {
  type: string;
  label: string;
  hp: number;
  /** Tiles per second. */
  speed: number;
  radius: number;
  /**
   * Screams now and then: stops for `pause` steps and every other zombie within
   * `range` tiles is enraged for `dur` steps (moving `boost` times as fast).
   * Only when some are close enough to hear it; at most once every `every` steps.
   */
  scream?: { every: number; range: number; boost: number; dur: number; pause: number };
  /** Heals: every `every` steps, the other hurt zombies within `range` tiles get `amount` hp back. */
  heal?: { every: number; range: number; amount: number };
  /** Bolts: every `every` steps it digs in for `wind` steps, then runs at `mul` times its speed for `dur` (nothing slows it). */
  bolt?: { every: number; wind: number; dur: number; mul: number };
  /** Blinks: every `every` steps it jumps `tiles` ahead along its path (over whatever is there), and nothing touches it for `ghost` steps. */
  blink?: { every: number; tiles: number; ghost: number };
  /** Digs: every `every` steps it goes under the ground for `dur`: it walks on, and nothing touches it. */
  dig?: { every: number; dur: number };
  /** Plated: takes only `mul` of the damage till it's down to `until` of its health, then the plates are off. */
  armor?: { mul: number; until: number };
  /** Smashes: every `every` steps, if a trap or wall is within `range` tiles, it slams the ground: those traps stop for `jam` steps and the walls lose `wall`. */
  smash?: { every: number; range: number; jam: number; wall: number };
  /** Chews: beside a wire it stops for `steps` and bites `bite` out of it (the soundest one in reach), at most `max` times. A live wire shocks it for `shock`. */
  chew?: { steps: number; bite: number; max: number; shock: number; rest: number };
  /** Bursts when it dies, into `count` of another type. */
  split?: { type: string; count: number };
  /**
   * Bursts acid when it dies: parts within `range` tiles lose `wear` (0 to 1) of their durability and wires `wire` hp at
   * once, and again every second from the pool it leaves, `pool` times.
   */
  acid?: { range: number; wear: number; wire: number; pool: number };
  /** How much harder it hits walls (punches and scrapes). */
  wallMul?: number;
  /** Too heavy for pistons and wrecking balls to shove. */
  heavy?: boolean;
}
