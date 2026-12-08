// The post as it sits in the feed (inline): a light title card. Play opens the game
// itself (the "game" entrypoint in devvit.json) expanded, so Phaser and the art only
// load once someone chooses to play.

import { context, requestExpandedMode } from '@devvit/web/client';
import { dayForNight, nightDate, nightNumber, setDesign } from '@shared/demo/days';
import { zombiesAt } from '@shared/unlocks';
import { num } from '@shared/report';
import type { Boss, InitResponse, PostInfo } from '@shared/types/api';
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
  document.body.classList.toggle('has-maker', !!day.maker);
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
  // (Reddit shows its own blank page while the game loads: say so on the button, the one thing still in sight)
  if (entry === 'game' && !play.dataset.label) {
    play.dataset.label = play.textContent ?? '';
    play.textContent = 'Loading...';
    play.setAttribute('aria-busy', 'true');
    window.setTimeout(() => {
      play.textContent = play.dataset.label ?? 'Play tonight';
      delete play.dataset.label;
      play.removeAttribute('aria-busy');
    }, 9000);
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
  // (a long number gets smaller, so it never spills out of its box)
  const len = fmt(to).length;
  if (len > 5) b.style.fontSize = `${Math.max(14, Math.floor(140 / len))}px`;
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
/** Menu icons that differ from the lawn sprite (as in ui/icons.tsx). */
const MENU_ICON: Record<string, string> = { piston: 'piston_icon', wrecking_ball: 'wrecking_ball_icon' };

/** An open challenge's post: a poster of what's in it (it must stay light: no sim, no kit rules). */
function showChallenge(p: PostInfo): void {
  const c = p.challenge;
  if (!c) return;
  const box = document.getElementById('news') as HTMLElement;
  box.hidden = false;
  document.body.classList.add('has-news', 'has-challenge');
  terrain.style.backgroundImage = `url(./assets/${c.place ?? 'meadow'}/map_1_1.webp)`;
  const figs = el('div', 'figs');
  const won = figure(c.wins, whole, 'won');
  figs.append(figure(c.zombies.reduce((n, z) => n + z.count, 0), whole, 'zombies'), figure(c.ways, whole, 'ways in'), won);
  // (the same figure, up to date: more may have won it since the post went up)
  void fetch(`/api/challenge/${encodeURIComponent(c.id)}`).then((r) => r.json() as Promise<{ wins?: number }>).then((i) => {
    const b = won.querySelector('b');
    if (b && typeof i.wins === 'number' && i.wins !== c.wins) b.textContent = whole(i.wins);
  }).catch(() => {});
  const chips = (cls: string, items: { type: string; n: number }[]) => {
    const row = el('div', `chal-row ${cls}`);
    for (const it of items) {
      const chip = el('span', 'chal-chip');
      const img = document.createElement('img');
      img.src = `./assets/icons/${MENU_ICON[it.type] ?? it.type}.svg`;
      img.alt = cap(it.type.replace(/_/g, ' '));
      chip.append(img, el('b', '', whole(it.n)));
      row.append(chip);
    }
    return row;
  };
  const name = el('h2', 'chal-title', c.name);
  box.append(el('p', 'news-eyebrow', 'Open challenge'), name, el('p', 'chal-by', `by u/${c.by}`), figs, chips('z', c.zombies.map((z) => ({ type: z.type, n: z.count }))), chips('k', c.kit));
  wave.hidden = true;
  roster.hidden = true;
  play.textContent = 'Take it on';
}
try {
  const p = (context?.postData ?? null) as unknown as PostInfo | null;
  if (p?.kind === 'challenge') showChallenge(p);
  else if (p?.kind === 'boss') showBoss(p);
  else if (p?.report) showNews(p);
} catch {
  // no Devvit context, or not one of those posts
}
if (import.meta.env.DEV) {
  const q = new URLSearchParams(location.search);
  const kind = q.get('news') as PostInfo['kind'] | null;
  // (?news=challenge, with &big for a long name and big numbers)
  if (kind === 'challenge') {
    const big = q.has('big');
    showChallenge({ kind, night: 2, challenge: { id: 'demo', by: big ? 'a_very_long_user_nm' : 'some_player', name: big ? 'Wwwwwwwwwwwwwwwwww' : 'Saw Storm 1000', place: q.get('place') ?? 'meadow', zombies: [{ type: 'shambler', count: big ? 1_000_000 : 880 }, { type: 'brute', count: big ? 100_000 : 100 }, { type: 'sprinter', count: big ? 12_345 : 20 }], ways: big ? 6 : 6, kit: [{ type: 'saw_blade', n: big ? 1000 : 12 }, { type: 'pressure_plate', n: 6 }, { type: 'crusher', n: 2 }, { type: 'tesla_coil', n: 4 }, { type: 'battery', n: 3 }, { type: 'latch', n: 1 }], wins: big ? 123_456 : 7 } });
  } else if (kind) showNews({ kind, night: 2, report: { night: 2, name: 'Amber Rush', held: 312, overrun: 1204, killed: 21850, deadliest: { type: 'sprinter', n: 640 }, best: { runId: 'abc123', by: 'some_player_name', score: 1184, size: 31, seconds: 44.2 } } });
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

// The report posts also say when the next boss comes.
const DAY = 86_400_000; // (shared/boss.ts has the boss rules, but that file's too heavy for the light card)
function showTimer(boss: Boss): void {
  if (!boss.ok || !document.body.classList.contains('has-news') || document.body.classList.contains('has-boss') || document.body.classList.contains('has-challenge')) return;
  const left = (boss.raidNight - night) * DAY + (DAY - (Date.now() % DAY));
  const days = Math.floor(left / DAY);
  const hours = Math.floor((left % DAY) / 3_600_000);
  const when = boss.raidNight <= night ? 'tonight' : days > 0 ? `${days}d ${hours}h` : `${hours}h`;
  document.getElementById('news')?.append(row('colossus', boss.name, when));
}
void fetch('/api/boss').then((r) => r.json() as Promise<Boss>).then(showTimer).catch(() => {});
if (import.meta.env.DEV && new URLSearchParams(location.search).has('pulse')) {
  showTimer({ ok: true, week: 1, night, raidNight: night + 2, name: 'The Colossus', parts: [], players: 9, mine: 0, given: false, raid: null });
}
