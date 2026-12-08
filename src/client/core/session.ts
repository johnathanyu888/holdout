// Global game session: the day, the build store, the phase and UI state.
// The Phaser world and the Preact UI both read and write it; the world scene
// registers the actions the UI calls (start raid, zoom...).

import { buildSize } from '@shared/build/generate';
import { validate } from '@shared/build/rules';
import { covers, obstacleYield } from '@shared/build/rocks';
import type { SimState } from '@shared/sim';
import { sfx } from './audio';
import type { CoachStep } from './coach';
import type { Pick } from '@shared/build/draft';
import { dayForNight, designOf, homeOf, nightNumber, setDesign, setVariant, variantOf } from '@shared/demo/days';
import { sandboxDay } from '@shared/demo/demoDay';
import { bossBuild, bossDay } from '@shared/boss';
import { HOUSE_FIXED } from '@shared/build/home';
import { RUN_VERSION, type Run, type RunInput, playRun, playerDay, starsForRun } from '@shared/run';
import { MAX_LEVEL, dailyBuildTime, unlockedParts } from '@shared/unlocks';
import type { Near } from '@shared/near';
import type { InitResponse, MakeInfo, SavedRun, Standing, VoteInfo, Boss, BossRaid } from '@shared/types/api';
import type { Contraption, Rot } from '@shared/types/build';
import type { DayConfig } from '@shared/types/day';
import type { Design } from '@shared/design';
import { type ChallengeDraft, type ChallengeInfo, challengeDay, homeFor } from '@shared/challenge';
import { type ApiClient, createApi, local } from './api';
import { Obs } from './observable';
import { PhaseClock } from './phaseClock';
import { type PracticeStep, type PracticeScore, tutorialKey } from './practice';

import { BuildStore } from './store';

export type Mode = 'demo' | 'sandbox';
/** The first-circuit lesson: a plate and a saw with one gap between them to wire. */
export interface FirstCircuit {
  stage: 'connect' | 'demo';
  plate: { x: number; y: number };
  gap: { x: number; y: number };
  saw: { x: number; y: number };
}

export type Phase = 'boot' | 'opening' | 'briefing' | 'build' | 'raid' | 'result';

/** Build tool ids: 'select', 'house', 'wire', 'erase', 'wall:wood', 'wall:stone', 'part:<type>'. */
export type ToolId = string;

export interface RaidResult {
  outcome: 'won' | 'lost';
  reason: 'cleared' | 'breach' | 'timeout';
  killed: number;
  spawned: number;
  seconds: number;
  /** The raid, to share or watch again. */
  run?: Run;
  /** Shared: the saved raid, and where it was posted. */
  shared?: { id: string; url?: string };
  /** Lost: how near it was, and whether it's the nearest tonight. */
  near?: Near & { best: boolean };
  /** Won: pieces used. */
  size?: number;
  stars?: number;
  /** The veteran's build, or made from it: no stars. */
  veteran?: boolean;
  /** A picture of the field as the night ended (for the end card), if one was taken. */
  shot?: string;
}

export interface RaidStatus {
  speed: 1 | 2 | 4;
  paused: boolean;
  seconds: number;
  alive: number;
  killed: number;
  /** Spells left tonight. */
  spells: { lightning: number; freeze: number };
  /** Overcharge: 0 = ready, else steps until it is. */
  overCool: number;
  combos: number;
  /** Stone left in the mortars (null: there are none). */
  stone: number | null;
  /** Wood and stone left over from building, for mending walls. */
  spare: { wood: number; stone: number };
}

/** What the next tap on the lawn does during a raid (a spell or Overcharge being aimed). */
export type RaidAim = 'lightning' | 'freeze' | 'overcharge' | null;

export interface Actions {
  /** Testing: a zombie of this kind walks in off a random edge, in the raid that's on. */
  adminSpawn(type: string): void;
  /** Cuts the breach replay short. */
  skipReplay(): void;
  startBuild(): void;
  startRaid(): void;
  /** Rotates the part about to be placed, or the selected placed part. */
  rotate(): void;
  backToBuild(): void;
  /** Goes to another night of the week, with its own wave or a chosen one (the demo's night picker). */
  playNight(n: number, next: DayConfig, trial: boolean): void;
  /** Back to the player's own night, where they left it. */
  home(): void;
  /** Leaves the completed first night for tonight. */
  finishPractice(): void;
  /** Continues the paused tutorial's damage lesson. */
  continuePracticeLesson(): void;
  testRestart(tutorial: boolean): void;
  skipTestRaid(): void;
  testResult(outcome: 'won' | 'lost'): void;
  /** Watches someone's raid (a saved run), on its own night. */
  watch(saved: SavedRun, back?: boolean): void;
  /** Last night's best build, playing in its card over tonight (null: gone). */
  bestView(saved: SavedRun | null): void;
  /** Tomorrow's night on the lawn, to be made (the design so far). */
  makeTomorrow(d: Design): void;
  /** Done making: back to tonight (published: the design's name, for its card). */
  endMaking(published: string | null): void;
  /** A fresh night. keepKit: skip the draft and build with the same picks again. */
  restart(keepKit?: boolean): void;
  /** Shows what went wrong on the lawn, in place of the loss (or goes back to it). */
  showWhy(on: boolean): void;
  zoomBy(f: number): void;
  fit(): void;
  setSpeed(s: 1 | 2 | 4): void;
  togglePause(): void;
  sandboxSpawn(where: 'selected' | 'random'): void;
  /** Stop picking the house's tile (after Fight) and go back to building. */
  cancelHouse(): void;
  /** Pick the house's tile (or another, if it's down). */
  askHouse(): void;
  /** Watch the boss's raid. */
  watchBoss(r: BossRaid): void;
  /** Raid: switch a part on (a battery). */
  activate(partId: number): void;
  /** Skip the rest of the opening. */
  skipOpening(): void;
  /** Skip the fight intro (the countdown before a raid). */
  skipFightIntro(): void;
  /** Hotbar drag and drop: the pointer (page coords) is over this point; show the tool's preview there. */
  hoverAt(clientX: number, clientY: number): void;
  /** Hotbar drag and drop: dropped here; use the active tool on that tile (if it's on the lawn). */
  dropAt(clientX: number, clientY: number): void;
}

const noop = () => {};

/**
 * A yes/no the game remembers (the guide's done, the card hint's been seen).
 * For the demo these last only until the page reloads, so every visit gets the
 * first-night guide again; the full game can keep them in storage instead.
 */
const flags = new Set<string>();
export function readFlag(k: string): boolean {
  return flags.has(k);
}

export function setFlag(k: string): void {
  flags.add(k);
}

function createSession() {
  const params = new URLSearchParams(location.search);
  const mode: Mode = params.has('sandbox') ? 'sandbox' : 'demo';
  // Tonight, by date (the dev server takes ?night=3 to look at another one).
  const asked = import.meta.env.DEV ? Number(params.get('night')) : 0;
  const night = asked >= 1 ? Math.floor(asked) : nightNumber(Date.now());
  let baseDay: DayConfig = mode === 'sandbox' ? sandboxDay : dayForNight(night);
  // The player's own copy (repairs and cleared rocks change it).
  const day: DayConfig = structuredClone(baseDay);
  // A reload starts the night completely fresh (no build, repairs or spent
  // time). Only the sandbox remembers its build across reloads.
  const restore = mode === 'sandbox';
  const saveKey = `contraption:${day.id}`;
  const saved = restore ? local.load<Contraption>(saveKey) : null;
  const store = new BuildStore(day, saved && validate(day, saved).length === 0 ? saved : undefined);
  store.contraption.subscribe((c) => local.save(saveKey, c));

  const clock = new PhaseClock(day.buildSeconds);

  // The briefing draft (left or right per round): the kit is the base plus the picks.
  const draftPicks = new Obs<Pick[]>([]);

  // Repaired map machines (fixture indices).
  const repairedKey = `repaired:${day.id}`;
  const applyRepairs = (list: number[]) =>
    (day.fixtures ?? []).forEach((f, i) => (f.broken = (baseDay.fixtures?.[i]?.broken ?? false) && !list.includes(i)));
  const repaired0 = (restore && local.load<number[]>(repairedKey)) || [];
  applyRepairs(repaired0);
  const repaired = new Obs<number[]>(repaired0);
  repaired.subscribe((list) => {
    applyRepairs(list);
    local.save(repairedKey, list);
  });

  // Cleared rocks (tile keys "x,y"): gone from the player's copy of the day.
  const clearedKey = `cleared:${day.id}`;
  const applyCleared = (list: string[]) =>
    (day.obstacles = (baseDay.obstacles ?? []).filter((o) => !list.includes(`${o.x},${o.y}`)));
  const cleared0 = (restore && local.load<string[]>(clearedKey)) || [];
  applyCleared(cleared0);
  const cleared = new Obs<string[]>(cleared0);
  cleared.subscribe((list) => {
    applyCleared(list);
    local.save(clearedKey, list);
  });

  const clearedIdx = () => (baseDay.obstacles ?? []).flatMap((o, i) => (cleared.value.includes(`${o.x},${o.y}`) ? [i] : []));

  // Extra parts handed out on top of the kit (the first circuit's plate and saw).
  // How many crates of parts the kit is drafted with (all of them, till it's known).
  let level = MAX_LEVEL;
  let runVersion = RUN_VERSION;
  /** Parts found, when it's short of the level's two (the second isn't offered yet). */
  let got: number | undefined;
  let unlocked: string[] | undefined;
  const short = (n: number, g: number | undefined) => (g !== undefined && g < n * 2 ? g : undefined);

  const kitBonus = new Obs<Record<string, number>>({});

  // The kit: the draft's base plus the picks (or the day's fixed kit), plus what
  // cleared trees and rocks gave (wood and stone), plus any bonus parts.
  const applyKit = () => {
    // (the same as the server works it out: see run.ts)
    const k = baseDay.id === 'first-night'
      ? structuredClone(baseDay)
      : playerDay(baseDay, draftPicks.value, repaired.value, clearedIdx(), level, got, runVersion, unlocked);
    for (const [t, n] of Object.entries(kitBonus.value)) k.kit[t] = (k.kit[t] ?? 0) + n;
    day.kit = k.kit;
    day.materials = k.materials;
    day.spawns = k.spawns;
    // (a machine they've no part for is a saw: see playerDay)
    (day.fixtures ?? []).forEach((f, i) => {
      const t = k.fixtures?.[i];
      if (t) {
        f.type = t.type;
        if (t.config === undefined) delete f.config;
      }
    });
  };
  applyKit();
  draftPicks.subscribe(applyKit);
  cleared.subscribe(applyKit);
  kitBonus.subscribe(applyKit);

  return {
    api: createApi() as ApiClient,
    init: null as InitResponse | null,
    get canTest(): boolean { return this.init?.admin === true; },
    adminOpen: new Obs(false),
    testClockHeld: new Obs(false),
    rankedRerun: new Obs(false),
    bossQueued: new Obs(false),
    savingRaid: new Obs(false),
    /** The player's stars and streak (null: signed out, or not known yet). */
    me: new Obs<Standing | null>(null),
    /** The streak just grew (a night's first win): shown on fire, then null. */
    streakUp: new Obs<{ from: number; to: number } | null>(null),
    /** Making tomorrow: whether they may, and what they've made. */
    make: new Obs<MakeInfo | null>(null),
    makerOpen: new Obs(false),
    /** Tomorrow's night, being made on the lawn (null: not making). */
    making: new Obs<Design | null>(null),
    /** What a tap on the lawn puts down while making: 'gate:<kind>', 'rock', 'tree' or 'machine:<type>'. */
    makerTool: new Obs('gate:shambler'),
    /** An open challenge being made (null: none). While `making` is set too, its ways in are being placed on the lawn. */
    draft: new Obs<ChallengeDraft | null>(null),
    /** The open challenge being played (null: none). */
    challenge: new Obs<ChallengeInfo | null>(null),
    /** How its raid was counted: null till the server says, false if it couldn't. */
    challengeRun: new Obs<import('@shared/types/api').ChallengeRunResponse | null | false>(null),
    /** Where the house stands on the lawn that's being made. */
    homeNow(): readonly [number, number] {
      const d = this.making.value;
      return this.draft.value && d ? homeFor(d.map) : homeOf(this.night);
    },
    /** Just published: the night's name, for the card that says so. */
    madeNow: new Obs<string | null>(null),
    /** Results whose big show has played (coming back from watching someone doesn't play it again; a reload does). */
    bigShown: new WeakSet<object>(),
    /** The big win or loss is playing (the result's other cards wait for it). */
    showUp: new Obs(false),
    /** Last night's best build, being watched in its card (who built it, and its stars). */
    bestFrame: new Obs<{ name: string; stars: number } | null>(null),
    /** Its raid's loaded and playing in the card. */
    bestReady: new Obs(false),
    /** Last night's best build is on screen (the night's other cards wait for it). */
    bestUp: new Obs(false),
    /** Tomorrow's vote. */
    vote: new Obs<VoteInfo | null>(null),
    /** Extra time for a player's first few daily waves. */
    get bonusTime(): number {
      if (this.trial || mode !== 'demo') return 0;
      if (this.night !== this.tonight || this.practice.value) return 0;
      const me = this.me.value;
      return Math.max(0, dailyBuildTime(me?.buildDays ?? me?.daysPlayed ?? (this.rookie ? 0 : 8)) - day.buildSeconds);
    },
    get buildTime(): number {
      return day.buildSeconds + this.bonusTime;
    },
    /** The crates of parts this kit is drafted with. */
    get level(): number {
      return level;
    },
    /** Parts found, when the level's second isn't yet. */
    get got(): number | undefined {
      return got;
    },
    get unlocked(): readonly string[] | undefined {
      return unlocked;
    },
    get ownUnlocked(): string[] | undefined {
      const me = this.me.value;
      return me ? unlockedParts(me) : undefined;
    },
    setLevel(n: number, g?: number, parts?: readonly string[]): void {
      level = n;
      got = short(n, g);
      unlocked = parts ? [...parts] : undefined;
      applyKit();
    },
    /** The player's own: every crate, for someone signed out who's played before. */
    get ownLevel(): number {
      return this.me.value?.level ?? (this.rookie ? 0 : MAX_LEVEL);
    },
    get ownGot(): number | undefined {
      return this.me.value?.got ?? (this.rookie ? 0 : undefined);
    },
    /** Not won a night yet: wear and strength are kept out of sight. */
    get simple(): boolean {
      return mode === 'demo' && (this.me.value ? this.me.value.wins === 0 : this.rookie);
    },
    /** The furthest they've got with each night's wave, for the loss card. */
    nearest: new Map<number, number>(),
    /** Tonight, as it was voted (it's known once the server's answered). */
    settleTonight(variant: number): void {
      setVariant(this.tonight, variant);
      if (mode !== 'demo' || this.trial || (!variant && !designOf(this.tonight))) return;
      baseDay = dayForNight(this.tonight);
      for (const k of Object.keys(day)) delete (day as unknown as Record<string, unknown>)[k];
      Object.assign(day, structuredClone(baseDay));
      applyKit();
    },
    /** Someone's raid being watched (null: the player's own game). */
    watching: new Obs<SavedRun | null>(null),
    /** The raid being watched goes straight back to tonight when it's over. */
    watchBack: false,
    /** They came from the Watch card, so it's open again when they're back. */
    watchReturn: false,
    /** Never played before: the practice, a shorter draft and a starter circuit. */
    rookie: false,
    /** The guided first night, including its ability prompts and victory. */
    practice: new Obs<PracticeStep | null>(null),
    practiceScore: new Obs<PracticeScore | null>(null),
    completePractice(): void {
      local.save(tutorialKey(this.init?.userName), true);
      if (this.me.value) this.me.set({ ...this.me.value, tutorialDone: true, tutorialPending: false });
      void this.api.completeTutorial().catch(error => console.warn('Saving tutorial completion failed', error));
    },
    /** Where the practice's next target is on screen. */
    practiceAt: new Obs<{ x: number; y: number } | null>(null),
    /** The leaderboard is open. */
    boardOpen: new Obs(false),
    /** The week's boss: its field, whether that's open, and one that's just been seen fall (or not). */
    boss: new Obs<Boss | null>(null),
    bossOpen: new Obs(false),
    bossDone: new Obs<BossRaid | null>(null),
    /** Whose yard is open ('': the player's own; null: none). */
    yard: new Obs<string | null>(null),
    /** The parts page is open. */
    partsOpen: new Obs(false),
    /** The list of builds to watch is open. */
    watchList: new Obs(false),
    /** The share card is open. */
    sharing: new Obs(false),
    /** The last build the veteran made. */
    veteran: null as Contraption | null,
    /** The build on the lawn is the veteran's, or made from it. */
    get isVeteran(): boolean {
      return !!this.veteran && store.builtOn(this.veteran);
    },
    /** The veteran's build has been seen tonight (so the first try doesn't count). */
    get peeked(): boolean {
      return local.load<number>('peeked') === this.tonight;
    },
    sawVeteran(c: Contraption): void {
      this.veteran = c;
      if (!this.trial) local.save('peeked', this.tonight);
    },
    /** What's on the lawn, as a run. */
    runOf(inputs: readonly RunInput[]): Run {
      return {
        v: runVersion,
        night: this.night,
        variant: variantOf(this.night),
        level,
        ...(got !== undefined ? { got } : {}),
        ...(unlocked ? { unlocked: [...unlocked] } : {}),
        ...(runVersion === RUN_VERSION && mode === 'demo' && !this.trial && !this.practice.value ? { buildBudget: this.buildTime } : {}),
        picks: [...draftPicks.value],
        repaired: [...repaired.value],
        cleared: clearedIdx(),
        build: structuredClone(store.current),
        inputs: structuredClone(inputs) as RunInput[],
        left: Math.floor(clock.left.value),
      };
    },
    /** New daily attempts use the current rules even when returning from an older replay. */
    useCurrentRunRules(): void { runVersion = RUN_VERSION; },
    /** Fills the night in with someone's raid, ready to be played again. */
    loadRun(s: SavedRun): void {
      setVariant(s.run.night, s.run.variant);
      if (s.made) setDesign(s.run.night, s.made);
      this.loadNight(s.run.night, dayForNight(s.run.night), true);
      this.watching.set(s);
      runVersion = s.run.v;
      this.setLevel(s.run.level, s.run.got, s.run.unlocked);
      draftPicks.set([...s.run.picks]);
      cleared.set(s.run.cleared.flatMap((i) => (baseDay.obstacles?.[i] ? [`${baseDay.obstacles[i].x},${baseDay.obstacles[i].y}`] : [])));
      repaired.set([...s.run.repaired]);
      store.load(structuredClone(s.run.build));
    },
    /** A first night's: the house is placed for them, and it stays. */
    get fixedHouse(): boolean {
      return mode === 'demo' && level < HOUSE_FIXED;
    },
    /** The build clock's run out, so the house has to go down now. */
    get mustPlace(): boolean {
      return mode === 'demo' && clock.left.value <= 0;
    },
    /** The boss's raid, ready to be watched. */
    loadBoss(r: BossRaid): void {
      this.loadNight(this.tonight, bossDay(r.week, r.parts, r.variant), true);
      store.load(bossBuild(r.parts));
      const build = bossBuild(r.parts);
      this.watching.set({ id: 'boss', by: 'Everyone', run: { ...this.runOf([]), build }, result: { outcome: r.outcome, killed: 0, spawned: 0, seconds: 0, size: 0, breach: null } });
      this.bossRaid = r;
    },
    /** An open challenge, ready to be played with its maker's kit (no night's streak, stars or board are touched: it's a trial). */
    loadChallenge(i: ChallengeInfo): void {
      this.loadNight(this.tonight, challengeDay(i.ch), true);
      this.challenge.set(i);
      this.challengeRun.set(null);
    },
    bossRaid: null as BossRaid | null,
    /** They've been asked for a part this visit. */
    bossAsked: false,
    mode,
    /** Tonight's number (1 on the first night). */
    night,
    /** Tonight's real number, whatever night is being tried. */
    tonight: night,
    calendarTonight: night,
    /** A night picked in the demo's "Try another night" (not tonight's own). */
    trial: false,
    /** The player's own night, as they left it to look at someone else's: what they'd drafted, and how it went. */
    left: null as { picks: Pick[]; level: number; got?: number; unlocked?: string[]; result: RaidResult | null; build: Contraption; cleared: string[]; repaired: number[] } | null,
    /** A win of tonight's from before: it's what they come back to. */
    haveWon(run: Run): void {
      // (a build only goes on its own night's map)
      if (run.night !== this.tonight) return;
      const r = playRun(run);
      if (r.outcome !== 'won' || mode !== 'demo') return;
      this.left = {
        picks: [...run.picks],
        level: run.level,
        ...(run.got !== undefined ? { got: run.got } : {}),
        ...(run.unlocked ? { unlocked: run.unlocked } : {}),
        result: { outcome: 'won', reason: 'cleared', killed: r.killed, spawned: r.spawned, seconds: r.seconds, run, size: r.size, stars: starsForRun(run, r) },
        build: run.build,
        cleared: run.cleared.flatMap((i) => (baseDay.obstacles?.[i] ? [`${baseDay.obstacles[i].x},${baseDay.obstacles[i].y}`] : [])),
        repaired: [...run.repaired],
      };
      this.returning = true;
    },
    /** Going back to it. */
    returning: false,
    /** Keeps their own night, before leaving it. */
    keepNight(): void {
      if (mode !== 'demo' || this.trial || this.practice.value || this.phase.value === 'boot') return;
      const r = this.result.value;
      this.left = { picks: [...draftPicks.value], level, ...(got !== undefined ? { got } : {}), ...(unlocked ? { unlocked: [...unlocked] } : {}), result: r?.outcome === 'won' ? r : null, build: structuredClone(store.current), cleared: [...cleared.value], repaired: [...repaired.value] };
    },
    /** Fills it back in (true: back to a win). */
    bringBack(): boolean {
      const l = this.left;
      this.returning = false;
      if (!l) return false;
      if (l.result?.run) runVersion = l.result.run.v;
      this.setLevel(l.level, l.got, l.unlocked);
      draftPicks.set([...l.picks]);
      if (!l.result || (l.result.run && l.result.run.night !== this.tonight)) return false;
      cleared.set([...l.cleared]);
      repaired.set([...l.repaired]);
      store.load(structuredClone(l.build));
      this.result.set(l.result);
      return true;
    },
    /** Counts the nights loaded, so work started on one isn't finished on another. */
    loads: 0,
    /** Play the full map introduction after the tutorial hands over to tonight. */
    /** When the fight intro began (the page's clock key for its words); null when none plays. */
    fightIntro: new Obs<number | null>(null),
    openingPending: false,
    /** The night picker is open. */
    picking: new Obs(false),
    get baseDay(): DayConfig {
      return baseDay;
    },
    day,
    /** Swaps in another night (everything holds the same `day` object, so it's refilled in place) with nothing built. */
    loadNight(n: number, next: DayConfig, trial: boolean): void {
      runVersion = RUN_VERSION;
      this.challenge.set(null);
      this.loads++;
      this.openingPending = false;
      this.sharing.set(false);
      this.watching.set(null);
      this.night = n;
      this.trial = trial;
      level = trial ? MAX_LEVEL : this.ownLevel;
      got = trial ? undefined : short(level, this.ownGot);
      unlocked = trial ? undefined : this.ownUnlocked;
      baseDay = next;
      for (const k of Object.keys(day)) delete (day as unknown as Record<string, unknown>)[k];
      Object.assign(day, structuredClone(next));
      store.load({ house: null, parts: [], wires: [], walls: [], nextId: 1 });
      repaired.set([]);
      cleared.set([]);
      kitBonus.set({});
      draftPicks.set([]);
      clock.hold(false);
      clock.stop();
      clock.reset(this.buildTime);
    },
    store,
    /** Map machines the player has repaired (indices into day.fixtures). */
    repaired,
    /** Rocks the player has cleared ("x,y"). */
    cleared,
    /** Draft picks so far (0 = left card, 1 = right). */
    draftPicks,
    phase: new Obs<Phase>('boot'),
    clock,
    tool: new Obs<ToolId>('select'),
    rot: new Obs<Rot>(0),
    handMode: new Obs(false),
    /** A raid action being aimed: the next tap on the lawn casts it. */
    raidAim: new Obs<RaidAim>(null),
    /** The breach replay is playing (the UI shows the letterbox and its label). */
    replaying: new Obs(false),
    /** What went wrong is being shown on the lawn. */
    showingWhy: new Obs(false),
    /** Fight was pressed with no house yet: the player is picking the house's tile, and the raid starts once it's down. */
    placingHouse: new Obs(false),
    /** Sandbox: when above 0, Fight sends a wave of this many zombies (the generator's test); 0 = spawn by hand. */
    sandboxWave: new Obs(0),
    /** Tile the select tool picked (sandbox spawns use it too). */
    selected: new Obs<{ x: number; y: number } | null>(null),
    /** Screen position of the selected tile's top centre (CSS px) and its size, for the floating part card. */
    selAnchor: new Obs<{ x: number; y: number; size: number } | null>(null),
    toast: new Obs<{ text: string; id: number } | null>(null),
    /** A kind of zombie seen for the first time tonight. */
    sighting: new Obs<{ type: string; id: number } | null>(null),
    raid: new Obs<RaidStatus | null>(null),
    /** Raid clock in seconds, updated every frame (tenths), for a smoothly running timer. */
    raidTime: new Obs(0),
    /** 0..1: how close the nearest zombie is to the house during a raid (drives the danger effect). */
    danger: new Obs(0),
    /** Counts heartbeat thumps (the world scene times them; the night overlay pulses on each). */
    beat: new Obs(0),
    result: new Obs<RaidResult | null>(null),
    actions: {
      adminSpawn: noop,
      skipReplay: noop,
      startBuild: noop,
      startRaid: noop,
      rotate: noop,
      backToBuild: noop,
      playNight: noop,
      restart: noop,
      watch: noop,
      bestView: noop,
      makeTomorrow: noop,
      endMaking: noop,
      home: noop,
      showWhy: noop,
      finishPractice: noop,
      continuePracticeLesson: noop,
      testRestart: noop,
      skipTestRaid: noop,
      testResult: noop,
      zoomBy: noop,
      fit: noop,
      setSpeed: noop,
      togglePause: noop,
      sandboxSpawn: noop,
      cancelHouse: noop,
      askHouse: noop,
      watchBoss: noop,
      activate: noop,
      skipOpening: noop,
      skipFightIntro: noop,
      hoverAt: noop,
      dropAt: noop,
    } as Actions,
    /** The running raid's sim (null outside a raid): the part cards read live values from it. */
    raidSim: null as SimState | null,
    /** The first night's "connect them" lesson: where its plate, gap and saw are, and how far it's got. */
    tutorial: new Obs<FirstCircuit | null>(null),
    /** Parts given on top of the kit (the lesson's plate and saw). */
    kitBonus,
    /** The first-night guide: its current step and (for a lawn tile) where it is on screen. */
    coach: new Obs<{ step: CoachStep; at: { x: number; y: number; size?: number } | null } | null>(null),
    /** Where the guide's tile is on screen. It moves every frame while the camera eases, so it's apart from `coach`: only what follows it redraws. */
    /** The tutorial is waiting for a tap, which is also what lets a phone play sound. */
    audioGate: new Obs(false),
    /** The boss's raid is about to be shown: its name, for the warning card. */
    bossWarn: new Obs<string | null>(null),
    /** The loading card is coming up before a night is swapped (see WorldScene.cover). */
    veil: new Obs(false),
    coachAt: new Obs<{ x: number; y: number; size?: number } | null>(null),
    /** The opening's caption line, if one is showing. */
    caption: new Obs<string | null>(null),
    /** Fight was pressed early: the clock is racing to zero before the raid starts. */
    warp: new Obs(false),
    /** Sandbox: draw the routes zombies would take to the house. */
    showPaths: new Obs(false),
    /** Where to show the "tap it to see how it works" bubble (screen px), or null. */
    cardHint: new Obs<{ x: number; y: number } | null>(null),
    /** Has the player opened a part's card yet? (Then the bubble never shows again.) */
    cardHintDone: new Obs(readFlag('seen-card-hint')),
  };
}

export const session = createSession();
export type Session = typeof session;

/** Repairs a broken map machine for its repair time off the Build clock (free in the sandbox). */
export function repairFixture(index: number): string | null {
  const f = session.day.fixtures?.[index];
  if (!f || !f.broken) return null;
  // (a challenge is its maker's wave as it stands: the server plays it again without any of this)
  if (session.challenge.value) return 'Not in a challenge';
  if (session.phase.value !== 'build') return 'You can only repair while building';
  if (session.mode === 'demo') {
    if (session.clock.left.value - f.repairSeconds < MIN_LEFT) return 'Not enough time left';
    session.clock.spend(f.repairSeconds);
  }
  session.repaired.set([...session.repaired.value, index]);
  toast(`Repaired (−${Math.floor(f.repairSeconds / 60)}:${String(f.repairSeconds % 60).padStart(2, '0')})`);
  return null;
}

/** Clears the rock covering (x, y) for its clear time off the Build clock (free in the sandbox). */
/** Repairing or clearing can't take the Build clock below this many seconds. */
const MIN_LEFT = 5;

export function clearRock(x: number, y: number): string | null {
  const r = (session.day.obstacles ?? []).find((o) => covers(o, x, y));
  if (!r) return null;
  if (session.challenge.value) return 'Not in a challenge';
  if (session.phase.value !== 'build') return 'You can only clear rocks while building';
  if (session.mode === 'demo') {
    if (session.clock.left.value - r.clearSeconds < MIN_LEFT) return 'Not enough time left';
    session.clock.spend(r.clearSeconds);
  }
  session.selected.set(null);
  session.cleared.set([...session.cleared.value, `${r.x},${r.y}`]);
  sfx.play(r.type === 'tree' ? 'treeFall' : 'rockBreak');
  const got = obstacleYield(r);
  toast(`${r.type === 'tree' ? 'Tree cut down' : 'Rock cleared'}, +${got.n} ${got.material} (−${Math.floor(r.clearSeconds / 60)}:${String(r.clearSeconds % 60).padStart(2, '0')})`);
  return null;
}


let toastId = 0;
/** Shows a short message (e.g. why a placement was refused). */
export function toast(text: string): void {
  session.toast.set({ text, id: ++toastId });
}
