/** Terms, Privacy Policy and Community Guidelines (registers/legal.v1.json; rule "legal-pages"): only words a lawyer approved, each version at its own address for good. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { siteFolder } from '@yuhshi/registers';
import register from '../../../registers/legal.v1.json';

export type LegalId = 'terms' | 'privacy' | 'guidelines';
export type Version = { from: string; approvedBy: string; approvedOn: string; changed: string[] };
export const legal = register;
const FOLDER = [join(process.cwd(), 'content/legal'), join(process.cwd(), 'apps/site/content/legal'), join(process.cwd(), '../site/content/legal')];

const docOf = (id: LegalId) => legal.documents.find((d) => d.id === id)! as { id: string; path: string; inForce: Version[] };
/** Newest first. */
export const versionsOf = (id: LegalId): Version[] => [...docOf(id).inForce].sort((a, b) => b.from.localeCompare(a.from));
/** The one that counts today, and the one that is coming. */
export function nowAndNext(all: readonly Version[], today: string): { now: Version | null; next: Version | null } {
  const sorted = [...all].sort((a, b) => a.from.localeCompare(b.from));
  return { now: sorted.filter((v) => v.from <= today).at(-1) ?? null, next: sorted.find((v) => v.from > today) ?? null };
}
export function wordsOf(id: LegalId, from: string): string | null {
  for (const f of FOLDER) if (existsSync(join(f, id, `${from}.md`))) return readFileSync(join(f, id, `${from}.md`), 'utf8');
  return null;
}
export const versionPath = (id: LegalId, from: string, lang: string) => `${siteFolder(lang)}${docOf(id).path}/${from}`;

/** What each will hold, in short, from what is built (never instead of the document). */
export const inShort: Record<LegalId, { title: string; lead: string; points: readonly string[] }> = {
  terms: {
    title: 'Terms',
    lead: 'What you can expect from YuhShi, and what YuhShi expects from you.',
    points: [
      'YuhShi is for adults. One person, one account.',
      'What you make stays yours. You only allow YuhShi to show it where you choose.',
      'You see the whole price before you pay. Nothing renews unless you switched that on.',
      'YuhShi never holds your money. Licensed partners do the paying.',
      'If a rule is broken, a person decides, you are told why, and you can ask someone else to look again.',
      'You can leave at any time and take your data with you.',
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    lead: 'What YuhShi knows about you, why, for how long, and how you stay in charge of it.',
    points: [
      'YuhShi never asks where you are, and never reads your contacts.',
      'Your data is never sold.',
      'Ads are chosen by the page, the country, the language and the subject, never by what we know about you.',
      'Your real name and your age check are never shown to anyone.',
      'Staff read a private message only after someone reports it, and every look is recorded.',
      'You can download everything about you, or delete your account.',
    ],
  },
  guidelines: {
    title: 'Community Guidelines',
    lead: 'How we treat each other on YuhShi, wherever we come from.',
    points: [
      'Be curious, not cruel. Nobody is a stereotype.',
      'Never anything that harms or sexualises a child. Ever.',
      'No threats, no hate, no bullying, no nudity.',
      'Never ask someone you met here for money, gifts or codes.',
      'Ask before you show someone else. A no is a full answer.',
      'What is sacred to people is shown only with their consent.',
    ],
  },
};
