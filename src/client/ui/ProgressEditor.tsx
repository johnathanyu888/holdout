import { useState } from 'preact/hooks';
import { ALL_FOUND } from '@shared/unlocks';
import type { ProgressEdit, ProgressResponse } from '@shared/types/api';

const fields: { key: keyof ProgressEdit; label: string; max: number }[] = [
  { key: 'stars', label: 'Stars', max: 1_000_000 },
  { key: 'wins', label: 'Wins', max: 1_000_000 },
  { key: 'streak', label: 'Streak', max: 1_000_000 },
  { key: 'parts', label: 'Part progress (100 per part)', max: ALL_FOUND * 100 },
];

export function ProgressEditor({ disabled }: { disabled: boolean }) {
  const [username, setUsername] = useState('');
  const [loaded, setLoaded] = useState('');
  const [progress, setProgress] = useState<ProgressEdit | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [status, setStatus] = useState('');
  const change = async (action: 'load' | 'save' | 'reset') => {
    if (busy || (action === 'load' ? !username.trim() : !loaded)) return;
    setBusy(true);
    setStatus('');
    try {
      const response = await fetch('/api/admin/progress', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, username: action === 'load' ? username : loaded, progress }),
      });
      const result = await response.json() as ProgressResponse;
      if (!result.ok) throw new Error(result.reason);
      setLoaded(result.username);
      setProgress(result.progress);
      setConfirm(false);
      if (action !== 'load') setStatus(action === 'reset' ? 'Progress reset.' : 'Changes saved.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };
  return <fieldset disabled={disabled || busy}>
    <legend>Player progress</legend>
    <form class="admin-grid" onSubmit={event => { event.preventDefault(); void change('load'); }}>
      <input aria-label="Reddit username" placeholder="Reddit username" value={username} onInput={event => {
        setUsername(event.currentTarget.value);
        setLoaded('');
        setProgress(null);
        setConfirm(false);
        setStatus('');
      }} />
      <button type="submit">Load player</button>
    </form>
    {progress && <form onSubmit={event => { event.preventDefault(); void change('save'); }}>
      <p>u/{loaded}</p>
      <div class="admin-grid">
        {fields.map(({ key, label, max }) => <label key={key}>{label}
          <input type="number" inputMode="numeric" required min="0" max={max} value={progress[key]}
            onInput={event => setProgress({ ...progress, [key]: event.currentTarget.valueAsNumber })} />
        </label>)}
        <button type="submit">Save progress</button>
        <button type="button" class="admin-reset" onClick={() => setConfirm(true)}>Reset to zero</button>
      </div>
      {confirm && <><p>Reset progress for u/{loaded}?</p><div class="admin-grid">
        <button type="button" class="admin-reset" onClick={() => void change('reset')}>Confirm reset</button>
        <button type="button" onClick={() => setConfirm(false)}>Cancel</button>
      </div></>}
    </form>}
    {status && <p role="status">{status}</p>}
  </fieldset>;
}
