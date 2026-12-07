// Open challenges, in the player's hands: the card that sets the counts (a pane of the Watch card), the
// place, the name and the post; the name that slams in when one is opened; and what comes of a raid on it.
// What a challenge is, and the checks on it, are in shared/challenge.ts.

import { useEffect, useRef, useState } from 'preact/hooks';
import type { Materials } from '@shared/types/day';
import { MAPS } from '@shared/demo/maps';
import { PLACE_NAME, SCENES } from '@shared/demo/nightGen';
import { zombieDef, partDef } from '@shared/sim';
import { DESIGN_KINDS, MAX_KINDS, NAME_MAX } from '@shared/design';
import { BIG_HORDE, CHALLENGER_AT, KIT_PARTS, MAX_MATERIAL, MAX_PARTS, MAX_ZOMBIES, suggestKit, type Challenge, type ChallengeDraft, nameProblem } from '@shared/challenge';
import { num } from '@shared/report';
import { useObs } from '../core/observable';
import { session, toast } from '../core/session';
import { sfx } from '../core/audio';
import { icon, IconClose } from './icons';
import { MapStep } from './Maker';
import { outro } from './outro';
import { fxOn, pop, shake, wait } from './fx';

const kindName = (t: string) => zombieDef(t).label;
const partName = (t: string) => partDef(t).label;
const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);
const Warn = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12 3.5 L22 20.5 H2 Z M12 10 V14.5 M12 17.5 V17.6" />
  </svg>
);
/** The performance warning: a big horde slows the game down. */
export const BigWarn = (p: { n: number }) =>
  p.n > BIG_HORDE ? (
    <p class="ch-warn" role="status">
      <Warn />
      Big horde: the game will slow
    </p>
  ) : null;

// ---- the counts: a pane of the Watch card -----------------------------------------------

/** What each press of + or - adds: bigger counts move faster. */
const stepOf = (n: number) => (n >= 1000 ? 100 : n >= 100 ? 10 : 1);

function Row(p: { img: string; label: string; value: number; max: number; set(n: number): void }) {
  const { value, max } = p;
  return (
    <div class="ch-row">
      <img src={p.img} alt="" />
      <span>{p.label}</span>
      <div class="ch-step">
        <button type="button" aria-label={`Fewer ${p.label}`} disabled={value <= 0} onClick={() => p.set(Math.max(0, value - stepOf(value - 1)))}>
          <i aria-hidden="true">-</i>
        </button>
        <input
          inputMode="numeric"
          aria-label={`${p.label} count`}
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => e.stopPropagation()}
          onInput={(e) => {
            const n = Math.min(max, Number(e.currentTarget.value.replace(/\D/g, '').slice(0, 7)) || 0);
            e.currentTarget.value = String(n);
            p.set(n);
          }}
        />
        <button type="button" aria-label={`More ${p.label}`} disabled={value >= max} onClick={() => p.set(Math.min(max, value + stepOf(value)))}>
          <i aria-hidden="true">+</i>
        </button>
      </div>
    </div>
  );
}

/** "Create an open challenge": what comes, and what they get to fight it with. */
export function ChallengeBuilder(p: { back(): void; shown: boolean }) {
  const [tab, setTab] = useState<'z' | 'p'>('z');
  const [zombies, setZombies] = useState<Record<string, number>>({ shambler: 40 });
  // (the kit is worked out from the horde each time the horde changes; after that it's theirs to edit)
  const [{ kit, materials }, setParts] = useState(() => suggestKit({ shambler: 40 }));
  const setKit = (k: Record<string, number>) => setParts({ kit: k, materials });
  const setMaterials = (m: Materials) => setParts({ kit, materials: m });
  const [paths, setPaths] = useState(true);
  const list = useRef<HTMLDivElement>(null);
  // (more below, till they've scrolled to the end)
  const [more, setMore] = useState(false);
  const look = () => { const el = list.current; if (el) setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 4); };
  useEffect(() => { if (list.current) list.current.scrollTop = 0; const t = window.setTimeout(look, 60); return () => clearTimeout(t); }, [tab, p.shown]);
  useEffect(() => { window.addEventListener('resize', look); return () => window.removeEventListener('resize', look); }, []);
  const total = sum(zombies);
  const kinds = Object.entries(zombies).filter(([, n]) => n > 0).length;
  const setZ = (k: string, n: number) => {
    if (n > 0 && !(zombies[k] ?? 0) && kinds >= MAX_KINDS) return toast(`Up to ${MAX_KINDS} kinds`);
    const next = { ...zombies, [k]: n };
    setZombies(next);
    setParts(suggestKit(next));
  };
  const next = () => {
    if (!total) return toast('Add a zombie');
    const chosen = DESIGN_KINDS.filter((k) => (zombies[k] ?? 0) > 0);
    const draft: ChallengeDraft = {
      design: { map: 0, place: 'meadow', name: PLACE_NAME.meadow, kinds: chosen, gates: [], blocks: [], machine: null },
      zombies: Object.fromEntries(chosen.map((k) => [k, zombies[k] as number])),
      kit: Object.fromEntries(Object.entries(kit).filter(([, n]) => n > 0)),
      materials,
      paths,
      step: 'place',
    };
    outro(() => {
      session.watchList.set(false);
      session.draft.set(draft);
    });
  };
  return (
    <section class="ch-pane" aria-label="Create an open challenge" aria-hidden={!p.shown} inert={!p.shown}>
      <div class="street-head">
        <button class="watch-x ch-back" aria-label="Back to Watch" onClick={p.back}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5 L8 12 L15 19" /></svg>
        </button>
        <h1>Create an open challenge</h1>
      </div>
      <div class="ch-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'z'} class={tab === 'z' ? 'on' : ''} onClick={() => setTab('z')}>
          Zombies <b>{num(total)}</b>
        </button>
        <button role="tab" aria-selected={tab === 'p'} class={tab === 'p' ? 'on' : ''} onClick={() => setTab('p')}>
          Parts <b>{num(sum(kit))}</b>
        </button>
      </div>
      <div class={`mk-more ch-more${more ? ' on' : ''}`}>
      <div class="ch-list" role="tabpanel" ref={list} onScroll={look}>
        {tab === 'z' ? (
          DESIGN_KINDS.map((k) => <Row key={k} img={icon(k)} label={kindName(k)} value={zombies[k] ?? 0} max={MAX_ZOMBIES - total + (zombies[k] ?? 0)} set={(n) => setZ(k, n)} />)
        ) : (
          <>
            <h2 class="ch-head">Their kit</h2>
            {KIT_PARTS.map((t) => <Row key={t} img={icon(t)} label={partName(t)} value={kit[t] ?? 0} max={MAX_PARTS - sum(kit) + (kit[t] ?? 0)} set={(n) => setKit({ ...kit, [t]: n })} />)}
            {(['wire', 'wood', 'stone'] as const).map((m) => <Row key={m} img={icon(m)} label={m[0]?.toUpperCase() + m.slice(1)} value={materials[m]} max={MAX_MATERIAL} set={(n) => setMaterials({ ...materials, [m]: n })} />)}
          </>
        )}
      </div>
      </div>
      <div class="ch-foot">
        <BigWarn n={total} />
        <button class={`small-btn ch-paths ${paths ? 'on' : ''}`} role="switch" aria-checked={paths} onClick={() => setPaths(!paths)}>
          <i aria-hidden="true" />
          Zombie paths: {paths ? 'on' : 'off'}
        </button>
        <button class="big-btn mk-go" disabled={!total} onClick={next}>
          Next
        </button>
      </div>
    </section>
  );
}

// ---- the place, and the name ---------------------------------------------------------

function Card(p: { children: preact.ComponentChildren; close(): void; label: string }) {
  return (
    <div class="modal-wrap mk-wrap ch-wrap" role="dialog" aria-label={p.label}>
      <div class="card mk-card ch-card">
        <button class="watch-x" aria-label="Close" onClick={p.close}>
          <IconClose />
        </button>
        {p.children}
      </div>
    </div>
  );
}

/** The cards for a challenge being made, between the counts and the post. */
export function ChallengeFlow() {
  const draft = useObs(session.draft);
  const making = useObs(session.making);
  const phase = useObs(session.phase);
  if (!draft || making || phase === 'boot') return null;
  const close = () => outro(() => session.draft.set(null));
  return draft.step === 'place' ? <Place draft={draft} close={close} /> : draft.step === 'name' ? <Name draft={draft} close={close} /> : null;
}

function Place(p: { draft: ChallengeDraft; close(): void }) {
  const d = p.draft.design;
  const lay = () =>
    outro(() => {
      session.draft.set({ ...p.draft, step: 'lawn' });
      session.actions.makeTomorrow(d);
    });
  return (
    <Card close={p.close} label="Pick a place">
      <h2 class="mk-title">Pick a place</h2>
      <MapStep
        d={d}
        pick={(i) => {
          const place = SCENES[i] as (typeof SCENES)[number];
          session.draft.set({ ...p.draft, design: { ...d, place, map: i % MAPS.length, name: PLACE_NAME[place], blocks: [], machine: null, gates: [] } });
          sfx.play('pick');
        }}
      />
      <button class="big-btn mk-go" onClick={lay}>
        Lay it out
      </button>
    </Card>
  );
}

/** What a post says: the zombies, the ways in, the most of the kit. */
function Poster(p: { by: string; name: string; draft: ChallengeDraft }) {
  const top = Object.entries(p.draft.kit).sort((a, b) => b[1] - a[1])[0];
  return (
    <div class="ch-poster" aria-label="How the post will look">
      <small>u/{p.by} challenges you</small>
      <b class="ch-ptitle">{p.name.trim() || 'Your name here'}</b>
      <div class="ch-figs">
        <span><b>{num(sum(p.draft.zombies))}</b>zombies</span>
        <span><b>{p.draft.design.gates.length}</b>ways in</span>
        {top && <span><b>{num(top[1])}</b>{partName(top[0]).toLowerCase()}</span>}
      </div>
    </div>
  );
}

function Name(p: { draft: ChallengeDraft; close(): void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [posted, setPosted] = useState<{ url: string } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const by = session.init?.userName ?? 'you';
  const edit = () =>
    outro(() => {
      session.draft.set({ ...p.draft, step: 'lawn' });
      session.actions.makeTomorrow({ ...p.draft.design, kinds: Object.keys(p.draft.zombies) });
    });
  const post = async () => {
    if (busy) return;
    const bad = nameProblem(name);
    if (bad) {
      setError(bad);
      if (field.current) shake(field.current, 6, 320);
      return field.current?.focus();
    }
    setBusy(true);
    const ch: Challenge = {
      design: { ...p.draft.design, name: name.replace(/\s+/g, ' ').trim(), kinds: Object.keys(p.draft.zombies) },
      zombies: Object.entries(p.draft.zombies).map(([type, count]) => ({ type, count })),
      kit: p.draft.kit,
      materials: p.draft.materials,
      paths: p.draft.paths,
    };
    const r = await session.api.makeChallenge(ch);
    setBusy(false);
    if (r.ok) {
      sfx.play('win');
      setPosted({ url: r.url });
    } else setError(r.reason);
  };
  if (posted) return <Posted name={name.trim()} url={posted.url} close={p.close} />;
  return (
    <Card close={p.close} label="Name it">
      <div class="ch-name">
        <small>LAST STEP</small>
        <h2>Name it</h2>
        <input
          ref={field}
          class={error ? 'bad' : ''}
          aria-label="Challenge name"
          aria-invalid={!!error}
          placeholder="Name your wave"
          autoComplete="off"
          maxLength={NAME_MAX}
          value={name}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') void post(); }}
          onInput={(e) => { setName(e.currentTarget.value); setError(''); }}
        />
        {error && <p class="ch-err" role="alert">{error}</p>}
        <Poster by={by} name={name} draft={p.draft} />
        <BigWarn n={sum(p.draft.zombies)} />
        <div class="mk-btns">
          <button class="big-btn ghost" onClick={edit}>
            Edit
          </button>
          <button class="big-btn mk-go" disabled={busy} onClick={() => void post()}>
            {busy ? 'Posting...' : 'Post challenge'}
          </button>
        </div>
      </div>
    </Card>
  );
}

function Posted(p: { name: string; url: string; close(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const f = fxOn(host);
    pop(host.querySelector('.mk-check') as HTMLElement, [{ opacity: 0, transform: 'scale(0) rotate(-40deg)' }, { opacity: 1, transform: 'scale(1.15)', offset: 0.7 }, { opacity: 1, transform: 'none' }], { duration: 420 });
    f.confetti(70);
    return () => f.stop();
  }, []);
  return (
    <Card close={p.close} label="Posted">
      <div class="mk-done" ref={ref}>
        <span class="mk-check" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        </span>
        <b class="mk-saved" style={{ opacity: 1 }}>POSTED</b>
        <h2>{p.name}</h2>
        <div class="mk-btns ch-posted">
          {p.url && (
            <button class="big-btn ghost" onClick={() => void session.api.open(p.url)}>
              Open post
            </button>
          )}
          <button class="big-btn mk-go" onClick={p.close}>
            Done
          </button>
        </div>
      </div>
    </Card>
  );
}

// ---- opening one ------------------------------------------------------------------------

/** The challenge's name slams in; a tap goes on to building. */
export function ChallengeOpen() {
  const c = useObs(session.challenge);
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const host = ref.current;
    if (!host || !c) return;
    const f = fxOn(host);
    let on = true;
    // (if the animations can't run, the words are shown all the same)
    const safe = window.setTimeout(() => host.querySelectorAll<HTMLElement>('.ch-word,.ch-by').forEach((e) => (e.style.opacity = '1')), 3500);
    void (async () => {
      const words = [...host.querySelectorAll<HTMLElement>('.ch-word')];
      for (const [i, w] of words.entries()) {
        if (!on) return;
        pop(w, [{ opacity: 0, transform: 'scale(2.6)', filter: 'blur(8px)' }, { opacity: 1, transform: 'scale(.94)', filter: 'blur(0)', offset: 0.75 }, { opacity: 1, transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.5,0,.8,.4)' });
        await wait(i === 0 ? 300 : 170);
        shake(host, 7, 260);
        sfx.play('crushDrop');
        f.sparks(host.clientWidth / 2, host.clientHeight * 0.4, 18);
      }
      await wait(150);
      if (!on) return;
      host.querySelector('.ch-by')?.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, fill: 'forwards' });
      await wait(420);
      setReady(true);
    })();
    return () => { on = false; f.stop(); window.clearTimeout(safe); };
  }, [c?.id]);
  if (!c) return null;
  const go = () => {
    if (!ready) return;
    sfx.play('click');
    outro(() => session.actions.startBuild());
  };
  const horde = c.ch.zombies.reduce((n, z) => n + z.count, 0);
  return (
    <div class="modal-wrap ch-open" ref={ref} role="dialog" aria-label={`Challenge: ${c.ch.design.name}`} onClick={go} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') go(); }} tabIndex={0}>
      <div class="ch-slam">
        <small class="ch-eyebrow">OPEN CHALLENGE</small>
        <h1 class="ch-title">
          {c.ch.design.name.split(' ').map((w, i) => <span key={i} class="ch-word">{w}</span>)}
        </h1>
        <p class="ch-by">by u/{c.by}</p>
        <BigWarn n={horde} />
      </div>
      <p class={`tutorial-victory-continue ch-tap${ready ? ' on' : ''}`}>Tap anywhere to continue</p>
    </div>
  );
}

// ---- what came of it ------------------------------------------------------------------------

export function ChallengeResult() {
  const r = useObs(session.result);
  const c = useObs(session.challenge);
  const count = useObs(session.challengeRun);
  const [badge, setBadge] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const won = r?.outcome === 'won';
  const shown = badge ? 'badge' : won ? 'won' : 'lost';
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const f = fxOn(host);
    let on = true;
    const safe = window.setTimeout(() => host.querySelectorAll<HTMLElement>('.ch-big').forEach((e) => (e.style.opacity = '1')), 2500);
    void (async () => {
      const q = (s: string) => host.querySelector<HTMLElement>(s);
      const big = q('.ch-big');
      if (big) pop(big, [{ opacity: 0, transform: 'scale(2.8)', filter: 'blur(8px)' }, { opacity: 1, transform: 'scale(.94)', filter: 'blur(0)', offset: 0.75 }, { opacity: 1, transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.5,0,.8,.4)' });
      await wait(340);
      if (!on) return;
      shake(host, 9, 380);
      if (shown === 'lost') return void sfx.play('crushDrop');
      sfx.play(shown === 'badge' ? 'firework' : 'crushDrop');
      f.sparks(host.clientWidth / 2, host.clientHeight * 0.3, 36);
      f.confetti(shown === 'badge' ? 110 : 60);
    })();
    return () => { on = false; f.stop(); window.clearTimeout(safe); };
  }, [shown, r]);
  if (!r || !c) return null;
  const name = c.ch.design.name;
  const home = () => outro(() => session.actions.home());
  const got = count && count.outcome === 'won' ? count : null;
  const n = got?.n ?? null;
  const text = n !== null ? `#${num(n)}` : 'WON';
  return (
    <div class="modal-wrap mk-wrap ch-wrap ch-result" role="dialog" aria-label={won ? 'Challenge won' : 'Challenge lost'}>
      <div class="card mk-card ch-card" ref={ref}>
        {shown === 'badge' ? (
          <div class="ch-won">
            <small>NEW BADGE</small>
            <div class="ch-big ch-badge">
              <img src={icon('shield')} alt="" />
              <b>{CHALLENGER_AT}</b>
            </div>
            <h2>Challenger</h2>
            <p>{CHALLENGER_AT} open challenges won</p>
            <button class="big-btn mk-go" onClick={home}>Back to tonight</button>
          </div>
        ) : won ? (
          <div class="ch-won">
            <small>{got?.own ? 'YOUR OWN WAVE' : 'YOU BEAT IT'}</small>
            <b class="ch-big ch-num" style={{ fontSize: `min(92px, ${(96 / (text.length * 0.66)).toFixed(1)}cqw)` }}>{text}</b>
            <p class="ch-to">{n !== null ? `to beat ${name}` : count === false ? "That win didn't save" : count === null ? 'Counting...' : name}</p>
            <button class="big-btn mk-go" onClick={got?.badge ? () => setBadge(true) : home}>{got?.badge ? 'Next' : 'Back to tonight'}</button>
          </div>
        ) : (
          <div class="ch-won ch-lost">
            <small>OVERRUN</small>
            <b class="ch-big ch-num" style={{ fontSize: `min(92px, ${(96 / ((num(r.killed).length + (num(r.spawned).length + 1) * 0.55) * 0.66)).toFixed(1)}cqw)` }}>{num(r.killed)}<i>/{num(r.spawned)}</i></b>
            <p class="ch-to">killed</p>
            <div class="mk-btns">
              <button class="big-btn ghost" onClick={home}>Back to tonight</button>
              <button class="big-btn mk-go" onClick={() => outro(() => session.actions.backToBuild())}>Try again</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
