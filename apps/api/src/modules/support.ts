import { hurts, kindCheck, worstOf } from '@yuhshi/registers/kind-words';
import { randomInt } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import { words as wordsIn } from '@yuhshi/i18n';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { siteLanguages, siteFolder } from '@yuhshi/registers';
import { assistFind } from '@yuhshi/registers/assist';
import { edits } from '@yuhshi/registers/edits';
import { areasOf, canReopen, helpGroups, isTopic, savedReplies, support as S, supportLine, supportServices, teamGuess, type CaseState } from '@yuhshi/registers/support';
import { labelsForText, sizeFor } from '@yuhshi/scan';
import { randomToken, requireUser } from '../auth';
import { post } from '../post/send';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { notify } from './notifications';
import { hurtIn, assignSupport, assistReads, eventsOf, helperName, join, liveState, nextAt, onWrote, release, say, someoneHere, SUPPORT_ROLE as ROLE, tellJoined, triedOf, unwant, type LiveCase } from './support-live';
import { isKnown, knownNow, readAbout, setAbout, type Item } from './support-routing';
import { removePhoto, sizeKey, uploadPicture, widths } from './photos';

/**
 * YuhSupport and live help (registers/support.v1.json; build session M1): a case is a conversation with a person from
 * YuhShi. Live help is only that person being there now, switched on in the Console; nobody there is said plainly.
 */
type Case = { service: string | null; area: string | null; fast: boolean; item: Item | null; id: string; number: string; user_id: string | null; open_key: string | null; email: string | null; topic: string; lang: string; details: Record<string, string>; urgent: boolean; state: CaseState; created_at: string | Date; updated_at: string | Date; closed_at: string | Date | null; stars: number | null; mailed_at: string | Date | null; taken_by: string | null; taken_at: string | Date | null; merged_into: string | null; follows: string | null; first_answer_at: string | Date | null; solved_by: string | null } & LiveCase;
type Message = { by_name: string | null; id: string; case_id: string; staff_id: string | null; words: string; translated: string | null; photo_id: string | null; at: string | Date; received_at: string | Date | null; read_at: string | Date | null };
const DAY = 86_400_000;
const iso = (d: string | Date) => new Date(d).toISOString();
const NUMBERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const caseNumber = () => `YS-${Array.from({ length: 6 }, () => NUMBERS[randomInt(NUMBERS.length)]).join('')}`;

/** Who is writing in which case: only in this server's memory, for seconds. Who is here is in the database (support-live.ts). */
const writing = new Map<string, number>();
export const resetSupportMemory = () => writing.clear();

/** A card number (its check digit fits) or a national ID number. Words like "PayPal" or "IBAN" are fine: people ask about them. */
const holdsNumbers = (text: string) =>
  labelsForText(text).includes('sensitive-numbers') ||
  [...text.matchAll(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g)].some(([m]) => {
    const d = m.replace(/\D/g, '');
    return [...d].reverse().reduce((n, x, i) => n + (i % 2 ? (Number(x) * 2 > 9 ? Number(x) * 2 - 9 : Number(x) * 2) : Number(x)), 0) % 10 === 0;
  });
const looksUrgent = (text: string, lang: string) =>
  labelsForText(text).some((l) => l === 'child' || l === 'violence' || l === 'weapons') || assistFind(text, (k) => wordsIn(lang).t(k as never))[0]?.id === 'safety';

export function supportModule(ctx: AppContext) {
  const db = ctx.db;
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  const T = () => ctx.providers.translate;
  const caseOf = async (id: string) => (isId(id, 'supportCase') ? ((await db.query<Case>('SELECT * FROM support_cases WHERE id = $1', [id]))[0] ?? null) : null);
  const thread = (id: string) => db.query<Message>('SELECT * FROM support_messages WHERE case_id = $1 ORDER BY at, id', [id]);
  const missing = (reply: FastifyReply) => fail(reply, 'notFound', 'This case isn’t available.');

  /** The words and picture of a message, checked; null when an answer was already sent. */
  async function checked(reply: FastifyReply, me: string | null, body: { words?: unknown; photo?: unknown } | undefined): Promise<{ words: string; photo: string | null } | null> {
    const words = typeof body?.words === 'string' ? body.words.trim() : '';
    if ([...words].length > S.words.maxChars) return fail(reply, 'invalid', `Write up to ${S.words.maxChars} characters.`, { field: 'words' }), null;
    // Nobody at YuhShi needs a card number, so it is never even stored.
    if (holdsNumbers(words)) return fail(reply, 'invalid', 'Take out card and account numbers. YuhShi support never needs them.', { field: 'words' }), null;
    let photo: string | null = null;
    if (body?.photo !== undefined && body.photo !== null) {
      const row = me && typeof body.photo === 'string' ? (await db.query("SELECT 1 FROM profile_photos WHERE id = $1 AND user_id = $2 AND kind = 'comment' AND video_id = 'support' AND comment_id IS NULL AND status IN ('shown', 'checking')", [body.photo, me])).length : 0;
      if (!row) return fail(reply, 'invalid', 'Add the picture again.', { field: 'photo' }), null;
      photo = body.photo as string;
    }
    if (!words && !photo) return fail(reply, 'invalid', 'Write what you need help with.', { field: 'words' }), null;
    return { words, photo };
  }
  async function add(c: { id: string; lang: string }, m: { staff: string | null; words: string; photo: string | null }): Promise<string> {
    const now = await nextAt(db, c.id, ctx.now());
    const id = newId('supportMessage', now.getTime());
    // A person writes in their own language and so does staff; each reads the other's in theirs once translation is connected.
    const translated = m.words && T() && c.lang !== 'en' ? await T()!.translate(m.words, m.staff ? 'en' : c.lang, m.staff ? c.lang : 'en', []).catch(() => null) : null;
    await db.query('INSERT INTO support_messages (id, case_id, staff_id, words, translated, photo_id, at, by_name) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [id, c.id, m.staff, m.words, translated, m.photo, now.toISOString(), await helperName(db, m.staff)]);
    if (m.photo) await db.query('UPDATE profile_photos SET comment_id = $2 WHERE id = $1', [m.photo, id]);
    return id;
  }
  async function sendPhoto(reply: FastifyReply, c: Case, photoId: string, w: string | undefined) {
    const row = (await db.query<{ file_key: string | null; sizes: string | null }>("SELECT p.file_key, p.sizes FROM profile_photos p JOIN support_messages m ON m.id = p.comment_id WHERE p.id = $1 AND p.video_id = 'support' AND p.status = 'shown' AND m.case_id = $2", [photoId, c.id]))[0];
    const wanted = Number(w);
    const file = row?.file_key ? await ctx.files.get(sizeKey(row.file_key, sizeFor(widths(row), Number.isFinite(wanted) && wanted > 0 ? wanted : undefined))) : null;
    if (!file) return fail(reply, 'notFound', 'There is nothing here.');
    return reply.header('content-type', file.contentType).header('cache-control', 'private, no-store').header('x-robots-tag', 'noindex, noimageindex').send(Buffer.from(file.bytes));
  }
  /** Writing now: `from` is 'you' or 'staff'. */
  const doing = (caseId: string, from: 'you' | 'staff') => (writing.get(`${caseId}:${from}`) ?? 0) > ctx.now().getTime();
  const setDoing = (caseId: string, from: 'you' | 'staff', on: boolean) => (on ? writing.set(`${caseId}:${from}`, ctx.now().getTime() + S.live.doingSeconds * 1000) : writing.delete(`${caseId}:${from}`));

  return async (app: FastifyInstance) => {
    // ---------- yuhshi.com/support: someone who can't sign in, with the private link they were given ----------
    // The Help centre on the web: the same answers as in the app, in the reader's language.
    app.get<{ Querystring: { lang?: string } }>('/v1/public/help', async (req, reply) => {
      const w = wordsIn(siteLanguages.includes(req.query.lang ?? '') ? req.query.lang! : 'en');
      const t = (k: string) => w.t(k as never, { minutes: edits.words.editMinutes, times: edits.words.maxEdits, hours: edits.deleting.forEveryoneHours } as never);
      return reply.send({ ok: true, topics: S.topics.map((id) => ({ id, name: t(`support.topic.${id}`) })), services: supportServices.map((s) => ({ id: s.id, name: t(`support.serviceName.${s.id}`), areas: areasOf(s.id).map((a) => ({ id: a.id, name: t(`support.areaName.${a.id}`) })) })), groups: helpGroups.map((g) => ({ id: g.id, title: t(`support.group.${g.id}`), answers: g.facts.map((f) => ({ id: f.id, question: t(`assist.q.${f.id}`), answer: t(`assist.a.${f.id}`), screen: f.screen ? t(`assist.screen.${f.id}`) : null })) })) });
    });
    /** The state and the changes in the person's own words: the website has no word packs of its own. */
    const saidOut = async (c: Case) => {
      const w = wordsIn(siteLanguages.includes(c.lang) ? c.lang : 'en');
      const t = (k: string, v?: object) => w.t(k as never, (v ?? {}) as never);
      const live = await liveState(db, c, ctx.now());
      const [name, other] = live.names;
      return { status: live.state === 'idle' ? null : live.state === 'on' && other ? t('support.live.onTwo', { name, other }) : t(`support.live.${live.state}`, { name }), lines: (await eventsOf(db, c.id)).map((e) => ({ at: e.at, words: supportLine(e, t) })) };
    };
    const byKey = async (key: unknown, reply: FastifyReply) => {
      const c = typeof key === 'string' && key.length >= 20 && key.length <= 200 ? (await db.query<Case>('SELECT * FROM support_cases WHERE open_key = $1', [key]))[0] : undefined;
      return c ?? (missing(reply), null);
    };
    app.post<{ Body: { topic?: unknown; service?: unknown; area?: unknown; words?: unknown; lang?: unknown; email?: unknown } }>('/v1/public/support', async (req, reply) => {
      const b = req.body ?? {};
      const a = await readAbout(db, ctx.now(), null, b);
      if (a && 'problem' in a) return fail(reply, 'invalid', a.problem, { field: a.field });
      if (!a && !isTopic(b.topic)) return fail(reply, 'invalid', 'Choose what it is about.', { field: 'topic' });
      const m = await checked(reply, null, { words: b.words });
      if (!m) return reply;
      const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
      if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return fail(reply, 'invalid', 'Check the email address, or leave it empty.', { field: 'email' });
      const now = ctx.now();
      const recent = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM support_cases WHERE user_id IS NULL AND created_at > $1', [new Date(now.getTime() - 3_600_000).toISOString()]))[0]!.n;
      if (recent >= S.limits.signedOutPerHour) return fail(reply, 'rateLimited', 'Many people are writing right now. Try again in a little while.');
      const lang = typeof b.lang === 'string' && /^[a-z]{2,3}$/.test(b.lang) ? b.lang : 'en';
      const urgent = looksUrgent(m.words, lang);
      const key = randomToken();
      const c = { id: newId('supportCase', now.getTime()), number: caseNumber(), lang };
      await db.query("INSERT INTO support_cases (id, number, open_key, email, topic, lang, details, urgent, state, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, '{}', $7, 'open', $8, $8)", [c.id, c.number, key, email || null, a ? 'other' : b.topic, lang, urgent, now.toISOString()]);
      if (a) await setAbout(db, now, { id: c.id, urgent }, a.about, null);
      await add(c, { staff: null, ...m });
      await onWrote(db, now, c.id);
      await assignSupport(ctx);
      return reply.status(201).send({ ok: true, key, number: c.number, urgent });
    });
    app.post<{ Body: { key?: unknown } }>('/v1/public/support/open', async (req, reply) => {
      const c = await byKey(req.body?.key, reply);
      if (!c) return reply;
      const list = await thread(c.id);
      await db.query('UPDATE support_messages SET received_at = COALESCE(received_at, $2), read_at = $2 WHERE case_id = $1 AND staff_id IS NOT NULL AND read_at IS NULL', [c.id, ctx.now().toISOString()]);
      return reply.send({ ok: true, number: c.number, topic: c.topic, state: c.state, urgent: c.urgent, here: await someoneHere(db, ctx.now()), ...(await saidOut(c)), messages: list.map((m) => ({ mine: !m.staff_id, by: m.by_name, words: m.staff_id ? (m.translated ?? m.words) : m.words, at: iso(m.at), read: Boolean(m.read_at) })) });
    });
    app.post<{ Body: { key?: unknown; words?: unknown } }>('/v1/public/support/messages', async (req, reply) => {
      const c = await byKey(req.body?.key, reply);
      if (!c) return reply;
      const m = await checked(reply, null, { words: req.body?.words });
      if (!m) return reply;
      const n = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM support_messages WHERE case_id = $1 AND staff_id IS NULL AND at > $2', [c.id, new Date(ctx.now().getTime() - 3_600_000).toISOString()]))[0]!.n;
      if (n >= S.limits.messagesPerHour) return fail(reply, 'rateLimited', 'That is a lot of messages in a short time. Try again in a little while.');
      await add(c, { staff: null, ...m });
      if (hurts(worstOf(kindCheck(m.words)))) await say(db, ctx.now(), c.id, 'hurt');
      await db.query("UPDATE support_cases SET state = 'open', closed_at = NULL, updated_at = $2, urgent = urgent OR $3 WHERE id = $1", [c.id, ctx.now().toISOString(), looksUrgent(m.words, c.lang)]);
      if (c.state === 'closed') await say(db, ctx.now(), c.id, 'reopened');
      await onWrote(db, ctx.now(), c.id);
      await assignSupport(ctx);
      return reply.status(201).send({ ok: true });
    });

    const mine = async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return null;
      const c = await caseOf(req.params.id);
      if (c?.user_id !== me) return missing(reply), null;
      return { me, c };
    };
    const busy = async (me: string, reply: FastifyReply) => {
      const n = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM support_messages m JOIN support_cases c ON c.id = m.case_id WHERE c.user_id = $1 AND m.staff_id IS NULL AND m.at > $2', [me, new Date(ctx.now().getTime() - 3_600_000).toISOString()]))[0]!.n;
      if (n < S.limits.messagesPerHour) return false;
      await fail(reply, 'rateLimited', 'That is a lot of messages in a short time. Try again in a little while.');
      return true;
    };
    const mayReopen = async (me: string, c: Case, reply: FastifyReply) => {
      if (c.merged_into) return missing(reply), false;
      if (!canReopen({ state: c.state, closedAt: c.closed_at }, ctx.now())) return fail(reply, 'conflict', `This conversation closed more than ${S.desk.reopenDays} days ago. Start a new one; it will follow this one.`), false;
      if ((await db.query("SELECT 1 FROM support_cases WHERE user_id = $1 AND state <> 'closed'", [me])).length >= S.limits.openCases) return fail(reply, 'conflict', `You have ${S.limits.openCases} open cases. Write in one of them, or close one first.`), false;
      return true;
    };

    app.get('/v1/me/support', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const rows = await db.query<Case & { words: string | null; theirs: boolean | null; unread: boolean }>(
        `SELECT c.*, l.words, l.staff_id IS NOT NULL AS theirs, EXISTS (SELECT 1 FROM support_messages u WHERE u.case_id = c.id AND u.staff_id IS NOT NULL AND u.read_at IS NULL) AS unread
           FROM support_cases c LEFT JOIN LATERAL (SELECT COALESCE(CASE WHEN staff_id IS NOT NULL THEN translated END, words) AS words, staff_id FROM support_messages WHERE case_id = c.id ORDER BY at DESC, id DESC LIMIT 1) l ON true
          WHERE c.user_id = $1 AND c.merged_into IS NULL ORDER BY c.updated_at DESC LIMIT 100`, [me]);
      await db.query('UPDATE support_messages m SET received_at = $2 FROM support_cases c WHERE c.id = m.case_id AND c.user_id = $1 AND m.staff_id IS NOT NULL AND m.received_at IS NULL', [me, ctx.now().toISOString()]);
      return reply.send({ ok: true, here: await someoneHere(db, ctx.now()), known: await knownNow(db), cases: rows.map((c) => ({ id: c.id, number: c.number, topic: c.topic, service: c.service, area: c.area, state: c.state, at: iso(c.updated_at), unread: c.unread, last: c.words ?? '', theirs: c.theirs === true })) });
    });

    app.post<{ Body: { topic?: unknown; service?: unknown; area?: unknown; item?: unknown; words?: unknown; photo?: unknown; lang?: unknown; details?: unknown; follows?: unknown } }>('/v1/me/support', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const b = req.body ?? {};
      const a = await readAbout(db, ctx.now(), me, b);
      if (a && 'problem' in a) return fail(reply, 'invalid', a.problem, { field: a.field });
      // Apps from before 2026-12-25 send a topic alone.
      if (!a && !isTopic(b.topic)) return fail(reply, 'invalid', 'Choose what it is about.', { field: 'topic' });
      const m = await checked(reply, me, b);
      if (!m || (await busy(me, reply))) return reply;
      if ((await db.query("SELECT 1 FROM support_cases WHERE user_id = $1 AND state <> 'closed'", [me])).length >= S.limits.openCases) return fail(reply, 'conflict', `You have ${S.limits.openCases} open cases. Write in one of them, or close one first.`);
      const lang = typeof b.lang === 'string' && /^[a-z]{2,3}$/.test(b.lang) ? b.lang : 'en';
      const given = b.details && typeof b.details === 'object' ? (b.details as Record<string, unknown>) : {};
      const details = Object.fromEntries(S.details.filter((k) => typeof given[k] === 'string' && given[k]).map((k) => [k, String(given[k]).slice(0, 80)]));
      const now = ctx.now().toISOString();
      const urgent = looksUrgent(m.words, lang);
      const c = { id: newId('supportCase', ctx.now().getTime()), number: caseNumber(), lang };
      // A new conversation can follow one of the person's own old ones, so staff see both (desk.reopen).
      const follows = typeof b.follows === 'string' ? ((await db.query<{ id: string }>('SELECT id FROM support_cases WHERE id = $1 AND user_id = $2', [b.follows, me]))[0]?.id ?? null) : null;
      await db.query("INSERT INTO support_cases (id, number, user_id, topic, lang, details, urgent, state, created_at, updated_at, follows) VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8, $8, $9)", [c.id, c.number, me, a ? 'other' : b.topic, lang, JSON.stringify(details), urgent, now, follows]);
      if (a) await setAbout(db, ctx.now(), { id: c.id, urgent }, a.about, a.item);
      await add(c, { staff: null, ...m });
      await onWrote(db, ctx.now(), c.id);
      await assignSupport(ctx);
      return reply.status(201).send({ ok: true, id: c.id, number: c.number, urgent });
    });

    app.post<{ Body: { data?: unknown } }>('/v1/me/support/photos', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      return me ? uploadPicture(ctx, scanner, reply, me, 'comment', req.body?.data, null, 'support') : reply;
    });

    // The open case, asked every few seconds: reading it says so to YuhShi.
    app.get<{ Params: { id: string } }>('/v1/me/support/:id', async (req, reply) => {
      const p = await mine(req, reply);
      if (!p) return reply;
      const now = ctx.now().toISOString();
      const list = await thread(p.c.id);
      await db.query('UPDATE support_messages SET received_at = COALESCE(received_at, $2), read_at = COALESCE(read_at, $2) WHERE case_id = $1 AND staff_id IS NOT NULL AND read_at IS NULL', [p.c.id, now]);
      await db.query("UPDATE notifications SET read_at = $3 WHERE user_id = $1 AND subject = $2 AND kind IN ('support', 'support-joined') AND read_at IS NULL", [p.me, p.c.id, now]);
      // Looking at it now: no alert is needed when a helper joins (tellJoined).
      await db.query('UPDATE support_cases SET seen_at = $2 WHERE id = $1 AND (seen_at IS NULL OR seen_at < $3)', [p.c.id, now, new Date(ctx.now().getTime() - 10_000).toISOString()]);
      // A joined case only says where everything went.
      if (p.c.merged_into) {
        const into = (await db.query<{ id: string; number: string }>('SELECT id, number FROM support_cases WHERE id = $1', [p.c.merged_into]))[0];
        if (into) return reply.send({ ok: true, id: p.c.id, number: p.c.number, topic: p.c.topic, state: 'closed', stars: null, here: false, writing: false, merged: into, reopen: false, messages: [] });
      }
      const waiting = new Set((await db.query<{ id: string }>("SELECT id FROM profile_photos WHERE user_id = $1 AND video_id = 'support' AND status = 'checking'", [p.me])).map((r) => r.id));
      const follows = p.c.follows ? ((await db.query<{ number: string }>('SELECT number FROM support_cases WHERE id = $1 AND user_id = $2', [p.c.follows, p.me]))[0]?.number ?? null) : null;
      return reply.send({
        ok: true, id: p.c.id, number: p.c.number, topic: p.c.topic, service: p.c.service, area: p.c.area, item: p.c.item, state: p.c.state, stars: p.c.stars, here: await someoneHere(db, ctx.now()), writing: doing(p.c.id, 'staff'),
        reopen: canReopen({ state: p.c.state, closedAt: p.c.closed_at }, ctx.now()), solvedBy: p.c.solved_by, follows, merged: null,
        live: await liveState(db, p.c, ctx.now()), events: await eventsOf(db, p.c.id), known: p.c.state === 'open' && isKnown(await knownNow(db), p.c),
        messages: list.map((m) => ({ id: m.id, mine: !m.staff_id, by: m.by_name, words: m.staff_id ? (m.translated ?? m.words) : m.words, translated: Boolean(m.staff_id && m.translated), ...(m.staff_id && m.translated ? { original: m.words } : {}), photo: m.photo_id, checking: m.photo_id ? waiting.has(m.photo_id) : false, at: iso(m.at), fresh: Boolean(m.staff_id && !m.read_at), ...(m.staff_id ? {} : { sign: m.read_at ? 'read' : m.received_at ? 'received' : 'sent' }) })),
      });
    });
    app.get<{ Params: { id: string; photoId: string }; Querystring: { w?: string } }>('/v1/me/support/:id/photos/:photoId', async (req, reply) => {
      const p = await mine(req, reply);
      return p ? sendPhoto(reply, p.c, req.params.photoId, req.query.w) : reply;
    });

    app.post<{ Params: { id: string }; Body: { words?: unknown; photo?: unknown } }>('/v1/me/support/:id/messages', async (req, reply) => {
      const p = await mine(req, reply);
      if (!p) return reply;
      if (p.c.state === 'closed' && !(await mayReopen(p.me, p.c, reply))) return reply;
      const m = await checked(reply, p.me, req.body);
      if (!m || (await busy(p.me, reply))) return reply;
      setDoing(p.c.id, 'you', false);
      const id = await add(p.c, { staff: null, ...m });
      const urgent = looksUrgent(m.words, p.c.lang);
      // Hurtful words to a helper are noted, never the reason to refuse: help stays open to everyone.
      if (hurts(worstOf(kindCheck(m.words)))) await say(db, ctx.now(), p.c.id, 'hurt');
      // Writing in a closed case opens it again.
      await db.query("UPDATE support_cases SET state = 'open', closed_at = NULL, stars = NULL, solved_by = NULL, updated_at = $2, urgent = urgent OR $3 WHERE id = $1", [p.c.id, ctx.now().toISOString(), urgent]);
      if (p.c.state === 'closed') await say(db, ctx.now(), p.c.id, 'reopened');
      await onWrote(db, ctx.now(), p.c.id);
      await assignSupport(ctx);
      return reply.status(201).send({ ok: true, id, urgent });
    });
    // Reopen: the problem came back (desk.reopenDays), within the open-case limit.
    app.post<{ Params: { id: string } }>('/v1/me/support/:id/reopen', async (req, reply) => {
      const p = await mine(req, reply);
      if (!p) return reply;
      if (p.c.state !== 'closed') return reply.send({ ok: true, state: p.c.state });
      if (!(await mayReopen(p.me, p.c, reply))) return reply;
      await db.query("UPDATE support_cases SET state = 'open', closed_at = NULL, stars = NULL, solved_by = NULL, updated_at = $2 WHERE id = $1", [p.c.id, ctx.now().toISOString()]);
      await say(db, ctx.now(), p.c.id, 'reopened');
      await onWrote(db, ctx.now(), p.c.id);
      await assignSupport(ctx);
      return reply.send({ ok: true, state: 'open' });
    });
    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/me/support/:id/writing', async (req, reply) => {
      const p = await mine(req, reply);
      if (!p) return reply;
      setDoing(p.c.id, 'you', req.body?.on === true);
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string }; Body: { stars?: unknown; solvedBy?: unknown } }>('/v1/me/support/:id/close', async (req, reply) => {
      const p = await mine(req, reply);
      if (!p) return reply;
      const stars = req.body?.stars;
      if (stars !== undefined && !(Number.isInteger(stars) && (stars as number) >= 1 && (stars as number) <= 5)) return fail(reply, 'invalid', 'Choose 1 to 5 stars.', { field: 'stars' });
      if (p.c.merged_into) return missing(reply);
      // "Yes, this solved it" under YuhAssist's answer: only before YuhSupport answered, and never rated as YuhSupport's help.
      const assist = req.body?.solvedBy === 'assist' && !p.c.first_answer_at && p.c.state === 'open';
      await db.query("UPDATE support_cases SET state = 'closed', closed_at = COALESCE(closed_at, $2), stars = CASE WHEN $4 THEN NULL ELSE COALESCE($3, stars) END, solved_by = CASE WHEN $4 THEN 'assist' ELSE solved_by END, taken_by = CASE WHEN $4 THEN NULL ELSE taken_by END WHERE id = $1", [p.c.id, ctx.now().toISOString(), assist ? null : (stars ?? null), assist]);
      if (p.c.state !== 'closed') {
        await db.query("UPDATE support_cases SET live = false, with_ids = '{}' WHERE id = $1", [p.c.id]);
        await unwant(db, p.c.id);
        if (assist) await say(db, ctx.now(), p.c.id, 'assistSolved');
        else await say(db, ctx.now(), p.c.id, 'closedYou');
        await assignSupport(ctx);
      }
      return reply.send({ ok: true });
    });

    // ---------- Staff: the YuhSupport desk ----------

    const desk = async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return null;
      const c = await caseOf(req.params.id);
      return c ? { staff, c } : (missing(reply), null);
    };
    const note = async (caseId: string, staff: string, words: string) => {
      const id = newId('supportNote', ctx.now().getTime());
      await db.query('INSERT INTO support_notes (id, case_id, staff_id, words, at) VALUES ($1, $2, $3, $4, $5)', [id, caseId, staff, words, ctx.now().toISOString()]);
      return id;
    };
    /** Taking a case is joining it; false when someone else was quicker. */
    const take = async (c: Case, staff: string) => {
      const done = await db.transaction(async (tx) => {
        const free = await tx.query('SELECT id FROM support_cases WHERE id = $1 AND taken_by IS NOT DISTINCT FROM $2 FOR UPDATE', [c.id, c.taken_by]);
        if (!free.length) return false;
        await join(tx, ctx.now(), c, staff, null, Boolean(T()));
        // Live only while they are here; a case answered later is a message, not a chat.
        await tx.query("UPDATE support_cases SET live = EXISTS (SELECT 1 FROM support_helpers WHERE staff_id = $2 AND status IN ('here', 'finishing')) WHERE id = $1", [c.id, staff]);
        return true;
      });
      if (done) await tellJoined(ctx, c.id);
      return done;
    };
    const looked = (staff: string, c: Case, what: 'case' | 'cart') => db.query('INSERT INTO support_looks (staff_id, case_id, what, at) SELECT $1, $2, $3, $4 WHERE NOT EXISTS (SELECT 1 FROM support_looks WHERE staff_id = $1 AND case_id = $2 AND what = $3 AND at > $5)', [staff, c.id, what, ctx.now().toISOString(), new Date(ctx.now().getTime() - 600_000).toISOString()]);

    // `view`: the cases taken by me, or closed ones rated low (desk.lowRatingFrom), besides the three states.
    app.get<{ Querystring: { state?: string; view?: string; service?: string; area?: string; lang?: string; country?: string } }>('/internal/v1/support', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const state = ['open', 'answered', 'closed'].includes(req.query.state ?? '') ? req.query.state! : 'open';
      const view = req.query.view === 'mine' || req.query.view === 'low' ? req.query.view : null;
      // Filters: service, area, language and country; each only narrows what the view shows.
      const q = req.query;
      const only = [q.service || null, q.area || null, q.lang || null, q.country || null];
      const narrow = "AND ($2::text IS NULL OR service = $2) AND ($3::text IS NULL OR area = $3) AND ($4::text IS NULL OR lang = $4) AND ($5::text IS NULL OR details->>'country' = $5)";
      const rows = view === 'mine'
        ? await db.query<Case>(`SELECT * FROM support_cases WHERE taken_by = $1 AND state <> 'closed' AND merged_into IS NULL ${narrow} ORDER BY urgent DESC, fast DESC, state, updated_at LIMIT 200`, [staff, ...only])
        : view === 'low'
          ? await db.query<Case>(`SELECT * FROM support_cases WHERE stars <= $1 AND merged_into IS NULL ${narrow} ORDER BY closed_at DESC LIMIT 200`, [S.desk.lowRatingFrom, ...only])
          : await db.query<Case>(`SELECT * FROM support_cases WHERE state = $1 AND merged_into IS NULL ${narrow} ORDER BY urgent DESC, CASE WHEN $1 = 'open' THEN fast ELSE false END DESC, CASE WHEN $1 = 'open' THEN updated_at END, updated_at DESC LIMIT 200`, [state, ...only]);
      const totals = Object.fromEntries((await db.query<{ state: string; n: number }>('SELECT state, count(*)::int AS n FROM support_cases WHERE merged_into IS NULL GROUP BY state')).map((r) => [r.state, r.n]));
      const mineN = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM support_cases WHERE taken_by = $1 AND state <> 'closed' AND merged_into IS NULL", [staff]))[0]!.n;
      const stars = (await db.query<{ n: number; mean: number | null }>('SELECT count(stars)::int AS n, avg(stars)::float AS mean FROM support_cases'))[0]!;
      // The list holds no words: opening a case is what is logged.
      return reply.send({ ok: true, here: (await db.query("SELECT 1 FROM support_helpers WHERE staff_id = $1 AND status <> 'away'", [staff])).length > 0, totals: { ...totals, mine: mineN }, rating: stars.n >= 5 ? { cases: stars.n, mean: stars.mean } : null, cases: rows.map((c) => ({ id: c.id, number: c.number, topic: c.topic, service: c.service, area: c.area, team: c.team, fast: c.fast, country: c.details.country ?? null, lang: c.lang, urgent: c.urgent, signedIn: c.user_id !== null, state: c.state, at: iso(c.updated_at), taken: !c.taken_by ? null : c.taken_by === staff ? 'you' : 'other', stars: view === 'low' ? c.stars : null })) });
    });
    // How the desk is doing (desk.totals): waiting cases and how long, by topic, language and country, small groups as
    // Other; how quickly first answers came and how many YuhAssist solved in the last 30 days. Never per staff member.
    app.get('/internal/v1/support/totals', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const now = ctx.now();
      const since = new Date(now.getTime() - S.desk.totals.days * DAY).toISOString();
      const waiting = await db.query<{ topic: string; service: string | null; area: string | null; lang: string; country: string | null; urgent: boolean; taken: boolean; at: string | Date }>("SELECT topic, service, area, lang, details->>'country' AS country, urgent, taken_by IS NOT NULL AS taken, updated_at AS at FROM support_cases WHERE state = 'open' AND merged_into IS NULL");
      const group = (key: (r: (typeof waiting)[number]) => string | null) => {
        const n = new Map<string, number>();
        for (const r of waiting) n.set(key(r) ?? 'other', (n.get(key(r) ?? 'other') ?? 0) + 1);
        const out: Array<{ id: string; n: number }> = [];
        let other = 0;
        for (const [id, c] of n) if (c >= S.desk.totals.groupsFrom && id !== 'other') out.push({ id, n: c }); else other += c;
        out.sort((a, b) => b.n - a.n || a.id.localeCompare(b.id));
        return other ? [...out, { id: 'other', n: other }] : out;
      };
      const minutes = (d: string | Date) => Math.max(0, Math.round((now.getTime() - new Date(d).getTime()) / 60_000));
      const firsts = (await db.query<{ m: number }>("SELECT extract(epoch FROM first_answer_at - created_at)::float / 60 AS m FROM support_cases WHERE first_answer_at IS NOT NULL AND created_at > $1 ORDER BY 1", [since])).map((r) => r.m);
      const month = (await db.query<{ opened: number; assist: number }>("SELECT count(*)::int AS opened, count(*) FILTER (WHERE solved_by = 'assist')::int AS assist FROM support_cases WHERE created_at > $1 AND merged_into IS NULL", [since]))[0]!;
      return reply.send({
        ok: true, days: S.desk.totals.days, waiting: waiting.length, urgent: waiting.filter((r) => r.urgent).length, untaken: waiting.filter((r) => !r.taken).length,
        oldestMinutes: waiting.length ? Math.max(...waiting.map((r) => minutes(r.at))) : null,
        firstAnswerMinutes: firsts.length ? Math.round(firsts[Math.floor((firsts.length - 1) / 2)]!) : null,
        opened: month.opened, solvedByAssist: month.assist,
        byTopic: group((r) => r.topic), byService: group((r) => r.service), byArea: group((r) => (r.service && r.area ? `${r.service}/${r.area}` : null)), byLang: group((r) => r.lang), byCountry: group((r) => r.country),
      });
    });
    app.get<{ Params: { id: string } }>('/internal/v1/support/:id', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      await looked(p.staff, p.c, 'case');
      const list = await thread(p.c.id);
      await db.query('UPDATE support_messages SET received_at = COALESCE(received_at, $2), read_at = $2 WHERE case_id = $1 AND staff_id IS NULL AND read_at IS NULL', [p.c.id, ctx.now().toISOString()]);
      const username = !p.c.user_id ? null : (await db.query<{ name: string }>("SELECT name FROM usernames WHERE owner_id = $1 AND status = 'current'", [p.c.user_id]))[0]?.name ?? null;
      const notes = await db.query<{ id: string; staff_id: string; words: string; at: string | Date }>('SELECT id, staff_id, words, at FROM support_notes WHERE case_id = $1 ORDER BY at, id', [p.c.id]);
      const linked = await db.query<{ id: string; number: string; state: string; why: string }>(
        `SELECT id, number, state, 'follows' AS why FROM support_cases WHERE id = $1
         UNION ALL SELECT id, number, state, 'followed' FROM support_cases WHERE follows = $2
         UNION ALL SELECT id, number, state, 'joined' FROM support_cases WHERE merged_into = $2`, [p.c.follows, p.c.id]);
      // Other open cases of the same person, which can be joined into this one.
      const others = p.c.user_id ? await db.query<{ id: string; number: string; topic: string; service: string | null; area: string | null }>("SELECT id, number, topic, service, area FROM support_cases WHERE user_id = $1 AND id <> $2 AND merged_into IS NULL AND state <> 'closed' ORDER BY updated_at DESC LIMIT 10", [p.c.user_id, p.c.id]) : [];
      const reads = assistReads(list.filter((m) => !m.staff_id).map((m) => m.words).join(' '), p.c.lang);
      return reply.send({
        ok: true, id: p.c.id, number: p.c.number, topic: p.c.topic, service: p.c.service, area: p.c.area, item: p.c.item, team: p.c.team, fast: p.c.fast, lang: p.c.lang, urgent: p.c.urgent, state: p.c.state, stars: p.c.stars, details: p.c.details, username, signedIn: p.c.user_id !== null, writing: doing(p.c.id, 'you'), translates: Boolean(T()), cart: p.c.topic === 'cart' && p.c.user_id !== null,
        taken: !p.c.taken_by ? null : p.c.taken_by === p.staff ? 'you' : 'other', with: p.c.with_ids.includes(p.staff), helper: await helperName(db, p.c.taken_by), live: await liveState(db, p.c, ctx.now()), events: await eventsOf(db, p.c.id, true),
        assist: reads ? { ...reads, team: teamGuess(reads.fact) } : null, tried: await triedOf(db, p.c.id), mergedInto: p.c.merged_into, solvedBy: p.c.solved_by,
        hurt: await hurtIn(db, p.c.id), notes: notes.map((n) => ({ id: n.id, you: n.staff_id === p.staff, words: n.words, at: iso(n.at) })),
        linked, joinable: others,
        messages: list.map((m) => ({ id: m.id, staff: Boolean(m.staff_id), you: m.staff_id === p.staff, by: m.by_name, words: m.words, translated: m.translated, photo: m.photo_id, at: iso(m.at), ...(m.staff_id ? { sign: m.read_at ? 'read' : m.received_at ? 'received' : 'sent' } : {}) })),
      });
    });
    app.get<{ Params: { id: string; photoId: string } }>('/internal/v1/support/:id/photos/:photoId', async (req, reply) => {
      const p = await desk(req, reply);
      return p ? sendPhoto(reply, p.c, req.params.photoId, undefined) : reply;
    });
    // Only in a case the person opened about their YuhCart, and every look is logged.
    app.get<{ Params: { id: string } }>('/internal/v1/support/:id/cart', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      if (!p.c.user_id || p.c.topic !== 'cart' || p.c.state === 'closed') return fail(reply, 'forbidden', 'A YuhCart can be seen only in an open case about YuhCart.');
      await looked(p.staff, p.c, 'cart');
      return reply.send({ ok: true, items: (await db.query<{ kind: string; title: string | null; qty: number; state: string }>("SELECT kind, title, qty, state FROM pay_cart_items WHERE user_id = $1 AND state <> 'gone' ORDER BY added_at", [p.c.user_id])).map((i) => ({ kind: i.kind, title: i.title, qty: i.qty, later: i.state !== 'in' })) });
    });
    app.post<{ Params: { id: string }; Body: { words?: unknown } }>('/internal/v1/support/:id/messages', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      if (p.c.merged_into) return fail(reply, 'conflict', 'This case was joined into another. Answer there.');
      if (p.c.taken_by && p.c.taken_by !== p.staff && !p.c.with_ids.includes(p.staff)) return fail(reply, 'conflict', 'Someone else has taken this case. Take it over first.');
      const m = await checked(reply, null, { words: req.body?.words });
      if (!m) return reply;
      if (hurts(worstOf(kindCheck(m.words)))) return fail(reply, 'invalid', 'Some of these words may hurt. Say it another way before you send it.', { field: 'words' });
      setDoing(p.c.id, 'staff', false);
      const now = ctx.now();
      // Answering a case nobody has taken takes it, and the person sees who joined.
      if (!p.c.taken_by) await take(p.c, p.staff);
      const id = await add(p.c, { staff: p.staff, ...m });
      await db.query("UPDATE support_cases SET state = 'answered', closed_at = NULL, updated_at = $2, mailed_at = NULL, raised_at = NULL, first_answer_at = COALESCE(first_answer_at, $2) WHERE id = $1", [p.c.id, now.toISOString()]);
      // One waiting notice for each case; with the case open in front of them it is read at once.
      if (p.c.user_id) {
        await db.query("DELETE FROM notifications WHERE user_id = $1 AND kind = 'support' AND subject = $2 AND read_at IS NULL", [p.c.user_id, p.c.id]);
        await notify(db, { userId: p.c.user_id, kind: 'support', subject: p.c.id, link: { supportId: p.c.id }, now });
      }
      return reply.status(201).send({ ok: true, id });
    });
    // Take a case, take it over from someone else (recorded in its notes), or hand it back.
    app.post<{ Params: { id: string }; Body: { over?: unknown } }>('/internal/v1/support/:id/take', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      if (p.c.merged_into || p.c.state === 'closed') return fail(reply, 'conflict', 'Only a case that is still open can be taken.');
      if (p.c.taken_by === p.staff) return reply.send({ ok: true, taken: 'you' });
      if (p.c.taken_by && req.body?.over !== true) return fail(reply, 'conflict', 'Someone else has taken this case. Take it over only if they can’t carry on.');
      if (!(await take(p.c, p.staff))) return fail(reply, 'conflict', 'Someone took this case just now. Look again.');
      if (p.c.taken_by) await note(p.c.id, p.staff, 'Took this case over.');
      return reply.send({ ok: true, taken: 'you' });
    });
    app.post<{ Params: { id: string } }>('/internal/v1/support/:id/release', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      if (p.c.taken_by !== p.staff) return fail(reply, 'conflict', 'Only the person who took this case can hand it back.');
      // In a live chat the person is told, and someone else is found; otherwise anyone can take it.
      if (p.c.live) {
        await release(ctx, p.staff, p.c.id, 'left');
        await assignSupport(ctx);
      } else await db.query('UPDATE support_cases SET taken_by = NULL, taken_at = NULL WHERE id = $1', [p.c.id]);
      return reply.send({ ok: true, taken: null });
    });
    // Notes only staff see (desk.notes), checked like every message: no card or account numbers.
    app.post<{ Params: { id: string }; Body: { words?: unknown } }>('/internal/v1/support/:id/notes', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      const words = typeof req.body?.words === 'string' ? req.body.words.trim() : '';
      if (!words) return fail(reply, 'invalid', 'Write the note.', { field: 'words' });
      if ([...words].length > S.desk.notes.maxChars) return fail(reply, 'invalid', `Write up to ${S.desk.notes.maxChars} characters.`, { field: 'words' });
      if (holdsNumbers(words)) return fail(reply, 'invalid', 'Take out card and account numbers. Notes never hold them.', { field: 'words' });
      return reply.status(201).send({ ok: true, id: await note(p.c.id, p.staff, words) });
    });
    // Saved replies: YuhShi's approved answers, the ones YuhAssist finds for the person's words first. Each in the
    // language staff write in (English) and in the person's, for when translation isn't connected.
    app.get<{ Params: { id: string } }>('/internal/v1/support/:id/replies', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      const theirs = (await db.query<{ words: string }>('SELECT words FROM support_messages WHERE case_id = $1 AND staff_id IS NULL ORDER BY at, id', [p.c.id])).map((m) => m.words).join(' ');
      const vars = { minutes: edits.words.editMinutes, times: edits.words.maxEdits, hours: edits.deleting.forEveryoneHours } as never;
      const lang = siteLanguages.includes(p.c.lang) ? p.c.lang : 'en';
      const en = (k: string) => wordsIn('en').t(k as never, vars);
      const own = (k: string) => wordsIn(lang).t(k as never, vars);
      const order = savedReplies(theirs, own, new Intl.Collator('en').compare);
      return reply.send({ ok: true, lang, replies: order.map((r) => ({ id: r.id, fits: r.fits, question: en(`assist.q.${r.id}`), words: en(`assist.a.${r.id}`), theirs: lang === 'en' ? null : own(`assist.a.${r.id}`) })) });
    });
    // Join another open case of the same signed-in person into this one (desk.merge): nothing is lost.
    app.post<{ Params: { id: string }; Body: { from?: unknown } }>('/internal/v1/support/:id/merge', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      const from = typeof req.body?.from === 'string' ? await caseOf(req.body.from) : null;
      if (!from || from.id === p.c.id) return fail(reply, 'invalid', 'Choose the case to join into this one.', { field: 'from' });
      if (!p.c.user_id || from.user_id !== p.c.user_id) return fail(reply, 'forbidden', 'Only two cases of the same signed-in person can be joined.');
      if (p.c.merged_into || from.merged_into) return fail(reply, 'conflict', 'One of these cases was already joined into another.');
      const now = ctx.now().toISOString();
      await db.transaction(async (tx) => {
        await tx.query('UPDATE support_messages SET case_id = $2 WHERE case_id = $1', [from.id, p.c.id]);
        await tx.query('UPDATE support_notes SET case_id = $2 WHERE case_id = $1', [from.id, p.c.id]);
        await tx.query('UPDATE support_events SET case_id = $2 WHERE case_id = $1', [from.id, p.c.id]);
        await tx.query('DELETE FROM support_wants WHERE case_id = $1', [from.id]);
        await tx.query("UPDATE support_cases SET merged_into = $2, state = 'closed', closed_at = $3, taken_by = NULL, live = false, with_ids = '{}', updated_at = $3 WHERE id = $1", [from.id, p.c.id, now]);
        await tx.query("UPDATE support_cases SET urgent = urgent OR $2, state = CASE WHEN $3 = 'open' THEN 'open' ELSE state END, closed_at = CASE WHEN $3 = 'open' THEN NULL ELSE closed_at END, updated_at = $4 WHERE id = $1", [p.c.id, from.urgent, from.state, now]);
        await tx.query('INSERT INTO support_notes (id, case_id, staff_id, words, at) VALUES ($1, $2, $3, $4, $5)', [newId('supportNote', ctx.now().getTime()), p.c.id, p.staff, `Joined ${from.number} into this case.`, now]);
      });
      if (from.user_id) await db.query("DELETE FROM notifications WHERE user_id = $1 AND kind = 'support' AND subject = $2", [from.user_id, from.id]);
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/internal/v1/support/:id/writing', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      setDoing(p.c.id, 'staff', req.body?.on === true);
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string } }>('/internal/v1/support/:id/close', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      if (p.c.state === 'open') return fail(reply, 'conflict', 'Answer this case before you close it.');
      if (p.c.taken_by && p.c.taken_by !== p.staff) return fail(reply, 'conflict', 'Someone else has taken this case. Take it over first.');
      await db.query("UPDATE support_cases SET state = 'closed', live = false, with_ids = '{}', closed_at = COALESCE(closed_at, $2) WHERE id = $1", [p.c.id, ctx.now().toISOString()]);
      if (p.c.state !== 'closed') {
        await unwant(db, p.c.id);
        await say(db, ctx.now(), p.c.id, 'closedBy', { name: await helperName(db, p.staff), staff: p.staff });
        // Kind to staff: a short pause after a chat about danger (assigning.restMinutesAfterDanger).
        if (p.c.urgent) await db.query('UPDATE support_helpers SET rest_until = $2 WHERE staff_id = $1', [p.staff, new Date(ctx.now().getTime() + S.assigning.restMinutesAfterDanger * 60_000).toISOString()]);
        await assignSupport(ctx);
      }
      return reply.send({ ok: true });
    });
  };
}

/** Every five minutes: one email for an answer not read yet, quiet cases closed, old ones deleted with their pictures. */
export async function sweepSupport(ctx: AppContext): Promise<{ mailed: number; closed: number; deleted: number }> {
  const db = ctx.db;
  const now = ctx.now();
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  let mailed = 0;
  for (const c of await db.query<{ id: string; number: string; lang: string; user_id: string | null; email: string | null; open_key: string | null }>(
    `SELECT c.id, c.number, c.lang, c.open_key, c.user_id, COALESCE(c.email, u.email) AS email FROM support_cases c LEFT JOIN users u ON u.id = c.user_id
      WHERE c.state = 'answered' AND c.mailed_at IS NULL AND EXISTS (SELECT 1 FROM support_messages m WHERE m.case_id = c.id AND m.staff_id IS NOT NULL AND m.read_at IS NULL AND m.at < $1) LIMIT 200`, [ago(S.unreadEmailMinutes * 60_000)])) {
    if (c.email) {
      // The answer itself is never in the email: it may be private. One that can't go now is tried again by itself.
      const path = c.open_key ? `${ctx.siteOrigin}${siteFolder(c.lang)}/support/case?key=${c.open_key}` : '/support';
      if ((await post(ctx, { kind: 'case-answered', key: `${c.id}:${now.toISOString()}`, userId: c.user_id, ...(c.user_id ? {} : { to: c.email }), lang: c.lang, said: { vars: { number: c.number }, facts: [['post.fact.case', c.number]], path } })) === 'sent') mailed++;
    }
    await db.query('UPDATE support_cases SET mailed_at = $2 WHERE id = $1', [c.id, now.toISOString()]);
  }
  const closed = (await db.query("UPDATE support_cases SET state = 'closed', live = false, with_ids = '{}', closed_at = $1 WHERE state = 'answered' AND updated_at < $2 RETURNING id", [now.toISOString(), ago(S.closesAfterDays * DAY)])).length;
  const before = new Date(now);
  before.setUTCFullYear(before.getUTCFullYear() - S.keepYearsAfterClose);
  const old = (await db.query<{ id: string }>("SELECT id FROM support_cases WHERE state = 'closed' AND closed_at < $1 LIMIT 200", [before.toISOString()])).map((r) => r.id);
  // Pictures of deleted cases, and ones added but never sent.
  for (const p of await db.query<{ id: string; user_id: string; file_key: string | null; sizes: string | null }>("SELECT id, user_id, file_key, sizes FROM profile_photos WHERE video_id = 'support' AND status <> 'escalated' AND ((comment_id IS NULL AND created_at < $2) OR comment_id IN (SELECT id FROM support_messages WHERE case_id = ANY($1)))", [old, ago(DAY)])) await removePhoto(ctx, p);
  await db.query('DELETE FROM support_looks WHERE case_id = ANY($1)', [old]);
  await db.query('DELETE FROM support_cases WHERE id = ANY($1)', [old]);
  return { mailed, closed, deleted: old.length };
}
