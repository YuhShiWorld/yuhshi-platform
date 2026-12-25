/**
 * What YuhShi really uses, counted by day, country and whether the person has a paid plan (registers/control.v1.json).
 * Only totals are kept, never who. A person's own row holds nothing but the last day they used YuhShi.
 *
 * It also holds the safety net: in a country over its budget, a Free member gets fewer new cloud translations a day.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from '@yuhshi/db';
import type { TextTranslator } from '@yuhshi/providers';
import { charactersADay, control as R } from '@yuhshi/registers/control';
import { hashToken, requestToken } from './auth';
import type { AppContext } from './server';

type Who = 'free' | 'paid' | 'shared';
type Person = { id: string; country: string; who: Who; until: number; day: string };
type Asker = { token: string; route: string };
type Kept = { sums: Map<string, number>; people: Map<string, Person>; nets: { until: number; steps: Map<string, number> } };

const KEEP_MS = 10 * 60_000;
const PEOPLE_MAX = 5000;
const asking = new AsyncLocalStorage<Asker>();
const kept = new WeakMap<Db, Kept>();
const keptFor = (db: Db): Kept => {
  let k = kept.get(db);
  if (!k) kept.set(db, (k = { sums: new Map(), people: new Map(), nets: { until: 0, steps: new Map() } }));
  return k;
};
export const dayOf = (d: Date): string => d.toISOString().slice(0, 10);
export const isFree = (plan: string | null): boolean => !plan || plan === 'free';

export function count(ctx: Pick<AppContext, 'db' | 'now'>, thing: string, amount: number, p?: { country: string; who: Who } | null): void {
  if (!(amount > 0)) return;
  const { sums } = keptFor(ctx.db);
  const key = [dayOf(ctx.now()), p?.country ?? '', p?.who ?? 'shared', thing].join('|');
  sums.set(key, (sums.get(key) ?? 0) + amount);
}
/** Writes down what was counted. Every server does this for itself, so amounts are added. */
export async function flushMeter(ctx: Pick<AppContext, 'db'>): Promise<number> {
  const { sums } = keptFor(ctx.db);
  const all = [...sums];
  sums.clear();
  for (const [i, [key, amount]] of all.entries()) {
    const [day, country, who, thing] = key.split('|');
    try {
      await ctx.db.query('INSERT INTO control_days (day, country, who, thing, amount) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (day, country, who, thing) DO UPDATE SET amount = control_days.amount + $5', [day, country, who, thing, Math.round(amount)]);
    } catch (err) {
      // Kept for the next minute rather than lost.
      for (const [k, a] of all.slice(i)) sums.set(k, (sums.get(k) ?? 0) + a);
      throw err;
    }
  }
  return all.length;
}

/** Whose request this is, as a country and a kind of plan; null when nobody is signed in or no country is chosen yet. */
async function personOf(ctx: AppContext, token: string): Promise<Person | null> {
  if (!token) return null;
  const { people } = keptFor(ctx.db);
  const hash = hashToken(token);
  const now = ctx.now().getTime();
  const had = people.get(hash);
  if (had && had.until > now) return had;
  const row = (await ctx.db.query<{ id: string; country: string | null; plan: string | null }>('SELECT u.id, u.country, u.pass_plan AS plan FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > $2', [hash, new Date(now).toISOString()]))[0];
  people.delete(hash);
  if (!row?.country) return null;
  const p: Person = { id: row.id, country: row.country, who: isFree(row.plan) ? 'free' : 'paid', until: now + KEEP_MS, day: '' };
  if (people.size >= PEOPLE_MAX) people.delete(people.keys().next().value!);
  people.set(hash, p);
  return p;
}
/** The first request of someone's day, and of their month. */
async function seen(ctx: AppContext, p: Person): Promise<void> {
  const today = dayOf(ctx.now());
  if (p.day === today) return;
  p.day = today;
  const first = (await ctx.db.query<{ was: string | null }>('UPDATE users u SET active_on = $2::date FROM (SELECT id, active_on::text AS was FROM users WHERE id = $1 FOR UPDATE) o WHERE u.id = o.id AND (o.was IS NULL OR o.was::date < $2::date) RETURNING o.was', [p.id, today]))[0];
  if (!first) return;
  count(ctx, 'day', 1, p);
  if (first.was?.slice(0, 7) !== today.slice(0, 7)) count(ctx, 'month', 1, p);
}

/** How far the net is drawn in a country; asked of the database at most once a minute. */
async function stepIn(ctx: AppContext, country: string): Promise<number> {
  const { nets } = keptFor(ctx.db);
  const now = ctx.now().getTime();
  if (nets.until <= now) {
    nets.steps = new Map((await ctx.db.query<{ country: string; step: number }>('SELECT country, step FROM control_nets WHERE month = $1::date', [`${dayOf(ctx.now()).slice(0, 7)}-01`])).map((r) => [r.country, r.step]));
    nets.until = now + 60_000;
  }
  return nets.steps.get(country) ?? 0;
}
export const forgetNets = (db: Db): void => void (keptFor(db).nets.until = 0);

export class AllowanceUsed extends Error {}
/** Takes these characters from someone's day, or says no. Both at once, so two requests can't pass together. */
async function take(ctx: AppContext, p: Person, characters: number): Promise<void> {
  const most = charactersADay(await stepIn(ctx, p.country));
  if (most === null) return;
  const ok = characters <= most && (await ctx.db.query('INSERT INTO control_use (user_id, day, characters) VALUES ($1, $2, $3) ON CONFLICT (user_id, day) DO UPDATE SET characters = control_use.characters + $3 WHERE control_use.characters + $3 <= $4 RETURNING user_id', [p.id, dayOf(ctx.now()), characters, most])).length > 0;
  if (!ok) throw new AllowanceUsed('Today’s cloud translations are used up here.');
}
const limited = (route: string) => !R.net.never.some((n) => route.startsWith(n));

function metered(ctx: AppContext, engine: TextTranslator): TextTranslator {
  return {
    detect: (words) => engine.detect(words),
    async translate(words, from, to, keep) {
      const a = asking.getStore();
      const p = a ? await personOf(ctx, a.token).catch(() => null) : null;
      const n = [...words].length;
      if (p?.who === 'free' && limited(a!.route)) await take(ctx, p, n);
      const said = await engine.translate(words, from, to, keep);
      count(ctx, 'translate', n, p);
      return said;
    },
  };
}

/** The same thing, with some of its parts done another way. */
function seenThrough<T extends object>(thing: T, instead: Partial<T>): T {
  return new Proxy(thing, {
    get(t, k) {
      if (k in instead) return Reflect.get(instead, k);
      const v = Reflect.get(t, k, t) as unknown;
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
}

const MEDIA = /^(video|audio|image)\//;
/** In front of every route: whose request it is, and after it what was sent. */
export function meter(ctx: AppContext, app: FastifyInstance): void {
  const own = ctx.providers;
  const engines = new WeakMap<TextTranslator, TextTranslator>();
  const translator = (engine: TextTranslator): TextTranslator => engines.get(engine) ?? engines.set(engine, metered(ctx, engine)).get(engine)!;
  const texts = seenThrough(own.textMessages, {
    async send(m) {
      const r = await own.textMessages.send(m);
      const a = asking.getStore();
      count(ctx, 'texts', 1, a ? await personOf(ctx, a.token).catch(() => null) : null);
      return r;
    },
  });
  // A window on the same partners, never a copy: one connected later is there too.
  ctx.providers = new Proxy(own, { get: (t, k) => (k === 'translate' ? t.translate && translator(t.translate) : k === 'textMessages' ? texts : Reflect.get(t, k)) });

  const askerOf = (req: FastifyRequest): Asker => ({ token: requestToken(req).token, route: req.routeOptions.url ?? '' });
  app.addHook('preHandler', (req, _reply, done) => asking.run(askerOf(req), done));
  app.addHook('onResponse', async (req, reply) => {
    if (reply.statusCode >= 400) return;
    try {
      const p = await personOf(ctx, requestToken(req).token);
      if (p) await seen(ctx, p);
      if (req.method === 'GET' && MEDIA.test(String(reply.getHeader('content-type') ?? ''))) count(ctx, 'video', Number(reply.getHeader('content-length')) || 0, p);
    } catch {
      // Counting never gets in the way of anything.
    }
  });
  app.addHook('onClose', async () => void (await flushMeter(ctx).catch(() => undefined)));
}
