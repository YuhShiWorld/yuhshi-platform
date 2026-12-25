/**
 * How every email leaves YuhShi (registers/emails.v1.json; Master Blueprint L39; build session M1): it must be in the
 * register, it is written down once for each thing it is about, checked, laid out in the one template and sent. One that
 * can't go now waits and is tried again. Nobody at YuhShi can send one by hand.
 */
import { newId } from '@yuhshi/contracts';
import { words } from '@yuhshi/i18n';
import { formatMoney, siteFolder } from '@yuhshi/registers';
import { choiceOn, emailKind, emailPrefs, emails as E, isEmailQuiet, isPaused, type EmailId, type EmailKind } from '@yuhshi/registers/emails';
import { clockIn } from '@yuhshi/registers/push';
import { appOrigin, hashToken, randomToken } from '../auth';
import type { AppContext } from '../server';
import { senderAddress } from '@yuhshi/providers';
import { layOut, type PostContent } from './layout';

type Vars = Record<string, string>;
/** Either the register's own words with these values, or words another part of YuhShi has ready in the same language. */
export type Said = { vars?: Vars; facts?: Array<[string, string]>; path?: string | null; lines?: string[] } | { ready: Omit<PostContent, 'button'> & { label?: string }; path?: string | null };
export interface Post {
  kind: EmailId;
  /** What it is about: one email for each. Left out for codes, which are never kept. */
  key?: string;
  userId?: string | null;
  /** Another address than the account's: one being confirmed, the old one, or a guest's. */
  to?: string;
  lang?: string | null;
  said: Said;
}
type Row = { id: string; user_id: string | null; kind: string; key: string; lang: string; content: { said: Said; to?: string }; state: string; tries: number; at: string | Date; next_at: string | Date };
type User = { id: string; email: string | null; confirmed: boolean; country: string | null; email_prefs: unknown; email_key: string | null; email_lang: string | null; push_zone: string | null; frozen: boolean };

const MINUTE = 60_000;
const DAY = 86_400_000;
const GIVE_UP = { must: 3 * DAY, choose: 2 * DAY };
/** An address as a fingerprint: enough to stop writing to it, never the address itself. */
export const addressHash = (email: string) => hashToken(`email:${email.trim().toLowerCase()}`);
const userOf = async (ctx: AppContext, id: string) => (await ctx.db.query<User>('SELECT id, email, email_confirmed_at IS NOT NULL AS confirmed, country, email_prefs, email_key, email_lang, push_zone, frozen_at IS NOT NULL AS frozen FROM users WHERE id = $1', [id]))[0] ?? null;

/** The words of an email, ready for the template, in one language. */
export function contentOf(ctx: Pick<AppContext, 'siteOrigin'>, kind: EmailKind, said: Said, lang: string): PostContent {
  const w = words(lang);
  const path = said.path === undefined ? kind.opens : said.path;
  const url = path ? (path.startsWith('https://') ? path : `${appOrigin(ctx.siteOrigin)}${path}`) : null;
  if ('ready' in said) {
    const { label, ...c } = said.ready;
    return { ...c, ...(url ? { button: { label: label ?? w.t('post.open'), url } } : {}) };
  }
  // Facts and values that are the register's own words are kept as their keys, so an email can be read in any language.
  const say = (v: string): string => {
    const [, mark, x] = /^(t|n|d|dt|m|p):(.+)$/s.exec(v) ?? [];
    if (mark === 't' && /^[a-z][\w.-]+$/.test(x!)) return w.t(x as never) ?? v;
    if (mark === 'n' && /^\d+$/.test(x!)) return w.number(Number(x));
    if (mark === 'd' && /^\d{4}-\d\d-\d\d$/.test(x!)) return w.date(x!, { dateStyle: 'medium', timeZone: 'UTC' });
    if (mark === 'm' && /^\d{4}-\d\d$/.test(x!)) return w.date(`${x}-01`, { month: 'long', year: 'numeric', timeZone: 'UTC' });
    if (mark === 'p' && /^[A-Z]{3}:\d+$/.test(x!)) return formatMoney(Number(x!.slice(4)), x!.slice(0, 3), lang as never);
    if (mark === 'dt' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(x!)) return `${w.date(x!, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC`;
    return v;
  };
  const vars = Object.fromEntries(Object.entries(said.vars ?? {}).map(([k, v]) => [k, say(v)]));
  return {
    subject: w.t(`post.${kind.id}.subject` as never, vars),
    body: [w.t(`post.${kind.id}.body` as never, vars), ...(said.lines?.length ? [said.lines.map((l) => `• ${say(l)}`).join('\n')] : [])],
    ...(said.facts?.length ? { facts: said.facts.map(([k, v]): [string, string] => [w.t(k as never), say(v)]) } : {}),
    ...(url ? { button: { label: w.t(`post.${kind.id}.button` as never, vars), url } } : {}),
  };
}

/** The key in a person's unsubscribe links, made the first time one is needed. */
async function stopKey(ctx: AppContext, u: User): Promise<string> {
  if (u.email_key) return u.email_key;
  return (await ctx.db.query<{ email_key: string }>('UPDATE users SET email_key = COALESCE(email_key, $2) WHERE id = $1 RETURNING email_key', [u.id, randomToken()]))[0]!.email_key;
}

async function send(ctx: AppContext, kind: EmailKind, p: { to: string; user: User | null; lang: string; said: Said; logId?: string }): Promise<void> {
  const prefs = emailPrefs(p.user?.email_prefs);
  const w = words(p.lang);
  const stop = kind.send === 'choose' && p.user ? `?key=${await stopKey(ctx, p.user)}&choice=${kind.choice}` : null;
  const laid = layOut(contentOf(ctx, kind, p.said, p.lang), {
    lang: p.lang,
    siteOrigin: ctx.siteOrigin,
    appOrigin: appOrigin(ctx.siteOrigin),
    from: senderAddress(kind.sender),
    why: w.t(kind.send === 'must' ? (`post.why.${kind.area}` as never) : (`post.why.choice.${kind.choice}` as never)),
    word: prefs.word,
    now: ctx.now(),
    ...(stop ? { stop: `${ctx.siteOrigin}${siteFolder(p.lang)}/emails/stop${stop}` } : {}),
    ...(p.logId && p.user ? { again: `${appOrigin(ctx.siteOrigin)}/settings/emails` } : {}),
  });
  await ctx.providers.email.send({ from: kind.sender, to: p.to, ...laid, ...(stop ? { unsubscribeUrl: `${ctx.siteOrigin}/api/emails/stop${stop}` } : {}) });
}

/**
 * Sends one email, or lets it wait. The same `key` is never sent twice. A code goes at once or fails aloud, because the
 * person is waiting for it; everything else never stops the work it tells about.
 */
export async function post(ctx: AppContext, p: Post): Promise<'sent' | 'waiting' | 'left-out' | 'already'> {
  const kind = emailKind(p.kind);
  if (!kind) throw new Error(`"${p.kind}" is not in registers/emails.v1.json`);
  // A code goes to an address: when it is an account's own, the email still shows that person's safety word.
  const own = p.userId ?? (kind.keep === false && p.to ? (await ctx.db.query<{ id: string }>('SELECT id FROM users WHERE email = $1 AND email_confirmed_at IS NOT NULL', [p.to.trim().toLowerCase()]))[0]?.id : null);
  const user = own ? await userOf(ctx, own) : null;
  const lang = words(p.lang ?? user?.email_lang ?? 'en').lang;
  if (kind.keep === false) {
    const to = p.to ?? user?.email;
    if (!to) return 'left-out';
    await send(ctx, kind, { to, user, lang, said: p.said });
    return 'sent';
  }
  const now = ctx.now().toISOString();
  const row = (await ctx.db.query<Row>(
    'INSERT INTO post_log (id, user_id, kind, key, lang, content, at, next_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $7) ON CONFLICT (kind, key) DO NOTHING RETURNING *',
    [newId('event', ctx.now().getTime()), p.userId ?? null, kind.id, p.key ?? `${p.userId ?? 'guest'}:${now}`, lang, JSON.stringify({ said: p.said, ...(p.to ? { to: p.to } : {}) }), now],
  ))[0];
  return row ? deliver(ctx, row) : 'already';
}

async function settle(ctx: AppContext, id: string, state: 'waiting' | 'sent' | 'left-out', why: string | null, nextAt?: Date): Promise<'sent' | 'waiting' | 'left-out'> {
  // An address of its own is only needed until the email has gone.
  await ctx.db.query("UPDATE post_log SET state = $2, why = $3, next_at = COALESCE($4, next_at), sent_at = CASE WHEN $2 = 'sent' THEN $5::timestamptz ELSE sent_at END, content = CASE WHEN $2 = 'waiting' THEN content ELSE content - 'to' END WHERE id = $1", [id, state, why, nextAt?.toISOString() ?? null, ctx.now().toISOString()]);
  return state;
}

/** Every check, in order, then the sending. */
async function deliver(ctx: AppContext, r: Row): Promise<'sent' | 'waiting' | 'left-out'> {
  const { db } = ctx;
  const now = ctx.now();
  const kind = emailKind(r.kind);
  if (!kind) return settle(ctx, r.id, 'left-out', 'not-listed');
  if (now.getTime() - new Date(r.at).getTime() > GIVE_UP[kind.send]) return settle(ctx, r.id, 'left-out', 'too-late');
  const user = r.user_id ? await userOf(ctx, r.user_id) : null;
  const to = r.content.to ?? (user?.confirmed ? user.email : null);
  if (!to || user?.frozen) return settle(ctx, r.id, 'left-out', 'no-address');
  if ((await db.query('SELECT 1 FROM post_stopped WHERE hash = $1', [addressHash(to)])).length) return settle(ctx, r.id, 'left-out', 'address-stopped');
  const later = (ms: number, why: string) => settle(ctx, r.id, 'waiting', why, new Date(now.getTime() + ms));
  if ((await db.query('SELECT 1 FROM post_paused WHERE kind = $1', [kind.id])).length) return later(10 * MINUTE, 'paused');
  if (kind.send === 'choose') {
    const prefs = emailPrefs(user?.email_prefs);
    if (!user || !choiceOn(prefs, kind.choice!) || isPaused(prefs, now)) return settle(ctx, r.id, 'left-out', 'switched-off');
    if (isEmailQuiet(user.push_zone, now)) return later(15 * MINUTE, 'quiet-hours');
    const today = await db.query<{ kind: string }>("SELECT kind FROM post_log WHERE user_id = $1 AND state = 'sent' AND sent_at > $2", [user.id, new Date(now.getTime() - DAY).toISOString()]);
    if (today.filter((x) => emailKind(x.kind)?.send === 'choose').length >= E.mostChosenADay) return later(60 * MINUTE, 'enough-today');
  }
  try {
    await send(ctx, kind, { to, user, lang: r.lang, said: r.content.said, logId: r.id });
    return settle(ctx, r.id, 'sent', null);
  } catch {
    await db.query('UPDATE post_log SET tries = tries + 1 WHERE id = $1', [r.id]);
    return later(Math.min(360, 2 ** Math.min(r.tries, 9)) * MINUTE, 'not-taken');
  }
}

/** Every minute: emails that wait are tried again. */
export async function sendWaiting(ctx: AppContext): Promise<{ sent: number }> {
  let sent = 0;
  const now = ctx.now();
  // Moved on first, so two servers never send the same one.
  for (const r of await ctx.db.query<Row>("UPDATE post_log SET next_at = $2 WHERE id IN (SELECT id FROM post_log WHERE state = 'waiting' AND next_at <= $1 ORDER BY next_at LIMIT 200 FOR UPDATE SKIP LOCKED) RETURNING *", [now.toISOString(), new Date(now.getTime() + 5 * MINUTE).toISOString()])) if ((await deliver(ctx, r)) === 'sent') sent += 1;
  return { sent };
}

/** The email company says an address bounced, or that somebody called an email junk: nothing more goes there. */
export async function stopAddress(ctx: AppContext, email: string, why: 'bounced' | 'complaint'): Promise<void> {
  const u = (await ctx.db.query<{ id: string; country: string | null }>('SELECT id, country FROM users WHERE email = $1', [email.trim().toLowerCase()]))[0];
  const last = u ? (await ctx.db.query<{ kind: string }>("SELECT kind FROM post_log WHERE user_id = $1 AND state = 'sent' ORDER BY sent_at DESC LIMIT 1", [u.id]))[0] : undefined;
  await ctx.db.query('INSERT INTO post_stopped (hash, why, kind, country, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (hash) DO NOTHING', [addressHash(email), why, last?.kind ?? null, u?.country ?? null, ctx.now().toISOString()]);
}

/** Once a day: "Must send" emails are kept 2 years, the others 90 days. */
export async function sweepPost(ctx: AppContext): Promise<{ removed: number }> {
  const before = (days: number) => new Date(ctx.now().getTime() - days * DAY).toISOString();
  const must = E.emails.filter((k) => k.send === 'must').map((k) => k.id);
  return { removed: (await ctx.db.query("DELETE FROM post_log WHERE state <> 'waiting' AND ((kind = ANY($1) AND at < $2) OR (NOT kind = ANY($1) AND at < $3)) RETURNING id", [must, before(E.keep.mustDays), before(E.keep.chooseDays)])).length };
}
export const localDay = (zone: string | null, now: Date) => clockIn(zone, now);
