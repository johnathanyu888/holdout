import { playerDay } from '@shared/run';
import type { DayConfig } from '@shared/types/day';

/** All three beginner choices: lever, saws and walls. */
export const PRACTICE_PICKS = [0, 0, 0];

/** Practice needs its whole kit before the player makes their own draft choices. */
export const practiceDay = (base: DayConfig): DayConfig => playerDay(base, PRACTICE_PICKS, [], [], 0, 0);
