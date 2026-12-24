// Every email YuhShi sends (registers/emails.v1.json; Master Blueprint L39; build session M1).
import data from '../../../registers/emails.v1.json';
import { clockIn } from './push';

export interface EmailKind {
  id: string;
  area: string;
  send: 'must' | 'choose';
  choice?: string;
  sender: 'no-reply' | 'notifications' | 'receipts' | 'billing-sender' | 'bookings' | 'developers-sender' | 'updates';
  what: string;
  when: string;
  opens: string | null;
  by: string;
  keep?: boolean;
}
export interface LegalChange { id: string; what: 'terms' | 'privacy'; from: string; path: string }
export const emails = { ...data, emails: data.emails as EmailKind[], legal: data.legal as LegalChange[] };
export type EmailId = (typeof data.emails)[number]['id'];
export const emailKind = (id: string): EmailKind | undefined => emails.emails.find((e) => e.id === id);

export interface EmailPrefs {
  /** The choices switched off or on by the person; anything not here is as it starts. */
  choices: Record<string, boolean>;
  summaries: 'daily' | 'weekly' | 'never';
  /** Until when every "You choose" email waits; "always" until the person turns it back on. */
  pausedUntil: string | null;
  /** The two words every email shows, so a fake one stands out. */
  word: string | null;
}
const WORD = /^\p{L}[\p{L}\p{M}'’ -]*$/u;
/** What a person may use as a safety word: letters, at least 4, never a link or a number. */
export function safetyWord(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.normalize('NFC').replace(/\s+/g, ' ').trim();
  return s.length >= 4 && s.length <= emails.word.most && WORD.test(s) ? s : null;
}
/** The saved choices, with one change laid over them. Anything wrong keeps what was there. */
export function emailPrefs(saved: unknown, change: unknown = {}, now: Date = new Date()): EmailPrefs {
  const g = (x: unknown) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {});
  const s = g(saved);
  const c = g(change);
  const choices: Record<string, boolean> = {};
  for (const x of emails.choices) {
    const v = g(c.choices)[x.id] ?? g(s.choices)[x.id];
    if (typeof v === 'boolean') choices[x.id] = v;
  }
  const kind = (v: unknown) => (emails.summaries.includes(v as string) ? (v as EmailPrefs['summaries']) : null);
  const pause = emails.pauses.find((p) => p.id === c.pause);
  const until = c.pause === null ? null : pause ? (pause.days ? new Date(now.getTime() + pause.days * 86_400_000).toISOString() : 'always') : typeof s.pausedUntil === 'string' ? s.pausedUntil : null;
  return { choices, summaries: kind(c.summaries) ?? kind(s.summaries) ?? 'daily', pausedUntil: until, word: c.word === null ? null : (safetyWord(c.word) ?? safetyWord(s.word)) };
}
export const choiceOn = (p: Pick<EmailPrefs, 'choices'>, id: string): boolean => p.choices[id] ?? emails.choices.find((c) => c.id === id)?.on ?? false;
export const isPaused = (p: Pick<EmailPrefs, 'pausedUntil'>, now: Date): boolean => p.pausedUntil === 'always' || (!!p.pausedUntil && Date.parse(p.pausedUntil) > now.getTime());
/** 22:00 to 07:00 on the person's own clock: "You choose" emails wait until morning. */
export function isEmailQuiet(zone: string | null, now: Date): boolean {
  const { hour } = clockIn(zone, now);
  return hour >= emails.quietHours.from || hour < emails.quietHours.to;
}
/** Two words to start from. */
export const suggestWord = (random: () => number = Math.random): string => {
  const w = emails.word.suggest;
  const a = Math.floor(random() * w.length);
  const b = (a + 1 + Math.floor(random() * (w.length - 1))) % w.length;
  return `${w[a]} ${w[b]}`;
};
