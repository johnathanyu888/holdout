/** Testing access is granted from Reddit's authenticated server context. */
export const isTestingAdmin = (name: string | null | undefined): boolean => name?.toLowerCase() === 'sacred_fight';

export const ADMIN_ACTIONS = ['reset-tutorial', 'skip-tutorial', 'reset-tonight', 'reset-progression', 'unlock-parts'] as const;
export type AdminAction = typeof ADMIN_ACTIONS[number];

export const isAdminAction = (value: unknown): value is AdminAction => typeof value === 'string' && (ADMIN_ACTIONS as readonly string[]).includes(value);
