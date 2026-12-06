// The big end of a night of the player's own. Won: HELD OUT slams in a letter at a time, each with a
// shockwave, rays burst out, the stars thunk down, and their place lands in a blueprint ring (under
// 20 players tonight, it's against par instead). Lost: a heartbeat, the screen cracks, OVERRUN falls
// letter by letter, and the kill bar fills to just short.

import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { parSize } from '@shared/run';
import { session } from '../core/session';
import { sfx } from '../core/audio';
import { type Fx, countUp, fxOn, midOf, pop, shake, wait } from './fx';

/** Fewer players than this tonight, and a percentile isn't fair yet: par instead. */
const FEW = 20;

function Letters(p: { text: string; cls: string }) {
  return (
    <span class={`big-word ${p.cls}`} aria-label={p.text}>
      {[...p.text].map((ch, i) => (ch === ' ' ? <i key={i} class="gap" /> : <b key={i} aria-hidden="true">{ch}</b>))}
    </span>
  );
}

/** Runs `show` once, with particles over the nearest `.bf`; `instant`: it's been seen, so it's simply there, as it ends. */
function useShow(show: (host: HTMLElement, f: Fx, alive: () => boolean) => Promise<void>, instant = false) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current?.closest<HTMLElement>('.bf');
    if (!host) return;
    if (instant) {
      host.classList.add('instant', ref.current?.closest('.lost') ? 'overrun-in' : 'held-in');
      return;
    }
    const f = fxOn(host);
    let on = true;
    let skipped = false;
    session.showUp.set(true);
    const inClass = ref.current?.closest('.lost') ? 'overrun-in' : 'held-in';
    // (whatever happens to the show, the buttons come)
    const done = () => { host.classList.add(inClass); session.showUp.set(false); host.removeEventListener('pointerdown', skip, true); };
    // a tap skips to the end: everything moving jumps to where it stops
    const skip = (e: Event) => {
      if (skipped || host.classList.contains(inClass)) return;
      e.stopPropagation();
      skipped = true;
      for (const a of host.getAnimations({ subtree: true })) if (Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)) a.finish();
      host.classList.add('instant');
      host.querySelectorAll<HTMLElement>('[data-final]').forEach((el) => (el.textContent = el.dataset.final ?? ''));
      done();
    };
    host.addEventListener('pointerdown', skip, true);
    let t = 0;
    void (async () => {
      // (last night's best build goes first, when it's up)
      await wait(80);
      while (on && session.bestUp.value) await wait(120);
      if (!on) return;
      t = window.setTimeout(done, 6500);
      await show(host, f, () => on && !skipped);
    })().finally(() => on && !skipped && setTimeout(done, 600));
    return () => { on = false; clearTimeout(t); f.stop(); session.showUp.set(false); host.removeEventListener('pointerdown', skip, true); };
  }, []);
  return ref;
}

export function HeldOut(p: { stars: ComponentChildren; size: number; night: number; level: number; par?: number; instant?: boolean; ring?: boolean }) {
  const [place, setPlace] = useState<{ top: boolean; n: number } | null>(p.par !== undefined ? { top: false, n: p.par - p.size } : null);
  const [rank, setRank] = useState(0);
  // (where they came, when the board says)
  useEffect(() => {
    if (p.par !== undefined) return;
    let on = true;
    // (once the raid's saved, so the board has it)
    void (async () => { while (on && session.savingRaid.value) await wait(150); })().then(() => on ? session.api.board() : null).then((b) => {
      if (!on || !b) return;
      const mine = b.ok ? b.mine.tonight : null;
      // (-1: a win that isn't on the board, as after seeing the winning build)
      setRank(b.ok ? (mine?.rank ?? -1) : 0);
      if (mine && mine.of >= FEW) setPlace({ top: true, n: Math.max(1, Math.ceil((mine.rank / mine.of) * 100)) });
      else setPlace({ top: false, n: parSize(p.night, p.level) - p.size });
    }, () => on && setPlace({ top: false, n: parSize(p.night, p.level) - p.size }));
    return () => void (on = false);
  }, []);
  const ref = useShow(async (host, f, alive) => {
    let n = 0;
    for (const s of host.querySelectorAll('.held-title b')) {
      if (!alive()) return;
      pop(s, [{ opacity: 0, transform: 'translateY(-90px) scale(3)' }, { opacity: 1, transform: 'scale(.9)', offset: 0.8 }, { opacity: 1, transform: 'none' }], { duration: 230, easing: 'cubic-bezier(.5,0,.8,.4)' });
      await wait(200);
      const m = midOf(s, host);
      const ring = host.appendChild(Object.assign(document.createElement('div'), { className: 'big-ring green' }));
      ring.style.left = `${m.x}px`;
      ring.style.top = `${m.y}px`;
      ring.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(5)' }], { duration: 500, easing: 'ease-out' }).onfinish = () => ring.remove();
      f.burst(m.x, m.y, 18, ['#8fe89d', '#fff'], 5);
      shake(host, 7, 200);
      // (each letter a step up the scale)
      sfx.play('stamp', { pitch: [1, 1.122, 1.26, 1.335, 1.498, 1.682, 1.888, 2][n++ % 8] });
      await wait(40);
    }
    if (!alive()) return;
    pop(host.querySelector('.big-rays') as HTMLElement, [{ opacity: 0 }, { opacity: 1 }], { duration: 600 });
    shake(host, 14, 500);
    sfx.play('firework');
    for (const s of host.querySelectorAll('.held-stars .star-row i')) {
      await wait(260);
      if (!alive()) return;
      pop(s, [{ opacity: 0, transform: 'translateY(-200px) scale(2)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.5,0,.8,.4)' });
      await wait(280);
      const m = midOf(s, host);
      if (s.classList.contains('on')) f.burst(m.x, m.y, 40, ['#ffd34d', '#fff'], 6);
      shake(host, 6);
      // (an earned star chimes, higher each one; a grey one just lands)
      if (s.classList.contains('on')) sfx.play('starFill', { pitch: 1 + [...host.querySelectorAll('.held-stars .star-row i.on')].indexOf(s) * 0.12 });
      else sfx.play('punch');
    }
    await wait(300);
    if (!alive()) return;
    host.classList.add('held-in');
    for (let k = 0; k < 4; k++) setTimeout(() => alive() && f.firework(host.clientWidth * (0.15 + Math.random() * 0.7), host.clientHeight * (0.12 + Math.random() * 0.3), [['#ffd34d', '#ff8a7a'], ['#7fe6f0', '#fff'], ['#c7a6ff', '#8fe89d'], ['#ffd34d', '#fff']][k] as string[]), k * 350);
  }, p.instant);
  // the ring: it spins in, fills to their place, the number counts up, and it thumps
  const medal = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = medal.current;
    if (!el || !place) return;
    let on = true;
    void (async () => {
      while (on && !el.closest('.held-in')) await wait(100);
      if (!on) return;
      const v = el.querySelector('b') as HTMLElement;
      const fill = place.top ? 100 - place.n : Math.max(8, Math.min(100, 50 + place.n * 8));
      const last = place.top ? `${place.n}%` : place.n === 0 ? '=' : `${Math.abs(place.n)}`;
      if (p.instant || el.closest('.instant')) {
        el.style.opacity = '1';
        el.style.setProperty('--fill', `${fill}%`);
        v.textContent = last;
        return;
      }
      pop(el, [{ opacity: 0, transform: 'scale(.2) rotate(-90deg)' }, { opacity: 1, transform: 'none' }], { duration: 520 });
      el.animate([{ '--fill': '0%' }, { '--fill': `${fill}%` }] as unknown as Keyframe[], { duration: 1200, fill: 'forwards', easing: 'cubic-bezier(.2,.8,.3,1)' });
      if (place.top) await countUp(v, 100 - place.n, 1200, (x) => `${Math.max(place.n, Math.round(100 - x))}%`);
      else if (place.n) await countUp(v, Math.abs(place.n), 1200);
      v.textContent = last;
      if (!on) return;
      pop(el, [{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 380 });
      sfx.play('powerOn');
      const host = el.closest<HTMLElement>('.bf');
      if (host) shake(host, 8);
    })();
    return () => void (on = false);
  }, [place]);
  const top = place?.top;
  return (
    <div class="held" ref={ref}>
      <div class="big-rays" aria-hidden="true" />
      <h1 class="held-title">
        <Letters text="HELD" cls="green" />
        <Letters text="OUT!" cls="green" />
      </h1>
      <div class="held-stars">{p.stars}</div>
      {place && p.ring !== false && (
        <div class="held-ring" ref={medal}>
          <div>
            {/* (too few players for a fair place: pieces against the 3-star mark) */}
            <small>{top ? 'TOP' : place.n === 0 ? 'RIGHT ON' : 'PIECES'}</small>
            <b>{top ? '100%' : '0'}</b>
            <small>{top ? 'TONIGHT' : place.n > 0 ? 'TO SPARE' : place.n < 0 ? 'TOO MANY' : 'TARGET'}</small>
          </div>
        </div>
      )}
      {rank !== 0 && <p class={`held-first${rank === 1 ? '' : ' not-first'}`}>{rank > 0 ? `You're #${rank} tonight` : 'Not ranked tonight'}</p>}
    </div>
  );
}

/** How near a loss came: killed of all. */
export function Overrun(p: { killed: number; spawned: number; best: boolean; instant?: boolean }) {
  const short = Math.max(0, p.spawned - p.killed);
  const pct = Math.floor((p.killed / Math.max(1, p.spawned)) * 100);
  const ref = useShow(async (host, f, alive) => {
    const vig = host.querySelector('.loss-vig') as HTMLElement;
    for (let i = 0; i < 2; i++) {
      pop(vig, [{ opacity: 0 }, { opacity: 1 }, { opacity: 0.3 }], { duration: 420, easing: 'ease-out' });
      sfx.play('smash', { pitch: 0.5 });
      shake(host, 5, 200);
      await wait(480);
      if (!alive()) return;
    }
    // the screen cracks from a point near the top
    const crack = host.querySelector('.loss-crack') as SVGSVGElement;
    crack.style.opacity = '1';
    for (const path of crack.querySelectorAll('path')) path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 500, easing: 'ease-out', fill: 'forwards' });
    pop(vig, [{ opacity: 0.3 }, { opacity: 1 }, { opacity: 0.75 }], { duration: 600 });
    shake(host, 18, 600);
    sfx.play('wallBreak');
    const c = midOf(crack, host);
    f.burst(c.x, c.y * 0.6, 60, ['#8a7f73', '#5c544c', '#ff5a4f', '#2b2b2b'], 9, 3.5);
    await wait(520);
    const letters = [...host.querySelectorAll('.overrun-title b')];
    for (const [i, s] of letters.entries()) {
      if (!alive()) return;
      const rot = (i % 2 ? 1 : -1) * (6 + i * 2);
      pop(s, [{ opacity: 0, transform: 'translateY(-200px) rotate(0)' }, { opacity: 1, transform: `rotate(${rot}deg)`, offset: 0.7 }, { opacity: 1, transform: `translateY(-14px) rotate(${rot / 2}deg)`, offset: 0.85 }, { opacity: 1, transform: `rotate(${rot / 3}deg)` }], { duration: 420, easing: 'ease-in' });
      setTimeout(() => {
        if (!alive()) return;
        const m = midOf(s, host);
        f.dust(m.x, m.bottom, 8);
        f.burst(m.x, m.bottom, 8, ['#5c544c', '#8a7f73'], 4, 2.5);
        shake(host, 6, 150);
        sfx.play('rockBreak', { pitch: 0.8 + i * 0.05 });
      }, 300);
      await wait(120);
    }
    await wait(500);
    if (!alive()) return;
    const bar = host.querySelector('.kill-bar') as HTMLElement;
    pop(bar, [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }], { duration: 300 });
    await countUp(bar.querySelector('.k') as HTMLElement, pct, 1300, (v) => `${alive() ? Math.round(v) : pct}%`);
    if (!alive()) return;
    const stamp = bar.querySelector('.short');
    if (stamp) {
      pop(stamp, [{ opacity: 0, transform: 'scale(3) rotate(-10deg)' }, { opacity: 1, transform: 'rotate(-4deg)' }], { duration: 260, easing: 'cubic-bezier(.5,0,.8,.4)' });
      await wait(240);
      shake(host, 8);
      sfx.play('crushDrop');
      const m = midOf(stamp, host);
      f.dust(m.x, m.bottom, 10);
    }
    host.classList.add('overrun-in');
  }, p.instant);
  return (
    <div class="overrun" ref={ref}>
      <div class="loss-vig" aria-hidden="true" />
      <svg class="loss-crack" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {CRACKS.map((d, i) => (
          <g key={i}>
            <path d={d} pathLength={1} class="dark" />
            <path d={d} pathLength={1} />
          </g>
        ))}
      </svg>
      <h1 class="overrun-title">
        <Letters text="OVERRUN" cls="red" />
      </h1>
      <div class="kill-bar">
        <b class="k" data-final={`${pct}%`}>{p.instant ? `${pct}%` : '0%'}</b>
        <span>of the wave down</span>
        {short > 0 && <span class="short">{short} SHORT</span>}
        {p.best && <em>Your best yet</em>}
      </div>
    </div>
  );
}

/** Cracks from one point, near the top middle (in a 100x100 box). */
const CRACKS = (() => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: 9 }, (_, i) => {
    let a = (i / 9) * Math.PI * 2 + rnd() * 0.4;
    let x = 50;
    let y = 30;
    let d = `M${x} ${y}`;
    for (let k = 0; k < 8; k++) {
      a += (rnd() - 0.5) * 0.7;
      const l = 5 + rnd() * 8;
      x += Math.cos(a) * l;
      y += Math.sin(a) * l;
      d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    return d;
  });
})();
