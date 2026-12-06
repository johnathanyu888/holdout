// Last night's best build, the first time a player opens a night: BEST BUILD punches in with a
// flash and a ring, rays spin up, confetti fires from the corners, the builder's name lands under it,
// then the card flips in with the build on its lawn.

import { useEffect, useRef, useState } from 'preact/hooks';
import type { SavedRun } from '@shared/types/api';
import { HOUSE } from '@shared/demo/house';
import { useObs } from '../core/observable';
import { session } from '../core/session';
import { houseRun } from '../core/houseRun';
import { sfx } from '../core/audio';
import { fxOn, pop, shake, wait } from './fx';

export function BestBuild() {
  const phase = useObs(session.phase);
  const practice = useObs(session.practice);
  const me = useObs(session.me);
  const [best, setBest] = useState<{ saved: SavedRun; stars: number } | null>(null);
  const shown = useRef(false);
  // (the first card of the night: only as the briefing comes up, the first time they open it tonight;
  // what they've seen is read then, so unticking it in the admin panel doesn't bring it up there and then)
  const [due, setDue] = useState(false);
  useEffect(() => {
    if (phase !== 'briefing') return;
    const m = session.me.value;
    setDue(session.mode === 'demo' && !practice && !session.trial && session.night === session.tonight && !!m && !m.bestSeen);
  }, [phase]);
  void me;
  useEffect(() => {
    if (!due) return;
    let on = true;
    session.bestUp.set(true); // (the night's other cards wait while it loads)
    void (async () => {
      const item = (await session.api.watchList().catch(() => null))?.items.find((q) => q.best);
      const got = item ? await session.api.getRun(item.id).catch(() => null) : null;
      const saved = got?.ok ? got.saved : houseRun(session.tonight)?.saved;
      if (!on) return;
      if (!saved) return session.bestUp.set(false);
      shown.current = true;
      void session.api.markBestSeen();
      const cur = session.me.value;
      if (cur) session.me.set({ ...cur, bestSeen: true });
      setBest({ saved, stars: item?.stars ?? 3 });
    })();
    return () => { on = false; if (!shown.current) session.bestUp.set(false); };
  }, [due]);
  useEffect(() => () => session.bestUp.set(false), []);
  if (!best) return null;
  // (the words go; the card stays up, holding the night's other cards back, till it's tapped away)
  const close = () => { shown.current = false; setDue(false); setBest(null); };
  return <Show saved={best.saved} stars={best.stars} close={close} />;
}

function Show(p: { saved: SavedRun; stars: number; close: () => void }) {
  const stage = useRef<HTMLDivElement>(null);
  // (nobody's won last night yet: it's the game's own build)
  const name = p.saved.by === HOUSE ? 'Holdout team' : `u/${p.saved.by}`;
  useEffect(() => {
    const host = stage.current;
    if (!host) return;
    const f = fxOn(host);
    let on = true;
    const q = <T extends Element>(s: string) => host.querySelector(s) as T;
    // (its raid loads behind the words, ready by the time the card's up)
    session.actions.bestView(p.saved);
    void (async () => {
      await wait(250);
      const words = [q('.bb-w1'), q('.bb-w2')];
      words.forEach((w, i) => pop(w, [{ opacity: 0, transform: 'scale(7)', filter: 'blur(10px)' }, { opacity: 1, transform: 'scale(.9)', filter: 'blur(0)', offset: 0.85 }, { opacity: 1, transform: 'none' }], { duration: 420, delay: i * 120, easing: 'cubic-bezier(.6,0,.9,.5)' }));
      sfx.play('whoosh');
      await wait(520);
      if (!on) return;
      sfx.play('crushDrop');
      sfx.play('firework');
      pop(q('.bb-flash'), [{ opacity: 0.95 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
      pop(q('.bb-ring'), [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(14)' }], { duration: 700, easing: 'ease-out' });
      shake(host, 16, 520);
      const mid = { x: host.clientWidth / 2, y: host.clientHeight / 2 };
      f.burst(mid.x, mid.y, 90, ['#ffd34d', '#fff', '#ff8a3d'], 9, 3.4);
      f.confetti(120, 'corners');
      const rays = q('.bb-rays');
      pop(rays, [{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-out' });
      for (const w of words) w.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.8)' }, { filter: 'brightness(1)' }], { duration: 700, delay: 150 });
      pop(q('.bb-who'), [{ opacity: 0, transform: 'scale(.5)' }, { opacity: 1, transform: 'none' }], { duration: 400, delay: 300 });
      await wait(1900);
      if (!on) return;
      // then the build itself, its raid playing in the game, framed in a card
      sfx.play('deal');
      session.bestFrame.set({ name, stars: p.stars });
      p.close();
    })();
    return () => { on = false; f.stop(); };
  }, []);
  return (
    <div class="modal-wrap bb-wrap" ref={stage} role="dialog" aria-label={`Best build: ${name}`} >
      <div class="bb-rays" aria-hidden="true" />
      <div class="bb-ring" aria-hidden="true" />
      {(
        <div class="bb-title" aria-hidden="true">
          <b class="bb-w1">BEST</b>
          <b class="bb-w2">BUILD</b>
          <span class="bb-who">{name}</span>
        </div>
      )}
      <div class="bb-flash" aria-hidden="true" />
    </div>
  );
}

/** The best build's raid, playing in its card (BestViewScene draws it in the window); a tap anywhere goes on. */
export function BestFrame() {
  const f = useObs(session.bestFrame);
  const ready = useObs(session.bestReady);
  useEffect(() => {
    const ui = document.getElementById('ui');
    ui?.classList.toggle('best-framed', !!f);
    // (back from it: what was waiting under it comes in, instead of just being there)
    // (played straight on them, not by a class: taking a class off again would set their own entrance going twice)
    if (!f && ui?.classList.contains('was-framed')) {
      ui.classList.remove('was-framed');
      for (const el of ui.querySelectorAll<HTMLElement>(':scope > :not(.toast)'))
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: 'ease-out' });
      for (const el of ui.querySelectorAll<HTMLElement>(':scope > .modal-wrap > .card'))
        el.animate([{ transform: 'translateY(30px) scale(0.92)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 480, delay: 120, easing: 'cubic-bezier(0.2, 1.4, 0.4, 1)', fill: 'backwards' });
      return;
    }
    if (f) ui?.classList.add('was-framed');
    return () => ui?.classList.remove('best-framed');
  }, [!!f]);
  if (!f) return null;
  const go = (e: MouseEvent) => {
    const wrap = e.currentTarget as HTMLElement;
    if (wrap.classList.contains('out')) return;
    wrap.classList.add('out');
    // the card drops away, the shade lifts (the raid in it follows the card), then it's gone
    const card = wrap.querySelector('.bb-frame') as HTMLElement;
    card.getAnimations().forEach((a) => a.finish());
    card.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(4%) scale(0.82)', opacity: 0 }], { duration: 320, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' });
    wrap.querySelector('.bb-tap')?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: 'forwards' });
    sfx.play('whoosh');
    window.setTimeout(() => {
      session.actions.bestView(null);
      session.bestFrame.set(null);
      session.bestUp.set(false);
    }, 320);
  };
  return (
    <div class={`bb-frame-wrap${ready ? '' : ' cover'}`} role="dialog" aria-label={`Best build: ${f.name}`} onClick={go}>
      <div class="bb-frame">
        <div class="bb-band top">
          <div class="bb-ribbon">BEST BUILD LAST NIGHT</div>
        </div>
        <div class="bb-window" />
        <div class="bb-band bottom">
          <div class="bb-by">
            <b>{f.name}</b>
            <span class="bb-stars">{'★'.repeat(Math.max(0, Math.min(3, f.stars)))}</span>
          </div>
        </div>
      </div>
      <p class="bb-tap">Tap anywhere to continue</p>
    </div>
  );
}
