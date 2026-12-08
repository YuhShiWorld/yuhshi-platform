/**
 * Internal names (Names, Plain Words and Descriptions; Master Blueprint L1, L13).
 * They may appear in code, logs, runbooks and staff tools only — never in anything a user or
 * developer sees. Every public text passes through `findInternalNames` in CI.
 */
export const internalNames = ['YuhLedger', 'YuhStat', 'YuhControl', 'YuhReach'] as const;
export type InternalName = (typeof internalNames)[number];

const pattern = new RegExp(`\\b(${internalNames.join('|')})\\b`, 'gi');

/** Internal names found in a text (case-insensitive); empty when the text is safe to show. */
export function findInternalNames(text: string): string[] {
  return [...new Set((text.match(pattern) ?? []).map((m) => m.toLowerCase()))];
}

/** The official tagline (L11). One source string; never reworded. */
export const TAGLINE = 'The world, person to person.';

/** The fixed copyright line; the year is the visitor's local year, never stored. */
export function copyrightLine(year: number): string {
  return `© ${year} CruxOmni Group. All rights reserved. YuhShi is a product of CruxOmni Group.`;
}

/**
 * Milliseconds from `now` until local midnight on 1 January, so a page left open across New Year
 * changes its © year by itself (Master Blueprint L38). At least 1 second, so a timer never spins.
 */
export function msUntilNewYear(now: Date): number {
  const next = new Date(now.getFullYear() + 1, 0, 1, 0, 0, 0, 0);
  return Math.max(1000, next.getTime() - now.getTime());
}
