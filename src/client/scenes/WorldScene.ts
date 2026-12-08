// The world: map, build, zombies, camera and input, plus the phase flow
// (briefing -> build -> raid -> result). The phases share one scene so the
// camera and map stay put; the DOM UI (src/client/ui) shows each phase's panels.

import Phaser from 'phaser';
import { watchedBossKey } from '../ui/Boss';
import { edgeDistance, edgeTiles, GRID, TILE, type Tile, key, pickTile, worldToTile, tileOrigin, tileToWorld } from '@shared/grid';
import { homeFor } from '@shared/build/home';
import { checkHouse, occupantAt, placeWires, rotatePart } from '@shared/build/rules';
import { dayForNight } from '@shared/demo/days';
import { homeFor as challengeHome } from '@shared/challenge';
import { type Design, designedNight, tapDesign } from '@shared/design';
import { INTRO_MS } from '../ui/MapIntro';
import { nearMiss } from '@shared/near';
import { SPELLS, WALL_HP, hasPartDef, partDef, snapshot, spawnZombie, step, type SimEvent, type SimState } from '@shared/sim';
import type { Contraption, Rot } from '@shared/types/build';
import { FAR_SCALE, MAP_SCALE, PART_SCALE, SPRITE_SCALE, TEX, ZOMBIE_SCALE, canopyChunks, farChunks, mapChunks } from '../core/assets';
import { LAWN_END, LAWN_ORIGIN } from '@shared/grid';
import { CameraController } from '../core/camera';
import { InputRouter, type PointerInfo } from '../core/input';
import { RaidRunner, STEP_MS } from '../core/raid';
import { readFlag, session, setFlag, toast } from '../core/session';
import { sfx } from '../core/audio';
import { soundForEdit, soundForEvents } from '../core/soundDirector';
import { VIEWPORT_EVENT, type ViewportSize } from '../core/viewport';
import { DebugOverlay } from '../render/debugOverlay';
import { EntityLayer } from '../render/entities';
import { FxLayer } from '../render/fx';
import { Juice } from '../render/juice';
import { GhostLayer } from '../render/ghost';
import { GuideLayer, footprint } from '../render/guides';
import { HousingLayer } from '../render/housing';
import { SuggestLayer } from '../render/suggest';
import { SurgeLayer } from '../render/surge';
import { poweredTraps, wiring } from '@shared/build/connect';
import { waveDay } from '@shared/build/generate';
import { buildSchedule } from '@shared/sim';
import { coachStep } from '../core/coach';
import { DEPTH, tileUnitToWorld } from '../render/layers';
import { Quality } from '../core/quality';
import { ShellLayer, shotsLeft } from '../render/shells';
import { NightLight, duskAt } from '../render/nightLight';
import { AmbientLayer } from '../render/ambient';
import { addWoodsShade } from '../render/woods';
import { WHY_STEPS, WhyShow } from '../render/whyShow';
import { ZombieLayer, zombieFigure } from '../render/zombies';
import { type BuildTool, type ToolEnv, createTool } from '../tools/tools';
import { hotbarTools } from '../ui/slots';
import { workingFixtures } from '@shared/build/fixtures';
import { buildSize } from '@shared/build/generate';
import type { SpawnEntry } from '@shared/sim';
import { type RunInput, playerDay, starsForRun } from '@shared/run';
import { local } from '../core/api';
import type { BossRaid, SavedRun } from '@shared/types/api';
import type { DayConfig } from '@shared/types/day';
import { fittedView, worldToScreen } from '../core/viewMath';
import { PRACTICE_HOUSE, PRACTICE_LEVER, PRACTICE_SAW, PRACTICE_SAWS, PRACTICE_SCHEDULE, PRACTICE_WIRES, TEACH_POWERS, practiceSchedule, PRACTICE_VETERAN_SIZE, practiceDay, practiceFunnelRun, practiceFunnelPlacement, practicePlacement, practiceWireRun } from '../core/practice';
import { PRACTICE_SCORE_SPEED, PRACTICE_SCORE_TIME, type RewardPiece } from '../core/practice';
import { maskOf, wallSprite, wireSprite } from '../render/autotile';

/** How long the raid's opening zoom-out takes (ms). */
const RAID_ZOOM_MS = 2200;

/** Delay between the raid's last step and the result card. */
const RESULT_DELAY_MS = 1200;
/** A won night: the camera pulls back over the whole lawn, then fireworks and confetti, then the card. */
const VICTORY_ZOOM_MS = 1400;
/** A won night first closes in on the build for its photo (ease, then a beat to settle). */
const VICTORY_FRAME_MS = 450;
const VICTORY_SHOT_MS = 560;
const VICTORY_PARTY_MS = 2600;
/** Zombies closer than this (tiles) to the house start the danger effect. */
const DANGER_FAR = 2;

/** How long a tapped way in's path shows (ms). */
const PATH_SHOW_MS = 3500;

export class WorldScene extends Phaser.Scene {
  camera!: CameraController;
  router!: InputRouter;
  private debug!: DebugOverlay;
  private entities!: EntityLayer;
  private zombies!: ZombieLayer;
  private fx!: FxLayer;
  private ghost!: GhostLayer;
  private housing!: HousingLayer;
  private suggest!: SuggestLayer;
  /** The part wire's suggested for: the one just put down, or selected. */
  private suggestFor: number | null = null;
  private guides!: GuideLayer;
  private surge!: SurgeLayer;
  /** Parts a lever powered at the last build edit (to spot newly powered ones). */
  private poweredBefore = new Set<number>();
  private ambient!: AmbientLayer;
  private light!: NightLight;
  private juice!: Juice;
  private shells!: ShellLayer;
  private readonly quality = new Quality();
  /** The last sim step the raid bar was told about. */
  private told = -1;
  private hoverG!: Phaser.GameObjects.Graphics;
  private hover: PointerInfo | null = null;
  private tool: BuildTool | null = null;
  private raid: RaidRunner | null = null;
  private skippingRaid: RaidRunner | null = null;
  /** Until when (ms) Fight goes ahead with no powered trap (it warned once). */
  private unpoweredOk = 0;
  private resultAt: number | null = null;
  /** A won night's end-card photo, taken the moment it's won (before the victory pull-back). */
  private victoryShot: string | null = null;
  /**
   * The breach sequence: a short slow replay of how they got in (from a snapshot
   * a few seconds back, the camera on the zombie that made it), then the house
   * collapsing, then the result card.
   */
  private whyShow: WhyShow | null = null;
  /** While "what went wrong" replays the raid: the real one (put back after), where the replay starts, and when it next starts over. */
  private why: { real: RaidRunner; after: WorldScene['after']; breach: WorldScene['breach']; from: number; again: number | null } | null = null;
  /** What the raid was made from (for a replay of it). */
  private raidArgs: ConstructorParameters<typeof RaidRunner> | null = null;
  /** A way in whose arrow was tapped: its path shows for a few seconds. */
  private pathTap: { i: number; at: number } | null = null;
  /** The traps that hit something this raid; after a win, the rest get an "idle" badge. */
  private fired = new Set<number>();
  private idleTags: Phaser.GameObjects.GameObject[] = [];
  private breach: { stage: 'wait' | 'replay' | 'collapse'; at: number; sim: SimState | null; acc: number; endTick: number; id: number } | null = null;
  private breachG: Phaser.GameObjects.Graphics | null = null;
  /** The guide's "only the lawn" dimming of the forest round it. */
  private coachDim: Phaser.GameObjects.Graphics | null = null;
  private nextBeat = 0;
  /** Traps wired to power as the raid began (and not cut off since). */
  private wiredAtStart: ReturnType<typeof wiring> = { traps: new Set(), wires: new Set() };
  /** Kinds of zombie already seen tonight. */
  private readonly seen = new Set<string>();
  private readonly cleanup: (() => void)[] = [];

  constructor() {
    super('World');
  }

  create(): void {
    const vp = this.registry.get('viewport') as ViewportSize;
    const { day, store } = session;

    // Outer forest ring (half-res) shaded into dark woods, under the sharp 2x map area.
    const place = day.scene ?? 'meadow';
    this.mapImgs.length = 0;
    this.seamOverlap = 0;
    for (const c of farChunks(place))
      this.add.image(c.x, c.y, c.key).setOrigin(0, 0).setScale(1 / FAR_SCALE).setDepth(DEPTH.ground - 1);
    for (const c of mapChunks(place)) {
      // (a little wider and taller, so no hairline shows between two chunks at a fractional zoom: the next one draws over the overlap;
      // how much is kept up to date as the view zooms, see update)
      const img = this.add.image(c.x, c.y, c.key).setOrigin(0, 0).setDisplaySize(c.width / MAP_SCALE + 1, c.height / MAP_SCALE + 1).setDepth(DEPTH.ground);
      this.mapImgs.push({ img, w: c.width / MAP_SCALE, h: c.height / MAP_SCALE });
    }
    // The trees, over everything on the ground (zombies walk out from under them),
    // then the dark-woods shade over the trees.
    for (const c of canopyChunks(place)) {
      // (these overlap their neighbour a little too: the trees are on transparency, and a gap between two chunks shows as a pale hairline through them)
      const img = this.add.image(c.x, c.y, c.key).setOrigin(0, 0).setScale(1 / MAP_SCALE).setDepth(DEPTH.canopy);
      this.mapImgs.push({ img, w: c.width / MAP_SCALE, h: c.height / MAP_SCALE });
    }
    addWoodsShade(this, DEPTH.canopy + 1, place);
    this.hoverG = this.add.graphics().setDepth(DEPTH.ghost - 1);

    this.entities = new EntityLayer(this, day);
    this.zombies = new ZombieLayer(this);
    this.fx = new FxLayer(this, this.zombies, this.entities, () => session.practice.value === 'lightning');
    this.ghost = new GhostLayer(this);
    this.housing = new HousingLayer(this);
    this.suggest = new SuggestLayer(this, day);
    this.suggestFor = null;
    this.guides = new GuideLayer(this, day);
    this.surge = new SurgeLayer(this);
    this.ambient = new AmbientLayer(this, place);
    this.shells = new ShellLayer(this);
    this.light = new NightLight(this, DEPTH.ui + 5_000);
    this.entities.sync(store.current);

    this.camera = new CameraController(this.cameras.main, { w: vp.w, h: vp.h }, vp.dpr);
    this.juice = new Juice(this, this.camera, this.entities, () => this.light.level, () => session.danger.value);
    this.entities.onAdded = (ids) => session.phase.value === 'build' && this.juice.placed(ids);
    this.entities.onLaid = (kind, sprites) => session.phase.value === 'build' && this.juice.laid(kind, sprites);
    this.juice.zombies = this.zombies;
    this.entities.onGone = (items) => session.phase.value === 'build' && this.juice.removed(items);
    this.juice.late = () => {
      const l = session.clock.left.value;
      return session.phase.value === 'build' && session.mode === 'demo' && !session.practice.value && !session.challenge.value && l > 0 && l <= 10 ? (11 - l) / 10 : 0;
    };
    this.router = new InputRouter(this.game.canvas, this.camera, { hover: (p) => (this.hover = p) });
    this.debug = new DebugOverlay(document.getElementById('app') ?? document.body);

    if (new URLSearchParams(location.search).has('gallery')) this.showGallery();

    // Session wiring
    let prevC = store.current;
    this.on(
      store.contraption.subscribe((c) => {
        this.entities.sync(c);
        if (session.phase.value === 'build') {
          soundForEdit(prevC, c);
          this.surgeNewlyPowered(c);
          // (put down or taken away: either can change the way they walk)
          const put = c.parts.filter((p) => p.type !== 'wire').length !== prevC.parts.filter((p) => p.type !== 'wire').length || c.walls.length !== prevC.walls.length;
          if (put) this.showAllPaths();
        } else this.poweredBefore = new Set(this.entities.previewData?.leverPowered ?? []);
        prevC = c;
      }),
    );
    // A new selection gets a soft blip.
    // (a tree rustles and a rock thuds; anything else just blips)
    this.on(session.selected.subscribe((t) => {
      if (!t) return;
      // (a part picked up lifts a little)
      if (session.phase.value === 'build') {
        const p = this.entities.placedParts.find((q) => q.x === t.x && q.y === t.y);
        if (p) this.juice.lift(p.id);
      }
      const o = (session.day.obstacles ?? []).find((b) => t.x >= b.x && t.x < b.x + (b.w ?? 1) && t.y >= b.y && t.y < b.y + (b.h ?? 1));
      sfx.play(o ? (o.type === 'tree' ? 'leaves' : 'rockHit') : 'select', o ? { pitch: 0.92 + Math.random() * 0.16 } : undefined);
    }));
    // The ambience follows the phase: wind while building, the night bed in the raid.
    this.on(
      session.phase.subscribe((ph) => {
        if (ph === 'raid') {
          sfx.setAmbience('night');
          sfx.refreshMusic();
          sfx.play('raidStart');
        } else if (ph === 'build' || ph === 'briefing' || ph === 'opening') {
          sfx.setAmbience('build');
          sfx.refreshMusic();
        } else if (ph === 'result') sfx.holdSong();
        else sfx.endMusic();
      }),
    );
    // Repairing a map machine changes what's on the board too.
    this.on(session.repaired.subscribe(() => this.entities.sync(store.current)));
    // Clearing a rock opens its tile (and the paths through it).
    this.on(session.cleared.subscribe(() => this.entities.sync(store.current)));
    this.on(
      session.tool.subscribe((id) => {
        // Picking a hotbar item drops any selection (and its part card).
        if (id !== 'select') session.selected.set(null);
        this.applyTool();
      }),
    );
    this.on(session.handMode.subscribe((h) => (this.router.handMode = h)));
    this.on(session.phase.subscribe(() => this.applyTool()));
    session.actions = {
      skipReplay: () => {
        const b = this.breach;
        if (b?.stage !== 'replay' || !b.sim) return;
        // (straight to the end of it, so everyone's where they were when the house went, the one that got in too)
        while (b.sim.tick < b.endTick - 1 && b.sim.outcome === 'running') step(b.sim);
        b.acc = 100;
      },
      startBuild: () => this.startBuild(),
      startRaid: () => this.startRaid(),
      rotate: () => this.rotate(),
      backToBuild: () => this.backToBuild(),
      restart: (keepKit) => this.restart(keepKit),
      playNight: (n, next, trial) => this.playNight(n, next, trial),
      watch: (s, back) => this.watch(s, back),
      bestView: (s) => this.bestView(s),
      makeTomorrow: (d) => this.makeTomorrow(d),
      endMaking: (name) => this.endMaking(name),
      home: () => this.home(),
      showWhy: (on) => this.whyOn(on),
      finishPractice: () => this.endPractice(),
      continuePracticeLesson: () => this.continuePracticeLesson(),
      testRestart: (tutorial) => {
        if (!session.canTest) return;
if (this.cover(() => session.actions.testRestart(tutorial))) return;
        this.leave();
        this.scoreStarted = null;
        session.practiceScore.set(null);
        session.left = null;
        session.returning = false;
        session.rookie = tutorial || (session.me.value?.fresh ?? false);
        session.loadNight(tutorial ? 0 : session.tonight, tutorial ? practiceDay() : dayForNight(session.tonight), false);
        session.practice.set(tutorial ? 'intro' : null);
        session.openingPending = true;
        this.scene.start('Boot');
      },
      skipTestRaid: () => this.skipTestRaid(),
      testResult: (outcome) => {
        if (!session.canTest || session.practice.value) return;
        const raid = this.raid;
        this.endRaidVisuals();
        session.clock.stop();
        session.placingHouse.set(false);
        session.selected.set(null);
        session.coach.set(null);
        session.sighting.set(null);
        session.result.set({
          outcome, reason: outcome === 'won' ? 'cleared' : 'breach',
          killed: raid?.sim.stats.killed ?? 0,
          spawned: raid?.sim.stats.spawned ?? 0,
          seconds: (raid?.sim.tick ?? 0) / 10,
          size: buildSize(session.store.current),
        });
        session.phase.set('result');
        sfx.setAmbience('none');
        sfx.play(outcome === 'won' ? 'win' : 'lose');
      },
      zoomBy: (f) => this.camera.zoomBy(f),
      fit: () => this.camera.fit(),
      setSpeed: (s) => {
        if (this.raid) this.raid.speed = s;
        this.publishRaid();
      },
      togglePause: () => {
        if (this.raid) this.raid.paused = !this.raid.paused;
        this.publishRaid();
      },
      sandboxSpawn: (where) => this.sandboxSpawn(where),
      adminSpawn: (type) => {
        if (!this.raid) return toast('Start the raid first');
        const ring = edgeTiles();
        const t = ring[Math.floor(Math.random() * ring.length)] ?? { x: 0, y: 0 };
        spawnZombie(this.raid.sim, type, t.x, t.y, undefined, { walkIn: true });
      },
      cancelHouse: () => {
        if (session.mustPlace) return;
        session.placingHouse.set(false);
        session.tool.set('select');
      },
      watchBoss: (r) => this.watchBoss(r),
      askHouse: () => session.phase.value === 'build' && this.askHouse(),
      skipOpening: () => this.endOpening(),
      skipFightIntro: () => this.introEnd?.(),
      activate: (id) => {
        if (this.raid && !this.raid.done && !session.watching.value) this.raid.sim.activate.push(id);
      },
      hoverAt: (cx, cy) => {
        this.hover = this.pointerAt(cx, cy);
      },
      dropAt: (cx, cy) => {
        const p = this.pointerAt(cx, cy);
        if (p?.tile && session.phase.value === 'build') this.tool?.onTap?.(p);
      },
    };

    this.on(session.store.contraption.subscribe(() => this.houseLanded()));
    let newest = session.store.current.nextId;
    this.on(
      session.store.contraption.subscribe((c) => {
        if (c.nextId > newest && session.phase.value === 'build') this.suggestFor = c.parts[c.parts.length - 1]?.id ?? null;
        newest = c.nextId;
      }),
    );
    this.on(
      session.selected.subscribe((t) => {
        const p = t && session.store.current.parts.find((q) => q.x === t.x && q.y === t.y);
        this.suggestFor = p ? p.id : null;
      }),
    );
    // (reaching for something else puts it away; so does a tap anywhere else: see applyTool)
    this.on(session.tool.subscribe((id) => id !== 'select' && (this.suggestFor = null)));

    const onViewport = (s: ViewportSize) => {
      this.cameras.main.setSize(s.w * s.dpr, s.h * s.dpr);
      this.camera.resize({ w: s.w, h: s.h }, s.dpr);
      this.quality.settle();
      // (a finger that was down may never come up; the panels have moved)
      if (s.w !== size.w || s.h !== size.h) {
        this.router.reset();
        requestAnimationFrame(() => this.scene.isActive() && this.measureHud());
      }
      size = s;
    };
    let size = vp;
    this.game.events.on(VIEWPORT_EVENT, onViewport);
    this.on(() => this.game.events.off(VIEWPORT_EVENT, onViewport));

    const onKey = (e: KeyboardEvent) => this.onKey(e);
    window.addEventListener('keydown', onKey);
    this.on(() => window.removeEventListener('keydown', onKey));

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const off of this.cleanup) off();
      this.cleanup.length = 0;
      this.router.destroy();
      this.debug.destroy();
      this.juice.destroy();
      // (the same scene object runs again for another night)
      this.told = -1;
      this.raid = null;
      this.tool = null;
      this.hover = null;
      this.resultAt = null;
      this.victoryShot = null;
      this.breach = null;
      this.whyShow = null;
      this.why = null;
      this.breachG = null;
      this.coachDim = null;
      this.makerShade = null;
      this.makerShadeFor = '';
      this.openingTimers = [];
      this.poweredBefore = new Set();
    });

    // Keep the fitted lawn clear of the HUD: re-measure the panels when they change.
    const ui = document.getElementById('ui');
    if (ui) {
      const ro = new ResizeObserver(() => this.measureHud());
      const mo = new MutationObserver(() => {
        for (const el of ui.querySelectorAll('.topbar, .tray-wrap, .raidbar, .mk-top, .mk-bottom')) ro.observe(el);
        this.measureHud();
      });
      mo.observe(ui, { childList: true, subtree: true });
      this.on(() => {
        mo.disconnect();
        ro.disconnect();
      });
    }

    this.beginNight();
  }

  /** Choose the opening once the new map and its scene are ready. */
  private beginNight(): void {
    if (session.making.value) {
      // making tomorrow: its lawn, the house where it'll stand, nothing on a clock
      const [x, y] = session.homeNow();
      session.store.load({ house: { x, y }, parts: [], wires: [], walls: [], nextId: 1 });
      this.intro();
      session.phase.set('build');
      session.clock.stop();
      this.drawMakerGates(session.making.value);
    } else if (session.mode === 'sandbox') {
      session.phase.set('build');
      session.clock.stop();
      this.intro();
    } else if (session.practice.value) {
      this.cameras.main.fadeIn(900, 6, 10, 14);
      this.beginOpening();
    } else if (session.watching.value?.id === 'boss') {
      this.cameras.main.fadeIn(900, 6, 10, 14);
      this.beginOpening();
    } else if (session.challenge.value) {
      // an open challenge: the house is down already; its name card comes up (see ui/Challenge.tsx), then building
      this.putHouse();
      this.intro();
      session.phase.set('briefing');
    } else if (session.watching.value) {
      // someone's raid: straight into it
      this.intro();
      session.phase.set('build');
      this.beginRaid();
    } else if (session.loads > 0 && !session.openingPending) {
      // another night, from the picker: no opening again
      this.intro();
      session.phase.set(session.returning && session.bringBack() ? 'result' : 'briefing');
    } else {
      // A normal game goes straight into the opening (the post's Play button was the way in).
      session.openingPending = false;
      this.cameras.main.fadeIn(900, 6, 10, 14);
      this.beginOpening();
    }
  }

  /**
   * Opening shot: fade up from the night and pull back from a close view of the
   * lawn to the whole clearing, as the briefing card arrives.
   */
  private intro(): void {
    const fit = this.camera.current;
    this.camera.set({ cx: fit.cx, cy: fit.cy - 40, zoom: fit.zoom * 1.9 });
    this.camera.fitSmooth(this.time.now, 1900);
    this.cameras.main.fadeIn(1200, 6, 10, 14);
  }

  private openingTimers: Phaser.Time.TimerEvent[] = [];

  /**
   * The opening, as soon as the game loads (about 5 seconds, skippable): the whole map from
   * high up, drifting in, with its name and weather (see ui/MapIntro.tsx). Then the briefing.
   */
  private beginOpening(): void {
    session.phase.set('opening');
    sfx.play('title');
    const at = (ms: number, fn: () => void) => this.openingTimers.push(this.time.delayedCall(ms, fn));
    this.camera.fitSmooth(this.time.now, 1, 0.6);
    at(60, () => this.camera.fitSmooth(this.time.now, INTRO_MS + 900, 0.82));
    at(500, () => sfx.play('whoosh'));
    at(2000, () => sfx.play('heartbeat', { vol: 0.8 }));
    at(3400, () => sfx.play('heartbeat', { vol: 1 }));
    at(INTRO_MS, () => this.endOpening());
  }

  /** Ends (or skips) the opening: the briefing comes up. */
  private endOpening(): void {
    if (session.phase.value !== 'opening') return;
    for (const t of this.openingTimers) t.remove();
    this.openingTimers = [];
    session.caption.set(null);
    this.camera.fitSmooth(this.time.now, 700);
    if (session.practice.value === 'intro') {
      // (a phone plays no sound till it's been tapped, and the tutorial is all drags: one tap first)
      // (the tap that answers the gate also skips the intro: that's not a second start)
      if (session.audioGate.value) return;
      // (a mouse or keyboard unlocks sound with the first press, so a desktop goes straight in: no second "tap to start")
      if (sfx.ready || !matchMedia('(pointer: coarse)').matches) return this.beginPractice();
      session.audioGate.set(true);
      const off = session.audioGate.subscribe((on) => {
        if (on) return;
        off();
        if (session.practice.value === 'intro') this.beginPractice();
      });
      return;
    }
    if (session.watching.value?.id === 'boss') {
      session.phase.set('build');
      this.beginRaid();
      return;
    }
    // (won already: that's what they come back to)
    session.phase.set(session.returning && session.bringBack() ? 'result' : 'briefing');
  }

  // ---- the practice -------------------------------------------------------------

  /** The map intro ends on an empty lawn: every component is placed by the player. */
  private beginPractice(): void {
    this.scoreStarted = null;
    this.wearTaught = !TEACH_POWERS;
    session.practiceScore.set(null);
    session.handMode.set(false);
    session.clock.stop();
    session.practice.set('place');
    session.phase.set('build');
    this.playGoalBeat(() => this.tickPractice());
  }

  /** True while the tutorial's opening picture plays (the guide waits for it). */
  private goalBeatOn = false;
  private beatTick: ((now: number) => void) | null = null;
  /** The fight intro (see playFightIntro): its per-frame draw, and how to end it early. */
  private introTick: ((now: number) => void) | null = null;
  private introEnd: (() => void) | null = null;
  /** The ground chunks and their true size (world px), for the overlap that hides the seams. */
  private readonly mapImgs: { img: Phaser.GameObjects.Image; w: number; h: number }[] = [];
  private seamOverlap = 0;

  /**
   * The tutorial's first four seconds, with no words: three zombies come in from the edges toward
   * the house's spot, the house lights up red, then the traps' spots outline themselves. Any tap or key skips it.
   */
  private playGoalBeat(done: () => void): void {
    if (!this.add?.graphics || !this.tweens) return done();
    const objs: Phaser.GameObjects.GameObject[] = [];
    const home = tileToWorld(PRACTICE_HOUSE.x, PRACTICE_HOUSE.y);
    const house = this.add.image(home.x, home.y, TEX.structures, 'home').setScale(PART_SCALE).setDepth(DEPTH.parts + home.y).setAlpha(0);
    const ring = this.add.graphics().setDepth(DEPTH.fx);
    // (red footprints behind each one, as in "what went wrong")
    const prints = this.add.graphics().setDepth(DEPTH.zombies - 10);
    objs.push(house, ring, prints);
    // the traps' spots, one outline each (they pop in one after another once the house has gone)
    const spots = [...PRACTICE_WIRES, ...PRACTICE_SAWS].map((s) => {
      const o = tileOrigin(s.x, s.y);
      const g = this.add.graphics({ x: o.x + TILE / 2, y: o.y + TILE / 2 }).setDepth(DEPTH.fx).setAlpha(0).setScale(0.4);
      g.lineStyle(3, 0xffe8a0, 1).strokeRoundedRect(-TILE / 2 + 3, -TILE / 2 + 3, TILE - 6, TILE - 6, 8);
      objs.push(g);
      return g;
    });
    this.goalBeatOn = true;
    this.tweens.add({ targets: house, alpha: 1, scale: { from: PART_SCALE * 1.5, to: PART_SCALE }, duration: 450, ease: 'Back.easeOut' });
    // three zombies out of the woods, walking (the same stride, arm swing and head bob as in a raid), then beating on the house
    const t0 = this.time.now;
    const walkers = PRACTICE_SCHEDULE.slice(0, 3).map((s, i) => {
      const out = (v: number) => (v === 0 ? -1.6 : v === GRID - 1 ? GRID + 0.6 : v + 0.5);
      const from = tileToWorld(out(s.x), out(s.y));
      const face = Math.atan2(home.y - from.y, home.x - from.x);
      const z = zombieFigure(this, 'shambler', from.x, from.y, face).setAlpha(0);
      const shadow = this.add.image(from.x, from.y, 'zombie-shadow').setAlpha(0).setScale(0.62);
      objs.push(z, shadow);
      // (they stop a little short of the house, not on it)
      const stop = { x: home.x - Math.cos(face) * TILE * 1.3, y: home.y - Math.sin(face) * TILE * 1.3 };
      const dist = Math.hypot(stop.x - from.x, stop.y - from.y);
      return { z, shadow, from, stop, face, dist, delay: 250 + i * 260, phase: i * 2, lastX: from.x, lastY: from.y, arms: [z.list[0], z.list[1]] as Phaser.GameObjects.Image[], body: z.list[2] as Phaser.GameObjects.Image };
    });
    const SPEED = 230; // world px a second: a brisk walk, so it all fits in a few seconds
    const jab = (p: number) => {
      const k = (((p % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
      return k < 0.25 ? k / 0.25 : Math.max(0, 1 - (k - 0.25) / 0.5);
    };
    const glow = this.add.graphics().setDepth(DEPTH.zombies - 5);
    objs.push(glow);
    this.beatTick = (now) => {
      glow.clear();
      prints.clear();
      for (const [i, w] of walkers.entries()) {
        const age = now - t0 - w.delay;
        if (age < 0) continue;
        const k = Math.min(1, (age / 1000) * SPEED / w.dist);
        const x = w.from.x + (w.stop.x - w.from.x) * k;
        const y = w.from.y + (w.stop.y - w.from.y) * k;
        const [armL, armR] = w.arms as [Phaser.GameObjects.Image, Phaser.GameObjects.Image];
        // (they fade in out of the woods, and fade away again before the picture ends)
        const alpha = Math.min(1, age / 600) * (1 - Math.max(0, Math.min(1, (now - t0 - 3200) / 700)));
        w.z.setAlpha(alpha).setPosition(x, y).setDepth(DEPTH.zombies + y);
        w.shadow.setPosition(x + 4, y + 7).setDepth(DEPTH.zombies + y - 1).setAlpha(0.22 * alpha);
        // ghosts: pale, see-through and shimmering, no shadow, a red glow under each
        const pulse = 0.5 + 0.5 * Math.sin(now / 210 + i * 2);
        const ghost = (0.12 + 0.68 * pulse) * alpha;
        w.z.setAlpha(ghost);
        w.shadow.setAlpha(0);
        for (const p of [w.body, armL, armR]) p.setTint(0xcfe6ff);
        for (let q = 0; q < 4; q++) glow.fillStyle(0xff3b30, (0.04 + 0.08 * pulse) * alpha).fillCircle(x, y, TILE * (0.8 - q * 0.15));
        // footprints from where it started, a pace apart, left and right
        const gone = Math.hypot(x - w.from.x, y - w.from.y);
        const dx = Math.cos(w.face);
        const dy = Math.sin(w.face);
        for (let d = 24, n = 0; d <= gone; d += 24, n++) {
          const side = n % 2 ? 9 : -9;
          const px = w.from.x + dx * d - dy * side;
          const py = w.from.y + dy * d + dx * side;
          prints.fillStyle(0xff3b30, 0.9 * alpha).fillEllipse(px, py, 13, 13);
          prints.fillStyle(0xff8f80, 0.8 * alpha).fillEllipse(px, py, 6, 6);
        }
        if (k < 1) {
          w.phase += Math.hypot(x - w.lastX, y - w.lastY) * 0.11;
          w.lastX = x;
          w.lastY = y;
          const sw = Math.sin(w.phase);
          w.z.setRotation(w.face + 0.1 * sw);
          armL.setScale(0.86 * (1 + 0.16 * sw), 1).setRotation(-0.08 + 0.1 * sw);
          armR.setScale(0.86 * (1 - 0.16 * sw), 1).setRotation(0.08 + 0.1 * sw);
          w.body.setScale(1 + 0.035 * Math.abs(Math.cos(w.phase)));
        } else {
          // at the house: fists, alternating, the body rocking into each blow
          const tt = now / 1000 * 5.2 + i;
          const l = jab(tt);
          const r = jab(tt + Math.PI);
          w.z.setRotation(w.face + 0.12 * (l - r));
          armL.setScale(0.8 + 0.55 * l, 1).setRotation(-0.04 + 0.12 * l);
          armR.setScale(0.8 + 0.55 * r, 1).setRotation(0.04 - 0.12 * r);
        }
      }
    };
    // the house in danger: a red ring beating out of it
    const beat = { k: 0 };
    this.tweens.add({
      targets: beat, k: 1, duration: 650, delay: 2500, repeat: 1,
      onUpdate: () => {
        ring.clear().lineStyle(6, 0xff3b30, 1 - beat.k).strokeCircle(home.x, home.y, TILE * (0.8 + 1.6 * beat.k));
      },
    });
    let over = false;
    const later = (ms: number, fn: () => void) => this.time.delayedCall(ms, () => { if (!over) fn(); });
    // the house takes it: it shakes and flashes red...
    later(2900, () => {
      house.setTint(0xff6a5a);
      this.tweens.add({ targets: house, x: { from: home.x - 5, to: home.x + 5 }, duration: 55, yoyo: true, repeat: 5 });
    });
    // ...then breaks: debris and dust fly out, the screen jolts
    later(3350, () => {
      sfx.play('wallBreak');
      this.cameras.main.shake(220, 0.006);
      this.camera.punch(this.time.now, 0.03);
      this.tweens.killTweensOf(house);
      house.setPosition(home.x, home.y);
      this.tweens.add({ targets: house, alpha: 0, scale: PART_SCALE * 1.3, angle: 9, duration: 260, ease: 'Quad.easeOut' });
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2 + Math.random() * 0.4;
        const r = this.add.rectangle(home.x, home.y, 8 + Math.random() * 12, 6 + Math.random() * 8, [0x8a7f73, 0x5c544c, 0xb98d50, 0xa83a30][k % 4]).setDepth(DEPTH.fx + 1).setRotation(Math.random() * 3);
        objs.push(r);
        const d = TILE * (0.9 + Math.random() * 1.1);
        this.tweens.add({ targets: r, x: home.x + Math.cos(a) * d, y: home.y + Math.sin(a) * d + 24, rotation: r.rotation + (Math.random() - 0.5) * 8, alpha: 0, duration: 650 + Math.random() * 250, ease: 'Quad.easeOut' });
      }
      for (let k = 0; k < 5; k++) {
        const c = this.add.circle(home.x + (Math.random() - 0.5) * TILE, home.y + (Math.random() - 0.5) * TILE * 0.8, TILE * 0.35, 0xb9b0a4, 0.55).setDepth(DEPTH.fx + 1);
        objs.push(c);
        this.tweens.add({ targets: c, scale: 2.2, alpha: 0, y: c.y - 20, duration: 800, ease: 'Quad.easeOut' });
      }
    });
    // then the traps' spots pop in, wire first, one after another, and the guide takes over
    later(3950, () => sfx.play('whoosh'));
    spots.forEach((g, k) => {
      later(4000 + k * 90, () => {
        sfx.play('select', { pitch: 0.9 + k * 0.07 });
        this.tweens.add({ targets: g, alpha: 1, scale: 1, duration: 300, ease: 'Back.easeOut' });
      });
    });
    const finish = () => {
      if (over) return;
      over = true;
      window.removeEventListener('pointerdown', finish, true);
      window.removeEventListener('keydown', finish, true);
      this.beatTick = null;
      this.tweens.killTweensOf([...objs, beat]);
      this.tweens.add({
        targets: objs, alpha: 0, duration: 220,
        onComplete: () => {
          for (const o of objs) o.destroy();
          this.goalBeatOn = false;
          done();
        },
      });
    };
    window.addEventListener('pointerdown', finish, true);
    window.addEventListener('keydown', finish, true);
    this.time.delayedCall(5300, finish);
    this.on(() => {
      over = true;
      window.removeEventListener('pointerdown', finish, true);
      window.removeEventListener('keydown', finish, true);
      this.beatTick = null;
      this.goalBeatOn = false;
    });
  }

  /** One existing finger pointer guides placements, explanations and raid controls. */
  /** The hotbar slot the guide is asking for right now (its number key picks it). */
  private practiceSlot: string | null = null;
  private scoreStarted: number | null = null;
  private scorePieces: RewardPiece[] = [];
  private scoreMarked = false;
  private wearTaught = false;

  private tickPractice(): void {
    if (this.scoreStarted !== null) { this.tickPracticeScore(this.time.now); return; }
    let state = session.practice.value;
    if (!state || state === 'intro' || state === 'won' || session.phase.value === 'opening') return;
    if (state.startsWith('score-')) { this.tickPracticeScore(this.time.now); return; }
    const c = session.store.current;
    const lever = c.parts.find(p => p.type === 'latch');
    const raid = this.raid;
    const approaching = raid?.sim.zombies.find(z => !z.dead && !z.ext.enter && Math.hypot(z.x - 3.5, z.y - 8.5) < 2.5);
    const atTrap = raid?.sim.zombies.some(z => !z.dead && !z.ext.enter && Math.hypot(z.x - PRACTICE_SAW.x - .5, z.y - PRACTICE_SAW.y - .5) < 1.2);
    // Undo/redo returns the guide to the earliest unfinished build action.
    if (session.phase.value === 'build') {
      if (practicePlacement(c) && state !== 'place') {
        session.selected.set(null); session.placingHouse.set(false); session.practice.set('place');
      } else if (!practicePlacement(c) && !lever) session.practice.set('lever');
      else if (lever && !lever.config?.on && state !== 'lever') session.practice.set('flip');
      else if ((state === 'house' || state === 'fight') && practiceFunnelPlacement(c)) {
        session.placingHouse.set(false); session.practice.set('funnel');
      } else if (state === 'fight' && !c.house) { session.practice.set('house'); this.askHouse(); }
      state = session.practice.value!;
    }
    if (state === 'lever' && lever) session.practice.set('flip');
    if (state === 'flip' && lever?.config?.on) {
      session.selected.set(null);
      session.practice.set('funnel');
    }
    if (state === 'funnel' && !practiceFunnelPlacement(c)) { session.practice.set('house'); this.askHouse(); }
    if (state === 'house' && c.house) session.practice.set('fight');
    if (state === 'raid' && approaching && raid && raid.sim.stats.spawned >= 3) {
      session.practice.set('freeze');
      raid.paused = true;
    }
    if (state === 'charge-wait' && atTrap && raid) {
      session.practice.set('overcharge');
      raid.paused = true;
    }
    state = session.practice.value;
    let tool = 'select';
    let tile: Tile | undefined;
    let target: string | undefined;
    let text = '';
    if (state === 'place') {
      const next = practicePlacement(c);
      if (next) ({ tool, tile, text } = next);
    } else if (state === 'lever') {
      tile = PRACTICE_LEVER;
      tool = 'part:latch';
      text = 'Add lever';
    } else if (state === 'flip') {
      if (session.selected.value) target = '[data-coach="lever-on"]';
      else tile = PRACTICE_LEVER;
      text = session.selected.value ? 'Switch on' : 'Tap lever';
    } else if (state === 'powered') {
      tile = PRACTICE_SAW;
      text = 'All powered';
    } else if (state === 'funnel') {
      tile = practiceFunnelPlacement(c) ?? undefined;
      tool = 'wall:wood';
      // (to the last tile of the run still to lay: a lone one left is a tap)
      const left = practiceFunnelRun(c)?.filter(t => !c.walls.some(w => w.x === t.x && w.y === t.y));
      const end = left?.[left.length - 1];
      text = !tile || !end || (end.x === tile.x && end.y === tile.y) ? 'Tap.' : end.y < tile.y ? 'Drag up.' : end.y > tile.y ? 'Drag down.' : end.x > tile.x ? 'Drag right.' : 'Drag left.';
    } else if (state === 'house') {
      tile = PRACTICE_HOUSE;
      tool = 'house';
      text = 'House';
    } else if (state === 'fight') {
      target = '.fight-saw';
      text = 'Fight!';
    } else if (state === 'trap-wear' || state === 'wire-wear') {
      tile = state === 'trap-wear' ? PRACTICE_SAW : { x: 4, y: 7 };
      text = state === 'trap-wear' ? 'Attacks wear traps.' : 'Footsteps wear wires.';
    } else if (state === 'freeze' || state === 'lightning' || state === 'overcharge') {
      const names = { freeze: 'Freeze', lightning: 'Lightning', overcharge: 'Overcharge' };
      if (session.raidAim.value !== state) {
        target = `[data-ability="${state}"]`;
        text = names[state];
      } else {
        tile = this.practiceTarget() ?? undefined;
        text = state === 'overcharge' ? 'Boost saw' : state === 'freeze' ? 'Freeze here' : 'Zap here';
      }
    } else {
      text = '';
    }
    const choosingTool = state === 'place' || state === 'lever' || state === 'funnel';
    const slot = session.phase.value === 'build' && choosingTool && tool !== 'select' && session.tool.value !== tool ? tool : undefined;
    this.practiceSlot = slot ?? null;
    if (slot) {
      if (session.tool.value !== 'select') session.tool.set('select');
      tile = undefined;
      text = slot === 'wire' ? 'Pick wire' : slot === 'part:saw_blade' ? 'Pick saw' : slot === 'part:latch' ? 'Pick lever' : 'Pick wood';
    } else if (session.phase.value === 'build' && session.tool.value !== tool) session.tool.set(tool);
    if (this.camera.guide && this.router && this.time && !raid?.done) {
      const screen = this.camera.size;
      // (asking for a power: ease in on where it's to go, from the moment it's asked)
      const spell = state === 'freeze' || state === 'lightning' || state === 'overcharge';
      const focus = tile ?? (spell ? this.practiceTarget() : null) ?? (session.phase.value === 'build' ? PRACTICE_SAW : null);
      const point = focus ? tileToWorld(focus.x, focus.y) : null;
      const bounds = [...c.parts, ...c.wires, ...c.walls, ...(c.house ? [c.house] : []), ...PRACTICE_SCHEDULE];
      const x0 = Math.min(...bounds.map(p => p.x)) - 1;
      const y0 = Math.min(...bounds.map(p => p.y)) - 2;
      const x1 = Math.max(...bounds.map(p => p.x)) + 2;
      const y1 = Math.max(...bounds.map(p => p.y)) + 3;
      const wideView = this.frameView({ ...tileOrigin(x0, y0), w: (x1 - x0) * TILE, h: (y1 - y0) * TILE });
      // (the very first frame: the whole lawn, so the ways in, the house's spot and the trap spots all show before anything is zoomed on)
      // (until the wire is in hand: then the view closes in once, and stays put for the wire and all three saws)
      const first = state === 'place' && !c.parts.length && !c.wires.length && !c.walls.length && !c.house && session.tool.value !== 'wire';
      const view = first
        ? this.frameView({ ...tileOrigin(-1.5, -1.5), w: 19 * TILE, h: 19 * TILE })
        : state === 'place'
        ? this.frameView({ ...tileOrigin(3, 6), w: 5 * TILE, h: 4 * TILE })
        : state === 'funnel' && tile
        ? this.frameView({ ...tileOrigin(2, 4), w: 10 * TILE, h: 7 * TILE })
        : session.phase.value === 'raid' && !point
        ? wideView
        : { cx: point!.x, cy: point!.y, zoom: session.phase.value === 'raid' && !spell ? wideView.zoom : Math.min(1.15, screen.w / (6 * TILE), screen.h / (6 * TILE)) };
      this.camera.guide(view, this.time.now, ['pan', 'pinch', 'toolDrag'].includes(this.router.gesture), 'out');
    }
    let at: { x: number; y: number; size?: number } | null = null;
    if (tile) {
      const o = tileToWorld(tile.x, tile.y);
      const p = worldToScreen(this.camera.current, this.camera.size, o.x, o.y);
      at = { x: Math.round(p.x), y: Math.round(p.y), size: TILE * this.camera.current.zoom };
    }
    const cur = session.coach.value;
    if (cur?.step.text !== text || cur?.step.slot !== slot || cur?.step.target !== target || cur?.step.tile?.x !== tile?.x || cur?.step.tile?.y !== tile?.y)
      session.coach.set({ step: { id: 'practice', text, tile, target, slot }, at });
    this.setCoachAt(at);
  }

  private beginPracticeScore(now: number): void {
    if (this.scoreStarted !== null) return;
    this.scoreStarted = now;
    this.scoreMarked = false;
    // Keep the battlefield exactly where the last hit happened.
    this.camera.set?.({ ...this.camera.current });
    const c = session.store.current;
    const images = new Map<string, string>();
    const image = (frame: string) => {
      if (!images.has(frame)) images.set(frame, this.textures?.getBase64?.(TEX.parts, frame) ?? `assets/icons/${frame.startsWith('wall_') ? 'wall_wood_ew_a' : frame}.svg`);
      return images.get(frame)!;
    };
    const hasWall = (x: number, y: number) => c.walls.some(w => w.x === x && w.y === y);
    const hasWire = (x: number, y: number) => c.wires.some(w => w.x === x && w.y === y) || c.parts.some(p => p.x === x && p.y === y);
    const pose = (sprite: Phaser.GameObjects.Image | undefined, rotation: number, scale: number) => ({ rotation: sprite?.rotation ?? rotation, scale: sprite ? sprite.displayWidth / TILE : scale, alpha: sprite?.alpha ?? 1, tint: sprite?.tintTopLeft ?? 0xffffff, flipX: sprite?.flipX ?? false, flipY: sprite?.flipY ?? false });
    this.scorePieces = [
      ...c.parts.map(p => ({ x: p.x, y: p.y, src: image(p.type), ...pose(this.entities?.partSprite(p.id), p.rot * Math.PI / 2, 1.2), kind: 'part' as const })),
      ...c.wires.map(w => { const f = wireSprite(maskOf(w.x, w.y, hasWire)); return { x: w.x, y: w.y, src: image(f.frame), ...pose(this.entities?.buildSprite('wire', w.x, w.y), f.turns * Math.PI / 2, 1.02), kind: 'wire' as const }; }),
      ...c.walls.map(w => ({ x: w.x, y: w.y, src: image(wallSprite(w.material, maskOf(w.x, w.y, hasWall), w.x, w.y)), ...pose(this.entities?.buildSprite('wall', w.x, w.y), 0, 1.02), kind: 'wall' as const })),
    ];
    session.practice.set('score-parts');
    session.coach.set(null);
    session.raidAim.set(null);
    session.danger.set(0);
    this.tickPracticeScore(now);
  }

  private tickPracticeScore(now: number): void {
    if (this.scoreStarted === null || !this.raid) return;
    const elapsed = (now - this.scoreStarted) * PRACTICE_SCORE_SPEED;
    const c = session.store.current;
    const total = buildSize(c);
    const stage = elapsed < PRACTICE_SCORE_TIME.time ? 'parts' : elapsed < PRACTICE_SCORE_TIME.veteran ? 'time' : 'veteran';
    const count = stage === 'parts' ? Math.max(1, Math.min(total, Math.floor((elapsed - PRACTICE_SCORE_TIME.lead - 1400) / 110) + 1)) : total;
    const seconds = this.raid.sim.tick / 10;
    session.practiceScore.set({ stage, count, total, seconds, benchmark: PRACTICE_VETERAN_SIZE, elapsed, pieces: this.scorePieces, view: { ...this.camera.current, ...this.camera.size } });
    if (elapsed < PRACTICE_SCORE_TIME.handoff) session.practice.set(stage === 'parts' ? 'score-parts' : stage === 'time' ? 'score-time' : 'score-veteran');
    if (!this.scoreMarked && elapsed >= 650) { this.scoreMarked = true; this.fx?.finishDeaths(); this.fx?.markDeaths(); }
    if (elapsed >= PRACTICE_SCORE_TIME.handoff && session.practice.value !== 'won') this.showResult();
    if (elapsed >= PRACTICE_SCORE_TIME.end) {
      this.scoreStarted = null;
      this.scorePieces = [];
      session.practiceScore.set(null);
      const home = c.house ?? PRACTICE_HOUSE;
      const point = tileToWorld(home.x, home.y);
      this.fx?.celebrate(point.x, point.y, VICTORY_PARTY_MS);
    }
  }

  private practiceTarget(): Tile | null {
    const state = session.practice.value;
    if (state === 'place') return practicePlacement(session.store.current)?.tile ?? null;
    if (state === 'funnel') return practiceFunnelPlacement(session.store.current);
    if (state === 'lever' || state === 'flip') return PRACTICE_LEVER;
    if (state === 'house') return PRACTICE_HOUSE;
    if (state === 'powered' || state === 'overcharge') return PRACTICE_SAW;
    if (state === 'freeze' || state === 'lightning') {
      const z = this.raid?.sim.zombies.filter(z => !z.dead && !z.ext.enter).sort((a, b) => Math.hypot(a.x - 3.5, a.y - 8.5) - Math.hypot(b.x - 3.5, b.y - 8.5))[0];
      return z ? { x: Math.floor(z.x), y: Math.floor(z.y) } : null;
    }
    return null;
  }

  /** Advance only after the real simulation accepts the required ability. */
  private practiceSpells(events: SimEvent[]): void {
    const raid = this.raid;
    if (!raid) return;
    for (const e of events) {
      if (e.type !== 'spell' || e.kind !== session.practice.value) continue;
      const next = e.kind === 'freeze' ? 'lightning' : e.kind === 'lightning' ? 'charge-wait' : 'watch';
      session.practice.set(next);
      raid.paused = next === 'lightning';
      this.publishRaid();
    }
    const saw = raid.sim.parts.find(p => p.x === PRACTICE_SAW.x && p.y === PRACTICE_SAW.y);
    if (!this.wearTaught && session.practice.value === 'watch' && saw && events.some(e => e.type === 'hit' && e.partId === saw.id)) {
      this.wearTaught = true;
      raid.paused = true;
      session.practice.set('trap-wear');
      this.publishRaid();
    }
  }

  private continuePracticeLesson(): void {
    const state = session.practice.value;
    if (state !== 'trap-wear' && state !== 'wire-wear') return;
    session.practice.set(state === 'trap-wear' ? 'wire-wear' : 'watch');
    if (this.raid) this.raid.paused = state === 'trap-wear';
    this.publishRaid();
    this.tickPractice();
  }

  private flipPractice(): void {
    if (session.practice.value !== 'flip') return;
    session.selected.set({ ...PRACTICE_LEVER });
  }
  private endPractice(): void {
    if (session.practice.value !== 'won' || session.practiceScore.value) return;
    session.practiceAt.set(null);
    this.playNight(session.tonight, dayForNight(session.tonight), false, true);
  }

  /** Screen space the HUD covers at the top and bottom, for fitting the lawn. */
  private measureHud(): void {
    const ui = document.getElementById('ui');
    if (!ui) return;
    const box = ui.getBoundingClientRect();
    // (the editor's cards slide in: where they will rest, from their layout, not where they are mid-slide)
    const resting = (el: HTMLElement, side: 'top' | 'bottom') => parseFloat(getComputedStyle(el).getPropertyValue(side)) + el.offsetHeight;
    const topEl = ui.querySelector<HTMLElement>('.topbar, .mk-top');
    const topEdge = !topEl ? 0 : topEl.classList.contains('mk-top') ? resting(topEl, 'top') : topEl.getBoundingClientRect().bottom - box.top;
    let bottomEdge = box.bottom;
    for (const el of ui.querySelectorAll<HTMLElement>('.tray-wrap, .raidbar, .mk-bottom'))
      bottomEdge = Math.min(bottomEdge, el.classList.contains('mk-bottom') ? box.bottom - resting(el, 'bottom') : el.getBoundingClientRect().top);
    const pad = 6;
    this.camera.setInsets({
      top: topEl ? Math.max(0, topEdge + pad) : 0,
      bottom: Math.max(0, box.bottom - bottomEdge + pad),
      left: 0,
      right: 0,
    });
  }

  private on(off: () => void): void {
    this.cleanup.push(off);
  }

  // ---- phases -----------------------------------------------------------------

  /** An open challenge's house, where its map has it. */
  private putHouse(): void {
    const [x, y] = challengeHome(session.challenge.value?.ch.design.map ?? 0);
    session.store.load({ house: { x, y }, parts: [], wires: [], walls: [], nextId: 1 });
  }

  /** Briefing -> Build. */
  private startBuild(): void {
    if (session.phase.value !== 'briefing') return; // (it's moved on meanwhile: another night)
    // (a first night's house is there already, and stays)
    const home = session.fixedHouse && !session.store.current.house ? homeFor(session.night, session.day) : null;
    if (home) session.store.load({ ...session.store.current, house: home });
    session.phase.set('build');
    // ease back out to the whole lawn (after a lost night the camera is still on the wreck)
    this.camera.fitSmooth(this.time.now, RAID_ZOOM_MS);
    // (a challenge has no build clock)
    if (session.mode === 'demo' && !session.challenge.value) session.clock.start();
  }

  // ---- the first-night guide --------------------------------------------------------

  /**
   * The guide's next step (or none), recomputed every frame from the build and the
   * active tool; a step aimed at a lawn tile also gets that tile's screen point,
   * so the finger can sit on it. Finishing the circuit ends the guide for good.
   */
  private updateCoach(): void {
    if (session.practice.value) return; // (it points for itself)
    // (it steps aside while the house is being placed after Fight)
    const on = session.phase.value === 'build' && session.mode === 'demo' && !session.trial && !readFlag('coach-done') && !session.placingHouse.value;
    let step = on ? coachStep(session.day, session.store.current, session.tool.value) : null;
    if (on && step?.id === 'end') {
      // the kit can't finish the guided circuit any more: let them go
      setFlag('coach-done');
      toast(step.text);
      step = null;
    } else if (on && !step) {
      setFlag('coach-done');
      toast("That's a circuit: power, then wire, then a trap");
      sfx.play('powerOn');
    }
    let at: { x: number; y: number } | null = null;
    if (step?.tile) {
      const o = tileToWorld(step.tile.x, step.tile.y);
      const p = worldToScreen(this.camera.current, this.camera.size, o.x, o.y);
      at = { x: Math.round(p.x), y: Math.round(p.y) };
    }
    const cur = session.coach.value;
    const same =
      cur?.step.id === step?.id &&
      cur?.step.slot === step?.slot &&
      cur?.step.tile?.x === step?.tile?.x &&
      cur?.step.tile?.y === step?.tile?.y;
    if (!same) session.coach.set(step ? { step, at } : null);
    this.setCoachAt(step ? at : null);
  }

  /** The guide's on-screen spot, on its own (it changes every frame while the camera moves). */
  private setCoachAt(at: { x: number; y: number; size?: number } | null): void {
    const was = session.coachAt.value;
    if (was?.x !== at?.x || was?.y !== at?.y || was?.size !== at?.size || (!was) !== (!at)) session.coachAt.set(at);
  }

  /**
   * The big button: with no house yet it's for placing that (the house tool is in hand, and
   * the tiles it can go on show); with one, it's Fight, and the raid starts.
   */
  private startRaid(): void {
    if (session.phase.value !== 'build') return;
    if (session.practice.value) {
      if (session.practice.value !== 'fight') return;
      session.practice.set(TEACH_POWERS ? 'raid' : 'watch');
      this.beginRaid(false, { day: session.day, schedule: this.practiceWave() });
      return;
    }
    if (!session.store.current.house) return this.askHouse();
    // Nothing on the lawn would do anything: say so once, and let a second press through.
    const now = performance.now();
    // (a trap on a lever that's off counts: they'll flip it on in the raid)
    const c = session.store.current;
    const leversOn = { ...c, parts: c.parts.map((p) => (p.type === 'latch' ? { ...p, config: { ...p.config, on: 1 } } : p)) };
    if (session.mode === 'demo' && now > this.unpoweredOk && poweredTraps(session.day, leversOn).size === 0) {
      this.unpoweredOk = now + 10_000;
      toast('No power yet. Fight again to go anyway');
      sfx.play('error');
      return;
    }
    this.beginRaid();
  }

  /** The house's tile is to be picked now (once it's down they can fight; if time's up, that begins the night). */
  private askHouse(): void {
    if (session.placingHouse.value) return; // (being picked already)
    if (session.store.current.house) session.store.commit({ ...session.store.current, house: null });
    session.placingHouse.set(true);
    session.selected.set(null);
    session.tool.set('house');
    // the same ease out as the raid's opening: start close on the middle of the lawn, pull back
    const fit = fittedView(this.camera.size);
    const mid = (LAWN_ORIGIN + LAWN_END) / 2;
    this.camera.set({ cx: mid, cy: mid, zoom: fit.zoom * 1.9 });
    this.camera.fitSmooth(this.time.now, RAID_ZOOM_MS);
  }

  private spot: { of: Contraption; at: Tile | null } | null = null;
  /** Somewhere sensible for it, to point at. */
  private homeSpot(): Tile | null {
    if (session.practice.value === 'house') return PRACTICE_HOUSE;
    const c = session.store.current;
    if (this.spot?.of !== c) this.spot = { of: c, at: bestHouseTile((x, y) => !checkHouse(session.day, c, x, y)) };
    return this.spot.at;
  }

  /** Called when the build changes: the house just went down. */
  private houseLanded(): void {
    if (!session.placingHouse.value || !session.store.current.house || session.phase.value !== 'build') return;
    session.placingHouse.set(false);
    if (session.mustPlace || session.mode !== 'demo') return this.beginRaid();
    sfx.play('powerOn');
  }

  /** zoom: the opening pull-back from the house (skipped when the view already eased out to pick the house). */
  /** Every trap, and wire, joined to something that makes power, with the wires standing now. */
  private wiredNow(): ReturnType<typeof wiring> {
    const c = session.store.current;
    const sim = this.raid?.sim;
    const parts = [...c.parts, ...workingFixtures(session.day)];
    return wiring(session.day, { ...c, parts, wires: sim ? c.wires.filter((w) => sim.wire[key(w.x, w.y)]) : c.wires });
  }

  /**
   * A wire snapped: every wire still standing that had power through it, and every trap,
   * that has no way to any now gets the broken-circuit badge (and glows red).
   */
  private findCutOff(): void {
    const sim = this.raid?.sim;
    if (!sim) return;
    const now = this.wiredNow();
    for (const p of [...session.store.current.parts, ...workingFixtures(session.day)]) {
      if (!this.wiredAtStart.traps.has(p.id) || now.traps.has(p.id)) continue;
      this.wiredAtStart.traps.delete(p.id);
      this.fx.cutOff(p.x, p.y);
    }
    for (const k of this.wiredAtStart.wires) {
      if (now.wires.has(k)) continue;
      this.wiredAtStart.wires.delete(k);
      if (!sim.wire[k]) continue;
      this.entities.cut.add(k);
      this.fx.cutOffWire(k % GRID, Math.floor(k / GRID));
    }
    // (one that was cut off, badged, and has now snapped itself)
    for (const k of this.entities.cut)
      if (!sim.wire[k]) {
        this.entities.cut.delete(k);
        this.fx.clearCutOff(k % GRID, Math.floor(k / GRID));
      }
  }

  /** The first of a kind tonight: its name and what it does, across the top. */
  private sight(type: string): void {
    if (type === 'shambler' || this.seen.has(type)) return;
    this.seen.add(type);
    session.sighting.set({ type, id: Date.now() + this.seen.size });
  }

  private beginRaid(zoom = true, practice?: { day: DayConfig; schedule: SpawnEntry[] }): void {
    if (session.phase.value !== 'build') return;
    const { day, store } = session;
    if (!store.current.house) {
      // (never put down for them)
      this.askHouse();
      return;
    }
    session.clock.stop();
    session.selected.set(null);
    // The sandbox spawns by hand, unless a wave is set (the build generator's test run).
    const wave = session.mode === 'sandbox' ? session.sandboxWave.value : 0;
    const raidDay = wave > 0 ? waveDay(day, wave) : day;
    this.raidArgs = [
      practice?.day ?? raidDay,
      store.current,
      practice ? { schedule: practice.schedule, protectHouse: true } : session.mode === 'sandbox' ? { schedule: wave > 0 ? buildSchedule(raidDay.spawns) : [] } : undefined,
      session.watching.value?.run.inputs,
    ];
    this.raid = new RaidRunner(...this.raidArgs);
    this.juice.reset();
    this.fired.clear();
    this.tell('start');
    session.raidSim = this.raid.sim;
    this.wiredAtStart = this.wiredNow();
    this.seen.clear();
    session.sighting.set(null);
    this.resultAt = null;
    session.result.set(null);
    session.phase.set('raid');
    // The raid opens on the house, close, then the camera pulls back smoothly to
    // show the whole clearing as the night comes down and the first ones arrive.
    if (zoom) {
      const h = tileToWorld(store.current.house!.x, store.current.house!.y);
      const fit = fittedView(this.camera.size);
      // the first ones to come: the camera starts over their way in, then swings to the house
      const first = practice || (session.mode === 'sandbox' && wave === 0) ? [] : buildSchedule(raidDay.spawns).slice(0, 6);
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (first.length && !calm && !practice) {
        this.playFightIntro(this.raid, h, first.map((e) => ({ x: Math.round(e.x), y: Math.round(e.y), type: e.type })));
      } else if (first.length && !calm) {
        const g = first.map((e) => tileToWorld(Math.round(e.x), Math.round(e.y)));
        const raid = this.raid;
        this.camera.set({ cx: g.reduce((a, p) => a + p.x, 0) / g.length, cy: g.reduce((a, p) => a + p.y, 0) / g.length, zoom: fit.zoom * 1.5 });
        this.camera.easeTo({ cx: h.x, cy: h.y, zoom: fit.zoom * 2.3 }, this.time.now, 1000, 'in-out');
        this.time.delayedCall(1000, () => this.raid === raid && session.phase.value === 'raid' && this.camera.fitSmooth(this.time.now, RAID_ZOOM_MS));
      } else {
        this.camera.set({ cx: h.x, cy: h.y, zoom: fit.zoom * 2.3 });
        this.camera.fitSmooth(this.time.now + 0, RAID_ZOOM_MS);
      }
    }
    this.publishRaid();
  }

  /**
   * The raid's opening, 4.1 seconds before the first zombie moves: the camera comes back from the house,
   * the four gates light red one by one, 3, 2, 1 with a ring and a harder shake on each beat, then the
   * flash and everyone's in. (The words, bars and numbers are the page's: ui/FightIntro.) Any tap skips it.
   */
  private playFightIntro(raid: RaidRunner, home: { x: number; y: number }, spawns: { x: number; y: number; type: string }[]): void {
    const GO = 4100;
    const fit = fittedView(this.camera.size);
    const t0 = this.time.now;
    // one gate a side (the first place anyone comes in from that way), north, east, south, west
    const side = (p: { x: number; y: number }) => (p.y <= 0 ? 0 : p.x >= GRID - 1 ? 1 : p.y >= GRID - 1 ? 2 : 3);
    const gates: ({ x: number; y: number; type: string } | null)[] = [null, null, null, null];
    for (const s of spawns) gates[side(s)] ??= { ...tileToWorld(s.x, s.y), type: s.type };
    const lit = gates.filter((g): g is { x: number; y: number; type: string } => !!g);
    // (a zombie of the kind that comes, ghostly, at each way in: it fades in and out facing the house)
    const ghosts = lit.map((p) => {
      return zombieFigure(this, p.type, p.x, p.y, Math.atan2(home.y - p.y, home.x - p.x)).setAlpha(0);
    });
    raid.paused = true;
    session.fightIntro.set(t0);
    this.camera.set({ cx: home.x, cy: home.y, zoom: fit.zoom * 2.6 });
    this.camera.fitSmooth(t0, 3600);
    sfx.play('whoosh');
    const g = this.add.graphics().setDepth(DEPTH.fx);
    const beats = [1700, 2500, 3300];
    const done = new Set<number>();
    let over = false;
    const end = () => {
      if (over) return;
      over = true;
      this.introTick = null;
      this.introEnd = null;
      g.destroy();
      ghosts.forEach((z) => z.destroy());
      session.fightIntro.set(null);
      if (this.raid === raid) {
        raid.paused = false;
        if (session.phase.value === 'raid') this.camera.fitSmooth(this.time.now, 500);
      }
    };
    this.introEnd = () => {
      // (a tap: straight in, the flash and the zombies, no more waiting)
      if (this.raid === raid && raid.paused && !done.has(GO)) this.cameras.main.shake(260, 0.008);
      end();
    };
    this.introTick = (now) => {
      if (this.raid !== raid || session.phase.value !== 'raid') return end();
      const e = now - t0;
      g.clear();
      // (each way in: a red glow, and its ghost zombie fading in and out, one gate after another)
      for (const [i, p] of lit.entries()) {
        const start = 600 + i * 250;
        const k = Math.max(0, Math.min(1, (e - start) / 450));
        const gone = 1 - Math.max(0, Math.min(1, (e - GO) / 250));
        const pulse = 0.5 + 0.5 * Math.sin(now / 210 + i * 2);
        const a = k * gone;
        const z = ghosts[i] as Phaser.GameObjects.Container;
        z.setAlpha((0.15 + 0.7 * pulse) * a).setDepth(DEPTH.zombies + p.y);
        for (const part of z.list as Phaser.GameObjects.Image[]) part.setTint(0xcfe6ff);
        if (a > 0) g.fillStyle(0xff3b2c, (0.12 + 0.2 * pulse) * a).fillCircle(p.x, p.y, TILE * (0.9 + 0.3 * pulse));
        if (e >= start && !done.has(i)) {
          done.add(i);
          sfx.play('select', { pitch: 0.8 + i * 0.12, vol: 0.7 });
        }
      }
      // (a ring out from the house on each beat, and a bigger one as they come in)
      const ring = (from: number, ms: number, reach: number, w: number, a: number) => {
        const k = (e - from) / ms;
        if (k > 0 && k < 1) g.lineStyle(w, 0xffffff, a * (1 - k)).strokeCircle(home.x, home.y, TILE * (0.6 + reach * k));
      };
      beats.forEach((b, i) => {
        ring(b, 900, 9, Math.max(3, TILE * 0.12), 0.9);
        if (e >= b && !done.has(100 + i)) {
          done.add(100 + i);
          this.cameras.main.shake(180 + i * 40, 0.002 + i * 0.0018);
          sfx.play('impact', { pitch: 0.85 + i * 0.12, vol: 0.7 + i * 0.15 });
        }
      });
      if (e >= GO) {
        ring(GO, 900, 16, Math.max(5, TILE * 0.2), 1);
        if (!done.has(GO)) {
          done.add(GO);
          raid.paused = false;
          this.cameras.main.shake(320, 0.012);
          sfx.play('impact', { pitch: 1.3, vol: 1.2 });
          sfx.play('wallBreak');
          sfx.play('powerOn');
        }
        if (e >= GO + 1200) end();
      }
    };
  }

  /** The build with only the wires still standing in the raid (for the power glow), the same object till one falls. */
  private standing: { base: Contraption; n: number; c: Contraption } | null = null;
  private standingBuild(raid: RaidRunner): Contraption {
    const base = session.store.current;
    const wires = base.wires.filter((w) => raid.sim.wire[key(w.x, w.y)]);
    if (this.standing?.base !== base || this.standing.n !== wires.length) this.standing = { base, n: wires.length, c: { ...base, wires } };
    return this.standing.c;
  }

  private skipTestRaid(): void {
    if (!session.canTest || session.watching.value || session.practiceScore.value) return;
    if (session.phase.value === 'build' && session.store.current.house) {
      if (session.practice.value === 'fight') this.startRaid();
      else if (!session.practice.value) this.beginRaid(false);
    }
    const raid = this.raid;
    if (!raid || this.skippingRaid === raid || session.phase.value !== 'raid') return;
    this.skippingRaid = raid;
    const tutorial = session.practice.value !== null;
    raid.paused = true;
    session.raidAim.set(null);
    session.sighting.set(null);
    session.coach.set(null);
    const advance = () => {
      if (this.raid !== raid || session.phase.value !== 'raid') {
        if (this.skippingRaid === raid) this.skippingRaid = null;
        return;
      }
      const until = performance.now() + 8;
      const speed = raid.speed;
      raid.speed = 4;
      raid.paused = false;
      while (!raid.done && performance.now() < until) raid.update(100);
      raid.speed = speed;
      raid.paused = true;
      if (!raid.done) {
        requestAnimationFrame(advance);
        return;
      }
      this.after = null;
      this.skippingRaid = null;
      this.breach = null;
      this.breachG?.clear();
      session.replaying.set(false);
      this.camera.fit();
      this.publishRaid();
      if (tutorial) session.practice.set('watch');
      this.showResult();
    };
    requestAnimationFrame(advance);
  }

  /**
   * Rebuild (after a raid). In the demo the night starts over from an empty lawn:
   * no build, no purchases, no repairs, a full clock, straight into building (no
   * briefing). The sandbox keeps your build so you can tweak and rerun it.
   */
  private backToBuild(): void {
    this.endRaidVisuals();
    session.result.set(null);
    session.challengeRun.set(null);
    // (a challenge keeps what was built, to try again)
    if (session.challenge.value) this.camera.fitSmooth(this.time.now, 700);
    else if (session.mode === 'demo') {
      this.clearNight();
      session.clock.start();
    }
    session.phase.set('build');
  }

  private through = false;
  /**
   * Before the world is torn down and loaded again, the loading card fades in over it; `again` (the same call) runs once it's up,
   * and the card stays through the load and fades out after. True: it's on its way, so the caller stops here.
   */
  private cover(again: () => void): boolean {
    if (this.through || typeof document.getElementById !== 'function' || !document.getElementById('ui')) {
      this.through = false;
      return false;
    }
    if (session.veil.value) return true;
    session.veil.set(true);
    window.setTimeout(() => {
      this.through = true;
      again();
      this.through = false;
      session.veil.set(false);
    }, 240);
    return true;
  }

  /** Another night: everything here goes, and the world starts again in its place (through the loader). */
  private playNight(n: number, next: DayConfig, trial: boolean, opening = false): void {
    if (this.cover(() => this.playNight(n, next, trial, opening))) return;
    this.leave();
    session.loadNight(n, next, trial);
    session.openingPending = opening;
    this.scene.start('Boot');
  }

  /** Back to the player's own night, where they left it. */
  private home(): void {
    // (the boss's: what came of it, once they're back; the Watch card, if that's where they were)
    if (this.cover(() => this.home())) return;
    const boss = session.watching.value?.id === 'boss' ? session.bossRaid : null;
    const list = session.watchReturn;
    session.watchReturn = false;
    this.leave();
    session.loadNight(session.tonight, dayForNight(session.tonight), false);
    session.returning = true;
    this.scene.start('Boot');
    if (boss) session.bossDone.set(boss);
    if (list) {
      const off = session.phase.subscribe((p) => {
        if (p === 'boot' || p === 'opening') return;
        off();
        window.setTimeout(() => session.watchList.set(true), 500);
      });
    }
  }

  /** The boss's raid, on the field everyone built. */
  private watchBoss(r: BossRaid): void {
    if (this.cover(() => this.watchBoss(r))) return;
    local.save(watchedBossKey(r.week), true);
    void session.api.markBossSeen(r.week, true).catch(() => {});
    this.leave();
    session.loadBoss(r);
    session.watchBack = true;
    this.scene.start('Boot');
  }

  /** Last night's best build in its card, over tonight (its own scene: nothing here's unloaded). */
  private bestView(s: SavedRun | null): void {
    session.bestReady.set(false);
    if (s) this.scene.launch('BestView', { saved: s });
    else this.scene.stop('BestView');
  }

  /** Tomorrow's night as a design has it (the night's own zombie count, speed and the rest). */
  private madeDay(night: number, d: Design): DayConfig {
    return designedNight(dayForNight(night), { by: session.init?.userName ?? '', design: d });
  }

  /** Making tomorrow: its night, loaded like any other, to be laid out on the lawn. */
  private makeTomorrow(d: Design): void {
    if (this.cover(() => this.makeTomorrow(d))) return;
    const night = session.make.value?.night ?? session.tonight + 1;
    this.leave();
    session.loadNight(night, this.madeDay(night, d), true);
    session.making.set(d);
    session.makerTool.set(`gate:${d.kinds[0] ?? 'shambler'}`);
    this.scene.start('Boot');
  }

  /** A tap on the lawn while making tomorrow: the design changes, and the night with it. */
  private makerTap(t: Tile): void {
    const d = session.making.value;
    if (!d) return;
    const r = tapDesign(d, session.homeNow(), session.makerTool.value, t.x, t.y);
    if (typeof r === 'string') return toast(r);
    if (!r) return;
    session.making.set(r);
    const next = this.madeDay(session.night, r);
    for (const k of Object.keys(session.day)) delete (session.day as unknown as Record<string, unknown>)[k];
    Object.assign(session.day, structuredClone(next));
    this.entities.sync(session.store.current);
    this.drawMakerGates(r);
    sfx.play(r.gates.length > d.gates.length || r.blocks.length > d.blocks.length || (!!r.machine && !d.machine) ? 'place' : 'erase');
  }

  /** Who stands at each way in, while making. */
  private makerFigs: Phaser.GameObjects.Container[] = [];
  /** While making, with a zombie picked: the edge tiles they can come out of glow. */
  private makerShade: Phaser.GameObjects.Graphics | null = null;
  private makerShadeFor = '';
  private shadeMaker(time: number): void {
    const d = session.making.value;
    const on = !!d && session.makerTool.value.startsWith('gate:');
    const sig = on ? String(session.night) : '';
    if (sig !== this.makerShadeFor) {
      this.makerShadeFor = sig;
      this.makerShade ??= this.add.graphics().setDepth(DEPTH.zombies - 1);
      this.makerShade.clear();
      if (on)
        for (let y = 0; y < GRID; y++)
          for (let x = 0; x < GRID; x++) {
            if (x !== 0 && y !== 0 && x !== GRID - 1 && y !== GRID - 1) continue;
            const o = tileOrigin(x, y);
            this.makerShade.fillStyle(0xffd34d, 0.5).fillRect(o.x + 2, o.y + 2, TILE - 4, TILE - 4);
            this.makerShade.lineStyle(4, 0xfff1a8, 1).strokeRect(o.x + 3, o.y + 3, TILE - 6, TILE - 6);
          }
    }
    // (a slow breath)
    this.makerShade?.setAlpha(0.85 + 0.15 * Math.sin(time / 380));
  }

  private drawMakerGates(d: Design | null): void {
    for (const f of this.makerFigs) f.destroy();
    const gates = d?.gates ?? [];
    // (each facing the way it'll walk: a few steps along its path to the house)
    const lines = gates.length ? this.guides.routes(session.store.current, gates.map((g) => ({ x: g.x, y: g.y }))) : [];
    this.makerFigs = gates.map((g, i) => {
      const w = tileToWorld(g.x, g.y);
      const line = lines[i] ?? [];
      const to = line[Math.min(3, line.length - 1)];
      const face = to && Math.hypot(to.x - w.x, to.y - w.y) > 1 ? Math.atan2(to.y - w.y, to.x - w.x) : Math.atan2(GRID / 2 - g.y, GRID / 2 - g.x);
      return zombieFigure(this, g.type, w.x, w.y, face);
    });
  }

  /** Done making: back to tonight. */
  private endMaking(published: string | null): void {
    session.making.set(null);
    this.drawMakerGates(null);
    // (a challenge's lawn has its own card to come back to)
    if (!session.draft.value) session.madeNow.set(published);
    this.home();
  }

  /** Someone's raid, on its night. */
  private watch(s: SavedRun, back = false): void {
    if (this.cover(() => this.watch(s, back))) return;
    this.leave();
    session.loadRun(s);
    session.watchBack = back;
    this.scene.start('Boot');
  }

  /** Tells the server a raid of tonight's began or ended (first tries, stars, the streak). */
  private tell(stage: 'start' | 'end'): void {
    if (session.mode !== 'demo' || session.trial || session.watching.value || session.practice.value || !this.raid) return;
    local.save('played', 1);
    const rankedRerun = session.canTest && session.rankedRerun.value;
    if (stage === 'end' && rankedRerun) session.rankedRerun.set(false);
    if (stage === 'end') session.savingRaid.set(true);
    const on = session.loads;
    void session.api
      .run({ run: session.runOf(this.raid.inputs), stage, veteran: session.isVeteran, peeked: session.peeked, rankedRerun })
      .then((r) => {
        if (stage !== 'end' || !r?.me || session.loads !== on) return;
        const was = session.me.value;
        if (Number(was?.adminRevision ?? 0) > Number(r.me.adminRevision ?? 0)) return;
        // (the night's first win, only)
        if (was && !was.won && r.me.won && r.me.streak > 0) session.streakUp.set({ from: was.streak, to: r.me.streak });
        session.me.set(r.me);
      }).finally(() => { if (stage === 'end' && session.loads === on) session.savingRaid.set(false); });
  }

  /** Everything of this night's goes. */
  private leave(): void {
    session.keepNight();
    this.bestView(null);
    session.bestFrame.set(null);
    session.savingRaid.set(false);
    this.endRaidVisuals();
    session.watchList.set(false);
    session.sharing.set(false);
    session.boardOpen.set(false);
    session.partsOpen.set(false);
    session.bossOpen.set(false);
    session.bossDone.set(null);
    session.yard.set(null);
    session.practice.set(null);
    session.practiceAt.set(null);
    session.result.set(null);
    session.picking.set(false);
    session.placingHouse.set(false);
    session.warp.set(false);
    session.toast.set(null);
    session.sighting.set(null);
    session.selected.set(null);
    session.tool.set('select');
    session.tutorial.set(null);
    session.coach.set(null);
    session.phase.set('boot');
  }

  /** Start over: an empty night, back to the briefing. */
  private restart(keepKit = false): void {
    this.endRaidVisuals();
    session.result.set(null);
    const picks = session.draftPicks.value;
    this.clearNight();
    // (a new draft has the parts they have now)
    if (!keepKit && !session.trial) {
      session.useCurrentRunRules();
      session.setLevel(session.ownLevel, session.ownGot, session.ownUnlocked);
    }
    // same kit: the draft's picks stay, so the briefing goes straight to the inventory
    if (keepKit) session.draftPicks.set(picks);
    session.clock.stop();
    // (the lawn comes back to the middle behind the card)
    this.camera.fitSmooth(this.time.now, 700);
    // (a challenge goes straight back to building, with its house down)
    if (session.challenge.value) this.putHouse();
    session.challengeRun.set(null);
    session.phase.set(session.mode === 'sandbox' || session.challenge.value ? 'build' : 'briefing');
  }

  private clearNight(): void {
    session.store.load({ house: null, parts: [], wires: [], walls: [], nextId: 1 });
    session.repaired.set([]);
    session.cleared.set([]);
    session.draftPicks.set([]);
    session.kitBonus.set({});
    session.tutorial.set(null);
    session.selected.set(null);
    session.tool.set('select');
    session.clock.reset(session.buildTime);
  }

  private endRaidVisuals(): void {
    this.whyOn(false);
    for (const o of this.idleTags) o.destroy();
    this.idleTags = [];
    session.raidAim.set(null);
    session.streakUp.set(null);
    this.breach = null;
    this.after = null;
    this.breachG?.clear();
    session.replaying.set(false);
    // un-freeze (the result screen paused everything)
    this.tweens.resumeAll();
    this.time.paused = false;
    this.raid = null;
    session.raidSim = null;
    this.resultAt = null;
    session.raid.set(null);
    session.danger.set(0);
    this.zombies.clear();
    this.fx.clear();
    this.entities.houseSprite()?.clearTint().setScale(PART_SCALE).setAngle(0);
  }

  /** Danger 0..1 from the nearest zombie on the lawn: 0 at DANGER_FAR tiles or more, 1 at the door. */
  private updateDanger(): void {
    const st = this.raid?.sim;
    let d = Infinity;
    if (st && st.outcome === 'running') {
      const hx = st.house.x + 0.5;
      const hy = st.house.y + 0.5;
      for (const z of st.zombies)
        if (!z.dead && !z.ext.enter) d = Math.min(d, Math.hypot(z.x - hx, z.y - hy));
    } else if (st?.outcome === 'lost' && st.stats.breachBy !== null) d = 0;
    const raw = Math.max(0, Math.min(1, (DANGER_FAR - d) / (DANGER_FAR - 0.6)));
    const q = Math.round(raw * 20) / 20;
    if (q !== session.danger.value) session.danger.set(q);
  }

  /**
   * Heartbeat while zombies are near the house: a "lub-dub" every beat. Each thump
   * kicks the camera in a touch (and the second, weaker one ~170ms later), with a
   * small shake; the night overlay flashes red on the same beat (session.beat).
   * Faster and harder the closer they are (~55 bpm far, ~110 bpm at the door).
   */
  private heartbeat(time: number): void {
    const d = session.danger.value;
    if (d <= 0 || session.phase.value !== 'raid' || this.raid?.done) {
      this.nextBeat = 0;
      return;
    }
    if (this.nextBeat === 0) this.nextBeat = time;
    if (time < this.nextBeat) return;
    const period = 1100 - 560 * d;
    this.nextBeat = time + period;
    const thump = (strength: number) => {
      this.camera.punch(this.time.now, 0.006 + 0.022 * d * strength);
      this.cameras.main.shake(110, (0.0006 + 0.0028 * d) * strength);
    };
    thump(1);
    sfx.play('heartbeat', { vol: 0.5 + 0.5 * d });
    session.beat.set(session.beat.value + 1);
    this.time.delayedCall(170, () => {
      if (session.danger.value > 0) thump(0.55);
    });
  }

  private publishRaid(): void {
    const r = this.raid;
    if (!r) return session.raid.set(null);
    session.raid.set({
      speed: r.speed,
      paused: r.paused,
      seconds: r.sim.tick / 10,
      alive: r.sim.zombies.length,
      killed: r.sim.stats.killed,
      spells: { ...r.sim.spells },
      overCool: r.sim.overCool,
      combos: r.sim.stats.combos,
      stone: this.stoneLeft(),
      spare: { ...r.sim.spare },
    });
  }

  private stoneLeft(): number | null {
    const guns = shotsLeft(this.entities.placedParts, this.raid?.sim ?? null);
    return guns.length ? guns.reduce((n, m) => n + (m.worn ? 0 : m.left), 0) : null;
  }

  private sandboxSpawn(where: 'selected' | 'random'): void {
    if (!this.raid || session.mode !== 'sandbox') return toast('Start the raid first');
    let t = where === 'selected' ? session.selected.value : null;
    if (!t) {
      const ring = edgeTiles();
      t = ring[Math.floor(Math.random() * ring.length)] ?? { x: 0, y: 0 };
    }
    spawnZombie(this.raid.sim, 'shambler', t.x, t.y, undefined, { walkIn: true });
  }

  /** Pointer info for a client (page) point over the canvas, or null if it's not over the canvas. */
  private pointerAt(cx: number, cy: number): PointerInfo | null {
    const canvas = this.game.canvas;
    if (document.elementFromPoint(cx, cy) !== canvas) return null;
    const r = canvas.getBoundingClientRect();
    const screen = { x: cx - r.left, y: cy - r.top };
    const world = this.camera.toWorld(screen.x, screen.y);
    return { screen, world, tile: pickTile(world.x, world.y) };
  }

  // ---- hearing parts up close -------------------------------------------------------

  /**
   * Zoomed in well past the fitted view, you hear what's working near the middle
   * of the screen: live wire humming, saws whirring, tesla coils crackling. The
   * closer the zoom and the more of them, the louder (fades out as you zoom back).
   */
  private listenNearby(): void {
    const v = this.camera.current;
    const fit = fittedView(this.camera.size).zoom;
    // squared so zooming back out is clearly quieter
    const near = Math.max(0, Math.min(1, (v.zoom / fit - 1.5) / 1.3)) ** 2;
    if (near <= 0 || (session.phase.value !== 'build' && session.phase.value !== 'raid')) {
      sfx.setNearby(0, 0, 0);
      return;
    }
    // what's within a few tiles of the centre (fixed on the lawn, so zooming out doesn't pull more in)
    const reach = TILE * 3;
    const close = (x: number, y: number) => {
      const c = tileToWorld(x, y);
      const d = Math.hypot(c.x - v.cx, c.y - v.cy);
      return d < reach ? 1 - d / reach : 0;
    };
    const sim = this.raid?.sim ?? null;
    const powerC = sim ? sim.powerC : this.entities.previewData?.powerC;
    let hum = 0;
    for (const w of session.store.current.wires) if ((powerC?.[key(w.x, w.y)] ?? 0) > 0) hum += close(w.x, w.y);
    let saw = 0;
    let zap = 0;
    const lit = new Set(this.entities.previewData?.leverPowered ?? []);
    for (const p of this.entities.placedParts) {
      const sp = sim?.parts.find((q) => q.id === p.id);
      const on = sp ? sp.active : lit.has(p.id);
      if (!on) continue;
      if (p.type === 'saw_blade') saw += close(p.x, p.y);
      if (p.type === 'tesla_coil') zap += close(p.x, p.y);
    }
    sfx.setNearby(near * Math.min(1, hum / 3), near * Math.min(1, saw), near * Math.min(1, zap));
  }

  // ---- the circuit, made visible --------------------------------------------------

  /** Raid: a plate or battery firing sends a pulse down its wires to the traps. */
  private surgeFromSources(events: readonly SimEvent[], time: number): void {
    const sim = this.raid?.sim;
    if (!sim) return;
    for (const e of events) {
      if (e.type !== 'partFired') continue;
      const p = sim.parts.find((q) => q.id === e.partId);
      if (!p || !hasPartDef(p.type) || partDef(p.type).kind !== 'trigger') continue;
      const actionAt = new Set(sim.parts.filter((q) => hasPartDef(q.type) && partDef(q.type).kind !== 'trigger').map((q) => key(q.x, q.y)));
      this.surge.start(p, (k) => sim.wire[k] === 1, (k) => actionAt.has(k), time);
    }
  }

  /** Build: a lever just started powering a trap: the power runs out to it, with a "thunk-zzzt". */
  private surgeNewlyPowered(c: Contraption): void {
    const lit = new Set(this.entities.previewData?.leverPowered ?? []);
    const fresh = [...lit].filter((id) => !this.poweredBefore.has(id));
    this.poweredBefore = lit;
    if (!fresh.length) return;
    const wires = new Set(c.wires.map((w) => key(w.x, w.y)));
    const freshAt = new Set(this.entities.placedParts.filter((p) => fresh.includes(p.id)).map((p) => key(p.x, p.y)));
    for (const lever of c.parts.filter((p) => p.type === 'latch' && (p.config?.on ?? 0) > 0)) this.surge.start(lever, (k) => wires.has(k), (k) => freshAt.has(k), this.time.now);
    sfx.play('powerOn');
  }

  // ---- tools ------------------------------------------------------------------

  private applyTool(): void {
    const building = session.phase.value === 'build';
    const id = building ? session.tool.value : 'select';
    const env: ToolEnv = {
      day: session.day,
      store: session.store,
      rot: () => session.rot.value,
      select: (t) => {
        // making tomorrow: a tap lays out the night
        if (session.making.value) return void (t && this.makerTap(t));
        // aiming a spell or Overcharge: this tap casts it
        if (session.phase.value === 'raid' && session.raidAim.value && t && !session.watching.value) return this.cast(t);
        if (session.phase.value === 'raid' && t && this.mend(t)) return;
        // the practice: the lever's the only thing to touch
        if (session.practice.value) {
          if (t && t.x === PRACTICE_SAW.x && t.y === PRACTICE_SAW.y) {
            if (session.practice.value === 'powered') session.practice.set('house');
          }
          if (t && t.x === PRACTICE_LEVER.x && t.y === PRACTICE_LEVER.y) this.flipPractice();
          return;
        }
        // picking the house's tile: nothing else gets selected
        if (session.placingHouse.value) return;
        // the night's over (won or lost): the field is just a picture now
        if (session.phase.value === 'result' || (session.phase.value === 'raid' && this.raid?.done)) {
          session.selected.set(null);
          return;
        }
        // in the raid only your parts have anything to show: an empty tile selects nothing
        if (session.phase.value === 'raid' && t && !session.store.current.parts.some((p) => p.x === t.x && p.y === t.y)) {
          session.selected.set(null);
          return;
        }
        const cur = session.selected.value;
        session.selected.set(t && cur && t.x === cur.x && t.y === cur.y ? null : t);
      },
      toast,
      putAway: () => session.tool.set('select'),
      pickingHouse: () => session.placingHouse.value,
      houseStays: () => session.fixedHouse,
      guideTile: () => {
        // (the tutorial's wire is one drag along its row, held there by the guided run: no one-square guide)
        if (session.practice.value) return session.practice.value === 'place' && id === 'wire' ? null : this.practiceTarget();
        const st = session.coach.value?.step;
        return st && (st.id === 'connect' || st.id === 'placeTrap') && st.tile ? st.tile : null;
      },
    };
    this.tool = createTool(id, env);
    // (only while building: in a raid, a drag pans the view and never picks a part up)
    if (!building) this.tool = { ...this.tool, capturesDrag: false, capturesDragAt: () => false };
    if (session.practice.value) {
      const guided = this.tool;
      let wallRun: Tile[] | null = null;
      // (the walls and the wire are each laid in one drag along their run)
      const guidedRun = (): Tile[] | null =>
        id === 'wall:wood' && session.practice.value === 'funnel' ? practiceFunnelRun(session.store.current)
        : id === 'wire' && session.practice.value === 'place' ? practiceWireRun(session.store.current)
        : null;
      const wallPointer = (p: PointerInfo): PointerInfo => {
        const start = wallRun![0]!;
        const end = wallRun![wallRun!.length - 1]!;
        const raw = p.tile ?? worldToTile(p.world.x, p.world.y);
        return { ...p, tile: { x: Math.max(Math.min(start.x, end.x), Math.min(Math.max(start.x, end.x), raw.x)), y: Math.max(Math.min(start.y, end.y), Math.min(Math.max(start.y, end.y), raw.y)) } };
      };
      this.router.setTool({ ...guided, capturesDrag: false,
        capturesDragAt: p => !!guidedRun()?.some(t => t.x === p.tile?.x && t.y === p.tile.y),
        onDragStart: p => {
          wallRun = guidedRun();
          if (wallRun) guided.onDragStart?.(wallPointer(p));
        },
        onDragMove: p => { if (wallRun) guided.onDragMove?.(wallPointer(p)); },
        onDragEnd: p => {
          if (wallRun) { guided.onDragMove?.(wallPointer(p)); guided.onDragEnd?.(wallPointer(p)); }
          wallRun = null;
          this.tickPractice();
        },
        onCancel: () => { wallRun = null; guided.onCancel?.(); },
        onTap: p => {
        // (the view is still easing in: the square is on the move, so a tap now would land on the wrong tile)
        if (this.camera.easing) return;
        const target = this.practiceTarget();
        if (session.practice.value === 'house' && p.tile && p.tile.x < 7) return toast('Place your house behind the saws');
        // (one tile left is a tap, as it says: only a longer gap needs the drag)
        if (id === 'wire' && PRACTICE_WIRES.filter(w => !session.store.current.wires.some(q => q.x === w.x && q.y === w.y)).length > 1) return toast('Drag along the line');
        if (target && (!p.tile || p.tile.x !== target.x || p.tile.y !== target.y)) return toast('Tap where the hand is pointing');
        guided.onTap?.(p);
        this.tickPractice();
      } });
      return;
    }
    // Double-tap a placed part to turn it (any tool, including right after placing it).
    const base = this.tool;
    // a drag that starts on suggested wire lays wire along it, as the wire tool would
    const wire = createTool('wire', { ...env, guideTile: () => null });
    let laying = false;
    this.tool = {
      ...base,
      capturesDragAt: (p) => this.suggestedAt(p.tile) || (base.capturesDragAt ? base.capturesDragAt(p) : base.capturesDrag),
      onDragStart: (p) => {
        laying = building && this.suggestedAt(p.tile);
        (laying ? wire : base).onDragStart?.(p);
      },
      onDragMove: (p) => (laying ? wire : base).onDragMove?.(p),
      onDragEnd: (p) => {
        const put = session.tool.value;
        const was = this.suggestFor;
        (laying ? wire : base).onDragEnd?.(p);
        // (what was in hand stays there, and it goes on being suggested)
        if (laying) {
          session.tool.set(put);
          this.suggestFor = was;
        }
        laying = false;
      },
      onCancel: () => {
        (laying ? wire : base).onCancel?.();
        laying = false;
      },
      onTap: (p) => {
        if (this.tapGate(p)) return;
        if (this.laySuggested(p)) return;
        // (it comes back if this tap puts a part down, or picks one)
        this.suggestFor = null;
        if (!this.doubleTapRotate(p)) base.onTap?.(p);
      },
      ghost: (t) => laying ? wire.ghost(t) : (this.suggest.tap(t).length || (t && id.startsWith('part:') && [...session.store.current.parts, ...session.store.current.wires].some((q) => q.x === t.x && q.y === t.y)) ? null : base.ghost(t)),
    };
    this.router.setTool(this.tool);
  }

  /** The first night's raid: the usual ways in, with a taste of tonight's own zombies. */
  private practiceWave(): SpawnEntry[] {
    return practiceSchedule(dayForNight(session.tonight).spawns.zombies.map((z) => z.type));
  }

  /** Tonight's wave, while building (for its arrows on the lawn's edges). */
  private gateSpawns() {
    if (session.phase.value !== 'build' || session.mode !== 'demo' || session.placingHouse.value) return null;
    return session.practice.value ? this.practiceWave() : session.day.spawns;
  }

  /** Just after a part or wall is put down: every way in shows its path for a moment. */
  private showAllPaths(): void {
    if (this.gateSpawns()) this.pathTap = { i: -1, at: this.time.now };
  }

  /** A tap on a way in's arrow shows the path from it. */
  private tapGate(p: PointerInfo): boolean {
    const spawns = this.gateSpawns();
    const i = spawns ? this.guides.gateAt(spawns, p.world.x, p.world.y) : -1;
    if (i < 0) return false;
    this.pathTap = { i, at: this.time.now };
    sfx.play('select');
    return true;
  }

  private suggestedAt(t: Tile | null): boolean {
    return this.suggestFor !== null && session.tool.value !== 'erase' && this.suggest.tap(t).length > 0;
  }

  /** A tap on wire that's suggested lays it. */
  private laySuggested(p: PointerInfo): boolean {
    const tiles = session.phase.value === 'build' && this.suggestFor !== null && session.tool.value !== 'erase' ? this.suggest.tap(p.tile) : [];
    if (!tiles.length) return false;
    const why = session.store.apply((c) => placeWires(session.day, c, tiles));
    if (why) toast(why);
    return true;
  }

  private lastTap: { x: number; y: number; at: number } | null = null;

  /** Second tap on the same tile within 320ms: turn the rotatable part there. */
  private doubleTapRotate(p: PointerInfo): boolean {
    const t = p.tile;
    const now = performance.now();
    const last = this.lastTap;
    this.lastTap = t ? { x: t.x, y: t.y, at: now } : null;
    if (!t || !last || last.x !== t.x || last.y !== t.y || now - last.at > 320 || session.phase.value !== 'build') return false;
    const part = session.store.current.parts.find((q) => q.x === t.x && q.y === t.y);
    if (!part || !hasPartDef(part.type) || !partDef(part.type).rotatable) return false;
    session.store.apply((c) => rotatePart(c, part.id, ((part.rot + 1) % 4) as Rot));
    session.selected.set({ x: t.x, y: t.y });
    this.lastTap = null;
    return true;
  }

  private rotate(): void {
    const toolId = session.tool.value;
    if (toolId.startsWith('part:')) {
      session.rot.set(((session.rot.value + 1) % 4) as Rot);
      return;
    }
    const sel = session.selected.value;
    const part = sel && session.store.current.parts.find((p) => p.x === sel.x && p.y === sel.y);
    if (!part) return;
    if (!hasPartDef(part.type) || !partDef(part.type).rotatable) return toast("This part doesn't rotate");
    session.store.apply((c) => rotatePart(c, part.id, ((part.rot + 1) % 4) as Rot));
  }

  /** The first time in a real night that a trap wears out or a wire breaks, a short line says so (once each, ever). */
  private wearHints(events: SimEvent[]): void {
    if (session.practice.value || session.mode !== 'demo' || session.watching.value || session.challenge.value) return;
    const once = (flag: string): boolean => {
      try {
        if (localStorage.getItem(flag) === '1') return false;
        localStorage.setItem(flag, '1');
      } catch {
        // storage blocked: it just shows each time
      }
      return true;
    };
    for (const e of events) {
      if (e.type === 'worn') {
        const p = this.raid?.sim.parts.find((q) => q.id === e.partId);
        if (p && once('holdout-hint-worn')) this.fx.note('Traps wear out', p.x + 0.5, p.y + 0.5);
      } else if (e.type === 'wireBroken' && once('holdout-hint-wire')) this.fx.note('Wires wear and break', e.x + 0.5, e.y + 0.5);
    }
  }

  // ---- frame ------------------------------------------------------------------

  override update(time: number, delta: number): void {
    const t = time / 1000;
    const phase = session.phase.value;
    const px = 1 / this.cameras.main.zoom; // one device pixel in world units
    const dpr = (this.registry.get('viewport') as ViewportSize).dpr;

    this.camera.tick(time);
    this.quality.frame(this.game.loop.rawDelta);
    this.light.update(duskAt(phase, session.mode, session.clock.left.value, session.day.buildSeconds), delta);
    // the clock ran out: the night starts now (once the house is down)
    if (phase === 'build' && !session.adminOpen.value && !session.testClockHeld.value && session.clock.tick()) {
      if (session.store.current.house) this.beginRaid();
      else this.askHouse();
    }

    if (session.practice.value && !this.skippingRaid && !this.goalBeatOn) this.tickPractice();
    if (this.raid) {
      // (hit-stop and slow-mo only in a live night: never in practice, a replay or a skip)
      const live = !this.why && !this.after && !this.skippingRaid;
      // (the freeze and slow-mo bend the raid clock: only at normal speed, and not in the tutorial, which runs on it)
      const normal = this.raid.speed === 1 && !session.practice.value;
      const events = this.raid.update(live && normal ? delta * this.juice.scale(time) : delta);
      if (session.practice.value) this.practiceSpells(events);
      if (events.length && live) this.wearHints(events);
      if (events.length) {
        this.fx.consume(events, time);
        this.juice.consume(events, this.raid.sim, time, live, normal);
      }
      soundForEvents(events, this.raid.sim);
      if (!this.why && events.some((e) => e.type === 'wireBroken')) this.findCutOff();
      if (!this.why) for (const e of events) if (e.type === 'spawn') this.sight(e.zombieType);
      // (what ran at all tonight: a trap that never once got power is the one marked idle at the end)
      if (!this.why) for (const p of this.raid.sim.parts) if (p.active) this.fired.add(p.id);
      if (this.why && this.raid.done) {
        this.why.again ??= time + 1600;
        if (time >= this.why.again) this.replayWhy();
      }
      this.surgeFromSources(events, time);
      this.runAfter(time, delta);
      const shown = this.after?.sim ?? this.breach?.sim;
      this.zombies.update(shown ?? this.raid.sim, shown ? Math.min(1, (this.after?.acc ?? this.breach?.acc ?? 0) / 100) : this.raid.alpha, t);
      if (phase !== 'result') this.updateDanger();
      // The raid clock runs smoothly between sim steps (interpolated), in tenths.
      const rt = Math.round(this.raid.sim.tick - 1 + (this.raid.done ? 1 : this.raid.alpha)) / 10;
      if (rt >= 0 && rt !== session.raidTime.value) session.raidTime.set(rt);
      if (phase !== 'result') this.heartbeat(time);
      if (this.raid.sim.tick !== this.told && (events.length || this.raid.sim.tick % 5 === 0)) {
        this.told = this.raid.sim.tick;
        this.publishRaid();
      }
      // (the tutorial's won: straight to the same big win as any night)
      if (this.raid.done && phase === 'raid' && session.practice.value === 'watch') this.showResult();
      if (this.raid.done && phase === 'raid' && !session.practice.value) {
        if (this.raid.sim.outcome === 'lost' && this.raid.sim.stats.breachBy !== null) this.runBreach(time, delta);
        else if (time >= this.juice.holdUntil) {
          if (this.resultAt === null && this.raid.sim.outcome === 'won') {
            this.resultAt = time + VICTORY_SHOT_MS + VICTORY_ZOOM_MS + (session.watching.value ? 0 : VICTORY_PARTY_MS);
            // The end-card photo: the camera closes in on the build (just enough to hold
            // all of it), with a little skull wherever one died and none of them left on
            // the field (the last ones' death squash included). Then it pulls back out
            // over the whole lawn for the celebration.
            session.selected.set(null);
            session.raidAim.set(null);
            this.fx.finishDeaths();
            this.fx.markDeaths();
            this.victoryShot = null;
            const frame = this.buildFrame();
            this.camera.easeTo(this.frameView(frame), this.game.loop.time, VICTORY_FRAME_MS);
            this.time.delayedCall(VICTORY_SHOT_MS, () => {
              this.lawnShot(frame, (src) => (this.victoryShot = src));
              this.time.delayedCall(80, () => this.camera.fitSmooth(this.game.loop.time, VICTORY_ZOOM_MS, 0.72));
            });
            const h = session.store.current.house;
            const at = tileToWorld(h?.x ?? GRID >> 1, h?.y ?? GRID >> 1);
            // (not for someone else's)
            if (!session.watching.value) this.time.delayedCall(VICTORY_SHOT_MS + VICTORY_ZOOM_MS - 250, () => this.fx.celebrate(at.x, at.y, VICTORY_PARTY_MS));
          }
          this.resultAt ??= time + RESULT_DELAY_MS;
          if (time >= this.resultAt) this.showResult();
        }
      }
    }
    this.drawCoachDim();
    this.shadeMaker(time);
    this.fx.update(time);
    if (this.whyShow && this.raid) this.whyShow.update(t, this.raid.sim.tick - 1 + this.raid.alpha);
    this.beatTick?.(this.time.now);
    this.introTick?.(this.time.now);
    this.surge.update(time);
    this.shells.update(this.entities.placedParts, this.raid?.sim ?? null, phase === 'build' || phase === 'raid');
    if (phase === 'result') sfx.setNearby(0, 0, 0);
    else this.listenNearby();
    // (at a low zoom a world pixel is a fraction of a screen pixel: the overlap grows so it's always about two screen pixels)
    const overlap = Math.min(24, Math.max(1, 2 / Math.max(0.05, this.camera.current.zoom)));
    if (Math.abs(overlap - this.seamOverlap) > 0.05) {
      this.seamOverlap = overlap;
      for (const m of this.mapImgs) m.img.setDisplaySize(m.w + overlap, m.h + overlap);
    }
    this.ambient.update(t, this.light.level);
    this.juice.update(time, phase === 'raid' || phase === 'result' ? (this.after?.sim ?? this.raid?.sim ?? null) : null, phase === 'result' ? 'result' : phase);
    this.entities.update(t, this.after?.sim ?? this.raid?.sim ?? null, this.after ? Math.min(1, this.after.acc / 100) : this.raid && !this.raid.done ? this.raid.alpha : 1);
    if (this.raid && !this.raid.done) this.fx.storm(time);
    this.guides.draw({
      strengths: !session.simple,
      time: t,
      px: px * dpr,
      building: phase === 'build',
      raiding: phase === 'raid' && !!this.raid && !this.raid.done,
      sel: session.selected.value,
      c: phase === 'raid' && this.raid ? this.standingBuild(this.raid) : session.store.current,
      parts: this.entities.placedParts,
      preview: this.entities.previewData,
      tool: phase === 'build' ? session.tool.value : 'select',
      hover: this.hover?.tile ?? null,
      rot: session.rot.value,
      showPaths: session.mode === 'sandbox' && session.showPaths.value,
      spawns: this.gateSpawns(),
      // (the tutorial shows every way in and its path all the time)
      // (an open challenge's maker says whether its paths show: all the time, or not at all)
      pathFor: session.practice.value || session.making.value || session.challenge.value?.ch.paths ? { i: -1, k: 0 } : session.challenge.value ? null : this.pathTap ? { i: this.pathTap.i, k: (this.time.now - this.pathTap.at) / PATH_SHOW_MS } : null,
      placing: session.challenge.value?.ch.paths === false ? false : phase === 'build' && !!this.hover?.tile && /^(part|wall):/.test(session.tool.value),
      housing: phase === 'build' && session.placingHouse.value,
      coachTile: session.coach.value?.step.tile ?? null,
      tutorial: !!session.practice.value,
      funnelRun: session.practice.value === 'funnel' ? practiceFunnelRun(session.store.current) : session.practice.value === 'place' && session.tool.value === 'wire' ? practiceWireRun(session.store.current) : null,
    });

    const placing = phase === 'build' && session.placingHouse.value;
    const free = (x: number, y: number) => (!session.practice.value || x === PRACTICE_HOUSE.x && y === PRACTICE_HOUSE.y) && !checkHouse(session.day, session.store.current, x, y);
    const over = this.hover?.tile;
    this.housing.draw(placing ? free : null, session.store.current, placing && !(over && free(over.x, over.y)) ? this.homeSpot() : null, t);
    const p = this.suggestFor;
    this.suggest.draw(session.store.current, phase === 'build' && p !== null && session.mode === 'demo' && !session.making.value && !session.practice.value && !session.coach.value && !session.placingHouse.value && session.tool.value !== 'erase' ? p : null, t);

    // Ghost preview (build only), hover and selection outlines.
    const ghostTile = this.hover?.tile ?? null;
    const tutorialGhost = !session.practice.value || this.router.gesture === 'toolDrag' || !!ghostTile && occupantAt(session.day, session.store.current, ghostTile.x, ghostTile.y).kind === 'empty';
    this.ghost.draw(phase === 'build' && tutorialGhost ? (this.tool?.ghost(ghostTile) ?? null) : null, px * dpr);
    this.hoverG.clear();
    const ht = this.hover?.tile;
    if (ht && (phase !== 'build' || session.tool.value === 'select')) {
      const o = tileOrigin(ht.x, ht.y);
      this.hoverG.fillStyle(0xffffff, 0.12).fillRect(o.x, o.y, TILE, TILE);
      this.hoverG.lineStyle(2 * dpr * px, 0xffffff, 0.55).strokeRect(o.x, o.y, TILE, TILE);
    }
    // Aiming a spell: where it would land, before you tap (lightning's strike, freeze's ice and chill)
    const aim = phase === 'raid' ? session.raidAim.value : null;
    if (ht && (aim === 'lightning' || aim === 'freeze')) {
      const c = tileOrigin(ht.x, ht.y);
      const cx = c.x + TILE / 2;
      const cy = c.y + TILE / 2;
      const pulse = 0.5 + 0.5 * Math.sin(t * 5);
      if (aim === 'lightning') {
        const r = SPELLS.lightning.radius * TILE;
        this.hoverG.fillStyle(0xfff1a0, 0.12 + 0.06 * pulse).fillCircle(cx, cy, r);
        this.hoverG.lineStyle(3 * dpr * px, 0xffe066, 0.85).strokeCircle(cx, cy, r);
      } else {
        const r = SPELLS.freeze.radius * TILE;
        const R = SPELLS.freeze.chillRadius * TILE;
        this.hoverG.fillStyle(0xbfeeff, 0.07 + 0.04 * pulse).fillCircle(cx, cy, R);
        this.hoverG.lineStyle(2 * dpr * px, 0xdff8ff, 0.5).strokeCircle(cx, cy, R);
        this.hoverG.fillStyle(0x9fe8ff, 0.16 + 0.08 * pulse).fillCircle(cx, cy, r);
        this.hoverG.lineStyle(3 * dpr * px, 0xeaffff, 0.9).strokeCircle(cx, cy, r);
      }
    }
    // Selection: a white tile that breathes (bright, fade, bright), and the part on it glows.
    const sel = session.selected.value;
    this.entities.highlight(sel, t);
    if (sel) {
      // A rock (or anything bigger than a tile) selects its whole block.
      const f = footprint(session.day, sel);
      const o = tileOrigin(f.x, f.y);
      const W = TILE * f.w;
      const H = TILE * f.h;
      const pulse = 0.5 + 0.5 * Math.sin(t * 4.2);
      this.hoverG.fillStyle(0xffffff, 0.08 + 0.14 * pulse).fillRect(o.x, o.y, W, H);
      this.hoverG.lineStyle(9 * dpr * px, 0xffffff, 0.08 + 0.14 * pulse).strokeRect(o.x - 2, o.y - 2, W + 4, H + 4);
      this.hoverG.lineStyle(3 * dpr * px, 0xffffff, 0.55 + 0.45 * pulse).strokeRect(o.x, o.y, W, H);
    }
    this.publishSelectionAnchor(sel);
    this.publishCardHint();
    this.updateCoach();


    const v = this.camera.current;
    this.debug.update({
      fps: this.game.loop.actualFps,
      zoom: v.zoom,
      dpr,
      view: v,
      screen: this.camera.size,
      tile: this.hover?.tile ?? null,
      world: this.hover?.world ?? null,
      entities: this.children.length,
      gesture: `${this.router.gesture}${this.router.handMode ? ' (hand)' : ''} / ${phase}`,
      api: `${session.api.mode}${session.init?.userName ? ` as ${session.init.userName}` : ''}`,
    });
  }

  /**
   * Until the player opens a part's card, the newest placed part gets a bubble
   * saying it can be tapped: published here as a screen point over that part.
   */
  private publishCardHint(): void {
    let h: { x: number; y: number } | null = null;
    const sel = session.selected.value;
    const parts = session.store.current.parts;
    if (sel && parts.some((p) => p.x === sel.x && p.y === sel.y) && !session.cardHintDone.value) {
      session.cardHintDone.set(true);
      setFlag('seen-card-hint');
    }
    const last = parts[parts.length - 1];
    if (session.phase.value === 'build' && !session.cardHintDone.value && !sel && last && !session.tutorial.value && !session.coach.value && !session.placingHouse.value) {
      const o = tileOrigin(last.x, last.y);
      const p = worldToScreen(this.camera.current, this.camera.size, o.x + TILE / 2, o.y);
      h = { x: Math.round(p.x), y: Math.round(p.y) };
    }
    const cur = session.cardHint.value;
    if (h === cur || (h && cur && h.x === cur.x && h.y === cur.y)) return;
    session.cardHint.set(h);
  }

  /** Where the selected tile is on screen, for the part card that floats above it. */
  private publishSelectionAnchor(sel: Tile | null): void {
    let a: { x: number; y: number; size: number } | null = null;
    if (sel) {
      const f = footprint(session.day, sel);
      const o = tileOrigin(f.x, f.y);
      const v = this.camera.current;
      const p = worldToScreen(v, this.camera.size, o.x + (TILE * f.w) / 2, o.y);
      const size = Math.round(TILE * f.h * v.zoom);
      // Panned (or zoomed) so the selection is off screen: drop it, and its card.
      const scr = this.camera.size;
      if (p.x < 0 || p.x > scr.w || p.y + size < 0 || p.y > scr.h) {
        session.selected.set(null);
        return;
      }
      a = { x: Math.round(p.x), y: Math.round(p.y), size };
    }
    const cur = session.selAnchor.value;
    if (a === cur || (a && cur && a.x === cur.x && a.y === cur.y && a.size === cur.size)) return;
    session.selAnchor.set(a);
  }

  /** While the guide asks for the plate to be placed: everything but the lawn darkens. */
  private drawCoachDim(): void {
    const on = session.phase.value === 'build' && session.coach.value?.step.id === 'placeSensor';
    if (!on) {
      this.coachDim?.clear();
      return;
    }
    const g = (this.coachDim ??= this.add.graphics().setDepth(DEPTH.fx + 900));
    g.clear();
    // a frame (the band between two squares round the lawn) filled at one alpha
    const frame = (inner: number, outer: number, a: number) => {
      const i0 = LAWN_ORIGIN - inner;
      const i1 = LAWN_END + inner;
      const o0 = LAWN_ORIGIN - outer;
      const o1 = LAWN_END + outer;
      g.fillStyle(0x05070a, a);
      g.fillRect(o0, o0, o1 - o0, i0 - o0); // top
      g.fillRect(o0, i1, o1 - o0, o1 - i1); // bottom
      g.fillRect(o0, i0, i0 - o0, i1 - i0); // left
      g.fillRect(i1, i0, o1 - i1, i1 - i0); // right
    };
    // the shade deepens from nothing at the lawn's edge to dark over ~220px (eased)
    const BANDS = 16;
    const SPAN = 220;
    for (let i = 0; i < BANDS; i++) {
      const t = (i + 1) / BANDS;
      frame((SPAN * i) / BANDS, (SPAN * (i + 1)) / BANDS, 0.72 * t * t * (3 - 2 * t));
    }
    frame(SPAN, 8000, 0.72);
  }

  /** Casts the aimed raid action at a tile (Overcharge: on the trap there). */
  /** A tap on a wall that's been hit (or knocked down) in the raid mends it, with a spare block of what it was. */
  private mend(t: Tile): boolean {
    const raid = this.raid;
    if (!raid || raid.done || session.watching.value || session.practice.value || this.why) return false;
    const st = raid.sim;
    const k = key(t.x, t.y);
    const mat = st.wallMat[k] ?? st.wallWas[k];
    if (!mat || (st.wallHp[k] ?? 0) >= WALL_HP[mat]) return false;
    if (st.spare[mat] <= 0) {
      toast(`No ${mat} left`);
      sfx.play('error');
      return true;
    }
    st.commands.push({ kind: 'mend', x: t.x, y: t.y });
    return true;
  }

  private cast(t: Tile): void {
    const aim = session.raidAim.value;
    const raid = this.raid;
    if (!aim || !raid || raid.done) return;
    if (session.practice.value) {
      const target = this.practiceTarget();
      if (aim !== session.practice.value || raid.sim.commands.length) return;
      if (!target || t.x !== target.x || t.y !== target.y) return toast('Tap the glowing target');
      raid.paused = false;
    }
    session.raidAim.set(null);
    if (aim === 'overcharge') {
      const p = raid.sim.parts.find((q) => q.x === t.x && q.y === t.y && hasPartDef(q.type) && partDef(q.type).kind === 'action');
      if (!p) return toast('Tap one of your traps to overcharge it');
      raid.sim.commands.push({ kind: 'overcharge', partId: p.id });
      return;
    }
    raid.sim.commands.push({ kind: aim, x: t.x + 0.5, y: t.y + 0.5 });
  }

  /**
   * Once a raid's over (and, if they got in, once the house comes down), the night goes on
   * behind the result: traps spin, zombies come, though nothing in it counts any more.
   */
  private after: { sim: SimState; acc: number } | null = null;

  private runAfter(time: number, delta: number): void {
    const raid = this.raid;
    if (!raid?.done || session.practice.value) return;
    // (lost: they stay where they were; played on, they'd all pile onto the house and twitch there)
    if (raid.sim.outcome === 'lost') return;
    if (!this.after) {
      this.after = { sim: snapshot(raid.sim), acc: 0 };
      // (nobody new comes: they'd only pile up)
      this.after.sim.scheduleIdx = this.after.sim.schedule.length;
    }
    const a = this.after;
    a.acc += Math.min(delta, 100);
    while (a.acc >= 100) {
      a.acc -= 100;
      a.sim.outcome = 'running';
      a.sim.stats.breachBy = null;
      const ev = step(a.sim);
      this.fx.consume(ev.filter((e) => e.type === 'hit' || e.type === 'death' || e.type === 'blast'), time);
    }
  }

  /** One frame of the breach sequence (see `breach`). */
  private runBreach(time: number, delta: number): void {
    const raid = this.raid;
    if (!raid) return;
    const id = raid.sim.stats.breachBy as number;
    if (!this.breach) {
      this.breach = { stage: 'wait', at: time + 450, sim: null, acc: 0, endTick: raid.sim.tick, id };
      return;
    }
    const b = this.breach;
    if (b.stage === 'wait') {
      if (time < b.at) return;
      // rewind ~3.5s (to the last snapshot at or before then) and play it back slowly
      const from = [...raid.snapshots].reverse().find((s) => s.tick <= b.endTick - 35) ?? raid.snapshots[0];
      if (!from || !from.zombies.some((z) => z.id === b.id)) {
        b.stage = 'collapse';
        b.at = time;
        this.fx.collapseHouse();
        sfx.play('houseDestroyed');
        return;
      }
      b.sim = snapshot(from);
      b.stage = 'replay';
      session.replaying.set(true);
      sfx.play('whoosh');
      return;
    }
    if (b.stage === 'replay' && b.sim) {
      b.acc += delta; // real speed
      while (b.acc >= 100 && b.sim.tick < b.endTick - 1 && b.sim.outcome === 'running') {
        const ev = step(b.sim);
        this.fx.consume(ev.filter((e) => e.type === 'hit' || e.type === 'death' || e.type === 'blast'), time);
        b.acc -= 100;
      }
      // follow the zombie that got in, close up; it glows red
      const z = b.sim.zombies.find((q) => q.id === b.id);
      if (z) {
        const a = Math.min(1, b.acc / 100);
        const wx = tileUnitToWorld(z.px + (z.x - z.px) * a);
        const wy = tileUnitToWorld(z.py + (z.y - z.py) * a);
        const v = this.camera.current;
        const want = fittedView(this.camera.size).zoom * 2.1;
        this.camera.set({ cx: v.cx + (wx - v.cx) * 0.12, cy: v.cy + (wy - v.cy) * 0.12, zoom: v.zoom + (want - v.zoom) * 0.08 });
        const view = this.zombies.get(b.id);
        if (view && !view.root.getData('glow')) {
          const fx = view.root.postFX?.addGlow(0xff2b22, 6, 0, false, 0.12, 12);
          if (fx) {
            view.root.setData('glow', fx);
            this.tweens.add({ targets: fx, outerStrength: { from: 2, to: 10 }, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
          }
        }
      }
      if (b.sim.tick >= b.endTick - 1 || b.sim.outcome !== 'running') {
        const view = this.zombies.get(b.id);
        if (view) {
          const fx = view.root.getData('glow');
          if (fx) this.tweens.killTweensOf(fx);
          view.root.postFX?.clear();
        }
        b.stage = 'collapse';
        b.at = time;
        session.replaying.set(false);
        this.fx.collapseHouse();
        sfx.play('houseDestroyed');
        const h = tileToWorld(this.raid!.sim.house.x, this.raid!.sim.house.y);
        const v = this.camera.current;
        this.camera.set({ cx: h.x, cy: h.y, zoom: v.zoom });
      }
      return;
    }
    if (b.stage === 'collapse' && time >= b.at + 1900) this.showResult();
  }

  /**
   * The build's frame for the end-card photo (world px): every part, wire, wall and
   * the house, with a margin, at least a few tiles across, widened to the card's 4:3.
   * A build that spreads over the whole lawn gets the whole lawn.
   */
  private buildFrame(): { x: number; y: number; w: number; h: number } {
    const c = session.store.current;
    const tiles = [...c.parts, ...c.wires, ...c.walls, ...(c.house ? [c.house] : [])];
    let x0 = GRID;
    let y0 = GRID;
    let x1 = 0;
    let y1 = 0;
    for (const t of tiles) {
      x0 = Math.min(x0, t.x);
      y0 = Math.min(y0, t.y);
      x1 = Math.max(x1, t.x + 1);
      y1 = Math.max(y1, t.y + 1);
    }
    if (!tiles.length) [x0, y0, x1, y1] = [0, 0, GRID, GRID];
    const m = 0.8; // tiles of margin round it
    let w = Math.max(5, x1 - x0 + 2 * m) * TILE;
    let h = Math.max(4, y1 - y0 + 2 * m) * TILE;
    if (w / h < 4 / 3) w = (h * 4) / 3;
    else h = (w * 3) / 4;
    const cx = LAWN_ORIGIN + ((x0 + x1) / 2) * TILE;
    const cy = LAWN_ORIGIN + ((y0 + y1) / 2) * TILE;
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }

  /** A view that holds the frame on screen as large as it fits. */
  private frameView(f: { x: number; y: number; w: number; h: number }): { cx: number; cy: number; zoom: number } {
    const s = this.camera.size;
    return { cx: f.x + f.w / 2, cy: f.y + f.h / 2, zoom: Math.min(s.w / f.w, s.h / f.h, 1.5) };
  }

  /**
   * The end-card photo: the given world rect (4:3), drawn there and then with the camera
   * looking right at it, whatever the player's own view, the screen's size, or a resize in
   * the middle of it all (the frame that's shown is drawn after, from the player's view).
   */
  private lawnShot(f: { x: number; y: number; w: number; h: number }, done: (src: string) => void): void {
    const r = this.game.renderer;
    const cam = this.cameras.main;
    const view = this.frameView(f);
    const dpr = (this.registry.get('viewport') as ViewportSize).dpr;
    // (the photo has its own night over it)
    this.light.hide();
    this.camera.look(view);
    // where the rect is on the canvas (device px)
    const k = view.zoom * dpr;
    const w = f.w * k;
    const h = f.h * k;
    const left = (cam.width - w) / 2;
    const top = (cam.height - h) / 2;
    r.snapshot((img) => {
      if (!(img instanceof HTMLImageElement)) return;
      const out = document.createElement('canvas');
      out.width = 800;
      out.height = 600;
      const ctx = out.getContext('2d');
      if (!ctx) return done(img.src);
      ctx.drawImage(img, left, top, w, h, 0, 0, out.width, out.height);
      done(out.toDataURL('image/jpeg', 0.88));
    });
    r.preRender();
    this.game.scene.render(r);
    r.postRender();
    this.camera.look();
  }

  /** "What went wrong?": the result steps aside, and it's shown on the lawn (false: back to the result). */
  private whyOn(on: boolean): void {
    this.whyShow?.destroy();
    this.whyShow = null;
    this.zombies.lift(null);
    if (this.why) {
      // (back to how the raid ended)
      this.raid = this.why.real;
      this.after = this.why.after;
      this.breach = this.why.breach;
      this.why = null;
    }
    session.showingWhy.set(false);
    const r = this.raid;
    if (!on || !r || session.phase.value !== 'result' || !this.raidArgs) return;
    const wrong = r.wrong();
    this.whyShow = new WhyShow(this, wrong, session.store.current, this.entities.placedParts);
    // the raid again, for real, from a little before the one that got in came on
    const from = wrong.path.length ? Math.max(0, (wrong.path[0]?.t ?? 0) - 30) : Math.max(0, r.sim.tick - 200);
    this.why = { real: r, after: this.after, breach: this.breach, from, again: null };
    this.after = null;
    this.breach = null;
    this.replayWhy();
    if (r.sim.stats.breachBy !== null) this.zombies.lift(r.sim.stats.breachBy, WhyShow.TOP + 10);
    session.showingWhy.set(true);
    const f = this.whyShow.frame;
    const v = this.frameView(f);
    this.camera.easeTo({ ...v, zoom: v.zoom * 0.86 }, this.game.loop.time, 700);
    sfx.play('whoosh');
  }

  /** The replay, (re)started: run on quietly to where it's shown from, then at the show's speed. */
  private replayWhy(): void {
    if (!this.why || !this.raidArgs) return;
    const [day, c, opts] = this.raidArgs;
    const rr = new RaidRunner(day, c, opts, this.why.real.inputs);
    while (rr.sim.tick < this.why.from && !rr.done) rr.update(STEP_MS);
    rr.speed = (WHY_STEPS / 10) as 2;
    this.raid = rr;
    this.why.again = null;
  }

  private showResult(): void {
    const r = this.raid;
    if (!r) return;
    if ((session.practice.value === 'watch' || session.practice.value === 'score-veteran') && r.sim.outcome === 'won') {
      session.completePractice();
      session.result.set({ outcome: 'won', reason: 'cleared', killed: r.sim.stats.killed, spawned: r.sim.stats.spawned, seconds: r.sim.tick / 10, size: buildSize(session.store.current), ...(this.victoryShot ? { shot: this.victoryShot } : {}) });
      this.victoryShot = null;
      session.practice.set('won');
      session.practiceAt.set(null);
      session.danger.set(0);
      session.phase.set('result');
      sfx.setAmbience('none');
      sfx.play('win');
      return;
    }
    const lost = r.sim.outcome === 'lost';
    const kept = !lost ? this.victoryShot : null;
    this.victoryShot = null;
    const near = lost && !session.challenge.value ? nearMiss(r.sim) : null;
    const nearest = session.nearest.get(session.night) ?? 0;
    if (near) session.nearest.set(session.night, Math.max(nearest, near.pct));
    const outcome = lost ? 'lost' : 'won';
    // (the boss's raid isn't a build of anyone's: no stars or size for it)
    const run = session.mode === 'demo' && session.watching.value?.id !== 'boss' ? session.runOf(session.watching.value?.run.inputs ?? r.inputs) : null;
    const size = buildSize(session.store.current);
    const veteran = session.isVeteran;
    session.result.set({
      outcome,
      reason: lost ? (r.sim.stats.breachBy !== null ? 'breach' : 'timeout') : 'cleared',
      killed: r.sim.stats.killed,
      spawned: r.sim.stats.spawned,
      seconds: r.sim.tick / 10,
      ...(kept ? { shot: kept } : {}),
      ...(near ? { near: { ...near, best: nearest > 0 && near.pct > nearest } } : {}),
      ...(run ? { run, size, veteran, stars: veteran ? 0 : starsForRun(run, { outcome, size }) } : {}),
    });
    this.tell('end');
    this.tellChallenge(lost, r.inputs);
    if (!lost && session.mode === 'demo' && !session.watching.value) this.tagIdle();
    session.rookie = false;
    session.phase.set('result');
    session.danger.set(0);
    sfx.setAmbience('none');
    sfx.play(lost ? 'lose' : 'win');
  }

  /** An open challenge's raid is over: a win is told to the server, which plays it again and counts it. */
  private tellChallenge(lost: boolean, inputs: RunInput[]): void {
    const c = session.challenge.value;
    if (!c) return;
    session.challengeRun.set(null);
    if (lost) return;
    const on = session.loads;
    void session.api.challengeRun(c.id, { build: structuredClone(session.store.current), inputs: structuredClone(inputs) as RunInput[] }).then((r) => {
      if (session.loads === on) session.challengeRun.set(r ?? false);
    });
  }

  /** After a win: every trap that never hit anything gets a little "idle" badge (it could go). */
  private tagIdle(): void {
    for (const p of session.store.current.parts) {
      if (!hasPartDef(p.type) || partDef(p.type).kind !== 'action' || p.type === 'piston' || this.fired.has(p.id)) continue;
      const at = tileToWorld(p.x, p.y);
      // a small dark pill over it: it never got power tonight
      const word = this.add.text(0, 0, 'No power', { fontFamily: 'system-ui, sans-serif', fontSize: '18px', fontStyle: '900', color: '#ffffff' }).setOrigin(0.5).setResolution(2);
      const w = word.width + 22;
      const pill = this.add.graphics();
      pill.fillStyle(0x0d1116, 0.35).fillRoundedRect(-w / 2 + 2, -15 + 3, w, 30, 15);
      pill.fillStyle(0x25282c, 0.92).fillRoundedRect(-w / 2, -15, w, 30, 15);
      pill.lineStyle(2, 0xff6a5a, 1).strokeRoundedRect(-w / 2, -15, w, 30, 15);
      const tag = this.add.container(at.x, at.y - TILE * 0.62, [pill, word]).setDepth(DEPTH.fx + 120).setScale(0);
      this.tweens.add({ targets: tag, scale: 1, duration: 260, delay: 400 + this.idleTags.length * 90, ease: 'Back.easeOut' });
      this.idleTags.push(tag);
    }
  }

  // ---- keys -------------------------------------------------------------------

  private onKey(e: KeyboardEvent): void {
    if (session.adminOpen.value) return;
    if (session.practice.value) {
      // the guided night exposes only the next required action: the slot's own number key picks it (as the hotbar shows)
      const k = /^[0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey ? (e.key === '0' ? 9 : Number(e.key) - 1) : -1;
      if (k >= 0 && this.practiceSlot && hotbarTools(session.day, session.mode)[k] === this.practiceSlot) {
        session.tool.set(this.practiceSlot);
        e.preventDefault();
      }
      return;
    }
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const ctrl = e.ctrlKey || e.metaKey;
    // (nothing but the house while it's being placed)
    const building = session.phase.value === 'build' && !session.placingHouse.value;
    if (ctrl && e.key.toLowerCase() === 'z') {
      if (building && !session.practice.value) (e.shiftKey ? session.store.redo() : session.store.undo());
    } else if (ctrl && e.key.toLowerCase() === 'y') {
      if (building && !session.practice.value) session.store.redo();
    } else if (ctrl) {
      return;
    } else {
      switch (e.key) {
        case '`':
          this.debug.toggle();
          break;
        case 'f':
        case 'F':
        case '0':
          this.camera.fit();
          break;
        case '+':
        case '=':
          this.camera.zoomBy(1.25);
          break;
        case '-':
        case '_':
          this.camera.zoomBy(0.8);
          break;
        case 'r':
        case 'R':
          if (building) this.rotate();
          break;
        case 'e':
        case 'E':
          if (building) session.tool.set('erase');
          break;
        case 'w':
        case 'W':
          if (building) session.tool.set('wire');
          break;
        case 'Escape':
          session.raidAim.set(null);
          if (session.placingHouse.value && session.mustPlace) break;
          session.placingHouse.set(false);
          session.tool.set('select');
          session.selected.set(null);
          break;
        case 'Enter':
          if (building) this.startRaid();
          break;
        default: {
          // Hotbar: 1..9, 0 pick a slot; pressing the active slot's key puts it away.
          if (!building || !/^[0-9]$/.test(e.key)) return;
          const i = e.key === '0' ? 9 : Number(e.key) - 1;
          const id = hotbarTools(session.day, session.mode)[i];
          if (!id) return;
          session.tool.set(session.tool.value === id ? 'select' : id);
        }
      }
    }
    e.preventDefault();
  }

  /** ?gallery: every baked frame laid out on the lawn, to check the asset pipeline. */
  private showGallery(): void {
    const frames = [
      ...this.textures.get(TEX.structures).getFrameNames().map((f) => [TEX.structures, f] as const),
      ...this.textures.get(TEX.parts).getFrameNames().map((f) => [TEX.parts, f] as const),
    ].sort((a, b) => a[1].localeCompare(b[1]));
    let i = 0;
    for (const [tex, frame] of frames) {
      const x = i % GRID;
      const y = Math.floor(i / GRID);
      if (y >= GRID) break;
      const c = tileToWorld(x, y);
      this.add.image(c.x, c.y, tex, frame).setScale(SPRITE_SCALE).setDepth(DEPTH.parts + c.y);
      i++;
    }
    console.info(`gallery: ${i} of ${frames.length} frames shown`);
  }
}

/** The valid tile closest to the lawn's centre. */
function bestHouseTile(ok: (x: number, y: number) => boolean): Tile | null {
  let best: Tile | null = null;
  let bestD = Infinity;
  const mid = (GRID - 1) / 2;
  for (let y = 0; y < GRID; y++)
    for (let x = 0; x < GRID; x++) {
      if (edgeDistance(x, y) < 2 || !ok(x, y)) continue;
      const d = (x - mid) ** 2 + (y - mid) ** 2;
      if (d < bestD) {
        bestD = d;
        best = { x, y };
      }
    }
  return best;
}
