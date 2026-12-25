import { siteFolder } from '@yuhshi/registers';
import type { FastifyInstance } from 'fastify';
import { LANGUAGES, words } from '@yuhshi/i18n';
import { choiceOn, emailKind, emailPrefs, emails as E, safetyWord } from '@yuhshi/registers/emails';
import { senderAddress } from '@yuhshi/providers';
import { appOrigin, requireSession, requireUser } from '../auth';
import { layOut } from '../post/layout';
import { addressHash, contentOf, type Said } from '../post/send';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';

/**
 * Settings › Emails, the unsubscribe page and the Console's Emails tab (registers/emails.v1.json; Master Blueprint L39;
 * build session M1). Staff see totals, how each email looks, and can pause a kind for safety; nobody can send by hand.
 */
const ROLE = 'connections';
const PAGE = 20;
const FEW = 5;
const iso = (d: string | Date) => new Date(d).toISOString();
const langOf = (x: unknown, or: string) => (typeof x === 'string' && LANGUAGES.some((l) => l.code === x) ? x : or);
type Kept = { id: string; kind: string; lang: string; content: { said: Said }; sent_at: string | Date };

/** Made-up values, so staff can see every email in every language without anybody's data. */
const SAMPLE: Record<string, string> = { title: 'Lagos street food, step by step', name: '@ama.mensah', number: 'YS-7K3Q92', date: 'd:2027-10-09', days: 'n:7', month: 'm:2026-11', what: 't:post.legal.terms' };
const sampleOf = (kind: string): Said => ({
  vars: SAMPLE,
  ...(kind === 'summary' || kind === 'new-lessons' ? { lines: ['Lagos street food, step by step', 'Greetings in Twi'] } : {}),
  ...(['order', 'booked', 'reminder', 'refund', 'statement', 'new-device', 'case-answered', 'ad-decided', 'ad-money', 'ad-week', 'campaign-decided', 'campaign-step', 'survey-decided', 'survey-answers', 'bank-asked', 'sale-asked', 'dev-key'].includes(kind) ? { facts: ({ order: [['post.fact.order', 'YS-ORD-7K3Q'], ['post.fact.now', 't:market.step.delivered']], refund: [['post.fact.amount', 'p:USD:1250']], statement: [['post.fact.paid', 'p:USD:1250'], ['post.fact.sold', 'p:USD:4300']], 'new-device': [['post.fact.device', 'Chrome on Windows'], ['post.fact.when', 'dt:2026-12-24T03:00:00.000Z']], 'case-answered': [['post.fact.case', 'YS-7K3Q92']], 'ad-decided': [['post.fact.now', 't:post.now.ad.decline'], ['post.fact.why', 't:ads.reason.landing']], 'ad-money': [['post.fact.left', 'p:USD:420']], 'ad-week': [['ads.viewsWord', 'n:1840'], ['ads.clicks', 'n:62'], ['ads.spent', 'p:USD:1860'], ['post.fact.left', 'p:USD:3140']], 'campaign-decided': [['post.fact.now', 't:post.now.brief.approve']], 'campaign-step': [['post.fact.now', 't:post.now.work.shown']], 'survey-decided': [['post.fact.now', 't:post.now.survey.approve']], 'survey-answers': [['post.fact.now', 't:post.now.answers.refused'], ['post.fact.why', 't:sur.refuse.notRead']], 'bank-asked': [['post.fact.amount', 'p:USD:2000'], ['post.fact.order', 'ord_7K3Q'], ['post.fact.now', 't:post.now.bank.open']], 'sale-asked': [['post.fact.now', 't:post.now.sale.open']], 'dev-key': [['post.fact.keyEnds', 'k7f2'], ['post.fact.when', 'dt:2026-12-24T03:00:00.000Z']] } as Record<string, Array<[string, string]>>)[kind] ?? [['post.fact.starts', 'dt:2026-12-24T18:00:00.000Z']] } : {}),
});

export function emailsModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const mine = async (id: string) => {
      const u = (await db.query<{ email: string | null; confirmed: boolean; email_prefs: unknown }>('SELECT email, email_confirmed_at IS NOT NULL AS confirmed, email_prefs FROM users WHERE id = $1', [id]))[0]!;
      const p = emailPrefs(u.email_prefs, {}, ctx.now());
      const email = u.confirmed ? u.email : null;
      const stopped = !!email && (await db.query('SELECT 1 FROM post_stopped WHERE hash = $1', [addressHash(email)])).length > 0;
      return { ok: true, email, stopped, word: p.word, summaries: p.summaries, pausedUntil: p.pausedUntil && (p.pausedUntil === 'always' || Date.parse(p.pausedUntil) > ctx.now().getTime()) ? p.pausedUntil : null, choices: Object.fromEntries(E.choices.map((c) => [c.id, choiceOn(p, c.id)])) };
    };
    app.get('/v1/me/emails', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      return me ? reply.header('cache-control', 'private, no-store').send(await mine(me)) : reply;
    });
    app.post<{ Body: Record<string, unknown> }>('/v1/me/emails', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const b = req.body ?? {};
      if (typeof b.word === 'string' && !safetyWord(b.word)) return fail(reply, 'invalid', 'Use letters only, 4 to 32.', { field: 'word' });
      // One change at a time, so two devices never undo each other.
      await db.transaction(async (tx) => {
        const was = (await tx.query<{ email_prefs: unknown }>('SELECT email_prefs FROM users WHERE id = $1 FOR UPDATE', [me]))[0]!.email_prefs;
        await tx.query('UPDATE users SET email_prefs = $2 WHERE id = $1', [me, JSON.stringify(emailPrefs(was, b, ctx.now()))]);
      });
      return reply.send(await mine(me));
    });
    /** The person says their address works again. */
    app.post('/v1/me/emails/again', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const u = (await db.query<{ email: string | null }>('SELECT email FROM users WHERE id = $1', [s.userId]))[0];
      if (u?.email) await db.query('DELETE FROM post_stopped WHERE hash = $1', [addressHash(u.email)]);
      return reply.send(await mine(s.userId));
    });

    app.get<{ Querystring: { before?: string } }>('/v1/me/emails/sent', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const before = Number.isNaN(Date.parse(req.query.before ?? '')) ? null : req.query.before!;
      const rows = await db.query<Kept>("SELECT id, kind, lang, content, sent_at FROM post_log WHERE user_id = $1 AND state = 'sent' AND ($2::timestamptz IS NULL OR sent_at < $2) ORDER BY sent_at DESC LIMIT $3", [me, before, PAGE + 1]);
      const items = rows.slice(0, PAGE).flatMap((r) => {
        const kind = emailKind(r.kind);
        return kind ? [{ id: r.id, area: kind.area, subject: contentOf(ctx, kind, r.content.said, r.lang).subject, lang: r.lang, at: iso(r.sent_at) }] : [];
      });
      return reply.header('cache-control', 'private, no-store').send({ ok: true, items, more: rows.length > PAGE });
    });
    /** One of them again, in any language YuhShi has. */
    app.get<{ Params: { id: string }; Querystring: { lang?: string } }>('/v1/me/emails/sent/:id', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const r = (await db.query<Kept>("SELECT id, kind, lang, content, sent_at FROM post_log WHERE id = $1 AND user_id = $2 AND state = 'sent'", [req.params.id, me]))[0];
      const kind = r && emailKind(r.kind);
      if (!r || !kind) return fail(reply, 'notFound', 'This email isn’t kept any more.');
      const lang = langOf(req.query.lang, r.lang);
      const c = contentOf(ctx, kind, r.content.said, lang);
      const own = appOrigin(ctx.siteOrigin);
      return reply.header('cache-control', 'private, no-store').send({ ok: true, id: r.id, lang, translated: !('ready' in r.content.said), at: iso(r.sent_at), subject: c.subject, body: c.body, facts: c.facts ?? [], button: c.button?.url.startsWith(`${own}/`) ? { label: c.button.label, path: c.button.url.slice(own.length) } : null });
    });

    /** From an email, without signing in: the key switches one choice off and can do nothing else. Twice is still off. */
    app.post<{ Body: { key?: unknown; choice?: unknown } }>('/v1/public/emails/stop', async (req, reply) => {
      const { key, choice } = req.body ?? {};
      if (typeof key !== 'string' || key.length < 20 || !E.choices.some((c) => c.id === choice)) return fail(reply, 'invalid', 'This link isn’t complete. Open Settings, then Emails, in YuhShi.');
      const u = (await db.query<{ id: string; email_prefs: unknown }>('SELECT id, email_prefs FROM users WHERE email_key = $1', [key]))[0];
      if (!u) return fail(reply, 'notFound', 'This link doesn’t work any more. Open Settings, then Emails, in YuhShi.');
      await db.query('UPDATE users SET email_prefs = $2 WHERE id = $1', [u.id, JSON.stringify(emailPrefs(u.email_prefs, { choices: { [choice as string]: false } }, ctx.now()))]);
      return reply.send({ ok: true });
    });

    // ---------- The Console ----------
    app.get('/internal/v1/emails', async (req, reply) => {
      if (!(await requireStaffRole(ctx, req, reply, ROLE))) return reply;
      const since = new Date(ctx.now().getTime() - 30 * 86_400_000).toISOString();
      const counts = await db.query<{ kind: string; country: string | null; sent: number; waiting: number; out: number }>("SELECT l.kind, u.country, count(*) FILTER (WHERE l.state = 'sent')::int AS sent, count(*) FILTER (WHERE l.state = 'waiting')::int AS waiting, count(*) FILTER (WHERE l.state = 'left-out' AND l.why IN ('too-late', 'address-stopped'))::int AS out FROM post_log l LEFT JOIN users u ON u.id = l.user_id WHERE l.at > $1 GROUP BY 1, 2", [since]);
      const stops = await db.query<{ kind: string | null; country: string | null; bounced: number; complaint: number }>("SELECT kind, country, count(*) FILTER (WHERE why = 'bounced')::int AS bounced, count(*) FILTER (WHERE why = 'complaint')::int AS complaint FROM post_stopped WHERE at > $1 GROUP BY 1, 2", [since]);
      const paused = new Map((await db.query<{ kind: string; at: string | Date }>('SELECT kind, at FROM post_paused')).map((p) => [p.kind, iso(p.at)]));
      const sum = <T>(list: T[], f: (x: T) => number) => list.reduce((n, x) => n + f(x), 0);
      return reply.send({
        ok: true,
        partner: ctx.providers.email.name,
        emails: E.emails.map((k) => {
          const c = counts.filter((x) => x.kind === k.id);
          const s = stops.filter((x) => x.kind === k.id);
          // A country with fewer than 5 is never named: a small number could point at a person.
          const places = [...new Set([...c, ...s].map((x) => x.country))].flatMap((p) => {
            const sent = sum(c.filter((x) => x.country === p), (x) => x.sent);
            return p && sent >= FEW ? [{ country: p, sent, bounced: sum(s.filter((x) => x.country === p), (x) => x.bounced), complaint: sum(s.filter((x) => x.country === p), (x) => x.complaint) }] : [];
          });
          return { id: k.id, area: k.area, send: k.send, what: k.what, kept: k.keep !== false, sent: sum(c, (x) => x.sent), waiting: sum(c, (x) => x.waiting), out: sum(c, (x) => x.out), bounced: sum(s, (x) => x.bounced), complaint: sum(s, (x) => x.complaint), paused: paused.get(k.id) ?? null, preview: k.by !== 'letter' && k.by !== 'pay' && k.by !== 'security' && k.by !== 'outside' && k.by !== 'recovery', places: places.sort((a, b) => b.sent - a.sent).slice(0, 10) };
        }),
      });
    });
    app.post<{ Params: { kind: string }; Body: { on?: unknown } }>('/internal/v1/emails/:kind/pause', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const kind = emailKind(req.params.kind);
      if (!kind || kind.keep === false) return fail(reply, 'notFound', 'There is no such email to pause.');
      if (req.body?.on === true) await db.query('INSERT INTO post_paused (kind, staff_id, at) VALUES ($1, $2, $3) ON CONFLICT (kind) DO NOTHING', [kind.id, staff, ctx.now().toISOString()]);
      else await db.query('DELETE FROM post_paused WHERE kind = $1', [kind.id]);
      return reply.send({ ok: true });
    });
    app.get<{ Params: { kind: string }; Querystring: { lang?: string } }>('/internal/v1/emails/:kind/preview', async (req, reply) => {
      if (!(await requireStaffRole(ctx, req, reply, ROLE))) return reply;
      const kind = emailKind(req.params.kind);
      const lang = langOf(req.query.lang, 'en');
      const w = words(lang);
      const c = kind ? contentOf(ctx, kind, sampleOf(kind.id), lang) : null;
      // Words another part of YuhShi writes have no sample here.
      if (!kind || !c || c.subject.startsWith('post.')) return fail(reply, 'notFound', 'This email has no preview here.');
      const laid = layOut(c, { lang, siteOrigin: ctx.siteOrigin, appOrigin: appOrigin(ctx.siteOrigin), from: senderAddress(kind.sender), why: w.t(kind.send === 'must' ? (`post.why.${kind.area}` as never) : (`post.why.choice.${kind.choice}` as never)), word: 'mango river', now: ctx.now(), again: `${appOrigin(ctx.siteOrigin)}/settings/emails`, ...(kind.send === 'choose' ? { stop: `${ctx.siteOrigin}${siteFolder(lang)}/emails/stop` } : {}) });
      return reply.send({ ok: true, ...laid, langs: LANGUAGES.map((l) => ({ code: l.code, name: l.autonym })) });
    });
  };
}
