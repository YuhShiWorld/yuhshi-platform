/**
 * The menu of a basic phone, dialled, read aloud or by text (registers/basic-phone.v1.json; the menu itself is
 * @yuhshi/registers/basic-phone). Here is only what the server does: facts for the pages, and what a key sets going.
 */
import { createHash, randomInt } from 'node:crypto';
import { newId } from '@yuhshi/contracts';
import { appendToStream } from '@yuhshi/db';
import { crisisFor } from '@yuhshi/registers';
import { afterCode, BASIC_WANTS, basicPhone as R, begin, mayGoOn, phraseAt, phraseWords, press, show, type Do, type Facts, type Talk } from '@yuhshi/registers/basic-phone';
import { words as wordsIn } from '@yuhshi/i18n';
import { seal } from '../seal';
import { forgetDevices } from '../two-step';
import { verifyPassword } from '../sign-in';
import type { AppContext } from '../server';
import { openCase } from '../modules/cases';
import { people } from '../modules/posts';
import { canCall, canText, countSent, langOf, languagesHere, linkedTo, note, placeCall, sayer, sendText, zoneOf, type Linked, type Num } from './numbers';

const DAY = 86_400_000;
const GROUP: Record<string, string> = { chat: 'messages', turn: 'turn', 'missed-call': 'call', 'yarn-reaction': 'yarn' };
const groupOf = (kind: string) => GROUP[kind] ?? 'events';

/** What is waiting, in kinds only: never words or how many; who it is from only where the person switched names on. */
export async function waiting(ctx: AppContext, l: Linked, o: { kinds: string[]; since: Date; until: Date }): Promise<string[]> {
  if (!o.kinds.length) return [];
  const { t } = sayer(l.lang);
  const rows = await ctx.db.query<{ kind: string; actor_id: string | null }>('SELECT kind, actor_id FROM notifications WHERE user_id = $1 AND read_at IS NULL AND kind = ANY($2) AND at > $3 AND at <= $4 ORDER BY at DESC LIMIT 60', [l.user_id, o.kinds, o.since.toISOString(), o.until.toISOString()]);
  const who = l.wants.includes('names') ? await people(ctx.db, [...new Set(rows.map((r) => r.actor_id).filter((x): x is string => !!x))], ctx.now()) : null;
  return [...new Set(rows.map((r) => {
    const what = t(`kind.${groupOf(r.kind)}`);
    const p = r.actor_id ? who?.get(r.actor_id) : null;
    const name = p?.displayName ?? (p?.username ? `@${p.username}` : null);
    return name ? t('from', { what, name }) : what;
  }))].slice(0, 6);
}

export async function factsFor(ctx: AppContext, n: Num, l: Linked | null, s: Talk, lang: string, voice: boolean): Promise<Facts> {
  const now = ctx.now();
  const w = wordsIn(lang);
  const c = crisisFor(n.country);
  const free = c?.lines.find((x) => x.call?.some((y) => y.free));
  const dial = free?.call?.find((y) => y.free);
  const f: Facts = {
    linked: !!l,
    help: { call: c?.emergency.find((e) => e.for === 'all')?.dial ?? c?.emergency[0]?.dial ?? null, line: free && dial ? `${free.name} ${(dial as { display?: string }).display ?? dial.dial}` : null },
    news: [], who: [], languages: languagesHere(), texts: await canText(ctx, n.country), calls: !!(await canCall(ctx, n.country)),
    triesLeft: l && !(l.locked_until && new Date(l.locked_until) > now) ? R.code.tries - (l.tries % R.code.tries) : 0,
    ...(voice ? { voice } : {}),
  };
  // Only after the phone code was right, and only on its page.
  if (l && s.known && s.on === 'news') {
    const zone = zoneOf(n.country);
    const events = await ctx.db.query<{ title: string; starts_at: string | Date }>("SELECT e.title, e.starts_at FROM yuh_event_people p JOIN yuh_events e ON e.id = p.event_id WHERE p.user_id = $1 AND p.going_at IS NOT NULL AND e.cancelled_at IS NULL AND e.ended_at IS NULL AND e.starts_at BETWEEN $2 AND $3 ORDER BY e.starts_at LIMIT 5", [l.user_id, now.toISOString(), new Date(now.getTime() + 14 * DAY).toISOString()]);
    f.news = [...(await waiting(ctx, l, { kinds: BASIC_WANTS.flatMap((x) => R.wants[x]), since: new Date(now.getTime() - 30 * DAY), until: now })), ...events.map((e) => `YuhEvent: ${e.title}, ${w.date(new Date(e.starts_at).toISOString(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: zone })}`)];
  }
  if (l && s.known && s.on === 'who') {
    const p = (await people(ctx.db, [l.user_id], now)).get(l.user_id);
    f.who = [p?.username ? `@${p.username}` : (p?.displayName ?? ''), sayer(lang).t('linkedOn', { date: w.date(new Date(l.linked_at).toISOString(), { day: 'numeric', month: 'short', year: 'numeric' }) })].filter(Boolean);
  }
  return f;
}

export async function stopAll(ctx: AppContext, hash: string): Promise<void> {
  const at = ctx.now().toISOString();
  await ctx.db.query('DELETE FROM basic_daily WHERE phone_hash = $1', [hash]);
  await ctx.db.query('INSERT INTO basic_choices (phone_hash, stopped_at, at) VALUES ($1, $2, $2) ON CONFLICT (phone_hash) DO UPDATE SET stopped_at = $2, at = $2', [hash, at]);
}
export const startAgain = (ctx: AppContext, hash: string) => ctx.db.query('UPDATE basic_choices SET stopped_at = NULL, at = $2 WHERE phone_hash = $1', [hash, ctx.now().toISOString()]);

/** A report from a basic phone: a safety case at once, before anything else is asked, so a dropped line loses nothing. */
export async function report(ctx: AppContext, n: Num, l: Linked | null, o: { kind: string | null; words: string; lang: string; mayText: boolean }): Promise<{ caseId: string; number: string }> {
  const now = ctx.now();
  const kind = R.reports.find((r) => r.id === o.kind);
  const name = o.words.match(/@([a-z0-9._]{3,30})/i)?.[1]?.toLowerCase().replace(/[._]+$/, '');
  const about = name ? (await ctx.db.query<{ owner_id: string }>('SELECT owner_id FROM usernames WHERE name = $1', [name]))[0]?.owner_id : null;
  const caseId = await openCase(ctx.db, now, {
    kind: 'safety-mail', source: 'form', subjectUserId: about && about !== l?.user_id ? about : null, subjectRef: name ? `@${name}` : null, filedBy: l?.user_id ?? null, urgent: kind?.urgent === true || /\b(child|kill|suicide|minor|under 18|emergency)\b/i.test(o.words),
    body: { what: `From a basic phone in ${n.country}${kind ? `: ${sayer('en').t(`report.${kind.id}`)}` : ''}`, explanation: o.words || 'Chosen in a call, without words.' },
  });
  const number = String(randomInt(100_000, 1_000_000));
  await ctx.db.query('INSERT INTO basic_reports (case_id, number, phone_hash, phone_sealed, lang, at) VALUES ($1, $2, $3, $4, $5, $6)', [caseId, number, n.hash, o.mayText ? await seal(ctx.vault, n.e164) : null, o.lang, now.toISOString()]);
  return { caseId, number };
}

async function act(ctx: AppContext, n: Num, l: Linked | null, s: Talk, a: Do, lang: string): Promise<Talk> {
  const now = ctx.now();
  const at = now.toISOString();
  const { t, nameOf } = sayer(lang);
  if (a.do === 'text-phrase') return (await sendText(ctx, n, phraseWords(phraseAt(s.at, lang), t, nameOf), 'text')) ? s : { ...s, on: 'enough' };
  if (a.do === 'call') {
    const session = await placeCall(ctx, n);
    if (!session) return { ...s, on: 'enough' };
    const start: Talk = { on: a.what === 'phrase' ? 'phrase' : 'main', trail: [], page: 0, at: s.at };
    await ctx.db.query("INSERT INTO basic_talks (phone_hash, way, session, state, at) VALUES ($1, 'call', $2, $3, $4) ON CONFLICT (phone_hash, way) DO UPDATE SET session = $2, state = $3, typed = '', at = $4", [n.hash, session, JSON.stringify(start), at]);
    return s;
  }
  if (a.do === 'daily') {
    await startAgain(ctx, n.hash);
    if (l) await ctx.db.query("UPDATE basic_phones SET wants = CASE WHEN wants ? 'phrase' THEN wants ELSE wants || '[\"phrase\"]'::jsonb END WHERE user_id = $1", [l.user_id]);
    else await ctx.db.query('INSERT INTO basic_daily (phone_hash, phone_sealed, country, lang, started_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (phone_hash) DO UPDATE SET lang = $4', [n.hash, await seal(ctx.vault, n.e164), n.country, lang, at]);
    return s;
  }
  if (a.do === 'code' && l) {
    if (await verifyPassword(a.code, l.code_hash)) {
      await ctx.db.query('UPDATE basic_phones SET tries = 0, locked_until = NULL WHERE user_id = $1', [l.user_id]);
      return afterCode(s, 'right');
    }
    const locked = l.tries + 1 >= R.code.tries;
    await ctx.db.query('UPDATE basic_phones SET tries = $2, locked_until = $3 WHERE user_id = $1', [l.user_id, locked ? 0 : l.tries + 1, locked ? new Date(now.getTime() + R.code.lockHours * 3_600_000).toISOString() : null]);
    return afterCode(s, locked ? 'locked' : 'wrong');
  }
  if (a.do === 'stop') return await stopAll(ctx, n.hash), s;
  if (a.do === 'lost' && l) {
    await ctx.db.transaction(async (tx) => {
      await tx.query('UPDATE sessions SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL', [l.user_id, at]);
      await tx.query('UPDATE users SET restricted_until = greatest(coalesce(restricted_until, $2::timestamptz), $2::timestamptz) WHERE id = $1', [l.user_id, new Date(now.getTime() + R.lost.holdHours * 3_600_000).toISOString()]);
      await forgetDevices(tx, l.user_id);
      await appendToStream(tx, l.user_id, { id: newId('event', now.getTime()), type: 'security.changed', occurredAt: at, actor: { kind: 'server', id: 'identity' }, subject: l.user_id, payload: { kind: 'lost-phone-signed-out' } } as never);
    });
    return s;
  }
  if (a.do === 'report') {
    const r = await report(ctx, n, l, { kind: a.kind, words: a.words, lang, mayText: false });
    return { ...s, case: r.number, reported: r.caseId };
  }
  if (a.do === 'answer' && a.yes && s.reported) await ctx.db.query('UPDATE basic_reports SET phone_sealed = $3 WHERE case_id = $1 AND phone_hash = $2', [s.reported, n.hash, await seal(ctx.vault, n.e164)]);
  if (a.do === 'language') {
    await ctx.db.query('INSERT INTO basic_choices (phone_hash, lang, at) VALUES ($1, $2, $3) ON CONFLICT (phone_hash) DO UPDATE SET lang = $2, at = $3', [n.hash, a.code, at]);
    await ctx.db.query('UPDATE basic_phones SET lang = $2 WHERE phone_hash = $1', [n.hash, a.code]);
    await ctx.db.query('UPDATE basic_daily SET lang = $2 WHERE phone_hash = $1', [n.hash, a.code]);
  }
  return s;
}

/** How much was typed so far, never what: a partner that repeats everything also repeats phone codes and reports. */
const markOf = (typed: string) => `${typed.length}:${createHash('sha256').update(typed).digest('hex')}`;
function typedSince(mark: string, typed: string): string | null {
  const had = Number(mark.split(':')[0]) || 0;
  if (typed.length <= had || (had > 0 && markOf(typed.slice(0, had)) !== mark)) return null;
  return typed.slice(had).replace(/^\*/, '');
}

type Row = { session: string; state: Talk; typed: string; at: string | Date };
export interface Shown { words: string; end: boolean; talk: Talk; lang: string }
/**
 * One step of a dialled or read-aloud menu. `typed` is everything typed in this session where the partner sends that
 * (`whole`), or only the last answer. The same step sent twice by a partner answers the same and does nothing twice.
 */
export async function step(ctx: AppContext, n: Num, o: { way: 'dial' | 'call'; session: string; typed: string; whole: boolean }): Promise<Shown> {
  const now = ctx.now();
  const voice = o.way === 'call';
  const l = await linkedTo(ctx, n.hash);
  let lang = await langOf(ctx, n, l);
  const row = (await ctx.db.query<Row>('SELECT session, state, typed, at FROM basic_talks WHERE phone_hash = $1 AND way = $2', [n.hash, o.way]))[0];
  const same = row?.session === o.session;
  let s: Talk;
  let answer: string | null = null;
  if (same) {
    s = row!.state;
    if (!o.whole) answer = o.typed || null;
    else answer = typedSince(row!.typed, o.typed);
  } else {
    if ((await countSent(ctx, n.hash, 'in')) >= 100) return { words: sayer(lang).t('enough'), end: true, talk: begin(now), lang };
    await note(ctx, n.hash, 'in');
    if (l) await ctx.db.query('UPDATE basic_phones SET used_at = $2 WHERE user_id = $1', [l.user_id, now.toISOString()]);
    const fresh = row && !voice && now.getTime() - new Date(row.at).getTime() < R.talk.goOnMinutes * 60_000 && mayGoOn(row.state);
    s = begin(now, fresh ? { ...row.state, known: false, trail: row.state.trail.filter((p) => R.talk.mayGoOn.includes(p) || p === 'main') } : null);
    // Dialled with its answers in one go, such as *384*98*5#: each is a step of its own.
    if (o.whole && o.typed) {
      s = begin(now);
      const parts = o.typed.split('*');
      answer = parts.pop()!;
      for (const p of parts) s = press(s, p, await factsFor(ctx, n, l, s, lang, voice), 1, lang).s;
      // Nothing that changes something is ever done by the dialled code alone.
      if (!mayGoOn(s) && !['main', 'help', 'report'].includes(s.on)) (s = begin(now)), (answer = null);
    }
  }
  if (answer !== null) {
    const f = await factsFor(ctx, n, l, s, lang, voice);
    const { t, nameOf } = sayer(lang);
    const r = press(s, answer, f, show(s, f, t, nameOf, lang).length, lang);
    s = r.act ? await act(ctx, n, await linkedTo(ctx, n.hash), r.s, r.act, lang) : r.s;
    if (r.act?.do === 'language') lang = r.act.code;
  }
  const after = await linkedTo(ctx, n.hash);
  const f = await factsFor(ctx, n, after, s, lang, voice);
  const { t, nameOf } = sayer(lang);
  const pages = show(s, f, t, nameOf, lang);
  await ctx.db.query('INSERT INTO basic_talks (phone_hash, way, session, state, typed, at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (phone_hash, way) DO UPDATE SET session = $3, state = $4, typed = $5, at = $6', [n.hash, o.way, o.session, JSON.stringify(s), o.whole ? markOf(o.typed) : '', now.toISOString()]);
  // The line is let go when YuhShi is about to ring the phone, and after signing everything out.
  const end = s.on === 'calling' || s.on === 'lostDone';
  const page = pages[Math.min(s.page, pages.length - 1)]!;
  return { words: end ? page.split('\n').filter((x) => !/^00? /.test(x)).join('\n') : page, end, talk: s, lang };
}
