// The raid simulation: createSim() from a day + contraption, then step() at
// 10 steps per second until the outcome is decided. See types.ts for the
// determinism rules every piece of sim code follows.
//
// Step order (one step = 0.1s):
//  1. spawn   release schedule entries due this step
//  2. sense   triggers read the world and emit; chips emit from last step's input
//  3. power   flood from the inlet + every emitting part
//  4. act     actions use this step's power
//  5. move    zombies follow the flow field, separate, collide, breach
//  6. cleanup remove the dead, refresh the field, decide the outcome, tick++

import { GRID, TILE_COUNT, dist, key } from '../../grid';
import { workingFixtures } from '../../build/fixtures';
import type { Contraption, WallMaterial } from '../../types/build';
import type { DayConfig } from '../../types/day';
import type { SimEvent } from './events';
import { DIRS, FIELD_INF, computeBashField, computeField, nextTile } from './pathing';
import { type Source, flood, floodLayer, inputAt, inputFromSides, neighbours4, sideKey } from './power';
import { ROCK_HP, rockTiles } from '../../build/rocks';
import { hasPartDef, partDef, zombieDef } from './registry';
import { SPELLS } from './types';
import { seedRng } from './rng';
import { buildSchedule } from './spawn';
import {
  FULL_POWER,
  inletMax,
  INLET_STRENGTH,
  SOURCE_STRENGTH,
  powerMul,
  STEP_SECONDS,
  STEPS_PER_SECOND,
  type PowerIn,
  type Signal,
  type SimCtx,
  type SimPart,
  type SimState,
  type SpawnEntry,
  type Zombie,
} from './types';

export const WALL_HP: Record<WallMaterial, number> = { wood: 120, stone: 300 };
/** A wire tile's HP: each zombie on it takes 1 a step (about 5 crossings), then it breaks. */
export const WIRE_HP = 60;
/** Damage of one punch from a trapped zombie on the wall it's up against. */
export const WALL_BASH = 5;
/** Steps between a zombie's punches (one every 0.6s: about 8 damage a second). */
export const PUNCH_EVERY = 6;
/** Damage a zombie deals to a wall it scrapes past, at most once a second. */
export const WALL_SCRAPE = 4;
const SCRAPE_COOLDOWN = 10;
/** Zombies closer than this (centre to centre, tiles) push apart. */
export const SEPARATION = 0.5;
/** A zombie whose centre gets this close to the house centre breaches it. */
export const BREACH_RADIUS = 0.5;

/** On a boss's field: steady, and full. */
const GRID_POWER = { c: FULL_POWER, t: 0 };
/** What each one more put into a part on it adds, to its hit. */
const BOOST = 0.18;

export interface SimOptions {
  /** Override the computed spawn schedule (sandbox, tests). */
  schedule?: SpawnEntry[];
  /** The guided first night cannot be lost. Never supplied by recorded runs. */
  protectHouse?: boolean;
}

export function createSim(day: DayConfig, c: Contraption, opts: SimOptions = {}): SimState {
  if (!c.house) throw new Error('createSim: the contraption has no house');
  // The player's parts plus the map's working (repaired) machines.
  const parts: SimPart[] = [...c.parts, ...workingFixtures(day)]
    .sort((a, b) => a.id - b.id)
    .map((p) => {
      const sp: SimPart = {
        id: p.id,
        type: p.type,
        x: p.x,
        y: p.y,
        rot: p.rot,
        config: { ...(hasPartDef(p.type) ? partDef(p.type).defaultConfig : {}), ...p.config },
        s: {},
        input: { c: 0, t: 0 },
        sens: { c: 0, t: 0 },
        plate: { c: 0, t: 0 },
        plateId: 0,
        output: null,
        active: false,
      };
      // Types with no registered behaviour yet stay inert.
      if (hasPartDef(p.type)) sp.s = partDef(p.type).initState(sp);
      return sp;
    });
  const partAt = new Int16Array(TILE_COUNT).fill(-1);
  parts.forEach((p, i) => (partAt[key(p.x, p.y)] = i));
  const wire = new Uint8Array(TILE_COUNT);
  const wireHp = new Int16Array(TILE_COUNT);
  for (const w of c.wires) {
    wire[key(w.x, w.y)] = 1;
    wireHp[key(w.x, w.y)] = WIRE_HP;
  }
  const wallHp = new Int16Array(TILE_COUNT);
  const wallMat: (WallMaterial | null)[] = new Array(TILE_COUNT).fill(null);
  for (const w of c.walls) {
    wallHp[key(w.x, w.y)] = WALL_HP[w.material];
    wallMat[key(w.x, w.y)] = w.material;
  }
  // Rocks, and solid parts (pistons): blocked for the whole raid (zombies path round them).
  for (const k of rockTiles(day)) wallHp[k] = ROCK_HP;
  for (const p of parts) if (hasPartDef(p.type) && partDef(p.type).solid) wallHp[key(p.x, p.y)] = ROCK_HP;
  // A map machine stands in the way too, unless it works and is one that's walked over.
  for (const f of day.fixtures ?? []) if (f.broken || (hasPartDef(f.type) && partDef(f.type).solid)) wallHp[key(f.x, f.y)] = ROCK_HP;
  const st: SimState = {
    day,
    tick: 0,
    rng: seedRng(`${day.spawns.seed}:sim`),
    house: { ...c.house },
    parts,
    partAt,
    wire,
    wireHp,
    wallHp,
    wallMat,
    wallWas: [...wallMat],
    spare: {
      wood: Math.max(0, day.materials.wood - c.walls.filter((w) => w.material === 'wood').length),
      stone: Math.max(0, day.materials.stone - c.walls.filter((w) => w.material === 'stone').length),
    },
    bashField: new Int32Array(TILE_COUNT),
    powerC: new Uint8Array(TILE_COUNT),
    powerT: new Uint8Array(TILE_COUNT),
    sensC: new Uint8Array(TILE_COUNT),
    sensT: new Uint8Array(TILE_COUNT),
    inletC: new Uint8Array(TILE_COUNT),
    inletT: new Uint8Array(TILE_COUNT),
    inletLoad: [],
    plateTrap: {},
    pools: [],
    zombies: [],
    nextZombieId: 1,
    schedule: opts.schedule ? [...opts.schedule].sort((a, b) => a.step - b.step) : buildSchedule(day.spawns),
    scheduleIdx: 0,
    field: new Int32Array(TILE_COUNT),
    fieldDirty: true,
    danger: new Int16Array(TILE_COUNT),
    wfield: new Int32Array(TILE_COUNT),
    dangerDirty: false,
    outcome: 'running',
    protectedHouse: opts.protectHouse ?? false,
    stats: { spawned: 0, killed: 0, breachBy: null, combos: 0 },
    activate: [],
    commands: [],
    spells: day.quirk?.id === 'moonlit' ? { lightning: 2, freeze: 2 } : { lightning: 1, freeze: 1 },
    overCool: 0,
  };
  const pv = powerPreview(day, c);
  st.inletLoad = pv.loaded;
  st.plateTrap = pv.plateTrap;
  refreshField(st);
  return st;
}

function refreshField(st: SimState): void {
  if (st.fieldDirty || st.dangerDirty) computeField(st.wallHp, st.house.x, st.house.y, st.wfield, st.danger);
  st.dangerDirty = false;
  if (!st.fieldDirty) return;
  computeField(st.wallHp, st.house.x, st.house.y, st.field);
  // Breaking through: a wall costs more the tougher it is; rocks and solid parts never give.
  computeBashField(
    (k) => ((st.wallHp[k] ?? 0) <= 0 ? 0 : st.wallMat[k] ? 20 + Math.floor((st.wallHp[k] as number) / 5) : -1),
    st.house.x,
    st.house.y,
    st.bashField,
  );
  st.fieldDirty = false;
}

/** Damages the wall on tile k (player walls only); at 0 it breaks and the paths open up. */
function hitWall(st: SimState, k: number, amount: number, events: SimEvent[]): void {
  if (!st.wallMat[k] || (st.wallHp[k] ?? 0) <= 0) return;
  st.wallHp[k] = Math.max(0, (st.wallHp[k] as number) - amount);
  if (st.wallHp[k] === 0) {
    st.wallMat[k] = null;
    st.fieldDirty = true;
    events.push({ type: 'wallBroken', x: k % GRID, y: Math.floor(k / GRID) });
  }
}

/** Mends the wall on a tile, hit or knocked down, with one of the spare blocks of what it was (not over a zombie). */
function mendWall(st: SimState, x: number, y: number, events: SimEvent[]): void {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= GRID || y >= GRID) return;
  const k = key(x, y);
  const mat = st.wallMat[k] ?? st.wallWas[k];
  if (!mat || st.spare[mat] <= 0 || (st.wallHp[k] ?? 0) >= WALL_HP[mat]) return;
  const down = (st.wallHp[k] ?? 0) <= 0;
  if (down && st.zombies.some((z) => !z.dead && Math.floor(z.x) === x && Math.floor(z.y) === y)) return;
  st.spare[mat]--;
  st.wallHp[k] = WALL_HP[mat];
  st.wallMat[k] = mat;
  if (down) st.fieldDirty = true;
  events.push({ type: 'wallMended', x, y, material: mat });
}

/** A zombie that burst this step: what comes out of it, where (added once the traps have acted). */
interface Birth {
  split?: { type: string; count: number };
  acid?: { range: number; wear: number; wire: number; pool: number };
  x: number;
  y: number;
  wary: number;
}
/** Where what bursts out lands, round where it died. */
const SPILL: [number, number][] = [
  [0.2, 0.1],
  [-0.2, 0.1],
  [0, -0.22],
  [0.22, -0.12],
  [-0.22, -0.12],
];

function makeCtx(st: SimState, events: SimEvent[], births: Birth[]): SimCtx {
  const wear = (p: SimPart, amount: number) => {
    const dur = hasPartDef(p.type) ? partDef(p.type).durability : undefined;
    if (!dur || p.s.worn || amount <= 0) return;
    p.s.wear = (p.s.wear ?? 0) + (amount * (st.day.quirk?.id === 'brittle' ? 1.35 : 1)) / (1 + (p.config.boost ?? 0));
    if ((p.s.wear ?? 0) >= dur) {
      p.s.worn = 1;
      p.active = false;
      events.push({ type: 'worn', partId: p.id });
    }
  };
  return {
    state: st,
    emit: (e) => events.push(e),
    zombiesOn: (x, y) => st.zombies.filter((z) => !z.dead && Math.floor(z.x) === x && Math.floor(z.y) === y),
    wear,
    damage: (z, base, partId) => {
      if (z.dead || base <= 0 || phased(z)) return;
      // Stronger power hits harder, and wears the part by the damage times the same factor.
      const p = st.parts.find((q) => q.id === partId);
      const over = p && (p.s.over ?? 0) > 0;
      const m = (p ? powerMul(p.s.pw ?? FULL_POWER) * (1 + BOOST * (p.config.boost ?? 0)) : 1) * (over ? SPELLS.overcharge.damage : 1);
      // Combos: traps working together hit harder, and get a name.
      let combo: string | null = null;
      let bonus = 1;
      if ((z.ext.freeze ?? 0) > 0 && partId !== 0) {
        combo = 'Shatter';
        bonus = 1.5;
      } else if (p?.type === 'saw_blade' && st.tick - (z.ext.spikedAt ?? -99) <= 15) {
        combo = 'Shred';
        bonus = 1.25;
      } else if (p?.type === 'mortar' && (z.ext.dazed ?? 0) > 0) {
        combo = 'Crit';
        bonus = 1.5;
      } else if (p?.type === 'piston' && base >= 30) {
        combo = 'Slam';
      }
      // plates on: it takes only some of it
      const armor = zombieDef(z.type).armor;
      const plate = armor && z.hp > z.maxHp * armor.until ? armor.mul : 1;
      const amount = Math.max(1, Math.round(base * m * bonus * plate));
      if (p) wear(p, amount * m * (over ? SPELLS.overcharge.wear : 1));
      if (combo) {
        // named once a second per zombie and combo, so a saw's every-step cuts don't spam it
        const k = `cb${combo}`;
        if (st.tick - (z.ext[k] ?? -99) >= 10) {
          z.ext[k] = st.tick;
          st.stats.combos++;
          events.push({ type: 'combo', id: z.id, name: combo, x: z.x, y: z.y });
        }
      }
      z.hp -= amount;
      events.push({ type: 'hit', id: z.id, partId, amount, x: z.x, y: z.y });
      if (z.hp <= 0) {
        z.dead = true;
        st.stats.killed++;
        events.push({ type: 'death', id: z.id, partId, x: z.x, y: z.y });
        learnFromDeath(st, z);
        const { split, acid } = zombieDef(z.type);
        if ((split || acid) && !z.ext.enter) births.push({ split, acid, x: z.x, y: z.y, wary: z.ext.wary ?? 0 });
      }
    },
  };
}

/** Zombies this close (tiles) to one that dies see it, and steer clear of that spot from then on. */
export const WITNESS_RANGE = 5;
/** Path cost added to the tile a zombie died on (a straight step costs 10), and half that around it. */
export const DEATH_FEAR = 40;
const MAX_FEAR = 200;

/**
 * A zombie died: the tile it died on (and the tiles round it) become feared, and
 * every zombie close enough to see it turns wary. Wary zombies path with the fear
 * counted in, so they take another way round if there's one not much longer; if
 * there isn't, they still come through.
 */
function learnFromDeath(st: SimState, dead: Zombie): void {
  const cx = Math.floor(dead.x);
  const cy = Math.floor(dead.y);
  if (cx < 0 || cy < 0 || cx >= GRID || cy >= GRID) return;
  for (const [dx, dy, w] of [[0, 0, 1], [1, 0, 0.5], [-1, 0, 0.5], [0, 1, 0.5], [0, -1, 0.5]] as const) {
    const x = cx + dx;
    const y = cy + dy;
    if (x < 0 || y < 0 || x >= GRID || y >= GRID) continue;
    const k = key(x, y);
    st.danger[k] = Math.min(MAX_FEAR, (st.danger[k] as number) + Math.round(DEATH_FEAR * w));
  }
  st.dangerDirty = true;
  for (const z of st.zombies) {
    if (z.dead || z.ext.enter) continue;
    const ddx = z.x - dead.x;
    const ddy = z.y - dead.y;
    if (ddx * ddx + ddy * ddy <= WITNESS_RANGE * WITNESS_RANGE) z.ext.wary = 1;
  }
}

/** How far out in the forest (tiles past the lawn edge) walking-in zombies start. */
export const WALK_IN_TILES = 3;

/**
 * Adds a zombie at a tile centre (used by the schedule and the sandbox).
 * With walkIn and an edge tile, it starts WALK_IN_TILES out in the forest beyond
 * that edge and walks straight in to the tile before it starts pathing.
 */
export function spawnZombie(
  st: SimState,
  type: string,
  tx: number,
  ty: number,
  events?: SimEvent[],
  opts: { walkIn?: boolean } = {},
): Zombie {
  const def = zombieDef(type);
  let x = tx + 0.5;
  let y = ty + 0.5;
  const ext: Record<string, number> = {};
  if (opts.walkIn) {
    const last = GRID - 1;
    const ox = tx === 0 ? -1 : tx === last ? 1 : 0;
    const oy = ty === 0 ? -1 : ty === last ? 1 : 0;
    // Corners: come in along one axis (the one the schedule's side picked is unknown; prefer vertical).
    const [dx, dy] = oy !== 0 ? [0, oy] : [ox, 0];
    if (dx !== 0 || dy !== 0) {
      ext.enter = 1;
      ext.ex = x;
      ext.ey = y;
      x += dx * WALK_IN_TILES;
      y += dy * WALK_IN_TILES;
    }
  }
  const q = st.day.quirk?.id;
  const hp = Math.round((type === 'colossus' ? (st.day.bossHp ?? def.hp) : def.hp) * (q === 'frenzy' ? 0.85 : q === 'thick' ? 1.15 : 1));
  const z: Zombie = {
    id: st.nextZombieId++,
    type,
    x,
    y,
    px: x,
    py: y,
    hp,
    maxHp: hp,
    speed: def.speed * (q === 'frenzy' ? 1.14 : q === 'thick' ? 0.92 : q === 'mud' ? 0.88 : 1),
    radius: def.radius,
    slowMul: 1,
    vx: 0,
    vy: 0,
    dead: false,
    ext,
  };
  st.zombies.push(z);
  st.stats.spawned++;
  events?.push({ type: 'spawn', id: z.id, zombieType: type, x: z.x, y: z.y });
  return z;
}

export function step(st: SimState): SimEvent[] {
  if (st.outcome !== 'running') return [];
  const events: SimEvent[] = [];
  const births: Birth[] = [];
  const ctx = makeCtx(st, events, births);

  // 1. spawn
  while (st.scheduleIdx < st.schedule.length && (st.schedule[st.scheduleIdx] as SpawnEntry).step <= st.tick) {
    const e = st.schedule[st.scheduleIdx++] as SpawnEntry;
    spawnZombie(st, e.type, e.x, e.y, events, { walkIn: true });
  }

  // 1b. the player's switches (batteries): flagged on the part, which acts on it next
  for (const id of st.activate) {
    const p = st.parts.find((q) => q.id === id);
    if (p) p.s.go = 1;
  }
  st.activate = [];

  // 1c. the player's raid actions: spells and Overcharge
  if (st.overCool > 0) st.overCool--;
  for (const p of st.parts) if ((p.s.over ?? 0) > 0) p.s.over = (p.s.over ?? 0) - 1;
  for (const cmd of st.commands) {
    if (cmd.kind === 'mend') {
      mendWall(st, cmd.x, cmd.y, events);
      continue;
    }
    if (cmd.kind === 'overcharge') {
      const p = st.parts.find((q) => q.id === cmd.partId);
      if (!p || st.overCool > 0 || !hasPartDef(p.type) || partDef(p.type).kind !== 'action') continue;
      p.s.over = SPELLS.overcharge.steps;
      st.overCool = SPELLS.overcharge.cooldown;
      events.push({ type: 'spell', kind: 'overcharge', x: p.x + 0.5, y: p.y + 0.5, r: 0.6, partId: p.id });
      continue;
    }
    if (st.spells[cmd.kind] <= 0) continue;
    st.spells[cmd.kind]--;
    const live = st.zombies.filter((z) => !z.dead && !z.ext.enter);
    if (cmd.kind === 'lightning') {
      const r = SPELLS.lightning.radius;
      events.push({ type: 'spell', kind: 'lightning', x: cmd.x, y: cmd.y, r });
      for (const z of live) if (dist(z.x - cmd.x, z.y - cmd.y) <= r) ctx.damage(z, SPELLS.lightning.damage, 0);
    } else {
      const r = SPELLS.freeze.radius;
      events.push({ type: 'spell', kind: 'freeze', x: cmd.x, y: cmd.y, r });
      for (const z of live) {
        const d = dist(z.x - cmd.x, z.y - cmd.y);
        if (d <= r) z.ext.freeze = SPELLS.freeze.steps;
        else if (d <= SPELLS.freeze.chillRadius) z.ext.chill = SPELLS.freeze.steps;
      }
    }
  }
  st.commands = [];

  // 2. sense (triggers) and chips (from last step's input)
  for (const p of st.parts) {
    if (!hasPartDef(p.type)) continue;
    const def = partDef(p.type);
    if (def.sense) p.output = def.sense(ctx, p);
    else if (def.chip) p.output = def.chip(ctx, p, p.input);
  }

  // 3. power
  runFlood(st);

  // 4. act (worn-out parts are done for the raid)
  for (const p of st.parts) {
    if (!hasPartDef(p.type)) continue;
    if (p.s.worn) {
      p.active = false;
      continue;
    }
    // Jammed by a brute's smash: it does nothing till it comes round.
    if ((p.s.jam ?? 0) > 0) {
      p.s.jam = (p.s.jam ?? 0) - 1;
      p.active = false;
      continue;
    }
    if (st.day.grid && partDef(p.type).kind === 'action') p.input = p.plate = GRID_POWER;
    // The strength it runs at (kept through a tick's short window after the power is gone).
    const pw = Math.max(p.input.c, p.input.t);
    if (pw > 0) p.s.pw = pw;
    partDef(p.type).act?.(ctx, p, p.input);
  }

  // 4b. what burst out of the dead joins in (in a small ring, so they don't stack)
  for (const b of births) {
    if (b.acid) burstAcid(st, ctx, b.x, b.y, b.acid, events);
    if (!b.split) continue;
    const ids: number[] = [];
    for (let i = 0; i < b.split.count; i++) {
      const [ax, ay] = SPILL[i % SPILL.length] as [number, number];
      const z = spawnZombie(st, b.split.type, 0, 0, events);
      const open = (x: number, y: number) => {
        const tx = Math.floor(x);
        const ty = Math.floor(y);
        return tx >= 0 && ty >= 0 && tx < GRID && ty < GRID && !((st.wallHp[key(tx, ty)] ?? 0) > 0);
      };
      const ok = open(b.x + ax, b.y + ay);
      z.x = z.px = ok ? b.x + ax : b.x;
      z.y = z.py = ok ? b.y + ay : b.y;
      if (b.wary) z.ext.wary = 1;
      ids.push(z.id);
    }
    events.push({ type: 'split', x: b.x, y: b.y, ids });
  }
  // 4c. acid on the ground goes on eating, once a second
  if (st.pools.length) {
    for (const p of st.pools) if (--p.left % STEPS_PER_SECOND === 0) corrode(st, ctx, p, events);
    st.pools = st.pools.filter((p) => p.left > 0);
  }

  // 5. move (screams, burning and the other abilities first)
  screams(st, events);
  burning(st, ctx);
  abilities(st, ctx, events);
  moveZombies(st, events, ctx);
  if (st.protectedHouse && st.tick + 1 >= st.day.raidMaxSeconds * STEPS_PER_SECOND)
    for (const z of st.zombies) ctx.damage(z, z.hp, 0);

  // 6. cleanup
  st.zombies = st.zombies.filter((z) => !z.dead);
  refreshField(st);
  decideOutcome(st, events);
  st.tick++;
  return events;
}

const NO_POWER: PowerIn = { c: 0, t: 0 };
const most = (a: PowerIn, b: PowerIn): PowerIn => ({ c: Math.max(a.c, b.c), t: Math.max(a.t, b.t) });
// (scratch, for one plate's flood at a time)
const plateC = new Uint8Array(TILE_COUNT);
const plateT = new Uint8Array(TILE_COUNT);

/** The plate a part's output comes from: itself if it's one, the one a chip is passing on, else 0. */
function plateOf(p: SimPart): number {
  if (hasPartDef(p.type) && partDef(p.type).oneTrap) return p.id;
  return p.output?.inlet ? 0 : (p.output?.plate ?? 0);
}

function runFlood(st: SimState): void {
  // Inlet-made and sensor-made power flood separately, so the inlet's load can be capped;
  // and each pressure plate's (and what chips pass on of it) by itself, as it runs one trap.
  const sources: Source[] = [{ k: key(st.day.inlet.x, st.day.inlet.y), layer: 'c', strength: INLET_STRENGTH, inlet: true }];
  const plates = new Map<number, Source[]>();
  for (const p of st.parts) {
    p.plate = NO_POWER;
    if (!p.output) continue;
    const own = partSources(p, p.output);
    const plate = plateOf(p);
    if (!plate) sources.push(...own);
    else if (plates.has(plate)) (plates.get(plate) as Source[]).push(...own);
    else plates.set(plate, own);
  }
  // Wires zombies have trampled pass on less (strength scales with what's left of the tile).
  const wear = { hp: st.wireHp, max: WIRE_HP };
  flood(st.wire, sources.filter((s) => !s.inlet), st.sensC, st.sensT, wear);
  flood(st.wire, sources.filter((s) => s.inlet), st.inletC, st.inletT, wear);
  const load = new Set(st.inletLoad);
  for (const p of st.parts) {
    const def = hasPartDef(p.type) ? partDef(p.type) : null;
    const s = def?.sensorOnly ? NO_POWER : partInput(p, st.sensC, st.sensT);
    p.sens = s;
    p.plateId = 0;
    if (def?.sensorOnly || (def?.kind === 'action' && !load.has(p.id))) p.input = s;
    else p.input = most(s, partInput(p, st.inletC, st.inletT));
  }
  for (const [id, own] of plates) {
    flood(st.wire, own, plateC, plateT, wear);
    for (const p of st.parts) {
      if (!hasPartDef(p.type)) continue;
      const kind = partDef(p.type).kind;
      if (kind === 'trigger' || (kind === 'action' && st.plateTrap[id] !== p.id)) continue;
      const s = partInput(p, plateC, plateT);
      if (!s.c && !s.t) continue;
      // a chip that other power reaches passes that on; else this plate's
      if (kind === 'chip' && !p.input.c && !p.input.t) p.plateId = id;
      p.plate = most(p.plate, s);
      p.sens = most(p.sens, s);
      p.input = most(p.input, s);
    }
    for (let k = 0; k < TILE_COUNT; k++) {
      if ((plateC[k] as number) > (st.sensC[k] as number)) st.sensC[k] = plateC[k] as number;
      if ((plateT[k] as number) > (st.sensT[k] as number)) st.sensT[k] = plateT[k] as number;
    }
  }
  for (let k = 0; k < TILE_COUNT; k++) {
    st.powerC[k] = Math.max(st.sensC[k] as number, st.inletC[k] as number);
    st.powerT[k] = Math.max(st.sensT[k] as number, st.inletT[k] as number);
  }
  // Touching: a plate, lever, battery or repeater right beside a trap powers it
  // with no wire between (one less than its strength), like redstone.
  for (const p of st.parts) {
    if (!p.output) continue;
    const plate = plateOf(p);
    for (const src of partSources(p, p.output)) {
      if (src.inlet) continue; // inlet power always goes through wire (and its 3-part limit)
      const v = Math.max(0, src.strength - 1);
      const got = src.layer === 'c' ? { c: v, t: 0 } : { c: 0, t: v };
      for (const n of src.to !== undefined ? [src.to] : neighbours4(src.k)) {
        const i = st.partAt[n] ?? -1;
        const q = i >= 0 ? st.parts[i] : undefined;
        if (!q || q === p || !hasPartDef(q.type) || partDef(q.type).kind !== 'action') continue;
        if (plate ? st.plateTrap[plate] !== q.id : partDef(q.type).sensorOnly) continue;
        if (plate) q.plate = most(q.plate, got);
        q.input = most(q.input, got);
      }
    }
  }
}

/** Where a part's output goes: all four sides, or only its `out` pins. */
function partSources(p: { x: number; y: number; rot: number; type: string }, out: Signal): Source[] {
  const k = key(p.x, p.y);
  const pins = hasPartDef(p.type) ? partDef(p.type).pins : undefined;
  if (!pins) return [{ k, ...out }];
  return pins.out.map((s) => sideKey(p.x, p.y, s, p.rot)).filter((n) => n >= 0).map((to) => ({ k, ...out, to }));
}

/**
 * Build preview for blinking delays: for each blinker that gets steady power, the
 * tick flood it sends out while "on", and its half-period in steps. The client
 * switches these on and off with the clock so the beat shows while building.
 */
export function blinkerFloods(
  c: Contraption,
  preview: { powerC: Uint8Array; powerT: Uint8Array },
  day?: DayConfig,
): { id: number; steps: number; powerT: Uint8Array }[] {
  const all = day ? [...c.parts, ...workingFixtures(day)] : c.parts;
  const wire = new Uint8Array(TILE_COUNT);
  for (const w of c.wires) wire[key(w.x, w.y)] = 1;
  const out: { id: number; steps: number; powerT: Uint8Array }[] = [];
  for (const p of all) {
    if (!hasPartDef(p.type) || partDef(p.type).kind !== 'chip') continue;
    const cfg = { ...partDef(p.type).defaultConfig, ...p.config };
    if (!cfg.blink) continue;
    const got = partInput(p, preview.powerC, preview.powerT);
    if (got.c <= 0 && got.t <= 0) continue;
    const t = new Uint8Array(TILE_COUNT);
    floodLayer(wire, partSources(p, { layer: 't', strength: SOURCE_STRENGTH }), t);
    out.push({ id: p.id, steps: Math.max(1, cfg.delay ?? 5), powerT: t });
  }
  return out;
}

/** What reaches a part: the strongest wire on any side, or only on its `in` pins. */
export function partInput(p: { x: number; y: number; rot: number; type: string }, powerC: Uint8Array, powerT: Uint8Array): PowerIn {
  const pins = hasPartDef(p.type) ? partDef(p.type).pins : undefined;
  return pins ? inputFromSides(p.x, p.y, p.rot, pins.in, powerC, powerT) : inputAt(key(p.x, p.y), powerC, powerT);
}

/**
 * Moves a zombie one step toward (tx, ty) along a heading that turns toward it
 * gradually (`turn`: 0..1 of the way per step, 1 = straight at it), so paths
 * bend instead of zig-zagging between tile centres. Lands on the target when it's
 * within a step.
 */
/** How far a zombie moves this step: its speed, slowed by spikes, sped up by a scream's rage. */
function pace(z: Zombie): number {
  const rage = (z.ext.rage ?? 0) > 0 ? (z.ext.rageBoost ?? 1) : 1;
  const frozen = (z.ext.freeze ?? 0) > 0 ? SPELLS.freeze.slow : (z.ext.chill ?? 0) > 0 ? SPELLS.freeze.chill : 1;
  // bolting: digging in, then off (spikes don't slow it)
  if ((z.ext.wind ?? 0) > 0) return 0;
  if ((z.ext.run ?? 0) > 0) return z.speed * STEP_SECONDS * (z.ext.runMul ?? 1) * frozen;
  return z.speed * STEP_SECONDS * z.slowMul * rage * frozen;
}

/**
 * Screamers: count down to the next scream; when it's due and others are near
 * enough to hear, stop and scream, enraging everyone in range for a while.
 */
function screams(st: SimState, events: SimEvent[]): void {
  for (const z of st.zombies) {
    if (z.dead) continue;
    if ((z.ext.rage ?? 0) > 0) z.ext.rage = (z.ext.rage ?? 0) - 1;
    if ((z.ext.freeze ?? 0) > 0) z.ext.freeze = (z.ext.freeze ?? 0) - 1;
    if ((z.ext.chill ?? 0) > 0) z.ext.chill = (z.ext.chill ?? 0) - 1;
    const sc = zombieDef(z.type).scream;
    if (!sc || z.ext.enter) continue;
    z.ext.scream = (z.ext.scream ?? 0) + 1;
    if ((z.ext.scream ?? 0) < sc.every) continue;
    const near = st.zombies.filter((o) => o !== z && !o.dead && !o.ext.enter && dist(o.x - z.x, o.y - z.y) <= sc.range);
    if (!near.length) continue;
    z.ext.scream = 0;
    z.ext.stun = Math.max(z.ext.stun ?? 0, sc.pause);
    for (const o of near) {
      o.ext.rage = Math.max(o.ext.rage ?? 0, sc.dur);
      o.ext.rageBoost = sc.boost;
    }
    events.push({ type: 'scream', id: z.id, x: z.x, y: z.y, r: sc.range });
  }
}

/** Faded out right now: nothing touches it. */
export function phased(z: Zombie): boolean {
  return (z.ext.phased ?? 0) > 0;
}

/** Burning zombies take this every BURN_EVERY steps. */
export const BURN_DAMAGE = 5;
const BURN_EVERY = 5;

function burning(st: SimState, ctx: SimCtx): void {
  for (const z of st.zombies) {
    if (z.dead || !(z.ext.burn ?? 0)) continue;
    if ((z.ext.freeze ?? 0) > 0) z.ext.burn = 0; // frozen: out
    else {
      z.ext.burn = (z.ext.burn ?? 0) - 1;
      if ((z.ext.burn ?? 0) % BURN_EVERY === 0) ctx.damage(z, BURN_DAMAGE, 0);
    }
  }
}

/** Counts up to the next time an ability is due (zombies start at different points, so a pack doesn't go off as one). */
function due(z: Zombie, every: number): boolean {
  z.ext.cd = (z.ext.cd ?? Math.floor(((z.id * 7) % 10) * 0.05 * every)) + 1;
  return (z.ext.cd ?? 0) >= every;
}

/** What each kind does besides walk: heal, bolt, blink, smash, chew. */
function abilities(st: SimState, ctx: SimCtx, events: SimEvent[]): void {
  for (const z of st.zombies) {
    if (z.dead || z.ext.enter) continue;
    const def = zombieDef(z.type);
    if ((z.ext.phased ?? 0) > 0) z.ext.phased = (z.ext.phased ?? 0) - 1;
    // frozen solid: no abilities
    if ((z.ext.freeze ?? 0) > 0) continue;

    if (def.heal) {
      const h = def.heal;
      const hurt = st.zombies.filter((o) => o !== z && !o.dead && !o.ext.enter && o.hp < o.maxHp && dist(o.x - z.x, o.y - z.y) <= h.range);
      if (due(z, h.every) && hurt.length) {
        z.ext.cd = 0;
        for (const o of hurt) o.hp = Math.min(o.maxHp, o.hp + h.amount);
        events.push({ type: 'heal', id: z.id, x: z.x, y: z.y, r: h.range, amount: h.amount, to: hurt.map((o) => ({ x: o.x, y: o.y })) });
      }
    }

    if (def.bolt) {
      if ((z.ext.wind ?? 0) > 0) {
        z.ext.wind = (z.ext.wind ?? 0) - 1;
        if (!z.ext.wind) {
          z.ext.run = def.bolt.dur;
          z.ext.runMul = def.bolt.mul;
          events.push({ type: 'ability', name: 'bolt', id: z.id, x: z.x, y: z.y });
        }
      } else if ((z.ext.run ?? 0) > 0) z.ext.run = (z.ext.run ?? 0) - 1;
      else if (due(z, def.bolt.every) && !(z.ext.stun ?? 0) && !z.ext.bash) {
        z.ext.cd = 0;
        z.ext.wind = def.bolt.wind;
      }
    }

    if (def.blink && due(z, def.blink.every) && !(z.ext.stun ?? 0)) {
      const to = blinkTo(st, z, def.blink.tiles);
      if (to) {
        z.ext.cd = 0;
        z.ext.phased = def.blink.ghost;
        events.push({ type: 'ability', name: 'blink', id: z.id, x: z.x, y: z.y, tx: to[0], ty: to[1] });
        z.x = to[0];
        z.y = to[1];
        z.ext.pushed = 0;
        z.ext.hx = 0;
        z.ext.hy = 0;
      }
    }

    if (def.dig && due(z, def.dig.every) && !(z.ext.stun ?? 0) && !z.ext.bash) {
      z.ext.cd = 0;
      z.ext.phased = def.dig.dur;
      z.ext.under = def.dig.dur;
      events.push({ type: 'ability', name: 'dig', id: z.id, x: z.x, y: z.y });
    }
    if ((z.ext.under ?? 0) > 0) {
      z.ext.under = (z.ext.under ?? 0) - 1;
      z.ext.stun = 0;
      if (!z.ext.under) events.push({ type: 'ability', name: 'surface', id: z.id, x: z.x, y: z.y });
    }

    if (def.smash && due(z, def.smash.every) && !(z.ext.stun ?? 0)) {
      const sm = def.smash;
      const near = (x: number, y: number) => dist(x + 0.5 - z.x, y + 0.5 - z.y) <= sm.range;
      const traps = st.parts.filter((p) => near(p.x, p.y) && !p.s.worn && hasPartDef(p.type) && partDef(p.type).kind === 'action');
      const walls: number[] = [];
      for (let k = 0; k < TILE_COUNT; k++) if (st.wallMat[k] && (st.wallHp[k] ?? 0) > 0 && near(k % GRID, Math.floor(k / GRID))) walls.push(k);
      if (traps.length || walls.length) {
        z.ext.cd = 0;
        z.ext.stun = Math.max(z.ext.stun ?? 0, 5);
        for (const p of traps) p.s.jam = sm.jam;
        for (const k of walls) hitWall(st, k, sm.wall, events);
        events.push({ type: 'ability', name: 'smash', id: z.id, x: z.x, y: z.y, r: sm.range });
      }
    }

    if (def.chew) chew(st, ctx, z, def.chew, events);
  }
}

/**
 * Where a blink lands: `tiles` ahead along its path, never within 3 tiles of the house
 * (null: nowhere to go). It knows where they died: it takes the way round like the wary
 * do, never lands on a tile one died on, nor (once any has died) on a trap. Then it
 * lands one further or one short instead, or doesn't go.
 */
function blinkTo(st: SimState, z: Zombie, tiles: number): [number, number] | null {
  let x = Math.floor(z.x);
  let y = Math.floor(z.y);
  const path: [number, number][] = [];
  for (let i = 0; i <= tiles; i++) {
    const n = nextTile(st.wfield, st.wallHp, x, y) ?? nextTile(st.field, st.wallHp, x, y);
    if (!n || Math.max(Math.abs(n[0] - st.house.x), Math.abs(n[1] - st.house.y)) < 3) break;
    [x, y] = n;
    path.push(n);
  }
  const trap = (k: number) => {
    const p = st.parts[st.partAt[k] ?? -1];
    return !!p && !p.s.worn && hasPartDef(p.type) && partDef(p.type).kind === 'action';
  };
  // somewhere no one has died near, if there is one; else just not the spot itself
  // (a tile feared DEATH_FEAR is one they died on, its neighbours get half)
  for (const fear of [0, DEATH_FEAR - 1])
    for (const n of [tiles, tiles + 1, tiles - 1]) {
      const t = path[n - 1];
      const k = t ? key(t[0], t[1]) : -1;
      if (t && (st.danger[k] ?? 0) <= fear && !(st.stats.killed > 0 && trap(k))) return [t[0] + 0.5, t[1] + 0.5];
    }
  return null;
}

function chew(st: SimState, ctx: SimCtx, z: Zombie, c: NonNullable<ReturnType<typeof zombieDef>['chew']>, events: SimEvent[]): void {
  if ((z.ext.chewing ?? 0) > 0) {
    z.ext.chewing = (z.ext.chewing ?? 0) - 1;
    z.ext.stun = Math.max(z.ext.stun ?? 0, 1); // stays put
    if (z.ext.chewing) return;
    const k = z.ext.chewAt ?? 0;
    const x = k % GRID;
    const y = Math.floor(k / GRID);
    z.ext.bites = (z.ext.bites ?? 0) + 1;
    z.ext.cd = 0;
    if (!st.wire[k]) return;
    const live = (st.powerC[k] ?? 0) > 0 || (st.powerT[k] ?? 0) > 0;
    st.wireHp[k] = (st.wireHp[k] ?? 0) - c.bite;
    if ((st.wireHp[k] as number) <= 0) {
      st.wire[k] = 0;
      events.push({ type: 'wireBroken', x, y, live });
    }
    events.push({ type: 'ability', name: 'bite', id: z.id, x: z.x, y: z.y, tx: x + 0.5, ty: y + 0.5, live });
    if (live) {
      z.ext.stun = Math.max(z.ext.stun ?? 0, 8);
      ctx.damage(z, c.shock, 0);
    }
    return;
  }
  if ((z.ext.bites ?? 0) >= c.max || (z.ext.stun ?? 0) > 0 || !due(z, c.rest)) return;
  const cx = Math.floor(z.x);
  const cy = Math.floor(z.y);
  let at = -1;
  for (const [dx, dy] of [[0, 0], ...DIRS.slice(0, 4)] as [number, number][]) {
    const x = cx + dx;
    const y = cy + dy;
    if (x < 0 || y < 0 || x >= GRID || y >= GRID || !st.wire[key(x, y)]) continue;
    if (at < 0 || (st.wireHp[key(x, y)] as number) > (st.wireHp[at] as number)) at = key(x, y);
  }
  if (at < 0) return;
  z.ext.chewing = c.steps;
  z.ext.chewAt = at;
  events.push({ type: 'ability', name: 'chew', id: z.id, x: z.x, y: z.y, tx: (at % GRID) + 0.5, ty: Math.floor(at / GRID) + 0.5 });
}

type Acid = { x: number; y: number; r: number; wear: number; wire: number };

/** A bloater's insides: a splash over the traps and wires near it, and a pool that goes on eating them. */
function burstAcid(st: SimState, ctx: SimCtx, x: number, y: number, a: { range: number; wear: number; wire: number; pool: number }, events: SimEvent[]): void {
  events.push({ type: 'ability', name: 'acid', id: 0, x, y, r: a.range });
  const pool = { x, y, r: a.range, left: a.pool * STEPS_PER_SECOND + 1, wear: a.wear, wire: a.wire };
  corrode(st, ctx, pool, events);
  st.pools.push(pool);
}

/** Everything the acid is on loses some of its durability. */
function corrode(st: SimState, ctx: SimCtx, a: Acid, events: SimEvent[]): void {
  const near = (tx: number, ty: number) => dist(tx + 0.5 - a.x, ty + 0.5 - a.y) <= a.r;
  for (const p of st.parts) {
    const dur = hasPartDef(p.type) ? partDef(p.type).durability : undefined;
    if (!dur || p.s.worn || !near(p.x, p.y)) continue;
    ctx.wear(p, dur * a.wear);
    events.push({ type: 'corrode', x: p.x, y: p.y, f: a.wear, wire: false });
  }
  for (let k = 0; k < TILE_COUNT; k++) {
    if (!st.wire[k] || !near(k % GRID, Math.floor(k / GRID))) continue;
    st.wireHp[k] = (st.wireHp[k] ?? 0) - a.wire;
    events.push({ type: 'corrode', x: k % GRID, y: Math.floor(k / GRID), f: a.wire / WIRE_HP, wire: true });
    if ((st.wireHp[k] as number) > 0) continue;
    st.wire[k] = 0;
    events.push({ type: 'wireBroken', x: k % GRID, y: Math.floor(k / GRID), live: (st.powerC[k] ?? 0) > 0 || (st.powerT[k] ?? 0) > 0 });
  }
}

function steer(z: Zombie, tx: number, ty: number, stepLen: number, turn: number): void {
  const dx = tx - z.x;
  const dy = ty - z.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len === 0) return;
  if (len <= stepLen) {
    z.x = tx;
    z.y = ty;
    z.ext.hx = dx / len;
    z.ext.hy = dy / len;
    return;
  }
  const ux = dx / len;
  const uy = dy / len;
  const hx0 = z.ext.hx ?? ux;
  const hy0 = z.ext.hy ?? uy;
  let nx = hx0 + (ux - hx0) * turn;
  let ny = hy0 + (uy - hy0) * turn;
  const nl = Math.sqrt(nx * nx + ny * ny);
  if (nl < 1e-6) {
    nx = ux;
    ny = uy;
  } else {
    nx /= nl;
    ny /= nl;
  }
  z.x += nx * stepLen;
  z.y += ny * stepLen;
  z.ext.hx = nx;
  z.ext.hy = ny;
}

function moveZombies(st: SimState, events: SimEvent[], ctx: SimCtx): void {
  const hx = st.house.x + 0.5;
  const hy = st.house.y + 0.5;
  const live = st.zombies.filter((z) => !z.dead);

  for (const z of live) {
    // A zombie shoved this step (piston) moves on from where it was shoved from.
    z.px = z.ext.pushed ? (z.ext.pfx as number) : z.x;
    z.py = z.ext.pushed ? (z.ext.pfy as number) : z.y;
    z.ext.pushed = 0;
    z.ext.bash = 0; // set again below while it's beating on a wall
    z.ext.hit = 0; // set on the step a punch lands
    // Shoved by a piston: dazed, it stands where it landed for a moment.
    if ((z.ext.stun ?? 0) > 0) {
      z.ext.stun = (z.ext.stun ?? 0) - 1;
      continue;
    }
    if (z.ext.enter) {
      // Walking in out of the forest toward its edge tile, already bending toward
      // where the path goes from there, and handing over to pathing before it gets
      // to the tile's centre, so the walk in and the walk on are one smooth curve.
      const ex = z.ext.ex as number;
      const ey = z.ext.ey as number;
      const on = nextTile(st.field, st.wallHp, Math.floor(ex), Math.floor(ey));
      const ax = on ? ex + (on[0] + 0.5 - ex) * 0.45 : ex;
      const ay = on ? ey + (on[1] + 0.5 - ey) * 0.45 : ey;
      const left = dist(ex - z.x, ey - z.y);
      // (a wall built on its edge tile: it stops at the wall's face and beats on it till it's down)
      const wk = key(Math.floor(ex), Math.floor(ey));
      if ((st.wallHp[wk] ?? 0) > 0 && st.wallMat[wk] && left <= 0.5 + z.radius + 0.05) {
        z.ext.bash = 1;
        z.ext.bdx = Math.sign(Math.round(ex - z.x));
        z.ext.bdy = Math.sign(Math.round(ey - z.y));
        if ((z.ext.punch ?? 0) > 0) z.ext.punch = (z.ext.punch ?? 0) - 1;
        else {
          hitWall(st, wk, WALL_BASH * (zombieDef(z.type).wallMul ?? 1), events);
          z.ext.punch = PUNCH_EVERY;
          z.ext.hit = 1;
        }
        continue;
      }
      if (left <= 0.55) z.ext.enter = 0;
      steer(z, ax, ay, pace(z), 0.25);
      continue;
    }
    const cx = Math.floor(z.x);
    const cy = Math.floor(z.y);
    let tx: number;
    let ty: number;
    if (cx === st.house.x && cy === st.house.y) {
      tx = hx;
      ty = hy;
    } else {
      // Wary zombies (they saw one die) steer round the feared tiles if they can.
      const nt = (z.ext.wary ? nextTile(st.wfield, st.wallHp, cx, cy) : null) ?? nextTile(st.field, st.wallHp, cx, cy);
      if (nt) {
        // look one tile further and aim between the two, so a turn is a curve, not
        // a stop at a tile centre and a new straight line
        const n2 = cx === nt[0] && cy === nt[1] ? null : nextTile(z.ext.wary ? st.wfield : st.field, st.wallHp, nt[0], nt[1]);
        const lead = n2 ? 0.4 : 0;
        tx = nt[0] + 0.5 + (n2 ? (n2[0] - nt[0]) * lead : 0);
        ty = nt[1] + 0.5 + (n2 ? (n2[1] - nt[1]) * lead : 0);
      } else if ((st.wallHp[key(cx, cy)] ?? 0) > 0 && st.wallMat[key(cx, cy)]) {
        // Came in where a wall stands (one built on the edge it walks in from): it beats its way through that first.
        tx = z.x;
        ty = z.y;
        z.ext.bash = 1;
        z.ext.bdx = 0;
        z.ext.bdy = 0;
        if ((z.ext.punch ?? 0) > 0) z.ext.punch = (z.ext.punch ?? 0) - 1;
        else {
          hitWall(st, key(cx, cy), WALL_BASH * (zombieDef(z.type).wallMul ?? 1), events);
          z.ext.punch = PUNCH_EVERY;
          z.ext.hit = 1;
        }
      } else if ((st.field[key(cx, cy)] ?? FIELD_INF) >= FIELD_INF) {
        // No open route (walled in): follow the bash field to the cheapest wall,
        // press up against it with the others, and beat on it until it breaks.
        const here = st.bashField[key(cx, cy)] ?? FIELD_INF;
        let bk = -1;
        let bd = here;
        for (const [dx, dy] of DIRS.slice(0, 4)) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
          const d = st.bashField[key(nx, ny)] ?? FIELD_INF;
          if (d < bd) {
            bd = d;
            bk = key(nx, ny);
          }
        }
        if (bk < 0) continue; // nowhere to go at all: wait
        const bx = bk % GRID;
        const by = (bk - bx) / GRID;
        if ((st.wallHp[bk] ?? 0) > 0 && !st.wallMat[bk]) continue; // a rock, tree or solid part: not something to punch
        if ((st.wallHp[bk] ?? 0) > 0) {
          tx = cx + 0.5 + (bx - cx) * 0.32; // walk up to the wall's face
          ty = cy + 0.5 + (by - cy) * 0.32;
          // Only once it's actually up against the wall does it start punching.
          const gap = 0.5 - ((z.x - cx - 0.5) * (bx - cx) + (z.y - cy - 0.5) * (by - cy));
          if (gap <= z.radius * 0.6 + 0.03) {
            // (for the renderer: punching, and which way the wall is)
            z.ext.bash = 1;
            z.ext.bdx = bx - cx;
            z.ext.bdy = by - cy;
            if ((z.ext.punch ?? 0) > 0) z.ext.punch = (z.ext.punch ?? 0) - 1;
            else {
              hitWall(st, bk, WALL_BASH * (zombieDef(z.type).wallMul ?? 1), events);
              z.ext.punch = PUNCH_EVERY;
              z.ext.hit = 1;
            }
          }
        } else {
          tx = bx + 0.5;
          ty = by + 0.5;
        }
      } else {
        tx = cx + 0.5; // already at the best tile: settle onto its centre
        ty = cy + 0.5;
      }
    }
    // after a bump into a wall, turn straight at the target (no lazy curve into it again)
    steer(z, tx, ty, pace(z), z.ext.blocked ? 1 : 0.3);
  }

  // Crowd separation, in id order.
  for (let i = 0; i < live.length; i++) {
    const a = live[i] as Zombie;
    for (let j = i + 1; j < live.length; j++) {
      const b = live[j] as Zombie;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= SEPARATION * SEPARATION) continue;
      if (d2 === 0) {
        a.x -= SEPARATION / 4;
        b.x += SEPARATION / 4;
        continue;
      }
      const d = Math.sqrt(d2);
      const push = (SEPARATION - d) / 2;
      a.x -= (dx / d) * push;
      a.y -= (dy / d) * push;
      b.x += (dx / d) * push;
      b.y += (dy / d) * push;
    }
  }

  for (const z of live) {
    z.vx = z.x - z.px;
    z.vy = z.y - z.py;
    if (z.ext.enter) {
      z.slowMul = 1;
      continue; // still in the forest: no lawn clamp, walls or breach yet
    }
    // Stay on the lawn and out of walls.
    z.x = Math.max(0.01, Math.min(GRID - 0.01, z.x));
    z.y = Math.max(0.01, Math.min(GRID - 0.01, z.y));
    z.ext.blocked = 0;
    if ((st.wallHp[key(Math.floor(z.x), Math.floor(z.y))] ?? 0) > 0) {
      z.x = z.px;
      z.y = z.py;
      z.ext.blocked = 1;
    }
    z.vx = z.x - z.px;
    z.vy = z.y - z.py;
    z.slowMul = 1;
    const tx0 = Math.floor(z.x);
    const ty0 = Math.floor(z.y);
    // Scraping past a wall wears it (at most once a second per zombie).
    if ((z.ext.scrape ?? 0) > 0) z.ext.scrape = (z.ext.scrape ?? 0) - 1;
    else
      for (const [dx, dy] of DIRS.slice(0, 4)) {
        const nk = key(tx0 + dx, ty0 + dy);
        if (tx0 + dx < 0 || ty0 + dy < 0 || tx0 + dx >= GRID || ty0 + dy >= GRID || !st.wallMat[nk]) continue;
        const gap = dx > 0 ? tx0 + 1 - z.x : dx < 0 ? z.x - tx0 : dy > 0 ? ty0 + 1 - z.y : z.y - ty0;
        if (gap < z.radius + 0.25) { // walking right alongside it
          hitWall(st, nk, WALL_SCRAPE * (zombieDef(z.type).wallMul ?? 1), events);
          z.ext.scrape = SCRAPE_COOLDOWN;
          break;
        }
      }
    // Walking on a wire wears it; a broken wire carries no power.
    const wk = key(tx0, ty0);
    if (st.wire[wk]) {
      st.wireHp[wk] = (st.wireHp[wk] ?? 0) - (st.day.quirk?.id === 'mud' ? 2 : 1);
      if ((st.wireHp[wk] as number) <= 0) {
        st.wire[wk] = 0;
        events.push({ type: 'wireBroken', x: tx0, y: ty0, live: (st.powerC[wk] ?? 0) > 0 || (st.powerT[wk] ?? 0) > 0 });
      }
    }
    const bx = z.x - hx;
    const by = z.y - hy;
    if (st.stats.breachBy === null && bx * bx + by * by < BREACH_RADIUS * BREACH_RADIUS) {
      if (st.protectedHouse) {
        ctx.damage(z, z.hp, 0);
        continue;
      }
      st.stats.breachBy = z.id;
      events.push({ type: 'breach', id: z.id });
    }
  }
}

function decideOutcome(st: SimState, events: SimEvent[]): void {
  if (st.stats.breachBy !== null) {
    st.outcome = 'lost';
    events.push({ type: 'end', outcome: 'lost', reason: 'breach' });
  } else if (st.scheduleIdx >= st.schedule.length && st.zombies.length === 0 && st.stats.spawned > 0) {
    st.outcome = 'won';
    events.push({ type: 'end', outcome: 'won', reason: 'cleared' });
  } else if (st.tick + 1 >= st.day.raidMaxSeconds * STEPS_PER_SECOND) {
    st.outcome = 'lost';
    events.push({ type: 'end', outcome: 'lost', reason: 'timeout' });
  }
}

/** Deep copy of the state (for replay snapshots). */
export function snapshot(st: SimState): SimState {
  return structuredClone(st);
}

/**
 * Build-mode power preview: the steady state with no zombies. Floods from the
 * inlet, and lets chips pass constant power through (a delay fed constant power
 * outputs constant power once it has waited), repeating until nothing changes.
 * Triggers don't fire (no zombies). Reports what reaches each part. Needs no house.
 */
export function powerPreview(
  day: DayConfig,
  c: Contraption,
): {
  powerC: Uint8Array;
  powerT: Uint8Array;
  inputs: Map<number, PowerIn>;
  loaded: number[];
  leverPowered: number[];
  otherFed: number[];
  plateTrap: Record<number, number>;
  plateOver: number[];
} {
  const wire = new Uint8Array(TILE_COUNT);
  for (const w of c.wires) wire[key(w.x, w.y)] = 1;
  const inlet: Source = { k: key(day.inlet.x, day.inlet.y), layer: 'c', strength: INLET_STRENGTH, inlet: true };
  const all = [...c.parts, ...workingFixtures(day)];
  const chips = all.filter((p) => hasPartDef(p.type) && partDef(p.type).kind === 'chip');
  // sources already on before the raid (levers that are flipped on)
  const levers = all.filter((p) => hasPartDef(p.type) && partDef(p.type).previewSource?.(p));
  const leverSources = levers.flatMap((p) => partSources(p, { layer: 'c', strength: SOURCE_STRENGTH }));

  /** Floods from the inlet (and levers, if asked), letting chips pass steady power on until it settles. */
  const settle = (withLevers: boolean) => {
    const powerC = new Uint8Array(TILE_COUNT);
    const powerT = new Uint8Array(TILE_COUNT);
    const passing = new Set<number>();
    for (let pass = 0; pass <= chips.length; pass++) {
      const sources: Source[] = [inlet, ...(withLevers ? leverSources : [])];
      for (const p of chips)
        if (passing.has(p.id))
          sources.push(...partSources(p, { layer: 'c', strength: partDef(p.type).previewStrength?.(p, powerC) ?? SOURCE_STRENGTH }));
      flood(wire, sources, powerC, powerT);
      let changed = false;
      for (const p of chips) {
        const def = partDef(p.type);
        const pc = def.passesConstant;
        const passes = typeof pc === 'function' ? pc({ ...def.defaultConfig, ...p.config }) : pc !== false;
        const on = def.previewOn ? def.previewOn(p, powerC) : partInput(p, powerC, powerT).c > 0 && passes;
        if (on !== passing.has(p.id)) {
          changed = true;
          if (on) passing.add(p.id);
          else passing.delete(p.id);
        }
      }
      if (!changed) break;
    }
    return { powerC, powerT };
  };

  // What you see: everything that's on. What the inlet carries: without the levers.
  const shown = settle(true);
  const fromInlet = levers.length ? settle(false) : shown;
  const inputs = new Map<number, PowerIn>();
  const only = (p: { type: string }) => hasPartDef(p.type) && !!partDef(p.type).sensorOnly;
  for (const p of all) inputs.set(p.id, only(p) ? { c: 0, t: 0 } : partInput(p, shown.powerC, shown.powerT));
  // what touches what: action parts right beside a source part
  const at = new Map(all.map((p) => [key(p.x, p.y), p]));
  const touching = (src: { x: number; y: number; rot: number; type: string }) =>
    partSources(src, { layer: 'c', strength: SOURCE_STRENGTH })
      .flatMap((q) => (q.to !== undefined ? [q.to] : neighbours4(q.k)))
      .map((n) => at.get(n))
      .filter((q): q is (typeof all)[number] => !!q && hasPartDef(q.type) && partDef(q.type).kind === 'action');
  const touched = (src: { x: number; y: number; rot: number; type: string }) => touching(src).filter((q) => !only(q));
  for (const l of levers)
    for (const q of touched(l)) {
      const cur = inputs.get(q.id) ?? { c: 0, t: 0 };
      inputs.set(q.id, { c: Math.max(cur.c, SOURCE_STRENGTH - 1), t: cur.t });
    }
  // Blinking delays send ticks, not steady power; their beat counts as reaching a part too.
  const beat = new Uint8Array(TILE_COUNT);
  for (const b of blinkerFloods(c, fromInlet, day))
    for (let k = 0; k < TILE_COUNT; k++) if ((b.powerT[k] as number) > (beat[k] as number)) beat[k] = b.powerT[k] as number;
  const actions = all.filter((p) => hasPartDef(p.type) && partDef(p.type).kind === 'action');
  // The inlet's load: the INLET_MAX_LOAD action parts it reaches strongest (ties: placed first).
  const reach = actions
    .filter((p) => !only(p))
    .map((p) => {
      const got = partInput(p, fromInlet.powerC, beat);
      return { id: p.id, s: Math.max(got.c, got.t), needs: partDef(p.type).needs };
    })
    .filter((r) => r.s > 0 && r.s >= r.needs)
    .sort((a, b) => b.s - a.s || a.id - b.id);
  const loaded = reach.slice(0, inletMax(day)).map((r) => r.id);
  // Parts a lever (not the inlet) powers: no slot needed, no limit.
  const leverPowered: number[] = levers.flatMap((l) => touched(l).map((q) => q.id));
  if (levers.length) {
    const lc = new Uint8Array(TILE_COUNT);
    const lt = new Uint8Array(TILE_COUNT);
    flood(wire, leverSources, lc, lt);
    for (const p of actions) {
      const got = partInput(p, lc, lt);
      if (!only(p) && Math.max(got.c, got.t) >= partDef(p.type).needs && !leverPowered.includes(p.id)) leverPowered.push(p.id);
    }
  }
  // Parts wired to a sensor or lever (off or on): they'll get power from it, not the
  // inlet, so they don't need one of its slots.
  const isPlate = (p: { type: string }) => hasPartDef(p.type) && !!partDef(p.type).oneTrap;
  const triggers = all.filter((p) => hasPartDef(p.type) && partDef(p.type).kind === 'trigger');
  const free = triggers.filter((p) => !isPlate(p));
  const otherFed: number[] = [...new Set(free.flatMap((t) => touched(t).map((q) => q.id)))];
  if (free.length) {
    const oc = new Uint8Array(TILE_COUNT);
    const ot = new Uint8Array(TILE_COUNT);
    flood(wire, free.flatMap((p) => partSources(p, { layer: 'c', strength: SOURCE_STRENGTH })), oc, ot);
    for (const p of actions) if (!only(p) && partInput(p, oc, ot).c > 0 && !otherFed.includes(p.id)) otherFed.push(p.id);
  }
  // Each plate runs one trap: of those its power gets to (through wire, repeaters, or
  // touching), one that nothing else runs yet, then the one it reaches strongest (ties:
  // placed first).
  const plateTrap: Record<number, number> = {};
  const reached = new Set<number>();
  const taken = new Set<number>();
  const pc = new Uint8Array(TILE_COUNT);
  const pt = new Uint8Array(TILE_COUNT);
  for (const plate of triggers.filter(isPlate).sort((a, b) => a.id - b.id)) {
    const on = [plate];
    const strength = new Map<number, number>();
    const reach1 = (id: number, v: number) => strength.set(id, Math.max(strength.get(id) ?? 0, v));
    for (let n = 0; n < on.length; n++) {
      const src = on[n] as (typeof on)[number];
      flood(wire, partSources(src, { layer: 'c', strength: SOURCE_STRENGTH }), pc, pt);
      for (const p of chips) if (!on.includes(p) && partInput(p, pc, pt).c > 0) on.push(p);
      for (const p of actions) reach1(p.id, partInput(p, pc, pt).c);
      for (const q of touching(src)) reach1(q.id, SOURCE_STRENGTH - 1);
    }
    const rank = (p: (typeof actions)[number]) => (taken.has(p.id) ? 2 : 0) + (loaded.includes(p.id) || otherFed.includes(p.id) ? 1 : 0);
    const can = actions.filter((p) => (strength.get(p.id) ?? 0) >= Math.max(1, partDef(p.type).needs));
    for (const p of can) reached.add(p.id);
    can.sort((a, b) => rank(a) - rank(b) || (strength.get(b.id) as number) - (strength.get(a.id) as number) || a.id - b.id);
    const best = can[0];
    if (!best) continue;
    plateTrap[plate.id] = best.id;
    taken.add(best.id);
  }
  // Traps on a plate's wire that no plate has power left for.
  const plateOver = [...reached].filter((id) => !taken.has(id) && !otherFed.includes(id) && !loaded.includes(id));
  for (const id of taken) if (!otherFed.includes(id)) otherFed.push(id);
  return { powerC: shown.powerC, powerT: shown.powerT, inputs, loaded, leverPowered, otherFed, plateTrap, plateOver };
}

// ---- hashing (determinism goldens) ------------------------------------------

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

/** FNV-1a over everything that matters in the state. Equal hashes = equal runs. */
export function hashState(st: SimState): string {
  let h = 0x811c9dc5;
  const word = (n: number) => {
    h ^= n >>> 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  const num = (n: number) => {
    f64[0] = n;
    word(u32[0] as number);
    word(u32[1] as number);
  };
  num(st.tick);
  if (st.protectedHouse) word(0x70726f74);
  word(st.outcome === 'running' ? 0 : st.outcome === 'won' ? 1 : 2);
  word(st.rng.a);
  word(st.rng.b);
  word(st.rng.c);
  word(st.rng.d);
  for (const z of st.zombies) {
    word(z.id);
    num(z.x);
    num(z.y);
    num(z.hp);
  }
  for (const p of st.parts) {
    word(p.id);
    for (const k of Object.keys(p.s).sort()) num(p.s[k] as number);
  }
  for (let k = 0; k < TILE_COUNT; k++) {
    word(st.wallHp[k] as number);
    word(st.wireHp[k] as number);
    word(((st.powerC[k] as number) << 8) | (st.powerT[k] as number));
  }
  num(st.stats.spawned);
  num(st.stats.killed);
  return h.toString(16).padStart(8, '0');
}
