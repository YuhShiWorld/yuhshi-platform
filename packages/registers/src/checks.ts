// Before anything is sent (rule "before-sending"): what has to be true, said in one way in the app, the Console and on yuhshi.com.

/**
 * One condition that isn't met. `error`: it can't be sent until this is right. `attention`: it can, after a yes. `warning`:
 * only said. `words` is what is wrong, `fix` what to do about it, `field` the box it is about.
 */
export type CheckLevel = 'error' | 'attention' | 'warning';
export type Check = { id: string; level: CheckLevel; words: string; fix: string; field?: string };
export const LEVELS: readonly CheckLevel[] = ['error', 'attention', 'warning'];

/** What still stops it: every error, and attention nobody has said yes to. */
export const stops = (checks: readonly Check[], seen: readonly string[] = []): Check[] => checks.filter((c) => c.level === 'error' || (c.level === 'attention' && !seen.includes(c.id)));
/** The worst first, in the order they were given. */
export const byLevel = <T extends Pick<Check, 'level'>>(checks: readonly T[]): T[] => LEVELS.flatMap((l) => checks.filter((c) => c.level === l));
