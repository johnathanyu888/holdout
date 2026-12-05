import { dayForNight, nightDate } from '@shared/demo/days';
import type { PlayerReplays, WatchList } from '@shared/types/api';
import { outro } from './outro';
// Challenges between players: the street to send one from, the knock at the door when one comes,
// and the streak of them won (two saws clash, and the number comes up burning between them).

import { useEffect, useRef, useState } from 'preact/hooks';
import { foundAt } from '@shared/unlocks';
import { targetOf } from '@shared/challenge';
import type { DuelIn, Street as StreetList } from '@shared/types/api';
import { sfx } from '../core/audio';
import { useObs } from '../core/observable';
import { session, toast } from '../core/session';
import { houseRun } from '../core/houseRun';
import { HOUSE } from '@shared/demo/house';
import { Face } from './Face';
import { IconClose, IconDuel, IconPlay, icon } from './icons';
import { burn, flyOut } from './StreakFire';

/** The Fight button's saw. */
export function SawButton(p: { label: string; sub?: string; disabled?: boolean; onClick(): void }) {
  return (
    <button class="fight-saw" disabled={p.disabled} onClick={p.onClick}>
      <img class="fs-saw" src={icon('saw_blade')} alt="" />
      <span class="fs-text">
        <b>{p.label}</b>
        {p.sub && <small>{p.sub}</small>}
      </span>
    </button>
  );
}

/** From their build, or from nothing. */
export function HowToBeat(p: { improve: boolean; onPick(improve: boolean): void }) {
  return (
    <div class={`how ${p.improve ? '' : 'empty'}`} role="group" aria-label="How to try it">
      <i class="how-pill" aria-hidden="true" />
      <button aria-pressed={p.improve} onClick={() => p.onPick(true)}>
        Improve theirs
      </button>
      <button aria-pressed={!p.improve} onClick={() => p.onPick(false)}>
        Empty field
      </button>
    </div>
  );
}

/** Asks what's waiting, and what's been decided. */
export async function loadDuels(): Promise<void> {
  const d = await session.api.duels();
  if (!d) return;
  session.duels.set(d);
  if (!d.news.length) return;
  void session.api.seenDuels(d.news.map((n) => n.id));
  for (const n of d.news) if (!n.won) toast(`u/${n.who} beat your build`);
  const last = [...d.news].reverse().find((n) => n.won);
  if (last) session.duelUp.set({ to: last.streak, who: last.who, held: true });
}

function ReplayRow(p: { night: number; variant?: number; by?: string; size: number; busy: boolean; onWatch(): void }) {
  const day = dayForNight(p.night, p.variant);
  return <button class="player-replay" type="button" disabled={p.busy}
    aria-label={'Watch ' + (p.by ? (p.by === HOUSE ? 'the house' : 'u/' + p.by) + ' on ' : '') + nightDate(p.night)} onClick={p.onWatch}>
    <div class="replay-thumb"><img src={'./assets/' + (day.scene ?? 'meadow') + '/yard.webp'} alt="" /></div>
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
    if (found.ok) session.actions.watch(found.saved, true);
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
      <b>u/{result.by}</b>
      {result.raids.map(raid => <ReplayRow key={raid.night} {...raid} busy={busy}
        onWatch={() => void watch(() => session.api.playerReplay(result.by, raid.night))} />)}
    </div>}
    {!result && !busy && <div class="replay-history" aria-label="Recommended builds">
      <b>Recommended builds</b>
      {recommended?.items.slice(0, 5).map(raid => <ReplayRow key={raid.id} night={raid.night} by={raid.by} size={raid.size} busy={busy}
        onWatch={() => void watch(() => session.api.getRun(raid.id))} />)}
      {example && <ReplayRow {...example.item} variant={example.saved.run.variant} busy={busy}
        onWatch={() => session.actions.watch(example.saved, true)} />}
      <small>{!recommended ? 'Loading…' : !recommended.ok ? recommended.reason : !recommended.items.length && !example ? 'No recommendations yet.' : ''}</small>
    </div>}
    <p role="status">{busy ? 'Loading…' : result && !result.ok ? result.reason : result?.ok && !result.raids.length ? 'No available replays.' : ''}</p>
  </div>;
}

/** Everyone: in a ring of light if they held tonight (and can be challenged), grey if they didn't. */
export function Street() {
  const [tab, setTab] = useState<'challenge' | 'watch'>('challenge');
  const rail = useRef<HTMLDivElement>(null);
  const pageTo = (page: 'challenge' | 'watch') => {
    const viewport = rail.current;
    if (!viewport) return;
    viewport.scrollTo({
      left: page === 'watch' ? viewport.clientWidth : 0,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  };
  const [q, setQ] = useState('');
  const [list, setList] = useState<StreetList | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [improve, setImprove] = useState(true);
  const d = useObs(session.duels);
  const close = () => outro(() => session.streetOpen.set(false));
  useEffect(() => {
    let on = true;
    const t = setTimeout(() => void session.api.street(q).then((s) => on && setList(s)), q ? 280 : 0);
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [q]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') close();
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
          !(e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable]'))) {
        e.preventDefault();
        pageTo(e.key === 'ArrowLeft' ? 'challenge' : 'watch');
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  // (whoever's challenged the player comes first)
  const from = (name: string) => d?.open.find((x) => x.by === name) ?? null;
  const rows = [...(list?.rows ?? [])].sort((a, b) => Number(!!from(b.name)) - Number(!!from(a.name)));
  const who = rows.find((r) => r.name === pick) ?? null;
  const theirs = who && from(who.name);
  const take = async () => {
    if (!theirs || busy) return;
    setBusy(true);
    const got = await session.api.getRun(theirs.id);
    setBusy(false);
    if (!got.ok) return toast(got.reason);
    session.actions.beat(got.saved, improve);
  };
  const send = async () => {
    if (!who || busy) return;
    setBusy(true);
    const r = await session.api.sendDuel(who.name);
    setBusy(false);
    if (!r.ok) return toast(r.reason ?? "That didn't send. Try again in a moment");
    sfx.play('thunder');
    toast(`Challenge sent to u/${who.name}`);
    setList((l) => l && { ...l, rows: l.rows.map((x) => (x.name === who.name ? { ...x, sent: 'open' } : x)) });
  };
  return (
    <div class="modal-wrap watch-wrap" onClick={(e) => e.target === e.currentTarget && close()}>
      <div class="card street" role="dialog" aria-label="Challenge and Watch">
        <div class="street-head">
          <h1>{tab === 'watch' ? 'Watch' : 'Challenge'}</h1>
          {tab === 'challenge' && d && d.won + d.lost > 0 && (
            <span>
              {d.won} won, {d.lost} lost
            </span>
          )}
          <button class="watch-x" aria-label="Close" onClick={close}>
            <IconClose />
          </button>
        </div>
        <div class="street-rail" ref={rail} onScroll={event => {
          const { scrollLeft, clientWidth } = event.currentTarget;
          if (clientWidth) setTab(scrollLeft >= clientWidth / 2 ? 'watch' : 'challenge');
        }}>
        <div class="street-page" aria-label="Challenge" inert={tab !== 'challenge'}>
        <label class="street-seek">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="M15.5 15.5 L21 21" />
          </svg>
          <input type="text" placeholder="Find a player" aria-label="Find a player" maxLength={24} value={q} autocomplete="off" spellcheck={false} onInput={(e) => setQ(e.currentTarget.value)} onKeyDown={(e) => e.stopPropagation()} />
        </label>
        <div class="street-row">
          {rows.map((r, i) => (
            <button key={r.name} class={`${r.held ? 'lit' : 'off'} ${pick === r.name ? 'on' : ''}`} style={{ animationDelay: `${i * 35}ms` }} aria-pressed={pick === r.name} onClick={() => setPick(r.name)}>
              <Face name={r.name} src={r.avatar} skin={r.skin} />
              <span>{r.name}</span>
              {from(r.name) && (
                <u aria-label="Has challenged you">
                  <IconDuel />
                </u>
              )}
              {r.sent && <i class={r.sent}>{r.sent === 'open' ? 'Sent' : r.sent === 'won' ? 'You won' : 'They won'}</i>}
            </button>
          ))}
          {!rows.length && <p>{!list ? 'Looking...' : !list.ok ? "The street didn't load. Try again in a moment" : q ? 'Nobody by that name has played' : 'Nobody else has played tonight yet'}</p>}
        </div>
        {who && <div class={`street-foot ${theirs ? 'dare' : ''}`}>
          {theirs ? (
            <>
              <div>
                <b>u/{who.name} challenges you</b>
                <small>Hold their night with {targetOf(theirs.size, improve)} pieces or fewer</small>
              </div>
              <HowToBeat improve={improve} onPick={setImprove} />
              <SawButton label="Accept" disabled={busy} onClick={() => void take()} />
            </>
          ) : (
            <>
              <div>
                <b>u/{who.name}</b>
                <small>{who.held ? `Held, ${who.size} pieces` : "Hasn't held tonight yet"}</small>
                <button class="foot-yard" onClick={() => session.yard.set(who.name)}>
                  See their yard
                </button>
              </div>
              {who.held && !who.sent ? <SawButton label="Send" disabled={busy} onClick={() => void send()} /> : <em>{who.sent === 'open' ? 'Sent' : who.sent === 'won' ? 'You won' : who.sent ? 'They won' : 'Not yet'}</em>}
            </>
          )}
        </div>}
        </div>
        <div class="street-page" aria-label="Watch" inert={tab !== 'watch'}><ReplayList /></div>
        </div>
        <div class="street-pages" role="group" aria-label="Choose a panel">
          <button type="button" aria-label="Challenge panel" aria-current={tab === 'challenge'} onClick={() => pageTo('challenge')} />
          <button type="button" aria-label="Watch panel" aria-current={tab === 'watch'} onClick={() => pageTo('watch')} />
        </div>
        <small class="street-swipe-hint">{tab === 'challenge' ? 'Swipe left to watch' : 'Swipe right to challenge'}</small>
      </div>
    </div>
  );
}

/** Someone's challenged the player: they're at the door. */
export function Knock() {
  const d = useObs(session.duels);
  const phase = useObs(session.phase);
  const voting = useObs(session.voting);
  const fire = useObs(session.streakUp);
  const up = useObs(session.duelUp);
  const me = useObs(session.me);
  const menus = [useObs(session.streetOpen), useObs(session.partsOpen), useObs(session.boardOpen), useObs(session.watchList), useObs(session.sharing), useObs(session.picking), useObs(session.bossOpen), useObs(session.yard) !== null, !!useObs(session.bossDone)];
  const open = menus.some(Boolean);
  const r = useObs(session.result);
  const [shown, setShown] = useState(false);
  const [shut, setShut] = useState(false);
  const [improve, setImprove] = useState(true);
  const [busy, setBusy] = useState(false);
  // (one, and it's new: more than that, and the badge on the challenge button says so instead)
  const only = d?.open.length === 1 ? (d.open[0] as DuelIn) : null;
  const next = only && !only.later ? only : null;
  const quiet = phase === 'result' && r?.outcome === 'won' && !session.trial && !session.watching.value && !session.challenge.value && !voting && !fire && !up && !open && !(me && foundAt(me) > me.seen);
  useEffect(() => {
    if (!next || !quiet) return setShown(false);
    const t = setTimeout(() => {
      setShown(true);
      sfx.play('punch');
      setTimeout(() => sfx.play('punch'), 420);
    }, 2400);
    return () => clearTimeout(t);
  }, [next?.id, quiet]);
  if (!shown || !next) return null;
  const go = async () => {
    setBusy(true);
    const got = await session.api.getRun(next.id);
    setBusy(false);
    if (!got.ok) return toast(got.reason);
    session.actions.beat(got.saved, improve);
  };
  // (the door slams, and two boards go across it)
  const refuse = () => {
    if (shut) return;
    setShut(true);
    [180, 560, 860].forEach((ms) => setTimeout(() => sfx.play('punch'), ms));
    setTimeout(() => {
      const cur = session.duels.value;
      if (cur) session.duels.set({ ...cur, open: cur.open.map((x) => (x.id === next.id ? { ...x, later: true } : x)) });
      void session.api.laterDuel(next.id);
      setShut(false);
    }, 1500);
  };
  return (
    <div class={`knock ${shut ? 'shut' : ''}`} role="dialog" aria-label={`u/${next.by} challenges you`}>
      <div class="knock-door" aria-hidden="true">
        <i class="eyes" />
        <div>
          <i />
          <i />
          <i />
          <i />
          <u />
        </div>
        {shut && (
          <>
            <b />
            <b />
          </>
        )}
      </div>
      <h1>u/{next.by} is at your door</h1>
      <p>Hold their night with {targetOf(next.size, improve)} pieces or fewer</p>
      <HowToBeat improve={improve} onPick={setImprove} />
      <SawButton label="Fight" disabled={busy || shut} onClick={() => void go()} />
      <button class="retry-link" onClick={refuse}>
        Not now
      </button>
    </div>
  );
}

/** A challenge won: the saws clash, and the streak comes up burning. */
export function DuelWon() {
  const up = useObs(session.duelUp);
  const phase = useObs(session.phase);
  const voting = useObs(session.voting);
  const fire = useObs(session.streakUp);
  const ref = useRef<HTMLCanvasElement>(null);
  const since = useRef(0);
  const gone = useRef(false);
  const due = !!up && phase === 'result' && !voting && !fire;
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!due) return setOn(false);
    const t = setTimeout(() => setOn(true), 1500);
    return () => clearTimeout(t);
  }, [due]);
  useEffect(() => {
    if (!on || !up || !ref.current) return;
    since.current = Date.now();
    gone.current = false;
    sfx.play('whoosh');
    const clash = [650, 900, 1150, 1400].map((ms) => setTimeout(() => sfx.play('saw'), ms));
    const stop = burn(ref.current, 0, up.to, 1.35);
    return () => {
      stop();
      clash.forEach(clearTimeout);
    };
  }, [on]);
  const close = () => {
    if (Date.now() - since.current < 3450 || gone.current) return;
    gone.current = true;
    if (ref.current) flyOut(ref.current, up?.to ?? 1, document.querySelector('.bf-round.duel'), () => session.duelUp.set(null));
    else session.duelUp.set(null);
  };
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (['Escape', 'Enter', ' '].includes(e.key)) close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [on]);
  if (!on || !up) return null;
  return (
    <div class="streak-fire duel-won" role="dialog" aria-label={`${up.to} challenges won in a row`} onClick={close}>
      <canvas ref={ref} />
      <div class="clash" aria-hidden="true">
        <img class="l" src={icon('saw_blade')} alt="" />
        <img class="r" src={icon('saw_blade')} alt="" />
        {Array.from({ length: 26 }, (_, i) => (
          <i key={i} style={{ '--a': `${i * 53}deg`, '--d': `${60 + ((i * 37) % 150)}px`, animationDelay: `${0.62 + ((i * 41) % 90) / 100}s` }} />
        ))}
      </div>
      <div class="streak-words" style={{ animationDelay: '3.3s' }}>
        <b>{up.to === 1 ? 'Challenge won' : `${up.to} challenges won in a row`}</b>
        <i>{up.held ? `u/${up.who} couldn't beat you` : `You beat u/${up.who}`}</i>
        <span>Tap to go on</span>
      </div>
    </div>
  );
}
