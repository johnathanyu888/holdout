// The post as it sits in the feed (inline): a light title card. Play opens the game
// itself (the "game" entrypoint in devvit.json) expanded, so Phaser and the art only
// load once someone chooses to play.

import { context, requestExpandedMode } from '@devvit/web/client';
import { dayForNight, nightDate, nightNumber } from '@shared/demo/days';
import { num } from '@shared/report';
import type { InitResponse, PostInfo } from '@shared/types/api';

const night = nightNumber(Date.now());
(document.getElementById('tonight') as HTMLParagraphElement).textContent = `Night ${night}: ${dayForNight(night).mutationName}`;

const play = document.getElementById('play') as HTMLButtonElement;
play.addEventListener('click', (e) => requestExpandedMode(e, 'game'));

// The midnight posts: how the night went for everyone, or its Build of the Day.
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
};
const figure = (n: string, what: string, cls = '') => {
  const d = el('div', `fig ${cls}`);
  d.append(el('b', '', n), el('span', '', what));
  return d;
};
function showNews(p: PostInfo): void {
  const r = p.report;
  const box = document.getElementById('news') as HTMLElement;
  box.hidden = false;
  document.body.classList.add('has-news');
  const figs = el('div', 'figs');
  if (p.kind === 'best' && r.best) {
    box.append(el('p', 'news-eyebrow', 'Build of the Day'), el('h2', '', `u/${r.best.by}`));
    figs.append(figure(String(r.best.size), 'pieces'), figure(`${r.best.seconds.toFixed(1)}s`, 'raid'), figure(num(r.best.score), 'points'));
    box.append(figs);
  } else {
    box.append(el('p', 'news-eyebrow', 'How the night went'));
    figs.append(figure(num(r.held), 'held', 'held'), figure(num(r.overrun), 'overrun', 'overrun'));
    const bar = el('div', 'bar');
    const all = Math.max(1, r.held + r.overrun);
    const fill = el('i', '');
    fill.style.width = `${(100 * r.held) / all}%`;
    bar.append(fill);
    box.append(figs, bar);
    if (r.deadliest) box.append(el('p', 'news-line', `Deadliest zombie: the ${r.deadliest.type}`));
    if (r.best) box.append(el('p', 'news-line', `Build of the Day: u/${r.best.by}, ${r.best.size} pieces`));
  }
  (document.getElementById('tonight') as HTMLElement).textContent = `Night ${r.night}: ${r.name}, ${nightDate(r.night)}`;
  (document.querySelector('.pitch') as HTMLElement).textContent = `Everyone gets the same map, zombies and kit.`;
  play.textContent = 'Play tonight';
  if (r.best) {
    const watch = document.getElementById('watch') as HTMLButtonElement;
    watch.hidden = false;
    watch.addEventListener('click', (e) => requestExpandedMode(e, 'watch'));
  }
}
try {
  const p = (context?.postData ?? null) as unknown as PostInfo | null;
  if (p?.report) showNews(p);
} catch {
  // no Devvit context, or not one of those posts
}
if (import.meta.env.DEV) {
  const kind = new URLSearchParams(location.search).get('news') as PostInfo['kind'] | null;
  if (kind) showNews({ kind, night: 2, report: { night: 2, name: 'Amber Rush', held: 312, overrun: 1204, killed: 21850, deadliest: { type: 'sprinter', n: 640 }, best: { runId: 'abc123', by: 'some_player_name', score: 1184, size: 31, seconds: 44.2 } } });
}

// (outside Reddit there's no Devvit context, so this is best-effort)
const hello = document.getElementById('hello') as HTMLParagraphElement;
try {
  if (context?.username) {
    hello.textContent = `Ready, u/${context.username}?`;
    void fetch('/api/init')
      .then((r) => r.json())
      .then(({ me, variant }: InitResponse) => {
        if (variant && !document.body.classList.contains('has-news')) (document.getElementById('tonight') as HTMLElement).textContent = `Night ${night}: ${dayForNight(night, variant).mutationName}`;
        if (me?.streak) hello.textContent = `u/${context.username}: ${me.streak} night streak, ${me.stars} ${me.stars === 1 ? 'star' : 'stars'}`;
      })
      .catch(() => {});
  }
} catch {
  // no Devvit context
}

// The footage: plays muted as soon as it can (phones only autoplay muted video), rests
// while the post isn't visible, and stays on its poster for anyone who prefers less motion.
const trailer = document.getElementById('trailer') as HTMLVideoElement;
const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const roll = () => {
  if (still || document.hidden) return trailer.pause();
  trailer.muted = true;
  void trailer.play().catch(() => {
    // autoplay blocked: the poster stays up
  });
};
document.addEventListener('visibilitychange', roll);
roll();
