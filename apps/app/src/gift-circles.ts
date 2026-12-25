/** Gift Circles and the album of thanks (registers/gift-circles.v1.json): what the server answers, and the words the screens share. */
import type { WordKey, Words } from '@yuhshi/i18n';
import { giftCircles as R, type CircleProgress, type CircleReason } from '@yuhshi/registers/gift-circles';
import { idPrefixes } from '@yuhshi/contracts';
import type { Navigate } from './screens/Shell';
import { breakable, isolate } from './text-breaks';
import { keepsThing, oneThing } from './thing-address';

export type Person = { userId: string; username: string | null; displayName: string | null; country: string | null };
export type CircleLine = { id: string; gift: string; reason: CircleReason; state: 'open' | 'given' | 'ended'; receiver: Person | null; starter: Person | null; yours: boolean; joined: boolean; endsAt: string; progress: CircleProgress };
export type PutChoice = { n: number; points: number; amountMinor: number | null };
export type CircleView = CircleLine & { doneAt: string | null; people: Person[]; asked?: Person[]; mayAsk?: number; parts: number; mine: number; currency: string; balance: number; choices: PutChoice[] };
export type AlbumGift = { id: string; gift: string; circle: boolean; reason: CircleReason | null; at: string; from: Person[]; thanked: string | null };
export type AlbumThanks = { id: string; from: Person | null; words: string; gift: string; at: string };

let circle: string | null = null;
keepsThing('profile.gift-circle', oneThing(idPrefixes.giftSend, () => circle, (id) => (circle = id)));
/** The gift chosen in the shop to give together, for the sheet that begins a circle. */
let begin: string | null = null;
export function openCircle(nav: Navigate, id: string): void {
  circle = id;
  nav.open('profile.gift-circle');
}
export const chosenCircle = (): string | null => circle;
export function openCircles(nav: Navigate, gift: string | null = null): void {
  begin = gift;
  nav.open('profile.gift-circles');
}
/** Which side of the album a notice opens. */
let side: 'gifts' | 'thanks' = 'gifts';
export function openAlbum(nav: Navigate, which: 'gifts' | 'thanks' = 'gifts'): void {
  side = which;
  nav.open('profile.gift-album');
}
export const albumSide = () => side;
export const albumTaken = (): void => void (side = 'gifts');

export const chosenGift = (): string | null => begin;
export const giftTaken = (): void => void (begin = null);

export const nameOf = (w: Words, p: Person | null) => isolate(p?.displayName ?? (p?.username ? breakable(`@${p.username}`) : w.t('video.someone')));
/** A name that is a line of its own: it starts where the page's lines start, whatever its letters. */
export const nameLine = (w: Words, p: Person | null) => (w.dir === 'rtl' ? '\u200f' : '\u200e') + nameOf(w, p);
export const reasonWords = (w: Words, r: CircleReason) => w.t(`circle.for.${r}` as WordKey);
export const progressWords = (w: Words, p: CircleProgress) => w.t(`circle.is.${p}` as WordKey);
export const circleProblem = (w: Words, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('circle.offline') : (r.message ?? w.t('common.somethingWrong')));
/** One line under a circle in a list. */
export const circleState = (w: Words, c: CircleLine) => (c.state === 'given' ? w.t('circle.wasGiven') : c.state === 'ended' ? w.t('circle.wasEnded') : c.joined ? [progressWords(w, c.progress), w.t('circle.until', { date: w.date(c.endsAt, { day: 'numeric', month: 'short' }) })].join(' · ') : w.t('circle.asksYou', { name: nameOf(w, c.starter) }));
export const wordsMax = R.thanks.wordsMax;
