import register from '../../../registers/certificates.v1.json';

/** YuhAddon Certificate (registers/certificates.v1.json). Prices are in @yuhshi/contracts, never here. */
export const certificates = register;
export type CertificateKind = 'course' | 'language';
const M = register.milestones;

/** How many seconds of a language count: each finished YuhLesson once, at most `dayHours` for one day. */
export type Finished = { seconds: number; at: string | Date };
/**
 * The milestones someone has reached, oldest first, with the day each was reached; and how far they are now.
 * Lessons must come in the order they were finished.
 */
export function milestones(lessons: readonly Finished[]): { seconds: number; reached: Array<{ hours: number; at: string }>; next: number | null } {
  let total = 0;
  let day = '';
  let today = 0;
  const reached: Array<{ hours: number; at: string }> = [];
  for (const l of lessons) {
    const at = new Date(l.at).toISOString();
    if (at.slice(0, 10) !== day) {
      day = at.slice(0, 10);
      today = 0;
    }
    const counts = Math.max(0, Math.min(l.seconds, M.dayHours * 3600 - today));
    today += counts;
    total += counts;
    while (reached.length < M.hours.length && total >= M.hours[reached.length]! * 3600) reached.push({ hours: M.hours[reached.length]!, at });
  }
  return { seconds: total, reached, next: M.hours[reached.length] ?? null };
}

/** A certificate's name tidied, or null when it can't stand there: letters of any script, spaces, and . ’ ' - inside. */
export function certificateName(raw: unknown): string | null {
  const name = typeof raw === 'string' ? raw.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
  const n = [...name].length;
  return n >= register.name.min && n <= register.name.max && /^[\p{L}\p{M}][\p{L}\p{M} .’'-]*$/u.test(name) ? name : null;
}
