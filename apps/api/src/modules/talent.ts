import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { languageCodes, reportReason } from '@yuhshi/registers';
import { projectBudget, projectFlags, talent as R } from '@yuhshi/registers/talent';
import { isWorkCategory, work as W } from '@yuhshi/registers/work';
import { requireSession } from '../auth';
import { looksAfter } from '../campaigns';
import { orgById } from '../orgs';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import type { Survey } from '../surveys';
import { answerById, closeProject, moveAnswer, projectById, tellBusiness, type Project, type TalentAnswer } from '../talent';
import { pausedForReview } from './exchanges';
import { offPlatform, people } from './posts';
import { blockedWith, cleanText } from './spaces';
import { newJob, openAsks, SHOWN } from './work';

/**
 * Finding talent (registers/talent.v1.json): projects a business posts, the people who answer with a service of theirs,
 * and the staff who read every project first. Asking someone for a quote makes an ordinary piece of YuhWork. Only the
 * business sees who answered; nobody ever sees how many did but the business.
 */
const ROLE = 'content';
const DAY = 86_400_000;
const P = R.project;
const A = R.answer;
const CLEAR = 'can’t share phone numbers, addresses, other apps, links or payment details. Everything stays in YuhShi.';
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
type Member = { id: string; languages: string[]; age_checked_at: string | Date | null };
type Live = { id: string; owner_id: string; live: { title: string; category: string; about: string; languages: string[]; from_price: number | null; days: number | null } };

export function talentModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const none = (reply: FastifyReply) => (fail(reply, 'notFound', 'There is nothing here.'), null);
    async function who(req: FastifyRequest, reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(db, ctx.now(), req, reply);
      return s ? ((await db.query<Member>('SELECT id, languages, age_checked_at FROM users WHERE id = $1', [s.userId]))[0] ?? null) : null;
    }
    const isOpen = (p: Project) => p.state === 'open' && p.org_id !== null && new Date(p.closes_at!) > ctx.now();
    const servicesOf = (userId: string) => db.query<Live>(`SELECT s.id, s.owner_id, s.live FROM work_services s WHERE s.owner_id = $1 AND ${SHOWN} ORDER BY s.listed_at DESC, s.id DESC`, [userId]);
    const card = (p: Project) => ({ id: p.id, business: p.brand, title: p.title, brief: p.brief, lang: p.lang, category: p.category, languages: p.languages, people: p.people, budget: p.budget, wantedDays: p.wanted_days, closesAt: iso(p.closes_at) });
    const answerView = (a: TalentAnswer, p: Project) => ({ id: a.id, projectId: p.id, title: p.title, business: p.brand, category: p.category, state: a.state, jobId: a.job_id, words: a.words, at: iso(a.moved_at) });

    // ---- People who offer services ----

    app.get<{ Querystring: { after?: string } }>('/v1/talent/projects', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const blocked = await blockedWith(db, m.id);
      const rows = (await db.query<Project>("SELECT * FROM talent_projects WHERE state = 'open' AND org_id IS NOT NULL AND closes_at > $1 ORDER BY opened_at DESC, id DESC LIMIT 1000", [ctx.now().toISOString()])).filter((p) => !(p.maker_id && blocked.has(p.maker_id)));
      const mine = await servicesOf(m.id);
      const kinds = new Set(mine.map((s) => s.live.category));
      const fits = (p: Project) => (kinds.has(p.category) ? 2 : 0) + (p.languages.some((l) => m.languages.includes(l)) ? 1 : 0);
      const sorted = rows.map((p, i) => ({ p, i })).sort((a, b) => fits(b.p) - fits(a.p) || a.i - b.i).map((x) => x.p);
      const from = req.query.after ? sorted.findIndex((p) => p.id === req.query.after) + 1 : 0;
      const said = await db.query<TalentAnswer>("SELECT * FROM talent_answers WHERE user_id = $1 AND state <> 'withdrawn' ORDER BY moved_at DESC, id DESC LIMIT 100", [m.id]);
      const answers = [];
      for (const a of said) {
        const p = await projectById(db, a.project_id);
        if (p) answers.push(answerView(a, p));
      }
      return reply.send({ ok: true, items: sorted.slice(from, from + 24).map(card), more: sorted.length > from + 24, answers, offers: mine.length > 0 });
    });
    async function cannot(p: Project, m: Member, services: number): Promise<'closed' | 'own' | 'age' | 'service' | 'full' | null> {
      if (!isOpen(p)) return 'closed';
      if ((await db.query('SELECT 1 FROM org_people WHERE org_id = $1 AND user_id = $2', [p.org_id, m.id])).length) return 'own';
      if (!m.age_checked_at) return 'age';
      if (!services) return 'service';
      return Number((await db.query<{ n: string | number }>("SELECT count(*) AS n FROM talent_answers WHERE project_id = $1 AND state <> 'withdrawn'", [p.id]))[0]!.n) >= A.most ? 'full' : null;
    }
    async function seen(req: FastifyRequest, reply: FastifyReply): Promise<{ m: Member; p: Project; a: TalentAnswer | null } | null> {
      const m = await who(req, reply);
      if (!m) return null;
      const p = await projectById(db, (req.params as { id: string }).id);
      if (!p || !['open', 'closed'].includes(p.state) || (p.maker_id && (await blockedWith(db, m.id)).has(p.maker_id))) return none(reply);
      return { m, p, a: (await db.query<TalentAnswer>('SELECT * FROM talent_answers WHERE project_id = $1 AND user_id = $2', [p.id, m.id]))[0] ?? null };
    }
    app.get<{ Params: { id: string } }>('/v1/talent/projects/:id', async (req, reply) => {
      const x = await seen(req, reply);
      if (!x) return reply;
      const mine = await servicesOf(x.m.id);
      const live = x.a && x.a.state !== 'withdrawn' ? x.a : null;
      // The kind of work the project asks for comes first.
      const services = [...mine].sort((a, b) => Number(b.live.category === x.p.category) - Number(a.live.category === x.p.category)).map((s) => ({ id: s.id, title: s.live.title, category: s.live.category }));
      return reply.send({ ok: true, project: { ...card(x.p), answer: live ? answerView(live, x.p) : null, cannot: live ? null : await cannot(x.p, x.m, mine.length), services } });
    });
    app.post<{ Params: { id: string }; Body: { service?: unknown; words?: unknown } }>('/v1/talent/projects/:id/answer', async (req, reply) => {
      const x = await seen(req, reply);
      if (!x) return reply;
      const { m, p } = x;
      if (x.a && x.a.state !== 'withdrawn') return fail(reply, 'conflict', 'You already answered this project.');
      const mine = await servicesOf(m.id);
      const why = await cannot(p, m, mine.length);
      if (why) return fail(reply, why === 'age' ? 'ageCheckNeeded' : 'conflict', { closed: 'This project is closed.', own: 'This is your own team’s project.', age: 'Check your age first. Work between people on YuhShi is for adults.', service: 'Offer a service on YuhWork first. Once it is checked, you can answer with it.', full: 'This project has all the answers it can take.' }[why]);
      if (await pausedForReview(db, m.id)) return fail(reply, 'forbidden', 'This is paused while a person reviews your account.');
      const s = mine.find((y) => y.id === req.body?.service);
      if (!s) return fail(reply, 'invalid', 'Choose which of your services you answer with.', { field: 'service' });
      const words = cleanText(req.body?.words, A.wordsMax);
      if ([...words].length < A.wordsMin) return fail(reply, 'invalid', 'Say a little more about how you would do it.', { field: 'words' });
      if ([...words].length > A.wordsMax) return fail(reply, 'invalid', `Keep it under ${A.wordsMax} characters.`, { field: 'words' });
      if (offPlatform(words)) return fail(reply, 'invalid', `Your answer ${CLEAR}`, { field: 'words' });
      if (Number((await db.query<{ n: string | number }>("SELECT count(*) AS n FROM talent_answers WHERE user_id = $1 AND state = 'sent'", [m.id]))[0]!.n) >= A.openAtOnce) return fail(reply, 'rateLimited', `You can wait for ${A.openAtOnce} businesses at a time. Take an answer back first.`);
      const now = ctx.now();
      const got = await db.transaction(async (tx) => {
        const quiet = !(await tx.query("SELECT 1 FROM talent_answers WHERE project_id = $1 AND state = 'sent' AND is_new", [p.id])).length;
        const done = await tx.query("INSERT INTO talent_answers (id, project_id, user_id, service_id, words, created_at, moved_at) VALUES ($1, $2, $3, $4, $5, $6, $6) ON CONFLICT (project_id, user_id) DO UPDATE SET state = 'sent', service_id = $4, words = $5, is_new = true, created_at = $6, moved_at = $6 WHERE talent_answers.state = 'withdrawn' RETURNING id", [newId('talentAnswer', now.getTime()), p.id, m.id, s.id, words, now.toISOString()]);
        // Once until they have looked, so many answers never ring many times.
        if (done.length && quiet) await tellBusiness(tx, p, now);
        return done.length > 0;
      });
      if (!got) return fail(reply, 'conflict', 'You already answered this project.');
      const a = (await db.query<TalentAnswer>('SELECT * FROM talent_answers WHERE project_id = $1 AND user_id = $2', [p.id, m.id]))[0]!;
      return reply.status(201).send({ ok: true, answer: answerView(a, p) });
    });
    app.delete<{ Params: { id: string } }>('/v1/talent/answers/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const a = await answerById(db, req.params.id);
      if (a?.user_id !== m.id) return none(reply) ?? reply;
      const done = await db.query("UPDATE talent_answers SET state = 'withdrawn', words = '', is_new = false, moved_at = $2 WHERE id = $1 AND state = 'sent' RETURNING id", [a.id, ctx.now().toISOString()]);
      return done.length ? reply.send({ ok: true }) : fail(reply, 'conflict', 'This has moved on. Look again.');
    });

    // ---- A business's projects ----

    async function forOrg(req: FastifyRequest, reply: FastifyReply, orgId: unknown): Promise<Member | null> {
      const m = await who(req, reply);
      if (!m) return null;
      return typeof orgId === 'string' && (await looksAfter(db, orgId, m.id)) ? m : none(reply);
    }
    async function forProject(req: FastifyRequest, reply: FastifyReply): Promise<{ m: Member; p: Project } | null> {
      const p = await projectById(db, (req.params as { id: string }).id);
      const m = await forOrg(req, reply, p?.org_id ?? null);
      return m && p ? { m, p } : null;
    }
    const missing = (p: Project) => [p.title.length < P.titleMin && 'title', p.brief.length < P.briefMin && 'brief'].filter((x): x is string => !!x);
    async function teamView(p: Project) {
      const isNew = (await db.query("SELECT 1 FROM talent_answers WHERE project_id = $1 AND state = 'sent' AND is_new LIMIT 1", [p.id])).length > 0;
      return { ...card(p), orgId: p.org_id, openDays: p.open_days, state: p.state, reason: p.reason, note: p.note, missing: missing(p), isNew };
    }
    const sendProject = async (reply: FastifyReply, id: string) => reply.send({ ok: true, project: await teamView((await projectById(db, id))!) });

    /** Finding talent and user testing, side by side: everything this business has of both. */
    app.get<{ Querystring: { org?: string } }>('/v1/talent', async (req, reply) => {
      const m = await forOrg(req, reply, req.query.org);
      if (!m) return reply;
      const rows = await db.query<Project>("SELECT * FROM talent_projects WHERE org_id = $1 AND state <> 'gone' ORDER BY (state = 'closed'), updated_at DESC, id DESC LIMIT 200", [req.query.org]);
      const tests = await db.query<Survey>("SELECT * FROM surveys WHERE org_id = $1 AND kind = 'test' AND state <> 'gone' ORDER BY (state = 'closed'), updated_at DESC, id DESC LIMIT 200", [req.query.org]);
      return reply.send({ ok: true, orgId: req.query.org, name: (await orgById(db, req.query.org!))!.name, projects: await Promise.all(rows.map(teamView)), tests: tests.map((t) => ({ id: t.id, title: t.title, state: t.state, closesAt: iso(t.closes_at) })) });
    });
    function read(b: Record<string, unknown>): { set: Record<string, unknown> } | { field: string; message: string } {
      const set: Record<string, unknown> = {};
      const no = (field: string, message: string) => ({ field, message });
      const whole = (v: unknown, min: number, max: number) => Number.isInteger(v) && Number(v) >= min && Number(v) <= max;
      for (const [key, max] of [['title', P.titleMax], ['brief', P.briefMax]] as const) {
        if (b[key] === undefined) continue;
        const t = cleanText(b[key], max);
        if ([...t].length > max) return no(key, `Keep it under ${max} characters.`);
        if (offPlatform(t)) return no(key, `A project ${CLEAR}`);
        set[key] = key === 'title' ? t.replace(/\s+/g, ' ') : t;
      }
      if (b.lang !== undefined) {
        if (!(languageCodes as readonly unknown[]).includes(b.lang)) return no('lang', 'Choose the language it is written in.');
        set.lang = b.lang;
      }
      if (b.category !== undefined) {
        if (!isWorkCategory(b.category)) return no('category', 'Choose the kind of work.');
        set.category = b.category;
      }
      if (b.languages !== undefined) {
        if (!Array.isArray(b.languages) || b.languages.length > P.maxLanguages || !b.languages.every((l) => (languageCodes as readonly unknown[]).includes(l))) return no('languages', `Choose up to ${P.maxLanguages} languages.`);
        set.languages = [...new Set(b.languages)];
      }
      if (b.people !== undefined) {
        if (!whole(b.people, P.people.min, P.people.max)) return no('people', `Write how many people, ${P.people.min} to ${P.people.max}.`);
        set.people = b.people;
      }
      if (b.budget !== undefined) {
        if (!whole(b.budget, projectBudget.min, projectBudget.max)) return no('budget', `Write an amount from $${projectBudget.min / 100} to $${(projectBudget.max / 100).toLocaleString('en-US')}.`);
        set.budget = b.budget;
      }
      if (b.wantedDays !== undefined) {
        if (b.wantedDays !== null && !W.ask.wantedDays.includes(b.wantedDays as number)) return no('wantedDays', 'Choose when you need it.');
        set.wanted_days = b.wantedDays;
      }
      if (b.openDays !== undefined) {
        if (!P.openDays.includes(b.openDays as number)) return no('openDays', 'Choose how long it stays open.');
        set.open_days = b.openDays;
      }
      return { set };
    }
    app.post<{ Body: Record<string, unknown> }>('/v1/talent/projects', async (req, reply) => {
      const m = await forOrg(req, reply, req.body?.org);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Work between people on YuhShi is for adults.');
      const org = (await orgById(db, req.body.org as string))!;
      if ((await db.query("SELECT 1 FROM talent_projects WHERE org_id = $1 AND state NOT IN ('closed', 'gone')", [org.id])).length >= P.openPerBusiness) return fail(reply, 'rateLimited', `A business can have ${P.openPerBusiness} projects at a time. Close one first.`);
      const r = read(req.body);
      if ('field' in r) return fail(reply, 'invalid', r.message, { field: r.field });
      const now = ctx.now();
      const id = newId('talentProject', now.getTime());
      const row = { lang: 'en', category: W.categories[0]!.id, people: 1, budget: 5000, open_days: P.openStart, ...r.set, id, org_id: org.id, maker_id: m.id, brand: org.name, created_at: now.toISOString(), updated_at: now.toISOString() };
      const cols = Object.keys(row);
      await db.query(`INSERT INTO talent_projects (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
      reply.status(201);
      return sendProject(reply, id);
    });
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/talent/projects/:id', async (req, reply) => {
      const x = await forProject(req, reply);
      if (!x) return reply;
      const r = read(req.body ?? {});
      if ('field' in r) return fail(reply, 'invalid', r.message, { field: r.field });
      const cols = Object.keys(r.set);
      // What people answered stays what they answered to: an open project doesn't change.
      const done = await db.query(`UPDATE talent_projects SET ${cols.map((k, i) => `${k} = $${i + 3}, `).join('')} state = CASE WHEN state = 'team' THEN 'team' ELSE 'draft' END, updated_at = $2 WHERE id = $1 AND state IN ('draft', 'team', 'declined') RETURNING id`, [x.p.id, ctx.now().toISOString(), ...Object.values(r.set)]);
      return done.length ? sendProject(reply, x.p.id) : fail(reply, 'conflict', 'A project can’t change once it is open. Close it and make a new one.');
    });
    app.post<{ Params: { id: string } }>('/v1/talent/projects/:id/send', async (req, reply) => {
      const x = await forProject(req, reply);
      if (!x) return reply;
      if (x.p.state !== 'draft' && x.p.state !== 'declined') return fail(reply, 'conflict', 'This has moved on. Look again.');
      const need = missing(x.p)[0];
      if (need) return fail(reply, 'invalid', need === 'title' ? `Give it a title of ${P.titleMin} characters or more.` : `Say what you need in ${P.briefMin} characters or more.`, { field: need });
      const at = ctx.now().toISOString();
      await db.query("UPDATE talent_projects SET state = 'team', reason = NULL, note = NULL, brand = (SELECT name FROM orgs WHERE id = org_id), sent_at = $2, updated_at = $2 WHERE id = $1", [x.p.id, at]);
      return sendProject(reply, x.p.id);
    });
    app.post<{ Params: { id: string } }>('/v1/talent/projects/:id/close', async (req, reply) => {
      const x = await forProject(req, reply);
      if (!x) return reply;
      await db.transaction((tx) => closeProject(tx, x.p.id, ctx.now()));
      return sendProject(reply, x.p.id);
    });
    app.delete<{ Params: { id: string } }>('/v1/talent/projects/:id', async (req, reply) => {
      const x = await forProject(req, reply);
      if (!x) return reply;
      const done = await db.query("UPDATE talent_projects SET state = 'gone', title = '', brief = '', updated_at = $2 WHERE id = $1 AND state IN ('draft', 'team', 'declined') RETURNING id", [x.p.id, ctx.now().toISOString()]);
      return done.length ? reply.send({ ok: true }) : fail(reply, 'conflict', 'Close this project instead: people have seen it.');
    });
    /** Its answers, oldest first: the order they came in, never a ranking. */
    app.get<{ Params: { id: string } }>('/v1/talent/projects/:id/answers', async (req, reply) => {
      const x = await forProject(req, reply);
      if (!x) return reply;
      const blocked = await blockedWith(db, x.m.id);
      const rows = (await db.query<TalentAnswer & { live: Live['live'] | null; shown: boolean }>(`SELECT a.*, s.live, (${SHOWN}) AS shown FROM talent_answers a JOIN work_services s ON s.id = a.service_id WHERE a.project_id = $1 AND a.state <> 'withdrawn' ORDER BY a.created_at, a.id`, [x.p.id])).filter((a) => a.job_id || !blocked.has(a.user_id));
      const by = await people(db, rows.map((a) => a.user_id), ctx.now());
      const project = await teamView(x.p);
      await db.query('UPDATE talent_answers SET is_new = false WHERE project_id = $1 AND is_new', [x.p.id]);
      return reply.send({ ok: true, project, answers: rows.map((a) => ({ id: a.id, state: a.state, person: by.get(a.user_id) ?? null, words: a.words, isNew: a.is_new && a.state === 'sent', serviceId: a.shown ? a.service_id : null, service: a.live?.title ?? null, from: a.live?.from_price ?? null, jobId: a.job_id })) });
    });
    async function forAnswer(req: FastifyRequest, reply: FastifyReply): Promise<{ m: Member; p: Project; a: TalentAnswer } | null> {
      const a = await answerById(db, (req.params as { id: string }).id);
      const p = a && a.state !== 'withdrawn' ? await projectById(db, a.project_id) : null;
      const m = await forOrg(req, reply, p?.org_id ?? null);
      return m && p && a ? { m, p, a } : null;
    }
    /** Asks them for a quote: from here on it is YuhWork between the two. */
    app.post<{ Params: { id: string } }>('/v1/talent/answers/:id/ask', async (req, reply) => {
      const x = await forAnswer(req, reply);
      if (!x) return reply;
      if (x.a.job_id) return reply.send({ ok: true, jobId: x.a.job_id });
      if (x.a.state !== 'sent') return fail(reply, 'conflict', 'This has moved on. Look again.');
      if (!x.m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Work between people on YuhShi is for adults.');
      if (await pausedForReview(db, x.m.id)) return fail(reply, 'forbidden', 'This is paused while a person reviews your account.');
      const s = (await db.query<Live>(`SELECT s.id, s.owner_id, s.live FROM work_services s WHERE s.id = $1 AND ${SHOWN}`, [x.a.service_id]))[0];
      if (!s || (await blockedWith(db, x.m.id)).has(x.a.user_id)) return fail(reply, 'conflict', 'They don’t offer this service any more.');
      if ((await openAsks(db, x.m.id)) >= W.ask.openAsks) return fail(reply, 'rateLimited', `You can wait for ${W.ask.openAsks} quotes at a time. Close one first.`);
      const now = ctx.now();
      const jobId = await db.transaction(async (tx) => {
        if (!(await tx.query("UPDATE talent_answers SET state = 'asked', is_new = false, moved_at = $2 WHERE id = $1 AND state = 'sent' RETURNING id", [x.a.id, now.toISOString()])).length) return null;
        const id = await newJob(tx, now, { service: { id: s.id, ownerId: s.owner_id, title: s.live.title, category: s.live.category }, buyerId: x.m.id, brief: `${x.p.title}\n\n${x.p.brief}`, wantedDays: x.p.wanted_days, budget: x.p.budget });
        await tx.query('UPDATE talent_answers SET job_id = $2 WHERE id = $1', [x.a.id, id]);
        return id;
      });
      return jobId ? reply.send({ ok: true, jobId }) : fail(reply, 'conflict', 'This has moved on. Look again.');
    });
    app.post<{ Params: { id: string } }>('/v1/talent/answers/:id/no', async (req, reply) => {
      const x = await forAnswer(req, reply);
      if (!x) return reply;
      return (await db.transaction((tx) => moveAnswer(tx, x.a.id, 'no', ctx.now()))) ? reply.send({ ok: true }) : fail(reply, 'conflict', 'This has moved on. Look again.');
    });

    // ---- Reporting ----
    const report = async (reply: FastifyReply, by: string, target: string | null, kind: string, id: string, why: unknown) => {
      const reason = reportReason(String(why ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const reportId = newId('report');
      await db.query('INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8)', [reportId, by, target, kind, id, reason.id, reason.queue, ctx.now().toISOString()]);
      return reply.send({ ok: true, reportId });
    };
    app.post<{ Params: { id: string }; Body: { reason?: unknown } }>('/v1/talent/projects/:id/report', async (req, reply) => {
      const x = await seen(req, reply);
      return x ? report(reply, x.m.id, x.p.maker_id, 'talent-project', x.p.id, req.body?.reason) : reply;
    });
    app.post<{ Params: { id: string }; Body: { reason?: unknown } }>('/v1/talent/answers/:id/report', async (req, reply) => {
      const x = await forAnswer(req, reply);
      return x ? report(reply, x.m.id, x.a.user_id, 'talent-answer', x.a.id, req.body?.reason) : reply;
    });

    // ---- The Console ----

    const isIn = async (orgId: string | null, staffId: string) => orgId !== null && (await db.query('SELECT 1 FROM org_people WHERE org_id = $1 AND user_id = $2', [orgId, staffId])).length > 0;
    async function desk(staffId: string) {
      const rows = await db.query<Project>("SELECT * FROM talent_projects p WHERE org_id IS NOT NULL AND (state = 'team' OR (state = 'open' AND EXISTS (SELECT 1 FROM reports r WHERE r.subject_kind = 'talent-project' AND r.subject_id = p.id AND r.created_at > p.decided_at))) ORDER BY (state = 'team') DESC, sent_at LIMIT 100");
      const makers = await people(db, rows.map((r) => r.maker_id).filter((x): x is string => !!x), ctx.now());
      const items = [];
      for (const p of rows)
        items.push({
          ...card(p), at: iso(p.updated_at), state: p.state, maker: p.maker_id ? (makers.get(p.maker_id)?.username ?? null) : null, openDays: p.open_days, sentAt: iso(p.sent_at), flags: projectFlags(`${p.title}\n${p.brief}`),
          reports: p.state === 'open' ? await db.query<{ reason: string; note: string | null }>("SELECT reason, note FROM reports WHERE subject_kind = 'talent-project' AND subject_id = $1 AND created_at > $2 ORDER BY created_at DESC LIMIT 20", [p.id, iso(p.decided_at)]) : [], canAct: !(await isIn(p.org_id, staffId)),
        });
      const steps = await db.query<{ project_id: string; did: string; reason: string | null; note: string | null; by_id: string | null; at: string | Date }>('SELECT * FROM talent_decisions ORDER BY id DESC LIMIT 30');
      const by = await people(db, steps.map((s) => s.by_id).filter((x): x is string => !!x), ctx.now());
      return { ok: true, items, reasons: R.reasons, steps: steps.map((s) => ({ id: s.project_id, did: s.did, reason: s.reason, note: s.note, by: s.by_id ? (by.get(s.by_id)?.username ?? null) : null, at: iso(s.at) })) };
    }
    app.get('/internal/v1/talent', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      return staff ? reply.header('cache-control', 'no-store').send(await desk(staff)) : reply;
    });
    app.post<{ Params: { id: string }; Body: { did?: unknown; reason?: unknown; note?: unknown; at?: unknown } }>('/internal/v1/talent/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const p = await projectById(db, req.params.id);
      const { did, reason } = req.body ?? {};
      const note = cleanText(req.body?.note, 500).slice(0, 500);
      if (!p?.org_id || (p.state !== 'team' && p.state !== 'open')) return fail(reply, 'conflict', 'This project has moved on. Load the page again.');
      if (await isIn(p.org_id, staff)) return fail(reply, 'forbidden', 'Someone else has to look at a project of a business you are in.');
      if (did !== 'approve' && did !== 'decline') return fail(reply, 'invalid', 'Choose what to do.');
      if (did === 'decline' && !R.reasons.includes(reason as string)) return fail(reply, 'invalid', 'Choose the reason.', { field: 'reason' });
      if (req.body.at !== iso(p.updated_at)) return fail(reply, 'conflict', 'The business changed this project. Load the page again and read it once more.');
      const now = ctx.now();
      const at = now.toISOString();
      await db.transaction(async (tx: Db) => {
        if (did === 'approve' && p.state === 'team') await tx.query("UPDATE talent_projects SET state = 'open', reason = NULL, note = NULL, decided_at = $2, opened_at = $2, closes_at = $3 WHERE id = $1", [p.id, at, new Date(now.getTime() + p.open_days * DAY).toISOString()]);
        else if (did === 'approve') await tx.query('UPDATE talent_projects SET decided_at = $2 WHERE id = $1', [p.id, at]);
        else {
          if (p.state === 'open') await closeProject(tx, p.id, now);
          await tx.query(`UPDATE talent_projects SET ${p.state === 'team' ? "state = 'declined', " : ''}reason = $2, note = $3, decided_at = $4 WHERE id = $1`, [p.id, reason, note || null, at]);
        }
        await tx.query('INSERT INTO talent_decisions (project_id, did, reason, note, by_id, at) VALUES ($1, $2, $3, $4, $5, $6)', [p.id, did === 'decline' && p.state === 'open' ? 'stop' : did, did === 'decline' ? reason : null, note || null, staff, at]);
        await tellBusiness(tx, p, now);
      });
      return reply.send(await desk(staff));
    });
  };
}
