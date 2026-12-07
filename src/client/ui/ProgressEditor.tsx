import { useState } from 'preact/hooks';
import { PART_ORDER } from '@shared/unlocks';
import { BADGES } from '@shared/badges';
import { partDef } from '@shared/sim';
import type { ProgressEdit } from '@shared/types/api';
import { session } from '../core/session';
import { local } from '../core/api';
import { tutorialKey } from '../core/practice';

const fields: { key: 'stars' | 'wins' | 'streak'; label: string; max: number }[] = [
  { key: 'stars', label: 'Stars', max: 1_000_000 },
  { key: 'wins', label: 'Wins', max: 1_000_000 },
  { key: 'streak', label: 'Streak', max: 1_000_000 },
];

export function ProgressEditor({ disabled }: { disabled: boolean }) {
  // (the local test plays as mock-user: it's the one to edit there)
  const [username, setUsername] = useState(session.api.mode === 'reddit' ? '' : (session.init?.userName ?? ''));
  const [loaded, setLoaded] = useState('');
  const [progress, setProgress] = useState<ProgressEdit | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'reset' | 'reset-night' | null>(null);
  const [part, setPart] = useState(PART_ORDER[0] ?? '');
  const [status, setStatus] = useState('');
  const change = async (action: 'load' | 'save' | 'reset' | 'reset-night') => {
    if (busy || (action === 'load' ? !username.trim() : !loaded)) return;
    setBusy(true);
    setStatus('');
    try {
      const result = await session.api.editProgress(action === 'load' ? username : loaded, action, progress);
      if (!result.ok) throw new Error(result.reason);
      setLoaded(result.username);
      setProgress(result.progress);
      if (action !== 'load' && result.username.toLowerCase() === session.init?.userName?.toLowerCase()) {
        if (action === 'save' && result.progress.tutorialDone === false) local.save(tutorialKey(result.username), false);
        if (action === 'reset') {
          local.save(tutorialKey(result.username), false);
          local.save('played', null);
        }
        if ((result.progress.assignedNight ?? session.calendarTonight) !== session.tonight || action === 'reset-night') {
          location.reload();
          return;
        }
        session.init = await session.api.init();
        session.me.set(session.init.me ?? null);
      }
      setConfirm(null);
      if (action !== 'load') setStatus(action === 'reset' ? 'Progress reset.' : action === 'reset-night' ? 'Night reset.' : 'Changes saved.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };
  const amount = progress?.partProgress?.[part] ?? 0;
  const setPartAmount = (value: number) => {
    if (progress) setProgress({ ...progress, partProgress: { ...progress.partProgress, [part]: value } });
  };
  const setAll = (value: number) => {
    if (progress) setProgress({ ...progress, partProgress: Object.fromEntries(PART_ORDER.map(type => [type, value])) });
  };
  return <fieldset disabled={disabled || busy}>
    <legend>Player progress</legend>
    <form class="admin-grid" onSubmit={event => { event.preventDefault(); void change('load'); }}>
      <input aria-label="Reddit username" placeholder="Reddit username" value={username} onInput={event => {
        setUsername(event.currentTarget.value);
        setLoaded('');
        setProgress(null);
        setConfirm(null);
        setStatus('');
      }} />
      <button type="submit">Load player</button>
    </form>
    {progress && <form onSubmit={event => { event.preventDefault(); void change('save'); }}>
      <p>u/{loaded} / Tutorial {progress.tutorialDone ? 'complete' : progress.tutorialSkipped ? 'skipped' : 'incomplete'}</p>
      <div class="admin-grid">
        <label>Assigned night<input type="number" inputMode="numeric" min="1" max="100000" placeholder={`Daily night ${progress.activeNight ?? session.calendarTonight}`}
          value={progress.assignedNight ?? ''} onInput={event => setProgress({ ...progress, assignedNight: event.currentTarget.valueAsNumber || null })} /></label>
        <label>Tonight's score<input type="number" inputMode="numeric" min="0" max="1000000" placeholder="Not on the board"
          value={progress.score ?? ''} onInput={event => { const v = event.currentTarget.valueAsNumber; setProgress({ ...progress, score: Number.isFinite(v) ? v : null }); }} /></label>
        {fields.map(({ key, label, max }) => <label key={key}>{label}
          <input type="number" inputMode="numeric" required min="0" max={max} value={progress[key]}
            onInput={event => setProgress({ ...progress, [key]: event.currentTarget.valueAsNumber })} />
        </label>)}
        <label><input type="checkbox" checked={progress.tutorialDone ?? false}
          onChange={event => setProgress({ ...progress, tutorialDone: event.currentTarget.checked })} /> First night done (tutorial)</label>
        <label><input type="checkbox" checked={progress.tonightWon ?? false}
          onChange={event => setProgress({ ...progress, tonightWon: event.currentTarget.checked })} /> Won tonight</label>
        <label><input type="checkbox" checked={progress.bossSeen ?? false}
          onChange={event => setProgress({ ...progress, bossSeen: event.currentTarget.checked })} /> Viewed weekly boss</label>
        <label><input type="checkbox" checked={progress.bestSeen ?? false}
          onChange={event => setProgress({ ...progress, bestSeen: event.currentTarget.checked })} /> Seen last night's best build</label>
      </div>
      <fieldset><legend>Parts</legend><div class="admin-grid">
        <label>Part<select value={part} onChange={event => setPart(event.currentTarget.value)}>
          {PART_ORDER.map(type => <option key={type} value={type}>{partDef(type).label}</option>)}
        </select></label>
        <label>Status<select value={amount === 100 ? 'unlocked' : 'locked'}
          onChange={event => setPartAmount(event.currentTarget.value === 'unlocked' ? 100 : 0)}>
          <option value="locked">Locked</option><option value="unlocked">Unlocked</option>
        </select></label>
        <label>Progress %<input type="number" inputMode="numeric" required min="0" max="100" value={amount}
          onInput={event => setPartAmount(event.currentTarget.valueAsNumber)} /></label>
        <button type="button" onClick={() => setAll(100)}>Unlock all</button>
        <button type="button" onClick={() => setAll(0)}>Lock all</button>
      </div></fieldset>
      <fieldset><legend>Badges</legend><div class="admin-grid">
        {BADGES.map(badge => <label key={badge.id}>{badge.name}<select value={String(progress.badges?.[badge.id] ?? 'auto')}
          onChange={event => {
            const badges = { ...progress.badges };
            const value = event.currentTarget.value;
            if (value === 'auto') delete badges[badge.id];
            else badges[badge.id] = value === 'true';
            setProgress({ ...progress, badges });
          }}>
          <option value="auto">{progress.earnedBadges?.includes(badge.id) ? 'Auto (unlocked)' : 'Auto (locked)'}</option><option value="true">Unlocked</option><option value="false">Locked</option>
        </select></label>)}
      </div></fieldset>
      <div class="admin-grid">
        <button type="submit">Save progress</button>
        <button type="button" class="admin-reset" onClick={() => setConfirm('reset')}>Reset to zero</button>
        <button type="button" onClick={() => setConfirm('reset-night')}>Reset active night</button>
      </div>
      {confirm && <><p>{confirm === 'reset' ? 'Reset all progress' : 'Reset the active night'} for u/{loaded}?</p><div class="admin-grid">
        <button type="button" class="admin-reset" onClick={() => void change(confirm)}>Confirm reset</button>
        <button type="button" onClick={() => setConfirm(null)}>Cancel</button>
      </div></>}
    </form>}
    {status && <p role="status">{status}</p>}
  </fieldset>;
}
