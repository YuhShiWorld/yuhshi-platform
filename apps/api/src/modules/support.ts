import { randomInt } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import { words as wordsIn } from '@yuhshi/i18n';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { siteLanguages } from '@yuhshi/registers';
import { assistFind } from '@yuhshi/registers/assist';
import { edits } from '@yuhshi/registers/edits';
import { helpGroups, isTopic, support as S, type CaseState } from '@yuhshi/registers/support';
import { labelsForText, sizeFor } from '@yuhshi/scan';
import { randomToken, requireUser } from '../auth';
import { post } from '../post/send';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { notify } from './notifications';
import { removePhoto, sizeKey, uploadPicture, widths } from './photos';

/**
 * YuhSupport and live help (registers/support.v1.json; build session M1): a case is a conversation with a person from
 * YuhShi. Live help is only that person being there now, switched on in the Console; nobody there is said plainly.
 */
type Case = { id: string; number: string; user_id: string | null; open_key: string | null; email: string | null; topic: string; lang: string; details: Record<string, string>; urgent: boolean; state: CaseState; created_at: string | Date; updated_at: string | Date; closed_at: string | Date | null; stars: number | null; mailed_at: string | Date | null };
type Message = { id: string; case_id: string; staff_id: string | null; words: string; translated: string | null; photo_id: string | null; at: string | Date; received_at: string | Date | null; read_at: string | Date | null };
const DAY = 86_400_000;
const ROLE = 'feedback'; // "support" once the Console has that role (waitsFor.role).
const iso = (d: string | Date) => new Date(d).toISOString();
const NUMBERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const caseNumber = () => `YS-${Array.from({ length: 6 }, () => NUMBERS[randomInt(NUMBERS.length)]).join('')}`;

/** Which staff are there now, and who is writing in which case: only in this server's memory, for seconds. */
const here = new Map<string, number>();
const writing = new Map<string, number>();
export const someoneHere = (now: number) => [...here.values()].some((until) => until > now);
export const resetSupportMemory = () => (here.clear(), writing.clear());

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
    const now = ctx.now();
    const id = newId('supportMessage', now.getTime());
    // A person writes in their own language and so does staff; each reads the other's in theirs once translation is connected.
    const translated = m.words && T() && c.lang !== 'en' ? await T()!.translate(m.words, m.staff ? 'en' : c.lang, m.staff ? c.lang : 'en', []).catch(() => null) : null;
    await db.query('INSERT INTO support_messages (id, case_id, staff_id, words, translated, photo_id, at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [id, c.id, m.staff, m.words, translated, m.photo, now.toISOString()]);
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
      return reply.send({ ok: true, topics: S.topics.map((id) => ({ id, name: t(`support.topic.${id}`) })), groups: helpGroups.map((g) => ({ id: g.id, title: t(`support.group.${g.id}`), answers: g.facts.map((f) => ({ id: f.id, question: t(`assist.q.${f.id}`), answer: t(`assist.a.${f.id}`), screen: f.screen ? t(`assist.screen.${f.id}`) : null })) })) });
    });
    const byKey = async (key: unknown, reply: FastifyReply) => {
      const c = typeof key === 'string' && key.length >= 20 && key.length <= 200 ? (await db.query<Case>('SELECT * FROM support_cases WHERE open_key = $1', [key]))[0] : undefined;
      return c ?? (missing(reply), null);
    };
    app.post<{ Body: { topic?: unknown; words?: unknown; lang?: unknown; email?: unknown } }>('/v1/public/support', async (req, reply) => {
      const b = req.body ?? {};
      if (!isTopic(b.topic)) return fail(reply, 'invalid', 'Choose what it is about.', { field: 'topic' });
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
      await db.query("INSERT INTO support_cases (id, number, open_key, email, topic, lang, details, urgent, state, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, '{}', $7, 'open', $8, $8)", [c.id, c.number, key, email || null, b.topic, lang, urgent, now.toISOString()]);
      await add(c, { staff: null, ...m });
      return reply.status(201).send({ ok: true, key, number: c.number, urgent });
    });
    app.post<{ Body: { key?: unknown } }>('/v1/public/support/open', async (req, reply) => {
      const c = await byKey(req.body?.key, reply);
      if (!c) return reply;
      const list = await thread(c.id);
      await db.query('UPDATE support_messages SET received_at = COALESCE(received_at, $2), read_at = $2 WHERE case_id = $1 AND staff_id IS NOT NULL AND read_at IS NULL', [c.id, ctx.now().toISOString()]);
      return reply.send({ ok: true, number: c.number, topic: c.topic, state: c.state, urgent: c.urgent, here: someoneHere(ctx.now().getTime()), messages: list.map((m) => ({ mine: !m.staff_id, words: m.staff_id ? (m.translated ?? m.words) : m.words, at: iso(m.at), read: Boolean(m.read_at) })) });
    });
    app.post<{ Body: { key?: unknown; words?: unknown } }>('/v1/public/support/messages', async (req, reply) => {
      const c = await byKey(req.body?.key, reply);
      if (!c) return reply;
      const m = await checked(reply, null, { words: req.body?.words });
      if (!m) return reply;
      const n = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM support_messages WHERE case_id = $1 AND staff_id IS NULL AND at > $2', [c.id, new Date(ctx.now().getTime() - 3_600_000).toISOString()]))[0]!.n;
      if (n >= S.limits.messagesPerHour) return fail(reply, 'rateLimited', 'That is a lot of messages in a short time. Try again in a little while.');
      await add(c, { staff: null, ...m });
      await db.query("UPDATE support_cases SET state = 'open', closed_at = NULL, updated_at = $2, urgent = urgent OR $3 WHERE id = $1", [c.id, ctx.now().toISOString(), looksUrgent(m.words, c.lang)]);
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

    app.get('/v1/me/support', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const rows = await db.query<Case & { words: string | null; theirs: boolean | null; unread: boolean }>(
        `SELECT c.*, l.words, l.staff_id IS NOT NULL AS theirs, EXISTS (SELECT 1 FROM support_messages u WHERE u.case_id = c.id AND u.staff_id IS NOT NULL AND u.read_at IS NULL) AS unread
           FROM support_cases c LEFT JOIN LATERAL (SELECT COALESCE(CASE WHEN staff_id IS NOT NULL THEN translated END, words) AS words, staff_id FROM support_messages WHERE case_id = c.id ORDER BY at DESC, id DESC LIMIT 1) l ON true
          WHERE c.user_id = $1 ORDER BY c.updated_at DESC LIMIT 100`, [me]);
      await db.query('UPDATE support_messages m SET received_at = $2 FROM support_cases c WHERE c.id = m.case_id AND c.user_id = $1 AND m.staff_id IS NOT NULL AND m.received_at IS NULL', [me, ctx.now().toISOString()]);
      return reply.send({ ok: true, here: someoneHere(ctx.now().getTime()), cases: rows.map((c) => ({ id: c.id, number: c.number, topic: c.topic, state: c.state, at: iso(c.updated_at), unread: c.unread, last: c.words ?? '', theirs: c.theirs === true })) });
    });

    app.post<{ Body: { topic?: unknown; words?: unknown; photo?: unknown; lang?: unknown; details?: unknown } }>('/v1/me/support', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const b = req.body ?? {};
      if (!isTopic(b.topic)) return fail(reply, 'invalid', 'Choose what it is about.', { field: 'topic' });
      const m = await checked(reply, me, b);
      if (!m || (await busy(me, reply))) return reply;
      if ((await db.query("SELECT 1 FROM support_cases WHERE user_id = $1 AND state <> 'closed'", [me])).length >= S.limits.openCases) return fail(reply, 'conflict', `You have ${S.limits.openCases} open cases. Write in one of them, or close one first.`);
      const lang = typeof b.lang === 'string' && /^[a-z]{2,3}$/.test(b.lang) ? b.lang : 'en';
      const given = b.details && typeof b.details === 'object' ? (b.details as Record<string, unknown>) : {};
      const details = Object.fromEntries(S.details.filter((k) => typeof given[k] === 'string' && given[k]).map((k) => [k, String(given[k]).slice(0, 80)]));
      const now = ctx.now().toISOString();
      const urgent = looksUrgent(m.words, lang);
      const c = { id: newId('supportCase', ctx.now().getTime()), number: caseNumber(), lang };
      await db.query("INSERT INTO support_cases (id, number, user_id, topic, lang, details, urgent, state, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8, $8)", [c.id, c.number, me, b.topic, lang, JSON.stringify(details), urgent, now]);
      await add(c, { staff: null, ...m });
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
      await db.query("UPDATE notifications SET read_at = $3 WHERE user_id = $1 AND subject = $2 AND kind = 'support' AND read_at IS NULL", [p.me, p.c.id, now]);
      const waiting = new Set((await db.query<{ id: string }>("SELECT id FROM profile_photos WHERE user_id = $1 AND video_id = 'support' AND status = 'checking'", [p.me])).map((r) => r.id));
      return reply.send({
        ok: true, id: p.c.id, number: p.c.number, topic: p.c.topic, state: p.c.state, stars: p.c.stars, here: someoneHere(ctx.now().getTime()), writing: doing(p.c.id, 'staff'),
        messages: list.map((m) => ({ id: m.id, mine: !m.staff_id, words: m.staff_id ? (m.translated ?? m.words) : m.words, translated: Boolean(m.staff_id && m.translated), photo: m.photo_id, checking: m.photo_id ? waiting.has(m.photo_id) : false, at: iso(m.at), fresh: Boolean(m.staff_id && !m.read_at), ...(m.staff_id ? {} : { sign: m.read_at ? 'read' : m.received_at ? 'received' : 'sent' }) })),
      });
    });
    app.get<{ Params: { id: string; photoId: string }; Querystring: { w?: string } }>('/v1/me/support/:id/photos/:photoId', async (req, reply) => {
      const p = await mine(req, reply);
      return p ? sendPhoto(reply, p.c, req.params.photoId, req.query.w) : reply;
    });

    app.post<{ Params: { id: string }; Body: { words?: unknown; photo?: unknown } }>('/v1/me/support/:id/messages', async (req, reply) => {
      const p = await mine(req, reply);
      if (!p) return reply;
      const m = await checked(reply, p.me, req.body);
      if (!m || (await busy(p.me, reply))) return reply;
      setDoing(p.c.id, 'you', false);
      const id = await add(p.c, { staff: null, ...m });
      const urgent = looksUrgent(m.words, p.c.lang);
      // Writing in a closed case opens it again.
      await db.query("UPDATE support_cases SET state = 'open', closed_at = NULL, stars = NULL, updated_at = $2, urgent = urgent OR $3 WHERE id = $1", [p.c.id, ctx.now().toISOString(), urgent]);
      return reply.status(201).send({ ok: true, id, urgent });
    });
    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/me/support/:id/writing', async (req, reply) => {
      const p = await mine(req, reply);
      if (!p) return reply;
      setDoing(p.c.id, 'you', req.body?.on === true);
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string }; Body: { stars?: unknown } }>('/v1/me/support/:id/close', async (req, reply) => {
      const p = await mine(req, reply);
      if (!p) return reply;
      const stars = req.body?.stars;
      if (stars !== undefined && !(Number.isInteger(stars) && (stars as number) >= 1 && (stars as number) <= 5)) return fail(reply, 'invalid', 'Choose 1 to 5 stars.', { field: 'stars' });
      await db.query("UPDATE support_cases SET state = 'closed', closed_at = COALESCE(closed_at, $2), stars = COALESCE($3, stars) WHERE id = $1", [p.c.id, ctx.now().toISOString(), stars ?? null]);
      return reply.send({ ok: true });
    });

    // ---------- Staff: the YuhSupport desk ----------

    const desk = async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return null;
      const c = await caseOf(req.params.id);
      return c ? { staff, c } : (missing(reply), null);
    };
    const looked = (staff: string, c: Case, what: 'case' | 'cart') => db.query('INSERT INTO support_looks (staff_id, case_id, what, at) SELECT $1, $2, $3, $4 WHERE NOT EXISTS (SELECT 1 FROM support_looks WHERE staff_id = $1 AND case_id = $2 AND what = $3 AND at > $5)', [staff, c.id, what, ctx.now().toISOString(), new Date(ctx.now().getTime() - 600_000).toISOString()]);

    app.get<{ Querystring: { state?: string } }>('/internal/v1/support', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const state = ['open', 'answered', 'closed'].includes(req.query.state ?? '') ? req.query.state! : 'open';
      const rows = await db.query<Case>("SELECT * FROM support_cases WHERE state = $1 ORDER BY urgent DESC, CASE WHEN $1 = 'open' THEN updated_at END, updated_at DESC LIMIT 200", [state]);
      const totals = Object.fromEntries((await db.query<{ state: string; n: number }>('SELECT state, count(*)::int AS n FROM support_cases GROUP BY state')).map((r) => [r.state, r.n]));
      const stars = (await db.query<{ n: number; mean: number | null }>('SELECT count(stars)::int AS n, avg(stars)::float AS mean FROM support_cases'))[0]!;
      // The list holds no words: opening a case is what is logged.
      return reply.send({ ok: true, here: (here.get(staff) ?? 0) > ctx.now().getTime(), totals, rating: stars.n >= 5 ? { cases: stars.n, mean: stars.mean } : null, cases: rows.map((c) => ({ id: c.id, number: c.number, topic: c.topic, lang: c.lang, urgent: c.urgent, signedIn: c.user_id !== null, at: iso(c.updated_at) })) });
    });
    // "I'm here": repeated while the desk is open; it ends by itself when the desk is closed.
    app.post<{ Body: { on?: unknown } }>('/internal/v1/support/here', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      if (req.body?.on === true) here.set(staff, ctx.now().getTime() + S.live.awaySeconds * 1000);
      else here.delete(staff);
      return reply.send({ ok: true, here: here.has(staff) });
    });
    app.get<{ Params: { id: string } }>('/internal/v1/support/:id', async (req, reply) => {
      const p = await desk(req, reply);
      if (!p) return reply;
      await looked(p.staff, p.c, 'case');
      const list = await thread(p.c.id);
      await db.query('UPDATE support_messages SET received_at = COALESCE(received_at, $2), read_at = $2 WHERE case_id = $1 AND staff_id IS NULL AND read_at IS NULL', [p.c.id, ctx.now().toISOString()]);
      const username = !p.c.user_id ? null : (await db.query<{ name: string }>("SELECT name FROM usernames WHERE owner_id = $1 AND status = 'current'", [p.c.user_id]))[0]?.name ?? null;
      return reply.send({
        ok: true, id: p.c.id, number: p.c.number, topic: p.c.topic, lang: p.c.lang, urgent: p.c.urgent, state: p.c.state, stars: p.c.stars, details: p.c.details, username, signedIn: p.c.user_id !== null, writing: doing(p.c.id, 'you'), translates: Boolean(T()), cart: p.c.topic === 'cart' && p.c.user_id !== null,
        messages: list.map((m) => ({ id: m.id, staff: Boolean(m.staff_id), you: m.staff_id === p.staff, words: m.words, translated: m.translated, photo: m.photo_id, at: iso(m.at), ...(m.staff_id ? { sign: m.read_at ? 'read' : m.received_at ? 'received' : 'sent' } : {}) })),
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
      const m = await checked(reply, null, { words: req.body?.words });
      if (!m) return reply;
      setDoing(p.c.id, 'staff', false);
      const id = await add(p.c, { staff: p.staff, ...m });
      const now = ctx.now();
      await db.query("UPDATE support_cases SET state = 'answered', closed_at = NULL, updated_at = $2, mailed_at = NULL WHERE id = $1", [p.c.id, now.toISOString()]);
      // One waiting notice for each case; with the case open in front of them it is read at once.
      if (p.c.user_id) {
        await db.query("DELETE FROM notifications WHERE user_id = $1 AND kind = 'support' AND subject = $2 AND read_at IS NULL", [p.c.user_id, p.c.id]);
        await notify(db, { userId: p.c.user_id, kind: 'support', subject: p.c.id, link: { supportId: p.c.id }, now });
      }
      return reply.status(201).send({ ok: true, id });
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
      await db.query("UPDATE support_cases SET state = 'closed', closed_at = COALESCE(closed_at, $2) WHERE id = $1", [p.c.id, ctx.now().toISOString()]);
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
      const path = c.open_key ? `${ctx.siteOrigin}/${siteLanguages.includes(c.lang) ? c.lang : 'en'}/support/case?key=${c.open_key}` : '/support';
      if ((await post(ctx, { kind: 'case-answered', key: `${c.id}:${now.toISOString()}`, userId: c.user_id, ...(c.user_id ? {} : { to: c.email }), lang: c.lang, said: { vars: { number: c.number }, facts: [['post.fact.case', c.number]], path } })) === 'sent') mailed++;
    }
    await db.query('UPDATE support_cases SET mailed_at = $2 WHERE id = $1', [c.id, now.toISOString()]);
  }
  const closed = (await db.query("UPDATE support_cases SET state = 'closed', closed_at = $1 WHERE state = 'answered' AND updated_at < $2 RETURNING id", [now.toISOString(), ago(S.closesAfterDays * DAY)])).length;
  const before = new Date(now);
  before.setUTCFullYear(before.getUTCFullYear() - S.keepYearsAfterClose);
  const old = (await db.query<{ id: string }>("SELECT id FROM support_cases WHERE state = 'closed' AND closed_at < $1 LIMIT 200", [before.toISOString()])).map((r) => r.id);
  // Pictures of deleted cases, and ones added but never sent.
  for (const p of await db.query<{ id: string; user_id: string; file_key: string | null; sizes: string | null }>("SELECT id, user_id, file_key, sizes FROM profile_photos WHERE video_id = 'support' AND status <> 'escalated' AND ((comment_id IS NULL AND created_at < $2) OR comment_id IN (SELECT id FROM support_messages WHERE case_id = ANY($1)))", [old, ago(DAY)])) await removePhoto(ctx, p);
  await db.query('DELETE FROM support_looks WHERE case_id = ANY($1)', [old]);
  await db.query('DELETE FROM support_cases WHERE id = ANY($1)', [old]);
  return { mailed, closed, deleted: old.length };
}
