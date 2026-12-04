import type { Found } from '../unlocks';
// Request/response shapes shared by the client and the Devvit server.

import type { Feats } from '../badges';
import type { BossPart } from '../boss';
import type { Run, RunResult } from '../run';

export type ApiMode = 'mock' | 'reddit';

/** What the post is, beside tonight's game: last night's results, or its Build of the Day. */
export interface PostInfo {
  kind: 'report' | 'best';
  night: number;
  report: NightReport;
}

/** How a night went for everyone, by first tries. */
export interface NightReport {
  night: number;
  /** What the night was called. */
  name: string;
  held: number;
  overrun: number;
  /** Zombies killed, all told. */
  killed: number;
  /** The kind that got into the most houses, and how many. */
  deadliest: { type: string; n: number } | null;
  best: BestBuild | null;
}

export interface BestBuild {
  runId: string;
  by: string;
  score: number;
  size: number;
  seconds: number;
}

/** Tomorrow's vote: the kinds, how many for each, and the player's own (null: not voted). */
export interface VoteInfo {
  night: number;
  leads: [string, string, string];
  counts: [number, number, number];
  mine: number | null;
}

/** The player, so far. */
export interface Standing extends Found {
  daysPlayed?: number;
  buildDays?: number;
  adminRevision?: string;
  assignedNight?: number;
  /** Nights held in a row, up to the last one held (0 once a night's been missed). */
  streak: number;
  /** Stars in all, and the most for tonight. */
  stars: number;
  tonight: number;
  /** Tonight's first try is spent. */
  tried: boolean;
  /** Never played before. */
  fresh: boolean;
  /** The first-night tutorial was completed (older clients may omit this). */
  tutorialDone?: boolean;
  tutorialSkipped?: boolean;
  /** The administrator asked to replay onboarding on the next visit. */
  tutorialPending?: boolean;
  /** Tonight's been won (by any try), so its builds can be watched. */
  won: boolean;
  /** Nights won in all. */
  wins: number;
  /** The level their parts put them at (see unlocks.ts). */
  level: number;
  /** As far as they've seen in a chest (total percentage points across all blueprints). */
  seen: number;
  /** A streak that's just been lost (a night was missed), to be shown once (0: none). */
  lost: number;
}

export interface InitResponse {
  /** Set only by the server for the testing administrator. */
  admin?: boolean;
  /** Reddit username, or null when signed out. */
  userName: string | null;
  /** Post id the game is running in (null in mock mode). */
  postId: string | null;
  me?: Standing | null;
  /** Which of its three waves tonight turned out to be. */
  variant?: number;
  vote?: VoteInfo | null;
  /** The player's own win tonight, if they've won it: their best. */
  win?: Run | null;
  post?: PostInfo | null;
}

export type AdminResponse = { ok: true; me: Standing } | { ok: false; reason: string };
export interface ProgressEdit {
  stars: number;
  wins: number;
  streak: number;
  parts: number;
  partProgress?: Record<string, number>;
  badges?: Record<string, boolean>;
  earnedBadges?: string[];
  tutorialDone?: boolean;
  tutorialSkipped?: boolean;
  tonightWon?: boolean;
  bossSeen?: boolean;
  assignedNight?: number | null;
  activeNight?: number;
  duelsWon?: number;
  duelStreak?: number;
  duelBest?: number;
}
export type ProgressResponse = { ok: true; username: string; progress: ProgressEdit } | { ok: false; reason: string };

/** POST /api/run: how a raid began (its build), and then how it went. */
export interface RunRequest {
  run: Run;
  stage: 'start' | 'end';
  /** The build is the veteran's (or was made from it): no stars. */
  veteran: boolean;
  /** The veteran's build has been seen tonight: no first try. */
  peeked: boolean;
  rankedRerun?: boolean;
}

export interface RunResponse {
  ok: boolean;
  /** This was the first try, and it counts. */
  first: boolean;
  me: Standing | null;
}

/** One of the builds there are to watch. */
export interface WatchItem {
  id: string;
  by: string;
  outcome: 'won' | 'lost';
  killed: number;
  spawned: number;
  size: number;
  seconds: number;
  stars: number;
  /** A night's Build of the Day. */
  best?: boolean;
  /** How it stands as a challenge. */
  beaten: Beaten;
  night: number;
}

export interface WatchList {
  ok: boolean;
  /** Tonight's aren't shown yet: tonight has to be won first. */
  locked?: boolean;
  reason?: string;
  items: WatchItem[];
}

/** One saved run, to watch. */
export interface SavedRun {
  id: string;
  by: string;
  run: Run;
  result: RunResult;
  /** The veteran's build, or made from it (no stars). */
  veteran?: boolean;
  /** Who's beaten it: how many, and the smallest. */
  beaten?: Beaten;
}

/** A build as an open challenge, by everyone's first try at it. */
export interface Beaten {
  /** How many tried, and how many beat it (held with the same kit and fewer pieces). */
  tries: number;
  n: number;
  /** The best of those who beat it, by points. */
  best: { by: string; size: number; score: number } | null;
  /** The player's own first try, if it's spent. */
  mine?: 'won' | 'lost';
}

/** POST /api/beat: a try at someone's build, with their kit. */
export interface BeatResponse {
  ok: boolean;
  /** This raid beat it. */
  beaten: boolean;
  /** It was their first try, so it counts. */
  first: boolean;
  stats: Beaten | null;
  /** It settled a challenge sent to them. */
  duel?: { won: boolean; streak: number };
}

/** A tile of the boss's field: the part there, how many went into it, and who put it down. */
export interface BossEdit {
  week: number;
  x: number;
  y: number;
  before: { type: string; n: number } | null;
  part: { type: string; n: number } | null;
}
export interface BossTile extends BossPart {
  by: string;
}
/** A boss's raid that's come, and what came of it. */
export interface BossRaid {
  variant?: number;
  test?: 'preview' | 'reward';
  week: number;
  name: string;
  parts: BossTile[];
  players: number;
  outcome: 'won' | 'lost';
  /** How many parts the player put in, and whether they've had what it left. */
  mine: number;
  claimed: boolean;
}
/** GET /api/boss: the week's shared build. */
export interface Boss {
  variant?: number;
  seen?: boolean;
  ok: boolean;
  week: number;
  night: number;
  raidNight: number;
  name: string;
  parts: BossTile[];
  players: number;
  mine: number;
  /** The player's added theirs tonight. */
  given: boolean;
  raid: BossRaid | null;
}
/** POST /api/boss: added, or why not. */
export interface BossGive {
  ok: boolean;
  reason?: string;
  boss?: Boss;
}
/** GET /api/profile: a player, and all they've done. */
export interface Profile {
  ok: boolean;
  name: string;
  avatar?: string;
  feats: Feats;
  /** The house they show ('': the usual one). */
  skin: string;
}

/** Someone to challenge: a player who's played (or is looked up), and whether they've held tonight. */
export interface StreetRow {
  name: string;
  held: boolean;
  size?: number;
  /** A challenge of the player's to them, tonight, and how it stands. */
  sent?: 'open' | 'won' | 'lost';
  /** Their Reddit avatar, if they have one. */
  avatar?: string;
  /** What a boss left them, if they show it. */
  skin?: string;
}
export interface Street {
  ok: boolean;
  rows: StreetRow[];
}
/** POST /api/duel: sent, or why not. */
export interface DuelResponse {
  ok: boolean;
  reason?: string;
}
/** A challenge waiting for the player: someone's win tonight, to be beaten. */
export interface DuelIn {
  id: string;
  by: string;
  size: number;
  /** They've said not now to it: it isn't put to them again. */
  later?: boolean;
}
/** One of the player's own that's been decided. */
export interface DuelNews {
  id: string;
  who: string;
  won: boolean;
  streak: number;
}
/** The player's challenges: what's waiting, what's been decided, and their record. */
export interface Duels {
  open: DuelIn[];
  news: DuelNews[];
  won: number;
  lost: number;
  streak: number;
}

export interface BoardRow {
  by: string;
  /** Points tonight, or stars in all. */
  score: number;
  size?: number;
  seconds?: number;
  me?: boolean;
}

/** The leaderboard: tonight's points (each player's first win), and stars in all. */
export interface Board {
  ok: boolean;
  night: number;
  tonight: BoardRow[];
  stars: BoardRow[];
  /** Where the player is, from 1, and out of how many (null: not on it). */
  mine: { tonight: { rank: number; of: number; score: number } | null; stars: { rank: number; of: number; score: number } | null };
}

/** POST /api/share: posted, or why not (a line for the player). */
export interface ShareResponse {
  ok: boolean;
  reason?: string;
  /** The saved run others can watch. */
  id?: string;
  /** Where it was posted. */
  url?: string;
}

export interface PlayerReplay { night: number; variant: number; size: number }
export type PlayerReplays = { ok: true; by: string; raids: PlayerReplay[] } | { ok: false; reason: string };
