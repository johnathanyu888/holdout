// What a player has to show for it, and the badges it earns.

import { ALL_FOUND, MAX_LEVEL } from './unlocks';

/** Open challenges won for the Challenger badge. */
export const CHALLENGER_AT = 3;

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
  /** The weeks whose boss they helped bring down. */
  bosses: number[];
  /** Nights they made that everyone played, and how many of the players beat them (0 to 1, on average). */
  made?: number;
  beatRate?: number;
  /** Open challenges they've won (one each). */
  challenges?: number;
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
  { id: 'parts', name: 'Every part', how: 'Find all the parts', icon: 'mortar', colour: '#5f6b76', got: (r) => r.partsFound === undefined ? r.level >= MAX_LEVEL : r.partsFound >= ALL_FOUND },
  { id: 'maker', name: 'Night maker', how: 'Make 5 nights everyone plays', icon: 'crusher', colour: '#b0843a', got: (r) => (r.made ?? 0) >= 5 },
  { id: 'fair', name: 'Fair fight', how: 'Make nights most players beat first try', icon: 'saw_blade', colour: '#4f86c6', got: (r) => (r.made ?? 0) >= 1 && (r.beatRate ?? 0) > 0.5 },
  { id: 'challenger', name: 'Challenger', how: `Win ${CHALLENGER_AT} open challenges`, icon: 'shield', colour: '#2f9ea0', got: (r) => (r.challenges ?? 0) >= CHALLENGER_AT },
  { id: 'boss', name: 'Giant killer', how: 'Help bring down a boss', icon: 'colossus', colour: '#7a3f38', got: (r) => r.bosses.length >= 1 },
];

export const badgeEarned = (b: Badge, r: Feats): boolean => r.badgeOverrides?.[b.id] ?? b.got(r);
export const badgesOf = (r: Feats): string[] => BADGES.filter((b) => badgeEarned(b, r)).map((b) => b.id);
