// What a player has to show for it, and the badges it earns.

import { ALL_FOUND, MAX_LEVEL } from './unlocks';

export interface Feats {
  /** Nights held in all, in a row now, and the most in a row. */
  wins: number;
  streak: number;
  best: number;
  stars: number;
  /** The furthest night held. */
  furthest: number;
  daysPlayed?: number;
  level: number;
  partsFound?: number;
  /** Challenges won and lost, in a row now, and the most in a row. */
  duelsWon: number;
  duelsLost: number;
  duelStreak: number;
  duelBest: number;
  /** The weeks whose boss they helped bring down. */
  bosses: number[];
  badgeOverrides?: Record<string, boolean>;
}

export interface Badge {
  id: string;
  name: string;
  /** How it's earned. */
  how: string;
  icon: string;
  colour: string;
  got(r: Feats): boolean;
}

export const BADGES: readonly Badge[] = [
  { id: 'first', name: 'First night', how: 'Hold a night', icon: 'home', colour: '#c48a2c', got: (r) => r.wins >= 1 },
  { id: 'three', name: 'Three in a row', how: 'Hold 3 nights running', icon: 'flame_vent', colour: '#c9583a', got: (r) => r.best >= 3 },
  { id: 'week', name: 'A full week', how: 'Hold 7 nights running', icon: 'battery', colour: '#3f8f6a', got: (r) => r.best >= 7 },
  { id: 'stars', name: 'Ten stars', how: 'Earn 10 stars', icon: 'spike_floor', colour: '#8a6fd0', got: (r) => r.stars >= 10 },
  { id: 'duel', name: 'First duel', how: 'Win a challenge', icon: 'saw_blade', colour: '#b8483a', got: (r) => r.duelsWon >= 1 },
  { id: 'duel3', name: 'Unbeaten', how: 'Win 3 challenges running', icon: 'tesla_coil', colour: '#3f6fb5', got: (r) => r.duelBest >= 3 },
  { id: 'parts', name: 'Every part', how: 'Find all the parts', icon: 'mortar', colour: '#5f6b76', got: (r) => r.partsFound === undefined ? r.level >= MAX_LEVEL : r.partsFound >= ALL_FOUND },
  { id: 'boss', name: 'Giant killer', how: 'Help bring down a boss', icon: 'colossus', colour: '#7a3f38', got: (r) => r.bosses.length >= 1 },
];

export const badgeEarned = (b: Badge, r: Feats): boolean => r.badgeOverrides?.[b.id] ?? b.got(r);
export const badgesOf = (r: Feats): string[] => BADGES.filter((b) => badgeEarned(b, r)).map((b) => b.id);
