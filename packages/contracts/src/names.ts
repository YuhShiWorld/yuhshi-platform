/**
 * Internal names (Names, Plain Words and Descriptions; Master Blueprint L1, L13).
 * They may appear in code, logs, runbooks and staff tools only — never in anything a user or
 * developer sees. Every public text passes through `findInternalNames` in CI.
 */
export const internalNames = [
  "YuhLedger",
  "YuhStat",
  "YuhControl",
  "YuhReach",
] as const;
export type InternalName = (typeof internalNames)[number];

const pattern = new RegExp(`\\b(${internalNames.join("|")})\\b`, "gi");

/** Internal names found in a text (case-insensitive); empty when the text is safe to show. */
export function findInternalNames(text: string): string[] {
  return [...new Set((text.match(pattern) ?? []).map((m) => m.toLowerCase()))];
}

/** The official tagline (L11). One source string; never reworded. */
export const TAGLINE = "The world, person to person.";

/** The fixed copyright line; the year is the visitor's local year, never stored. */
export function copyrightLine(year: number): string {
  return `© ${year} CruxOmni Group. All rights reserved. Yuhshi is a product of CruxOmni Group.`;
}
