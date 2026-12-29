/** Exhibitions in the app (registers/exhibitions.v1.json): what the server sends, and which one is open or being made. */
import { idPrefixes } from '@yuhshi/contracts';
import type { Words } from '@yuhshi/i18n';
import type { Answer, ExhibitionReason } from '@yuhshi/registers/exhibitions';
import type { MarketSeller } from './market';
import type { Navigate } from './screens/Shell';
import { keepsThing, oneThing } from './thing-address';

export type Shot = { id: string; width: number; height: number };
export type Hung = { id: string; title: string; about: string; part: string; year: number | null; label: string; pictures: Shot[]; by: MarketSeller & { userId: string } };
export type ExhibitionView = { id: string; title: string; about: string; opens: string; closes: string | null; mine: boolean; by: MarketSeller & { userId: string }; works: Hung[] };
export type ExhibitionCard = { id: string; title: string; opens: string; closes: string | null; by: MarketSeller & { userId: string }; cover: { piece: string; picture: string } | null };
export type MyWork = { id: string; label: string; answer: Answer; title: string; gone: boolean; picture: string | null; mine: boolean; by: { userId: string; username: string | null; displayName: string | null } };
export type MyShow = { id: string; title: string; about: string; opens: string; closes: string | null; onSite: boolean; state: 'draft' | 'waiting' | 'approved' | 'returned'; reason: ExhibitionReason | null; note: string | null; at: string; now: 'coming' | 'open' | 'over' | 'few' | null; link: string | null; works: MyWork[] };
export type Asked = { id: string; piece: string; work: string; label: string; title: string; about: string; opens: string; closes: string | null; onSite: boolean; answer: Answer; by: { userId: string; username: string | null; displayName: string | null } };
export type MyExhibitions = { ageChecked: boolean; today: string; shows: MyShow[]; asked: Asked[]; saved?: string };
export type Found = { works: Array<{ id: string; title: string; part: string; picture: string }>; people: Array<{ userId: string; username: string | null; displayName: string | null }> };

let chosen: string | null = null;
let making: string | null = null;
keepsThing('explore.exhibition', oneThing(idPrefixes.exhibition, () => chosen, (id) => (chosen = id)));
keepsThing('explore.exhibition-edit', oneThing(idPrefixes.exhibition, () => making, (id) => (making = id)));
export const chosenExhibition = () => chosen;
export const madeExhibition = () => making;
export const keepMaking = (id: string | null): void => void (making = id);
export function openExhibition(nav: Navigate, id: string): void {
  chosen = id;
  nav.open('explore.exhibition');
}
/** One of yours; null: a new one. */
export function editExhibition(nav: Navigate, id: string | null): void {
  making = id;
  nav.open('explore.exhibition-edit');
}
export const showProblem = (w: Words, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('exb.offline') : (r.message ?? w.t('common.somethingWrong')));
const day = (w: Words, d: string) => w.date(`${d}T12:00:00.000Z`, { day: 'numeric', month: 'long', timeZone: 'UTC' });
/** "Open until 4 March", "Opens 10 January": days, never a countdown. */
export const whenOpen = (w: Words, x: { opens: string; closes: string | null }, today: string) => (x.opens > today ? w.t('exb.opens', { day: day(w, x.opens) }) : x.closes ? w.t('exb.until', { day: day(w, x.closes) }) : w.t('exb.open'));
export const pictureOf = (show: string, id: string, width = 640) => `/v1/exhibitions/${show}/pictures/${id}?w=${width}`;
