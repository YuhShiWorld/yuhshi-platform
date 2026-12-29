import { siteFolder } from '@yuhshi/registers';
import type { Shown } from '@yuhshi/registers/transparency';
import { publicFetch } from './addresses';

/** The twice-yearly report as YuhShi's server gives it: only approved words, only totals (registers/transparency.v1.json). */
type Line = { half: string; shownAt: string; changedAt: string | null };
export type Report = Line & { words: string; why: string | null; tables: Shown[] };
export const reportList = () => publicFetch<{ items: Line[]; next: { half: string; by: string } }>('/v1/public/transparency');
export const reportOne = (half: string) => publicFetch<{ report: Report }>(`/v1/public/transparency/${encodeURIComponent(half)}`);
export const reportPath = (half: string, lang: string) => `${siteFolder(lang)}/transparency/${half}`;
