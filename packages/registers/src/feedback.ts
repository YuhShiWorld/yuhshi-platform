// YuhFeedback (B26, LOCKED; owner 2026-12-17; registers/feedback.v1.json): feedback for every part of YuhShi, seen only
// by YuhShi staff. Shared by the API, the app, the Console and the site.
import feedbackRegister from '../../../registers/feedback.v1.json';

export const feedback = feedbackRegister;
export type FeedbackKind = (typeof feedbackRegister.kinds)[number]['id'];
export type FeedbackStatus = (typeof feedbackRegister.statuses)[number];
export const FEEDBACK_KINDS: readonly string[] = feedbackRegister.kinds.map((k) => k.id);
export const SERVICES: readonly string[] = feedbackRegister.services.map((s) => s.id);

/** The service a screen belongs to; anything not listed counts as YuhShi overall. */
export function serviceFor(screen: string | null | undefined): string {
  if (!screen) return 'yuhshi';
  return feedbackRegister.services.find((s) => s.screens.includes(screen))?.id ?? 'yuhshi';
}

/** Where a kind goes besides the staff desk (the translation board, the accessibility owner), if anywhere. */
export function routeFor(kind: string): string | null {
  return (feedbackRegister.kinds.find((k) => k.id === kind) as { route?: string } | undefined)?.route ?? null;
}

export const ratingWord = (stars: number) => (feedbackRegister.ratings.words as Record<string, string>)[String(stars)] ?? '';

/** Staff splits: a group smaller than 5 is hidden, so nobody can be picked out. */
export const groupShown = (n: number) => n >= feedbackRegister.ratings.groupsFrom;

/** May YuhShi ask "Rate this" now? Never during calls or videos, on money, PIN or sign-in screens, in the first 7 days, in quiet hours, more than weekly or twice for a feature. */
export function mayAskRating(o: { screen: string; feature: string; accountAgeDays: number; usedMinutes: number; lastAskedAt: number | null; askedFeatures: readonly string[]; never: boolean; quietHours: boolean; now: number }): boolean {
  const P = feedbackRegister.prompts;
  if (o.never || o.quietHours) return false;
  if (P.never.includes(o.screen)) return false;
  if (o.accountAgeDays < P.notInFirstDays) return false;
  if (o.usedMinutes < P.afterUseMinutes) return false;
  if (o.askedFeatures.includes(o.feature)) return false;
  if (o.lastAskedAt !== null && o.now - o.lastAskedAt < P.atMostEveryDays * 86_400_000) return false;
  return true;
}

/** A screenshot is never taken from payment, PIN, Wallet or sign-in screens. */
export const screenshotAllowed = (screen: string) => !feedbackRegister.screenshot.never.includes(screen);
