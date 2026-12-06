// The post as it sits in the feed (inline): a light title card. Play opens the game
// itself (the "game" entrypoint in devvit.json) expanded, so Phaser and the art only
// load once someone chooses to play.

import { context, requestExpandedMode } from '@devvit/web/client';
import { dayForNight, nightDate, nightNumber, setDesign } from '@shared/demo/days';
import { zombiesAt } from '@shared/unlocks';
import { num } from '@shared/report';
import type { Board, Boss, InitResponse, PostInfo, Profile } from '@shared/types/api';
import { sfx } from './core/audio';
import { setSceneZombies, startScene } from './splashScene';

const night = nightNumber(Date.now());
const title = document.getElementById('tonight')!;
const wave = document.getElementById('wave')!;
const terrain = document.getElementById('terrain')!;
const roster = document.getElementById('roster')!;

function showWave(number: number, variant = 0, level = 0): void {
  const day = dayForNight(number, variant);
  const groups = zombiesAt(day.spawns.zombies, level);
  terrain.style.backgroundImage = `url(./assets/${day.scene ?? 'meadow'}/map_1_1.webp)`;
  title.textContent = day.mutationName;
  // (a night a player made says so)
  const made = document.getElementById('made') as HTMLElement;
  const by = document.getElementById('by') as HTMLElement;
  made.hidden = by.hidden = !day.maker;
  by.textContent = day.maker ? `made by u/${day.maker.by}` : '';
  roster.textContent = groups.map(g => g.type.charAt(0).toUpperCase() + g.type.slice(1)).join('  /  ');
  const types = groups.flatMap(g => Array.from({ length: Math.min(g.count, 6) }, () => g.type));
  const leaders = [...new Set(groups.map(g => g.type))];
  const lead = leaders[leaders.length - 1];
  if (lead) types.splice(types.lastIndexOf(lead), 1);
  setSceneZombies(types, lead);
  wave.hidden = false;
}
showWave(night);

const play = document.getElementById('play') as HTMLButtonElement;
function openGame(event: MouseEvent, entry: 'game' | 'watch'): void {
  if (event.isTrusted && !sfx.muted) {
    sfx.unlock();
    sfx.play('click');
  }
  void requestExpandedMode(event, entry);
}

play.addEventListener('click', event => openGame(event, 'game'));

// The midnight posts: how the night went for everyone, or its Build of the Day.
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
};
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
// (a figure counts up to its number once the card has landed)
const countUp = (e: HTMLElement, to: number, fmt: (v: number) => string, delay: number) => {
  e.textContent = fmt(still ? to : 0);
  if (still) return;
  const t0 = performance.now() + delay;
  const tick = (now: number) => {
    const k = Math.max(0, Math.min(1, (now - t0) / 1100));
    e.textContent = fmt(to * (1 - (1 - k) ** 3));
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};
const figure = (to: number, fmt: (v: number) => string, what: string, cls = '', delay = 350) => {
  const d = el('div', `fig ${cls}`);
  const b = el('b', '');
  countUp(b, to, fmt, delay);
  d.append(b, el('span', '', what));
  return d;
};
const whole = (v: number) => num(Math.round(v));
const row = (img: string, label: string, value: string, extra = '') => {
  const d = el('div', 'news-row');
  const i = document.createElement('img');
  i.src = `./assets/icons/${img}.svg`;
  i.alt = '';
  const t = el('div', '');
  const v = el('b', '', value);
  if (extra) v.append(el('small', '', extra));
  t.append(el('span', '', label), v);
  d.append(i, t);
  return d;
};
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
function showNews(p: PostInfo): void {
  const r = p.report;
  if (!r) return;
  const box = document.getElementById('news') as HTMLElement;
  box.hidden = false;
  document.body.classList.add('has-news');
  const figs = el('div', 'figs');
  if (p.kind === 'best' && r.best) {
    box.append(el('p', 'news-eyebrow', 'Build of the Day'), el('h2', '', `u/${r.best.by}`));
    const { size, seconds, score } = r.best;
    figs.append(figure(size, whole, 'pieces'), figure(seconds, (v) => `${v.toFixed(1)}s`, 'raid'), figure(score, whole, 'points'));
    box.append(figs);
  } else {
    box.append(el('p', 'news-eyebrow', 'How the night went'));
    figs.append(figure(r.held, whole, 'held', 'held'), figure(r.overrun, whole, 'overrun', 'overrun'));
    const bar = el('div', 'bar');
    const all = Math.max(1, r.held + r.overrun);
    const fill = el('i', '');
    fill.style.setProperty('--w', `${(100 * r.held) / all}%`);
    bar.append(fill);
    box.append(figs, bar);
    if (r.deadliest) box.append(row(r.deadliest.type, 'Deadliest zombie', cap(r.deadliest.type)));
    if (r.best) box.append(row('saw_blade', 'Build of the Day', `u/${r.best.by}`, `${r.best.size} pieces`));
  }
  title.textContent = r.name;
  title.title = `Night ${r.night}, ${nightDate(r.night)}`;
  wave.hidden = true;
  roster.hidden = true;
  play.textContent = 'Play tonight';
  if (r.best) {
    const watch = document.getElementById('watch') as HTMLButtonElement;
    watch.hidden = false;
    watch.addEventListener('click', event => openGame(event, 'watch'));
  }
}
function showBoss(p: PostInfo): void {
  const b = p.boss;
  if (!b) return;
  const box = document.getElementById('news') as HTMLElement;
  box.hidden = false;
  document.body.classList.add('has-news');
  const figs = el('div', 'figs');
  figs.append(figure(b.parts, whole, 'parts'), figure(b.players, whole, 'builders'));
  box.append(el('p', 'news-eyebrow', 'Raid night'), el('h2', '', b.name), figs);
  title.textContent = b.name;
  wave.hidden = true;
  roster.hidden = true;
  const watch = document.getElementById('watch') as HTMLButtonElement;
  watch.hidden = false;
  watch.textContent = 'Watch the raid';
  watch.addEventListener('click', (event) => openGame(event, 'watch'));
}
try {
  const p = (context?.postData ?? null) as unknown as PostInfo | null;
  if (p?.kind === 'boss') showBoss(p);
  else if (p?.report) showNews(p);
} catch {
  // no Devvit context, or not one of those posts
}
if (import.meta.env.DEV) {
  const kind = new URLSearchParams(location.search).get('news') as PostInfo['kind'] | null;
  if (kind) showNews({ kind, night: 2, report: { night: 2, name: 'Amber Rush', held: 312, overrun: 1204, killed: 21850, deadliest: { type: 'sprinter', n: 640 }, best: { runId: 'abc123', by: 'some_player_name', score: 1184, size: 31, seconds: 44.2 } } });
}

// (after the midnight posts have had their say: they hide the lawn)
requestAnimationFrame(() => startScene(wave, document.getElementById('paper')!));

// (outside Reddit there's no Devvit context, so this is best-effort)
const hello = document.getElementById('hello') as HTMLParagraphElement;
try {
  if (context?.username) {
    hello.textContent = `Ready, u/${context.username}?`;
    void fetch('/api/init')
      .then((r) => r.json())
      .then(({ me, variant, designs }: InitResponse) => {
        for (const [n, m] of Object.entries(designs ?? {})) setDesign(Number(n), m);
        if (!document.body.classList.contains('has-news')) showWave(me?.assignedNight ?? night, variant, me?.level);
        if (me?.streak) hello.textContent = `u/${context.username}: ${me.streak} night streak, ${me.stars} ${me.stars === 1 ? 'star' : 'stars'}`;
      })
      .catch(() => {});
  }
} catch {
  // no Devvit context
}

// The community, at a glance: the boss on its way, tonight's #1, and how many held. Each opens the game.
// (the boss's HP as shared/boss.ts has it; that file's too heavy for the light card)
const hpOf = (n: number): number => 350 + 27 * Math.min(400, n);
const MAX_HP = hpOf(400);
const DAY = 86_400_000;
function chip(cls: string, ...kids: (Node | string)[]): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `chip ${cls}`;
  b.append(...kids);
  b.addEventListener('click', (event) => openGame(event, 'game'));
  return b;
}
const icon = (name: string): HTMLImageElement => {
  const i = document.createElement('img');
  i.src = `./assets/icons/${name}.svg`;
  i.alt = '';
  return i;
};
const crown = (): SVGSVGElement => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'crown');
  svg.innerHTML = '<path d="M3.5 18.5 L2 7 L8 11.5 L12 4 L16 11.5 L22 7 L20.5 18.5 Z" fill="#ffd34d" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>';
  return svg;
};
function showPulse(boss: Boss | null, board: Board | null, avatar: string | undefined): void {
  const box = document.getElementById('pulse') as HTMLElement;
  const chips: HTMLElement[] = [];
  if (boss?.ok) {
    const left = (boss.raidNight - night) * DAY + (DAY - (Date.now() % DAY));
    const days = Math.floor(left / DAY);
    const hours = Math.floor((left % DAY) / 3_600_000);
    const when = boss.raidNight <= night ? 'tonight' : days > 0 ? `${days}d ${hours}h` : `${hours}h`;
    const hp = el('i', '');
    hp.style.setProperty('--w', `${Math.min(100, (100 * hpOf(boss.parts.reduce((a, p) => a + p.n, 0))) / MAX_HP)}%`);
    const bar = el('span', 'hp');
    bar.append(hp);
    chips.push(chip('boss', icon('colossus'), el('span', 'what', boss.name.replace(/^The /, '')), bar, el('b', '', when)));
  }
  const top = board?.ok ? board.tonight[0] : undefined;
  if (top) {
    const face = avatar ? Object.assign(document.createElement('img'), { src: avatar, alt: '', className: 'face' }) : el('span', 'face');
    chips.push(chip('lead', crown(), face, el('b', '', `u/${top.by}`)));
  }
  if (board?.ok && board.tonight.length) chips.push(chip('held', el('b', '', num(board.tonight.length)), el('span', '', 'held tonight')));
  if (!chips.length) return;
  box.replaceChildren(...chips);
  box.hidden = false;
}
void (async () => {
  try {
    const [boss, board] = await Promise.all([
      fetch('/api/boss').then((r) => r.json() as Promise<Boss>).catch(() => null),
      fetch('/api/board').then((r) => r.json() as Promise<Board>).catch(() => null),
    ]);
    const lead = board?.ok ? board.tonight[0]?.by : undefined;
    const profile = lead ? await fetch(`/api/profile?name=${encodeURIComponent(lead)}`).then((r) => r.json() as Promise<Profile>).catch(() => null) : null;
    showPulse(boss, board, profile?.avatar);
  } catch {
    // no server (or not on Reddit): the card stands as it is
  }
})();
if (import.meta.env.DEV && new URLSearchParams(location.search).has('pulse')) {
  showPulse(
    { ok: true, week: 1, night, raidNight: night + 2, name: 'The Colossus', parts: [{ x: 1, y: 1, type: 'saw_blade', n: 120, by: 'a' }], players: 9, mine: 0, given: false, raid: null },
    { ok: true, night, tonight: [{ by: 'some_player', score: 1288 }, ...Array.from({ length: 311 }, () => ({ by: 'x', score: 1 }))], stars: [], mine: { tonight: null, stars: null } },
    undefined,
  );
}
