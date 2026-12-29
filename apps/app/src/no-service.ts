/**
 * Allowed, but nothing brings alerts here (NOTICE 117): an Android phone without Google's services, or a browser whose
 * own alert service is missing or switched off. A line that failed for a moment is not that.
 */
export class NoAlertService extends Error {}
export function noAlertService(e: unknown): boolean {
  if (e instanceof NoAlertService) return true;
  const x = e as { name?: string; message?: string } | null;
  const said = String(x?.message ?? '');
  if (/connect|network|timed? ?out/i.test(said)) return false;
  // Android's own words (Firebase), and the one kind of failure browsers give (Push API).
  return /MISSING_INSTANCEID_SERVICE|SERVICE_NOT_AVAILABLE/.test(said) || x?.name === 'AbortError';
}
