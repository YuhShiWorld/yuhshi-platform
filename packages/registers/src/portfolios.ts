import register from '../../../registers/portfolios.v1.json';

/** The rules of a portfolio (registers/portfolios.v1.json): a page of someone's best work, chosen by them one by one. */
export const portfolios = register;
export type PortfolioAudience = 'me' | 'connected' | 'everyone';
export type PortfolioThing = 'video' | 'listing' | 'app' | 'service' | 'course';
export type PortfolioReason = 'misleading' | 'contact' | 'not-theirs' | 'unkind' | 'unclear';
export const PORTFOLIO_THINGS = register.things as PortfolioThing[];
export const PORTFOLIO_AUDIENCES = register.audiences as PortfolioAudience[];
export type PieceDraft = { title: string; about: string; part: string; year: number | null };

/** Why a piece's words can't be kept, or null. Contact details are refused by the server's own check. */
export function pieceProblem(d: PieceDraft, thisYear: number): { field: keyof PieceDraft; why: 'short' | 'long' | 'year' } | null {
  const w = register.words;
  const n = (s: string) => [...s].length;
  if (n(d.title) < w.titleMin) return { field: 'title', why: 'short' };
  if (n(d.title) > w.titleMax) return { field: 'title', why: 'long' };
  if (n(d.part) > w.partMax) return { field: 'part', why: 'long' };
  if (n(d.about) > w.pieceMax) return { field: 'about', why: 'long' };
  if (d.year !== null && !(Number.isInteger(d.year) && d.year >= register.firstYear && d.year <= thisYear)) return { field: 'year', why: 'year' };
  return null;
}
/** Whether someone may see it, before blocks: the owner always, the others as the owner chose. */
export const mayLook = (audience: PortfolioAudience, viewer: { owner: boolean; connected: boolean }): boolean => viewer.owner || audience === 'everyone' || (audience === 'connected' && viewer.connected);
export const portfolioPath = (username: string): string => register.onSite.address.replace('{username}', username);
