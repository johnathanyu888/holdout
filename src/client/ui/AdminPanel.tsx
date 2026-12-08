import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { outro } from './outro';
import type { AdminAction } from '@shared/admin';
import { emptyContraption } from '@shared/types/build';
import { bossOutcome, bossSpot, isBossPart } from '@shared/boss';
import { foundAt } from '@shared/unlocks';
import { local } from '../core/api';
import { useObs } from '../core/observable';
import { tutorialKey } from '../core/practice';
import { session, toast } from '../core/session';
import { IconClose } from './icons';
import { BossFieldEditor, sendToBoss } from './Boss';
import { ProgressEditor } from './ProgressEditor';

/** The server grants this panel only to u/sacred_fight. Mock mode enables local QA. */
/** The Admin button: drag it anywhere (it stays there); a tap opens the panel. */
function AdminLaunch() {
  const [at, setAt] = useState(() => local.load<{ x: number; y: number }>('admin-at'));
  const drag = useRef<{ dx: number; dy: number; sx: number; sy: number; moved: boolean } | null>(null);
  const fit = (x: number, y: number) => ({ x: Math.max(0, Math.min(innerWidth - 70, x)), y: Math.max(0, Math.min(innerHeight - 36, y)) });
  return (
    <button
      class="admin-launch"
      style={at ? { left: `${fit(at.x, at.y).x}px`, top: `${fit(at.x, at.y).y}px`, right: 'auto' } : undefined}
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        drag.current = { dx: e.clientX - r.left, dy: e.clientY - r.top, sx: e.clientX, sy: e.clientY, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const p = fit(e.clientX - d.dx, e.clientY - d.dy);
        if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 10) return;
        d.moved = true;
        setAt(p);
      }}
      onPointerUp={() => {
        if (drag.current?.moved) local.save('admin-at', at);
      }}
      onPointerCancel={() => (drag.current = null)}
      // (opened on the click, not on pointer up: a tap's click would land on the panel's backdrop and shut it)
      onClick={() => {
        const moved = drag.current?.moved;
        drag.current = null;
        if (!moved) session.adminOpen.set(true);
      }}
    >
      Admin
    </button>
  );
}

/** Whether this browser has had the first night's superpower hint (the raid shows it once, a few seconds in). */
function PowersHint() {
  const read = () => { try { return localStorage.getItem('holdout-powers-hint') === '1'; } catch { return false; } };
  const [seen, setSeen] = useState(read);
  return <fieldset><legend>Hints (this browser)</legend>
    <label><input type="checkbox" checked={seen} onChange={(e) => {
      const on = e.currentTarget.checked;
      try { if (on) localStorage.setItem('holdout-powers-hint', '1'); else localStorage.removeItem('holdout-powers-hint'); } catch { /* storage blocked */ }
      setSeen(on);
    }} /> Seen the superpower hint</label>
  </fieldset>;
}

export function AdminPanel({ winningBuild }: { winningBuild: ComponentChildren }) {
  const open = useObs(session.adminOpen);
  const phase = useObs(session.phase);
  const practice = useObs(session.practice);
  const me = useObs(session.me);
  const raid = useObs(session.raid);
  const result = useObs(session.result);
  const streak = useObs(session.streakUp);
  const waitingForSave = useObs(session.savingRaid);
  const ranked = useObs(session.rankedRerun);
  const queued = useObs(session.bossQueued);
  const held = useObs(session.testClockHeld);
  const [editingBoss, setEditingBoss] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (session.canTest) session.clock.hold(open || held); }, [open, held]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      if (e.key === 'Escape' && !busy) session.adminOpen.set(false);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open, busy]);
  const close = () => { if (!busy) outro(() => session.adminOpen.set(false)); };
  // (a boss queued for a week that's over: a newer one has started, so the queue is dropped)
  const dropIfStale = (week: number | undefined): boolean => {
    const queuedWeek = local.load<number | boolean>('weekly-boss-queued');
    if (typeof queuedWeek !== 'number' || week === undefined || week <= queuedWeek) return false;
    local.save('weekly-boss-queued', null);
    session.bossQueued.set(false);
    return true;
  };
  const restart = (tutorial: boolean) => { close(); session.actions.testRestart(tutorial); };
  const testBoss = async (test: 'preview' | 'reward') => {
    setBusy(true);
    const on = session.loads;
    try {
      const field = await session.api.boss();
      if (!field?.ok) throw new Error('Could not load the boss build.');
      if (test === 'reward') {
        if (dropIfStale(field.week)) return;
        if (!session.bossQueued.value || session.loads !== on || session.phase.value !== 'result' || session.adminOpen.value) return;
        const queuedWeek = local.load<number | boolean>('weekly-boss-queued');
        const raid = await session.api.startBoss(typeof queuedWeek === 'number' ? queuedWeek : field.week);
        if (session.loads !== on) return;
        local.save('weekly-boss-queued', null);
        session.bossQueued.set(false);
        void session.api.boss().then(next => { if (next?.ok) session.boss.set(next); }).catch(() => {});
        session.actions.watchBoss(raid);
      } else {
        const build = session.store.current;
        const parts = [
          ...build.parts.filter(part => isBossPart(part.type) && bossSpot([], part.x, part.y, part.type))
            .map(({ x, y, type }) => ({ x, y, type, n: 1, by: 'You' })),
          ...build.walls.filter(wall => bossSpot([], wall.x, wall.y, 'wall'))
            .map(({ x, y, material }) => ({ x, y, type: 'wall', n: material === 'stone' ? 2 : 1, by: 'You' })),
        ];
        const result = { ...field, parts, test, outcome: bossOutcome(field.week, parts, field.variant), claimed: true };
        session.adminOpen.set(false);
        session.actions.testResult(result.outcome);
        session.bossDone.set(result);
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Boss test failed.');
    } finally { setBusy(false); }
  };
  const eligible = session.canTest && queued && !waitingForSave && !streak && !open &&
    phase === 'result' && result?.outcome === 'won' && !!result.run && !!me?.won &&
    foundAt(me) <= me.seen && !session.trial && !practice;
  useEffect(() => {
    if (!eligible || dropIfStale(session.boss.value?.week)) return;
    // (after the win's show and its chests, with a warning first)
    return sendToBoss(session.boss.value?.name ?? 'The Colossus', () => testBoss('reward'));
  }, [eligible]);
  if (!session.canTest) return null;
  const queueBoss = async () => {
    if (queued) {
      session.bossQueued.set(false);
      local.save('weekly-boss-queued', null);
      return;
    }
    setBusy(true);
    try {
      const field = await session.api.boss();
      if (!field?.ok) throw new Error('Could not load the boss build.');
      local.save('weekly-boss-queued', field.week);
      session.bossQueued.set(true);
      session.adminOpen.set(false);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not queue the boss raid.');
    } finally { setBusy(false); }
  };
  const change = async (action: AdminAction) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await session.api.testAccount(action);
      if (!result.ok) throw new Error(result.reason);
      session.me.set(result.me);
      if (action === 'reset-tutorial' || action === 'reset-progression') {
        local.save(tutorialKey(session.init?.userName), false);
        if (action === 'reset-progression') local.save('played', null);
      }
      session.init = await session.api.init();
      session.adminOpen.set(false);
      session.actions.testRestart(action === 'reset-tutorial' || action === 'reset-progression');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Reset failed.');
    } finally { setBusy(false); }
  };
  const build = phase === 'build' && !practice;
  const fighting = phase === 'raid' && !practice && !!raid;
  const canSkip = !session.watching.value && !practice?.startsWith('score-') &&
    (phase === 'raid' && !!raid || (build || practice === 'fight') && !!session.store.current.house);
  return <>
    <AdminLaunch />
    {open && <div class="modal-wrap admin-wrap" onClick={e => e.target === e.currentTarget && close()}>
      <section class="card admin-panel" role="dialog" aria-modal="true" aria-label="Testing controls" aria-busy={busy}>
        <header><div><small>u/{session.init?.userName}</small><h1>Testing</h1></div><button aria-label="Close testing controls" disabled={busy} onClick={close}><IconClose /></button></header>
        <p class="admin-status">{practice ? 'Tutorial' : `Night ${session.night}`} / {phase} / {me?.got ?? 0} parts unlocked</p>
        <fieldset disabled={busy}><legend>Onboarding</legend><div class="admin-grid">
          <button onClick={() => restart(true)}>Replay tutorial</button>
          <button onClick={() => void change('reset-tutorial')}>Reset tutorial</button>
          <button onClick={() => void change('skip-tutorial')}>Skip tutorial</button>
          <button onClick={() => restart(false)}>Restart tonight</button>
          <button aria-pressed={ranked} onClick={() => {
            session.rankedRerun.set(!ranked);
            if (!ranked) restart(false);
          }}>{ranked ? 'Cancel ranked rerun' : 'Ranked rerun'}</button>
          <button onClick={() => { close(); session.picking.set(true); }}>Choose night</button>
        </div></fieldset>
        <PowersHint />
        <ProgressEditor disabled={busy} />
        <fieldset disabled={busy}><legend>Weekly boss</legend>
          <button aria-expanded={editingBoss} onClick={() => setEditingBoss(!editingBoss)}>{editingBoss ? 'Close build editor' : 'Edit weekly build'}</button>
          {editingBoss && <BossFieldEditor />}
        </fieldset>
        <fieldset disabled={busy}><legend>Build</legend><div class="admin-grid">
          {winningBuild}
          <button disabled={!build} onClick={() => { close(); session.actions.restart(true); }}>Restart build</button>
          <button disabled={!build} onClick={() => { session.placingHouse.set(false); session.selected.set(null); session.tool.set('select'); session.store.commit(emptyContraption()); close(); }}>Clear build</button>
          <button aria-pressed={held} onClick={() => session.testClockHeld.set(!held)}>{held ? 'Resume build timer' : 'Hold build timer'}</button>
        </div></fieldset>
        <fieldset disabled={busy || !fighting}><legend>Raid</legend><div class="admin-grid">
          <button onClick={() => session.actions.togglePause()}>{raid?.paused ? 'Resume raid' : 'Pause raid'}</button>
          <button onClick={() => { close(); session.actions.backToBuild(); }}>Back to build</button>
          <button onClick={() => session.actions.adminSpawn('colossus')}>Spawn boss</button>
        </div></fieldset>
        <button disabled={busy || !canSkip} onClick={() => { close(); session.actions.skipTestRaid(); }}>Skip to result</button>
        <fieldset disabled={busy || !!practice}><legend>Test results</legend><div class="admin-grid">
          <button onClick={() => { close(); session.actions.testResult('won'); }}>Show win</button>
          <button onClick={() => { close(); session.actions.testResult('lost'); }}>Show loss</button>
          <button aria-pressed={queued} onClick={() => void queueBoss()}>{queued ? 'Cancel queued boss' : 'Queue weekly boss'}</button>
          <button onClick={() => void testBoss('preview')}>Simulate weekly boss</button>
        </div></fieldset>
        {busy && <p role="status">Saving...</p>}
      </section>
    </div>}
  </>;
}
