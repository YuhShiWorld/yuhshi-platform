/**
 * YuhShi on basic phones (registers/basic-phone.v1.json; owner approved, 2026-12-25): what the partners send when
 * someone dials, texts or answers; Settings › Basic phone; the numbers in each country; and the two jobs that text.
 * Safety assessment: apps/api/README.basic-phone.md.
 */
import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { crisisFor, places } from '@yuhshi/registers';
import { BASIC_WANTS, basicPhone as R, dayNumber, isWant, phraseAt, phraseWords, readText, weakCode, type BasicWant } from '@yuhshi/registers/basic-phone';
import { connectors } from '@yuhshi/registers/partners';
import { clockIn, isQuiet } from '@yuhshi/registers/push';
import { africasTalkingDialAnswer, callAnswer, infobipDialAnswer, readAfricasTalkingDial, readCall, readInfobipDial, readTexts, type Spoken } from '@yuhshi/providers';
import { requireSession } from '../auth';
import { basicKey, canCall, canText, langOf, languagesHere, linkedTo, note, numberOf, sayer, sendText, stopped, zoneOf, type Line, type Linked, type Num } from '../basic/numbers';
import { report, startAgain, step, stopAll, waiting } from '../basic/talk';
import { callbackPath } from '../partners';
import { seal, unseal } from '../seal';
import { fail, type AppContext } from '../server';
import { cleanCode, cleanPhone, hashPassword, lastTwo, requireConfirmed, requireNotRestricted } from '../sign-in';
import { requireStaffRole } from '../staff';
import { issueCode, takeCode } from './security';

const iso = (d: string | Date) => new Date(d).toISOString();
const MINUTE = 60_000;
const WAYS = ['dial', 'text', 'call'] as const;
const PARTNERS: Record<Line['way'], string[]> = { dial: ['africas-talking', 'infobip'], text: ['africas-talking', 'infobip'], call: ['africas-talking'] };
type Any = Record<string, unknown>;

/** What a text asked for, answered in one text. */
export async function answerText(ctx: AppContext, n: Num, words: string): Promise<string> {
  const l = await linkedTo(ctx, n.hash);
  const lang = await langOf(ctx, n, l);
  const { t, nameOf } = sayer(lang);
  const { word, rest } = readText(words);
  if (l) await ctx.db.query('UPDATE basic_phones SET used_at = $2 WHERE user_id = $1', [l.user_id, iso(ctx.now())]);
  if (word === 'stop') return await stopAll(ctx, n.hash), t('text.stopped');
  if (word === 'start') return await startAgain(ctx, n.hash), t('text.started');
  if (word === 'help') {
    const c = crisisFor(n.country);
    const call = c?.emergency.find((e) => e.for === 'all')?.dial ?? c?.emergency[0]?.dial;
    const free = c?.lines.find((x) => x.call?.some((y) => y.free));
    const dial = free?.call?.find((y) => y.free) as { dial: string; display?: string } | undefined;
    return [call ? t('helpNow', { number: call }) : t('helpNowNone'), free && dial ? `${t('helpTalk')} ${free.name} ${dial.display ?? dial.dial}` : ''].filter(Boolean).join('\n');
  }
  if (word === 'phrase') {
    // Each one asked for on the same day is the next one.
    const today = (await ctx.db.query<{ n: number }>("SELECT count(*)::int AS n FROM basic_sent WHERE phone_hash = $1 AND kind = 'answer' AND at > $2", [n.hash, new Date(ctx.now().getTime() - 86_400_000).toISOString()]))[0]!.n;
    return phraseWords(phraseAt(dayNumber(ctx.now()) + today, lang), t, nameOf);
  }
  if (word === 'news') {
    if (!l) return t('notLinked');
    const some = await waiting(ctx, l, { kinds: BASIC_WANTS.flatMap((x) => R.wants[x]), since: new Date(ctx.now().getTime() - 30 * 86_400_000), until: ctx.now() });
    return t(some.length ? 'text.news' : 'newsNone');
  }
  if (word === 'report') {
    if (rest.length < 3) return t('text.reportHow');
    const r = await report(ctx, n, l, { kind: null, words: rest.slice(0, 1000), lang, mayText: true });
    return t('thanks', { number: r.number });
  }
  const dial = (await ctx.db.query<{ number: string }>("SELECT number FROM basic_lines WHERE country = $1 AND way = 'dial'", [n.country]))[0];
  return [t('text.menu'), dial ? t('text.dial', { code: dial.number }) : ''].filter(Boolean).join(' ');
}

/** The phrase of the day at 08:00 where the phone is, and one text for whatever is still unread (every minute). */
export async function textBasicPhones(ctx: AppContext): Promise<{ phrases: number; notices: number; looked: number }> {
  const now = ctx.now();
  const out = { phrases: 0, notices: 0, looked: 0 };
  const phrase = async (table: 'basic_phones' | 'basic_daily', where: string) => {
    for (const p of await ctx.db.query<{ phone_hash: string; phone_sealed: string; country: string; lang: string; phrase_day: string | null }>(`SELECT phone_hash, phone_sealed, country, lang, phrase_day FROM ${table} WHERE ${where}`)) {
      const clock = clockIn(zoneOf(p.country), now);
      if (clock.hour !== R.daily.hour || p.phrase_day === clock.date) continue;
      // Marked first, so a slow partner or a second server never sends it twice.
      if (!(await ctx.db.query(`UPDATE ${table} SET phrase_day = $2 WHERE phone_hash = $1 AND phrase_day IS DISTINCT FROM $2 RETURNING 1`, [p.phone_hash, clock.date])).length) continue;
      const e164 = await unseal(ctx.vault, p.phone_sealed);
      const { t, nameOf } = sayer(p.lang);
      if (e164 && (await sendText(ctx, { e164, hash: p.phone_hash, country: p.country }, `${phraseWords(phraseAt(dayNumber(now), p.lang), t, nameOf)}\n${t('text.stopHint')}`, 'text'))) out.phrases++;
    }
  };
  await phrase('basic_phones', "wants ? 'phrase'");
  await phrase('basic_daily', 'true');

  const until = new Date(now.getTime() - R.texts.waitMinutes * MINUTE);
  for (const l of await ctx.db.query<Linked>("SELECT * FROM basic_phones WHERE (wants ? 'messages' OR wants ? 'events') AND looked_at < $1", [iso(until)])) {
    if (isQuiet({ quiet: R.texts.quiet }, clockIn(zoneOf(l.country), now).hour)) continue;
    const some = await waiting(ctx, l, { kinds: (['messages', 'events'] as const).filter((x) => l.wants.includes(x)).flatMap((x) => R.wants[x]), since: new Date(l.looked_at), until });
    if (!(await ctx.db.query('UPDATE basic_phones SET looked_at = $2 WHERE user_id = $1 AND looked_at = $3 RETURNING 1', [l.user_id, iso(until), iso(l.looked_at)])).length || !some.length) continue;
    const e164 = await unseal(ctx.vault, l.phone_sealed);
    const { t } = sayer(l.lang);
    if (e164 && (await sendText(ctx, { e164, hash: l.phone_hash, country: l.country }, `${t('newsHead')} ${some.join(', ')}. ${t('text.stopHint')}`, 'text'))) out.notices++;
  }

  // Someone who asked to hear once their report was looked at. Only that it was, never what was decided.
  for (const r of await ctx.db.query<{ case_id: string; number: string; phone_hash: string; phone_sealed: string; lang: string }>("SELECT r.case_id, r.number, r.phone_hash, r.phone_sealed, r.lang FROM basic_reports r JOIN cases c ON c.id = r.case_id WHERE r.phone_sealed IS NOT NULL AND c.decided_at IS NOT NULL")) {
    const e164 = await unseal(ctx.vault, r.phone_sealed);
    const n = e164 ? await numberOf(ctx, e164) : null;
    if (n && isQuiet({ quiet: R.texts.quiet }, clockIn(zoneOf(n.country), now).hour)) continue;
    await ctx.db.query('UPDATE basic_reports SET phone_sealed = NULL WHERE case_id = $1', [r.case_id]);
    if (n && (await sendText(ctx, n, sayer(r.lang).t('text.looked', { number: r.number }), 'text'))) out.looked++;
  }
  return out;
}

/** Old places in the menu, counts and links nobody used (hourly). */
export async function sweepBasicPhones(ctx: AppContext): Promise<{ unlinked: number }> {
  const now = ctx.now().getTime();
  await ctx.db.query('DELETE FROM basic_talks WHERE at < $1', [new Date(now - R.talk.keptMinutes * MINUTE).toISOString()]);
  await ctx.db.query('DELETE FROM basic_sent WHERE at < $1', [new Date(now - 2 * 86_400_000).toISOString()]);
  const old = new Date(now);
  old.setUTCMonth(old.getUTCMonth() - R.unusedMonths);
  return { unlinked: (await ctx.db.query('DELETE FROM basic_phones WHERE used_at < $1 RETURNING 1', [old.toISOString()])).length };
}

export function basicPhoneModule(ctx: AppContext) {
  const { db } = ctx;
  const send = (reply: FastifyReply, a: { type: string; body: string }) => reply.header('content-type', a.type).send(a.body);
  const rightKey = async (req: FastifyRequest, reply: FastifyReply) => {
    const given = Buffer.from(String((req.query as Any)?.key ?? ''));
    const key = Buffer.from(await basicKey(ctx));
    if (given.length === key.length && timingSafeEqual(given, key)) return true;
    await fail(reply, 'notFound', 'There is nothing here.');
    return false;
  };
  const waysIn = async (country: string) => {
    const lines = await db.query<Line>('SELECT country, way, number, partner, cost FROM basic_lines WHERE country = $1', [country]);
    const at = (way: Line['way']) => { const l = lines.find((x) => x.way === way); return l ? { number: l.number, cost: l.cost } : null; };
    return { dial: at('dial'), text: at('text'), call: (await canCall(ctx, country)) ? at('call') : null };
  };

  return async (app: FastifyInstance) => {
    if (!app.hasContentTypeParser('application/x-www-form-urlencoded')) app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 16 * 1024 }, (_req, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))));

    // ---------- What the partners send ----------
    app.post<{ Body: Any }>(`${callbackPath('africas-talking')}/basic/dial`, async (req, reply) => {
      if (!(await rightKey(req, reply))) return reply;
      const d = readAfricasTalkingDial(req.body ?? {});
      const n = d && (await numberOf(ctx, d.from));
      if (!d || !n) return send(reply, africasTalkingDialAnswer('YuhShi', true));
      const r = await step(ctx, n, { way: 'dial', session: `at:${d.session}`, typed: d.typed, whole: true });
      return send(reply, africasTalkingDialAnswer(r.words, r.end));
    });
    app.post<{ Params: { session: string; step: string }; Body: Any }>(`${callbackPath('infobip')}/basic/session/:session/:step`, async (req, reply) => {
      if (!(await rightKey(req, reply))) return reply;
      const d = readInfobipDial(req.params.session, req.params.step, req.body ?? {});
      const n = d && (await numberOf(ctx, d.from));
      if (!d || !n || d.over) return send(reply, infobipDialAnswer(d?.over ? '' : 'YuhShi', true));
      const r = await step(ctx, n, { way: 'dial', session: `ib:${d.session}`, typed: d.typed, whole: false });
      return send(reply, infobipDialAnswer(r.words, r.end));
    });
    for (const partner of PARTNERS.text) {
      app.post<{ Body: Any }>(`${callbackPath(partner)}/basic/text`, async (req, reply) => {
        if (!(await rightKey(req, reply))) return reply;
        for (const m of readTexts(partner, req.body ?? {}).slice(0, 50)) {
          const n = await numberOf(ctx, m.from);
          // Sent twice by the partner: answered once.
          if (!n || !(await note(ctx, n.hash, 'in', `${partner}:${m.id}`.slice(0, 200))).length) continue;
          await sendText(ctx, n, await answerText(ctx, n, m.words), 'answer');
        }
        return reply.send({ ok: true });
      });
    }
    app.post<{ Body: Any }>(`${callbackPath('africas-talking')}/basic/call`, async (req, reply) => {
      if (!(await rightKey(req, reply))) return reply;
      const c = readCall(req.body ?? {});
      const n = c && (await numberOf(ctx, c.from));
      if (!c || !n || !c.live) return send(reply, callAnswer([], null));
      const r = await step(ctx, n, { way: 'call', session: c.session, typed: c.pressed, whole: false });
      const voices = R.voices as Record<string, string>;
      const own = voices[r.lang];
      const say = (words: string, voice = own): Spoken => ({ words, ...(voice ? { voice } : {}) });
      const p = r.talk.on === 'phrase' ? phraseAt(r.talk.at, r.lang) : null;
      const lines = r.words.split('\n');
      // The phrase itself is said twice, by a voice of its own language where there is one.
      const spoken = p?.lang ? [say(`${lines[0]}`), ...(voices[p.lang] ? [say(p.words, voices[p.lang]), say(p.words, voices[p.lang])] : [say(p.words)]), say(lines.slice(2).join('. '))] : [say(lines.join('. '))];
      return send(reply, callAnswer(spoken, r.end ? null : `${connectors.webhookBase}/africas-talking/basic/call?key=${await basicKey(ctx)}`));
    });

    // ---------- Settings › Basic phone ----------
    const view = async (userId: string) => {
      const u = (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0];
      const l = (await db.query<Linked>('SELECT * FROM basic_phones WHERE user_id = $1', [userId]))[0];
      const country = l?.country ?? u?.country ?? null;
      return {
        ok: true, country, ways: country ? await waysIn(country) : { dial: null, text: null, call: null }, languages: languagesHere(),
        phone: l ? { last2: l.last2, country: l.country, linkedAt: iso(l.linked_at), lang: l.lang, wants: l.wants, stopped: await stopped(ctx, l.phone_hash), locked: !!l.locked_until && new Date(l.locked_until) > ctx.now() } : null,
      };
    };
    const codeProblem = (c: unknown): string | null => {
      const code = String(c ?? '');
      if (!new RegExp(`^\\d{${R.code.digits}}$`).test(code)) return `Choose ${R.code.digits} digits.`;
      return weakCode(code) ? 'That is easy to guess. Choose 6 other digits.' : null;
    };
    app.get('/v1/me/basic-phone', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      return s ? reply.send(await view(s.userId)) : reply;
    });
    // A code goes to the phone, so nobody links a number they don't hold.
    app.post<{ Body: Any }>('/v1/me/basic-phone/start', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      if (!(await requireNotRestricted(db, ctx.now(), s.userId, reply)) || !(await requireConfirmed(db, ctx.now(), s.sessionId, reply))) return reply;
      const to = cleanPhone(req.body?.to, typeof req.body?.country === 'string' ? req.body.country : null);
      const n = to ? await numberOf(ctx, to) : null;
      if (!to || !n) return fail(reply, 'invalid', 'Enter the phone number with its country code, like +234 801 234 5678.', { field: 'to' });
      if (!(await canText(ctx, n.country))) return fail(reply, 'unavailable', 'YuhShi can’t text that number yet, so it can’t be linked.', { field: 'to' });
      const sent = await issueCode(ctx, { purpose: 'add-contact', channel: 'phone', target: to, userId: s.userId });
      if ('limit' in sent) return fail(reply, 'rateLimited', 'This number has had 3 codes today. Try again tomorrow.', { retryAfter: sent.limit });
      return reply.status(202).send({ ok: true, codeId: sent.id, last2: lastTwo(to) });
    });
    app.post<{ Body: Any }>('/v1/me/basic-phone/finish', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      if (!(await requireConfirmed(db, ctx.now(), s.sessionId, reply))) return reply;
      const problem = codeProblem(req.body?.phoneCode);
      if (problem) return fail(reply, 'invalid', problem, { field: 'phoneCode' });
      const taken = await takeCode(ctx, String(req.body?.codeId ?? ''), cleanCode(req.body?.code), ['add-contact']);
      const wrong = 'That code isn’t right or has expired. Check it, or ask for a new one.';
      if (!taken.ok || taken.row.user_id !== s.userId || taken.row.channel !== 'phone' || !taken.row.target) return fail(reply, 'invalid', wrong, { field: 'code' });
      const e164 = await unseal(ctx.vault, taken.row.target);
      const n = e164 ? await numberOf(ctx, e164) : null;
      if (!e164 || !n) return fail(reply, 'invalid', wrong, { field: 'code' });
      const now = iso(ctx.now());
      const lang = languagesHere().some((l) => l.code === req.body?.lang) ? String(req.body!.lang) : await langOf(ctx, n);
      await db.transaction(async (tx) => {
        await tx.query('UPDATE sign_in_codes SET target = NULL WHERE id = $1', [taken.row.id]);
        // Whoever holds the phone now has it: a number passed on to someone else leaves the account it was on.
        await tx.query('DELETE FROM basic_phones WHERE phone_hash = $1 OR user_id = $2', [n.hash, s.userId]);
        await tx.query('DELETE FROM basic_talks WHERE phone_hash = $1', [n.hash]);
        await tx.query('DELETE FROM basic_daily WHERE phone_hash = $1', [n.hash]);
        await tx.query('INSERT INTO basic_phones (user_id, phone_hash, phone_sealed, last2, country, lang, code_hash, wants, linked_at, used_at, looked_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $9)', [s.userId, n.hash, await seal(ctx.vault, e164), lastTwo(e164), n.country, lang, await hashPassword(String(req.body!.phoneCode)), JSON.stringify(['messages', 'events']), now]);
        await tx.query('UPDATE basic_choices SET stopped_at = NULL WHERE phone_hash = $1', [n.hash]);
      });
      return reply.send(await view(s.userId));
    });
    app.put<{ Body: Any }>('/v1/me/basic-phone', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const l = (await db.query<Linked>('SELECT * FROM basic_phones WHERE user_id = $1', [s.userId]))[0];
      if (!l) return fail(reply, 'notFound', 'No basic phone is linked.');
      const b = req.body ?? {};
      if (b.wants !== undefined) {
        if (!Array.isArray(b.wants)) return fail(reply, 'invalid', 'Choose what may be texted.', { field: 'wants' });
        const wants = [...new Set(b.wants)].filter((x): x is BasicWant | 'names' => isWant(x) || x === 'names');
        await db.query('UPDATE basic_phones SET wants = $2 WHERE user_id = $1', [s.userId, JSON.stringify(wants)]);
        // Something switched on after STOP: the person wants texts again.
        if (b.start === true || wants.some((x) => x !== 'names' && !l.wants.includes(x))) await startAgain(ctx, l.phone_hash);
      }
      if (languagesHere().some((x) => x.code === b.lang)) await db.query('UPDATE basic_phones SET lang = $2 WHERE user_id = $1', [s.userId, b.lang]);
      if (b.phoneCode !== undefined) {
        if (!(await requireConfirmed(db, ctx.now(), s.sessionId, reply))) return reply;
        const problem = codeProblem(b.phoneCode);
        if (problem) return fail(reply, 'invalid', problem, { field: 'phoneCode' });
        await db.query('UPDATE basic_phones SET code_hash = $2, tries = 0, locked_until = NULL WHERE user_id = $1', [s.userId, await hashPassword(String(b.phoneCode))]);
      }
      return reply.send(await view(s.userId));
    });
    // Taking a phone away is a safety tool: never behind Confirm it's you.
    app.delete('/v1/me/basic-phone', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const gone = await db.query<{ phone_hash: string }>('DELETE FROM basic_phones WHERE user_id = $1 RETURNING phone_hash', [s.userId]);
      if (gone[0]) await db.query('DELETE FROM basic_talks WHERE phone_hash = $1', [gone[0].phone_hash]);
      return reply.send(await view(s.userId));
    });

    // ---------- yuhshi.com/basic-phones ----------
    app.get('/v1/public/basic-phones', async (_req, reply) => {
      const lines = await db.query<Line>('SELECT country, way, number, partner, cost FROM basic_lines ORDER BY country, way');
      return reply.send({ ok: true, places: [...new Set(lines.map((l) => l.country))].map((country) => ({ country, ways: lines.filter((l) => l.country === country).map(({ way, number, cost }) => ({ way, number, cost })) })) });
    });

    // ---------- Console › Basic phones (role connections) ----------
    const desk = async () => {
      const key = await basicKey(ctx);
      const at = (path: string) => `${connectors.webhookBase}/${path}?key=${key}`;
      const n = async (q: string) => { const x = (await db.query<{ n: number }>(q))[0]!.n; return x >= 5 ? x : null; };
      return {
        ok: true,
        lines: await db.query<Line>('SELECT country, way, number, partner, cost FROM basic_lines ORDER BY country, way'),
        addresses: [
          { partner: 'africas-talking', way: 'dial', url: at('africas-talking/basic/dial') }, { partner: 'africas-talking', way: 'text', url: at('africas-talking/basic/text') }, { partner: 'africas-talking', way: 'call', url: at('africas-talking/basic/call') },
          { partner: 'infobip', way: 'dial', url: at('infobip/basic/session/{sessionId}/start') }, { partner: 'infobip', way: 'text', url: at('infobip/basic/text') },
        ],
        totals: { linked: await n('SELECT count(*)::int AS n FROM basic_phones'), daily: await n('SELECT count(*)::int AS n FROM basic_daily') },
        waitsFor: R.waitsFor,
      };
    };
    app.get('/internal/v1/basic-phones', async (req, reply) => ((await requireStaffRole(ctx, req, reply, 'connections')) ? reply.send(await desk()) : reply));
    app.put<{ Body: Any }>('/internal/v1/basic-phones/lines', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'connections');
      if (!me) return reply;
      const b = req.body ?? {};
      const way = WAYS.find((x) => x === b.way);
      const country = places.find((p) => p.code === String(b.country ?? '').toUpperCase())?.code;
      const number = String(b.number ?? '').replace(/\s/g, '');
      if (!country) return fail(reply, 'invalid', 'Choose the country.', { field: 'country' });
      if (!way) return fail(reply, 'invalid', 'Choose dialling, texting or calling.', { field: 'way' });
      if (!PARTNERS[way].includes(String(b.partner))) return fail(reply, 'invalid', 'This partner can’t do that.', { field: 'partner' });
      if (!(way === 'dial' ? /^\*\d{2,6}(\*\d{1,6})*#$/ : /^\+?\d{3,15}$/).test(number)) return fail(reply, 'invalid', way === 'dial' ? 'A dial code looks like *384*98#.' : 'A number has 3 to 15 digits, with + in front of a full one.', { field: 'number' });
      if (b.cost !== 'free' && b.cost !== 'usual') return fail(reply, 'invalid', 'Say what it costs people.', { field: 'cost' });
      await db.query('INSERT INTO basic_lines (country, way, number, partner, cost, by_id, at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (country, way) DO UPDATE SET number = $3, partner = $4, cost = $5, by_id = $6, at = $7', [country, way, number, b.partner, b.cost, me, iso(ctx.now())]);
      return reply.send(await desk());
    });
    app.delete<{ Params: { country: string; way: string } }>('/internal/v1/basic-phones/lines/:country/:way', async (req, reply) => {
      if (!(await requireStaffRole(ctx, req, reply, 'connections'))) return reply;
      await db.query('DELETE FROM basic_lines WHERE country = $1 AND way = $2', [req.params.country.toUpperCase(), req.params.way]);
      return reply.send(await desk());
    });
  };
}
