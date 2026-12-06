// From the tutorial's win to tonight: night falls from where they tapped, TONIGHT punches in, and it
// lifts once tonight's opening has begun. On the page itself (the game's UI is gone while a night loads).

import { session } from '../core/session';
import { sfx } from '../core/audio';

export function nightfall(at: { x: number; y: number } | null, go: () => void): void {
  if (document.querySelector('.nightfall')) return;
  const el = document.createElement('div');
  el.className = 'nightfall';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<i>TONIGHT</i><b>TONIGHT</b>';
  const x = at?.x ?? innerWidth / 2;
  const y = at?.y ?? innerHeight / 2;
  el.style.setProperty('--x', `${x}px`);
  el.style.setProperty('--y', `${y}px`);
  document.body.appendChild(el);
  sfx.play('whoosh');
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  el.animate([{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${r}px at ${x}px ${y}px)` }], { duration: 650, easing: 'cubic-bezier(.6,0,.3,1)', fill: 'forwards' });
  const word = el.querySelector('b') as HTMLElement;
  const glow = el.querySelector('i') as HTMLElement;
  const punch = { duration: 420, delay: 420, easing: 'cubic-bezier(.6,0,.9,.5)', fill: 'backwards' } as const;
  word.animate([{ opacity: 0, transform: 'scale(3)' }, { opacity: 1, transform: 'scale(.95)', offset: 0.8 }, { opacity: 1, transform: 'none' }], punch);
  glow.animate([{ opacity: 0, transform: 'scale(3)' }, { opacity: 1, transform: 'scale(.95)', offset: 0.8 }, { opacity: 1, transform: 'none' }], punch);
  window.setTimeout(() => sfx.play('crushDrop'), 760);
  let lifted = false;
  let off = () => {};
  const lift = () => {
    if (lifted) return;
    lifted = true;
    off();
    window.setTimeout(() => {
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 600, easing: 'ease-out', fill: 'forwards' }).onfinish = () => el.remove();
    }, 250);
  };
  // (it's dark: tonight loads behind it, and it lifts once the opening's begun)
  window.setTimeout(() => {
    off = session.phase.subscribe((p) => p !== 'boot' && lift());
    go();
  }, 1100);
  // (never stuck on it)
  window.setTimeout(lift, 9000);
}
