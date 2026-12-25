/** A basic phone's number: found by a keyed hash, kept sealed, counted against the limits (registers/basic-phone.v1.json). */
import { randomBytes } from 'node:crypto';
import parsePhone from 'libphonenumber-js/max';
import { languageInfo, chooseableLanguages, words as wordsIn } from '@yuhshi/i18n';
import { newId } from '@yuhshi/contracts';
import { placeByCode } from '@yuhshi/registers';
import { basicPhone as R, plain, type BasicWant, type Say } from '@yuhshi/registers/basic-phone';
import { africasTalkingCalls, TextNotSent, type PostFetch } from '@yuhshi/providers';
import { creds, NoPartner, switchedOn, type PartnerContext } from '../partners';
import { partnersOn } from '../switches';
import { phoneHash } from '../sign-in';
import type { AppContext } from '../server';

export interface Num { e164: string; hash: string; country: string }
export interface Linked { user_id: string; phone_hash: string; phone_sealed: string; last2: string; country: string; lang: string; code_hash: string; tries: number; locked_until: string | Date | null; wants: (BasicWant | 'names')[]; linked_at: string | Date; used_at: string | Date; looked_at: string | Date; phrase_day: string | null }
export type Line = { country: string; way: 'dial' | 'text' | 'call'; number: string; partner: string; cost: 'free' | 'usual' };

export async function numberOf(ctx: AppContext, e164: string): Promise<Num | null> {
  const p = parsePhone(e164);
  return p?.country && p.isPossible() ? { e164, hash: await phoneHash(ctx.vault, e164), country: p.country } : null;
}
export const linkedTo = async (ctx: AppContext, hash: string): Promise<Linked | null> =>
  (await ctx.db.query<Linked>('SELECT b.* FROM basic_phones b JOIN users u ON u.id = b.user_id WHERE b.phone_hash = $1 AND u.frozen_at IS NULL', [hash]))[0] ?? null;

/** Languages a phone can be read in: only those that passed the full translation testing. */
export const languagesHere = () => chooseableLanguages(false).map((l) => ({ code: l.code, name: languageInfo(l.code).autonym }));
export async function langOf(ctx: AppContext, n: Num, linked?: { lang: string } | null): Promise<string> {
  const chosen = linked?.lang ?? (await ctx.db.query<{ lang: string | null }>('SELECT lang FROM basic_choices WHERE phone_hash = $1', [n.hash]))[0]?.lang;
  const open = languagesHere().map((l) => l.code);
  return [chosen, ...(placeByCode(n.country)?.languages ?? [])].find((l): l is string => !!l && open.includes(l)) ?? 'en';
}
export function sayer(lang: string): { t: Say; nameOf: (c: string) => string } {
  const w = wordsIn(lang);
  const names = new Intl.DisplayNames([lang], { type: 'language' });
  return { t: (k, v) => plain(w.t((k.startsWith('note:') ? `culture.${k.slice(5)}` : `basic.${k}`) as never, v as never)), nameOf: (c) => plain(names.of(c) ?? c) };
}
export const zoneOf = (country: string): string => placeByCode(country)?.timeZones?.[0] ?? 'UTC';

export const lineFor = async (ctx: AppContext, country: string, way: Line['way']): Promise<Line | null> => (await ctx.db.query<Line>('SELECT country, way, number, partner, cost FROM basic_lines WHERE country = $1 AND way = $2', [country, way]))[0] ?? null;
const partner = (ctx: AppContext) => ctx as unknown as PartnerContext;
/** Texts go through the same partners as sign-in codes; the test partner always can. */
export const canText = async (ctx: AppContext, country: string): Promise<boolean> => ctx.providers.textMessages.name !== 'partners' || (await switchedOn(partner(ctx), 'text-messages', country)).length > 0;
export async function canCall(ctx: AppContext, country: string): Promise<Line | null> {
  const line = await lineFor(ctx, country, 'call');
  if (!line || line.partner !== 'africas-talking' || !(await partnersOn(ctx.db, [line.partner], country)).length) return null;
  return (await creds(partner(ctx), line.partner)) ? line : null;
}

export async function countSent(ctx: AppContext, hash: string, kind: 'text' | 'answer' | 'call' | 'in'): Promise<number> {
  return (await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM basic_sent WHERE phone_hash = $1 AND kind = $2 AND at > $3', [hash, kind, new Date(ctx.now().getTime() - 86_400_000).toISOString()]))[0]!.n;
}
export const note = (ctx: AppContext, hash: string, kind: 'text' | 'answer' | 'call' | 'in', id: string = newId('event', ctx.now().getTime())) =>
  ctx.db.query<{ id: string }>('INSERT INTO basic_sent (id, phone_hash, kind, at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id', [id, hash, kind, ctx.now().toISOString()]);
export const stopped = async (ctx: AppContext, hash: string): Promise<boolean> => (await ctx.db.query('SELECT 1 FROM basic_choices WHERE phone_hash = $1 AND stopped_at IS NOT NULL', [hash])).length > 0;

/**
 * One text, if the number may have it. `text`: something chosen earlier, never after STOP. `answer`: what the person just
 * asked for by their own text. False when it may not or could not be sent.
 */
export async function sendText(ctx: AppContext, n: Num, words: string, kind: 'text' | 'answer'): Promise<boolean> {
  if (kind === 'text' && (await stopped(ctx, n.hash))) return false;
  if ((await countSent(ctx, n.hash, kind)) >= (kind === 'text' ? R.texts.perDay : R.texts.answersPerDay)) return false;
  try {
    await ctx.providers.textMessages.send({ to: n.e164, text: plain(words), purpose: kind === 'text' ? 'basic-phone-alert' : 'basic-phone-reply' });
  } catch (err) {
    if (err instanceof TextNotSent || err instanceof NoPartner) return false;
    throw err;
  }
  await note(ctx, n.hash, kind);
  return true;
}
/** Calls the person; null when it can't. */
export async function placeCall(ctx: AppContext, n: Num): Promise<string | null> {
  const line = await canCall(ctx, n.country);
  if (!line || (await countSent(ctx, n.hash, 'call')) >= R.texts.callsPerDay) return null;
  const keys = (await creds(partner(ctx), line.partner))!;
  try {
    const { session } = await africasTalkingCalls({ username: keys.username!, apiKey: keys.apiKey! }, ctx.fetch as unknown as PostFetch).call({ to: n.e164, from: line.number });
    await note(ctx, n.hash, 'call');
    return session;
  } catch (err) {
    if (err instanceof TextNotSent) return null;
    throw err;
  }
}

const KEY = 'platform/basic-phone-key';
/** The key in the addresses the partners call. Kept only in the vault; it is a query value, so no log ever holds it. */
export async function basicKey(ctx: AppContext): Promise<string> {
  let k = await ctx.vault.get(KEY);
  if (!k) {
    k = randomBytes(24).toString('base64url');
    await ctx.vault.put(KEY, k);
  }
  return k;
}
