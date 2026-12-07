import type { Found } from '../unlocks';
// Request/response shapes shared by the client and the Devvit server.

import type { Feats } from '../badges';
import type { BossPart } from '../boss';
import type { Run, RunResult } from '../run';
import type { Contraption } from './build';

export type ApiMode = 'mock' | 'reddit';

/** What the post is, beside tonight's game: last night's results, or its Build of the Day. */
export interface PostInfo {
  kind: 'report' | 'best' | 'boss' | 'challenge';
  night: number;
  report?: NightReport;
  /** An open challenge's post: what the card shows, and which one it opens. */
  challenge?: ChallengePost;
  /** A boss post: who's coming, and what the town built for it. */
  boss?: { name: string; week: number; players: number; parts: number };
}

/** What an open challenge's post carries (small: it's the post's data). */
export interface ChallengePost {
  id: string;
  by: string;
  name: string;
  place?: string;
  zombies: { type: string; count: number }[];
  /** How many ways in. */
  ways: number;
  /** The most of the kit, with counts. */
  kit: { type: string; n: number }[];
  /** How many have won it, when it was posted. */
  wins: number;
}

/** POST /api/challenge/:id/run: how a raid on it went. */
export interface ChallengeRunResponse {
  ok: boolean;
  outcome?: 'won' | 'lost';
  /** The player's own wave: cleared, but it doesn't count. */
  own?: boolean;
  /** Which win it is, with them being that one (null: it didn't count). */
  n?: number | null;
  /** How many have won it. */
  wins?: number;
  /** How many open challenges they've won now. */
  won?: number;
  /** This win earned the Challenger badge. */
  badge?: true;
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
/** Making tomorrow: whether they may (they hold tonight's top score), and what they've made. */
export interface MakeInfo {
  night: number;
  can: boolean;
  mine: import('../design').Made | null;
}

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
  /** Last night's best build has been shown to them tonight. */
  bestSeen?: boolean;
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
  /** Nights players made: tonight's and last night's, by number. */
  designs?: Record<number, import('../design').Made>;
  make?: MakeInfo | null;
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
  bestSeen?: boolean;
  /** Tonight's score on the leaderboard (null: not on it). */
  score?: number | null;
  assignedNight?: number | null;
  activeNight?: number;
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
  night: number;
  /** What was built (for its picture in the list). */
  build?: Contraption;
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
  /** The night was made by a player: their design. */
  made?: import('../design').Made;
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
  /** They've watched the raid that's showing (`raid`). */
  watched?: boolean;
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

export interface BoardRow {
  by: string;
  /** Points tonight, or stars in all. */
  score: number;
  size?: number;
  seconds?: number;
  me?: boolean;
  /** One of the house's own crews (not a player). */
  house?: boolean;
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
