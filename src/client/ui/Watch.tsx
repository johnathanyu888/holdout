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
import { sfx } from '../core/audio';
import { ChallengeBuilder } from './Challenge';

function ReplayRow(p: { night: number; variant?: number; by?: string; size: number; build?: Contraption; busy: boolean; onWatch(): void }) {
  const day = dayForNight(p.night, p.variant);
  return <button class="player-replay" type="button" style={{ '--card-bg': 'url(./assets/' + (day.scene ?? 'meadow') + '/yard.webp)' }} disabled={p.busy}
    aria-label={'Watch ' + (p.by ? (p.by === HOUSE ? 'the house' : 'u/' + p.by) + ' on ' : '') + nightDate(p.night)} onClick={p.onWatch}>
    {/* (the build itself, on its night's lawn, when there is one) */}
    <div class={'replay-thumb' + (p.build ? ' built' : '')}>{p.build ? <LawnPic day={day} c={p.build} focus /> : <img src={'./assets/' + (day.scene ?? 'meadow') + '/yard.webp'} alt="" />}</div>
    <span><small>{nightDate(p.night)}</small><strong>{day.mutationName}</strong><small>{p.by ? (p.by === HOUSE ? 'The house' : 'u/' + p.by) + ' / ' : ''}{p.size} parts</small></span>
    <i><IconPlay /></i>
  </button>;
}

interface Row { key: string; night: number; variant?: number; by?: string; size: number; build?: Contraption; onWatch(): void }

/** The best build, big: its lawn, and a play button. */
function Hero(p: Row & { busy: boolean }) {
  const day = dayForNight(p.night, p.variant);
  return <button class="watch-hero" type="button" disabled={p.busy} aria-label={'Watch ' + (p.by ? (p.by === HOUSE ? 'the house' : 'u/' + p.by) + ' on ' : '') + nightDate(p.night)} onClick={p.onWatch}>
    <div class="wh-pic">{p.build ? <LawnPic day={day} c={p.build} focus /> : <img src={'./assets/' + (day.scene ?? 'meadow') + '/yard.webp'} alt="" />}</div>
    <span class="wh-info">
      <small>Recommended</small>
      <strong>{day.mutationName}</strong>
      <em>{p.by ? (p.by === HOUSE ? 'The house' : 'u/' + p.by) + ', ' : ''}{p.size} parts</em>
    </span>
    <i><IconPlay /></i>
  </button>;
}

function ReplayList(p: { seek: boolean }) {
  const [recommended, setRecommended] = useState<WatchList | null>(null);
  const [name, setName] = useState('');
  const [result, setResult] = useState<PlayerReplays | null>(null);
  const [busy, setBusy] = useState(false);
  const active = useRef(true);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (p.seek) field.current?.focus(); }, [p.seek]);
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
  // (short on recommendations: the house's builds from earlier nights fill the list, so More never looks bare)
  const fill = recommended?.ok ? Array.from({ length: Math.max(0, 5 - recommended.items.length) }, (_, i) => houseRun(session.calendarTonight, i + 1)) : [];
  const rows: Row[] = recommended?.ok ? recommended.items.map(raid => ({ key: raid.id, night: raid.night, by: raid.by, size: raid.size, build: raid.build, onWatch: () => void watch(() => session.api.getRun(raid.id)) })) : [];
  fill.forEach((h, i) => { if (h) rows.push({ key: 'house' + i, ...h.item, variant: h.saved.run.variant, onWatch: () => { session.watchReturn = true; session.actions.watch(h.saved, true); } }); });
  const none = !result && !busy && !rows.length ? (!recommended ? 'Loading...' : !recommended.ok ? recommended.reason : 'No recommendations yet.') : '';
  return <div class="street-replays">
    {(p.seek || result) && <form onSubmit={e => { e.preventDefault(); void search(); }}>
      {/* (Enter searches) */}
      <label class="street-seek">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="M15.5 15.5 L21 21" />
        </svg>
        <input ref={field} aria-label="Find a player" placeholder="Find a player" autoComplete="off" maxLength={24}
          disabled={busy} value={name} onInput={e => { setName(e.currentTarget.value); setResult(null); }} onKeyDown={(e) => e.stopPropagation()} />
      </label>
    </form>}
    {result?.ok && <div class="replay-history" aria-label={'Replays by u/' + result.by}>
      <div class="rh-who">
        <b>u/{result.by}</b>
        <button class="rh-yard" onClick={() => session.yard.set(result.by)}>See yard</button>
      </div>
      {result.raids.map(raid => <ReplayRow key={raid.night} {...raid} busy={busy}
        onWatch={() => void watch(() => session.api.playerReplay(result.by, raid.night))} />)}
    </div>}
    {!result && !busy && rows[0] && <Hero {...rows[0]} busy={busy} />}
    {!result && !busy && rows.length > 1 && <div class="replay-history" aria-label="More builds">
      <b>More</b>
      {rows.slice(1, 5).map(r => <ReplayRow key={r.key} night={r.night} variant={r.variant} by={r.by} size={r.size} build={r.build} busy={busy} onWatch={r.onWatch} />)}
    </div>}
    <p role="status">{busy ? 'Loading…' : result && !result.ok ? result.reason : result?.ok && !result.raids.length ? 'No available replays.' : none}</p>
  </div>;
}

export function Watch() {
  const close = () => outro(() => session.watchList.set(false));
  // (a second pane, for making an open challenge: swipe left, or the arrow on the edge)
  const [pane, setPane] = useState<0 | 1>(0);
  const [seek, setSeek] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const to = (p: 0 | 1) => { sfx.play('pick'); setPane(p); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') close();
      else if (!(e.target instanceof HTMLInputElement) && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) to(e.key === 'ArrowRight' ? 1 : 0);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  // The drag: the panes follow the pointer once it's clearly sideways; let go past a third of the way (or flicked) and it changes.
  const start = useRef<{ x: number; y: number; id: number; t: number; on: boolean } | null>(null);
  const down = (e: PointerEvent) => {
    if (e.button || (e.target as Element).closest('input,textarea')) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, t: e.timeStamp, on: false };
  };
  const move = (e: PointerEvent) => {
    const s = start.current;
    const el = track.current;
    if (!s || !el || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    if (!s.on) {
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(e.clientY - s.y) * 1.5) return;
      s.on = true;
      el.setPointerCapture(e.pointerId);
      el.style.transition = 'none';
    }
    const w = el.clientWidth;
    el.style.transform = `translateX(${Math.max(-w, Math.min(0, -pane * w + dx))}px)`;
  };
  const up = (e: PointerEvent) => {
    const s = start.current;
    const el = track.current;
    start.current = null;
    if (!s || !el || s.id !== e.pointerId || !s.on) return;
    const dx = e.clientX - s.x;
    const far = Math.abs(dx) > el.clientWidth / 3 || (Math.abs(dx) > 40 && e.timeStamp - s.t < 350);
    el.style.transition = '';
    el.style.transform = '';
    // (the click that ends a drag isn't a press)
    const eat = (c: Event) => c.stopPropagation();
    el.addEventListener('click', eat, true);
    setTimeout(() => el.removeEventListener('click', eat, true), 60);
    if (far && dx < 0 && pane === 0) to(1);
    else if (far && dx > 0 && pane === 1) to(0);
  };
  return (
    <div class="modal-wrap watch-wrap" onClick={(e) => e.target === e.currentTarget && close()}>
      <div class="card street ch-host" role="dialog" aria-label="Watch">
        <div class="ch-track" ref={track} style={{ transform: pane ? 'translateX(-100%)' : '' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <div class="ch-slide" aria-hidden={pane === 1} inert={pane === 1}>
            <div class="street-head">
              <button class={`watch-x watch-seekbtn${seek ? ' on' : ''}`} aria-label="Find a player" aria-pressed={seek} onClick={() => setSeek(!seek)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 L21 21" /></svg>
              </button>
              <h1>Watch</h1>
              <button class="watch-x" aria-label="Close" onClick={close}>
                <IconClose />
              </button>
            </div>
            <ReplayList seek={seek} />
            <button class="ch-strip" onClick={() => to(1)}>
              Make an open challenge
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5 L16 12 L9 19" /></svg>
            </button>
          </div>
          <ChallengeBuilder shown={pane === 1} back={() => to(0)} />
        </div>
      </div>
    </div>
  );
}
