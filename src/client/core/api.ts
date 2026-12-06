import type { PlayerReplays } from '@shared/types/api';
// Client API layer. RedditApi talks to the Devvit server's /api routes; MockApi
// answers locally (in memory + localStorage) so the game runs in a plain browser
// tab with `npm run dev`, with no Reddit needed.

import { bossBoostable, bossEditTile, bossOutcome, bossSeenKey, raidNight, WEEK_NIGHTS, weekOf } from '@shared/boss';
import { leadsFor, nightNumber } from '@shared/demo/days';
import { type Run, playRun, scoreFor, starsForRun } from '@shared/run';
import { ALL_FOUND, foundAt, fromParts, levelFor, partProgress, rewardFor } from '@shared/unlocks';
import { badgesOf } from '@shared/badges';
import type { AdminAction } from '@shared/admin';
import type { AdminResponse } from '@shared/types/api';
import type { ProgressEdit, ProgressResponse } from '@shared/types/api';
import type { ApiMode, Boss, BossEdit, BossGive, BossRaid, BossTile, Profile, Board, BoardRow, InitResponse, MakeInfo, RunRequest, RunResponse, SavedRun, ShareResponse, Standing, VoteInfo, WatchItem, WatchList } from '@shared/types/api';
import { type Design, checkDesign } from '@shared/design';
import { homeOf } from '@shared/demo/days';
import { CHALLENGER_AT, type Challenge, type ChallengeInfo, type ChallengeRun, checkChallenge, cleanChallengeRun, playChallenge } from '@shared/challenge';
import type { ChallengeRunResponse } from '@shared/types/api';

export type GotRun = { ok: true; saved: SavedRun } | { ok: false; reason: string };

export interface ApiClient {
  readonly mode: ApiMode;
  init(): Promise<InitResponse>;
  refreshStanding(revision: string): Promise<Standing | null>;
  completeTutorial(): Promise<void>;
  testAccount(action: AdminAction): Promise<AdminResponse>;
  editProgress(username: string, action: 'load' | 'save' | 'reset' | 'reset-night', progress: ProgressEdit | null): Promise<ProgressResponse>;
  /** Tells the server a raid began, or ended (null: it couldn't be told). */
  run(r: RunRequest): Promise<RunResponse | null>;
  /** Posts a won night in the results thread (with the player's note), and saves the raid to watch. */
  share(run: Run, note: string, veteran: boolean): Promise<ShareResponse>;
  /** The builds there are to watch. */
  watchList(): Promise<WatchList>;
  playerReplays(name: string): Promise<PlayerReplays>;
  playerReplay(name: string, night: number): Promise<GotRun>;
  getRun(id: string): Promise<GotRun>;
  board(): Promise<Board>;
  /** The player's opened this many crates of parts. */
  opened(n: number): Promise<void>;
  /** The player's seen the streak they lost go. */
  mourned(): Promise<void>;
  /** The week's boss and its field (null: it didn't load), adding a part to it, and taking what it leaves. */
  boss(): Promise<Boss | null>;
  startBoss(week: number): Promise<BossRaid>;
  editBoss(edit: BossEdit): Promise<BossGive>;
  markBossSeen(week: number, watched?: boolean): Promise<void>;
  /** Last night's best build has been shown to them. */
  markBestSeen(): Promise<void>;
  giveBoss(x: number, y: number, type: string): Promise<BossGive>;
  claimBoss(testWeek?: number): Promise<void>;
  /** A player and all they've done (no name: this one). */
  profile(name?: string): Promise<Profile | null>;
  /** Votes for who leads tomorrow (null: it didn't take). */
  vote(choice: number): Promise<VoteInfo | null>;
  /** Tonight's leader makes tomorrow (null: it didn't take). */
  make(design: Design): Promise<MakeInfo | null>;
  /** An open challenge (null: it's gone, or didn't load). */
  challenge(id: string): Promise<ChallengeInfo | null>;
  /** Posts the player's challenge as an open challenge. */
  makeChallenge(ch: Challenge): Promise<{ ok: true; id: string; url: string } | { ok: false; reason: string }>;
  /** A raid on a challenge, for the server to play again (null: it didn't go through). */
  challengeRun(id: string, run: ChallengeRun): Promise<ChallengeRunResponse | null>;
  /** A link to a saved run (the phone's share sheet, or the clipboard). */
  sendLink(id: string, title: string): Promise<void>;
  /** Opens a page on Reddit. */
  open(url: string): Promise<void>;
  /** The saved run this visit was opened to watch, if any. */
  openedTo(init: InitResponse | null): Promise<string | null>;
}

/** This page was opened by a Watch button (the post's other entrypoint). */
const watching = () => document.documentElement.dataset.open === 'watch';

const LOST = "Couldn't reach Reddit. Try again in a moment.";

class RedditApi implements ApiClient {
  async playerReplays(name: string): Promise<PlayerReplays> {
    try { return await (await fetch('/api/player-replays?user=' + encodeURIComponent(name))).json() as PlayerReplays; }
    catch { return { ok: false, reason: LOST }; }
  }

  async playerReplay(name: string, night: number): Promise<GotRun> {
    try { return await (await fetch('/api/player-replays?user=' + encodeURIComponent(name) + '&night=' + night)).json() as GotRun; }
    catch { return { ok: false, reason: LOST }; }
  }

  readonly mode = 'reddit' as const;

  async startBoss(week: number): Promise<BossRaid> {
    let reason = 'Could not start the boss raid.';
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = await postJson('/api/admin/boss/start', { week }).catch(() => null);
      if (result) {
        const body = await result.json() as { raid?: BossRaid; reason?: string };
        if (result.ok && body.raid) return body.raid;
        reason = body.reason ?? reason;
        if (result.status !== 409 && result.status < 500) break;
      }
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
    }
    throw new Error(reason);
  }

  async editBoss(edit: BossEdit): Promise<BossGive> {
    return await (await postJson('/api/admin/boss/edit', edit)).json() as BossGive;
  }

  async markBestSeen(): Promise<void> {
    await postJson('/api/best/seen', {}).catch(() => {});
  }

  async markBossSeen(week: number, watched = false): Promise<void> {
    const result = await postJson('/api/boss/seen', { week, ...(watched ? { watched: true } : {}) });
    if (!result.ok) throw new Error('Could not save the weekly boss view.');
  }

  async testAccount(action: AdminAction): Promise<AdminResponse> {
    const res = await postJson('/api/admin/test', { action });
    return await res.json() as AdminResponse;
  }

  async editProgress(username: string, action: 'load' | 'save' | 'reset' | 'reset-night', progress: ProgressEdit | null): Promise<ProgressResponse> {
    const res = await postJson('/api/admin/progress', { username, action, progress });
    return await res.json() as ProgressResponse;
  }

  async completeTutorial(): Promise<void> {
    const res = await postJson('/api/tutorial/complete', {});
    if (!res.ok) throw new Error(`Saving tutorial completion: ${res.status}`);
  }

  async init(): Promise<InitResponse> {
    return getJson<InitResponse>('/api/init');
  }

  async refreshStanding(revision: string): Promise<Standing | null> {
    return (await getJson<{ me: Standing | null }>(`/api/standing?revision=${encodeURIComponent(revision)}`)).me;
  }

  async run(r: RunRequest): Promise<RunResponse | null> {
    for (let tries = 0; tries < 2; tries++) {
      try {
        const res = await postJson('/api/run', r);
        if (res.ok) return (await res.json()) as RunResponse;
        if (res.status < 500) return null; // signed out, or it doesn't count
      } catch {
        // offline for a moment
      }
      await new Promise((ok) => setTimeout(ok, 1200));
    }
    return null;
  }

  async share(run: Run, note: string, veteran: boolean): Promise<ShareResponse> {
    try {
      return (await (await postJson('/api/share', { run, note, veteran })).json()) as ShareResponse;
    } catch {
      return { ok: false, reason: LOST };
    }
  }

  async watchList(): Promise<WatchList> {
    try {
      return (await (await fetch('/api/watch', { headers: { accept: 'application/json' } })).json()) as WatchList;
    } catch {
      return { ok: false, reason: LOST, items: [] };
    }
  }

  async getRun(id: string): Promise<GotRun> {
    try {
      return (await (await fetch(`/api/watch/${encodeURIComponent(id)}`, { headers: { accept: 'application/json' } })).json()) as GotRun;
    } catch {
      return { ok: false, reason: LOST };
    }
  }

  async board(): Promise<Board> {
    try {
      return (await (await fetch('/api/board', { headers: { accept: 'application/json' } })).json()) as Board;
    } catch {
      return { ok: false, night: 0, tonight: [], stars: [], mine: { tonight: null, stars: null } };
    }
  }

  async boss(): Promise<Boss | null> {
    try {
      const res = await fetch('/api/boss', { headers: { accept: 'application/json' } });
      return res.ok ? ((await res.json()) as Boss) : null;
    } catch {
      return null;
    }
  }

  async giveBoss(x: number, y: number, type: string): Promise<BossGive> {
    try {
      return (await (await postJson('/api/boss', { x, y, type })).json()) as BossGive;
    } catch {
      return { ok: false, reason: LOST };
    }
  }

  async claimBoss(testWeek?: number): Promise<void> {
    if (testWeek !== undefined) {
      const res = await postJson('/api/admin/boss/claim', { week: testWeek });
      if (!res.ok) throw new Error('Boss reward unavailable.');
      return;
    }
    await postJson('/api/boss/claim', {}).catch(() => {});
  }

  async profile(name?: string): Promise<Profile | null> {
    try {
      const res = await fetch(`/api/profile${name ? `?name=${encodeURIComponent(name)}` : ''}`, { headers: { accept: 'application/json' } });
      return res.ok ? ((await res.json()) as Profile) : null;
    } catch {
      return null;
    }
  }

  async mourned(): Promise<void> {
    await postJson('/api/mourned', {}).catch(() => {});
  }

  async opened(n: number): Promise<void> {
    await postJson('/api/opened', { n }).catch(() => {});
  }

  async vote(choice: number): Promise<VoteInfo | null> {
    try {
      const res = await postJson('/api/vote', { choice });
      return res.ok ? ((await res.json()) as VoteInfo) : null;
    } catch {
      return null;
    }
  }

  async make(design: Design): Promise<MakeInfo | null> {
    try {
      const res = await postJson('/api/make', { design });
      return res.ok ? ((await res.json()) as MakeInfo) : null;
    } catch {
      return null;
    }
  }

  async challenge(id: string): Promise<ChallengeInfo | null> {
    try {
      const res = await fetch('/api/challenge/' + encodeURIComponent(id));
      return res.ok ? ((await res.json()) as ChallengeInfo) : null;
    } catch { return null; }
  }

  async makeChallenge(ch: Challenge): Promise<{ ok: true; id: string; url: string } | { ok: false; reason: string }> {
    try {
      const res = await postJson('/api/challenge', { challenge: ch });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; id?: string; url?: string; reason?: string } | null;
      return res.ok && body?.id ? { ok: true, id: body.id, url: body.url ?? '' } : { ok: false, reason: body?.reason ?? LOST };
    } catch { return { ok: false, reason: LOST }; }
  }

  async challengeRun(id: string, run: ChallengeRun): Promise<ChallengeRunResponse | null> {
    try {
      const res = await postJson('/api/challenge/' + encodeURIComponent(id) + '/run', { run });
      return res.ok ? ((await res.json()) as ChallengeRunResponse) : null;
    } catch { return null; }
  }

  async sendLink(id: string, title: string): Promise<void> {
    const { showShareSheet } = await import('@devvit/web/client');
    await showShareSheet({ data: id, title, text: title });
  }

  async open(url: string): Promise<void> {
    const { navigateTo } = await import('@devvit/web/client');
    navigateTo(url);
  }

  async openedTo(init: InitResponse | null): Promise<string | null> {
    if (watching()) return init?.post?.report?.best?.runId ?? null;
    try {
      const { getShareData } = await import('@devvit/web/client');
      const id = getShareData();
      return id && /^[a-z0-9]{6,16}$/.test(id) ? id : null;
    } catch {
      return null;
    }
  }
}

/** Plays the server's part in this browser: stars, the streak, and the builds shared here. */
/** A made-up challenge for the dev server (?challenge=demo). */
const DEMO_CHALLENGE: ChallengeInfo = {
  id: 'demo', by: 'some_player', wins: 7,
  ch: {
    design: { map: 0, place: 'meadow', name: 'Saw Storm 1000', kinds: ['shambler', 'brute'], gates: [{ x: 0, y: 5, type: 'shambler' }, { x: 15, y: 9, type: 'shambler' }, { x: 7, y: 0, type: 'brute' }], blocks: [], machine: null },
    zombies: [{ type: 'shambler', count: 40 }, { type: 'brute', count: 4 }],
    kit: { saw_blade: 12, pressure_plate: 6, battery: 2, latch: 1 },
    materials: { wire: 60, wood: 12, stone: 6 },
    paths: true,
  },
};

/** The made-up players' scores on the mock's board. */
const FAKE_SCORES = [1288, 1251, 1207, 1190, 1144, 1102, 1080, 1033, 990, 954];

class MockApi implements ApiClient {
  private replaysFor(name: string): SavedRun[] {
    const by = name.trim().replace(/^u\//i, '').toLowerCase();
    const win = this.win();
    const saved = [...this.saved];
    if (win && by === 'mock-user') saved.push({ id: 'player-replay', by, run: win, result: playRun(win) });
    return saved.filter(s => s.by.toLowerCase() === by && s.result.outcome === 'won' &&
      (s.run.night < nightNumber(Date.now()) || this.me.won))
      .sort((a, b) => b.run.night - a.run.night || a.result.size - b.result.size);
  }

  async playerReplays(name: string): Promise<PlayerReplays> {
    const saved = this.replaysFor(name);
    const raids = [...new Map([...saved].reverse().map(s => [s.run.night, { night: s.run.night, variant: s.run.variant, size: s.result.size }])).values()]
      .sort((a, b) => b.night - a.night);
    return { ok: true, by: saved[0]?.by ?? name.trim().replace(/^u\//i, ''), raids };
  }

  async playerReplay(name: string, night: number): Promise<GotRun> {
    const saved = this.replaysFor(name).find(s => s.run.night === night);
    return saved ? { ok: true, saved } : { ok: false, reason: 'Replay unavailable.' };
  }

  async refreshStanding(): Promise<Standing | null> { return null; }
  readonly mode = 'mock' as const;

  async testAccount(action: AdminAction): Promise<AdminResponse> {
    if (!import.meta.env.DEV) return { ok: false, reason: 'Access denied.' };
    if (action === 'reset-tutorial') this.me = { ...this.me, tutorialDone: false, tutorialSkipped: false, tutorialPending: true };
    if (action === 'skip-tutorial' && !this.me.tutorialDone) this.me = { ...this.me, tutorialSkipped: true, tutorialPending: false };
    if (action === 'unlock-parts') this.me = { ...this.me, got: ALL_FOUND, bit: 0, parts: undefined, reward: undefined, seen: ALL_FOUND * 100, level: levelFor(ALL_FOUND) };
    if (action === 'reset-tonight' || action === 'reset-progression') {
      this.me = { ...this.me, stars: Math.max(0, this.me.stars - this.me.tonight), tonight: 0, tried: false, won: false, wins: Math.max(0, this.me.wins - (this.me.won ? 1 : 0)), streak: Math.max(0, this.me.streak - (this.me.won ? 1 : 0)) };
      this.mine = null; local.save(this.winKey(), null); local.save('made', null);
      if (action === 'reset-progression') {
        this.me = { streak: 0, stars: 0, tonight: 0, tried: false, won: false, fresh: true, tutorialDone: false, tutorialPending: false, wins: 0, level: 0, got: 0, bit: 0, seen: 0, lost: 0 };
        local.save('days-played', []);
        local.save('skins', []);
        local.save('badge-overrides', {});
        local.save(bossSeenKey(this.bossClock().week), false);
        local.save('best-night-streak', 0);
      }
    }
    this.keep();
    return { ok: true, me: this.me };
  }

  async editProgress(username: string, action: 'load' | 'save' | 'reset' | 'reset-night', progress: ProgressEdit | null): Promise<ProgressResponse> {
    if (!import.meta.env.DEV || username.trim().replace(/^u\//i, '').toLowerCase() !== 'mock-user')
      return { ok: false, reason: 'Use mock-user for local tests.' };
    if (action === 'reset' || action === 'reset-night') await this.testAccount(action === 'reset' ? 'reset-progression' : 'reset-tonight');
    if (action === 'save' && progress) {
      const wasWon = this.me.won;
      const { stars, wins, streak } = progress;
      const found = fromParts(progress.partProgress ?? partProgress(this.me));
      const changed = JSON.stringify(partProgress(this.me)) !== JSON.stringify(partProgress(found));
      this.me = { ...this.me, stars, wins, streak, ...found, won: progress.tonightWon ?? this.me.won,
        level: levelFor(found.got), ...(changed ? { reward: undefined, seen: foundAt(found) } : {}) };
      if (progress.tonightWon === false && wasWon) {
        this.mine = null;
        this.me.tonight = 0;
        local.save('win', null);
      }
      local.save('badge-overrides', progress.badges ?? {});
      if (progress.bossSeen !== undefined) local.save(bossSeenKey(this.bossClock().week), progress.bossSeen);
      if (progress.score !== undefined) this.mine = progress.score === null ? null : { ...(this.mine ?? { by: 'mock-user', size: 0, seconds: 0, me: true }), score: progress.score };
      if (progress.bestSeen !== undefined) {
        this.me = { ...this.me, bestSeen: progress.bestSeen };
        local.save('best-seen-night', progress.bestSeen ? nightNumber(Date.now()) : 0);
      }
      if (progress.assignedNight !== undefined && (progress.assignedNight ?? undefined) !== this.me.assignedNight) {
        const { tried, won, tonight } = this.me;
        local.save(`mock-night:${this.me.assignedNight ?? nightNumber(Date.now())}`, { tried, won, tonight });
        const next = local.load<Pick<Standing, 'tried' | 'won' | 'tonight'>>(`mock-night:${progress.assignedNight ?? nightNumber(Date.now())}`);
        this.me = { ...this.me, assignedNight: progress.assignedNight ?? undefined, ...(next ?? { tried: false, won: false, tonight: 0 }) };
      }
      this.keep();
    }
    const player = await this.profile();
    return { ok: true, username: 'mock-user', progress: {
      stars: this.me.stars, wins: this.me.wins, streak: this.me.streak, parts: foundAt(this.me), partProgress: partProgress(this.me),
      badges: local.load<Record<string, boolean>>('badge-overrides') ?? {}, earnedBadges: player ? badgesOf(player.feats) : [], tutorialDone: !!this.me.tutorialDone, tutorialSkipped: this.me.tutorialSkipped, bossSeen: local.load(bossSeenKey(this.bossClock().week)) === true, bestSeen: local.load('best-seen-night') === nightNumber(Date.now()), tonightWon: this.me.won, score: this.mine?.score ?? null,
      assignedNight: this.me.assignedNight ?? null, activeNight: this.me.assignedNight ?? nightNumber(Date.now()),
    } };
  }

  async completeTutorial(): Promise<void> {
    this.me = { ...this.me, tutorialDone: true, tutorialSkipped: false, tutorialPending: false };
    this.keep();
  }
  private me: Standing = { streak: 0, stars: 0, tonight: 0, tried: false, won: false, fresh: local.load('played') === null, wins: 0, level: 0, got: 0, bit: 0, seen: 0, lost: 0, ...MockApi.kept() };
  private winKey(): string {
    const assigned = this.me.assignedNight;
    return assigned && assigned !== nightNumber(Date.now()) ? `win:${assigned}` : 'win';
  }
  private win(): Run | null {
    const w = local.load<Run>(this.winKey());
    return w && this.me.won && w.night === (this.me.assignedNight ?? nightNumber(Date.now())) ? w : null;
  }
  /** What was kept from before, with a new night's own things cleared (and the streak, once a night's been missed). */
  private static kept(): Partial<Standing> {
    const was = local.load<Standing & { night?: number; held?: number }>('me');
    if (!was) return {};
    const tonight = nightNumber(Date.now());
    if (was.night === tonight) return was;
    const on = was.held === tonight - 1;
    return { ...was, ...(was.assignedNight ? {} : { tonight: 0, tried: false, won: false }), streak: on ? was.streak : 0, lost: on ? 0 : was.streak >= 2 ? was.streak : (was.lost ?? 0) };
  }
  private keep(): void {
    const night = nightNumber(Date.now());
    const held = this.me.won && (this.me.assignedNight ?? night) === night ? night : local.load<{ held?: number }>('me')?.held;
    local.save('me', { ...this.me, night, ...(held === undefined ? {} : { held }) });
    const best = local.load<number>('best-night-streak') ?? 0;
    if (this.me.streak > best) local.save('best-night-streak', this.me.streak);
  }
  /** Your row on tonight's board, kept through a reload (as the server keeps it). */
  private get mine(): BoardRow | null {
    const m = local.load<{ night: number; row: BoardRow }>('board-mine');
    return m?.night === nightNumber(Date.now()) ? m.row : null;
  }
  private set mine(row: BoardRow | null) {
    local.save('board-mine', row ? { night: nightNumber(Date.now()), row } : null);
  }
  private saved: SavedRun[] = local.load<SavedRun[]>('saved-runs') ?? [];

  async init(): Promise<InitResponse> {
    return { admin: import.meta.env.DEV, userName: 'mock-user', postId: null, me: { ...this.me, bestSeen: local.load('best-seen-night') === nightNumber(Date.now()), daysPlayed: (local.load<number[]>('days-played') ?? []).length, buildDays: (local.load<number[]>('days-played') ?? []).filter(day => day !== nightNumber(Date.now())).length }, post: this.openedChallenge(), variant: 0, vote: this.votes, win: this.win(), make: this.makeInfo(), designs: local.load('designs') ?? {} };
  }

  /** (?challenge=<id> opens that challenge, as its post does; ?challenge=demo is a made-up one) */
  private openedChallenge(): InitResponse['post'] {
    const id = new URLSearchParams(location.search).get('challenge');
    if (!id) return null;
    return { kind: 'challenge', night: nightNumber(Date.now()), challenge: { id, by: '', name: '', zombies: [], ways: 0, kit: [], wins: 0 } };
  }

  async run(r: RunRequest): Promise<RunResponse | null> {
    if (r.run.night !== (this.me.assignedNight ?? nightNumber(Date.now()))) return null;
    const days = local.load<number[]>('days-played') ?? [];
    const calendar = nightNumber(Date.now());
    if (!days.includes(calendar)) local.save('days-played', [...days, calendar]);
    const first = r.stage === 'end' && !this.me.tried && !r.veteran && !r.peeked;
    const res = playRun(r.run);
    if (r.stage === 'end') {
      if (res.outcome === 'won') local.save(this.winKey(), r.run);
      const stars = r.veteran ? 0 : starsForRun(r.run, res);
      const wins = this.me.wins + (res.outcome === 'won' && !this.me.won ? 1 : 0);
      const gain = Math.max(0, stars - this.me.tonight);
      const found = wins > this.me.wins ? rewardFor(this.me, this.me.wins, stars) : this.me;
      this.me = { ...this.me, wins, ...found, daysPlayed: (local.load<number[]>('days-played') ?? []).length, buildDays: days.filter(day => day !== calendar).length, level: levelFor(found.got), streak: r.run.night === calendar && res.outcome === 'won' && !this.me.won ? this.me.streak + 1 : this.me.streak, stars: this.me.stars + gain, tonight: this.me.tonight + gain, tried: true, won: this.me.won || res.outcome === 'won', fresh: false };
      if (r.run.night === calendar && res.outcome === 'won' && !r.veteran && ((!r.peeked && !this.mine) || (r.rankedRerun && (!this.mine || this.mine.score < scoreFor(res, r.run.left, r.run.level))))) this.mine = { by: 'mock-user', score: scoreFor(res, r.run.left, r.run.level), size: res.size, seconds: res.seconds, me: true };
    }
    this.keep();
    return { ok: true, first, me: this.me };
  }

  async share(run: Run): Promise<ShareResponse> {
    const saved: SavedRun = { id: `mock${Math.random().toString(36).slice(2, 10)}`, by: 'mock-user', run, result: playRun(run) };
    this.saved = [saved, ...this.saved].slice(0, 10);
    local.save('saved-runs', this.saved);
    return { ok: true, id: saved.id };
  }

  async watchList(): Promise<WatchList> {
    const items: WatchItem[] = this.saved.map((s) => ({
      id: s.id,
      by: s.by,
      night: s.run.night,
      outcome: s.result.outcome,
      killed: s.result.killed,
      spawned: s.result.spawned,
      size: s.result.size,
      seconds: s.result.seconds,
      stars: starsForRun(s.run, s.result),
      build: s.run.build,
    }));
    return { ok: true, items };
  }

  async getRun(id: string): Promise<GotRun> {
    const saved = this.saved.find((s) => s.id === id);
    return saved ? { ok: true, saved } : { ok: false, reason: 'That build is gone.' };
  }

  async board(): Promise<Board> {
    // (a few made-up players, so there's something to look at)
    const fake: BoardRow[] = FAKE_SCORES.map((score, i) => ({ by: `mock_player_${i + 1}`, score, size: 34 + i * 2, seconds: 42 + i }));
    const mine = this.mine;
    const rows = [...fake, ...(mine ? [mine] : [])].sort((a, b) => b.score - a.score);
    const at = mine ? rows.indexOf(mine) + 1 : 0;
    const stars: BoardRow[] = [21, 18, 17, 15, 11, 9, 8, 6, 4].map((score, i) => ({ by: `mock_player_${i + 3}`, score }));
    return { ok: true, night: nightNumber(Date.now()), tonight: rows.slice(0, 10), stars, mine: { tonight: mine ? { rank: at, of: rows.length, score: mine.score } : null, stars: null } };
  }

  // (a field made up as a crowd would leave it, with the player's own kept in this browser; ?boss=raid: it's come)
  async boss(): Promise<Boss | null> {
    const { bossName, bossSkin, crowd } = await import('@shared/boss');
    const night = nightNumber(Date.now());
    const clock = this.bossClock();
    const { week, variant, due } = clock;
    let seed = week * 7919;
    const names = ['wire_wren', 'night_owl', 'saw_smith', 'tess_la', 'old_gus', 'lever_lou'];
    const parts: BossTile[] = crowd(clock.last ? 0 : 90, () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)).map((p, i) => ({ ...p, by: names[i % names.length] as string }));
    const mine = (local.load<{ week: number; night: number; x: number; y: number; type: string }[]>('boss') ?? []).filter((m) => m.week === week);
    for (const m of mine) {
      const there = parts.find((p) => p.x === m.x && p.y === m.y);
      if (there) there.n++;
      else parts.push({ x: m.x, y: m.y, type: m.type, n: 1, by: 'mock-user' });
    }
    const edits = local.load<Record<string, BossTile | null>>(`boss-edits:${week}`) ?? {};
    for (const [key, tile] of Object.entries(edits)) {
      const index = parts.findIndex(p => `${p.x},${p.y}` === key);
      if (index >= 0) parts.splice(index, 1);
      if (tile) parts.push(tile);
    }
    const forced = new URLSearchParams(location.search).get('boss') === 'raid';
    const come = night === due || forced;
    const claimed = (local.load<string[]>('skins') ?? []).includes(bossSkin(week));
    return {
      ok: true,
      week,
      night,
      raidNight: forced ? night : due,
      variant,
      name: bossName(variant),
      parts,
      players: (clock.last ? 0 : 47) + (mine.length ? 1 : 0),
      mine: mine.length,
      seen: local.load<boolean>(bossSeenKey(week)) ?? undefined,
      given: mine.some((m) => m.night === night),
      raid: come ? { week, variant, name: bossName(variant), parts, players: 48, outcome: bossOutcome(week, parts, variant), mine: Math.max(1, mine.length), claimed } : clock.last ?? null,
    };
  }

  private bossClock(): { week: number; variant: number; due: number; last?: BossRaid } {
    const night = nightNumber(Date.now());
    const clock = local.load<{ week: number; variant: number; due: number; last: BossRaid }>('boss-clock');
    if (clock) {
      const elapsed = Math.max(0, Math.ceil((night - clock.due) / WEEK_NIGHTS));
      return { ...clock, week: clock.week + elapsed, due: clock.due + elapsed * WEEK_NIGHTS };
    }
    const week = weekOf(night);
    return { week, variant: week, due: raidNight(week) };
  }

  async startBoss(week: number): Promise<BossRaid> {
    if (!import.meta.env.DEV) throw new Error('Access denied.');
    const clock = this.bossClock();
    if (clock.last?.week === week) return clock.last;
    const field = await this.boss();
    if (!field || field.week !== week) throw new Error('The weekly build changed. Try again.');
    const raid: BossRaid = { ...field, test: 'reward', outcome: bossOutcome(week, field.parts, clock.variant), mine: Math.max(1, field.mine), claimed: false };
    local.save('boss-clock', { week: week + 1, variant: clock.variant, due: nightNumber(Date.now()) + WEEK_NIGHTS, last: raid });
    return raid;
  }

  async editBoss(edit: BossEdit): Promise<BossGive> {
    if (!import.meta.env.DEV) return { ok: false, reason: 'Access denied.' };
    const field = await this.boss();
    if (!field) return { ok: false, reason: 'Could not load the boss build.' };
    if (field.night === field.raidNight) return { ok: false, reason: 'The raid has started.' };
    const result = bossEditTile(edit, field.week, field.parts.find(p => p.x === edit.x && p.y === edit.y), 'mock-user');
    if (!result.ok) return result;
    const key = `boss-edits:${field.week}`;
    const edits = local.load<Record<string, BossTile | null>>(key) ?? {};
    local.save(key, { ...edits, [`${edit.x},${edit.y}`]: result.tile });
    return { ok: true, boss: (await this.boss()) as Boss };
  }

  async markBestSeen(): Promise<void> {
    this.me = { ...this.me, bestSeen: true };
    local.save('best-seen-night', nightNumber(Date.now()));
    this.keep();
  }

  async markBossSeen(week: number, watched = false): Promise<void> {
    if (!watched) local.save(bossSeenKey(week), true);
  }

  async giveBoss(x: number, y: number, type: string): Promise<BossGive> {
    const { bossSpot } = await import('@shared/boss');
    const night = nightNumber(Date.now());
    const b = (await this.boss()) as Boss;
    if (!this.me.won) return { ok: false, reason: 'Hold tonight first.' };
    if (b.night === b.raidNight) return { ok: false, reason: 'The raid has started.' };
    if (b.given) return { ok: false, reason: "You've added yours tonight." };
    const there = b.parts.find((q) => q.x === x && q.y === y);
    if (there && !bossBoostable(there)) return { ok: false, reason: 'That part is at its limit.' };
    if (!bossSpot(b.parts, x, y, there ? there.type : type)) return { ok: false, reason: "That can't go there." };
    const editsKey = `boss-edits:${b.week}`;
    const edits = local.load<Record<string, BossTile | null>>(editsKey) ?? {};
    const key = `${x},${y}`;
    if (key in edits) local.save(editsKey, { ...edits, [key]: there ? { ...there, n: there.n + 1 } : { x, y, type, n: 1, by: 'mock-user' } });
    local.save('boss', [...(local.load<unknown[]>('boss') ?? []), { week: b.week, night, x, y, type: there ? there.type : type }]);
    return { ok: true, boss: (await this.boss()) as Boss };
  }

  async claimBoss(testWeek?: number): Promise<void> {
    const { bossSkin, weekOf } = await import('@shared/boss');
    local.save('skins', [...new Set([...(local.load<string[]>('skins') ?? []), bossSkin(testWeek ?? weekOf(nightNumber(Date.now())))])]);
  }

  async profile(name?: string): Promise<Profile | null> {
    const own = !name || name === 'mock-user';
    const skins = local.load<string[]>('skins') ?? [];
    if (own)
      return {
        ok: true,
        name: 'mock-user',
        skin: skins[skins.length - 1] ?? '',
        feats: { badgeOverrides: local.load<Record<string, boolean>>('badge-overrides') ?? {}, partsFound: this.me.got, wins: this.me.wins, streak: this.me.streak, best: Math.max(this.me.streak, local.load<number>('best-night-streak') ?? 0), stars: this.me.stars, furthest: this.me.won ? nightNumber(Date.now()) : 0, daysPlayed: (local.load<number[]>('days-played') ?? []).length, level: this.me.level, bosses: skins.map((s) => Number(s.slice(4))), challenges: Object.keys(local.load('challenge-won') ?? {}).length },
      };
    const k = [...name].reduce((a, c) => a + c.charCodeAt(0), 0);
    return { ok: true, name, skin: k % 3 ? '' : 'boss1', feats: { wins: k % 9, streak: k % 5, best: (k % 5) + 2, stars: k % 19, furthest: 1 + (k % 2), level: k % 6, bosses: k % 3 ? [] : [1] } };
  }

  async mourned(): Promise<void> {
    this.me = { ...this.me, lost: 0 };
    this.keep();
  }

  async opened(n: number): Promise<void> {
    this.me = { ...this.me, seen: Math.max(this.me.seen, n) };
    this.keep();
  }

  private votes: VoteInfo = { night: nightNumber(Date.now()) + 1, leads: leadsFor(nightNumber(Date.now()) + 1), ...MockApi.voted() };
  /** (one vote a night, kept over reloads as the server would) */
  private static voted(): { counts: [number, number, number]; mine: number | null } {
    const was = local.load<{ night: number; mine: number }>('vote');
    const counts: [number, number, number] = [14, 22, 9];
    if (was?.night !== nightNumber(Date.now()) + 1) return { counts, mine: null };
    counts[was.mine as 0 | 1 | 2]++;
    return { counts, mine: was.mine };
  }
  async vote(choice: number): Promise<VoteInfo | null> {
    const counts = [...this.votes.counts] as [number, number, number];
    if (this.votes.mine !== null) return this.votes;
    counts[choice as 0]++;
    local.save('vote', { night: this.votes.night, mine: choice });
    return (this.votes = { ...this.votes, counts, mine: choice });
  }

  /** (the mock player leads once they've won tonight) */
  private makeInfo(): MakeInfo {
    const night = nightNumber(Date.now()) + 1;
    const mine = local.load<{ night: number; made: MakeInfo['mine'] }>('made');
    // (as on the server: only tonight's #1 makes tomorrow; the admin panel's score moves mock-user on or off it)
    return { night, can: (this.mine?.score ?? -1) > Math.max(...FAKE_SCORES), mine: mine?.night === night ? mine.made : null };
  }
  async make(design: Design): Promise<MakeInfo | null> {
    const info = this.makeInfo();
    const d = info.can && checkDesign(design, homeOf(info.night));
    if (!d) return null;
    const made = { by: 'mock-user', design: d };
    local.save('made', { night: info.night, made });
    return { ...info, mine: made };
  }

  /** (the dev server: challenges are kept in this browser, with a made-up crowd of winners, and your own wave counts only as the maker's own) */
  private challenges(): Record<string, ChallengeInfo> { return { demo: DEMO_CHALLENGE, ...local.load<Record<string, ChallengeInfo>>('challenges') }; }
  async challenge(id: string): Promise<ChallengeInfo | null> {
    const c = this.challenges()[id];
    return c ? { ...c, wins: this.base(id) + (local.load<Record<string, number>>('challenge-won')?.[id] ? 1 : 0) } : null;
  }
  private base(id: string): number { return 2 + ([...id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 20); }
  async makeChallenge(ch: Challenge): Promise<{ ok: true; id: string; url: string } | { ok: false; reason: string }> {
    const c = checkChallenge(ch);
    if (!c.ok) return { ok: false, reason: c.reason };
    const id = `mock${Math.random().toString(36).slice(2, 8)}`;
    local.save('challenges', { ...local.load<Record<string, ChallengeInfo>>('challenges'), [id]: { id, by: 'mock-user', ch: c.ch, wins: 0 } });
    return { ok: true, id, url: `${location.origin}/?challenge=${id}` };
  }
  async challengeRun(id: string, run: ChallengeRun): Promise<ChallengeRunResponse | null> {
    const info = this.challenges()[id];
    const clean = info && cleanChallengeRun(run, info.ch);
    if (!info || !clean) return null;
    const r = playChallenge(info.ch, clean);
    const wins = this.base(id);
    if (r.outcome !== 'won') return { ok: true, outcome: 'lost', wins };
    if (info.by === 'mock-user') return { ok: true, outcome: 'won', own: true, n: null, wins };
    const mine = local.load<Record<string, number>>('challenge-won') ?? {};
    const had = Object.keys(mine).length;
    const n = mine[id] ?? wins + 1;
    local.save('challenge-won', { ...mine, [id]: n });
    const won = Object.keys({ ...mine, [id]: n }).length;
    return { ok: true, outcome: 'won', own: false, n, wins: Math.max(wins + 1, n), won, ...(had < CHALLENGER_AT && won >= CHALLENGER_AT ? { badge: true as const } : {}) };
  }

  async sendLink(id: string): Promise<void> {
    console.info('share sheet for', id);
  }

  async open(url: string): Promise<void> {
    console.info('open', url);
  }

  async openedTo(): Promise<string | null> {
    return new URLSearchParams(location.search).get('watch');
  }
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return (await res.json()) as T;
}

function postJson(url: string, body: unknown): Promise<Response> {
  return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
}

/**
 * Picks the API: `?api=mock` or `?api=reddit` forces one; otherwise the dev server
 * uses the mock and a production build (what Devvit serves) uses the real one.
 */
export function createApi(): ApiClient {
  const forced = new URLSearchParams(location.search).get('api');
  if (forced === 'mock') return new MockApi();
  if (forced === 'reddit') return new RedditApi();
  return import.meta.env.DEV ? new MockApi() : new RedditApi();
}

/** Small typed localStorage helpers for mock-mode persistence. */
export const local = {
  load<T>(key: string): T | null {
    try {
      const raw = localStorage.getItem(`holdout:${key}`);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  },
  save(key: string, value: unknown): void {
    try {
      localStorage.setItem(`holdout:${key}`, JSON.stringify(value));
    } catch {
      // Storage full or blocked (private mode): persistence is best-effort.
    }
  },
};
