/** Days the world shares (registers/world-days.v1.json): country opening days and city twin days. */
import register from '../../../registers/world-days.v1.json';

export const worldDays = register;
const DAY = 86_400_000;
const at = (date: string) => new Date(`${date}T00:00:00.000Z`).getTime();
/** Countries whose opening is being celebrated, the newest first. */
export function openingsNow(opened: Readonly<Record<string, string>>, today: string): Array<{ country: string; on: string }> {
  return Object.entries(opened)
    .filter(([, on]) => at(on) <= at(today) && at(today) - at(on) < register.opening.days * DAY)
    .map(([country, on]) => ({ country, on }))
    .sort((a, b) => b.on.localeCompare(a.on) || a.country.localeCompare(b.country));
}
/** Whether a date is today anywhere on earth: from UTC+14 to UTC-12. */
export const isTodaySomewhere = (date: string, now: Date) => now.getTime() >= at(date) - 14 * 3600_000 && now.getTime() < at(date) + DAY + 12 * 3600_000;
export const twinTopic = (a: string, b: string) => register.twin.topic.replace('{a}', a).replace('{b}', b).slice(0, 40);
/** A city's name: letters in any script, spaces, hyphens, apostrophes and full stops. */
export const cityName = (v: unknown): string | null => (typeof v === 'string' && v.trim().length >= 2 && v.trim().length <= register.twin.cityMax && /^[\p{L}\p{M}](?:[\p{L}\p{M} '’-]|\.(?= |$))*$/u.test(v.trim()) ? v.trim().replace(/\s+/g, ' ') : null);
/** A very long city name (Thiruvananthapuram) with a soft hyphen: divided there only where there is no room for it whole. */
export const divided = (name: string) => name.replace(/\p{L}{13,}/gu, (x) => x.replace(/(.{6,9}?[aeiouy])(?=.{4})/iu, '$1\u00AD'));
