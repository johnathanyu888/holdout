// Making tomorrow: tonight's leader picks a map on a card, then lays the night out on the lawn
// itself (tomorrow's night, loaded like any other): where each zombie comes in, rocks and trees, the
// broken machine. The meter is the fairness check: too hard can't be saved. Once saved, the crown
// shows it, to be laid out again till midnight.

import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { GRID, key } from '@shared/grid';
import { computeField, nextTile } from '@shared/sim/core/pathing';
import { ROCK_HP, rockTiles } from '@shared/build/rocks';
import type { DayConfig } from '@shared/types/day';
import { MAPS } from '@shared/demo/maps';
import { PLACE_NAME, SCENES } from '@shared/demo/nightGen';
import { dayForNight, homeOf } from '@shared/demo/days';
import { zombieDef } from '@shared/sim';
import { type Design, DESIGN_KINDS, DESIGN_MACHINES, FAIR, checkDesign, designedNight, hardness } from '@shared/design';
import { emptyContraption } from '@shared/types/build';
import { useObs } from '../core/observable';
import { session, toast } from '../core/session';
import { sfx } from '../core/audio';
import { icon, IconClose, IconCrown } from './icons';
import { outro } from './outro';
import { fxOn, pop, shake, wait } from './fx';
import { LawnPic } from './BuildMap';

const fresh = (): Design => ({ map: 0, place: 'meadow', name: PLACE_NAME.meadow, kinds: [], gates: [], blocks: [], machine: null });
const label = (t: string) => zombieDef(t)?.label ?? t;
const tomorrow = () => session.make.value?.night ?? session.tonight + 1;

export function Maker() {
  const open = useObs(session.makerOpen);
  const made = useObs(session.madeNow);
  const phase = useObs(session.phase);
  if (made && phase !== 'boot')
    return (
      <Card close={() => outro(() => session.madeNow.set(null))}>
        <Published name={made} />
      </Card>
    );
  if (!open) return null;
  return <Start close={() => outro(() => session.makerOpen.set(false))} />;
}

function Card(p: { close: () => void; children: ComponentChildren }) {
  return (
    <div class="modal-wrap mk-wrap" role="dialog" aria-label="Make tomorrow">
      <div class="card mk-card">
        <button class="watch-x" aria-label="Close" onClick={p.close}>
          <IconClose />
        </button>
        {p.children}
      </div>
    </div>
  );
}

/** The hand-off (or, once there's one, what they made), then the place; then out onto the lawn. */
function Start(p: { close: () => void }) {
  const saved = session.make.value?.mine?.design ?? null;
  const [d, setD] = useState<Design>(() => structuredClone(saved ?? fresh()));
  const [picking, setPicking] = useState(false);
  const go = (x: Design) => {
    // (named after its place; the card plays its way out first)
    const place = x.place ?? 'meadow';
    outro(() => {
      session.makerOpen.set(false);
      session.actions.makeTomorrow({ ...x, place, name: PLACE_NAME[place] });
    });
  };
  return (
    <Card close={p.close}>
      {saved && !picking ? (
        <Mine d={saved} edit={() => go(saved)} again={() => setPicking(true)} />
      ) : !picking ? (
        <Handoff go={() => setPicking(true)} />
      ) : (
        <>
          <h2 class="mk-title">Pick a place</h2>
          <MapStep
            d={d}
            pick={(i) => {
              // (a place, its own rocks and trees to start from)
              const place = SCENES[i] as (typeof SCENES)[number];
              setD((x) => ({ ...x, place, map: i % MAPS.length, name: PLACE_NAME[place], blocks: [], machine: null }));
              sfx.play('pick');
            }}
          />
          <button class="big-btn mk-go" onClick={() => go(d)}>
            Lay it out
          </button>
        </>
      )}
    </Card>
  );
}

/** The way each comes in, tile by tile, to the house (as the game's guide works it out). */
function pathsOf(day: DayConfig, home: readonly [number, number], from: readonly { x: number; y: number }[]): { x: number; y: number }[][] {
  const blocked = new Int16Array(GRID * GRID);
  for (const k of rockTiles(day)) blocked[k] = ROCK_HP;
  for (const f of day.fixtures ?? []) if (f.broken) blocked[key(f.x, f.y)] = ROCK_HP;
  const field = new Int32Array(GRID * GRID);
  computeField(blocked, home[0], home[1], field);
  return from.map((g) => {
    const pts = [{ x: g.x, y: g.y }];
    let [x, y] = [g.x, g.y];
    for (let i = 0; i < 60 && !(x === home[0] && y === home[1]); i++) {
      const n = nextTile(field, blocked, x, y);
      if (!n) break;
      [x, y] = n;
      pts.push({ x, y });
    }
    return pts;
  });
}

/** What they've made for tomorrow: the lawn as it'll be, and a way back onto it. */
function Mine(p: { d: Design; edit: () => void; again: () => void }) {
  const night = tomorrow();
  const home = homeOf(night);
  const c = { ...emptyContraption(), house: { x: home[0], y: home[1] } };
  const at = (x: number, y: number) => ({ left: `${(x / GRID) * 100}%`, top: `${(y / GRID) * 100}%`, width: `${100 / GRID}%`, height: `${100 / GRID}%` });
  const day = designedNight(dayForNight(night), { by: '', design: p.d });
  const paths = pathsOf(day, home, p.d.gates);
  return (
    <div class="mk-mine">
      <small>TOMORROW</small>
      <h2>{p.d.name}</h2>
      <div class="mk-lawn big">
        <LawnPic day={day} c={c} />
        <svg class="mk-paths" viewBox={`0 0 ${GRID} ${GRID}`} aria-hidden="true">
          {paths.map((line, i) => {
            // (stopping at the house's edge: the house stays on top)
            const pts = line.map((t) => ({ x: t.x + 0.5, y: t.y + 0.5 }));
            const end = pts[pts.length - 1];
            const before = pts[pts.length - 2];
            if (end && before && line[line.length - 1]?.x === home[0] && line[line.length - 1]?.y === home[1]) pts[pts.length - 1] = { x: (end.x + before.x) / 2, y: (end.y + before.y) / 2 };
            return <polyline key={i} points={pts.map((t) => `${t.x},${t.y}`).join(' ')} />;
          })}
        </svg>
        {p.d.gates.map((g, i) => {
          // (facing the way it'll walk)
          const line = paths[i] ?? [];
          const to = line[Math.min(3, line.length - 1)];
          const turn = to && (to.x !== g.x || to.y !== g.y) ? Math.atan2(to.y - g.y, to.x - g.x) : Math.atan2(GRID / 2 - g.y, GRID / 2 - g.x);
          return (
            <span key={`${g.x},${g.y}`} class="mk-gate" style={at(g.x, g.y)}>
              <img src={icon(g.type)} alt="" style={{ transform: `rotate(${turn}rad)` }} />
            </span>
          );
        })}
      </div>
      <div class="mk-btns">
        <button class="big-btn ghost" onClick={p.again}>
          New place
        </button>
        <button class="big-btn mk-go" onClick={p.edit}>
          Edit
        </button>
      </div>
    </div>
  );
}

function Handoff(p: { go: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const f = fxOn(host);
    const t = setTimeout(() => {
      const crown = host.querySelector('.mk-crown');
      if (crown) pop(crown, [{ opacity: 0, transform: 'translateY(-120px) scale(2)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.5,0,.8,.4)' });
      setTimeout(() => { shake(host.closest<HTMLElement>('.mk-card') ?? host, 12, 500); sfx.play('crushDrop'); f.sparks(host.clientWidth / 2, 40, 30); f.confetti(70); }, 400);
    }, 150);
    return () => { clearTimeout(t); f.stop(); };
  }, []);
  return (
    <div class="mk-hand" ref={ref}>
      <span class="mk-crown" aria-hidden="true"><IconCrown /></span>
      <small>TOP SCORE TONIGHT</small>
      <h2>Make tomorrow's raid</h2>
      <p>Still #1 at midnight? Everyone plays it.</p>
      <button class="big-btn" onClick={p.go}>
        Build it
      </button>
    </div>
  );
}

function Published(p: { name: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const f = fxOn(host);
    let on = true;
    void (async () => {
      const q = (s: string) => host.querySelector(s) as HTMLElement;
      pop(q('.mk-check'), [{ opacity: 0, transform: 'scale(0) rotate(-40deg)' }, { opacity: 1, transform: 'scale(1.15)', offset: 0.7 }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.9,.3,1.3)' });
      await wait(260);
      if (!on) return;
      pop(q('.mk-saved'), [{ opacity: 0, transform: 'scale(2.4)', filter: 'blur(6px)' }, { opacity: 1, transform: 'scale(.95)', filter: 'blur(0)', offset: 0.8 }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.5,0,.8,.4)' });
      await wait(300);
      shake(host.closest<HTMLElement>('.mk-card') ?? host, 12, 500);
      sfx.play('firework');
      f.confetti(90);
      f.sparks(host.clientWidth / 2, host.clientHeight / 3, 40);
    })();
    return () => { on = false; f.stop(); };
  }, []);
  return (
    <div class="mk-done" ref={ref}>
      <span class="mk-check" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      </span>
      <b class="mk-saved">SAVED</b>
      <h2>{p.name}</h2>
      <p>Tomorrow, if your score holds</p>
    </div>
  );
}

function Meter(p: { h: number }) {
  const ok = p.h < FAIR;
  return (
    <div class="mk-meter">
      <span>Fair?</span>
      <div class="m">
        <b style={{ left: `${p.h}%` }} />
      </div>
      <span class={`chip ${ok ? 'ok' : 'no'}`}>{ok ? 'Beatable' : 'Too hard'}</span>
    </div>
  );
}

export function MapStep(p: { d: Design; pick: (i: number) => void }) {
  const list = useRef<HTMLDivElement>(null);
  // (more below, till they've scrolled to the end)
  const [more, setMore] = useState(true);
  const look = () => { const el = list.current; if (el) setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 4); };
  useEffect(() => { list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); look(); }, []);
  const night = tomorrow();
  const home = homeOf(night);
  const c = { ...emptyContraption(), house: { x: home[0], y: home[1] } };
  return (
    <div class={`mk-more${more ? ' on' : ''}`}>
    <div class="mk-maps places" ref={list} onScroll={look}>
      {SCENES.map((place, i) => (
        <button key={place} class={place === (p.d.place ?? 'meadow') ? 'on' : ''} onClick={() => p.pick(i)}>
          <div class="mk-lawn">
            <LawnPic day={designedNight(dayForNight(night), { by: '', design: { ...p.d, place, map: i % MAPS.length, blocks: [], machine: null, gates: [] } })} c={c} />
          </div>
          <b>{PLACE_NAME[place]}</b>
        </button>
      ))}
    </div>
    </div>
  );
}

/** While tomorrow's on the lawn: what a tap puts down, the traps, the meter, and Save. (An open challenge's lawn is the same, with its own kinds and a Next.) */
export function MakerHud() {
  const d = useObs(session.making);
  const tool = useObs(session.makerTool);
  const draft = useObs(session.draft);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState(false);
  if (!d) return null;
  const home = session.homeNow();
  // (the bars slide away, then it's back to tonight)
  const leave = (name: string | null) => {
    if (out) return;
    setOut(true);
    window.setTimeout(() => session.actions.endMaking(name), 260);
  };
  // (a challenge: the kinds they chose, each needing a way in)
  const kinds = draft ? DESIGN_KINDS.filter((k) => (draft.zombies[k] ?? 0) > 0) : DESIGN_KINDS;
  const missing = draft ? kinds.find((k) => !d.gates.some((g) => g.type === k)) : undefined;
  const ok = draft ? !missing : !!checkDesign(d, home);
  const machine = tool.startsWith('machine:') ? tool.slice(8) : (d.machine?.type ?? (DESIGN_MACHINES[0] as string));
  const choose = (t: string) => {
    // (the machine again: the next kind of machine)
    const next = t.startsWith('machine:') && tool.startsWith('machine:') ? `machine:${DESIGN_MACHINES[(DESIGN_MACHINES.indexOf(machine) + 1) % DESIGN_MACHINES.length]}` : t;
    session.makerTool.set(next);
    sfx.play('pick');
  };
  const save = async () => {
    if (draft) {
      if (missing) {
        session.makerTool.set(`gate:${missing}`);
        return toast(`A way in for ${label(missing)}`);
      }
      session.draft.set({ ...draft, design: { ...d, kinds: [...kinds] }, step: 'name' });
      return leave(null);
    }
    const checked = checkDesign(d, home);
    if (!checked || busy) return toast(d.gates.length ? 'Too hard to beat' : 'Add a way in');
    setBusy(true);
    const m = await session.api.make(checked);
    setBusy(false);
    if (!m) return toast("That didn't save. Try again");
    session.make.set(m);
    leave(checked.name);
  };
  return (
    <>
      <div class={`mk-top${out ? ' out' : ''}`}>
        <button class="watch-x" aria-label="Leave" onClick={() => { if (draft) session.draft.set(null); leave(null); }}>
          <IconClose />
        </button>
        <div class="mk-name">
          <small>{draft ? 'CHALLENGE' : 'TOMORROW'}</small>
          <b>{d.name}</b>
        </div>
        {!draft && <Meter h={hardness(d)} />}
      </div>
      <div class={`mk-bottom${out ? ' out' : ''}`}>
        <p class="mk-hint">{tool.startsWith('gate:') ? 'Tap an edge tile' : 'Tap the lawn'}</p>
        <div class="mk-tools" role="toolbar" aria-label="Put down">
          {kinds.map((k) => {
            const n = d.gates.filter((g) => g.type === k).length;
            return (
              <button key={k} class={`${tool === `gate:${k}` ? 'on' : ''}${draft && !n ? ' need' : ''}`} title={label(k)} aria-pressed={tool === `gate:${k}`} onClick={() => choose(`gate:${k}`)}>
                <img src={icon(k)} alt={label(k)} />
                {n > 0 && <small>{n}</small>}
              </button>
            );
          })}
          <i class="mk-sep" aria-hidden="true" />
          {(['rock', 'tree'] as const).map((t) => (
            <button key={t} class={tool === t ? 'on' : ''} title={t === 'rock' ? 'Rock' : 'Tree'} aria-pressed={tool === t} onClick={() => choose(t)}>
              <i class={`mk-${t}`} />
            </button>
          ))}
          <button class={tool.startsWith('machine:') ? 'on' : ''} title="Broken machine" aria-pressed={tool.startsWith('machine:')} onClick={() => choose(`machine:${machine}`)}>
            <img src={icon(machine)} alt="Broken machine" class="broken" />
          </button>
        </div>
        <button class={`big-btn mk-save ${ok ? '' : 'off'}`} disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving...' : draft ? 'Next' : 'Save'}
        </button>
      </div>
    </>
  );
}
