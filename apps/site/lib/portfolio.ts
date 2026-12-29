/** Someone's portfolio on yuhshi.com (registers/portfolios.v1.json onSite): what YuhShi's server says while its owner has it there. */
import { cache } from 'react';
import type { PortfolioThing } from '@yuhshi/registers/portfolios';
import { publicFetch } from './addresses';

export type PublicPortfolio = {
  ok: true; moved?: string; index?: boolean;
  portfolio?: { username: string; displayName: string | null; line: string; about: string; kinds: string[]; pieces: Array<{ title: string; about: string; part: string; year: number | null; pictures: Array<{ id: string; width: number; height: number }>; on: PortfolioThing | null }> };
};
export const isUsername = (u: string) => /^[a-z0-9._]{2,30}$/.test(u);
export const portfolioFor = cache((username: string) => publicFetch<PublicPortfolio>(`/v1/public/people/${encodeURIComponent(username)}/portfolio`));
/** Where a piece is on YuhShi too; it opens there, never from this page. */
export const ON: Record<PortfolioThing, string> = { video: 'A video on YuhShi', listing: 'On YuhMarket', app: 'On YuhStore', service: 'On YuhWork', course: 'A YuhShi Course' };
