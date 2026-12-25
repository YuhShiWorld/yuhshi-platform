/** Portfolios in the app (registers/portfolios.v1.json): what the server sends, whose or which piece is open, and what a piece opens. */
import { idPrefixes, isId } from '@yuhshi/contracts';
import type { WordKey, Words } from '@yuhshi/i18n';
import type { PortfolioAudience, PortfolioReason, PortfolioThing } from '@yuhshi/registers/portfolios';
import { openCourse } from './learn-bus';
import { openListing } from './market';
import type { Navigate } from './screens/Shell';
import { openApp } from './store';
import { keepsThing, oneThing } from './thing-address';
import { requestWatch } from './viewer-bus';
import { openService } from './work';
import type { MarketSeller } from './market';

export type PieceShot = { id: string; width: number; height: number };
export type PieceView = { id: string; title: string; about: string; part: string; year: number | null; pictures: PieceShot[]; thing: { kind: PortfolioThing; id: string } | null };
export type PortfolioView = { userId: string; by: MarketSeller; mine: boolean; line: string; about: string; kinds: string[]; pieces: PieceView[] };
export type MyPiece = Omit<PieceView, 'pictures' | 'thing'> & { off: PortfolioReason | null; shown: boolean; pictures: Array<PieceShot & { shown: boolean }>; thing: { kind: PortfolioThing; id: string; title: string; open: boolean } | null };
export type MyPortfolio = { ageChecked: boolean; portfolio: { line: string; about: string; kinds: string[]; audience: PortfolioAudience; onSite: boolean; wordsOff: PortfolioReason | null; link: string | null }; pieces: MyPiece[]; added?: string };

let whose: string | null = null;
let piece: string | null = null;
keepsThing('discover.portfolio', oneThing(idPrefixes.user, () => whose, (id) => (whose = id)));
keepsThing('profile.piece', oneThing(idPrefixes.portfolioPiece, () => piece, (id) => (piece = id)));
export const chosenPortfolio = () => whose;
export const chosenPiece = () => piece;
export const keepPiece = (id: string | null): void => void (piece = id);
export function openPortfolio(nav: Navigate, userId: string): void {
  whose = userId;
  nav.open('discover.portfolio');
}
/** For places that don't know the shell, such as a person's sheet: the shell listens. */
let go: ((userId: string) => void) | null = null;
export const askPortfolio = (userId: string): void => go?.(userId);
export function onPortfolio(open: (userId: string) => void): () => void {
  go = open;
  return () => {
    if (go === open) go = null;
  };
}
/** One piece of yours; null: a new one. */
export function editPiece(nav: Navigate, id: string | null): void {
  piece = id;
  nav.open('profile.piece');
}
/** What is on YuhShi opens in its own service, with that service's rules. */
export function openThing(nav: Navigate, t: { kind: PortfolioThing; id: string }): void {
  if (t.kind === 'video') {
    requestWatch({ kind: 'video', id: t.id });
    nav.switchTo('discover');
  } else if (t.kind === 'listing') openListing(nav, t.id);
  else if (t.kind === 'app') openApp(nav, t.id);
  else if (t.kind === 'service') openService(nav, t.id);
  else openCourse(nav, t.id);
}
export const portfolioProblem = (w: Words, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('pf.offline') : (r.message ?? w.t('common.somethingWrong')));
export const thingWords = (w: Words, k: PortfolioThing) => w.t(`pf.on.${k}` as WordKey);
export const isUser = (id: string | null): id is string => !!id && isId(id, 'user');
