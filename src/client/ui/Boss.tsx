// The week's boss: the field everyone builds together (a part each, for every night they hold),
// its raid, and what it leaves for those who helped.

import type { RefObject } from 'preact';
import { leaveCard, outro } from './outro';
import { useEffect, useRef, useState } from 'preact/hooks';
import { foundAt, unlockedParts } from '@shared/unlocks';
import { BOSS_HOUSE, BOSS_PARTS, WEEK_NIGHTS, bossLevelLimit, bossSeenKey, bossBoostable, bossHp, bossOffers, bossSpot, boostWords } from '@shared/boss';
import { GRID } from '@shared/grid';
import { nightStartsAt } from '@shared/demo/days';
import { hasPartDef, partDef } from '@shared/sim';
import type { Boss, BossTile } from '@shared/types/api';
import { local } from '../core/api';
import { sfx } from '../core/audio';
import { useObs } from '../core/observable';
import { session, toast } from '../core/session';
import { IconClose, IconPlay, icon } from './icons';

const art = (type: string) => icon(type === 'wall' ? 'wall_stone_ew_a' : type);
const label = (type: string) => (type === 'wall' ? 'Wall' : type === 'saw_blade' ? 'Saw' : type === 'spike_floor' ? 'Spikes' : type === 'flame_vent' ? 'Flame' : type === 'tesla_coil' ? 'Tesla' : hasPartDef(type) ? partDef(type).label : type);

const pics = new Map<string, HTMLImageElement>();
function pic(src: string): HTMLImageElement {
  let im = pics.get(src);
  if (!im) {
    im = new Image();
    im.src = src;
    pics.set(src, im);
  }
  return im;
}

/** Asks how the week's build is coming on. */
export async function loadBoss(): Promise<Boss | null> {
  const b = await session.api.boss();
  if (!b?.ok) return null;
  const current = session.boss.value;
  if (current && (b.week < current.week || b.night < current.night)) return current;
  session.boss.set(b);
  return b;
}

export const watchedBossKey = (week: number) => 'boss-watched:' + (session.init?.userName?.toLowerCase() ?? 'guest') + ':' + week;

/** (on the device, at once; and on the server, which holds across devices and a webview that forgets) */
export const hasWatchedBoss = (week: number): boolean => {
  const b = session.boss.value;
  return !!local.load(watchedBossKey(week)) || (!!b?.watched && b.raid?.week === week);
};

/**
 * Sends the player to the boss's raid, but not mid-way through anything of theirs: it waits until the win's big show, the chests,
 * the streak and the other cards are done (each is checked live), then warns them (the card fades in and out), then goes.
 * `stop` says it's no longer needed. Returns a cancel.
 */
export function sendToBoss(name: string, go: () => void | Promise<void>, stop: () => boolean = () => false): () => void {
  const stillGoing = () =>
    !!document.querySelector('.crate-wrap, .bf:not(.held-in) .held, .bb-wrap, .mk-card, .boss-done') ||
    [session.streakUp, session.bossDone, session.adminOpen, session.yard, session.boardOpen, session.partsOpen, session.sharing, session.watchList, session.makerOpen, session.bestUp, session.showUp, session.audioGate, session.veil].some((o) => !!o.value) ||
    (!!session.me.value && !session.me.value.lost && foundAt(session.me.value) > session.me.value.seen);
  let timer = 0;
  const check = () => {
    if (stop()) return;
    if (stillGoing()) {
      timer = window.setTimeout(check, 400);
      return;
    }
    session.bossWarn.set(name);
    sfx.play('whoosh');
    timer = window.setTimeout(() => {
      leaveCard('.boss-warn', () => {
        session.bossWarn.set(null);
        if (!stop()) void go();
      });
    }, 2400);
  };
  timer = window.setTimeout(check, 350);
  return () => {
    window.clearTimeout(timer);
    if (session.bossWarn.value) session.bossWarn.set(null);
  };
}

export function BossAutoRaid() {
  const phase = useObs(session.phase);
  const result = useObs(session.result);
  const me = useObs(session.me);
  const field = useObs(session.boss);
  const queued = useObs(session.bossQueued);
  const saving = useObs(session.savingRaid);
  const practice = useObs(session.practice);
  const bossOpen = useObs(session.bossOpen);
  const busy = [
    useObs(session.streakUp), useObs(session.bossDone),
    useObs(session.adminOpen), useObs(session.yard),
    useObs(session.boardOpen), useObs(session.partsOpen), useObs(session.sharing), useObs(session.watchList),
  ].some(Boolean);
  const ownResult = phase === 'result' && !!result?.run &&
    !practice && !session.trial && !session.watching.value;
  const watchingClock = ownResult || bossOpen;
  useEffect(() => {
    if (!watchingClock) return;
    const refresh = () => { void loadBoss().catch(() => {}); };
    if (!session.bossOpen.value) refresh();
    const timer = window.setInterval(refresh, 15_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [watchingClock]);
  const live = !!field && field.raidNight === field.night;
  const deadline = field && !live ? nightStartsAt(field.raidNight) : null;
  useEffect(() => {
    if (!watchingClock || deadline === null) return;
    const timer = window.setTimeout(() => { void loadBoss().catch(() => {}); }, Math.max(0, deadline - Date.now()));
    return () => window.clearTimeout(timer);
  }, [watchingClock, deadline]);
  const raid = field?.raid;
  const rewardsDue = me && !me.lost && result?.outcome === 'won' && foundAt(me) > me.seen;
  useEffect(() => {
    if (!ownResult || queued || saving || busy || (bossOpen && !live) || !raid || rewardsDue) return;
    if (hasWatchedBoss(raid.week)) return;
    return sendToBoss(raid.name, () => { if (!hasWatchedBoss(raid.week)) session.actions.watchBoss(raid); }, () => hasWatchedBoss(raid.week));
  }, [ownResult, queued, saving, busy, bossOpen, live, raid?.week, rewardsDue, result]);
  return null;
}

/** Whether there's something for the player to do about it: a part to add, or a raid to see. */
export function bossWaits(): boolean {
  const b = session.boss.value;
  if (!b) return false;
  // (a raid they've watched has nothing left on this card to do: its prize is claimed when it ends)
  if (b.raid && b.raid.mine > 0 && !b.raid.claimed && !hasWatchedBoss(b.raid.week)) return true;
  return !(b.night === b.raidNight) && !b.given && !!session.me.value?.won;
}

function Field(p: { parts: readonly BossTile[]; offer: string | null; at: { x: number; y: number } | null; onTap(t: { x: number; y: number }): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const now = useRef(p);
  now.current = p;
  const hover = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    const g = el?.getContext('2d');
    if (!el || !g) return;
    let raf = 0;
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      const { parts, offer, at } = now.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = el.clientWidth;
      if (!w) return;
      if (el.width !== Math.round(w * dpr)) el.width = el.height = Math.round(w * dpr);
      const T = w / GRID;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (let y = 0; y < GRID; y++)
        for (let x = 0; x < GRID; x++) {
          g.fillStyle = (x + y) % 2 ? '#64963e' : '#6ea045';
          g.fillRect(x * T, y * T, T + 0.6, T + 0.6);
        }
      // (the edge's for them to come in by)
      g.strokeStyle = 'rgba(0,0,0,0.16)';
      g.lineWidth = T;
      g.strokeRect(T / 2, T / 2, w - T, w - T);
      const put = (src: string, x: number, y: number, s = 1.12, a = 1) => {
        const im = pic(src);
        if (!im.complete || !im.naturalWidth) return;
        g.globalAlpha = a;
        g.drawImage(im, (x + 0.5 - s / 2) * T, (y + 0.5 - s / 2) * T, T * s, T * s);
        g.globalAlpha = 1;
      };
      const beat = 0.5 + 0.5 * Math.sin(t / 260);
      for (const q of parts) {
        if (at && q.x === at.x && q.y === at.y) {
          g.fillStyle = `rgba(255,211,77,${0.25 + 0.25 * beat})`;
          g.fillRect(q.x * T, q.y * T, T, T);
        }
        put(art(q.type), q.x, q.y, q.type === 'wall' ? 1 : 1.12);
        if (q.n > 1) {
          g.fillStyle = '#0d1116';
          g.beginPath();
          g.arc((q.x + 0.86) * T, (q.y + 0.86) * T, T * 0.3, 0, 7);
          g.fill();
          g.fillStyle = '#ffd34d';
          g.font = `900 ${T * 0.42}px system-ui, sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(String(Math.min(99, q.n)), (q.x + 0.86) * T, (q.y + 0.88) * T);
        }
      }
      put(icon('home'), BOSS_HOUSE.x, BOSS_HOUSE.y, 1); // (one tile, like any part: no bigger, or it hides its neighbours)
      // (the part you hold, ghosted on the tile under the pointer, as when building)
      const h = hover.current;
      if (offer && h && !(at && at.x === h.x && at.y === h.y)) {
        const ok = !parts.some((q) => q.x === h.x && q.y === h.y) && bossSpot(parts, h.x, h.y, offer);
        g.fillStyle = ok ? 'rgba(255,255,255,0.22)' : 'rgba(255,90,70,0.3)';
        g.fillRect(h.x * T, h.y * T, T, T);
        if (ok) put(art(offer), h.x, h.y, 1.12, 0.55);
        g.strokeStyle = ok ? '#fff' : '#ff6a5a';
        g.lineWidth = 2;
        g.strokeRect(h.x * T, h.y * T, T, T);
      }
      if (at) {
        const taken = parts.some((q) => q.x === at.x && q.y === at.y);
        if (offer && !taken && bossSpot(parts, at.x, at.y, offer)) put(art(offer), at.x, at.y, 1.2, 0.65 + 0.35 * beat);
        g.strokeStyle = taken ? '#ffd34d' : offer && !bossSpot(parts, at.x, at.y, offer) ? '#ff6a5a' : '#fff';
        g.lineWidth = 2.5;
        g.strokeRect(at.x * T - 1, at.y * T - 1, T + 2, T + 2);
      }
    };
    raf = requestAnimationFrame(draw);
    // (always a true square: the biggest that fits what's left of the screen, again on every resize)
    const card = el.closest<HTMLElement>('.card.boss');
    const body = el.parentElement;
    const fit = () => {
      const wrap = card?.parentElement;
      if (!card || !wrap || !body) return;
      const ws = getComputedStyle(wrap);
      const room = wrap.clientHeight - parseFloat(ws.paddingTop) - parseFloat(ws.paddingBottom);
      const row = getComputedStyle(body).flexDirection === 'row';
      const tall = room - (card.offsetHeight - (row ? body.offsetHeight : el.offsetHeight));
      const wide = row ? body.clientWidth * 0.5 : body.clientWidth;
      const s = Math.max(120, Math.floor(Math.min(wide, row ? room - (card.offsetHeight - body.offsetHeight) : tall)));
      for (const [k, v] of [['width', `${s}px`], ['height', `${s}px`], ['max-width', '100%'], ['flex', 'none'], ['align-self', 'center']])
        el.style.setProperty(k as string, v as string, 'important');
    };
    // (twice: the first pass may start from a field the card had squeezed)
    const fitAll = () => (fit(), fit());
    fitAll();
    const ro = new ResizeObserver(fitAll);
    if (card?.parentElement) ro.observe(card.parentElement);
    window.addEventListener('resize', fitAll);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', fitAll);
    };
  }, []);
  const tileAt = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const side = Math.min(r.width, r.height);
    const x = Math.floor(((e.clientX - r.left - (r.width - side) / 2) / side) * GRID);
    const y = Math.floor(((e.clientY - r.top - (r.height - side) / 2) / side) * GRID);
    return x >= 0 && y >= 0 && x < GRID && y < GRID ? { x, y } : null;
  };
  const tap = (e: PointerEvent) => {
    // (the square's drawn to fit the box, centred: object-fit contain)
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const side = Math.min(r.width, r.height);
    const x = Math.floor(((e.clientX - r.left - (r.width - side) / 2) / side) * GRID);
    const y = Math.floor(((e.clientY - r.top - (r.height - side) / 2) / side) * GRID);
    if (x >= 0 && y >= 0 && x < GRID && y < GRID) p.onTap({ x, y });
  };
  return <canvas class="boss-field" ref={ref} onPointerDown={tap} onPointerMove={(e) => (hover.current = tileAt(e))} onPointerLeave={() => (hover.current = null)} aria-label="The field everyone's building" />;
}

/** The reveal stops once the health bar has filled (s). */
const INTRO = 3.85;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const overshoot = (x: number) => 1 + 2.9 * (x - 1) ** 3 + 1.9 * (x - 1) ** 2;
/** When it puts a foot down (s). */
const STEPS = [0.3, 0.95, 1.6] as const;

/**
 * The first time the week's boss is opened: it stomps onto the field in three heavy steps, each
 * shaking the card, then a banner says it's a boss raid, with how much it'll take to bring down.
 */
function BossIntro(p: { name: string; when: string; hp: number; continueButton: RefObject<HTMLButtonElement | null>; shake(x: number, y: number): void; onDone(): void }) {
  const [ready, setReady] = useState(false);
  // (tapped: it fades off the card, then the card's own contents show)
  const [out, setOut] = useState(false);
  const go = () => {
    if (out) return;
    setOut(true);
    setTimeout(p.onDone, 380);
  };
  const boss = useRef<HTMLImageElement>(null);
  const rings = useRef<(HTMLElement | null)[]>([]);
  const banner = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLElement>(null);
  useEffect(() => {
    const t0 = performance.now();
    const fired = new Set<number>();
    let raf = 0;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frame = (now: number) => {
      const t = reduced ? INTRO : Math.min(INTRO, (now - t0) / 1000);
      let y = -0.3;
      let s = 0.7;
      let lift = 0;
      let sx = 0;
      let sy = 0;
      STEPS.forEach((at, i) => {
        const f = easeOut(span(t, at, at + 0.45));
        y += f * 0.17;
        s += f * 0.22;
        const u = span(t, at, at + 0.45);
        if (u > 0 && u < 1) lift += Math.sin(u * Math.PI) * 14;
        const q = span(t, at + 0.45, at + 0.75);
        if (q > 0 && q < 1) {
          const a = (6 + i * 3) * (1 - q);
          sx += Math.sin(t * 93) * a;
          sy += Math.cos(t * 71) * a;
        }
        if (!reduced && q > 0 && !fired.has(i)) {
          fired.add(i);
          sfx.play('crushDrop', { pitch: 0.7 - i * 0.06 });
        }
        const r = rings.current[i];
        const k = span(t, at + 0.42, at + 0.9);
        if (r) {
          r.style.opacity = k > 0 && k < 1 ? String(1 - k) : '0';
          r.style.transform = `translate(-50%, -50%) scale(${0.5 + k * 1.2})`;
        }
      });
      if (!reduced && t > 2.15 && !fired.has(9)) {
        fired.add(9);
        sfx.play('whoosh');
      }
      p.shake(sx, sy);
      if (boss.current) {
        boss.current.style.transform = `translate(-50%, calc(${y * 100}cqh - ${lift}px)) scale(${s}) rotate(90deg)`;
      }
      if (banner.current) banner.current.style.transform = `translateX(${-110 + 110 * overshoot(span(t, 2.15, 2.5))}%)`;
      if (words.current) words.current.style.opacity = String(span(t, 2.45, 2.7));
      if (fill.current) fill.current.style.width = `${100 * easeOut(span(t, 2.7, 3.6))}%`;
      if (t < INTRO) raf = requestAnimationFrame(frame);
      else setReady(true);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  useEffect(() => {
    if (ready) p.continueButton.current?.focus({ preventScroll: true });
  }, [ready]);
  return (
    <div class={`boss-intro ${out ? 'out' : ''}`}>
      {STEPS.map((_, i) => (
        <i key={i} class="bi-ring" ref={(el) => {
          rings.current[i] = el;
        }} style={{ top: `${30 + i * 13}%` }} />
      ))}
      <img class="bi-boss" ref={boss} src={icon('colossus')} alt="" />
      <div class="bi-banner" ref={banner}>
        BOSS RAID
      </div>
      <div class="bi-words" ref={words}>
        <b>
          {p.name}, {p.when.toLowerCase()}
        </b>
        <span class="bi-hp">
          <i ref={fill} />
        </span>
        <small>{p.hp.toLocaleString('en-US')} HP</small>
      </div>
      {ready && <small class="bi-hint">Tap anywhere to continue</small>}
      {ready && <button class="bi-continue" type="button" ref={p.continueButton} aria-label="Continue" onClick={go} />}
    </div>
  );
}

/** The same field and part levels the community sees, editable one tile at a time. */
export function BossFieldEditor() {
  const field = useObs(session.boss);
  const [at, setAt] = useState({ x: 1, y: 1 });
  const [type, setType] = useState('saw_blade');
  const [n, setN] = useState(1);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    let active = true;
    void loadBoss().then(loaded => {
      if (!active) return;
      if (!loaded) return setStatus('Could not load the boss.');
      const part = loaded.parts.find(p => p.x === 1 && p.y === 1);
      if (part) { setType(part.type); setN(Math.min(part.n, bossLevelLimit(part.type))); }
    }).catch(() => { if (active) setStatus('Could not load the boss.'); });
    return () => { active = false; };
  }, []);
  const current = field?.parts.find(p => p.x === at.x && p.y === at.y);
  const choose = (tile: { x: number; y: number }) => {
    const part = field?.parts.find(p => p.x === tile.x && p.y === tile.y);
    setAt(tile);
    setType(part?.type ?? 'saw_blade');
    setN(Math.min(part?.n ?? 1, bossLevelLimit(part?.type ?? 'saw_blade')));
    setStatus('');
  };
  const save = async (remove: boolean) => {
    if (!field || busy || !bossSpot([], at.x, at.y, type)) return;
    setBusy(true);
    try {
      const result = await session.api.editBoss({ week: field.week, ...at,
        before: current ? { type: current.type, n: current.n } : null, part: remove ? null : { type, n } });
      if (!result.ok || !result.boss) {
        await loadBoss();
        throw new Error(result.reason ?? 'Could not save the tile.');
      }
      session.boss.set(result.boss);
      setStatus(remove ? 'Part removed.' : 'Tile saved.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not save the tile.');
    } finally { setBusy(false); }
  };
  return <fieldset disabled={busy}><legend>Weekly boss build</legend>
    {field && <>
      <Field parts={field.parts} at={at} offer={null} onTap={tile => { if (!busy) choose(tile); }} />
      <div class="admin-grid">
        <label>Column<input type="number" min="1" max={GRID - 2} value={at.x} onInput={e => choose({ ...at, x: e.currentTarget.valueAsNumber })} /></label>
        <label>Row<input type="number" min="1" max={GRID - 2} value={at.y} onInput={e => choose({ ...at, y: e.currentTarget.valueAsNumber })} /></label>
        <label>Part<select value={type} onChange={e => {
          const next = e.currentTarget.value;
          setType(next);
          setN(Math.min(n, bossLevelLimit(next)));
        }}>{BOSS_PARTS.map(type => <option key={type} value={type}>{label(type)}</option>)}</select></label>
        <label>Level<input type="number" min="1" max={bossLevelLimit(type)} value={n} onInput={e => setN(e.currentTarget.valueAsNumber)} /></label>
        <button disabled={!bossSpot([], at.x, at.y, type) || !Number.isInteger(n) || n < 1 || n > bossLevelLimit(type)} onClick={() => void save(false)}>{current ? 'Save tile' : 'Place part'}</button>
        <button disabled={!current} onClick={() => void save(true)}>Remove part</button>
      </div>
    </>}
    <small role="status">{status || (field ? 'Shared build' : 'Loading…')}</small>
  </fieldset>;
}

function bossCountdown(deadline: number, now: number): string {
  const minutes = Math.max(0, Math.ceil((deadline - now) / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  return `${days}d ${hours}h ${minutes % 60}m`;
}

/** The big build. */
export function BossBuild() {
  const b = useObs(session.boss);
  const me = useObs(session.me);
  const [offer, setOffer] = useState<string | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const introContinue = useRef<HTMLButtonElement>(null);
  // (the first time it's opened in a week, it comes in)
  const [intro, setIntro] = useState<boolean | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!loaded) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [loaded]);
  const close = () => outro(() => session.bossOpen.set(false));
  useEffect(() => {
    let active = true;
    void loadBoss().then(got => {
      if (!active) return;
      if (got) setLoaded(true);
      else { toast('Could not load the boss.'); close(); }
    }).catch(() => { if (active) { toast('Could not load the boss.'); close(); } });
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') close();
      if (introContinue.current && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        introContinue.current.click();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => { active = false; window.removeEventListener('keydown', onKey, true); };
  }, []);
  useEffect(() => {
    if (!b || !loaded || intro !== null) return;
    const key = bossSeenKey(b.week);
    const seen = b.seen ?? (local.load<boolean>(key) === true);
    setIntro(!seen && !(b.night === b.raidNight));
    local.save(key, true);
    if (b.seen !== true && session.init?.userName)
      void session.api.markBossSeen(b.week).catch(() => {});
  }, [b, loaded, intro]);
  if (!b || !loaded) return null;
  const come = (b.night === b.raidNight);
  // (on the night, it's the raid that's shown)
  const parts = come && b.raid ? b.raid.parts : b.parts;
  const can = !come && !b.given && !!me?.won;
  const offers = bossOffers(me?.level ?? 0, b.night, me ? unlockedParts(me) : undefined);
  const type = can ? (offer ?? (offers[0] as string)) : null;
  const there = at ? parts.find((q) => q.x === at.x && q.y === at.y) : undefined;
  const boosting = can && !!there;
  const fits = !!at && !!type && (there ? bossBoostable(there) && bossSpot(parts, at.x, at.y, there.type) : bossSpot(parts, at.x, at.y, type));
  const when = come ? "It's here" : `In ${bossCountdown(nightStartsAt(b.raidNight), now)}`;
  const total = parts.reduce((n, q) => n + q.n, 0);
  const put = async () => {
    if (!at || !type || busy) return;
    setBusy(true);
    const r = await session.api.giveBoss(at.x, at.y, there ? there.type : type);
    setBusy(false);
    if (!r.ok || !r.boss) return toast(r.reason ?? "That didn't go in. Try again in a moment");
    sfx.play('powerOn');
    session.boss.set(r.boss);
    setAt(null);
    // (done: the card goes, with its exit, once the tile has landed)
    setTimeout(close, 650);
  };
  const tell = there
    ? `${label(there.type)}${there.n > 1 ? ` level ${Math.min(12, there.n)}` : ''}, by u/${there.by}${there.n > 1 ? ' and others' : ''}`
    : at && type
      ? fits
        ? 'Looks good there'
        : 'Not there'
      : can
        ? 'Tap an empty tile to add a part, or a part to boost it'
        : `${total} ${total === 1 ? 'part' : 'parts'} from ${b.players} ${b.players === 1 ? 'player' : 'players'}`;
  return (
    <div class="modal-wrap watch-wrap" onClick={e => {
      if (e.target !== e.currentTarget) return;
      if (intro) introContinue.current?.click();
      else close();
    }}>
      <div class="card boss" role="dialog" aria-label="The big build" ref={card}>
        <div class="boss-head">
          <img src={icon('colossus')} alt="" />
          <div>
            <h1>{b.name}</h1>
            <span>{when}</span>
            {come && <span class="boss-next">Next boss in {bossCountdown(nightStartsAt(b.raidNight + WEEK_NIGHTS), now)}</span>}
          </div>
          <button class="watch-x" aria-label="Close" onClick={close}>
            <IconClose />
          </button>
        </div>
        {intro && (
          <BossIntro
            name={b.name}
            when={when}
            hp={bossHp(b.parts)}
            continueButton={introContinue}
            shake={(x, y) => card.current && (card.current.style.transform = x || y ? `translate(${x}px, ${y}px)` : '')}
            onDone={() => setIntro(false)}
          />
        )}
        <div class="boss-body">
          <Field
            parts={parts}
            offer={type}
            at={at}
            onTap={(t) => {
              setAt(t);
              sfx.play('pick', { vol: 0.5 });
            }}
          />
          <div class="boss-side">
            <p class="boss-tell" role="status">
              {tell}
            </p>
            {boosting && there ? (
              <>
                <div class="boss-boost">
                  <img src={art(there.type)} alt="" />
                  <div>
                    <b>Boost the {label(there.type).toLowerCase()}</b>
                    <span>{boostWords(there)}</span>
                  </div>
                  <em aria-label={`Level ${Math.min(12, there.n)}`}>
                    {Math.min(12, there.n)}
                    <i>{bossBoostable(there) ? `→ ${Math.min(12, there.n + 1)}` : ''}</i>
                  </em>
                </div>
                <button class="big-btn" disabled={!fits || busy} onClick={() => void put()}>
                  Boost it
                </button>
              </>
            ) : can ? (
              <>
                <div class="boss-offers" role="group" aria-label="What to add">
                  {offers.map((o) => (
                    <button key={o} class={o === type ? 'on' : ''} aria-pressed={o === type} onClick={() => setOffer(o)}>
                      <img src={art(o)} alt="" />
                      <span>{label(o)}</span>
                    </button>
                  ))}
                </div>
                <button class="big-btn" disabled={!fits || busy} onClick={() => void put()}>
                  Add it to the build
                </button>
              </>
            ) : come && b.raid ? (
              // (already watched: nothing more to offer)
              hasWatchedBoss(b.raid.week) ? null : (
                <button class="big-btn" onClick={() => b.raid && session.actions.watchBoss(b.raid)}>
                  <IconPlay /> Watch the raid
                </button>
              )
            ) : (
              <p class="boss-note">{b.given ? 'Part added.' : 'Win tonight to add a part.'}</p>
            )}
            {!come && b.raid && b.raid.mine > 0 && !b.raid.claimed && (
              <button class="boss-last" onClick={() => b.raid && session.actions.watchBoss(b.raid)}>
                <IconPlay /> Watch the last raid
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** It's fallen (or it hasn't), seen by someone who was there. */
export function BossDone() {
  const r = useObs(session.bossDone);
  const phase = useObs(session.phase);
  const [on, setOn] = useState(false);
  const best = useObs(session.bestUp);
  const show = useObs(session.showUp);
  const due = !best && !show && !!r && (phase === 'result' || phase === 'briefing');
  useEffect(() => {
    if (!due) return setOn(false);
    const t = setTimeout(() => {
      setOn(true);
      sfx.play(r?.outcome === 'won' ? 'win' : 'lose');
    }, 500);
    return () => clearTimeout(t);
  }, [due]);
  if (!on || !r) return null;
  const won = r.outcome === 'won';
  const gets = won && r.mine > 0 && !r.claimed;
  const done = () => leaveCard('.boss-done', () => session.bossDone.set(null));
  const use = async () => {
    try {
      await session.api.claimBoss(r.test === 'reward' ? r.week : undefined);
      await loadBoss();
      done();
      session.yard.set('');
    } catch {
      toast('Boss reward unavailable.');
    }
  };
  return (
    <div class="boss-done" role="dialog" aria-label={won ? `${r.name} fell` : `${r.name} got through`}>
      <div class={`boss-prize ${won ? 'won' : ''}`} aria-hidden="true">
        <img class={won ? 'skin-boss' : ''} src={icon(won ? 'home' : 'colossus')} alt="" />
      </div>
      <h1>{won ? `${r.name} fell` : `${r.name} got through`}</h1>
      <p>{r.mine > 0 ? `You put in ${r.mine} ${r.mine === 1 ? 'part' : 'parts'}, of ${r.parts.reduce((n, q) => n + q.n, 0)}.` : `${r.players} players built for it.`}</p>
      {gets ? (
        <>
          <div class="boss-gets">
            <b>{r.name.replace(/^The /, '')} house</b>
            <span>For your yard</span>
          </div>
          <button class="big-btn" onClick={() => void use()}>
            Use it
          </button>
          <button class="retry-link" onClick={done}>
            Not now
          </button>
        </>
      ) : (
        <>
          {!won && <p class="boss-soft">The next build is open.</p>}
          <button class="big-btn" onClick={done}>
            Go on
          </button>
        </>
      )}
    </div>
  );
}
