// Watch: find a player and watch their raids, or the recommended builds.

import { useEffect, useRef, useState } from 'preact/hooks';
import { dayForNight, nightDate } from '@shared/demo/days';
import type { Contraption } from '@shared/types/build';
import type { PlayerReplays, WatchList } from '@shared/types/api';
import { HOUSE } from '@shared/demo/house';
import { houseRun } from '../core/houseRun';
import { session, toast } from '../core/session';
import { LawnPic } from './BuildMap';
import { outro } from './outro';
import { IconClose, IconPlay } from './icons';

function ReplayRow(p: { night: number; variant?: number; by?: string; size: number; build?: Contraption; busy: boolean; onWatch(): void }) {
  const day = dayForNight(p.night, p.variant);
  return <button class="player-replay" type="button" disabled={p.busy}
    aria-label={'Watch ' + (p.by ? (p.by === HOUSE ? 'the house' : 'u/' + p.by) + ' on ' : '') + nightDate(p.night)} onClick={p.onWatch}>
    {/* (the build itself, on its night's lawn, when there is one) */}
    <div class={'replay-thumb' + (p.build ? ' built' : '')}>{p.build ? <LawnPic day={day} c={p.build} /> : <img src={'./assets/' + (day.scene ?? 'meadow') + '/yard.webp'} alt="" />}</div>
    <span><small>{nightDate(p.night)}</small><strong>{day.mutationName}</strong><small>{p.by ? (p.by === HOUSE ? 'The house' : 'u/' + p.by) + ' / ' : ''}{p.size} parts</small></span>
    <i><IconPlay /></i>
  </button>;
}

function ReplayList() {
  const [recommended, setRecommended] = useState<WatchList | null>(null);
  const [name, setName] = useState('');
  const [result, setResult] = useState<PlayerReplays | null>(null);
  const [busy, setBusy] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    void session.api.watchList().then(list => { if (active.current) setRecommended(list); });
    return () => { active.current = false; };
  }, []);
  const search = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setResult(null);
    const found = await session.api.playerReplays(name.trim());
    if (active.current) { setResult(found); setBusy(false); }
  };
  const watch = async (load: () => ReturnType<typeof session.api.getRun>) => {
    if (busy) return;
    setBusy(true);
    const found = await load();
    if (!active.current) return;
    setBusy(false);
    if (found.ok) {
      session.watchReturn = true;
      session.actions.watch(found.saved, true);
    }
    else toast(found.reason);
  };
  const example = recommended?.ok && !recommended.items.length ? houseRun(session.calendarTonight) : null;
  return <div class="street-replays">
    <form onSubmit={e => { e.preventDefault(); void search(); }}>
      {/* (Enter searches) */}
      <label class="street-seek">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="M15.5 15.5 L21 21" />
        </svg>
        <input aria-label="Find a player" placeholder="Find a player" autoComplete="off" maxLength={24}
          disabled={busy} value={name} onInput={e => { setName(e.currentTarget.value); setResult(null); }} onKeyDown={(e) => e.stopPropagation()} />
      </label>
    </form>
    {result?.ok && <div class="replay-history" aria-label={'Replays by u/' + result.by}>
      <div class="rh-who">
        <b>u/{result.by}</b>
        <button class="rh-yard" onClick={() => session.yard.set(result.by)}>See yard</button>
      </div>
      {result.raids.map(raid => <ReplayRow key={raid.night} {...raid} busy={busy}
        onWatch={() => void watch(() => session.api.playerReplay(result.by, raid.night))} />)}
    </div>}
    {!result && !busy && <div class="replay-history" aria-label="Recommended builds">
      <b>Recommended builds</b>
      {recommended?.items.slice(0, 5).map(raid => <ReplayRow key={raid.id} night={raid.night} by={raid.by} size={raid.size} build={raid.build} busy={busy}
        onWatch={() => void watch(() => session.api.getRun(raid.id))} />)}
      {example && <ReplayRow {...example.item} variant={example.saved.run.variant} busy={busy}
        onWatch={() => { session.watchReturn = true; session.actions.watch(example.saved, true); }} />}
      <small>{!recommended ? 'Loading…' : !recommended.ok ? recommended.reason : !recommended.items.length && !example ? 'No recommendations yet.' : ''}</small>
    </div>}
    <p role="status">{busy ? 'Loading…' : result && !result.ok ? result.reason : result?.ok && !result.raids.length ? 'No available replays.' : ''}</p>
  </div>;
}

export function Watch() {
  const close = () => outro(() => session.watchList.set(false));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  return (
    <div class="modal-wrap watch-wrap" onClick={(e) => e.target === e.currentTarget && close()}>
      <div class="card street" role="dialog" aria-label="Watch">
        <div class="street-head">
          <h1>Watch</h1>
          <button class="watch-x" aria-label="Close" onClick={close}>
            <IconClose />
          </button>
        </div>
        <ReplayList />
      </div>
    </div>
  );
}
