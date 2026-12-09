// YuhShi Now (owner, 2026-12-09; registers/now.v1.json): instant 1:1 video with strangers who both tapped it, through
// YuhShi's relay only, with gender-based matching in YuhPass Plus (both sides must agree; women-only free for women).
import nowRegister from '../../../registers/now.v1.json';

export const now = nowRegister;
export type Gender = (typeof nowRegister.gender.choices)[number];
export type GenderPreference = (typeof nowRegister.gender.preferences)[number];

export type Seeker = {
  userId: string;
  gender: Gender | null;
  /** What the person asked for; `anyone` when they didn't choose or may not. */
  wants: GenderPreference;
  /** Countries they asked for; empty means any. */
  countries: readonly string[];
  country: string | null;
  /** Language matching: the language they are learning and the ones they speak natively. */
  learning: string | null;
  speaks: readonly string[];
};

const fits = (want: GenderPreference, g: Gender | null): boolean => {
  if (want === 'anyone') return true;
  if (want === 'women') return g === 'woman';
  if (want === 'men') return g === 'man';
  return g === 'non-binary';
};

/**
 * Whether two people may be matched: never the same country, each one's countries met, each one's gender preference
 * met (both sides must agree), and, when either asked for a language exchange, each one's language met.
 */
export function canMatch(a: Seeker, b: Seeker): boolean {
  if (a.userId === b.userId) return false;
  if (a.country && b.country && a.country === b.country) return false;
  if (a.countries.length && (!b.country || !a.countries.includes(b.country))) return false;
  if (b.countries.length && (!a.country || !b.countries.includes(a.country))) return false;
  if (!fits(a.wants, b.gender) || !fits(b.wants, a.gender)) return false;
  if (a.learning && !b.speaks.includes(a.learning)) return false;
  if (b.learning && !a.speaks.includes(b.learning)) return false;
  return true;
}

/**
 * The gender preference a person may use: Plus for any choice; women-only is free for women on every plan (a safety
 * choice); nobody may use it in a country counsel hasn't cleared. Anything else falls back to `anyone`.
 */
export function allowedPreference(o: { asked: GenderPreference; gender: Gender | null; plus: boolean; country: string | null; preview?: boolean }): GenderPreference {
  const open = o.preview || (o.country !== null && (nowRegister.gender.openCountries as readonly string[]).includes(o.country));
  if (!open || o.asked === 'anyone') return 'anyone';
  if (o.asked === 'women' && o.gender === 'woman' && nowRegister.gender.womenOnlyFreeForWomen) return 'women';
  return o.plus ? o.asked : 'anyone';
}

/** Whether YuhShi Now is open to the public in a country: only when every part of the launch bar is met there. */
export function nowOpen(country: string | null): boolean {
  const s = nowRegister.launchBar.status as Record<string, boolean>;
  return Object.values(s).every(Boolean) && country !== null && (nowRegister.launchBar.openCountries as readonly string[]).includes(country);
}

/** New accounts' daily call cap (until trusted). */
export function dailyCallsLeft(o: { joinedAt: Date | string; callsToday: number; now: Date | string | number }): number | null {
  const c = nowRegister.safety.newAccountDailyCalls;
  const days = (new Date(o.now).getTime() - new Date(o.joinedAt).getTime()) / 86_400_000;
  if (days >= c.trustedAfterDays) return null;
  return Math.max(0, c.limit - o.callsToday);
}

/** The picture height for a call: 720p on Wi-Fi for Plus and above, 360p otherwise; 240p after heavy use, never cut off. */
export function callHeight(o: { plus: boolean; wifi: boolean; hoursToday: number; wantsHd?: boolean }): number {
  const q = nowRegister.quality;
  if (o.hoursToday >= q.heavyUse.afterHoursToday) return q.heavyUse.height;
  return o.plus && (o.wifi || o.wantsHd) ? q.plusAndAbove.height : q.free.height;
}

/** Whether to show the one ad between matches: Free only, never during a call, never before the first match. */
export function adBetweenMatches(o: { plus: boolean; inCall: boolean; matchesThisSession: number }): boolean {
  return !o.plus && !o.inCall && o.matchesThisSession > 0;
}
