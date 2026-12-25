import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { languages, places } from '@yuhshi/registers';
import { PUBLIC_ORIGIN } from '@yuhshi/registers/links';
import { callsStepMilli, charsStepMilli, included, MILLI, OPEN_ORIGIN, OPEN_THINGS, openApi, proCents, yuhdev as R, type OpenThing } from '@yuhshi/registers/yuhdev';
import { requireSession } from '../auth';
import { orgById, roleIn } from '../orgs';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { bandFor, callerOf, count, devAccount, devMoney, devRole, dropDev, giveDevBack, hashKey, monthOf, payerOf, tierOf, uncount, type Caller, type DevAccount, type Refused } from '../yuhdev';
import { giveBack } from '../refunds';
import { notify } from './notifications';
import { offPlatformWords, people } from './posts';
import { cleanText } from './spaces';

/**
 * YuhDev (registers/yuhdev.v1.json): a developer's account and keys, YuhAPI at /v1/open, and the Console's desk. What
 * YuhAPI answers is asked of YuhShi's own public pages (/v1/public), so it can never say more than yuhshi.com does.
 */
const ROLE = 'content';
const NOTHING = 'There is nothing here.';
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const WHAT = { min: 10, max: 300 };
type Any = Record<string, any>;

/** From one of yuhshi.com's own answers to what the register promises, and nothing more. */
const at = (v: Any) => (v.by ?? v.teacher ?? v.host)?.username;
const by = (v: Any) => (at(v) ? `@${at(v)}` : null);
const page = (path: string) => `${PUBLIC_ORIGIN}${path}`;
const lesson = (v: Any) => ({ code: v.code, title: v.title, language: v.language, subject: v.subject, level: v.level, seconds: v.seconds, stars: v.rating ?? null, by: by(v), url: page(v.path) });
const SAY: Record<string, { list: (q: URLSearchParams) => string; items: (d: Any) => Any[]; one: (code: string) => string; item: (d: Any) => Any | null; say: (v: Any) => Any }> = {
  apps: { list: (q) => `/v1/public/shop/app?${q}`, items: (d) => d.items, one: (c) => `/v1/public/items/app/${c}`, item: (d) => d.thing, say: (v) => ({ code: v.code, title: v.title, line: v.line, category: v.category, free: v.free, by: by(v), url: page(v.path) }) },
  blog: { list: (q) => `/v1/public/blog?${q}`, items: (d) => d.posts, one: (c) => `/v1/public/blog/posts/${c}`, item: (d) => ({ ...d.post, index: true }), say: (v) => ({ code: v.slug, title: v.title, summary: v.summary, topics: v.topics ?? [], publishedAt: v.publishedAt ?? null, url: page(`/blog/${v.slug}`) }) },
  courses: { list: (q) => `/v1/public/learn/courses?${q}`, items: (d) => d.courses, one: (c) => `/v1/public/items/course/${c}`, item: (d) => d.course, say: (v) => ({ code: v.code, title: v.title, language: v.language, subject: v.subject, level: v.level, lessons: v.lessonCount, seconds: v.seconds, free: !v.paid, stars: v.rating ?? null, by: by(v), url: page(v.path) }) },
  events: {
    list: (q) => `/v1/public/events?${q}`, items: (d) => d.events, one: (c) => `/v1/public/events/${c}`, item: (d) => (d.event.ended ? null : { ...d.event, index: true }),
    say: (v) => ({ code: v.id, title: v.title, about: v.about, topic: v.topic, place: v.place, language: v.language, startsAt: v.startsAt, minutes: v.minutes, live: v.live, free: !v.priceCents, by: by(v), url: page(`/events/event-${String(v.id).replace(/^yev_/, '').toLowerCase()}`) }),
  },
  lessons: { list: (q) => `/v1/public/learn/lessons?${q}`, items: (d) => d.lessons, one: (c) => `/v1/public/items/lesson/${c}`, item: (d) => d.lesson, say: lesson },
  market: { list: (q) => `/v1/public/shop/market?${q}`, items: (d) => d.items, one: (c) => `/v1/public/items/market/${c}`, item: (d) => d.thing, say: (v) => ({ code: v.code, title: v.title, category: v.category, group: v.group, free: v.free, by: by(v), url: page(v.path) }) },
  shops: { list: () => '/v1/public/shops', items: (d) => d.shops.map((s: Any) => ({ ...s, title: s.name })), one: (c) => `/v1/public/items/shop/${c}`, item: (d) => (d.shop ? { code: d.code, title: d.shop.name, about: d.shop.about, path: d.canonical } : null), say: (v) => ({ code: v.code, title: v.title, url: page(v.path) }) },
  work: { list: (q) => `/v1/public/shop/work?${q}`, items: (d) => d.items, one: (c) => `/v1/public/items/work/${c}`, item: (d) => d.thing, say: (v) => ({ code: v.code, title: v.title, category: v.category, by: by(v), url: page(v.path) }) },
};
/** Facts that are the same for everyone: from the registers themselves. */
const FIXED: Record<string, () => Any[]> = {
  languages: () => languages.map((l) => ({ code: l.code, name: l.name, native: l.native, direction: l.direction })),
  places: () => places.map((p) => ({ code: p.code, name: p.name, languages: p.languages, currencies: p.currencies, timeZones: p.timeZones })),
};

export function yuhdevModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const no = (reply: FastifyReply, r: Refused) => {
      if (r.retryAfter) reply.header('retry-after', String(r.retryAfter));
      if (r.status === 401) reply.header('www-authenticate', 'Bearer');
      return reply.status(r.status).send({ ok: false, code: r.code, message: r.message, retryable: r.status === 429, ...(r.retryAfter ? { retryAfter: r.retryAfter } : {}) });
    };

    // ---- YuhAPI ----

    app.get(`${R.open.address}/openapi`, async (_req, reply) => reply.header('access-control-allow-origin', '*').send(openApi()));

    /** The key, then the count: a call is counted once, whatever it finds. */
    async function called(req: FastifyRequest, reply: FastifyReply, chars = 0): Promise<Caller | null> {
      const c = await callerOf(db, req.headers.authorization);
      const r = 'status' in c ? c : await count(db, c, chars, ctx.now());
      return r ? (no(reply, r), null) : (c as Caller);
    }
    async function ask(path: string): Promise<{ status: number; data: Any }> {
      const r = await app.inject({ method: 'GET', url: path });
      return { status: r.statusCode, data: r.json() as Any };
    }
    const thingOf = (id: string): OpenThing | undefined => OPEN_THINGS.find((t) => t.id === id);

    app.get<{ Params: { thing: string }; Querystring: Record<string, unknown> }>(`${R.open.address}/:thing`, async (req, reply) => {
      const t = thingOf(req.params.thing);
      const c = await called(req, reply);
      if (!c) return reply;
      if (!t) return fail(reply, 'notFound', NOTHING);
      const wrong = Object.keys(req.query).find((k) => !Object.hasOwn(t.filters, k) || typeof req.query[k] !== 'string');
      if (wrong) return fail(reply, 'invalid', `"${wrong.slice(0, 40)}" isn’t a filter of ${t.id}.`, { field: wrong.slice(0, 40) });
      if (c.test) return reply.send({ ok: true, items: [t.example] });
      if (FIXED[t.id]) return reply.send({ ok: true, items: FIXED[t.id]!() });
      const s = SAY[t.id]!;
      const r = await ask(s.list(new URLSearchParams(req.query as Record<string, string>)));
      if (r.status !== 200) return fail(reply, 'unavailable', 'Not available just now. Try again a little later.');
      return reply.send({ ok: true, items: s.items(r.data).map(s.say) });
    });
    app.get<{ Params: { thing: string; code: string } }>(`${R.open.address}/:thing/:code`, async (req, reply) => {
      const t = thingOf(req.params.thing);
      const c = await called(req, reply);
      if (!c) return reply;
      const { code } = req.params;
      if (!t || !/^[A-Za-z0-9_-]{1,100}$/.test(code)) return fail(reply, 'notFound', NOTHING);
      if (c.test) return code.toLowerCase() === String(t.example.code).toLowerCase() ? reply.send({ ok: true, item: { ...t.example, ...(t.about && !('about' in t.example) ? { about: 'Its longer words.' } : {}) } }) : fail(reply, 'notFound', NOTHING);
      if (FIXED[t.id]) {
        const v = FIXED[t.id]!().find((x) => String(x.code).toLowerCase() === code.toLowerCase());
        return v ? reply.send({ ok: true, item: v }) : fail(reply, 'notFound', NOTHING);
      }
      const s = SAY[t.id]!;
      const r = await ask(s.one(encodeURIComponent(code)));
      const v = r.status === 200 && !r.data.private ? s.item(r.data) : null;
      // Someone may share a link without being on yuhshi.com's lists: that is not for YuhAPI.
      if (!v || (r.data.index ?? v.index) !== true) return r.status >= 500 ? fail(reply, 'unavailable', 'Not available just now. Try again a little later.') : fail(reply, 'notFound', NOTHING);
      return reply.send({ ok: true, item: { ...s.say(v), ...(t.about ? { about: v.about ?? null } : {}) } });
    });
    app.post<{ Body: { text?: unknown; to?: unknown; from?: unknown } }>(R.open.translate, async (req, reply) => {
      const b = req.body ?? {};
      const known = (v: unknown): v is string => typeof v === 'string' && languages.some((l) => l.code === v);
      const text = typeof b.text === 'string' ? b.text : '';
      const n = [...text].length;
      // Looked at after the key, so nobody learns anything without one; before the count, so a mistake costs nothing.
      const c = await callerOf(db, req.headers.authorization);
      if ('status' in c) return no(reply, c);
      if (!text.trim()) return fail(reply, 'invalid', 'Send the words as "text".', { field: 'text' });
      if (n > R.limits.translateMax) return fail(reply, 'invalid', `Send at most ${R.limits.translateMax} characters at a time.`, { field: 'text' });
      if (!known(b.to)) return fail(reply, 'invalid', '"to" is a language code from /languages.', { field: 'to' });
      if (b.from !== undefined && !known(b.from)) return fail(reply, 'invalid', '"from" is a language code from /languages.', { field: 'from' });
      const engine = ctx.providers.translate;
      if (!engine && !c.test) return fail(reply, 'unavailable', 'Translation isn’t available just now. Nothing was counted.');
      const r = await count(db, c, c.test ? 0 : n, ctx.now());
      if (r) return no(reply, r);
      if (c.test) return reply.send({ ok: true, text: `[${b.to}] ${text}`, from: b.from ?? 'en', to: b.to, characters: n });
      try {
        const from = (b.from as string | undefined) ?? (await engine!.detect(text));
        const said = from === b.to ? text : await engine!.translate(text, from, b.to);
        return reply.send({ ok: true, text: said, from, to: b.to, characters: n });
      } catch {
        await uncount(db, c.account!.id, n, ctx.now());
        return fail(reply, 'unavailable', 'Translation isn’t available just now. The characters were not counted.');
      }
    });

    // ---- YuhDev in the app ----

    async function who(req: FastifyRequest, reply: FastifyReply) {
      const s = await requireSession(db, ctx.now(), req, reply);
      return s ? ((await db.query<{ id: string; age_checked_at: string | Date | null }>('SELECT id, age_checked_at FROM users WHERE id = $1', [s.userId]))[0] ?? null) : null;
    }
    async function mine(req: FastifyRequest, reply: FastifyReply, id: string, owner = false): Promise<{ me: string; a: DevAccount } | null> {
      const m = await who(req, reply);
      if (!m) return null;
      const a = await devAccount(db, id);
      const role = a && (await devRole(db, a, m.id));
      if (!a || !role) return fail(reply, 'notFound', NOTHING), null;
      if (owner && role !== 'owner') return fail(reply, 'forbidden', 'Only the owner of the business can do this.'), null;
      return { me: m.id, a };
    }
    async function view(a: DevAccount, userId: string) {
      const now = ctx.now();
      const role = (await devRole(db, a, userId))!;
      const tier = tierOf(a, now);
      const band = await bandFor(db, a);
      const cash = role === 'owner' ? await devMoney(db, a.id, now) : null;
      const days = await db.query<{ day: string; calls: number; chars: number }>("SELECT to_char(day, 'YYYY-MM-DD') AS day, calls, chars FROM dev_days WHERE account_id = $1 AND day > $2::date ORDER BY day", [a.id, new Date(now.getTime() - R.limits.days * 86_400_000).toISOString().slice(0, 10)]);
      const keys = await db.query<{ id: string; name: string; test: boolean; last4: string; used_on: string | Date | null; created_at: string | Date }>("SELECT id, name, test, last4, to_char(used_on, 'YYYY-MM-DD') AS used_on, created_at FROM dev_keys WHERE account_id = $1 ORDER BY test, created_at DESC", [a.id]);
      const current = a.month === monthOf(now);
      return {
        id: a.id, name: a.org_id ? ((await orgById(db, a.org_id))?.name ?? null) : null, role, what: a.what, tier, proUntil: tier === 'pro' ? iso(a.pro_until) : null,
        used: { calls: current ? a.calls : 0, chars: current ? a.chars : 0 }, included: included(tier), left: { calls: a.calls_left, chars: a.chars_left }, days,
        keys: keys.map((k) => ({ id: k.id, name: k.name, test: k.test, last4: k.last4, usedOn: k.used_on, madeAt: iso(k.created_at) })),
        off: a.off_at ? { reason: a.off_reason, note: a.off_note } : null,
        prices: { callsStepMilli: callsStepMilli(band), charsStepMilli, proCents: proCents(band) },
        money: cash ? { leftCents: Math.floor(cash.leftMilli / MILLI), backCents: cash.backCents } : null,
      };
    }
    async function all(userId: string, ageChecked: boolean) {
      const rows = await db.query<DevAccount>("SELECT * FROM dev_accounts a WHERE (a.org_id IS NULL AND a.user_id = $1) OR EXISTS (SELECT 1 FROM org_people p WHERE p.org_id = a.org_id AND p.user_id = $1 AND p.state = 'in' AND p.role IN ('owner', 'admin')) ORDER BY (a.org_id IS NULL) DESC, a.created_at", [userId]);
      const businesses = await db.query<{ id: string; name: string }>("SELECT o.id, o.name FROM orgs o JOIN org_people p ON p.org_id = o.id WHERE p.user_id = $1 AND p.state = 'in' AND p.role IN ('owner', 'admin') AND NOT EXISTS (SELECT 1 FROM dev_accounts a WHERE a.org_id = o.id) ORDER BY o.created_at", [userId]);
      return { ok: true, ageChecked, accounts: await Promise.all(rows.map((a) => view(a, userId))), businesses, own: rows.some((a) => !a.org_id) };
    }
    app.get('/v1/developers', async (req, reply) => {
      const m = await who(req, reply);
      return m ? reply.send(await all(m.id, Boolean(m.age_checked_at))) : reply;
    });
    app.post<{ Body: { what?: unknown; rules?: unknown; orgId?: unknown } }>('/v1/developers', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. YuhDev is for adults.');
      const b = req.body ?? {};
      const what = cleanText(b.what, WHAT.max);
      if ([...what].length < WHAT.min) return fail(reply, 'invalid', 'Say in a few words what you are building.', { field: 'what' });
      if (offPlatformWords(what)) return fail(reply, 'invalid', 'Leave out phone numbers, addresses and payment details. A link to your site is fine.', { field: 'what' });
      const role = typeof b.orgId === 'string' ? await roleIn(db, b.orgId, m.id) : null;
      if (b.orgId !== undefined && role !== 'owner' && role !== 'admin') return fail(reply, 'invalid', 'Choose your business.', { field: 'orgId' });
      if (b.rules !== true) return fail(reply, 'invalid', 'Read the rules and tick the box first.', { field: 'rules' });
      const now = ctx.now();
      const made = await db.query('INSERT INTO dev_accounts (id, user_id, org_id, what, rules_at, month, created_at) VALUES ($1, $2, $3, $4, $5, $6, $5) ON CONFLICT DO NOTHING RETURNING id', [newId('devAccount', now.getTime()), m.id, (b.orgId as string | undefined) ?? null, what, now.toISOString(), monthOf(now)]);
      return made.length ? reply.send(await all(m.id, true)) : fail(reply, 'conflict', 'This is open already.');
    });
    app.post<{ Params: { id: string }; Body: { name?: unknown; test?: unknown } }>('/v1/developers/:id/keys', async (req, reply) => {
      const x = await mine(req, reply, req.params.id);
      if (!x) return reply;
      if (x.a.off_at) return fail(reply, 'conflict', 'YuhShi switched this off. Write to us in YuhSupport first.');
      const name = cleanText(req.body?.name, R.keys.nameMax).slice(0, R.keys.nameMax);
      if ([...name].length < R.keys.nameMin) return fail(reply, 'invalid', 'Give the key a name, so you know later where it is used.', { field: 'name' });
      const test = req.body?.test === true;
      const now = ctx.now();
      const key = `${test ? R.keys.test : R.keys.live}${randomBytes(32).toString('base64url')}`;
      const made = await db.transaction(async (tx) => {
        await tx.query('SELECT 1 FROM dev_accounts WHERE id = $1 FOR UPDATE', [x.a.id]);
        if (Number((await tx.query<{ n: string | number }>('SELECT count(*) AS n FROM dev_keys WHERE account_id = $1', [x.a.id]))[0]!.n) >= R.keys.max) return false;
        await tx.query('INSERT INTO dev_keys (id, account_id, name, test, hash, last4, made_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [newId('devKey', now.getTime()), x.a.id, name, test, hashKey(key), key.slice(-4), x.me, now.toISOString()]);
        // Whoever pays hears of every live key, so one made by someone else never stays unseen.
        const payer = await payerOf(tx, x.a);
        if (!test && payer && payer !== x.me) await notify(tx, { userId: payer, kind: 'dev-key', subject: `${x.a.id}:key:${now.getTime()}`, now });
        return true;
      });
      if (!made) return fail(reply, 'conflict', `You can have ${R.keys.max} keys. End one you don’t use first.`);
      return reply.send({ ok: true, key, account: await view((await devAccount(db, x.a.id))!, x.me) });
    });
    app.delete<{ Params: { id: string; key: string } }>('/v1/developers/:id/keys/:key', async (req, reply) => {
      const x = await mine(req, reply, req.params.id);
      if (!x) return reply;
      await db.query('DELETE FROM dev_keys WHERE id = $1 AND account_id = $2', [req.params.key, x.a.id]);
      return reply.send({ ok: true, account: await view(x.a, x.me) });
    });
    app.post<{ Params: { id: string } }>('/v1/developers/:id/money-back', async (req, reply) => {
      const x = await mine(req, reply, req.params.id, true);
      if (!x) return reply;
      if (!(await giveDevBack(ctx, x.a.id))) return fail(reply, 'conflict', 'There is no unused money to give back.');
      return reply.send({ ok: true, account: await view((await devAccount(db, x.a.id))!, x.me) });
    });
    /** Closed by its owner: every key ends now, unused money goes back, and nothing renews. */
    app.delete<{ Params: { id: string } }>('/v1/developers/:id', async (req, reply) => {
      const x = await mine(req, reply, req.params.id, true);
      if (!x) return reply;
      const going = await db.transaction(async (tx) => {
        const orders = (await tx.query<{ order_id: string }>('SELECT order_id FROM dev_money WHERE account_id = $1', [x.a.id])).map((o) => o.order_id);
        await dropDev(tx, x.a.org_id ? { orgId: x.a.org_id } : { userId: x.a.user_id }, ctx.now());
        return tx.query<{ id: string }>("SELECT id FROM pay_orders WHERE id = ANY($1) AND status = 'refunding'", [orders]);
      });
      for (const o of going) await giveBack(ctx, o.id).catch(() => undefined);
      return reply.send(await all(x.me, true));
    });

    // ---- The Console ----

    async function desk(staff: string) {
      const month = monthOf(ctx.now());
      const rows = await db.query<DevAccount & { name: string | null; keys: string | number }>("SELECT a.*, o.name, (SELECT count(*) FROM dev_keys k WHERE k.account_id = a.id AND NOT k.test) AS keys FROM dev_accounts a LEFT JOIN orgs o ON o.id = a.org_id ORDER BY (a.off_at IS NOT NULL) DESC, (CASE WHEN a.month = $1 THEN a.calls ELSE 0 END) DESC, a.created_at DESC LIMIT 200", [month]);
      const by = await people(db, rows.map((r) => r.user_id), ctx.now());
      const steps = await db.query<{ account_id: string; did: string; reason: string | null; by_id: string | null; at: string | Date }>('SELECT * FROM dev_decisions ORDER BY id DESC LIMIT 30');
      const did = await people(db, steps.map((s) => s.by_id).filter((x): x is string => !!x), ctx.now());
      return {
        ok: true, reasons: R.reasons,
        items: rows.map((a) => ({ id: a.id, business: a.name, person: by.get(a.user_id)?.username ?? null, country: by.get(a.user_id)?.country ?? null, what: a.what, tier: tierOf(a, ctx.now()), keys: Number(a.keys), calls: a.month === month ? a.calls : 0, chars: a.month === month ? a.chars : 0, since: iso(a.created_at), off: a.off_at ? { reason: a.off_reason, note: a.off_note } : null, canAct: a.user_id !== staff })),
        steps: steps.map((s) => ({ id: s.account_id, did: s.did, reason: s.reason, by: s.by_id ? (did.get(s.by_id)?.username ?? null) : null, at: iso(s.at) })),
      };
    }
    app.get('/internal/v1/yuhdev', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      return staff ? reply.header('cache-control', 'no-store').send(await desk(staff)) : reply;
    });
    app.post<{ Params: { id: string }; Body: { on?: unknown; reason?: unknown; note?: unknown } }>('/internal/v1/yuhdev/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const a = await devAccount(db, req.params.id);
      if (!a) return fail(reply, 'notFound', NOTHING);
      if (a.user_id === staff || (await payerOf(db, a)) === staff) return fail(reply, 'forbidden', 'Someone else has to decide about you.');
      const on = req.body?.on === true;
      const { reason } = req.body ?? {};
      if (!on && !R.reasons.includes(reason as string)) return fail(reply, 'invalid', 'Choose the reason.', { field: 'reason' });
      if (on !== Boolean(a.off_at)) return fail(reply, 'conflict', 'This has changed. Load the page again.');
      const note = cleanText(req.body?.note, 500).slice(0, 500) || null;
      const now = ctx.now();
      await db.transaction(async (tx) => {
        await tx.query('UPDATE dev_accounts SET off_at = $2, off_reason = $3, off_note = $4 WHERE id = $1', [a.id, on ? null : now.toISOString(), on ? null : reason, on ? null : note]);
        await tx.query('INSERT INTO dev_decisions (account_id, did, reason, by_id, at) VALUES ($1, $2, $3, $4, $5)', [a.id, on ? 'on' : 'off', on ? null : reason, staff, now.toISOString()]);
        const payer = await payerOf(tx, a);
        if (payer) await notify(tx, { userId: payer, kind: 'dev-answered', subject: `${a.id}:${now.getTime()}`, now });
      });
      return reply.send(await desk(staff));
    });
  };
}
