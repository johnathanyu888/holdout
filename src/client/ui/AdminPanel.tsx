import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { AdminAction } from '@shared/admin';
import { emptyContraption } from '@shared/types/build';
import { bossOutcome, bossSkin, bossSpot, isBossPart } from '@shared/boss';
import { foundAt } from '@shared/unlocks';
import { local } from '../core/api';
import { useObs } from '../core/observable';
import { tutorialKey } from '../core/practice';
import { session, toast } from '../core/session';
import { IconClose } from './icons';
import { BossFieldEditor } from './Boss';
import { ProgressEditor } from './ProgressEditor';

/** The server grants this panel only to u/sacred_fight. Mock mode enables local QA. */
export function AdminPanel({ winningBuild }: { winningBuild: ComponentChildren }) {
  const open = useObs(session.adminOpen);
  const phase = useObs(session.phase);
  const practice = useObs(session.practice);
  const me = useObs(session.me);
  const raid = useObs(session.raid);
  const result = useObs(session.result);
  const streak = useObs(session.streakUp);
  const voting = useObs(session.voting);
  const waitingForSave = useObs(session.savingRaid);
  const ranked = useObs(session.rankedRerun);
  const queued = useObs(session.bossQueued);
  const held = useObs(session.testClockHeld);
  const [editingBoss, setEditingBoss] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<AdminAction | null>(null);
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
  useEffect(() => { if (!open) setConfirm(null); }, [open]);
  const close = () => { if (!busy) session.adminOpen.set(false); };
  const restart = (tutorial: boolean) => { close(); session.actions.testRestart(tutorial); };
  const testBoss = async (test: 'preview' | 'reward') => {
    setBusy(true);
    const on = session.loads;
    try {
      const field = await session.api.boss();
      if (!field?.ok) throw new Error('Could not load the boss build.');
      const profile = test === 'reward' ? await session.api.profile() : null;
      const build = session.store.current;
      const parts = test === 'reward' ? field.parts : [
        ...build.parts.filter(part => isBossPart(part.type) && bossSpot([], part.x, part.y, part.type))
          .map(({ x, y, type }) => ({ x, y, type, n: 1, by: 'You' })),
        ...build.walls.filter(wall => bossSpot([], wall.x, wall.y, 'wall'))
          .map(({ x, y, material }) => ({ x, y, type: 'wall', n: material === 'stone' ? 2 : 1, by: 'You' })),
      ];
      if (test === 'reward' && (!session.bossQueued.value || session.loads !== on || session.phase.value !== 'result' || session.adminOpen.value)) return;
      const result = {
        ...field, parts, test, outcome: bossOutcome(field.week, parts),
        mine: test === 'reward' ? Math.max(1, field.mine) : field.mine,
        claimed: test === 'preview' || !!profile?.feats.bosses.includes(Number(bossSkin(field.week).slice(4))),
      };
      session.adminOpen.set(false);
      if (test === 'reward') {
        local.save('weekly-boss-queued', false);
        session.bossQueued.set(false);
        session.actions.watchBoss(result);
      } else {
        session.actions.testResult(result.outcome);
        session.bossDone.set(result);
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Boss test failed.');
    } finally { setBusy(false); }
  };
  const eligible = session.canTest && queued && !waitingForSave && !streak && !voting && !open &&
    phase === 'result' && result?.outcome === 'won' && !!result.run && !!me?.won &&
    foundAt(me) <= me.seen && !session.trial && !practice;
  useEffect(() => {
    if (!eligible) return;
    const launch = window.setTimeout(() => void testBoss('reward'), 550);
    return () => window.clearTimeout(launch);
  }, [eligible]);
  if (!session.canTest) return null;
  const queueBoss = () => {
    session.bossQueued.set(!queued);
    local.save('weekly-boss-queued', !queued);
    if (!queued) close();
  };
  const change = async (action: AdminAction) => {
    if (busy) return;
    if (action === 'reset-progression' && confirm !== action) { setConfirm(action); return; }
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
    } finally { setBusy(false); setConfirm(null); }
  };
  const build = phase === 'build' && !practice;
  const fighting = phase === 'raid' && !practice && !!raid;
  const canSkip = !session.watching.value && !practice?.startsWith('score-') &&
    (phase === 'raid' && !!raid || (build || practice === 'fight') && !!session.store.current.house);
  return <>
    <button class="admin-launch" onClick={() => session.adminOpen.set(true)}>Admin</button>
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
        <fieldset disabled={busy}><legend>My account</legend><div class="admin-grid">
          <button onClick={() => void change('reset-tonight')}>Reset tonight</button>
          <button onClick={() => void change('unlock-parts')}>Unlock all parts</button>
          <button class="admin-reset" onClick={() => void change('reset-progression')}>{confirm === 'reset-progression' ? 'Confirm reset' : 'Reset progression'}</button>
          {confirm && <button onClick={() => setConfirm(null)}>Cancel</button>}
        </div><small>{confirm ? 'Clears your stars, unlocks, streak and tutorial.' : 'These controls affect only your account.'}</small></fieldset>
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
        </div></fieldset>
        <button disabled={busy || !canSkip} onClick={() => { close(); session.actions.skipTestRaid(); }}>Skip to result</button>
        <fieldset disabled={busy || !!practice}><legend>Test results</legend><div class="admin-grid">
          <button onClick={() => { close(); session.actions.testResult('won'); }}>Show win</button>
          <button onClick={() => { close(); session.actions.testResult('lost'); }}>Show loss</button>
          <button aria-pressed={queued} onClick={queueBoss}>{queued ? 'Cancel queued boss' : 'Queue weekly boss'}</button>
          <button onClick={() => void testBoss('preview')}>Simulate weekly boss</button>
        </div></fieldset>
        {busy && <p role="status">Saving...</p>}
      </section>
    </div>}
  </>;
}
