// The DOM UI over the canvas. Reads the session; calls session.actions.

import { AbilityDemo } from './AbilityDemo';
import { outro } from './outro';
import { TutorialReward } from './TutorialReward';
import { AdminPanel } from './AdminPanel';
import { wearCrack } from '../render/wearCracks';
import { practiceFunnelRun } from '../core/practice';
import { MapIntro, PLACE_NAME } from './MapIntro';
import { StreakLost } from './StreakLost';
import { DuelWon, HowToBeat, Knock, SawButton, Street, loadDuels } from './Duels';
import { Blueprint, REAL_AT } from './Blueprint';
import { BossAutoRaid, BossBuild, BossDone, bossWaits, loadBoss, hasWatchedBoss } from './Boss';
import { Face } from './Face';
import { PartLive, PartTry } from './MiniLawn';
import { Yard } from './Yard';
import { StreakFire } from './StreakFire';
import { BuildMap } from './BuildMap';
import { houseRun } from '../core/houseRun';
import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { configurePart } from '@shared/build/rules';
import { INLET_STRENGTH, hasPartDef, inletMax, partDef, powerMul, powerPreview, zombieDef } from '@shared/sim';

import { useObs } from '../core/observable';
import type { CoachStep } from '../core/coach';
import { clearRock, readFlag, repairFixture, session, setFlag, toast } from '../core/session';
import { FIXTURE_ID_BASE, fixtureAt, workingFixtures } from '@shared/build/fixtures';
import { covers, obstacleYield } from '@shared/build/rocks';
import { WAVE_MAX, WAVE_MAX_KIND, dayForNight, nextNightAt, nightDate, nightWith, variantOf } from '@shared/demo/days';
import type { DayConfig } from '@shared/types/day';
import { type Contraption, emptyContraption } from '@shared/types/build';
import { HOUSE } from '@shared/demo/house';
import { SHARE_MAX, shareOf, shareText } from '@shared/share';
import type { RaidResult } from '../core/session';
import { RUN_VERSION, type Run, parSize, playRun, scoreFor, starsFor, twoStarSize } from '@shared/run';
import { challengeLine, isImproved, targetOf, undefeated } from '@shared/challenge';
import { ASKS, CRATES, MAX_LEVEL, PART_ORDER, draftAt, foundAt, foundOf, lockedFrom } from '@shared/unlocks';
import type { Board, SavedRun, WatchItem, WatchList } from '@shared/types/api';
import { buildSize, generateDefence } from '@shared/build/generate';
import { demoDay } from '@shared/demo/demoDay';
import { BALL_CHAINS, ballChain } from '@shared/sim/parts/wrecking_ball';
import { sfx } from '../core/audio';
import { duskAt } from '../render/nightLight';
import type { Draft, DraftOffer, Pick } from '@shared/build/draft';
import {
  IconErase,
  IconFit,
  IconSelect,
  IconSound,
  IconMinus,
  IconPause,
  IconPlay,
  IconPlus,
  IconRedo,
  IconRotate,
  IconUndo,
  icon,
  IconTrophy,
  IconVote,
  IconParts,
  IconCrown,
  IconClose,
  IconHome,
  IconDuel,
  IconShare,
  IconSkull,
  IconClockFace,
} from './icons';
import { hotbarGroups, hotbarTools, slotKey } from './slots';

export function App() {
  const phase = useObs(session.phase);
  const placing = useObs(session.placingHouse);
  const picking = useObs(session.picking);
  const listing = useObs(session.watchList);
  const sharing = useObs(session.sharing);
  const boardOpen = useObs(session.boardOpen);
  const partsOpen = useObs(session.partsOpen);
  const streetOpen = useObs(session.streetOpen);
  const bossOpen = useObs(session.bossOpen);
  const practice = useObs(session.practice);
  useEffect(() => {
    if (session.api.mode !== 'reddit' || !session.init?.userName || phase === 'boot') return;
    let disposed = false;
    let pending = false;
    const refresh = async () => {
      if (pending || document.hidden || session.savingRaid.value) return;
      pending = true;
      const cur = session.me.value;
      try {
        const me = await session.api.refreshStanding(cur?.adminRevision ?? '');
        if (!disposed && me && session.me.value?.adminRevision === cur?.adminRevision) {
          if (session.mode === 'demo' && (me.assignedNight ?? session.calendarTonight) !== session.tonight) {
            if (['briefing', 'result'].includes(session.phase.value) && !session.practice.value) location.reload();
          } else session.me.set(me);
        }
      } catch {
        // A temporary disconnect is retried on the next poll.
      } finally { pending = false; }
    };
    const timer = window.setInterval(refresh, 15_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [phase === 'boot', session.init?.userName]);
  useEffect(() => {
    const splash = document.getElementById('boot-splash');
    if (!splash || phase === 'boot' || splash.dataset.exiting) return;
    if (phase !== 'opening' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      splash.remove();
      return;
    }
    splash.dataset.exiting = 'true';
    splash.setAttribute('aria-hidden', 'true');
    splash.style.pointerEvents = 'none';
    splash.querySelector('i')?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 210, fill: 'forwards' });
    splash.querySelector('img')?.animate([
      { opacity: 1, transform: 'translateY(0) scale(1)' },
      { opacity: 1, transform: 'translateY(-8px) scale(1.02)', offset: .28 },
      { opacity: 0, transform: 'translateY(-32px) scale(1.08)' },
    ], { duration: 640, easing: 'cubic-bezier(.22,.65,.26,1)', fill: 'forwards' });
    const veil = splash.animate([{ backgroundColor: '#12161b' }, { backgroundColor: '#12161b00' }],
      { duration: 720, easing: 'cubic-bezier(.48,0,.30,1)', fill: 'forwards' });
    void veil.finished.then(() => splash.remove(), () => splash.remove());
  }, [phase]);
  if (phase === 'boot') return null;
  return (
    <>
      {(phase === 'opening' || phase === 'build' || phase === 'raid' || phase === 'result') && <NightFx />}
      {phase !== 'opening' && phase !== 'result' && <TopBar />}
      {phase === 'opening' && <MapIntro />}
      {phase === 'briefing' && <Briefing />}
      {phase === 'build' && !placing && (!practice || ['inlet', 'lever', 'funnel'].includes(practice)) && <Tray />}
      {phase === 'build' && !practice && <HousePrompt />}
      {phase === 'build' && !practice && <CoachSpotlight />}
      {phase === 'raid' && !session.watching.value && !practice?.startsWith('score-') && <RaidActions />}
      <TutorialScore />
      {phase === 'raid' && session.watching.value && (
        <button class="watch-back" onClick={() => session.actions.home()}>
          <IconHome />
          {homeLabel()}
        </button>
      )}
      {phase === 'raid' && !practice && <Sighting />}
      <ReplayBars />
      {(phase === 'build' || phase === 'raid') && (!practice || practice.startsWith('card-') || practice === 'flip') && <Inspector />}
      {phase === 'build' && !practice && <InletCard />}
      {phase === 'build' && !practice && <RockCard />}
      {phase === 'build' && !practice && <CardHint />}
      {(phase === 'build' || phase === 'raid') && <CoachFinger />}
      {phase === 'build' && !practice && <CoachSkip />}
      {phase === 'build' && session.mode === 'demo' && !practice && <TimeWarning />}
      {phase === 'raid' && !practice?.startsWith('score-') && <RaidBar />}
      {phase === 'result' && <Result />}
      {session.mode === 'sandbox' && (phase === 'build' || phase === 'raid') && <SandboxPanel />}
      {picking && <NightPicker />}
      {listing && <WatchBuilds />}
      {sharing && <ShareResult />}
      {boardOpen && <Leaderboard />}
      {partsOpen && <Parts />}
      {practice && !practice.startsWith('score-') && phase !== 'opening' && phase !== 'result' && <TutorialFocus />}
      {phase === 'build' && practice === 'fight' && <div class="tray-wrap tutorial-fight"><div class="fight-dock"><div class="fight-steps two"><FightButton /></div></div></div>}
      <StreakLost />
      {streetOpen && <Street />}
      {bossOpen && <BossBuild />}
      <Yard />
      <BossDone />
      <BossAutoRaid />
      <StreakFire />
      <DuelWon />
      <Knock />
      <Crates />
      <Toast />
      <AdminPanel winningBuild={phase === 'build' && !practice && !placing ? <VeteranButton /> : null} />
    </>
  );
}

/** What a hotbar slot is, as a coloured tag plus a few words (shown above the hotbar). */
function slotKind(id: string, hasHouse: boolean): { tag: string; cls: string; text: string } | null {
  if (id === 'select') return { tag: 'Select', cls: 'k-neutral', text: 'tap to pick, drag to move' };
  if (id === 'erase') return { tag: 'Remove', cls: 'k-neutral', text: 'tap or drag over things' };
  if (id === 'house') return { tag: 'Home', cls: 'k-home', text: hasHouse ? 'drag it to move' : 'place it first' };
  if (id === 'wire') return { tag: 'Connect', cls: 'k-connect', text: session.simple ? 'carries power' : 'carries power, −1 strength a tile' };
  if (id.startsWith('wall:')) return { tag: 'Defense', cls: 'k-defense', text: 'blocks zombies, they path round' };
  const type = id.slice(5);
  if (!hasPartDef(type)) return null;
  const d = partDef(type);
  if (type === 'battery') return { tag: 'Power', cls: 'k-power', text: 'stored power, switch it on in the raid' };
  if (type === 'latch') return { tag: 'Power', cls: 'k-power', text: 'a lever: flip it on for power' };
  if (d.kind === 'trigger') return { tag: 'Power', cls: 'k-power', text: 'a sensor, makes power when zombies trip it' };
  if (d.kind === 'chip') return { tag: 'Logic', cls: 'k-logic', text: type === 'latch' ? 'a switch with memory' : 'shapes power on its way' };
  if (type === 'piston') return { tag: 'Steer', cls: 'k-steer', text: 'pushes zombies, needs power' };
  return { tag: 'Attack', cls: 'k-attack', text: session.simple ? 'deals damage, needs power' : `deals damage, needs power ${d.needs}+` };
}

/** Each part's numbers, for the parts page. */
/** A part's numbers, as three tiles: what it is, short. */
const STATS: Record<string, [string, string][]> = {
  saw_blade: [['Damage', '60/s'], ['Wears', 'Mostly on hits'], ['Hits', 'Its tile']],
  latch: [['Runs', 'Any number'], ['Flip it', 'Any time'], ['Powers', 'Wire + beside']],
  pressure_plate: [['Runs', '1 trap'], ['When', 'Stepped on'], ['Holds', '3s after']],
  spike_floor: [['Damage', '35/s'], ['Slows', 'By half'], ['Saw beside', '+25%']],
  battery: [['Lasts', '8s, once'], ['Switch on', 'In the raid'], ['Runs', 'Any number']],
  flame_vent: [['Damage', '30/s'], ['Reach', '3 tiles'], ['Burn', '10/s for 2s']],
  crusher: [['Damage', '120'], ['Needs', 'A plate'], ['Reset', '2.2s']],
  tesla_coil: [['Damage', '70'], ['Reach', '2.5 tiles'], ['Every', '1.5s']],
  mortar: [['Damage', '90'], ['Reach', '5 tiles'], ['Each shot', '1 stone']],
  delay: [['Waits', '0.5 to 2s'], ['Sends', 'Full power'], ['Or', 'Blinks']],
  piston: [['Push', '2 tiles'], ['Stun', '1s'], ['Damage', '10 to 30']],
  wrecking_ball: [['Damage', '70 to 110'], ['Reach', '1.5 to 3.5'], ['Wind-up', '2.4 to 3.8s']],
};

/** A part's numbers, as tiles. */
function StatTiles(p: { type: string }) {
  const rows = STATS[p.type];
  if (!rows?.length) return null;
  return (
    <dl class="stat-tiles">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Tray labels: short enough to fit under a 64px button. */
const SHORT: Record<string, string> = {
  pressure_plate: 'Pressure Plate',
  saw_blade: 'Saw',
  spike_floor: 'Spikes',
  delay: 'Repeater',
  motion_sensor: 'Motion',
  flame_vent: 'Flamethrower',
  crusher: 'Crusher',
  tesla_coil: 'Tesla',
  mortar: 'Mortar',
  trapdoor_pit: 'Pit',
  wrecking_ball: 'Wrecking Ball',
  piston: 'Piston',
  latch: 'Lever',
  battery: 'Battery',
};

export function partLabel(type: string): string {
  if (hasPartDef(type)) return partDef(type).label;
  const s = type.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function fmtClock(sec: number): string {
  const s = Math.ceil(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---- top bar --------------------------------------------------------------------

/**
 * While building: the stars the build would get if it holds, as three bars (the third goes out the
 * moment it's too big), and how many parts the next star allows.
 */
function StarMeter() {
  useObs(session.store.historyVersion);
  const size = buildSize(session.store.current);
  const target = session.challenge.value;
  // a challenge: no stars, just the most pieces that beat them
  if (target) {
    const most = targetOf(target.result.size, session.improving);
    return (
      <div class={`pill star-meter ${most - size <= 2 ? 'close' : ''} ${size > most ? 'over' : ''}`} title={`${size} of ${most} pieces`}>
        <span class="sm-cap">
          <IconParts /> {size}
          <small> ≤ {most}</small>
        </span>
      </div>
    );
  }
  const par = parSize(session.night, session.level);
  const stars = starsFor(session.night, 'won', size, session.level);
  // (the stars it's worth now, and the most parts it can have and keep them)
  const cap = stars === 3 ? par - 1 : stars === 2 ? twoStarSize(par) : null;
  const close = cap !== null && cap - size <= 2;
  return (
    <div class={`pill star-meter s${stars} ${close ? 'close' : ''}`} title={`${size} parts: ${stars} star${stars === 1 ? '' : 's'} if it holds`}>
      <span class="sm-stars" aria-hidden="true" key={stars}>
        {[0, 1, 2].map((i) => (
          <i key={i} class={i < stars ? 'on' : ''}>★</i>
        ))}
      </span>
      <span class="sm-cap">
        <IconParts /> {size}
        {cap !== null && <small> ≤ {cap}</small>}
      </span>
    </div>
  );
}

function TopBar() {
  const phase = useObs(session.phase);
  const left = useObs(session.clock.left);
  const raid = useObs(session.raid);
  const raidTime = useObs(session.raidTime);
  const warping = useObs(session.warp);
  const target = useObs(session.challenge);
  const watchingNow = useObs(session.watching) !== null;
  const placingNow = useObs(session.placingHouse);
  const practiceOn = useObs(session.practice) !== null;
  const [muted, setMuted] = useState(sfx.muted);
  useObs(session.store.historyVersion);
  const building = phase === 'build';

  let clock: preact.ComponentChildren = null;
  if (building && session.mode === 'demo' && !practiceOn)
    clock = (
      <div class="clock-group">
        <div class={`pill clock ${left <= 30 ? 'warn' : ''} ${warping ? 'warping' : ''}`} title="Build time left">
          <span class="pill-label">BUILD</span>
          {fmtClock(left)}
        </div>
      </div>
    );
  else if (phase === 'raid' && raid && !practiceOn)
    clock = (
      <div class="pill clock" title="Raid time">
        <span class="pill-label">RAID</span>
        {raidTime.toFixed(1)}s
      </div>
    );

  return (
    <div class="topbar">
      <div class="chip night">
        <span class="chip-eyebrow">
          {session.mode === 'sandbox' ? 'SANDBOX' : practiceOn ? 'FIRST NIGHT' : target ? `BEAT ${who(target.by).toUpperCase()}` : session.watching.value?.id === 'boss' ? 'THE BOSS' : session.watching.value ? `WATCHING, NIGHT ${session.night}` : session.night === session.calendarTonight ? 'Tonight' : `NIGHT ${session.night}`}
        </span>
        <span class="chip-title">
          {practiceOn ? 'Tutorial' : session.watching.value?.id === 'boss' ? session.day.mutationName : session.watching.value ? who(session.watching.value.by) : session.day.mutationName}
        </span>
      </div>
      {clock}
      {phase === 'briefing' && <StreakChip />}
      <div class="btn-row">
        {building && (!placingNow || practiceOn) && (
          <>
            <IconBtn title="Undo (Ctrl+Z)" disabled={!session.store.canUndo} onClick={() => session.store.undo()}>
              <IconUndo />
            </IconBtn>
            <IconBtn title="Redo (Ctrl+Y)" disabled={!session.store.canRedo} onClick={() => session.store.redo()}>
              <IconRedo />
            </IconBtn>
          </>
        )}
        <IconBtn
          title={muted ? 'Sound off (tap to turn on)' : 'Sound on (tap to mute)'}
          active={muted}
          onClick={() => {
            sfx.setMuted(!muted);
            setMuted(!muted);
          }}
        >
          <IconSound muted={muted} />
        </IconBtn>
        {(target || (watchingNow && phase !== 'raid')) && (
          <IconBtn title={homeLabel()} onClick={() => session.actions.home()}>
            <IconHome />
          </IconBtn>
        )}
        <IconBtn title="Zoom out (-)" class="zoom-btn" onClick={() => session.actions.zoomBy(0.8)}>
          <IconMinus />
        </IconBtn>
        <IconBtn title="Fit (F)" onClick={() => session.actions.fit()}>
          <IconFit />
        </IconBtn>
        <IconBtn title="Zoom in (+)" class="zoom-btn" onClick={() => session.actions.zoomBy(1.25)}>
          <IconPlus />
        </IconBtn>
      </div>
    </div>
  );
}

function IconBtn(p: {
  title: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  class?: string;
  children: preact.ComponentChildren;
}) {
  return (
    <button
      class={`icon-btn ${p.active ? 'active' : ''} ${p.class ?? ''}`}
      title={p.title}
      aria-label={p.title}
      disabled={p.disabled}
      onClick={p.onClick}
    >
      {p.children}
    </button>
  );
}

/**
 * A banner when the Build clock passes 2:00, 1:00 and 0:30: big, centred, there
 * for a couple of seconds. The last one is red.
 */
function TimeWarning() {
  const left = useObs(session.clock.left);
  const prev = useRef(left);
  const [msg, setMsg] = useState<{ text: string; urgent: boolean; id: number } | null>(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = left;
    const hit = WARNINGS.find((w) => before > w.at && left <= w.at);
    if (!hit || session.warp.value) return; // skipping to nightfall: no countdown banners
    setMsg({ text: hit.text, urgent: hit.at <= 30, id: Date.now() });
  }, [left]);
  useEffect(() => {
    if (!msg) return;
    const h = setTimeout(() => setMsg(null), 2600);
    return () => clearTimeout(h);
  }, [msg]);
  if (!msg) return null;
  return (
    <div class={`time-warning ${msg.urgent ? 'urgent' : ''}`} key={msg.id} role="status">
      <IconClock />
      <span>{msg.text}</span>
    </div>
  );
}

const WARNINGS = [
  { at: 120, text: '2 minutes left' },
  { at: 60, text: '1 minute left' },
];

/**
 * At 0:30 there's no banner, just a whisper: "Zombies are coming..." fades up
 * faintly in the middle of the screen, with a distant groan, and fades away.
 */
function ComingWhisper() {
  const left = useObs(session.clock.left);
  const prev = useRef(left);
  const [show, setShow] = useState(0);
  useEffect(() => {
    const before = prev.current;
    prev.current = left;
    if (before > 30 && left <= 30 && !session.warp.value) {
      setShow(Date.now());
      sfx.play('groan', { vol: 0.6, pitch: 0.8 });
    }
  }, [left]);
  useEffect(() => {
    if (!show) return;
    const t = setTimeout(() => setShow(0), 4200);
    return () => clearTimeout(t);
  }, [show]);
  if (!show) return null;
  return (
    <div class="coming" key={show} aria-live="polite">
      Zombies are coming...
    </div>
  );
}

// ---- briefing -------------------------------------------------------------------

const BRIEFING_SECONDS = 30;

/** The opening's one line, over the dusk; a tap anywhere skips it. */
const RANK_NAME: Record<string, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
};

/** Walking speed in words (tiles per second). */
function speedWord(v: number): string {
  return v < 0.75 ? 'Very slow' : v < 1 ? 'Slow' : v < 1.5 ? 'Steady' : 'Fast';
}

/**
 * The briefing, one thing at a time:
 *   first nights: kit (what they've got, picked for them), then the wave, then building
 *   later: the wave, then what to bring (Loadout), then building
 * Each step replaces the last, so there's only ever one thing to read.
 */
function Briefing() {
  const picks = useObs(session.draftPicks);
  const draft = session.baseDay.draft && draftAt(session.baseDay.draft, session.level, picks, session.got, session.unlocked);
  const drafting = !!draft && session.mode === 'demo' && picks.length < draft.rounds.length;
  // The first nights have nothing to choose (the kit's picked for them); after that they choose
  // what to bring, once they've seen the wave.
  const choosing = drafting && (session.me.value?.wins ?? 0) >= LOADOUT_FROM_WINS;
  useEffect(() => {
    if (drafting && !choosing && draft) session.draftPicks.set(draft.rounds.map(() => 0));
  }, [drafting, choosing]);
  const [step, setStep] = useState<'kit' | 'zombie' | 'loadout'>(choosing ? 'zombie' : 'kit');
  const stage = step;
  // The countdown only runs on the last step.
  const [left, setLeft] = useState(BRIEFING_SECONDS);
  useEffect(() => {
    if (stage !== 'zombie' && stage !== 'loadout') return;
    setLeft(BRIEFING_SECONDS);
    const t = setInterval(() => !session.picking.value && setLeft((n) => n - 1), 1000);
    return () => clearInterval(t);
  }, [stage]);
  // Leaving: the card lifts away and the night fades out, then building starts.
  const [leaving, setLeaving] = useState(false);
  const go = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(() => session.actions.startBuild(), 380);
  };
  // after the wave: what to bring (once there's a choice), or straight to building
  const next = () => (choosing ? setStep('loadout') : go());
  const loadoutGo = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (left > 0) return;
    if (stage === 'zombie') next();
    else if (stage === 'loadout') loadoutGo.current?.();
  }, [left]);
  const { day } = session;
  const z = day.spawns.zombies.reduce((n, g) => n + g.count, 0);
  const mut = day.mutation;

  const kit: { key: string; icon: string; label: string; n: string }[] = [
    ...Object.entries(day.kit).map(([type, n]) => ({ key: type, icon: type, label: SHORT[type] ?? partLabel(type), n: `×${n}` })),
    { key: 'wire', icon: 'wire', label: 'Wire', n: `${day.materials.wire}` },
    ...(day.materials.wood > 0 ? [{ key: 'wood', icon: 'wood', label: 'Wood', n: `${day.materials.wood}` }] : []),
    ...(day.materials.stone > 0 ? [{ key: 'stone', icon: 'stone', label: 'Stone', n: `${day.materials.stone}` }] : []),
  ];
  // The inventory in sections: power and sensors, logic, traps, steering, materials.
  const section = (type: string) => {
    const kind = hasPartDef(type) ? partDef(type).kind : 'action';
    return kind === 'trigger' ? 0 : kind === 'chip' ? 1 : type === 'piston' ? 3 : 2;
  };
  const groups: { name: string; items: typeof kit }[] = [
    { name: 'Power', items: [] },
    { name: 'Logic', items: [] },
    { name: 'Traps', items: [] },
    { name: 'Steer', items: [] },
  ];
  for (const k of kit) {
    const g = k.key === 'wire' ? 1 : ['wood', 'stone'].includes(k.key) ? 3 : section(k.key);
    groups[g]!.items.push(k);
  }
  return (
    <div class={`modal-wrap ${leaving ? 'leaving' : ''}`}>
      <div class={`card briefing place-${day.scene ?? 'meadow'} stage-${stage} ${leaving ? 'leaving' : ''}`}>
        <div class="brief-stage" key={stage}>
          {stage === 'loadout' && session.baseDay.draft && (
            <Loadout
              onGo={(sel) => {
                session.draftPicks.set(sel);
                go();
              }}
              goRef={loadoutGo}
            />
          )}

          {stage === 'kit' && (
            <>
              <h1 class="stage-title">Your Inventory</h1>
              {/* everything you've got, set out on a little lawn, category by category */}
              <div class="lawn-inv">
                {groups
                  .filter((g) => g.items.length)
                  .flatMap((g) => g.items.map((k) => ({ k, g: g.name })))
                  .map(({ k, g }, i) => (
                    <div class={`lawn-cell pop g-${g.toLowerCase()}`} key={k.key} title={`${k.label} (${g})`} style={{ animationDelay: `${60 + i * 35}ms` }}>
                      <img src={icon(k.icon)} alt="" />
                      <b>{k.n.replace('×', '')}</b>
                      <span>{k.label}</span>
                    </div>
                  ))}
              </div>
              <div class="lawn-key" aria-hidden="true">
                {groups
                  .filter((g) => g.items.length)
                  .map((g) => (
                    <span key={g.name} class={`g-${g.name.toLowerCase()}`}>{g.name}</span>
                  ))}
              </div>
              <button class="big-btn" onClick={() => setStep('zombie')}>
                Next
              </button>
            </>
          )}

          {stage === 'zombie' && (
            <>
              <div class="yard-hero">
                <AbilityDemo types={day.spawns.zombies.map((g) => g.type)} place={yardOf(day.scene)} />
                {mut && <span class={`rank rank-${mut.rank}`}>{RANK_NAME[mut.rank]}</span>}
                <div class="yard-title">
                  <span>
                    Night {session.night}, {nightDate(session.night)}
                  </span>
                  <h1>{day.mutationName}</h1>
                </div>
              </div>
              {day.quirk && (
                <p class="b4-strip">
                  <b>{day.quirk.name}</b> {day.quirk.text}
                </p>
              )}
              <div class="b4-facts">
                <span title="Zombies tonight">
                  <IconSkull /> {z}
                </span>
                <span title={session.bonusTime ? `${session.bonusTime}s extra` : 'To build'}>
                  <IconClockFace /> {fmtClock(session.buildTime)}
                </span>
                <NightGoal />
              </div>
              <div class="b4-zombies">
                {day.spawns.zombies.map((g) => (
                  <div key={g.type}>
                    <img src={icon(g.type)} alt="" />
                    <p>
                      <b>
                        {g.count} {zombieDef(g.type).label}
                        {g.count === 1 ? '' : 's'}
                      </b>
                      <span>{g.type === 'shambler' ? comesFrom(mut?.ability.text ?? '') : (ZOMBIE_LINE[g.type] ?? '')}</span>
                    </p>
                  </div>
                ))}
              </div>
              <button class="big-btn" onClick={next}>
                {choosing ? 'Next' : 'Start building'}
              </button>
              <div class="brief-auto">
                <div class="brief-bar">
                  <i style={{ width: `${(Math.max(0, left) / BRIEFING_SECONDS) * 100}%` }} />
                </div>
                <span>{choosing ? 'Moves on' : 'Starts'} on its own in {Math.max(0, left)}s</span>
              </div>
            </>
          )}
        </div>
      </div>
      {!leaving && (
        <div class="brief-side">
          {stage === 'kit' && <PlayedNote />}
        <div class="brief-links">
          <LastNight />
          {session.mode === 'demo' && (
            <button class={`last-night ${partsNudge() ? 'parts-nudge' : ''}`} onClick={openParts}>
              <IconParts />
              Parts
            </button>
          )}
          {session.mode === 'demo' && (
            <button class="last-night" onClick={() => session.boardOpen.set(true)}>
              <IconTrophy />
              Leaderboard
            </button>
          )}
        </div>
        </div>
      )}
    </div>
  );
}

/** A wave's pattern, as short as it goes. */
const comesFrom = (text: string): string =>
  text
    .replace(/\.$/, '')
    .replace(/^Groups of (\d) or (\d), /, 'Groups of $1 or $2, ')
    .replace('mostly from the east and the west', 'east and west')
    .replace('mostly from the north and the south', 'north and south') || 'Slow and plain';
/** Each kind in a few words (the briefing). */
const ZOMBIE_LINE: Record<string, string> = {
  screamer: 'Its scream makes others charge',
  sprinter: 'Bolts, and nothing slows it',
  mender: 'Heals the ones around it',
  brute: 'Smashes traps still, cracks walls',
  phantom: 'Blinks 2 tiles, past your traps',
  bloater: 'Bursts into acid and crawlers',
  crawler: 'Small and very quick',
  gnawer: 'Bites through wire',
  brood: 'Four crawlers when it dies',
  riot: 'Plated till half health',
  digger: 'Goes under your traps',
  colossus: 'It stops for nothing',
};

/** From this many nights won, they choose what to bring (before that, it's picked for them). */
const LOADOUT_FROM_WINS = 3;

/**
 * What to bring into the night: every part they can take tonight, one row each for power, a
 * trap and a backup (no labels: the rows say it). One in each row is lit; tapping another
 * lights it instead. How many of each comes with the night, not the player.
 */
function Loadout(p: { onGo(sel: Pick[]): void; goRef: { current: (() => void) | null } }) {
  const base = session.baseDay.draft as Draft;
  const [sel, setSel] = useState<Pick[]>([0, 0, 0]);
  const d = draftAt(base, session.level, sel, session.got, session.unlocked);
  const rows = d.rounds;
  const name = (o: DraftOffer) => (o.type === 'walls' ? 'Walls' : (SHORT[o.type ?? ''] ?? partLabel(o.type ?? '')));
  const count = (o: DraftOffer) => (o.type === 'walls' ? '' : `×${o.parts?.[o.type ?? ''] ?? ''}`);
  const tap = (r: number, k: number) => {
    sfx.play('pick', { vol: 0.6 });
    const want = [...sel];
    want[r] = k;
    if (r === 1) {
      // (the backups change with the trap taken: keep the same one if it's still there)
      const was = rows[2]?.[sel[2] ?? 0]?.type;
      const now = draftAt(base, session.level, [want[0] ?? 0, k], session.got, session.unlocked).rounds[2] ?? [];
      want[2] = Math.max(0, now.findIndex((o) => o.type === was));
    }
    setSel(want);
  };
  p.goRef.current = () => p.onGo(sel);
  return (
    <div class="loadout">
      <h1 class="stage-title">Take into the night</h1>
      {rows.map((offers, r) => (
        <div class="lo-row" key={r} role="radiogroup" aria-label={ASKS[r] ?? ''}>
          {offers.map((o, k) => (
            <button key={`${o.type}${k}`} role="radio" aria-checked={sel[r] === k} class={`lo-part ${sel[r] === k ? 'on' : ''}`} onClick={() => tap(r, k)}>
              <img src={icon(o.type === 'walls' ? 'wall_stone_ew_a' : (o.type ?? ''))} alt="" />
              <span>{name(o)}</span>
              {count(o) && <b>{count(o)}</b>}
            </button>
          ))}
        </div>
      ))}
      <button class="big-btn" onClick={() => p.onGo(sel)}>
        Start building
      </button>
    </div>
  );
}

// ---- build tray -----------------------------------------------------------------

/** The build hotbar: square slots with number keys, plus the Fight button. */
const partsSeenKey = () => `parts-seen:${session.init?.userName?.toLowerCase() ?? 'anonymous'}`;
const partsNudge = () => session.mode === 'demo' && !session.trial && !session.practice.value &&
  (session.me.value?.fresh ?? session.rookie) && !readFlag(partsSeenKey());
function openParts() {
  setFlag(partsSeenKey());
  session.partsOpen.set(true);
}

function Tray() {
  const guided = useObs(session.practice) !== null;
  const tool = useObs(session.tool);
  useObs(session.draftPicks); // the kit (and so the slots) comes from the draft
  useObs(session.cleared); // cleared trees and rocks add wood and stone
  const c = useObs(session.store.contraption);
  const inv = session.store.inventory;
  const { day } = session;
  // Tapping the active slot again puts it away (back to tap-to-select). An empty
  // slot says where to get more.
  const pick = (id: string) => {
    if (guided && session.coach.value?.step.slot !== id) return;
    if (dragEnded.current) {
      dragEnded.current = false;
      return;
    }
    const s = slot(id);
    if (tool !== id && s.count !== undefined && s.count <= 0 && session.mode === 'demo')
      toast(`Out of ${s.label.toLowerCase()}`);
    session.tool.set(tool === id ? 'select' : id);
    if (id === 'select') session.tool.set('select');
  };

  // Drag and drop from the hotbar: press a slot, drag onto the lawn, let go to place there.
  const [dragView, setDragView] = useState<{ id: string; x: number; y: number } | null>(null);
  const dragRef = useRef<{ id: string; x0: number; y0: number; on: boolean } | null>(null);
  const dragEnded = useRef(false);
  const draggable = (id: string) => id === 'house' || id === 'wire' || id.startsWith('part:') || id.startsWith('wall:');
  const dnd = {
    down: (id: string, e: PointerEvent) => {
      if (guided || e.button !== 0 || !draggable(id)) return;
      dragRef.current = { id, x0: e.clientX, y0: e.clientY, on: false };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    move: (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.on && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 10) return;
      if (!d.on) {
        d.on = true;
        if (session.tool.value !== d.id) session.tool.set(d.id);
      }
      setDragView({ id: d.id, x: e.clientX, y: e.clientY });
      session.actions.hoverAt(e.clientX, e.clientY);
    },
    up: (e: PointerEvent) => {
      const d = dragRef.current;
      dragRef.current = null;
      if (!d?.on) return;
      dragEnded.current = true;
      setTimeout(() => (dragEnded.current = false), 0);
      setDragView(null);
      session.actions.dropAt(e.clientX, e.clientY);
    },
    cancel: () => {
      dragRef.current = null;
      setDragView(null);
    },
  };
  // the screen turned in the middle of a drag: it's off
  useEffect(() => {
    const stop = () => dnd.cancel();
    window.addEventListener('resize', stop);
    return () => window.removeEventListener('resize', stop);
  }, []);
  const placing = useObs(session.placingHouse);
  const coach = useObs(session.coach);
  // One name tag above the hotbar: the slot under the pointer, else the active one.
  const [hover, setHover] = useState<string | null>(null);
  const tipId = hover ?? (tool !== 'select' || session.mode === 'sandbox' ? tool : null);

  const slot = (id: string): { label: string; title?: string; icon: preact.ComponentChildren; count?: number; badge?: string; alert?: boolean } => {
    if (id === 'select') return { label: 'Select', icon: <IconSelect /> };
    if (id === 'erase') return { label: 'Remove', icon: <IconErase /> };
    if (id === 'house')
      return { label: 'House', icon: <img src={icon('home')} alt="" />, badge: c.house ? '✓' : '!', alert: !c.house };
    if (id === 'wire') return { label: 'Wire', icon: <img src={icon('wire_straight')} alt="" />, count: inv.materials.wire };
    if (id.startsWith('wall:')) {
      const m = id.slice(5) as 'wood' | 'stone';
      return {
        label: m === 'wood' ? 'Wood' : 'Stone',
        icon: <img src={icon(`wall_${m}_ew_a`)} alt="" />,
        count: inv.materials[m],
      };
    }
    const type = id.slice(5);
    return { label: SHORT[type] ?? partLabel(type), title: partLabel(type), icon: <img src={icon(type)} alt="" />, count: inv.parts[type] ?? 0 };
  };

  const tip = tipId ? slot(tipId) : null;
  // The name, with its kind (Attack, Power...) underneath. What it does is in its card once placed.
  const tipKind = tipId ? slotKind(tipId, !!c.house) : null;

  // Centre the tag over its slot, kept inside the hotbar's edges.
  const hotbarRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [tipLeft, setTipLeft] = useState<number | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const bar = hotbarRef.current;
      const tag = tipRef.current;
      const btn = tipId ? bar?.querySelector<HTMLElement>(`[data-slot="${tipId}"]`) : null;
      if (!bar || !tag || !btn) return setTipLeft(null);
      const b = btn.getBoundingClientRect();
      const r = bar.getBoundingClientRect();
      const half = tag.offsetWidth / 2;
      const centre = b.left + b.width / 2 - r.left;
      setTipLeft(Math.max(half, Math.min(r.width - half, centre)));
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [tipId, tip?.title]);

  // One strip of every item, in category order (few enough items not to need tabs).
  const groups = hotbarGroups(day, session.mode);
  const itemGroups = groups.filter((g) => g.name !== 'Tools');
  const wide = useWide();
  const order = hotbarTools(day, session.mode);
  const stripRef = useRef<HTMLDivElement>(null);
  // a mouse wheel scrolls the strip sideways
  const onStripWheel = (e: WheelEvent) => {
    const el = stripRef.current;
    if (!el || el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    el.scrollLeft += e.deltaY;
    e.preventDefault();
  };
  // switching views (or a guide pointing at a slot) brings that slot into sight
  useEffect(() => {
    // only the guide changes the view (to the tab of the slot it points at); your own tab choice stays
    const id = coach?.step.slot ?? tool;
    const el = id ? stripRef.current?.querySelector<HTMLElement>(`[data-slot="${id}"]`) : null;
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [coach?.step.slot, tool]);
  const btn = (id: string) => {
    const sl = slot(id);
    return (
      <ToolBtn key={id} id={id} keyHint={slotKey(order.indexOf(id))} cur={tool} onPick={pick} onHover={setHover} dnd={dnd} nudge={coach?.step.slot === id} {...sl}>
        {sl.icon}
      </ToolBtn>
    );
  };
  return (
    <div class="tray-wrap">
      <div class="hotbar" ref={hotbarRef}>
        {tip && (
          <div
            class="hotbar-tip"
            key={tipId ?? ''}
            ref={tipRef}
            style={tipLeft === null ? { visibility: 'hidden' } : { left: `${tipLeft}px` }}
          >
            <b>{tip.title ?? tip.label}</b>
            {tipKind && tipKind.tag !== (tip.title ?? tip.label) && <span class={`kind-tag ${tipKind.cls}`}>{tipKind.tag}</span>}

          </div>
        )}
        {session.mode === 'demo' && !guided && (
          <button class={`tray-parts ${partsNudge() ? 'parts-nudge' : ''}`} onClick={openParts}>
            <IconParts />
            Parts
          </button>
        )}
        {session.mode === 'demo' && !guided && !session.isVeteran && <StarMeter />}
        <div class={`tray v2 ${wide ? 'all' : ''}`} role="toolbar" aria-label="Build tools" onMouseLeave={() => setHover(null)}>
          <div class="tray-tools">{(groups.find((g) => g.name === 'Tools')?.ids ?? []).map(btn)}</div>
          <div class="tray-main">
            <div class="tray-strip" ref={stripRef} onWheel={onStripWheel}>
              <div class="strip-group">
                <div class="strip-slots">{itemGroups.flatMap((g) => g.ids).map(btn)}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
      {dragView && (
        <div class="drag-float" style={{ left: `${dragView.x}px`, top: `${dragView.y}px` }} aria-hidden="true">
          {slot(dragView.id).icon}
        </div>
      )}
      {!guided && <div class="fight-dock">
        {placing ? (
          <button class="fight-v2 cancel" onClick={() => session.actions.cancelHouse()} title="Back to building (Esc)">
            <span class="fb-text">
              <b>Back to building</b>
              <small>or tap an open tile for your house</small>
            </span>
          </button>
        ) : (
          <div class={`fight-steps ${c.house ? 'two' : 'one'}`}>
            {/* (the house first, then the fight: whichever's next is the big one) */}
            {!session.fixedHouse && (
              <button class="step-home" aria-label={c.house ? 'Move your house' : 'Place your house'} onClick={() => session.actions.askHouse()}>
                <img src={icon('home')} alt="" />
                <b>Place house</b>
              </button>
            )}
            <FightButton />
          </div>
        )}
      </div>}
    </div>
  );
}

/** The same Fight button is used in the main game and the guided first night. */
function FightButton() {
  return (
    <button class="fight-saw" aria-label="Fight" onClick={() => session.actions.startRaid()}>
      <img class="fs-saw" src={icon('saw_blade')} alt="" />
      <span class="fs-text"><b>Fight!</b></span>
    </button>
  );
}

/**
 * "Try a veteran build": swaps in a build that's been checked (run through tonight's
 * exact night in the sim) to clear the whole wave, made from the kit you drafted. One
 * Undo puts your own build back. It ends the guide, since the circuit's done for you.
 */
/**
 * Runs `fn` on the next turn of the event loop, letting the page paint and take
 * input first. A message port, not a timer: timers get clamped and throttled
 * (down to a few a second on a busy or background page), messages don't.
 */
const yieldPort = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
const yieldQueue: (() => void)[] = [];
if (yieldPort) yieldPort.port1.onmessage = () => yieldQueue.shift()?.();
function yieldThen(fn: () => void): void {
  if (!yieldPort) return void setTimeout(fn, 0);
  yieldQueue.push(fn);
  yieldPort.port2.postMessage(0);
}

/** How long the veteran looks for a build that holds before settling for its best (ms). */
const VETERAN_MS = 14_000;


function VeteranButton() {
  const [busy, setBusy] = useState(false);
  // once there's one on the lawn there's nothing more to ask for (undoing it brings the button back)
  useObs(session.store.historyVersion);

  const done = session.isVeteran;
  const go = () => {
    if (busy || done) return;
    setBusy(true);
    // the build clock waits while it's worked out (it isn't the player's time)
    session.clock.hold(true);
    const total = session.day.spawns.zombies.reduce((a, g) => a + g.count, 0);
    const on = session.loads;
    const began = performance.now();
    const take = (c: Contraption) => {
      setFlag('coach-done');
      session.selected.set(null);
      session.tool.set('select');
      session.sawVeteran(c);
      session.store.commit(c);
      sfx.play('powerOn');
    };
    const it = generateDefence(session.day, { ...session.store.current, house: session.fixedHouse ? session.store.current.house : null }, total, { exact: true, firstWin: true, wired: true });
    const tick = () => {
      if (session.loads !== on) return; // (another night was picked meanwhile)
      // work in short slices, so the game keeps moving meanwhile (one step per timer is slow wherever timers get throttled)
      const until = performance.now() + 12;
      let r = it.next();
      while (!r.done && performance.now() < until) {
        r = it.next();
      }
      // (a hopeless wave would be searched for a long time: settle for the best after a while)
      if (!r.done && performance.now() - began < VETERAN_MS) return void yieldThen(tick);
      setBusy(false);
      session.clock.hold(session.adminOpen.value || session.testClockHeld.value);
      if (r.value.report.won) {
        take(r.value.c);
        session.adminOpen.set(false);
      } else toast('No winning build found.');
    };
    setTimeout(tick, 30);
  };
  return (
    <button onClick={go} disabled={busy || done}>
      {busy ? 'Finding a build…' : done ? 'Winning build placed' : 'Winning build'}
    </button>
  );
}

const PICK_TYPES = ['shambler', 'sprinter', 'screamer', 'mender', 'brute', 'phantom', 'bloater', 'crawler', 'gnawer', 'brood', 'riot', 'digger'];
const countsOf = (d: DayConfig): Record<string, number> => Object.fromEntries(d.spawns.zombies.map((z) => [z.type, z.count]));

/**
 * The demo's night picker: which of the seven nights, and how many of which zombies
 * come. Choosing a night fills in its own wave. Play loads it fresh.
 */
const NIGHT_MAX = 999;
/** A night's map, with nothing built on it. */
const emptyRun = (n: number): Run => ({ v: RUN_VERSION, night: n, variant: variantOf(n), level: MAX_LEVEL, picks: [], repaired: [], cleared: [], build: emptyContraption(), inputs: [], left: 0 });

function NightPicker() {
  const [n, setN] = useState(session.practice.value ? session.tonight : session.night);
  const day = dayForNight(n);
  const [counts, setCounts] = useState<Record<string, number>>(countsOf(session.practice.value ? dayForNight(session.tonight) : session.baseDay));
  const total = Object.values(counts).reduce((a, c) => a + c, 0);
  const own = countsOf(dayForNight(n));
  const changed = PICK_TYPES.some((t) => (own[t] ?? 0) !== (counts[t] ?? 0));
  // the build clock waits while this is open
  useEffect(() => {
    session.clock.hold(true);
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') outro(() => session.picking.set(false));
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      session.clock.hold(false);
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
  const choose = (want: number) => {
    const k = Math.max(1, Math.min(NIGHT_MAX, Math.floor(want) || 1));
    setN(k);
    setCounts(countsOf(dayForNight(k)));
  };
  const add = (t: string, by: number) => {
    const have = counts[t] ?? 0;
    const room = Math.min(WAVE_MAX_KIND, have + WAVE_MAX - total);
    setCounts({ ...counts, [t]: Math.max(0, Math.min(room, have + by)) });
  };
  const play = () => {
    // tonight just as it is: that's the real thing, not a trial
    if (!changed && n === session.tonight) return session.actions.playNight(session.tonight, dayForNight(n), false);
    session.actions.playNight(n, changed ? nightWith(n, counts) : dayForNight(n), true);
  };
  return (
    <div class="modal-wrap night-pick-wrap" onClick={(e) => e.target === e.currentTarget && outro(() => session.picking.set(false))}>
      <div class="card night-pick">
        <div class="np-head">
          <div>
            <span class="np-eyebrow">Testing</span>
            <h1>Try another night</h1>
          </div>
          <button class="np-close" aria-label="Close" onClick={() => outro(() => session.picking.set(false))}>
            <IconClose />
          </button>
        </div>
        <div class="np-body">
          <div class="np-day">
            <span>Night</span>
            <span class="np-step">
              <button aria-label="The night before" disabled={n <= 1} onClick={() => choose(n - 1)}>
                −
              </button>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={NIGHT_MAX}
                value={n}
                aria-label="Which night"
                onFocus={(e) => e.currentTarget.select()}
                onInput={(e) => Number(e.currentTarget.value) >= 1 && choose(Number(e.currentTarget.value))}
                onBlur={(e) => (e.currentTarget.value = String(n))}
              />
              <button aria-label="The night after" disabled={n >= NIGHT_MAX} onClick={() => choose(n + 1)}>
                +
              </button>
            </span>
            <button class="np-any" onClick={() => choose(1 + Math.floor(Math.random() * 45))}>
              Any
            </button>
          </div>
          <div class="np-map">
            <BuildMap key={day.id} run={emptyRun(n)} />
            <div class={`np-place at-${day.scene ?? 'meadow'}`}>
              <span>{PLACE_NAME[day.scene ?? 'meadow']}</span>
              <b>{day.mutationName}</b>
              {day.quirk && (
                <em>
                  {day.quirk.name}: {day.quirk.text.toLowerCase()}
                </em>
              )}
            </div>
          </div>
          <div class="np-sub">
            <b>Zombies</b>
            {changed ? (
              <button class="np-reset" onClick={() => setCounts(own)}>
                Back to this night's own
              </button>
            ) : (
              <span>{dayForNight(n).mutationName}'s own wave</span>
            )}
          </div>
          <div class="np-types">
            {PICK_TYPES.map((t) => {
              const c = counts[t] ?? 0;
              return (
                <div class={`np-type ${c ? '' : 'none'}`} key={t}>
                  <img src={icon(t)} alt="" />
                  <span class="np-name">
                    <b>{zombieDef(t).label}</b>
                    <small>{NP_TEXT[t]}</small>
                  </span>
                  <span class="np-step">
                    <button aria-label={`Fewer ${zombieDef(t).label}s`} disabled={c <= 0} onClick={() => add(t, -1)}>
                      −
                    </button>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={WAVE_MAX_KIND}
                      value={c}
                      aria-label={`How many ${zombieDef(t).label}s`}
                      onFocus={(e) => e.currentTarget.select()}
                      onInput={(e) => {
                        add(t, (Math.floor(Number(e.currentTarget.value)) || 0) - c);
                      }}
                      onBlur={(e) => { e.currentTarget.value = String(counts[t] ?? 0); }}
                    />
                    <button aria-label={`More ${zombieDef(t).label}s`} disabled={c >= WAVE_MAX_KIND || total >= WAVE_MAX} onClick={() => add(t, 1)}>
                      +
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        <button class="big-btn" disabled={total < 1} onClick={play}>
          {total < 1 ? 'Add some zombies' : `Play ${dayForNight(n).mutationName}`}
          {total > 0 && (
            <small>
              {total} zombie{total === 1 ? '' : 's'}
              {total >= WAVE_MAX ? ' (the most)' : ''}, starts fresh
            </small>
          )}
        </button>
      </div>
    </div>
  );
}

/** The first of a kind tonight: its face, its name and what it does, under the top bar for a few seconds. */
function Sighting() {
  const s = useObs(session.sighting);
  const [gone, setGone] = useState(0);
  useEffect(() => {
    if (!s) return;
    const h = setTimeout(() => setGone(s.id), 3600);
    return () => clearTimeout(h);
  }, [s]);
  if (!s || gone === s.id) return null;
  // (straight under the raid clock, wherever the top bar has put it)
  const clock = document.querySelector('#ui .topbar .clock')?.getBoundingClientRect();
  const ui = document.getElementById('ui')?.getBoundingClientRect();
  const at = clock && ui ? { left: `${clock.left + clock.width / 2 - ui.left}px`, top: `${clock.bottom - ui.top + 8}px` } : undefined;
  return (
    <div class="sighting" key={s.id} role="status" style={at}>
      <img src={icon(s.type)} alt="" />
      <span>
        <b>{zombieDef(s.type).label}</b>
        <small>{NP_TEXT[s.type]}</small>
      </span>
    </div>
  );
}

/** What each zombie does, in a few words. */
const NP_TEXT: Record<string, string> = {
  shambler: 'Slow and plain',
  sprinter: 'Digs in, then bolts',
  screamer: 'Makes others charge',
  mender: 'Heals others',
  brute: 'Smashes traps and walls',
  phantom: 'Blinks past traps',
  bloater: 'Bursts into acid',
  crawler: 'Small, very quick',
  gnawer: 'Bites through wire',
  brood: 'Hatches crawlers',
  riot: 'Takes half damage',
  digger: 'Digs under traps',
};

/** A place's picture: its lawn and what's round it (baked). */
const yardOf = (scene?: string) => new URL(`assets/${scene ?? 'meadow'}/yard.webp`, document.baseURI).href;

/** The breach replay: cinema bars and a label while it plays. */
function ReplayBars() {
  const on = useObs(session.replaying);
  if (!on) return null;
  return (
    <button class="replay" aria-label="Skip the replay" onClick={() => session.actions.skipReplay()}>
      <i class="bar top" />
      <i class="bar bottom" />
      <div class="replay-label" aria-live="polite">
        <span class="rec" />
        Instant replay
        <b>Tap to skip</b>
      </div>
    </button>
  );
}

/** After Fight with no house: where to put it (the night starts once it's down). */
function HousePrompt() {
  const placing = useObs(session.placingHouse);
  const late = useObs(session.clock.left) <= 0 && session.mode === 'demo';
  if (!placing) return null;
  return (
    <div class="house-prompt big" role="status">
      <img src={icon('home')} alt="" />
      <span>
        <b>{late ? "Time's up! Place your house" : 'Place your house'}</b>
        {late ? "Tap any glowing tile. The night starts once it's down." : 'Tap any glowing tile.'}
      </span>
      {!late && (
        <button class="hp-back" onClick={() => session.actions.cancelHouse()}>
          Back
        </button>
      )}
    </div>
  );
}

function ToolBtn(p: {
  id: string;
  label: string;
  title?: string;
  keyHint: string;
  cur: string;
  onPick: (id: string) => void;
  onHover: (id: string | null) => void;
  count?: number;
  badge?: string;
  alert?: boolean;
  /** Pulse to draw the eye (the next thing to use). */
  nudge?: boolean;
  dnd?: { down(id: string, e: PointerEvent): void; move(e: PointerEvent): void; up(e: PointerEvent): void; cancel(): void };
  children: preact.ComponentChildren;
}) {
  const empty = p.count !== undefined && p.count <= 0;
  const on = p.cur === p.id;
  return (
    <button
      class={`tool ${on ? 'active' : ''} ${empty ? 'empty' : ''} ${p.nudge ? 'nudge' : ''}`}
      aria-label={`${p.title ?? p.label} (${p.keyHint})`}
      aria-pressed={on}
      data-slot={p.id}
      onClick={() => p.onPick(p.id)}
      onMouseEnter={() => p.onHover(p.id)}
      onPointerDown={(e) => p.dnd?.down(p.id, e)}
      onPointerMove={(e) => p.dnd?.move(e)}
      onPointerUp={(e) => p.dnd?.up(e)}
      onPointerCancel={() => p.dnd?.cancel()}
    >
      <span class="key">{p.keyHint}</span>
      <span class="tool-icon">{p.children}</span>
      {p.count !== undefined && <span class="count">{p.count > 99 ? '∞' : p.count}</span>}
      {p.badge && <span class={`badge ${p.alert ? 'alert' : 'ok'}`}>{p.badge}</span>}
    </button>
  );
}

function IconWrench() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
      <path d="M14.5 6.5 a4 4 0 0 0 5 5 L12 19 a2.1 2.1 0 0 1 -3 -3 Z" />
      <path d="M14.5 6.5 L17 4 M19.5 11.5 L20 9" />
    </svg>
  );
}

function IconClock() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5 V12 L15 14" />
    </svg>
  );
}

function IconSwords() {
  return (
    <svg viewBox="0 0 24 24" class="swords" aria-hidden="true" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
      {/* two solid blades with crossguards, grips and pommels, crossed */}
      <path d="M3 3 L6 3.4 L15.2 12.6 L12.6 15.2 L3.4 6 Z" fill="currentColor" stroke-width="1" />
      <path d="M21 3 L18 3.4 L8.8 12.6 L11.4 15.2 L20.6 6 Z" fill="currentColor" stroke-width="1" />
      <path d="M10.6 17.4 L17.4 10.6 M15.6 15.6 L19.4 19.4 M13.4 17.4 L6.6 10.6 M8.4 15.6 L4.6 19.4" fill="none" stroke-width="2.4" />
      <circle cx="20.4" cy="20.4" r="1.7" fill="currentColor" stroke="none" />
      <circle cx="3.6" cy="20.4" r="1.7" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Rotation for the active part tool, or info about the selected part. */
/** Draws this again when the screen changes size (or the phone turns). */
function useScreen(): string {
  const [s, set] = useState('');
  useEffect(() => {
    const on = () => set(`${window.innerWidth}x${window.innerHeight}`);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return s;
}

/** A big screen: the item bar has room for every category at once. */
const WIDE = '(min-width: 1000px) and (min-height: 521px)';
function useWide(): boolean {
  const [on, set] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const m = window.matchMedia(WIDE);
    const go = () => set(m.matches);
    m.addEventListener('change', go);
    return () => m.removeEventListener('change', go);
  }, []);
  return on;
}

/** Places a floating card above (or below, near the top) a screen anchor, kept on screen. */
/** A card that's just gone, back where it was for a moment, fading out. */
function fadeOut(p: { el: HTMLElement; parent: HTMLElement }) {
  if (p.el.isConnected || !p.parent.isConnected) return;
  p.el.classList.add('ghost-out');
  p.parent.appendChild(p.el);
  setTimeout(() => p.el.remove(), 170);
}

function useFloatingCard(anchor: { x: number; y: number; size: number } | null) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 280, h: 120 });
  // (the card last drawn: when it goes, it's put back for a moment to fade out)
  const last = useRef<{ el: HTMLElement; parent: HTMLElement } | null>(null);
  useScreen();
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && (el.offsetWidth !== box.w || el.offsetHeight !== box.h)) setBox({ w: el.offsetWidth, h: el.offsetHeight });
    if (el?.parentElement) last.current = { el, parent: el.parentElement };
    else if (last.current) {
      fadeOut(last.current);
      last.current = null;
    }
  });
  useEffect(() => () => void (last.current && fadeOut(last.current)), []);
  if (!anchor) return { ref, side: 'above', style: {} };
  return { ref, ...placeCard(anchor, box.w, box.h) };
}

/**
 * Where a card floats: above the anchor, or below it, or beside it, wherever it's drawn
 * largest; never off the screen. It keeps clear of the top bar and the item bar if it
 * can, and is only scaled down (to at least half) when no side has the room.
 */
function placeCard(anchor: { x: number; y: number; size: number }, w: number, h: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const gap = 12;
  const top = 62;
  const tray = document.querySelector('.tray-wrap')?.getBoundingClientRect().top ?? vh - 10;
  const wide = (vw - 20) / w;
  const below = anchor.y + anchor.size + gap;
  const beside = Math.max(anchor.x - anchor.size / 2 - gap - 10, vw - 10 - (anchor.x + anchor.size / 2 + gap));
  // each with how large it would be drawn there; the later ones cover a panel, so only if it's much larger
  const ways: { at: 'above' | 'below' | 'side'; fit: number; floor: number }[] = [
    { at: 'above', fit: Math.min(1, wide, (anchor.y - gap - top) / h), floor: top },
    { at: 'below', fit: Math.min(1, wide, (tray - 10 - below) / h), floor: top },
    { at: 'side', fit: Math.min(1, beside / w, (tray - 10 - top) / h), floor: top },
    { at: 'below', fit: Math.min(1, wide, (vh - 10 - below) / h), floor: top },
    { at: 'above', fit: Math.min(1, wide, (anchor.y - gap - 8) / h), floor: 8 },
    { at: 'side', fit: Math.min(1, beside / w, (vh - 16) / h), floor: 8 },
  ];
  const way = ways.reduce((p, q) => (q.fit > p.fit + (p.fit > 0.9 ? 0.2 : 0.06) ? q : p));
  const fit = Math.max(0.5, way.fit);
  const sw = w * fit;
  const sh = h * fit;
  if (way.at === 'side') {
    const right = vw - 10 - (anchor.x + anchor.size / 2 + gap) >= anchor.x - anchor.size / 2 - gap - 10;
    const x = right ? Math.min(vw - 10 - sw, anchor.x + anchor.size / 2 + gap) : Math.max(10, anchor.x - anchor.size / 2 - gap - sw);
    const last = (sh > tray - 10 - way.floor ? vh - 8 : tray - 10) - sh;
    const y = Math.max(way.floor, Math.min(last, anchor.y + anchor.size / 2 - sh / 2));
    const arrow = Math.max(14, Math.min(h - 14, (anchor.y + anchor.size / 2 - y) / fit));
    return { side: right ? 'side right' : 'side left', style: { left: `${x}px`, top: `${y}px`, '--arrow': `${arrow}px`, '--fit': fit } };
  }
  const x = Math.max(10 + sw / 2, Math.min(vw - 10 - sw / 2, anchor.x));
  const arrow = Math.max(14, Math.min(w - 14, (anchor.x - (x - sw / 2)) / fit));
  const style = {
    left: `${x}px`,
    top: `${way.at === 'below' ? Math.min(below, vh - 8 - sh) : Math.max(anchor.y - gap, 8 + sh)}px`,
    '--arrow': `${arrow}px`,
    '--fit': fit,
  };
  return { side: way.at as string, style };
}

/**
 * The power inlet's card: steady but weak (strength 6), and it only powers the
 * few action parts it reaches strongest. Shows how many are in use.
 */
function InletCard() {
  const sel = useObs(session.selected);
  const anchor = useObs(session.selAnchor);
  const c = useObs(session.store.contraption);
  useObs(session.repaired);
  const isInlet = !!sel && sel.x === session.day.inlet.x && sel.y === session.day.inlet.y;
  const { ref, side, style } = useFloatingCard(isInlet ? anchor : null);
  if (!isInlet || !anchor) return null;
  const used = powerPreview(session.day, c).loaded.length;
  return (
    <div class={`inspector floating ${side}`} ref={ref} style={style}>
      <img src={icon('power_inlet')} alt="" />
      <div class="insp-body">
        <div class="insp-title">
          Generator
          <span class={`insp-power ${used < inletMax(session.day) ? 'ok' : 'bad'}`}>
            {used} of {inletMax(session.day)} in use
          </span>
        </div>
        <div class="insp-sub">
          Always on but weak{session.simple ? '' : ` (${INLET_STRENGTH})`}. Runs the {inletMax(session.day)} nearest wired traps.
        </div>
      </div>
    </div>
  );
}

/**
 * The first time you place a part, a small bubble over it says it can be tapped
 * to see how it works. It goes away for good once you open any part's card.
 */
function CardHint() {
  const at = useObs(session.cardHint);
  if (!at) return null;
  return (
    <div class="card-hint" style={{ left: `${at.x}px`, top: `${at.y}px` }} aria-hidden="true">
      Tap it to see how it works
    </div>
  );
}

/**
 * The first-night guide's spotlight: while it asks for a slot in the item bar, the
 * whole screen darkens except that slot, and any tap anywhere else (another
 * category tab included) is stopped with a short "pick this first" and a shake.
 */
function CoachSpotlight() {
  const coach = useObs(session.coach);
  const id = coach?.step.slot;
  const name = id === 'wire' ? 'Wire' : id?.startsWith('part:') ? partLabel(id.slice(5)) : 'highlighted item';
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [shake, setShake] = useState(0);
  useEffect(() => {
    if (!id) return setRect(null);
    let raf = 0;
    const track = () => {
      const el = document.querySelector<HTMLElement>(`[data-slot="${id}"]`);
      const r = el?.getBoundingClientRect();
      setRect((cur) => (r && (!cur || cur.x !== r.left || cur.y !== r.top || cur.w !== r.width) ? { x: r.left, y: r.top, w: r.width, h: r.height } : cur));
      raf = requestAnimationFrame(track);
    };
    track();
    // stop taps that aren't on the slot
    const block = (e: Event) => {
      const t = e.target as HTMLElement | null;
      // only while the slot is actually there to tap (not while the item bar is hidden)
      if (!document.querySelector(`[data-slot="${id}"]`)) return;
      // (the veteran build is always there as a way out of the guide)
      if (t?.closest(`[data-slot="${id}"]`) || t?.closest('.coach') || t?.closest('.veteran') || t?.closest('.coach-skip')) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.type === 'pointerdown') {
        setShake((n) => n + 1);
        toast(`Pick the ${name} first`);
        sfx.play('error');
      }
    };
    for (const type of ['pointerdown', 'click', 'mousedown', 'touchstart'])
      window.addEventListener(type, block, { capture: true, passive: false });
    return () => {
      cancelAnimationFrame(raf);
      for (const type of ['pointerdown', 'click', 'mousedown', 'touchstart']) window.removeEventListener(type, block, { capture: true });
    };
  }, [id, name]);
  if (!id || !rect) return null;
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const r = Math.max(rect.w, rect.h) * 0.75;
  return (
    <>
      <div
        class="coach-shade"
        style={{ background: `radial-gradient(circle at ${cx}px ${cy}px, transparent ${r}px, rgba(5, 7, 10, 0.45) ${r + 50}px, rgba(5, 7, 10, 0.8) ${r + 170}px)` }}
        aria-hidden="true"
      />
      <div
        class={`coach-spot ${shake ? 'shake' : ''}`}
        key={shake}
        style={{ left: `${rect.x - 6}px`, top: `${rect.y - 6}px`, width: `${rect.w + 12}px`, height: `${rect.h + 12}px` }}
        aria-hidden="true"
      />
    </>
  );
}

/** Skip the first-night guide: it's gone for good (this visit), and nothing is held to a square any more. */
function CoachSkip() {
  const coach = useObs(session.coach);
  // a part card can open right under it: step aside while one is up
  const selected = useObs(session.selected);
  if (!coach || selected) return null;
  return (
    <button
      class="coach-skip"
      onClick={() => {
        setFlag('coach-done');
        session.coach.set(null);
        session.tool.set('select');
        sfx.play('click');
      }}
    >
      Skip tutorial
    </button>
  );
}

/**
 * The guide's speech bubble, centred over the finger at screen x, but slid sideways
 * to stay on screen when the finger is near an edge (the finger itself stays put).
 */
function CoachSay(p: { x: number; y: number; text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [dx, setDx] = useState(0);
  const [dy, setDy] = useState(0);
  const screen = useScreen();
  useLayoutEffect(() => {
    const w = ref.current?.offsetWidth ?? 0;
    const h = ref.current?.offsetHeight ?? 0;
    const margin = 10;
    const left = p.x - w / 2;
    const right = p.x + w / 2;
    let shiftX = left < margin ? margin - left : right > window.innerWidth - margin ? window.innerWidth - margin - right : 0;
    let shiftY = 0;
    if (session.practice.value && p.y - h - 46 < 62) {
      const coach = session.coach.value;
      const target = coach?.step.target ? document.querySelector(coach.step.target)?.getBoundingClientRect() : null;
      const bottom = target?.bottom ?? p.y + (coach?.at?.size ?? 64) / 2;
      const below = bottom + 16;
      shiftY = below - (p.y - h - 46);
      if (below + h > window.innerHeight - 10 && target) {
        const sideX = target.left >= w + 26 ? target.left - 16 - w / 2 : target.right + 16 + w / 2;
        shiftX = Math.max(margin + w / 2, Math.min(window.innerWidth - margin - w / 2, sideX)) - p.x;
        shiftY = Math.max(62, Math.min(window.innerHeight - h - 10, target.top)) - (p.y - h - 46);
      }
    }
    if (session.practice.value === 'funnel') {
      const run = practiceFunnelRun(session.store.current);
      if (run && run[0]?.x === run[run.length - 1]?.x) {
        const gap = (session.coach.value?.at?.size ?? 64) / 2 + 16;
        const side = p.x >= w + gap + margin ? -1 : 1;
        shiftX = side * (w / 2 + gap);
        shiftX = Math.max(margin + w / 2 - p.x, Math.min(window.innerWidth - margin - w / 2 - p.x, shiftX));
        shiftY = h / 2 + 46;
      }
    }
    setDx(shiftX); setDy(shiftY);
  }, [p.x, p.y, p.text, screen]);
  return (
    <div class={`coach-say ${session.practice.value ? 'tutorial-text' : ''}`} ref={ref} style={{ translate: `${dx}px ${dy}px` }}>
      {p.text}
      {(session.practice.value === 'trap-wear' || session.practice.value === 'wire-wear') && <div key={session.practice.value} class={`wear-visual ${session.practice.value}`} aria-hidden="true">
        {session.practice.value === 'trap-wear' ? <div class="wear-part wear-saw">
          <img src={icon('saw_blade')} alt="" />
          <svg viewBox="-24 -24 48 48" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => {
            const [x, y, bendX, bendY, endX, endY] = wearCrack(i, 1, 18);
            return <path key={i} d={`M${x} ${y} L${bendX} ${bendY} L${endX} ${endY}`} />;
          })}</svg>
        </div> : <div class="wear-part wear-wire">
          <img src={icon('wire_straight')} alt="" /><img src={icon('wire_straight')} alt="" />
          <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 17l-4 5 8 2-5 7" /></svg>
        </div>}
        {[0, 1, 2].map(i => <img key={i} class="wear-zombie" src={icon('shambler')} alt=""
          style={{ '--wear-delay': `${i * 0.82}s` }} />)}
        <i class="wear-spark" />
      </div>}
      {(session.practice.value?.startsWith('card-') || session.practice.value === 'trap-wear' || session.practice.value === 'wire-wear') && <span class="tutorial-continue">Tap to continue</span>}
    </div>
  );
}

/**
 * The first-night guide's finger: it bobs over the hotbar slot to tap next, or
 * over the lawn tile to place on, with a short line saying what to do.
 */
function useScoring() {
  const [scoring, setScoring] = useState(() => session.practiceScore.value !== null);
  useEffect(() => {
    const update = () => setScoring(session.practiceScore.value !== null);
    const off = session.practiceScore.subscribe(update);
    update();
    return off;
  }, []);
  return scoring;
}

function TutorialScore() {
  if (!useScoring()) return null;
  return <TutorialReward><StarIcon /><IconClockFace /><Flame /></TutorialReward>;
}

function coachTarget(step?: CoachStep): HTMLElement | null {
  if (step?.target) return document.querySelector<HTMLElement>(step.target);
  if (!step?.slot) return null;
  const item = document.querySelector<HTMLElement>(`[data-slot="${step.slot}"]`);
  return item?.getClientRects().length ? item : null;
}

function TutorialFocus() {
  const coach = useObs(session.coach);
  const practice = useObs(session.practice);
  const tool = useObs(session.tool);
  const build = useObs(session.store.contraption);
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => {
    if (!practice?.startsWith('card-') && practice !== 'trap-wear' && practice !== 'wire-wear') return;
    const advance = (event: MouseEvent) => {
      if ((event.target as Element)?.closest('.topbar, .admin-wrap, .admin-launch, .night-pick-wrap')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const step = session.practice.value;
      if (step === 'trap-wear' || step === 'wire-wear') session.actions.continuePracticeLesson();
      else if (step === 'card-power') session.practice.set('card-info');
      else if (step === 'card-info') session.practice.set('card-demo');
      else if (step === 'card-demo') { session.selected.set(null); session.practice.set('lever'); }
    };
    window.addEventListener('pointerdown', advance, true);
    return () => window.removeEventListener('pointerdown', advance, true);
  }, [practice]);
  useEffect(() => {
    let raf = 0;
    const track = () => {
      const el = coachTarget(coach?.step);
      const r = el?.getBoundingClientRect();
      const at = coach?.at;
      const size = at?.size ?? 64;
      const run = practice === 'funnel' ? practiceFunnelRun(build) : null;
      const tile = coach?.step.tile;
      const chain = run && at && tile ? run.map(t => ({ x: at.x + (t.x - tile.x) * size, y: at.y + (t.y - tile.y) * size })) : null;
      const next = chain?.length ? { x: Math.min(...chain.map(p => p.x)) - size / 2 - 6, y: Math.min(...chain.map(p => p.y)) - size / 2 - 6, w: Math.max(...chain.map(p => p.x)) - Math.min(...chain.map(p => p.x)) + size + 12, h: Math.max(...chain.map(p => p.y)) - Math.min(...chain.map(p => p.y)) + size + 12 } : r ? { x: r.left - 6, y: r.top - 6, w: r.width + 12, h: r.height + 12 } : at ? { x: at.x - size / 2, y: at.y - size / 2, w: size, h: size } : null;
      setRect(old => old?.x === next?.x && old?.y === next?.y && old?.w === next?.w && old?.h === next?.h ? old : next);
      raf = requestAnimationFrame(track);
    };
    track();
    return () => cancelAnimationFrame(raf);
  }, [coach, practice, build]);
  if (!rect || practice === 'inlet-slot') return null;
  const pulse = coach?.at ? { x: coach.at.x, y: coach.at.y, size: coach.at.size ?? 64 } : null;
  const placing = practice === 'inlet' || practice === 'lever' || practice === 'funnel' || practice === 'house';
  return <>
    <svg class="tutorial-shade" width="100%" height="100%" aria-hidden="true">
      <defs>
        <filter id="tutorial-feather" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="14" />
          <feComponentTransfer><feFuncA type="linear" slope="2" /></feComponentTransfer>
        </filter>
        <mask id="tutorial-cutout" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
          <rect width="100%" height="100%" fill="white" />
          <rect x={rect.x - 12} y={rect.y - 12} width={rect.w + 24} height={rect.h + 24} rx="7" fill="black" filter="url(#tutorial-feather)" />
        </mask>
      </defs>
      <rect width="100%" height="100%" fill="rgba(12,17,22,.58)" mask="url(#tutorial-cutout)" />
    </svg>
    {(practice?.startsWith('card-') || coach?.step.slot) && <div class="tutorial-card-focus" style={{ left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` }} aria-hidden="true" />}
    {placing && tool !== 'select' && pulse && <div class="tutorial-pulse" style={{ left: `${pulse.x}px`, top: `${pulse.y}px`, width: `${pulse.size}px`, height: `${pulse.size}px` }} aria-hidden="true"><i /><i /></div>}
  </>;
}

function CoachFinger() {
  const coach = useObs(session.coach);
  const [slotAt, setSlotAt] = useState<{ x: number; y: number } | null>(null);
  // follow the slot every frame (it can appear a moment later, when the item bar switches tab)
  useEffect(() => {
    const id = coach?.step.slot;
    const target = coach?.step.target;
    if (!id && !target) return setSlotAt(null);
    let raf = 0;
    const place = () => {
      const el = coachTarget(coach?.step);
      const r = el?.getBoundingClientRect();
      setSlotAt((cur) => (!r ? null : cur && cur.x === r.left + r.width / 2 && cur.y === r.top ? cur : { x: r.left + r.width / 2, y: r.top }));
      raf = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [coach?.step.slot, coach?.step.target]);
  const [onBtn, setOnBtn] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (coach?.step.id !== 'flip') return setOnBtn(null);
    let raf = 0;
    const track = () => {
      const el = document.querySelector<HTMLElement>('[data-coach="lever-on"]');
      const r = el?.getBoundingClientRect();
      setOnBtn((cur) => (r ? (cur && cur.x === r.left + r.width / 2 && cur.y === r.top ? cur : { x: r.left + r.width / 2, y: r.top }) : null));
      raf = requestAnimationFrame(track);
    };
    track();
    return () => cancelAnimationFrame(raf);
  }, [coach?.step.id]);
  if (!coach?.step.text || session.practice.value === 'inlet-slot') return null;
  if (coach.step.id === 'flip' && onBtn)
    return (
      <div class="coach on-slot" style={{ left: `${onBtn.x}px`, top: `${onBtn.y}px` }} aria-live="polite">
        <CoachSay x={onBtn.x} y={onBtn.y} text="Switch on" />
        <svg class="coach-hand" viewBox="0 0 40 48" aria-hidden="true">
          <path
            d="M15 4 C15 1.5 19 1.5 19 4 V20 L19.5 14 C19.5 11.5 23.5 11.5 23.5 14 V21 L24 16.5 C24 14 28 14 28 16.5 V23 L28.5 19.5 C28.5 17 32.5 17 32.5 19.5 V31 C32.5 39 27 45 20 45 C14 45 10.5 41.5 8 36 L4 27 C3 24.5 6.5 22.5 8.5 25 L15 32 Z"
            fill="#fff"
            stroke="#1a1f24"
            stroke-width="2.6"
            stroke-linejoin="round"
            transform="rotate(180 20 24)"
          />
        </svg>
      </div>
    );
  if (!coach.step.slot && !coach.step.tile && !coach.step.target)
    return (
      <div class={`coach-banner ${session.practice.value ? 'tutorial-text' : ''} ${session.practice.value === 'charge-wait' ? 'tutorial-quiet' : ''}`} key={`${coach.step.id}:${coach.step.text}`} aria-live="polite">
        {coach.step.text}
      </div>
    );
  const at = coach.step.slot || coach.step.target ? slotAt : coach.at;
  if (!at) return null;
  return (
    <div class={`coach ${coach.step.slot || coach.step.target ? 'on-slot' : 'on-tile'}`} style={{ left: `${at.x}px`, top: `${at.y}px` }} aria-live="polite">
      <CoachSay key={`${coach.step.id}:${coach.step.text}`} x={at.x} y={at.y} text={coach.step.text} />
      <svg class="coach-hand" viewBox="0 0 40 48" aria-hidden="true">
        <path
          d="M15 4 C15 1.5 19 1.5 19 4 V20 L19.5 14 C19.5 11.5 23.5 11.5 23.5 14 V21 L24 16.5 C24 14 28 14 28 16.5 V23 L28.5 19.5 C28.5 17 32.5 17 32.5 19.5 V31 C32.5 39 27 45 20 45 C14 45 10.5 41.5 8 36 L4 27 C3 24.5 6.5 22.5 8.5 25 L15 32 Z"
          fill="#fff"
          stroke="#1a1f24"
          stroke-width="2.6"
          stroke-linejoin="round"
          transform="rotate(180 20 24)"
        />
      </svg>
    </div>
  );
}

/** What to call a rock or tree by its size. */
function rockName(type: 'rock' | 'tree', w: number, h: number): string {
  const n = w * h;
  if (type === 'tree') {
    const names: Record<string, [string, string]> = { orchard: ['Old apple tree', 'Apple tree'], graveyard: ['Old dead tree', 'Dead tree'], canyon: ['Giant saguaro', 'Saguaro'], snow: ['Great pine', 'Pine'], swamp: ['Old willow', 'Willow'], blight: ['Giant mushroom', 'Mushroom'] };
    return (names[session.day.scene ?? ''] ?? ['Big oak', 'Tree'])[n >= 4 ? 0 : 1] as string;
  }
  return n >= 4 ? 'Boulder' : n >= 2 ? 'Rock' : 'Stone';
}

/** A rock: what it does, and the button to clear it for build time. */
function RockCard() {
  const sel = useObs(session.selected);
  const anchor = useObs(session.selAnchor);
  useObs(session.cleared);
  const left = useObs(session.clock.left);
  const rock = sel ? (session.day.obstacles ?? []).find((o) => covers(o, sel.x, sel.y)) : undefined;
  const { ref, side, style } = useFloatingCard(rock ? anchor : null);
  if (!rock || !anchor) return null;
  const can = session.mode !== 'demo' || left - rock.clearSeconds >= 5;
  return (
    <div class={`inspector floating ${side}`} ref={ref} style={style}>
      {(session.day.scene ?? 'meadow') === 'meadow' ? (
        <div class={rock.type === 'tree' ? 'insp-tree' : 'insp-rock'} aria-hidden="true" />
      ) : (
        <img src={icon(`obs_${session.day.scene}_${rock.type}`)} alt="" />
      )}
      <div class="insp-body">
        <div class="insp-title">
          {rockName(rock.type, rock.w ?? 1, rock.h ?? 1)}
          <span class="insp-power">
            {rock.w ?? 1}×{rock.h ?? 1}
          </span>
        </div>
        <div class="insp-sub">
          Blocks zombies and building. Clear it for {obstacleYield(rock).n} {obstacleYield(rock).material}.
        </div>
        <button
          class="repair-btn"
          disabled={!can}
          onClick={() => {
            const why = clearRock(rock.x, rock.y);
            if (why) toast(why);
          }}
        >
          <IconWrench />
          {rock.type === 'tree' ? 'Cut down' : 'Clear'} (−{fmtClock(rock.clearSeconds)})
        </button>
        {!can && <div class="insp-note">Not enough build time left</div>}
      </div>
    </div>
  );
}

/**
 * The part card: floats just above the selected part (below it near the top of
 * the screen), centred on it and kept on screen. Only for a selected placed part.
 */
function Inspector() {
  const practice = useObs(session.practice);
  const sel = useObs(session.selected);
  const anchor = useObs(session.selAnchor);
  const c = useObs(session.store.contraption);
  useObs(session.repaired);
  const left = useObs(session.clock.left);
  useObs(session.raid); // during a raid: refresh the live numbers
  const raidPhase = useObs(session.phase) === 'raid';
  const fxIndex = sel ? fixtureAt(session.day, sel.x, sel.y) : -1;
  const fixture = fxIndex >= 0 ? session.day.fixtures?.[fxIndex] : undefined;
  const selPart = sel
    ? (c.parts.find((p) => p.x === sel.x && p.y === sel.y) ??
      workingFixtures(session.day).find((p) => p.x === sel.x && p.y === sel.y))
    : undefined;
  const type = selPart?.type ?? (fixture?.broken ? fixture.type : undefined);
  const { ref: cardRef, side, style: pos } = useFloatingCard(type && hasPartDef(type) ? anchor : null);
  if (!type || !hasPartDef(type) || !anchor) return null;
  const def = partDef(type);

  // A broken map machine: what it is, and the repair button.
  if (fixture?.broken && fxIndex >= 0) {
    const cost = fixture.repairSeconds;
    const can = session.mode !== 'demo' || left - cost >= 5;
    return (
      <div class={`inspector floating ${side}`} ref={cardRef} style={pos}>
        <img src={icon(type)} alt="" class="insp-broken-img" />
        <div class="insp-body">
          <div class="insp-title">
            ???
            <span class="insp-power bad">Broken</span>
          </div>
          <div class="insp-sub">???</div>
          <button class="repair-btn" disabled={!can || session.phase.value !== 'build'} onClick={() => repairFixture(fxIndex)}>
            <IconWrench />
            Repair (−{fmtClock(cost)})
          </button>
          {!can && <div class="insp-note">Not enough build time left</div>}
        </div>
      </div>
    );
  }
  if (!selPart) return null;
  // (a map machine is as it is: nothing on it to set)
  const own = selPart.id < FIXTURE_ID_BASE;

  // Live power for a selected placed part (the build preview: inlet + chips, no zombies).
  let power: { text: string; ok: boolean } | null = null;
  {
    const pv = powerPreview(session.day, c);
    const got = pv.inputs.get(selPart.id) ?? { c: 0, t: 0 };
    const s = Math.max(got.c, got.t);
    const powered = session.simple ? 'Powered' : `Powered, ${Math.round(powerMul(s) * 100)}% power`;
    const plates = Object.values(pv.plateTrap);
    if (def.oneTrap) {
      const runs = [...c.parts, ...workingFixtures(session.day)].find((q) => q.id === pv.plateTrap[selPart.id]);
      power = runs ? { text: `Runs the ${(SHORT[runs.type] ?? partLabel(runs.type)).toLowerCase()}`, ok: true } : { text: 'No trap on it yet', ok: false };
    } else if (def.kind === 'action')
      power = plates.includes(selPart.id)
        ? { text: 'On a pressure plate', ok: true }
        : pv.plateOver.includes(selPart.id)
          ? { text: 'Plate runs another trap', ok: false }
          : def.sensorOnly
            ? { text: 'Needs a pressure plate', ok: false }
            : s >= def.needs && (pv.loaded.includes(selPart.id) || pv.leverPowered.includes(selPart.id))
          ? { text: powered, ok: true }
          : s >= def.needs
            ? { text: `Generator full (${inletMax(session.day)} of ${inletMax(session.day)})`, ok: false }
            : s > 0
              ? { text: session.simple ? 'Too far from its power' : `Too weak (${s} of ${def.needs})`, ok: false }
              : { text: 'No power yet', ok: false };
    else if (def.kind === 'chip') power = s > 0 ? { text: session.simple ? 'Powered' : `Input ${s}`, ok: true } : { text: 'No input yet', ok: false };
  }
  let strength = (() => {
    const got = powerPreview(session.day, c).inputs.get(selPart.id);
    return got ? Math.max(got.c, got.t) : null;
  })();
  // During the raid the card is read-only and live: the sim's signal, status and wear.
  const live = raidPhase ? (session.raidSim?.parts.find((q) => q.id === selPart.id) ?? null) : null;
  if (live) {
    strength = Math.max(live.input.c, live.input.t);
    if (def.kind === 'action')
      power = live.s.worn
        ? { text: 'Worn out', ok: false }
        : live.active || strength >= def.needs
          ? { text: 'Working', ok: true }
          : { text: 'Waiting for power', ok: false };
  }
  const dur = def.durability;
  const wearLeft = dur ? Math.max(0, Math.round(dur - (live?.s.wear ?? 0))) : null;
  const latchOn = !raidPhase && selPart?.type === 'latch' ? (selPart.config?.on ?? 0) > 0 : null;
  const delay = !raidPhase && selPart?.type === 'delay' ? (selPart.config?.delay ?? 5) : null;
  const blink = selPart?.type === 'delay' ? (selPart.config?.blink ?? 0) > 0 : false;
  const setCfg = (patch: Record<string, number>) =>
    selPart && session.store.apply((cc) => configurePart(cc, selPart.id, { ...selPart.config, ...patch }));

  return (
    <div class={`inspector floating ${side}`} ref={cardRef} style={pos}>
      <img src={icon(type)} alt="" />
      <div class="insp-body">
        <div class="insp-title">
          {def.label}
          {power && <span class={`insp-power ${power.ok ? 'ok' : 'bad'}`}>{power.text}</span>}
        </div>
        {!session.simple && strength !== null && def.kind !== 'trigger' && !def.sensorOnly && <SignalMeter s={strength} needs={def.kind === 'action' ? def.needs : undefined} />}
        <div class="insp-sub">{(type === 'delay' && blink ? BLINK_INFO : PART_INFO[type]) ?? ''}</div>
        {!raidPhase && <div data-tutorial="demo"><PartLive type={type} /></div>}
        {raidPhase && dur && wearLeft !== null && !session.simple && (
          <span class="dur">
            {`${wearLeft}/${dur}`}
            <span class="dur-bar">
              <i class={wearLeft / dur > 0.5 ? 'hi' : wearLeft / dur > 0.2 ? 'mid' : 'low'} style={{ width: `${(wearLeft / dur) * 100}%` }} />
            </span>
          </span>
        )}
        {selPart.type === 'latch' && raidPhase && live && !session.watching.value && (
          <button class="repair-btn batt-go" onClick={() => session.actions.activate(selPart.id)}>
            {live.s.on ? 'Flip it off' : 'Flip it on'}
          </button>
        )}
        {selPart.type === 'battery' && raidPhase && live && !session.watching.value && <BatteryControl id={selPart.id} charge={live.s.charge ?? 0} on={!!live.s.on} full={(selPart.config?.charge ?? 80) as number} />}
        {selPart && selPart.type === 'mortar' && (
          <div class="insp-controls">
            <div class="ammo">
              <span class="ammo-label">Shells</span>
              <span class="ammo-pips" aria-label={`${raidPhase && live ? (live.s.ammo ?? 0) : (selPart.config?.ammo ?? 0)} shells`}>
                {Array.from({ length: Math.max(raidPhase && live ? (selPart.config?.ammo ?? 0) : (selPart.config?.ammo ?? 0), 1) }, (_, i) => (
                  <i key={i} class={i < (raidPhase && live ? (live.s.ammo ?? 0) : (selPart.config?.ammo ?? 0)) ? 'full' : ''} />
                ))}
              </span>
              {!raidPhase && own && (
                <span class="insp-seg" role="group" aria-label="Load stone">
                  <button
                    disabled={(selPart.config?.ammo ?? 0) <= 0}
                    onClick={() => setCfg({ ammo: Math.max(0, (selPart.config?.ammo ?? 0) - 1) })}
                  >
                    Unload
                  </button>
                  <button
                    disabled={session.store.inventory.materials.stone <= 0}
                    onClick={() => setCfg({ ammo: (selPart.config?.ammo ?? 0) + 1 })}
                  >
                    Load stone
                  </button>
                </span>
              )}
            </div>
          </div>
        )}
        {selPart.type === 'wrecking_ball' && !raidPhase && own && (
          <div class="insp-controls">
            <ChainSlider value={ballChain(selPart.config).reach} onSet={(chain) => setCfg({ chain })} />
          </div>
        )}
        {latchOn !== null && selPart && (
          <div class="insp-controls">
            <div class="insp-seg" role="group" aria-label="Switch">
              <button class={!latchOn ? 'on' : ''} onClick={() => { if (latchOn) sfx.play('circuitBreak', { vol: 0.6 }); setCfg({ on: 0 }); }}>
                Off
              </button>
              <button class={latchOn ? 'on blink' : ''} data-coach="lever-on" onClick={() => { if (!latchOn) sfx.play('powerOn'); setCfg({ on: 1 }); session.selected.set(null); }}>
                On
              </button>
            </div>
          </div>
        )}
        {delay !== null && selPart && (
          <div class="insp-controls">
            <div class="insp-seg" role="group" aria-label="Mode">
              <button class={!blink ? 'on' : ''} onClick={() => setCfg({ blink: 0 })}>
                Wait
              </button>
              <button class={blink ? 'on blink' : ''} onClick={() => setCfg({ blink: 1 })}>
                Blink
              </button>
            </div>
            <div class="insp-seg" role="group" aria-label={blink ? 'Beat' : 'Wait'}>
              {DELAY_STEPS.map((d) => (
                <button key={d} class={d === delay ? 'on' : ''} onClick={() => setCfg({ delay: d })}>
                  {d / 10}s
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {def.rotatable && !raidPhase && own && (
        <button class="icon-btn" title="Turn (R)" onClick={() => session.actions.rotate()}>
          <IconRotate />
        </button>
      )}
    </div>
  );
}

/** The wrecking ball's chain: drag the ball (or tap a notch) to let out more of it. */
function ChainSlider(p: { value: number; onSet(v: number): void }) {
  const first = BALL_CHAINS[0]!.reach;
  const last = BALL_CHAINS[BALL_CHAINS.length - 1]!.reach;
  const set = (v: number) => {
    if (v === p.value) return;
    p.onSet(v);
    sfx.play('click');
  };
  return (
    <label class="chain" style={{ '--at': (p.value - first) / (last - first) } as Record<string, number>}>
      <span class="ammo-label">Chain</span>
      <span class="chain-track">
        <i class="chain-post" />
        <i class="chain-run" />
        <input type="range" min={first} max={last} step={0.5} value={p.value} aria-label="Chain length" aria-valuetext={`${p.value} tiles`} onInput={(e) => set(Number((e.currentTarget as HTMLInputElement).value))} />
      </span>
      <b>{p.value}</b>
    </label>
  );
}

/**
 * Signal strength as five bars (full at 9+, a sensor one tile away), with the
 * number: the same strength the wires show, and what it means for damage.
 */
function SignalMeter(p: { s: number; needs?: number }) {
  const bars = Math.min(5, Math.ceil(p.s / 2));
  return (
    <div class="sig" title={`Signal strength ${p.s}, damage x${powerMul(p.s).toFixed(2)}`}>
      <span class="sig-bars">
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} class={i < bars ? `on b${bars}` : ''} style={{ height: `${5 + i * 3}px` }} />
        ))}
      </span>
      <span class="sig-text">Signal {p.s}</span>
      {p.needs !== undefined && <span class={`sig-need ${p.s >= p.needs ? 'ok' : 'low'}`}>needs {p.needs}+</span>}
    </div>
  );
}

/**
 * The battery's raid control: Activate (once), then the charge running down;
 * empty when it's spent.
 */
function BatteryControl(p: { id: number; charge: number; on: boolean; full: number }) {
  const left = (p.charge / 10).toFixed(1);
  if (p.on)
    return (
      <div class="batt running">
        <span class="batt-bar">
          <i style={{ width: `${(p.charge / p.full) * 100}%` }} />
        </span>
        <span>Running, {left}s left</span>
      </div>
    );
  if (p.charge <= 0) return <div class="batt empty">Empty</div>;
  return (
    <button class="repair-btn batt-go" onClick={() => session.actions.activate(p.id)}>
      Activate ({left}s of power)
    </button>
  );
}

const DELAY_STEPS = [5, 10, 20];
const BLINK_INFO = 'Pulses steady power on and off.';

/**
 * Pressing Fight early: the clock races down to zero like time skipping ahead,
 * with streaks rushing past and the sun setting fast, then the raid begins.
 */
function TimeWarp() {
  const on = useObs(session.warp);
  if (!on) return null;
  return (
    <div class="timewarp" aria-hidden="true">
      <div class="tw-sky" />
      <svg class="tw-arc" viewBox="0 0 100 40" preserveAspectRatio="none">
        <path d="M6 38 Q50 -8 94 38" />
      </svg>
      <div class="tw-sun" />
      <div class="tw-moon" />
      <div class="tw-night">Nightfall</div>
    </div>
  );
}

/** One line on what each part does (the inspector card). */
const PART_INFO: Record<string, string> = {
  pressure_plate: 'Zombies trigger trap power.',
  battery: 'Switch on for a burst of power.',
  delay: 'Delays power without weakening it.',
  tesla_coil: 'Zaps zombies in a chain.',
  mortar: 'Shells the biggest crowd.',
  flame_vent: 'Burns zombies over walls.',
  crusher: 'Crushes zombies beneath it.',
  wrecking_ball: 'Swings to hit and knock back zombies.',
  saw_blade: 'Cuts zombies that cross it.',
  spike_floor: 'Stabs and slows zombies.',
  piston: 'Pushes and stuns zombies.',
  latch: 'Switch on to power wires and nearby traps.',
};

// ---- raid -----------------------------------------------------------------------

/**
 * Night falls when the raid starts: a cold blue wash and a dark vignette over the
 * world (under the HUD). When zombies close in on the house a red heartbeat
 * pulses in from the screen edges, stronger and faster the closer they are.
 */
function NightFx() {
  const danger = useObs(session.danger);
  const beat = useObs(session.beat);
  const phase = useObs(session.phase);
  const left = useObs(session.clock.left);
  // (the dusk and moonlight colours are drawn in the world: see render/nightLight.ts)
  const { night } = duskAt(phase, session.mode, left, session.day.buildSeconds);
  return (
    <div class="nightfx" aria-hidden="true">
      <div class="vignette" style={{ opacity: 0.25 + 0.75 * night }} />
      {/* keyed by the beat count so the one-shot thump animation restarts on every heartbeat */}
      <div key={beat} class={`danger ${danger > 0 ? 'on' : ''}`} style={{ '--danger': danger }} />
    </div>
  );
}

/** The raid actions: two spells (one each a night) and Overcharge (on a cooldown). Tap one, then tap the lawn. */
function RaidActions() {
  const r = useObs(session.raid);
  const aim = useObs(session.raidAim);
  const replaying = useObs(session.replaying);
  const practice = useObs(session.practice);
  if (!r || replaying) return null;
  const toggle = (a: 'lightning' | 'freeze' | 'overcharge') => {
    if (practice && practice !== a) return;
    session.raidAim.set(aim === a ? null : a);
  };
  const coolPct = Math.round((r.overCool / 150) * 100);
  return (
    <div class="raid-actions">
      <div class="ra-row">
        <button data-ability="lightning" class={`ra2 ra-lightning ${aim === 'lightning' ? 'on' : ''}`} disabled={r.spells.lightning <= 0 || !!practice && practice !== 'lightning'} onClick={() => toggle('lightning')}>
          <span class="ra-ico">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 L5 13 H11 L9 22 L19 9 H13 Z" fill="currentColor" /></svg>
          </span>
          <span class="ra-txt">
            <b>Lightning</b>
            <small>{r.spells.lightning > 0 ? '1 left tonight' : 'used'}</small>
          </span>
        </button>
        <button data-ability="freeze" class={`ra2 ra-freeze ${aim === 'freeze' ? 'on' : ''}`} disabled={r.spells.freeze <= 0 || !!practice && practice !== 'freeze'} onClick={() => toggle('freeze')}>
          <span class="ra-ico">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 V22 M3.5 7 L20.5 17 M20.5 7 L3.5 17 M9 3.5 L12 6 L15 3.5 M9 20.5 L12 18 L15 20.5" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" /></svg>
          </span>
          <span class="ra-txt">
            <b>Freeze</b>
            <small>{r.spells.freeze > 0 ? '1 left tonight' : 'used'}</small>
          </span>
        </button>
        <button data-ability="overcharge" class={`ra2 ra-over ${aim === 'overcharge' ? 'on' : ''}`} disabled={r.overCool > 0 || !!practice && practice !== 'overcharge'} onClick={() => toggle('overcharge')} style={{ '--cool': `${100 - coolPct}%` }}>
          <span class="ra-ico">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 L14 9 H20 L15 13 L17 20 L12 16 L7 20 L9 13 L4 9 H10 Z" fill="currentColor" /></svg>
          </span>
          <span class="ra-txt">
            <b>Overcharge</b>
            <small>{r.overCool > 0 ? `ready in ${Math.ceil(r.overCool / 10)}s` : 'ready'}</small>
          </span>
        </button>
      </div>
    </div>
  );
}

function RaidBar() {
  const r = useObs(session.raid);
  const replaying = useObs(session.replaying);
  const practice = useObs(session.practice);
  // (the bar and the row of powers above it take the wider one's width, so they line up edge to edge
  // and neither's buttons spill out)
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = document.querySelector<HTMLElement>('#ui .ra-row');
    const me = bar.current;
    if (!row || !me) return;
    const fit = () => {
      row.style.minWidth = me.style.minWidth = '';
      const w = Math.max(row.offsetWidth, me.offsetWidth);
      row.style.minWidth = me.style.minWidth = `${w}px`;
    };
    const ro = new ResizeObserver(() => requestAnimationFrame(fit));
    ro.observe(row);
    fit();
    return () => {
      ro.disconnect();
      row.style.minWidth = '';
    };
  }, [!!r, replaying]);
  if (!r || replaying) return null;
  return (
    <div class="raidbar" ref={bar} style={{ boxSizing: 'border-box' }}>
      <div class="raid-stats">
          {!practice && (r.spare.wood > 0 || r.spare.stone > 0) && (
            <span class="ra-spare" title="Tap a hit wall to mend it">
              {r.spare.wood > 0 && <span><img src={icon('wood')} alt="Wood" />{r.spare.wood}</span>}
              {r.spare.stone > 0 && <span><img src={icon('stone')} alt="Stone" />{r.spare.stone}</span>}
            </span>
          )}

        <span>
          <b>{r.killed}</b> killed
        </span>
        <span>
          <b>{r.alive}</b> on the map
        </span>
        {r.stone !== null && (
          <span class={`raid-stone ${r.stone ? '' : 'out'}`} title="Stone left in your mortars" key={r.stone}>
            <img src={icon('stone')} alt="Stone" />
            <b>{r.stone}</b> {r.stone ? 'left' : 'not loaded'}
          </span>
        )}
      </div>
      <div class="seg">
        {/* (the tutorial pauses the raid itself, for its lessons) */}
        {!practice && (
          <button class={`seg-btn ${r.paused ? 'active' : ''}`} onClick={() => session.actions.togglePause()} aria-label="Pause">
            {r.paused ? <IconPlay /> : <IconPause />}
          </button>
        )}
        {([1, 2, 4] as const).map((s) => (
          <button key={s} class={`seg-btn ${r.speed === s ? 'active' : ''}`} onClick={() => session.actions.setSpeed(s)}>
            {s}×
          </button>
        ))}
      </div>
    </div>
  );
}

/** The end of a night: won, it's the battlefield itself with a banner over it; lost, a poster of the moment they got in. */
function Result() {
  const r = useObs(session.result);
  if (!r) return null;
  return r.outcome === 'won' ? <Won r={r} /> : <Lost r={r} />;
}

/** Back to the player's own night (their win, if they've won it). */
const tonight = (label: string) => (
  <button class="big-btn" onClick={() => session.actions.home()}>
    {label}
  </button>
);
const homeLabel = () => (session.left?.result ? 'Back to my win' : 'Back to tonight');

function Won({ r }: { r: RaidResult }) {
  const practice = useObs(session.practice) === 'won';
  const scoring = useScoring();
  const seen = session.watching.value;
  const target = session.challenge.value;
  const goal = target && r.run ? targetOf(target.result.size, isImproved(r.run.build, target.run.build)) : 0;
  const beat = !!target && r.size !== undefined && r.size <= goal;
  const demo = session.mode === 'demo';
  const own = demo && !seen && !target && !practice;
  const points = demo && r.run && r.size !== undefined ? scoreFor({ outcome: 'won', size: r.size, seconds: r.seconds }, r.run.left, r.run.level) : null;
  useEffect(() => {
    if (!practice || scoring) return;
    const next = (event?: Event) => {
      if (session.adminOpen.value || session.picking.value || (event?.target as Element | null)?.closest?.('.admin-launch')) return;
      session.actions.finishPractice();
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); next(); } };
    // Let the victory animation settle before a tap can leave it.
    const timer = window.setTimeout(() => {
      window.addEventListener('pointerdown', next);
      window.addEventListener('keydown', key);
    }, 1000);
    return () => { clearTimeout(timer); window.removeEventListener('pointerdown', next); window.removeEventListener('keydown', key); };
  }, [practice, scoring]);
  return (
    <div class={`bf ${practice ? 'tutorial-win' : ''} ${practice && scoring ? 'reward-handoff' : ''}`}>
      {/* (for a win of the player's own, not one they're watching) */}
      <div class="bf-confetti" aria-hidden="true">
        {Array.from({ length: seen ? 0 : 26 }, (_, i) => (
          <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i * 0.31) % 3.4}s`, animationDuration: `${3 + ((i * 7) % 5) * 0.4}s`, background: ['#ffd34d', '#8ff0a4', '#7fe6f0', '#ff8a7a', '#c9a6ff'][i % 5] }} />
        ))}
      </div>
      <div class="bf-top">
        <div class="eyebrow">
          {practice ? 'FIRST NIGHT SURVIVED' : `NIGHT ${session.night} ${seen ? 'WON' : 'SURVIVED'}`}
        </div>
        <h1>{seen ? `${who(seen.by)} won.` : target ? (beat ? `You beat ${whom(target.by)}!` : 'Held, but not beaten.') : 'You held out.'}</h1>
        {practice ? starRow(3) : demo && !target && r.run && r.size !== undefined && starRow(r.stars ?? starsFor(r.run.night, 'won', r.size, r.run.level))}
        {own && <NextStar />}
        {own && !session.trial && session.night === session.calendarTonight && r.run && (
          <button class="replay-btn" onClick={() => session.actions.watch({ id: 'mine', by: session.init?.userName ?? 'you', run: r.run as Run, result: playRun(r.run as Run) }, true)}>
            <IconPlay />
            Replay
          </button>
        )}
        {target && <TryLine r={r} target={target} />}
      </div>
      <div class="bf-bottom">
        <div class="bf-stats">
          {demo && r.size !== undefined ? (
            <div>
              <b>{r.size}</b>
              <span>pieces</span>
            </div>
          ) : (
            <div>
              <b>
                {r.killed}/{r.spawned}
              </b>
              <span>killed</span>
            </div>
          )}
          <div>
            <b>{r.seconds.toFixed(1)}s</b>
            <span>raid</span>
          </div>
          {points !== null && (
            <div>
              <b>{points.toLocaleString('en-US')}</b>
              <span>points</span>
            </div>
          )}
        </div>
        {practice ? (
          <p class="tutorial-victory-continue">Tap anywhere to continue</p>
        ) : session.mode === 'sandbox' ? (
          <button class="big-btn" onClick={() => session.actions.backToBuild()}>
            Back to building
          </button>
        ) : seen ? (
          <>
            <Dare saved={seen} />
            <WatchMore again={seen} />
          </>
        ) : target ? (
          <>
            {beat ? (
              tonight(homeLabel())
            ) : (
              <button class="big-btn" onClick={() => session.actions.restart(true)}>
                Try for fewer
                <small>{goal} pieces or fewer</small>
              </button>
            )}
            <WatchMore again={target} />
          </>
        ) : session.trial ? (
          tonight(homeLabel())
        ) : (
          <WonActions r={r} />
        )}
        {own && !session.trial && <WonFoot />}
        {own && !session.trial && <Week />}
      </div>
    </div>
  );
}

/** How a try at someone's build went, and how that build stands now. */
function TryLine(p: { r: RaidResult; target: SavedRun }) {
  const { r, target } = p;
  const b = r.beat;
  const st = b?.stats;
  return (
    <p class="bf-line try-line">
      {r.outcome === 'won' && (
        <span>
          {r.size} pieces to {whom(target.by)}'s {target.result.size}
        </span>
      )}
      {b?.first && b.beaten && st?.best && st.best.by === session.init?.userName && <span class="gold">New record</span>}
      {st && undefeated(st) && <span class="gold">{who(target.by)} stays undefeated</span>}
      {st && <span>{challengeLine(st)}</span>}
    </p>
  );
}

function Lost({ r }: { r: RaidResult }) {
  const seen = session.watching.value;
  const target = session.challenge.value;
  const showing = useObs(session.showingWhy);
  const n = r.near;
  if (showing)
    return (
      <button class="watch-back why-back" onClick={() => session.actions.showWhy(false)}>
        Back
      </button>
    );
  return (
    <div class="bf lost">
      <div class="bf-embers" aria-hidden="true">
        {Array.from({ length: 22 }, (_, i) => (
          <i key={i} style={{ left: `${(i * 41) % 100}%`, animationDelay: `${(i * 0.37) % 4}s`, animationDuration: `${3.4 + ((i * 7) % 5) * 0.5}s` }} />
        ))}
      </div>
      <div class="bf-top">
        <div class="eyebrow">
          NIGHT {session.night} {seen ? 'LOST' : 'OVERRUN'}
        </div>
        <h1>{seen ? `${who(seen.by)} lost.` : r.reason === 'timeout' ? 'Dawn came too late.' : 'They got in.'}</h1>
        {n && (
          <div class="bf-near">
            <b>{n.big}</b> <span>{n.small}</span>
            {n.best && !seen && <em>Your best yet</em>}
          </div>
        )}
        {target && <TryLine r={r} target={target} />}
      </div>
      <div class="bf-bottom">
        {session.mode === 'sandbox' ? (
          <button class="big-btn" onClick={() => session.actions.backToBuild()}>
            Back to building
          </button>
        ) : seen ? (
          <>
            <Dare saved={seen} />
            <WatchMore again={seen} />
          </>
        ) : (
          <>
            <button class="big-btn" onClick={() => session.actions.restart(true)}>
              Try again
            </button>
            <div class="link-row">
              {target ? (
                <button class="retry-link" onClick={() => session.actions.watch(target)}>
                  Watch their raid
                </button>
              ) : (
                <button class="retry-link" onClick={() => session.actions.restart(false)}>
                  New kit
                </button>
              )}
              {target && (
                <button class="retry-link" onClick={() => session.actions.home()}>
                  {homeLabel()}
                </button>
              )}
              {session.mode === 'demo' && r.run && (
                <button class="retry-link" onClick={() => session.actions.showWhy(true)}>
                  What went wrong?
                </button>
              )}
            </div>

          </>
        )}
      </div>
    </div>
  );
}

/** Won: share it, and three round buttons (where you came, how others did, and the vote). */
function WonActions(p: { r: RaidResult }) {
  const { shared } = p.r;
  const [mine, setMine] = useState<string | undefined>(undefined);
  const vote = useObs(session.vote);
  const voting = useObs(session.voting);
  const setVoting = (v: boolean) => session.voting.set(v);
  // (straight after a win, if they haven't yet)
  useEffect(() => {
    // (not again when they're only back from watching someone)
    if (!vote || session.trial || vote.mine !== null || !session.init?.userName || session.left?.result === p.r) return;
    const t = setTimeout(() => setVoting(true), 1000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => () => setVoting(false), []);
  const waiting = useObs(session.duels)?.open.length ?? 0;
  // (what's waiting, now they've held the night)
  useEffect(() => {
    if (session.init?.userName && !session.trial) {
      void loadDuels();
      void loadBoss();
      void session.api.profile().then((q) => q?.avatar && setMine(q.avatar));
    }
  }, []);
  useObs(session.boss);
  useObs(session.me);
  const waits = bossWaits();
  // (the vote's cast and gone: their part for the boss is next)
  const was = useRef(voting);
  useEffect(() => {
    const closed = was.current && !voting;
    was.current = voting;
    if (!closed || vote?.mine === null || vote?.mine === undefined || !bossWaits() || session.bossAsked) return;
    const raid = session.boss.value?.raid;
    if (raid && !hasWatchedBoss(raid.week)) return;
    session.bossAsked = true;
    const t = setTimeout(() => session.bossOpen.set(true), 450);
    return () => clearTimeout(t);
  }, [voting]);
  const canShare = !!session.init?.userName && !!p.r.run;
  return (
    <div class="bf-actions">
      {shared ? (
        <button class="big-btn" onClick={() => void session.api.sendLink(shared.id, dare(session.night, p.r.size)).catch(() => toast("The link couldn't be made"))}>
          Send a challenge
        </button>
      ) : canShare ? (
        <button class="big-btn" onClick={() => session.sharing.set(true)}>
          <IconShare /> Share
        </button>
      ) : (
        <button class="big-btn" onClick={() => session.watchList.set(true)}>
          Watch builds
        </button>
      )}
      <button class="bf-round" title="Leaderboard" aria-label="Leaderboard" onClick={() => session.boardOpen.set(true)}>
        <IconTrophy />
      </button>
      {session.init?.userName && (
        <button class="bf-round duel" title="Challenge a player" aria-label="Challenge a player" onClick={() => session.streetOpen.set(true)}>
          <IconDuel />
          {!!waiting && <i class="waiting">{waiting}</i>}
        </button>
      )}
      {session.init?.userName && (
        <button class="bf-round me" title="Your yard" aria-label="Your yard" onClick={() => session.yard.set('')}>
          <Face name={session.init.userName} src={mine} />
        </button>
      )}
      {/* (the vote, till it's cast; then the week's boss) */}
      {session.init?.userName && !session.trial && (!vote || vote.mine !== null) && (
        <button class={`bf-round boss ${waits ? 'nudge' : ''}`} title="The big build" aria-label="The big build" onClick={() => session.bossOpen.set(true)}>
          <img src={icon('colossus')} alt="" />
          {waits && <i />}
        </button>
      )}
      {vote && vote.mine === null && !session.trial && session.init?.userName && (
        <button class={`bf-round ${vote.mine === null ? 'nudge' : ''}`} title="Vote for tomorrow" aria-label="Vote for tomorrow" onClick={() => setVoting(true)}>
          <IconVote />
        </button>
      )}
      {voting && (
        <div class="modal-wrap watch-wrap" onClick={(e) => e.target === e.currentTarget && outro(() => setVoting(false))}>
          <div class="card vote-card" role="dialog" aria-label="Vote for tomorrow">
            <button class="watch-x" aria-label="Close" onClick={() => outro(() => setVoting(false))}>
              <IconClose />
            </button>
            <Vote />
            <NextNight />
          </div>
        </div>
      )}
    </div>
  );
}

/** What a challenge's link says. */
const dare = (night: number, size?: number) => `I held Night ${night} of Holdout with ${size ?? '?'} pieces. Beat that.`;

/** The streak as a week of nights: the held ones burn, and the next is waiting. */
function Week() {
  const me = useObs(session.me);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  if (!me || me.streak < 1) return null;
  const lit = ((me.streak - 1) % 7) + 1;
  const first = me.streak - lit; // (nights before this week)
  const mins = Math.max(0, Math.ceil((nextNightAt(now) - now) / 60_000));
  return (
    <div class={`week ${first + 7 >= 30 ? 'violet' : first >= 6 ? 'blue' : ''}`}>
      <div class="week-row" role="img" aria-label={`${me.streak} night streak`}>
        {Array.from({ length: 7 }, (_, i) => (
          <i key={i} class={`${i < lit ? 'on' : i === lit ? 'next' : ''} ${first + i + 1 === 7 ? 'blue' : first + i + 1 === 30 ? 'violet' : ''}`} style={{ animationDelay: `${i * 90}ms` }}>
            {i < lit || (i > lit && (first + i + 1 === 7 || first + i + 1 === 30)) ? <Flame /> : <u>{first + i + 1}</u>}
          </i>
        ))}
      </div>
      <b>
        Come back in{' '}
        <em>
          {mins >= 60 ? `${Math.floor(mins / 60)}h ` : ''}
          {mins % 60}m
        </em>
      </b>
    </div>
  );
}

/** Under the buttons: where you came. */
function WonFoot() {
  const me = useObs(session.me); // (it's told of a win a moment after)
  const [b, setB] = useState<Board | null>(null);
  useEffect(() => {
    let on = true;
    void session.api.board().then((x) => on && setB(x));
    return () => void (on = false);
  }, [me]);
  const mine = b?.ok ? b.mine.tonight : null;
  if (!mine) return null;
  return (
    <p class="bf-foot">
      {mine && <span>{mine.of === 1 ? 'First to win tonight' : `${nth(mine.rank)} of ${mine.of.toLocaleString('en-US')}`}</span>}
    </p>
  );
}

/** Under someone's raid: watch it again, or (once tonight's won) another. */
function WatchMore(p: { again: SavedRun }) {
  const beat = session.challenge.value && session.result.value?.outcome === 'won';
  return (
    <div class="link-row">
      {!beat && (
        <button class="retry-link" onClick={() => session.actions.home()}>
          {homeLabel()}
        </button>
      )}
      <button class="retry-link" onClick={() => session.actions.watch(p.again)}>
        {session.watching.value ? 'Watch again' : 'Watch their raid'}
      </button>
    </div>
  );
}

const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

/** Every part there is, on a blueprint: the ones not found yet are black shapes. */
const ALL_PARTS = ['saw_blade', 'latch', ...CRATES.flat()];
function Parts() {
  const me = useObs(session.me);
  // (a part found in a chest that's not been opened isn't given away)
  const locked = me?.parts ? new Set(PART_ORDER.filter(type => (me.parts?.[type] ?? 0) < 100)) : lockedFrom(me ? foundOf(me.seen).got : session.ownGot ?? PART_ORDER.length);
  const [on, setOn] = useState(ALL_PARTS[0] as string);
  const close = () => outro(() => session.partsOpen.set(false));
  useEffect(() => {
    session.clock.hold(true);
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      session.clock.hold(false);
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
  const name = (t: string) => (locked.has(t) ? '???' : (SHORT[t] ?? partLabel(t)));
  const kind = locked.has(on) ? null : slotKind(`part:${on}`, true);
  return (
    <div class="modal-wrap watch-wrap" onClick={(e) => e.target === e.currentTarget && close()}>
      <div class="parts-sheet" role="dialog" aria-label="Parts">
        <div class="parts-head">
          <h1>Parts</h1>
          <span>
            {ALL_PARTS.length - locked.size} of {ALL_PARTS.length}
          </span>
          <button class="watch-x" aria-label="Close" onClick={close}>
            <IconClose />
          </button>
        </div>
        <div class="parts-grid" onScroll={(e) => e.currentTarget.parentElement?.classList.toggle('scrolled', e.currentTarget.scrollTop > 2)}>
          {ALL_PARTS.map((t) => (
            <button key={t} class={`${locked.has(t) ? 'locked' : ''} ${on === t ? 'on' : ''}`} aria-pressed={on === t} onClick={() => setOn(t)}>
              <img src={icon(t)} alt="" />
              <span>{name(t)}</span>
            </button>
          ))}
        </div>
        <div class="parts-foot" key={on}>
          {locked.has(on) ? <img class="locked" src={icon(on)} alt="" /> : <PartLive type={on} />}
          <div>
            <b>
              {name(on)}
              {kind && <span class={`kind-tag ${kind.cls}`}>{kind.tag}</span>}
            </b>
            <p>{locked.has(on) ? '???' : PART_INFO[on]}</p>
            {!locked.has(on) && <StatTiles type={on} />}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Tonight's top 10 by points, and the most stars of all time. */
function Leaderboard() {
  const revision = useObs(session.me)?.adminRevision;
  const [b, setB] = useState<Board | null>(null);
  const [tab, setTab] = useState<'tonight' | 'stars'>('tonight');
  const close = () => outro(() => session.boardOpen.set(false));
  useEffect(() => {
    let on = true;
    session.clock.hold(true);
    void session.api.board().then((x) => on && setB(x));
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      on = false;
      session.clock.hold(false);
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
  const rows = b?.[tab] ?? [];
  const mine = b?.mine[tab];
  return (
    <div class="modal-wrap watch-wrap" onClick={(e) => e.target === e.currentTarget && close()}>
      <div class="card watch-list" role="dialog" aria-label="Leaderboard">
        <div class="watch-head">
          <h1 class="stage-title">Leaderboard</h1>
          <button class="watch-x" aria-label="Close" onClick={close}>
            <IconClose />
          </button>
        </div>
        <div class={`board-tabs at-${tab}`} role="tablist">
          <i class="board-pill" aria-hidden="true" />
          <button role="tab" aria-selected={tab === 'tonight'} class={tab === 'tonight' ? 'on' : ''} onClick={() => setTab('tonight')}>
            Tonight
          </button>
          <button role="tab" aria-selected={tab === 'stars'} class={tab === 'stars' ? 'on' : ''} onClick={() => setTab('stars')}>
            All-time stars
          </button>
        </div>
        {!b && <p class="watch-note">Loading...</p>}
        {b && !b.ok && <p class="watch-note">The leaderboard didn't load. Try again in a moment.</p>}
        {b?.ok && !rows.length && <p class="watch-note">{tab === 'tonight' ? 'Nobody has won tonight yet. Be the first.' : 'No stars yet.'}</p>}
        <ol class={`board from-${tab}`} key={tab}>
          {rows.map((r, i) => (
            <li key={i} class={r.me ? 'me' : ''} style={{ animationDelay: `${i * 28}ms` }}>
              <i class={`medal m${i + 1}`}>{i + 1}</i>
              <button class="board-who" title={`See u/${r.by}'s yard`} onClick={() => session.yard.set(r.me ? '' : r.by)}>
                u/{r.by}
              </button>
              {r.size !== undefined && <small>{r.size} pieces</small>}
              <span>
                {r.score.toLocaleString('en-US')}
                {tab === 'stars' && <StarIcon />}
              </span>
            </li>
          ))}
          {mine && mine.rank > rows.length && (
            <li class="me gap">
              <i class="medal">{mine.rank}</i>
              <button class="board-who" title="Your yard" onClick={() => session.yard.set('')}>
                u/{session.init?.userName}
              </button>
              <span>
                {mine.score.toLocaleString('en-US')}
                {tab === 'stars' && <StarIcon />}
              </span>
            </li>
          )}
        </ol>
        <ul class="board-note">
          {tab === 'tonight' ? (
            <>
              <li>Fewer pieces</li>
              <li>Faster raid</li>
              <li>Build time left</li>
            </>
          ) : (
            <li>Up to 3 a night</li>
          )}
        </ul>
      </div>
    </div>
  );
}

const Flame = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12.6 1.8 C13.4 6 18.8 8.4 18.8 14.4 C18.8 18.6 15.8 22 12 22 C8.2 22 5.2 18.8 5.2 14.8 C5.2 11.8 6.8 10 8 8.2 C8.6 10 9.4 10.8 10.4 11.2 C9.8 7.6 10.6 4 12.6 1.8 Z" fill="currentColor" />
    <path d="M12.2 12.4 C12.8 14.4 15 15.2 15 17.6 C15 19.4 13.6 20.6 12 20.6 C10.4 20.6 9 19.4 9 17.6 C9 16 10 15.2 10.4 14.4 C11 15 11.4 15.2 11.8 15.2 C11.6 14.2 11.8 13.2 12.2 12.4 Z" fill="#fff3b0" />
  </svg>
);

/** The streak, in the top bar before a night. */
function StreakChip() {
  const me = useObs(session.me);
  if (!me || session.trial || session.mode !== 'demo') return null;
  return (
    <div class={`chip streak-chip ${me.streak ? '' : 'none'}`} title="Nights won in a row">
      <Flame />
      <b>{me.streak}</b>
      <span>night streak</span>
    </div>
  );
}

/** Drafting again on a night that's been played. */
function PlayedNote() {
  const me = useObs(session.me);
  if (!me?.tried || session.trial || session.mode !== 'demo') return null;
  return <p class="played-note">You've already played tonight, but you can play again.</p>;
}

const starRow = (n: number) => (
  <span class="star-row" aria-label={`${n} of 3 stars`}>
    {[1, 2, 3].map((i) => (
      <i key={i} class={i <= n ? 'on' : ''}>
        <StarIcon />
      </i>
    ))}
  </span>
);

/** What to aim for tonight: the pieces three stars take (or a challenge does). */
function NightGoal() {
  const t = session.challenge.value;
  if (t)
    return (
      <span class="goal" title={`Beat ${whom(t.by)}`}>
        <IconParts /> ≤ {targetOf(t.result.size, session.improving)}
      </span>
    );
  if (session.mode !== 'demo') return null;
  return (
    <span class="goal" title="For 3 stars">
      <IconParts /> &lt; {parSize(session.night, session.level)}
    </span>
  );
}

/** A night won: what the next star takes. */
function NextStar() {
  const r = session.result.value;
  if (!r?.run || r.size === undefined || r.veteran) return null;
  const par = parSize(r.run.night, r.run.level);
  const n = r.stars ?? starsFor(r.run.night, 'won', r.size, r.run.level);
  if (n === 1 && starsFor(r.run.night, 'won', r.size, r.run.level) > 1) return <p class="bf-line">Hold without abilities for more stars.</p>;
  if (n === 3) return null;
  return <p class="bf-line">{n === 2 ? `Under ${par} pieces for 3 stars` : `${twoStarSize(par)} pieces or fewer for 2 stars`}</p>;
}


const who = (by: string) => (by === HOUSE ? 'The house' : `u/${by}`);
/** The same, in the middle of a line. */
const whom = (by: string) => (by === HOUSE ? 'the house' : `u/${by}`);

/** Anyone can watch how last night was won: its Build of the Day (the house's own build till there's one). */
function LastNight() {
  const [busy, setBusy] = useState(false);
  if (session.mode !== 'demo') return null;
  // straight into it
  const go = async () => {
    setBusy(true);
    const best = (await session.api.watchList()).items.find((q) => q.best);
    const got = best ? await session.api.getRun(best.id) : null;
    setBusy(false);
    const saved = got?.ok ? got.saved : houseRun(session.tonight)?.saved;
    if (saved) session.actions.watch(saved, true);
    else toast("That build didn't load. Try again in a moment");
  };
  return (
    <button class="last-night" disabled={busy} onClick={() => void go()}>
      <IconPlay />
      {busy ? 'Loading...' : 'Last night'}
    </button>
  );
}

/**
 * The builds there are to watch, one at a time: a big map of it, who built it, how it did,
 * and two buttons. Swipe (or the arrows) for the next. Tonight's only once it's won;
 * last night's best is there for anyone.
 */
function WatchBuilds() {
  const [list, setList] = useState<WatchList | null>(null);
  const [runs, setRuns] = useState<Record<string, SavedRun>>({});
  const [i, setI] = useState(0);
  const [why, setWhy] = useState<string | null>(null);
  const [improve, setImprove] = useState(true);
  const close = () => outro(() => session.watchList.set(false));
  const items = list?.items ?? [];
  const at = Math.min(i, Math.max(0, items.length - 1));
  const w = items[at];
  const go = (by: number) => setI(Math.max(0, Math.min(items.length - 1, at + by)));
  useEffect(() => {
    let on = true;
    session.clock.hold(true);
    void session.api.watchList().then((l) => {
      if (!on) return;
      // (nobody's build from last night yet: the house's own)
      const house = l.items.some((q) => q.best) ? null : houseRun(session.tonight);
      if (house) setRuns((r) => ({ ...r, [house.saved.id]: house.saved }));
      setList(house ? { ...l, ok: true, items: [house.item, ...l.items] } : l);
    });
    return () => {
      on = false;
      session.clock.hold(false);
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  // this one's build, and the next one's ready for the swipe
  useEffect(() => {
    setWhy(null);
    for (const q of [items[at], items[at + 1]]) {
      if (!q || runs[q.id]) continue;
      void session.api.getRun(q.id).then((g) => {
        if (g.ok) setRuns((r) => ({ ...r, [q.id]: g.saved }));
        else if (q.id === w?.id) setWhy(g.reason);
      });
    }
  }, [list, at]);
  const from = useRef<number | null>(null);
  const saved = w ? runs[w.id] : undefined;
  return (
    <div class="modal-wrap watch-wrap" onClick={(e) => e.target === e.currentTarget && close()}>
      <div class="card reel" role="dialog" aria-label="Watch builds">
        <button class="watch-x" aria-label="Close" onClick={close}>
          <IconClose />
        </button>
        <div
          class="reel-map"
          onPointerDown={(e) => (from.current = e.clientX)}
          onPointerUp={(e) => {
            const dx = from.current === null ? 0 : e.clientX - from.current;
            from.current = null;
            if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
          }}
        >
          {saved && w && <BuildMap key={w.id} run={saved.run} />}
          {w?.best && w.by !== HOUSE && <span class="reel-tag">Build of the Day, Night {w.night}</span>}
        </div>
        <div class="reel-info">
          {w ? <Versus key={w.id} w={w} saved={saved} improve={improve} /> : <p class="watch-note">{!list ? 'Loading...' : (list.reason ?? 'Nobody has shared a build tonight yet. Be the first.')}</p>}
          {why && <p class="watch-note">{why}</p>}
        </div>
        {at > 0 && (
          <button class="reel-arrow left" aria-label="Previous" onClick={() => go(-1)}>
            ‹
          </button>
        )}
        {at < items.length - 1 && (
          <button class="reel-arrow right" aria-label="Next" onClick={() => go(1)}>
            ›
          </button>
        )}
        {w && w.by !== session.init?.userName && <HowToBeat improve={improve} onPick={setImprove} />}
        {w && (
          <div class="reel-btns">
            {w.by === session.init?.userName ? (
              <SawButton label="Dare someone" onClick={() => void session.api.sendLink(w.id, dare(w.night, w.size)).catch(() => toast("The link couldn't be made"))} />
            ) : (
              <SawButton label="Can you?" disabled={!saved} onClick={() => saved && session.actions.beat(saved, improve)} />
            )}
            <button class="reel-watch" disabled={!saved} onClick={() => saved && session.actions.watch(saved)}>
              Watch
            </button>
          </div>
        )}
        <p class="reel-foot">{list?.locked ? "Win tonight to see tonight's builds" : items.length > 1 ? `${at + 1} of ${items.length}` : ''}</p>
      </div>
    </div>
  );
}

/** Under a raid that's been watched. */
function Dare(p: { saved: SavedRun }) {
  const [improve, setImprove] = useState(true);
  return (
    <div class="dare-box">
      <HowToBeat improve={improve} onPick={setImprove} />
      <SawButton label="Can you?" sub={`${targetOf(p.saved.result.size, improve)} pieces or fewer`} onClick={() => session.actions.beat(p.saved, improve)} />
    </div>
  );
}

/** How a build stands as an open challenge. */
function Versus(p: { w: WatchItem; saved: SavedRun | undefined; improve: boolean }) {
  const { w, saved } = p;
  const b = saved?.beaten ?? w.beaten;
  const mine = w.by === session.init?.userName;
  const house = w.by === HOUSE;
  const lost = b.tries ? Math.round(((b.tries - b.n) / b.tries) * 100) : 0;
  const used = new Map<string, number>();
  for (const q of saved?.run.build.parts ?? []) used.set(q.type, (used.get(q.type) ?? 0) + 1);
  const points = saved ? scoreFor(saved.result, saved.run.left, saved.run.level) : null;
  return (
    <>
      <div class="vs">
        <div class="vs-side them">
          <small>{who(w.by)}</small>
          <b>{w.size}</b>
          <span>pieces</span>
          <em>{points === null ? ' ' : `${points.toLocaleString('en-US')} points`}</em>
        </div>
        <i class="vs-mark" aria-hidden="true">
          VS
        </i>
        <div class="vs-side you">
          <small>{mine ? 'Them' : 'You'}</small>
          <b>{targetOf(w.size, p.improve && !mine)}</b>
          <span>or fewer</span>
          <em>{p.improve && !mine ? 'their build, 60s' : 'same kit, same night'}</em>
        </div>
      </div>
      <div class="vs-used" aria-label="What it's built from">
        {[...used].map(([t, n]) => (
          <span key={t} title={SHORT[t] ?? partLabel(t)}>
            <img src={icon(t)} alt={SHORT[t] ?? partLabel(t)} />
            {n}
          </span>
        ))}
      </div>
      {!house && (
        <>
          <div class={`vs-meter ${b.tries ? '' : 'none'}`}>
            {!b.tries ? (
              <i style={{ width: '100%' }}>{mine ? 'Nobody has dared to try yet' : 'Nobody has dared to try. Be the first'}</i>
            ) : (
              <>
                <i class="lost" style={{ width: `${lost}%` }}>
                  {undefeated(b) ? `Undefeated: ${challengeLine(b).toLowerCase()}` : lost >= 30 ? `${lost}% lost` : ''}
                </i>
                {b.n > 0 && (
                  <i class="won" style={{ width: `${100 - lost}%` }}>
                    {100 - lost >= 30 ? `${b.n.toLocaleString('en-US')} beat it` : ''}
                  </i>
                )}
              </>
            )}
          </div>
          <p class="vs-best">
            <IconCrown />
            {b.best ? (
              <span>
                <b>{who(b.best.by)}</b> {b.best.score.toLocaleString('en-US')} points, {b.best.size} pieces
              </span>
            ) : (
              <span>The record is open</span>
            )}
          </p>
          {b.mine && <p class="vs-mine">{b.mine === 'won' ? 'You beat it' : 'It beat you'}</p>}
        </>
      )}
    </>
  );
}

/**
 * A chest, after a night is won (or when the next begins): it drops in, three taps smash it, and
 * out comes a piece of one part, more of it the better the night went. Once it's all there, it's theirs.
 */
function Crates() {
  const me = useObs(session.me);
  const phase = useObs(session.phase);
  const r = useObs(session.result);
  const practice = useObs(session.practice);
  const [open, setOpen] = useState<{ type: string; from: number; to: number; done: boolean; at: number; first?: boolean } | null>(null);
  const [at, setAt] = useState(-1); // (-1: shut, 0: the part)
  const [hits, setHits] = useState(0);
  const [ready, setReady] = useState(false);
  const [trying, setTrying] = useState(false);
  const [shown, setShown] = useState(0);
  const voting = useObs(session.voting);
  const fire = useObs(session.streakUp); // (that first)
  const due = !fire && !voting && !!me && !me.lost && foundAt(me) > me.seen && session.mode === 'demo' && !session.trial && !practice;
  const now = due && (phase === 'briefing' || (phase === 'result' && r?.outcome === 'won' && !session.watching.value && !session.challenge.value));
  useEffect(() => {
    if (!now || !me) return;
    const t = setTimeout(
      () => {
        const was = foundOf(me.seen);
        const reward = me.reward;
        const done = reward ? reward.to === 100 : me.got > was.got;
        setAt(-1);
        setHits(0);
        setShown(reward?.from ?? was.bit);
        setOpen(reward ? { ...reward, done, at: foundAt(me) } : { type: PART_ORDER[Math.min(PART_ORDER.length - 1, was.got)] as string, from: was.bit, to: done ? 100 : me.bit, done, at: foundAt(me) });
        sfx.play('whoosh');
        setTimeout(() => sfx.play('wallBreak'), 420);
      },
      phase === 'result' ? 900 : 500,
    );
    return () => clearTimeout(t);
  }, [now]);
  // (not past it before it's been drawn), and the piece filling in
  useEffect(() => {
    setReady(false);
    setTrying(false);
    if (at < 0 || !open) return;
    const a = setTimeout(() => sfx.play('powerOn'), REAL_AT);
    const b = setTimeout(() => sfx.play(open.first ? 'firework' : open.done ? 'crushDrop' : 'pick'), REAL_AT + 520);
    const c = setTimeout(() => setReady(true), REAL_AT + (open.first ? 1150 : 500));
    let raf = 0;
    const t0 = performance.now() + REAL_AT;
    const fill = (t: number) => {
      const k = Math.max(0, Math.min(1, (t - t0) / 1100));
      setShown(Math.round(open.from + (open.to - open.from) * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(fill);
    };
    raf = requestAnimationFrame(fill);
    return () => {
      [a, b, c].forEach(clearTimeout);
      cancelAnimationFrame(raf);
    };
  }, [at]);
  if (!open) return null;
  const type = open.type;
  const tap = () => {
    if (hits >= 3 || at >= 0) return;
    setHits(hits + 1);
    sfx.play('smash', { pitch: 0.9 + hits * 0.12 });
    if (hits < 2) return;
    sfx.play('rockBreak');
    setTimeout(() => {
      setAt(0);
      sfx.play('deal');
    }, 520);
  };
  const next = () => {
    sfx.play('pick');
    setOpen(null);
    void session.api.opened(open.at);
    const cur = session.me.value;
    if (cur) session.me.set({ ...cur, seen: Math.max(cur.seen, open.at) });
  };
  const kind = slotKind(`part:${type}`, true);
  const name = SHORT[type] ?? partLabel(type);
  const left = PART_ORDER.length - (me?.got ?? 0);
  return (
    <div class={`crate-wrap ${at >= 0 ? 'lit' : ''} ${open.first ? 'first-crate' : ''}`} role="dialog" aria-label="A chest" onClick={at < 0 ? tap : undefined}>
      {at < 0 ? (
        <>
          <h1 class="crate-title">{phase === 'result' ? 'Night won. A chest!' : 'A chest!'}</h1>
          <button class={`crate hit${hits}`} aria-label="Break the chest open" key={hits ? `h${hits}` : 'new'}>
            <CrateArt />
          </button>
          <span class={`crate-planks ${hits >= 3 ? 'fly' : ''}`} aria-hidden="true">
            {Array.from({ length: 14 }, (_, i) => (
              <i key={i} style={{ '--a': `${i * 26 + 8}deg`, '--d': `${150 + ((i * 47) % 110)}px`, '--r': `${i * 97}deg` }} />
            ))}
          </span>
          <p class="crate-tap">{hits >= 3 ? ' ' : ['Tap to smash it', 'Again!', 'Once more!'][hits]}</p>
        </>
      ) : trying ? (
        <div class="crate-part crate-try" key={`try-${type}`}>
          <h1>{name}</h1>
          <PartTry type={type} onDone={next} />
        </div>
      ) : (
        <div class="crate-part" key={type}>
          {open.first && <div class="first-crate-rays" aria-hidden="true" />}
          <Blueprint type={type} part={open.done ? undefined : shown} />
          <div class="crate-words">
            <h1>{name}</h1>
            {kind && <span class={`kind-tag ${kind.cls}`}>{kind.tag}</span>}
            <div class="crate-bar" role="progressbar" aria-valuenow={shown} aria-valuemin={0} aria-valuemax={100} aria-label={`${name} found`}>
              <i style={{ width: `${open.from}%` }} />
              <b style={{ left: `${open.from}%`, width: `${Math.max(0, shown - open.from)}%` }} />
              <span>{open.done ? 'All of it' : `${shown}% found`}</span>
            </div>
            <p>{open.done ? PART_INFO[type] : `+${open.to - open.from}% toward unlock.`}</p>
            {open.done ? (
              <button class="big-btn" disabled={!ready} onClick={() => setTrying(true)}>
                Try it
              </button>
            ) : (
              <button class="big-btn" disabled={!ready} onClick={next}>
                Go on
              </button>
            )}
            <small>{open.done ? (left ? `It's in your draft now. ${left} more to find` : `It's in your draft now. That's every part`) : ' '}</small>
          </div>
        </div>
      )}
    </div>
  );
}

function CrateArt() {
  return (
    <svg viewBox="0 0 160 150" aria-hidden="true">
      <ellipse cx="80" cy="134" rx="62" ry="11" fill="#000" opacity=".35" />
      <g class="crate-glow">
        <path d="M30 66 L10 4 H150 L130 66 Z" fill="#ffe9a0" opacity=".85" />
      </g>
      <g>
        <rect x="24" y="62" width="112" height="68" rx="8" fill="#9a6a35" stroke="#25282c" stroke-width="5" />
        <rect x="24" y="106" width="112" height="24" rx="8" fill="#7d5328" />
        <path d="M60 62 V130 M100 62 V130 M24 86 H136" stroke="#25282c" stroke-width="3" opacity=".55" />
        <rect x="24" y="62" width="112" height="68" rx="8" fill="none" stroke="#25282c" stroke-width="5" />
        <path d="M24 62 h22 v68 h-14 a8 8 0 0 1 -8 -8 Z M136 62 h-22 v68 h14 a8 8 0 0 0 8 -8 Z" fill="#6b7580" stroke="#25282c" stroke-width="4" />
        <g class="crate-cracks" fill="none" stroke="#ffe9a0" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
          <path class="k1" d="M48 66 L58 80 L50 92 M112 126 L102 112" />
          <path class="k2" d="M110 64 L98 82 L112 94 L104 108 M30 110 L52 104 L58 122 M74 64 L80 78" />
        </g>
        <path d="M85 80 L68 100 H79 L74 118 L93 96 H82 Z" fill="#ffd34d" stroke="#25282c" stroke-width="3" stroke-linejoin="round" />
      </g>
      <g class="crate-lid">
        <rect x="16" y="38" width="128" height="30" rx="9" fill="#b27d42" stroke="#25282c" stroke-width="5" />
        <path d="M16 56 H144" stroke="#7d5328" stroke-width="6" opacity=".7" />
        <path d="M38 38 V68 M122 38 V68" stroke="#25282c" stroke-width="4" />
        <path d="M26 45 H66" stroke="#dcb27c" stroke-width="4" stroke-linecap="round" />
        <rect x="68" y="52" width="24" height="24" rx="6" fill="#c9d0d8" stroke="#25282c" stroke-width="4" />
        <circle cx="80" cy="62" r="3.6" fill="#25282c" />
      </g>
    </svg>
  );
}

/** How long the vote's result stays up (ms). */
const VOTED_MS = 3000;

/** All the vote says of each. */
const HINT: Record<string, string> = { sprinter: 'Fast', screamer: 'Loud', mender: 'Kind', brute: 'Heavy', phantom: 'Unseen', bloater: 'Rotten', gnawer: 'Hungry', brood: 'Full', riot: 'Ready', digger: 'Below' };

/** Tomorrow's vote: winners pick who leads it. */
function Vote() {
  const v = useObs(session.vote);
  const [busy, setBusy] = useState(false);
  const [cast, setCast] = useState(false);
  // (it's seen for a moment, then it goes)
  useEffect(() => {
    if (!cast) return;
    const t = setTimeout(() => session.voting.set(false), VOTED_MS);
    return () => clearTimeout(t);
  }, [cast]);
  if (!v || !session.init?.userName) return null;
  const most = Math.max(...v.counts);
  const choose = async (c: number) => {
    if (busy || v.mine !== null) return;
    setBusy(true);
    const next = await session.api.vote(c);
    setBusy(false);
    if (next) {
      session.vote.set(next);
      setCast(true);
    } else toast("That vote didn't take. Try again in a moment");
  };
  return (
    <div class={`vote ${v.mine !== null ? 'done' : ''}`}>
      <p>{v.mine === null ? 'Who leads tomorrow?' : 'Your vote is in'}</p>
      <div class="vote-row" role="group" aria-label="Vote for tomorrow's zombie">
        {v.leads.map((t, c) => (
          <button key={t} class={`${v.mine === c ? 'mine' : ''} ${v.mine !== null && v.counts[c] === most ? 'top' : ''}`} disabled={busy || v.mine !== null} aria-pressed={v.mine === c} onClick={() => void choose(c)}>
            <img src={icon(t)} alt="" />
            <b>{zombieDef(t).label}</b>
            <i>{HINT[t] ?? '???'}</i>
            {v.mine !== null && <small>{v.counts[c]}</small>}
          </button>
        ))}
      </div>
      {cast && <i class="vote-bar" style={{ animationDuration: `${VOTED_MS}ms` }} aria-hidden="true" />}
    </div>
  );
}

/** The next night: its name, and how long until it falls (midnight UTC). */
function NextNight() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  const mins = Math.max(0, Math.ceil((nextNightAt(now) - now) / 60_000));
  const wait = mins <= 0 ? 'now' : `in ${mins >= 60 ? `${Math.floor(mins / 60)}h ` : ''}${mins % 60}m`;
  return (
    <p class="next-night">
      Night {session.night + 1} falls {wait}
    </p>
  );
}

/**
 * Share a won night in its results thread. The first lines are the game's own (the server
 * makes them by playing the raid again); the player can add a note under them. Only Post
 * posts it.
 */
function ShareResult() {
  const r = useObs(session.result);
  const [posting, setPosting] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const close = () => !posting && outro(() => session.sharing.set(false));
  // (signed out, or not on Reddit: nobody to post as)
  if (!r?.run || r.outcome !== 'won' || !session.init?.userName) return null;
  const run = r.run;
  const line = shareText({ ...shareOf(run, r), ...(r.veteran ? { veteran: true } : {}) });
  const post = async () => {
    setPosting(true);
    setWhy(null);
    const res = await session.api.share(run, note, !!r.veteran);
    setPosting(false);
    if (!res.ok) return setWhy(res.reason ?? "That didn't post. Try again in a moment.");
    const cur = session.result.value;
    if (cur) session.result.set({ ...cur, shared: { id: res.id ?? '', ...(res.url ? { url: res.url } : {}) } });
    session.sharing.set(false);
    toast('Shared. The challenge is on');
  };
  return (
    <div class="modal-wrap watch-wrap" onClick={(e) => e.target === e.currentTarget && close()}>
      <div class="card watch-list" role="dialog" aria-label="Share result">
        <div class="watch-head">
          <h1 class="stage-title">Share result</h1>
          <button class="watch-x" aria-label="Close" onClick={close}>
            <IconClose />
          </button>
        </div>
        <p class="share-line">{line}</p>
        <label class="share-as" for="share-text">
          Add a note (optional)
        </label>
        <textarea id="share-text" class="share-text" rows={3} maxLength={SHARE_MAX} value={note} disabled={posting} onInput={(e) => setNote(e.currentTarget.value)} onKeyDown={(e) => e.stopPropagation()} />
        <p class="share-where">Posts to tonight’s thread and opens a challenge.</p>
        {why && <p class="share-why">{why}</p>}
        <div class="share-btns">
          <button class="share-post" disabled={posting} onClick={post}>
            {posting ? 'Posting...' : 'Post'}
          </button>
          <button class="share-cancel" disabled={posting} onClick={close}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

function StarIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 2.5 L14.9 8.6 L21.5 9.4 L16.6 13.9 L17.9 20.5 L12 17.2 L6.1 20.5 L7.4 13.9 L2.5 9.4 L9.1 8.6 Z"
        fill="currentColor"
        stroke="#0d1116"
        stroke-width="1.8"
        stroke-linejoin="round"
      />
    </svg>
  );
}

// ---- sandbox --------------------------------------------------------------------

function SandboxPanel() {
  const phase = useObs(session.phase);
  const [json, setJson] = useState('');
  const paths = useObs(session.showPaths);
  const wave = useObs(session.sandboxWave);
  const [count, setCount] = useState(30);
  const [gen, setGen] = useState<string | null>(null);
  const raid = phase === 'raid';
  // Builds on the current setup until a wave of `count` zombies is cleared, one
  // simulated attempt per frame so the page stays responsive; then loads the
  // build and sets the wave, so Fight plays that exact raid.
  const generate = () => {
    if (gen) return;
    // Today's item set: the day's own kit and materials, not the sandbox's unlimited ones.
    const todays = { ...session.day, kit: { ...demoDay.kit }, materials: { ...demoDay.materials }, spawns: { ...session.day.spawns, zombies: demoDay.spawns.zombies } };
    const it = generateDefence(todays, session.store.current, count);
    setGen('Starting...');
    const tick = () => {
      const r = it.next();
      const v = r.value;
      setGen(`Try ${v.attempt} (${v.stage}): ${v.report.killed} of ${v.report.total} killed`);
      if (!r.done) return void setTimeout(tick, 0);
      session.store.load(v.c);
      session.sandboxWave.set(count);
      setGen(null);
      toast(
        v.done
          ? `Clears all ${count} with ${v.c.parts.length} parts, ${v.c.walls.length} walls, ${v.c.wires.length} wire. Press Fight`
          : `Today's kit can't clear ${count}: best was ${v.report.killed}`,
      );
    };
    setTimeout(tick, 30);
  };
  return (
    <div class="sandbox">
      <div class="section-label">SANDBOX</div>
      {!raid && (
        <div class="sb-gen">
          <div class="section-label">BUILD GENERATOR</div>
          <div class="sb-row">
            <label class="sb-count">
              Zombies
              <input
                type="number"
                min={1}
                max={200}
                value={count}
                onInput={(e) => setCount(Math.max(1, Math.min(200, Number((e.target as HTMLInputElement).value) || 1)))}
              />
            </label>
            <button class="small-btn on" disabled={!!gen} onClick={generate}>
              {gen ? 'Working...' : 'Generate'}
            </button>
          </div>
          {gen && <span class="sb-status">{gen}</span>}
          <button class={`small-btn ${wave ? 'on' : ''}`} onClick={() => session.sandboxWave.set(wave ? 0 : count)}>
            {wave ? `Fight sends ${wave} zombies` : 'Fight: spawn by hand'}
          </button>
        </div>
      )}
      <div class="sb-row">
        <button class="small-btn" disabled={!raid} onClick={() => session.actions.sandboxSpawn('selected')}>
          Spawn at selected
        </button>
        <button class="small-btn" disabled={!raid} onClick={() => session.actions.sandboxSpawn('random')}>
          Spawn random
        </button>
      </div>
      <button class={`small-btn ${paths ? 'on' : ''}`} onClick={() => session.showPaths.set(!paths)}>
        Zombie paths: {paths ? 'on' : 'off'}
      </button>
      {raid ? (
        <button class="small-btn" onClick={() => session.actions.backToBuild()}>
          End raid
        </button>
      ) : (
        <>
          <textarea
            placeholder="Contraption JSON"
            value={json}
            onInput={(e) => setJson((e.target as HTMLTextAreaElement).value)}
          />
          <div class="sb-row">
            <button class="small-btn" onClick={() => setJson(JSON.stringify(session.store.current))}>
              Copy current
            </button>
            <button
              class="small-btn"
              onClick={() => {
                try {
                  session.store.load(JSON.parse(json));
                } catch {
                  session.toast.set({ text: 'Not valid JSON', id: Date.now() });
                }
              }}
            >
              Load
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ---- toast ----------------------------------------------------------------------

function Toast() {
  const t = useObs(session.toast);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!t) return;
    setVisible(true);
    const h = setTimeout(() => setVisible(false), 1800);
    return () => clearTimeout(h);
  }, [t]);
  if (!t) return null;
  return (
    <div class={`toast ${visible ? 'show' : ''}`} role="status" key={t.id}>
      {t.text}
    </div>
  );
}
