import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { isCountryCode } from '@yuhshi/geo';
import { languageCodes, reportReason } from '@yuhshi/registers';
import { answerFor, answerSigns, insights as R, isQuestionKind, minutesFor, payPerHour, surveyFlags, type Answer, type Question, type SurveyKind } from '@yuhshi/registers/insights';
import { siteOf, webAddress } from '@yuhshi/registers/yuhcheck';
import { sizeFor } from '@yuhshi/scan';
import { requireSession } from '../auth';
import { looksAfter } from '../campaigns';
import { checkLink } from '../check-links';
import { orgById } from '../orgs';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { addSurveyPicture, surveyPictures } from '../survey-pictures';
import { closeSurvey, costOf, dropSurveyPicture, newTakeId, payTake, placesLeft, surveyById, takeById, tellMaker, tellTaker, type Survey, type Take } from '../surveys';
import { featureOnFor } from '../switches';
import { offPlatform, people } from './posts';
import { blockedWith, cleanText } from './spaces';

/**
 * YuhSurvey (registers/insights.v1.json): a business writes a survey, a person at YuhShi checks it, the business pays for
 * everyone, and it opens. People see everything about it before they start, can stop at any time, and are paid in full.
 */
const ROLE = 'content';
const DAY = 86_400_000;
const S = R.survey;
const T = R.taking;
const X = R.test;
const FULL = 'Every place in this is taken.';
/** How a task went, for staff. */
const TASK = ['Yes, easily', 'Yes, with some trouble', 'No'];
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const CLEAR = 'can’t ask for or share phone numbers, addresses, other apps, links or payment details.';
type Member = { id: string; country: string | null; languages: string[]; age_checked_at: string | Date | null; created_at: string | Date };

export function surveysModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const none = (reply: FastifyReply) => (fail(reply, 'notFound', 'There is nothing here.'), null);
    async function who(req: FastifyRequest, reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(db, ctx.now(), req, reply);
      return s ? ((await db.query<Member>('SELECT id, country, languages, age_checked_at, created_at FROM users WHERE id = $1', [s.userId]))[0] ?? null) : null;
    }
    const nonProfit = async (orgId: string | null) => (orgId ? (await db.query('SELECT 1 FROM orgs WHERE id = $1 AND nonprofit_at IS NOT NULL', [orgId])).length > 0 : false);

    // ---- A business's surveys ----

    async function forSurvey(req: FastifyRequest, reply: FastifyReply): Promise<{ m: Member; s: Survey } | null> {
      const m = await who(req, reply);
      if (!m) return null;
      const s = await surveyById(db, (req.params as { id: string }).id);
      return s?.org_id && (await looksAfter(db, s.org_id, m.id)) ? { m, s } : none(reply);
    }
    const missing = (s: Survey) => [s.title.length < S.titleMin && 'title', s.purpose.length < S.purposeMin && 'purpose', s.kind === 'test' && !s.address && !s.pictures.length && 'try', !s.questions.some((q) => s.kind === 'survey' || q.kind === 'task') && 'questions', s.questions.some((q) => !q.ask || ((q.kind === 'one' || q.kind === 'several') && q.options.length < S.optionsMin)) && 'questions'].filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
    async function brandView(s: Survey) {
      const c = costOf(s, await nonProfit(s.org_id));
      const pictures = await surveyPictures(db, s);
      return { id: s.id, kind: s.kind, address: s.address, pictures: pictures.map((p) => ({ id: p.id, status: p.status, width: p.width, height: p.height })), orgId: s.org_id, title: s.title, purpose: s.purpose, lang: s.lang, countries: s.countries, questions: s.questions, minutes: s.minutes, hourCents: s.hour_cents, people: s.people, openDays: s.open_days, registered: s.registered, state: s.state, reason: s.reason, note: s.note, payCents: c.pay, feeCents: c.fee, totalCents: (c.pay + c.fee) * s.people, lowFee: await nonProfit(s.org_id), missing: missing(s), closesAt: iso(s.closes_at) };
    }
    const sendSurvey = async (reply: FastifyReply, id: string) => reply.send({ ok: true, survey: await brandView((await surveyById(db, id))!) });

    function read(b: Record<string, unknown>, kind: SurveyKind): { set: Record<string, unknown> } | { field: string; message: string } {
      const set: Record<string, unknown> = {};
      const no = (field: string, message: string) => ({ field, message });
      const whole = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && Number(v) >= min && Number(v) <= max;
      const words = (v: unknown, max: number) => {
        const t = cleanText(v, max);
        return [...t].length > max ? null : t;
      };
      for (const [key, max] of [['title', S.titleMax], ['purpose', S.purposeMax], ['registered', 200]] as const) {
        if (b[key] === undefined) continue;
        const t = words(b[key], max);
        if (t === null) return no(key, `Keep it under ${max} characters.`);
        if (key !== 'registered' && offPlatform(t)) return no(key, `A survey ${CLEAR}`);
        set[key] = key === 'title' ? t.replace(/\s+/g, ' ') : t;
      }
      if (kind === 'test' && b.address !== undefined) {
        const typed = typeof b.address === 'string' ? b.address.trim() : '';
        const url = typed ? webAddress(typed) : null;
        // Nothing in it that says who someone is, and nothing sent unprotected.
        if (typed && (!url || url.length > X.addressMax || !url.startsWith('https://') || new URL(url).username)) return no('address', 'Write the whole address of the page. It has to start with https://');
        set.address = url;
      }
      if (b.lang !== undefined) {
        if (!(languageCodes as readonly unknown[]).includes(b.lang)) return no('lang', 'Choose the language the questions are written in.');
        set.lang = b.lang;
      }
      if (b.countries !== undefined) {
        if (!Array.isArray(b.countries) || b.countries.length > 250 || !b.countries.every((c) => typeof c === 'string' && isCountryCode(c))) return no('countries', 'Choose countries from the list.');
        set.countries = [...new Set(b.countries)];
      }
      if (b.questions !== undefined) {
        if (!Array.isArray(b.questions) || b.questions.length > S.questionsMax) return no('questions', `A survey can have up to ${S.questionsMax} questions.`);
        const out: Question[] = [];
        for (const [i, q] of (b.questions as Array<Record<string, unknown>>).entries()) {
          const ask = words(q?.ask, S.askMax);
          const chosen = q?.kind === 'one' || q?.kind === 'several';
          const options = chosen && Array.isArray(q.options) ? q.options.map((o) => words(o, S.optionMax)?.replace(/\s+/g, ' ') ?? null) : [];
          if (ask === null || !isQuestionKind(q?.kind, kind) || options.includes(null) || options.length > S.optionsMax) return no('questions', `Look at question ${i + 1} again: it is too long, or has too many answers.`);
          const kept = options.filter((o): o is string => !!o);
          if (new Set(kept.map((o) => o.toLowerCase())).size !== kept.length) return no('questions', `Question ${i + 1} has the same answer twice.`);
          if (offPlatform([ask, ...kept].join('\n'))) return no('questions', `Question ${i + 1} ${CLEAR}`);
          if (q.kind === 'task' && out.filter((o) => o.kind === 'task').length >= X.tasksMax) return no('questions', `A user test can have up to ${X.tasksMax} tasks.`);
          out.push({ ask, kind: q.kind, options: kept, skip: q.skip === true });
        }
        set.questions = out;
      }
      if (b.minutes !== undefined) {
        if (!whole(b.minutes, 1, S.minutesMax)) return no('minutes', `Choose 1 to ${S.minutesMax} minutes.`);
        set.minutes = b.minutes;
      }
      if (b.hourCents !== undefined) {
        if (!whole(b.hourCents, payPerHour.minimum, S.perHourMaxCents)) return no('hourCents', `People are paid at least $${payPerHour.minimum / 100} an hour, and at most $${S.perHourMaxCents / 100}.`);
        set.hour_cents = b.hourCents;
      }
      if (b.people !== undefined) {
        if (!whole(b.people, S.people.min, S.people.max)) return no('people', `Ask ${S.people.min} to ${S.people.max} people.`);
        set.people = b.people;
      }
      if (b.openDays !== undefined) {
        if (!S.openDays.includes(b.openDays as number)) return no('openDays', 'Choose how long it stays open.');
        set.open_days = b.openDays;
      }
      return { set };
    }
    /** The minutes are never fewer than the questions need, and the whole survey never costs more than the checkout takes. */
    async function fits(s: Survey): Promise<{ minutes: number } | { field: string; message: string }> {
      const minutes = Math.max(s.minutes, minutesFor(s.questions));
      if (minutes > S.minutesMax) return { field: 'questions', message: `These questions take about ${minutes} minutes. Keep a survey under ${S.minutesMax}.` };
      const c = costOf({ ...s, minutes, pay_cents: null, fee_cents: null }, await nonProfit(s.org_id));
      if ((c.pay + c.fee) * s.people > S.totalMaxCents) return { field: 'people', message: `One survey can cost up to $${S.totalMaxCents / 100}. Ask fewer people, or make two.` };
      return { minutes };
    }

    app.post<{ Body: Record<string, unknown> }>('/v1/surveys', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const org = typeof req.body?.org === 'string' && (await looksAfter(db, req.body.org, m.id)) ? await orgById(db, req.body.org) : null;
      if (!org) return none(reply) ?? reply;
      const kind: SurveyKind = req.body.kind === 'test' ? 'test' : 'survey';
      const r = read(req.body, kind);
      if ('message' in r) return fail(reply, 'invalid', r.message, { field: r.field });
      if (Number((await db.query<{ n: string }>("SELECT count(*) AS n FROM surveys WHERE org_id = $1 AND state NOT IN ('closed', 'gone')", [org.id]))[0]!.n) >= S.openPerBusiness) return fail(reply, 'conflict', `A business can have ${S.openPerBusiness} surveys at once.`);
      const now = ctx.now();
      const x = { kind, address: null, title: '', purpose: '', lang: 'en', countries: [], questions: [], minutes: 1, hour_cents: payPerHour.recommended, people: 100, open_days: 14, registered: '', ...r.set } as unknown as Survey;
      const f = await fits({ ...x, org_id: org.id });
      if ('message' in f) return fail(reply, 'invalid', f.message, { field: f.field });
      const id = newId('survey', now.getTime());
      await db.query('INSERT INTO surveys (id, org_id, maker_id, brand, title, purpose, lang, countries, questions, minutes, hour_cents, people, open_days, registered, created_at, updated_at, kind, address) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $15, $16, $17)', [id, org.id, m.id, org.name, x.title, x.purpose, x.lang, x.countries, JSON.stringify(x.questions), f.minutes, x.hour_cents, x.people, x.open_days, x.registered, now.toISOString(), kind, x.address]);
      reply.code(201);
      return sendSurvey(reply, id);
    });
    app.get('/v1/surveys/:id/edit', async (req, reply) => {
      const x = await forSurvey(req, reply);
      return x ? sendSurvey(reply, x.s.id) : reply;
    });
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/surveys/:id', async (req, reply) => {
      const x = await forSurvey(req, reply);
      if (!x) return reply;
      if (x.s.state === 'open' || x.s.state === 'closed') return fail(reply, 'conflict', 'A survey can’t change once it is open, so everyone answers the same questions.');
      const r = read(req.body ?? {}, x.s.kind);
      if ('message' in r) return fail(reply, 'invalid', r.message, { field: r.field });
      const f = await fits({ ...x.s, ...(r.set as Partial<Survey>) });
      if ('message' in f) return fail(reply, 'invalid', f.message, { field: f.field });
      const set: Record<string, unknown> = { ...r.set, minutes: f.minutes, ...(r.set.questions ? { questions: JSON.stringify(r.set.questions) } : {}) };
      // Whatever was checked before is checked again after a change.
      const keys = Object.keys(set);
      const done = await db.query(`UPDATE surveys SET ${keys.map((k, i) => `${k} = $${i + 3}`).join(', ')}, state = CASE WHEN state = 'team' THEN 'team' ELSE 'draft' END, pay_cents = NULL, fee_cents = NULL, updated_at = $2 WHERE id = $1 AND state IN ('draft', 'team', 'declined', 'ready') RETURNING id`, [x.s.id, ctx.now().toISOString(), ...keys.map((k) => set[k])]);
      return done.length ? sendSurvey(reply, x.s.id) : fail(reply, 'conflict', 'This has moved on. Look again.');
    });
    app.delete('/v1/surveys/:id', async (req, reply) => {
      const x = await forSurvey(req, reply);
      if (!x) return reply;
      if (!(await db.query("UPDATE surveys SET state = 'gone', title = '', purpose = '', questions = '[]', registered = '', address = NULL WHERE id = $1 AND state IN ('draft', 'team', 'declined', 'ready') RETURNING id", [x.s.id])).length) return fail(reply, 'conflict', 'A survey people have paid places in can be closed, not deleted.');
      return reply.send({ ok: true });
    });
    app.post('/v1/surveys/:id/send', async (req, reply) => {
      const x = await forSurvey(req, reply);
      if (!x) return reply;
      if (x.s.state !== 'draft' && x.s.state !== 'declined') return fail(reply, 'conflict', 'This has moved on. Look again.');
      const m = missing(x.s)[0];
      if (m) return fail(reply, 'invalid', { try: 'Add the page or the pictures people try.', title: `Give it a title of ${S.titleMin} characters or more.`, purpose: `Say what the survey is for, in ${S.purposeMin} characters or more. People read it before they start.`, questions: x.s.kind === 'test' && !x.s.questions.some((q) => q.kind === 'task') ? 'Add at least one task: something people do.' : 'Every question needs its words, and at least two answers to choose from.' }[m]!, { field: m });
      if (x.s.address && (await checkLink(ctx, x.s.address)).result === 'blocked') return fail(reply, 'invalid', 'YuhCheck found that this address can harm people, so it can’t be used.', { field: 'address' });
      await db.query("UPDATE surveys SET state = 'team', reason = NULL, note = NULL, sent_at = $2, updated_at = $2 WHERE id = $1", [x.s.id, ctx.now().toISOString()]);
      return sendSurvey(reply, x.s.id);
    });
    // ---- Pictures of what a user test tries ----
    const again = (id: string) => db.query("UPDATE surveys SET state = CASE WHEN state = 'team' THEN 'team' ELSE 'draft' END, pay_cents = NULL, fee_cents = NULL, updated_at = $2 WHERE id = $1", [id, ctx.now().toISOString()]);
    app.post<{ Params: { id: string }; Body: { data?: unknown } }>('/v1/surveys/:id/pictures', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const x = await forSurvey(req, reply);
      if (!x) return reply;
      if (x.s.kind !== 'test' || x.s.state === 'open' || x.s.state === 'closed') return fail(reply, 'conflict', 'This can’t change any more.');
      if (x.s.pictures.length >= X.picturesMax) return fail(reply, 'invalid', `You can add up to ${X.picturesMax} pictures.`, { field: 'pictures' });
      const got = await addSurveyPicture(ctx, x.s.id, x.m.id, req.body?.data);
      if ('message' in got) return fail(reply, 'invalid', got.message, { field: 'pictures' });
      await db.query('UPDATE surveys SET pictures = array_append(pictures, $2) WHERE id = $1', [x.s.id, got.id]);
      await again(x.s.id);
      return sendSurvey(reply, x.s.id);
    });
    app.delete<{ Params: { id: string; pid: string } }>('/v1/surveys/:id/pictures/:pid', async (req, reply) => {
      const x = await forSurvey(req, reply);
      if (!x) return reply;
      if (x.s.state === 'open' || x.s.state === 'closed') return fail(reply, 'conflict', 'This can’t change any more.');
      const p = (await surveyPictures(db, x.s)).find((y) => y.id === req.params.pid);
      if (p) {
        await db.query('UPDATE surveys SET pictures = array_remove(pictures, $2) WHERE id = $1', [x.s.id, p.id]);
        await dropSurveyPicture(ctx, p);
        await again(x.s.id);
      }
      return sendSurvey(reply, x.s.id);
    });
    const sendPicture = async (reply: FastifyReply, s: Survey | null, pid: string, w: unknown, own: boolean) => {
      const p = s && (await surveyPictures(db, s)).find((y) => y.id === pid && (own || y.status === 'shown'));
      const file = p ? await ctx.files.get(`${p.storage_key}${sizeFor(p.sizes.split(',').map(Number), Number(w) || 640)}.webp`) : null;
      return file ? reply.header('content-type', 'image/webp').header('cache-control', 'private, max-age=3600').send(Buffer.from(file.bytes)) : fail(reply, 'notFound', 'There is nothing here.');
    };
    /** Its team, and people who started the test. */
    app.get<{ Params: { id: string; pid: string }; Querystring: { w?: string } }>('/v1/surveys/:id/pictures/:pid', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await surveyById(db, req.params.id);
      const own = s?.org_id ? await looksAfter(db, s.org_id, m.id) : false;
      const trying = s && !own && (await db.query("SELECT 1 FROM survey_takes WHERE survey_id = $1 AND user_id = $2 AND state = 'started'", [s.id, m.id])).length > 0;
      return sendPicture(reply, own || trying ? s : null, req.params.pid, req.query.w, own);
    });

    app.post('/v1/surveys/:id/close', async (req, reply) => {
      const x = await forSurvey(req, reply);
      if (!x) return reply;
      const n = Number((await db.query<{ n: string }>("SELECT count(*) AS n FROM survey_takes WHERE survey_id = $1 AND state NOT IN ('left', 'started', 'final')", [x.s.id]))[0]!.n);
      if (n > 0 && n < R.few) return fail(reply, 'conflict', `Wait until ${R.few} people have answered. With fewer, nothing can be shown.`);
      if (!(await closeSurvey(db, x.s.id, ctx.now()))) return fail(reply, 'conflict', 'This has moved on. Look again.');
      return sendSurvey(reply, x.s.id);
    });
    /** Words that look like nonsense or are unkind: a person at YuhShi looks before anyone is paid for them. */
    app.post<{ Params: { id: string }; Body: { question?: unknown; words?: unknown } }>('/v1/surveys/:id/look', async (req, reply) => {
      const x = await forSurvey(req, reply);
      if (!x) return reply;
      const { question, words } = req.body ?? {};
      if (!Number.isInteger(question) || typeof words !== 'string' || !words) return fail(reply, 'invalid', 'Choose an answer.');
      const r = await db.query("UPDATE survey_takes SET state = 'look', signs = array_append(signs, 'reported') WHERE survey_id = $1 AND state = 'sent' AND answers ->> $2::int = $3 RETURNING id", [x.s.id, question, words]);
      return r.length ? reply.send({ ok: true }) : fail(reply, 'conflict', 'These answers are already paid. Write to YuhSupport if something is wrong.');
    });

    // ---- Answering ----

    const NEEDS = 'Check your age first. Surveys are for adults.';
    /** Why this person can't answer this survey now; null when they can. */
    async function cannot(s: Survey, m: Member, left: number, blocked: ReadonlySet<string>): Promise<'closed' | 'full' | 'own' | 'country' | 'language' | 'age' | 'new' | 'busy' | null> {
      if (s.state !== 'open' || !s.org_id || new Date(s.closes_at!) <= ctx.now()) return 'closed';
      if ((await db.query('SELECT 1 FROM org_people WHERE org_id = $1 AND user_id = $2', [s.org_id, m.id])).length) return 'own';
      if (s.maker_id && blocked.has(s.maker_id)) return 'closed';
      if ((s.countries.length && (!m.country || !s.countries.includes(m.country))) || !(await featureOnFor(ctx, 'yuhsurvey', m.country))) return 'country';
      if (!m.languages.includes(s.lang)) return 'language';
      if (!m.age_checked_at) return 'age';
      if (ctx.now().getTime() - new Date(m.created_at).getTime() < T.newMemberDays * DAY) return 'new';
      if (!left) return 'full';
      const day = await db.query<{ state: string }>("SELECT state FROM survey_takes WHERE user_id = $1 AND (state = 'started' OR started_at > $2)", [m.id, new Date(ctx.now().getTime() - DAY).toISOString()]);
      return day.length >= T.perDay || day.some((d) => d.state === 'started') ? 'busy' : null;
    }
    const card = (s: Survey) => ({ id: s.id, kind: s.kind, site: s.address ? siteOf(s.address) : null, pictures: s.pictures.length, business: s.brand, title: s.title, purpose: s.purpose, lang: s.lang, minutes: s.minutes, payCents: s.pay_cents!, questions: s.questions.filter((q) => q.kind !== 'task').length, tasks: s.questions.filter((q) => q.kind === 'task').length, closesAt: iso(s.closes_at) });

    app.get('/v1/surveys', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const blocked = await blockedWith(db, m.id);
      const rows = await db.query<Survey>("SELECT * FROM surveys s WHERE state = 'open' AND closes_at > $1 AND org_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM survey_takes t WHERE t.survey_id = s.id AND t.user_id = $2) AND (countries = '{}' OR $3::text = ANY(countries)) AND lang = ANY($4) ORDER BY opened_at DESC, id DESC LIMIT 200", [ctx.now().toISOString(), m.id, m.country, m.languages]);
      const items = [];
      for (const s of rows) if (!['closed', 'full', 'own', 'country', 'language'].includes((await cannot(s, m, await placesLeft(db, s), blocked)) ?? '')) items.push(card(s));
      return reply.send({ ok: true, items: items.slice(0, 60) });
    });
    const takeView = (t: Take, s: Survey) => ({ id: t.id, kind: s.kind, surveyId: s.id, title: s.title, business: s.brand, state: t.state, payCents: s.pay_cents!, sentAt: iso(t.sent_at), until: iso(t.until), paysBy: t.sent_at ? new Date(new Date(t.sent_at).getTime() + T.looksDays * DAY).toISOString() : null, reason: t.reason, appealBy: t.state === 'refused' && t.decided_at ? new Date(new Date(t.decided_at).getTime() + T.appealDays * DAY).toISOString() : null, kept: t.answers !== null });
    app.get('/v1/surveys/mine', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const rows = await db.query<Take>("SELECT * FROM survey_takes WHERE user_id = $1 AND state <> 'left' ORDER BY started_at DESC, id DESC LIMIT 200", [m.id]);
      const items = [];
      for (const t of rows) items.push(takeView(t, (await surveyById(db, t.survey_id))!));
      return reply.send({ ok: true, items });
    });
    app.get<{ Params: { id: string } }>('/v1/surveys/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await surveyById(db, req.params.id);
      if (!s || !['open', 'closed'].includes(s.state)) return none(reply) ?? reply;
      const t = (await db.query<Take>('SELECT * FROM survey_takes WHERE survey_id = $1 AND user_id = $2', [s.id, m.id]))[0];
      // The questions show once someone has started; what is asked about is in the purpose.
      return reply.send({ ok: true, survey: { ...card(s), words: s.questions.some((q) => q.kind === 'words'), take: t ? takeView(t, s) : null, cannot: t ? null : await cannot(s, m, await placesLeft(db, s), await blockedWith(db, m.id)), ...(t?.state === 'started' ? { ask: s.questions, try: { address: s.address, pictures: (await surveyPictures(db, s)).filter((p) => p.status === 'shown').map((p) => ({ id: p.id, width: p.width, height: p.height })) } } : {}) } });
    });
    app.post<{ Params: { id: string }; Body: { agree?: unknown } }>('/v1/surveys/:id/start', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (req.body?.agree !== true) return fail(reply, 'invalid', 'Say yes to taking part first.', { field: 'agree' });
      const now = ctx.now();
      const s = await surveyById(db, req.params.id);
      if (!s || !['open', 'closed'].includes(s.state)) return none(reply) ?? reply;
      const was = (await db.query<Take>('SELECT * FROM survey_takes WHERE survey_id = $1 AND user_id = $2', [s.id, m.id]))[0];
      if (was && (was.state !== 'started' || new Date(was.until) <= now)) return fail(reply, 'conflict', 'You already took part in this survey.');
      if (!was) {
        const why = await cannot(s, m, await placesLeft(db, s), await blockedWith(db, m.id));
        if (why) return fail(reply, why === 'age' ? 'ageCheckNeeded' : 'conflict', { age: NEEDS, busy: `Finish the survey you started first. You can answer ${T.perDay} in a day.`, new: `You can answer surveys ${T.newMemberDays} days after joining.`, full: FULL, closed: 'This survey is closed.', own: 'This is your own team’s survey.', country: 'This survey isn’t for your country.', language: 'This survey is in a language you haven’t added to your profile.' }[why]);
        // Two people can want the last place at the same moment: one of them hears that it is gone.
        const got = await db.transaction(async (tx) => {
          await tx.query('SELECT 1 FROM surveys WHERE id = $1 FOR UPDATE', [s.id]);
          if (!(await placesLeft(tx, s))) return false;
          await tx.query('INSERT INTO survey_takes (id, survey_id, user_id, country, started_at, until) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING', [newTakeId(now), s.id, m.id, m.country, now.toISOString(), new Date(now.getTime() + Math.max(T.timeMinMinutes, s.minutes * T.timeFactor) * 60_000).toISOString()]);
          return true;
        });
        if (!got) return fail(reply, 'conflict', FULL);
      }
      const t = (await db.query<Take>('SELECT * FROM survey_takes WHERE survey_id = $1 AND user_id = $2', [s.id, m.id]))[0]!;
      return reply.send({ ok: true, take: takeView(t, s), ask: s.questions });
    });

    async function mine(req: FastifyRequest, reply: FastifyReply): Promise<{ t: Take; s: Survey; m: Member } | null> {
      const m = await who(req, reply);
      if (!m) return null;
      const t = await takeById(db, (req.params as { id: string }).id);
      const s = t?.user_id === m.id ? await surveyById(db, t.survey_id) : null;
      return t && s ? { t, s, m } : none(reply);
    }
    app.post<{ Params: { id: string }; Body: { answers?: unknown } }>('/v1/surveys/takes/:id/send', async (req, reply) => {
      const x = await mine(req, reply);
      if (!x) return reply;
      const now = ctx.now();
      if (x.t.state !== 'started') return x.t.sent_at ? reply.send({ ok: true, take: takeView(x.t, x.s) }) : fail(reply, 'conflict', 'The time for this survey is over. Nothing was kept.');
      const given = Array.isArray(req.body?.answers) ? (req.body.answers as unknown[]) : [];
      const answers: Answer[] = [];
      for (const [i, q] of x.s.questions.entries()) {
        const a = answerFor(q, given[i]);
        if (a === undefined) return fail(reply, 'invalid', `Question ${i + 1} still needs an answer.`, { field: `q${i}` });
        if (typeof a === 'string' && offPlatform(a)) return fail(reply, 'invalid', 'Leave out phone numbers, addresses, links and payment details, so nobody can tell who you are.', { field: `q${i}` });
        answers.push(a);
      }
      const signs = answerSigns(x.s.questions, answers, (now.getTime() - new Date(x.t.started_at).getTime()) / 1000, minutesFor(x.s.questions));
      const done = (await db.query<Take>("UPDATE survey_takes SET state = $2, answers = $3, signs = $4, sent_at = $5 WHERE id = $1 AND state = 'started' RETURNING *", [x.t.id, signs.length ? 'look' : 'sent', JSON.stringify(answers), signs, now.toISOString()]))[0];
      return done ? reply.send({ ok: true, take: takeView(done, x.s) }) : fail(reply, 'conflict', 'The time for this survey is over. Nothing was kept.');
    });
    /** Stopping keeps nothing; deleting later takes the answers out of every total that isn't finished yet. */
    app.delete('/v1/surveys/takes/:id', async (req, reply) => {
      const x = await mine(req, reply);
      if (!x) return reply;
      await db.query("UPDATE survey_takes SET answers = NULL, appeal = NULL, state = CASE WHEN state = 'paid' THEN 'paid' ELSE 'left' END WHERE id = $1", [x.t.id]);
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string }; Body: { words?: unknown } }>('/v1/surveys/takes/:id/appeal', async (req, reply) => {
      const x = await mine(req, reply);
      if (!x) return reply;
      const words = cleanText(req.body?.words, T.appealMax);
      if ([...words].length < T.appealMin || [...words].length > T.appealMax) return fail(reply, 'invalid', `Say why in ${T.appealMin} to ${T.appealMax} characters.`, { field: 'words' });
      const done = (await db.query<Take>("UPDATE survey_takes SET state = 'appealed', appeal = $2 WHERE id = $1 AND state = 'refused' RETURNING *", [x.t.id, words]))[0];
      return done ? reply.send({ ok: true, take: takeView(done, x.s) }) : fail(reply, 'conflict', 'This has moved on. Look again.');
    });
    app.post<{ Params: { id: string }; Body: { reason?: unknown } }>('/v1/surveys/:id/report', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await surveyById(db, req.params.id);
      if (!s || !['open', 'closed'].includes(s.state)) return none(reply) ?? reply;
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const reportId = newId('report');
      await db.query('INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8)', [reportId, m.id, s.maker_id, 'survey', s.id, reason.id, reason.queue, ctx.now().toISOString()]);
      return reply.send({ ok: true, reportId });
    });

    // ---- The Console ----

    async function desk(staffId: string) {
      const rows = await db.query<Survey>("SELECT * FROM surveys s WHERE org_id IS NOT NULL AND (state = 'team' OR (state = 'open' AND EXISTS (SELECT 1 FROM reports r WHERE r.subject_kind = 'survey' AND r.subject_id = s.id AND r.created_at > s.decided_at))) ORDER BY (state = 'team') DESC, sent_at LIMIT 100");
      const makers = await people(db, rows.map((r) => r.maker_id).filter((x): x is string => !!x), ctx.now());
      const items = [];
      for (const s of rows) {
        const org = (await db.query<{ kind: string; country: string | null; low: boolean }>('SELECT kind, country, nonprofit_at IS NOT NULL AS low FROM orgs WHERE id = $1', [s.org_id]))[0]!;
        const c = costOf(s, org.low);
        items.push({
          id: s.id, kind: s.kind, address: s.address, pictures: (await surveyPictures(db, s)).filter((p) => p.status !== 'escalated' && p.status !== 'refused').map((p) => ({ id: p.id, status: p.status, width: p.width, height: p.height })), at: iso(s.updated_at), state: s.state, business: s.brand, businessKind: org.kind, businessCountry: org.country, lowFee: org.low, registered: s.registered, maker: s.maker_id ? (makers.get(s.maker_id)?.username ?? null) : null, title: s.title, purpose: s.purpose, lang: s.lang, countries: s.countries, questions: s.questions, minutes: s.minutes, payCents: c.pay, hourCents: s.hour_cents, people: s.people, sentAt: iso(s.sent_at),
          flags: surveyFlags([s.title, s.purpose, ...s.questions.flatMap((q) => [q.ask, ...q.options])].join('\n'), s.kind), reports: await db.query<{ reason: string; note: string | null }>("SELECT reason, note FROM reports WHERE subject_kind = 'survey' AND subject_id = $1 AND created_at > $2 ORDER BY created_at DESC LIMIT 20", [s.id, iso(s.decided_at) ?? iso(s.created_at)]), canAct: !(await db.query('SELECT 1 FROM org_people WHERE org_id = $1 AND user_id = $2', [s.org_id, staffId])).length,
        });
      }
      // Whose answers they are is never shown here either.
      const looks = await db.query<Take & { title: string; brand: string; questions: Question[]; org_id: string | null; minutes: number; pay_cents: number }>("SELECT t.*, s.title, s.brand, s.questions, s.org_id, s.minutes, s.pay_cents FROM survey_takes t JOIN surveys s ON s.id = t.survey_id WHERE t.state IN ('look', 'appealed') ORDER BY (t.state = 'appealed') DESC, t.sent_at LIMIT 100");
      const answers = [];
      for (const t of looks) answers.push({ id: t.id, title: t.title, business: t.brand, state: t.state, signs: t.signs, seconds: Math.round((new Date(t.sent_at!).getTime() - new Date(t.started_at).getTime()) / 1000), minutes: t.minutes, payCents: t.pay_cents, reason: t.reason, appeal: t.appeal, answers: t.questions.map((q, i) => ({ ask: q.ask, said: ((a) => (a === null || a === undefined ? null : Array.isArray(a) ? a.map((n) => q.options[n]).join(', ') : typeof a === 'number' ? (q.kind === 'task' ? TASK[a]! : q.kind === 'scale' ? `${a} of ${S.scale}` : q.options[a]!) : a))(t.answers?.[i] ?? null) })), canAct: t.user_id !== staffId && !(t.state === 'appealed' && t.by_id === staffId) && !(t.org_id && (await db.query('SELECT 1 FROM org_people WHERE org_id = $1 AND user_id = $2', [t.org_id, staffId])).length) });
      const steps = await db.query<{ survey_id: string; did: string; reason: string | null; note: string | null; by_id: string | null; at: string | Date }>('SELECT * FROM survey_decisions ORDER BY id DESC LIMIT 30');
      const by = await people(db, steps.map((s) => s.by_id).filter((x): x is string => !!x), ctx.now());
      return { ok: true, items, answers, reasons: R.reasons, refuse: R.refuse, steps: steps.map((s) => ({ id: s.survey_id, did: s.did, reason: s.reason, note: s.note, by: s.by_id ? (by.get(s.by_id)?.username ?? null) : null, at: iso(s.at) })) };
    }
    const said = (tx: Db, x: { survey: string; take?: string; did: string; reason?: unknown; note?: string; staff: string }) => tx.query('INSERT INTO survey_decisions (survey_id, take_id, did, reason, note, by_id, at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [x.survey, x.take ?? null, x.did, x.reason ?? null, x.note || null, x.staff, ctx.now().toISOString()]);

    app.get('/internal/v1/surveys', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      return staff ? reply.header('cache-control', 'no-store').send(await desk(staff)) : reply;
    });
    app.get<{ Params: { id: string; pid: string }; Querystring: { w?: string } }>('/internal/v1/surveys/:id/pictures/:pid', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      return staff ? sendPicture(reply, await surveyById(db, req.params.id), req.params.pid, req.query.w, true) : reply;
    });
    app.post<{ Params: { id: string }; Body: { did?: unknown; reason?: unknown; note?: unknown; at?: unknown; lowFee?: unknown } }>('/internal/v1/surveys/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const s = await surveyById(db, req.params.id);
      const { did, reason } = req.body ?? {};
      const note = cleanText(req.body?.note, 500).slice(0, 500);
      if (!s?.org_id || (s.state !== 'team' && s.state !== 'open')) return fail(reply, 'conflict', 'This survey has moved on. Load the page again.');
      if ((await db.query('SELECT 1 FROM org_people WHERE org_id = $1 AND user_id = $2', [s.org_id, staff])).length) return fail(reply, 'forbidden', 'Someone else has to look at a survey of a business you are in.');
      if (did !== 'approve' && did !== 'decline') return fail(reply, 'invalid', 'Choose what to do.');
      if (did === 'decline' && !R.reasons.includes(reason as string)) return fail(reply, 'invalid', 'Choose the reason.', { field: 'reason' });
      // Only what was read is approved: the business may have changed it since.
      if (req.body.at !== iso(s.updated_at)) return fail(reply, 'conflict', 'The business changed this survey. Load the page again and read it once more.');
      // A picture still waiting for its check, or for a person, can't go to anyone yet.
      if (did === 'approve' && s.state === 'team' && (await surveyPictures(db, s)).some((p) => p.status === 'checking')) return fail(reply, 'conflict', 'A picture is still being checked. Try again in a few minutes.');
      const now = ctx.now();
      const at = now.toISOString();
      await db.transaction(async (tx) => {
        // A person looked at the pictures with the rest of it.
        if (did === 'approve') await tx.query("UPDATE survey_pictures SET status = 'shown' WHERE survey_id = $1 AND status = 'held'", [s.id]);
        if (did === 'approve' && s.state === 'team') {
          if (req.body.lowFee !== undefined) await tx.query('UPDATE orgs SET nonprofit_at = $2 WHERE id = $1', [s.org_id, req.body.lowFee === true ? at : null]);
          const low = (await tx.query('SELECT 1 FROM orgs WHERE id = $1 AND nonprofit_at IS NOT NULL', [s.org_id])).length > 0;
          const c = costOf({ ...s, pay_cents: null, fee_cents: null }, low);
          await tx.query("UPDATE surveys SET state = 'ready', reason = NULL, note = NULL, pay_cents = $2, fee_cents = $3, decided_at = $4, updated_at = $4 WHERE id = $1", [s.id, c.pay, c.fee, at]);
        } else if (did === 'approve') await tx.query('UPDATE surveys SET decided_at = $2 WHERE id = $1', [s.id, at]);
        else if (s.state === 'team') await tx.query("UPDATE surveys SET state = 'declined', reason = $2, note = $3, decided_at = $4 WHERE id = $1", [s.id, reason, note || null, at]);
        else {
          // It breaks the rules: nobody new can start, and everyone who answered is still paid in full.
          await closeSurvey(tx, s.id, now);
          await tx.query('UPDATE surveys SET reason = $2, note = $3, decided_at = $4 WHERE id = $1', [s.id, reason, note || null, at]);
        }
        await said(tx, { survey: s.id, did: did === 'decline' && s.state === 'open' ? 'stop' : did, reason: did === 'decline' ? reason : null, note, staff });
        await tellMaker(tx, s, now);
      });
      return reply.send(await desk(staff));
    });
    app.post<{ Params: { id: string }; Body: { did?: unknown; reason?: unknown } }>('/internal/v1/surveys/answers/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const t = await takeById(db, req.params.id);
      const { did, reason } = req.body ?? {};
      if (!t || (t.state !== 'look' && t.state !== 'appealed')) return fail(reply, 'conflict', 'These answers have moved on. Load the page again.');
      const s = (await surveyById(db, t.survey_id))!;
      if (t.user_id === staff || (t.state === 'appealed' && t.by_id === staff) || (s.org_id && (await db.query('SELECT 1 FROM org_people WHERE org_id = $1 AND user_id = $2', [s.org_id, staff])).length)) return fail(reply, 'forbidden', 'Someone else has to decide this one.');
      if (did !== 'pay' && did !== 'refuse') return fail(reply, 'invalid', 'Choose what to do.');
      if (did === 'refuse' && !R.refuse.includes(reason as string)) return fail(reply, 'invalid', 'Choose the reason.', { field: 'reason' });
      const now = ctx.now();
      await db.transaction(async (tx) => {
        const moved = await tx.query('UPDATE survey_takes SET state = $3, reason = $4, decided_at = $5, by_id = $6, answers = CASE WHEN $3 = \'final\' THEN NULL ELSE answers END WHERE id = $1 AND state = $2 RETURNING id', [t.id, t.state, did === 'pay' ? 'paid' : t.state === 'look' ? 'refused' : 'final', did === 'pay' ? null : reason, now.toISOString(), staff]);
        if (!moved.length) return;
        if (did === 'pay') await payTake(tx, s, t, now);
        await said(tx, { survey: s.id, take: t.id, did, reason: did === 'pay' ? null : reason, staff });
        await tellTaker(tx, t, now);
      });
      return reply.send(await desk(staff));
    });
  };
}
