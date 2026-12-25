import type { Metadata } from 'next';
import { company, ORIGIN } from '@yuhshi/registers';
import { publicFetch } from './addresses';

/** YuhLetter as the public API gives it (registers/letter.v1.json; build session M1). */
export type LetterTopic = { id: string; name: string; about: string };
export type LetterStart = { topics: LetterTopic[]; days: string[]; hours: number[] };
export type LetterMine = { topics: string[]; lang: string; timeZone: string; day: string; hour: number };
export type LetterIssue = { at: string; note: string; day?: { title: string; words: string; label: string } | null; posts: { slug: string; title: string; summary: string; inShort: string[]; translated: boolean }[] };

export const letterStart = () => publicFetch<LetterStart>('/v1/public/letter');
export const letterMine = (key: string) => publicFetch<LetterMine>(`/v1/public/letter/mine?key=${encodeURIComponent(key)}`);
export const letterIssue = (id: string, lang: string) => publicFetch<LetterIssue>(`/v1/public/letter/issues/${encodeURIComponent(id)}?lang=${encodeURIComponent(lang)}`);

/** Pages reached from an email carry a private key: never listed, and the address is never passed on to another site. */
export const privateLetterPage = (title: string): Metadata => ({ metadataBase: new URL(ORIGIN), title: `${title} · YuhLetter · ${company.name}`, robots: { index: false, follow: false }, referrer: 'no-referrer' });
export const NOT_NOW = 'YuhShi can’t be reached right now. Try again in a moment.';
/** Every time zone, A to Z, and the one already chosen. */
export const timeZones = (chosen?: string): string[] => [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone'), ...(chosen ? [chosen] : [])])].sort();
