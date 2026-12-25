import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { newId, planNames, planPrices } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { ORIGIN } from '@yuhshi/registers';
import { listPriceCents } from '@yuhshi/registers/billing';
import { certificateName, certificates as R, milestones, type CertificateKind, type Finished } from '@yuhshi/registers/certificates';
import { isCode, newCode } from '@yuhshi/registers/links';
import { requireUser } from '../auth';
import { bandOf } from '../billing-plans';
import { wordVerdict } from '../blocked-words';
import { CantGive, onPaid, onPrice } from '../entitlements';
import { inLocal, localMoney } from '../rates';
import { fail, type AppContext } from '../server';
import { moneyOpen } from './billing';
import { offPlatform } from './posts';

/**
 * YuhAddon Certificate (registers/certificates.v1.json): what someone really finished in YuhLearn, on a page anyone
 * with its address can check. YuhShi works out by itself what can be made; it is written down as it was on that day.
 */
type Row = {
  id: string; user_id: string; kind: CertificateKind; item: string; state: 'draft' | 'made' | 'ended'; name: string; name_fixes: number; code: string | null; shown: boolean;
  title: string | null; teacher_name: string | null; language: string | null; hours: number | null; lessons: number | null; seconds: number | null; finished_at: string | Date; made_at: string | Date | null;
};
type Earned = { kind: CertificateKind; item: string; title: string | null; teacherName: string | null; language: string | null; hours: number | null; lessons: number; seconds: number; finishedAt: string };
const iso = (d: string | Date) => new Date(d).toISOString();
const cents = (kind: CertificateKind) => (kind === 'course' ? planPrices.addon.courseCertificate : planPrices.addon.languageCertificate);
const linkOf = (code: string) => `${ORIGIN}${R.page.path.replace('{code}', code)}`;

/** The languages someone learns in YuhLessons, with how far they are and every milestone they reached. */
async function learned(db: Db, userId: string) {
  const rows = await db.query<Finished & { teaches: string }>(
    `SELECT l.teaches, v.seconds::float AS seconds, p.finished_at AS at FROM learn_progress p
       JOIN learn_lessons l ON l.video_id = p.lesson_id JOIN video_posts v ON v.id = p.lesson_id
      WHERE p.user_id = $1 AND p.finished_at IS NOT NULL AND l.teaches IS NOT NULL AND v.owner_id <> $1 ORDER BY p.finished_at, p.lesson_id`, [userId]);
  const by = new Map<string, Finished[]>();
  for (const r of rows) by.set(r.teaches, [...(by.get(r.teaches) ?? []), { seconds: Number(r.seconds), at: r.at }]);
  return [...by].map(([language, list]) => ({ language, lessons: list, ...milestones(list) }));
}
/** Everything someone has finished that a certificate can be made of. */
async function earned(db: Db, userId: string): Promise<Earned[]> {
  const courses = await db.query<{ id: string; title: string; name: string | null; lessons: number; seconds: number; finished_at: string | Date }>(
    `SELECT c.id, c.title, u.display_name AS name, e.finished_at, x.n AS lessons, x.s AS seconds FROM learn_enrolments e JOIN learn_courses c ON c.id = e.course_id JOIN users u ON u.id = c.teacher_id
       CROSS JOIN LATERAL (SELECT count(*)::int AS n, coalesce(sum(v.seconds), 0)::int AS s FROM learn_course_lessons l JOIN video_posts v ON v.id = l.lesson_id AND v.status = 'posted' WHERE l.course_id = c.id) x
      WHERE e.user_id = $1 AND e.finished_at IS NOT NULL AND c.teacher_id <> $1 AND x.n > 0 ORDER BY e.finished_at DESC`, [userId]);
  return [
    ...courses.map((c) => ({ kind: 'course' as const, item: c.id, title: c.title, teacherName: c.name, language: null, hours: null, lessons: c.lessons, seconds: c.seconds, finishedAt: iso(c.finished_at) })),
    ...(await learned(db, userId)).flatMap((l) => l.reached.map((m) => {
      const until = l.lessons.filter((x) => iso(x.at) <= m.at);
      return { kind: 'language' as const, item: `${l.language}:${m.hours}`, title: null, teacherName: null, language: l.language, hours: m.hours, lessons: until.length, seconds: m.hours * 3600, finishedAt: m.at };
    })).reverse(),
  ];
}
const NOT_NOW = 'This isn’t finished any more, so a certificate can’t be made of it.';

onPrice('certificate', async (ctx, id, buyerId) => {
  const c = (await ctx.db.query<Row>('SELECT * FROM certificates WHERE id = $1 AND user_id = $2', [id, buyerId]))[0];
  if (!c || c.state === 'ended') return { refuse: 'This isn’t available.', code: 'notFound' };
  if (c.state === 'made') return { refuse: 'You have this certificate already.', code: 'conflict' };
  if (!(await earned(ctx.db, buyerId)).some((e) => e.kind === c.kind && e.item === c.item)) return { refuse: NOT_NOW, code: 'conflict' };
  const u = (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [buyerId]))[0]!;
  return { title: planNames.addon.courseCertificate, ...(c.title ? { option: c.title } : {}), amountMinor: listPriceCents(cents(c.kind), bandOf(u.country)) };
});
onPaid('certificate', async ({ tx, order }) => {
  const c = (await tx.query<Row>("SELECT * FROM certificates WHERE id = $1 AND user_id = $2 AND state = 'draft' FOR UPDATE", [order.id, order.userId]))[0];
  const e = c && (await earned(tx, order.userId)).find((x) => x.kind === c.kind && x.item === c.item);
  if (!e) throw new CantGive(NOT_NOW, 'notGiven');
  await tx.query("UPDATE certificates SET state = 'made', code = $2, title = $3, teacher_name = $4, language = $5, hours = $6, lessons = $7, seconds = $8, finished_at = $9, order_id = $10, made_at = $11 WHERE id = $1", [
    c.id, newCode((k) => new Uint8Array(randomBytes(k)), 12), e.title, e.teacherName, e.language, e.hours, e.lessons, e.seconds, e.finishedAt, order.orderId, order.paidAt.toISOString(),
  ]);
});

const facts = (c: Row) => ({ kind: c.kind, name: c.name, title: c.title, teacherName: c.teacher_name, language: c.language, hours: c.hours, lessons: Number(c.lessons), seconds: Number(c.seconds), finishedAt: iso(c.finished_at), madeAt: iso(c.made_at!) });

export function certificatesModule(ctx: AppContext) {
  const { db } = ctx;
  /** The name as it will stand, or why it can't. */
  const nameFrom = (raw: unknown): { name: string } | { problem: string } => {
    const name = certificateName(raw);
    if (!name) return { problem: `Write the name with letters, up to ${R.name.max}.` };
    if (offPlatform(name) || name.toLowerCase().split(' ').some((x) => wordVerdict(x) === 'notAllowed')) return { problem: 'This name can’t stand on a certificate.' };
    return { name };
  };
  return async (app: FastifyInstance) => {
    app.get('/v1/certificates', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const u = (await db.query<{ country: string | null; display_name: string | null }>('SELECT country, display_name FROM users WHERE id = $1', [me]))[0]!;
      const m = await localMoney(db, ctx.now(), u.country);
      const have = await db.query<Row>("SELECT * FROM certificates WHERE user_id = $1 AND state = 'made' ORDER BY made_at DESC", [me]);
      const has = new Set(have.map((c) => `${c.kind}:${c.item}`));
      const price = (kind: CertificateKind) => inLocal(listPriceCents(cents(kind), bandOf(u.country)), m);
      return reply.header('cache-control', 'private, no-store').send({
        ok: true,
        open: moneyOpen(ctx, u.country),
        currency: m.currency,
        prices: { course: price('course'), language: price('language') },
        // Their public name: the start of what they write themselves. Their private real name is never sent here.
        name: certificateName(u.display_name),
        certificates: have.map((c) => ({ id: c.id, item: c.item, ...facts(c), shown: c.shown, link: linkOf(c.code!), canFix: c.name_fixes < R.name.fixes && ctx.now().getTime() - new Date(c.made_at!).getTime() < R.name.fixDays * 86_400_000 })),
        ready: (await earned(db, me)).filter((e) => !has.has(`${e.kind}:${e.item}`)),
        learning: (await learned(db, me)).filter((l) => l.next).map((l) => ({ language: l.language, seconds: l.seconds, next: l.next })),
      });
    });

    /** The name it will carry, kept before paying: what comes back is what the checkout sells. */
    app.post<{ Body: { kind?: unknown; item?: unknown; name?: unknown } }>('/v1/certificates', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const e = (await earned(db, me)).find((x) => x.kind === req.body?.kind && x.item === req.body?.item);
      if (!e) return fail(reply, 'notFound', 'Finish it first, then you can make a certificate of it.');
      const n = nameFrom(req.body?.name);
      if ('problem' in n) return fail(reply, 'invalid', n.problem, { field: 'name' });
      const at = ctx.now().toISOString();
      const c = (await db.query<{ id: string }>(
        "INSERT INTO certificates (id, user_id, kind, item, name, title, finished_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (user_id, kind, item) WHERE state <> 'ended' DO UPDATE SET name = $5, title = $6 WHERE certificates.state = 'draft' RETURNING id",
        [newId('certificate', ctx.now().getTime()), me, e.kind, e.item, n.name, e.title, e.finishedAt, at]))[0];
      if (!c) return fail(reply, 'conflict', 'You have this certificate already.');
      return reply.send({ ok: true, id: c.id });
    });

    /** Showing its page or not, and one correction of the name. */
    app.post<{ Params: { id: string }; Body: { shown?: unknown; name?: unknown } }>('/v1/certificates/:id', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const b = req.body ?? {};
      if (typeof b.shown === 'boolean') {
        const r = await db.query("UPDATE certificates SET shown = $3 WHERE id = $1 AND user_id = $2 AND state = 'made' RETURNING id", [req.params.id, me, b.shown]);
        return r.length ? reply.send({ ok: true }) : fail(reply, 'notFound', 'This isn’t available.');
      }
      const n = nameFrom(b.name);
      if ('problem' in n) return fail(reply, 'invalid', n.problem, { field: 'name' });
      const r = await db.query("UPDATE certificates SET name = $3, name_fixes = name_fixes + 1 WHERE id = $1 AND user_id = $2 AND state = 'made' AND name_fixes < $4 AND made_at > $5 RETURNING id", [req.params.id, me, n.name, R.name.fixes, new Date(ctx.now().getTime() - R.name.fixDays * 86_400_000).toISOString()]);
      return r.length ? reply.send({ ok: true }) : fail(reply, 'conflict', 'The name on this certificate can’t be changed any more.');
    });

    /** yuhshi.com/certificate/{code}. Off, ended and never made answer the same. */
    app.get<{ Params: { code: string } }>('/v1/public/certificates/:code', async (req, reply) => {
      const c = isCode(req.params.code) ? (await db.query<Row>("SELECT * FROM certificates WHERE code = $1 AND state = 'made' AND shown", [req.params.code]))[0] : null;
      if (!c) return fail(reply, 'notFound', 'There is no certificate here.');
      return reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex').send({ ok: true, certificate: facts(c) });
    });
  };
}
