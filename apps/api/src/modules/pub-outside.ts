/** Also live on (registers/live-elsewhere.v1.json): the host's places elsewhere, what goes out now, and a guest's own yes. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomBytes } from 'node:crypto';
import { hostOf, liveAddressesFor, liveAddressKinds, liveElsewhere as L, LIVE_ACCOUNTS, streamServerProblem, streamUrl, type LiveAccount, type LiveShape } from '@yuhshi/registers/live-elsewhere';
import { planCanGoLive } from '@yuhshi/registers/pub';
import { requireSession } from '../auth';
import { checkOutside, liveTokens, startOutside, stopOne, tellOutside, type Outside, type Wanted } from '../pub-outside';
import { publicHost } from '../safe-fetch';
import { seal, unseal } from '../seal';
import { fail, type AppContext } from '../server';
import { accountRule } from '../share/accounts';
import { keysFor } from './share-direct';

type Me = { id: string; plan: string; country: string | null };
type Saved = { id: string; kind: string; name: string; shape: LiveShape; host: string; sealed: string };
type Stream = { id: string; host_id: string; title: string | null; audience: string; ended_at: string | Date | null };
type Typed = { kind?: unknown; name?: unknown; server?: unknown; key?: unknown; shape?: unknown };
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const shapeOf = (x: unknown, or: string): LiveShape => (x === 'tall' || x === 'wide' ? x : (or as LiveShape));
const shown = (o: Outside) => ({ id: o.id, place: o.place, name: o.name, shape: o.shape, state: o.state, link: o.link, problem: o.problem });

export function pubOutsideModule(ctx: AppContext) {
  return async function (app: FastifyInstance) {
    const db = ctx.db;
    const who = async (req: FastifyRequest, reply: FastifyReply): Promise<Me | null> => {
      const s = await requireSession(db, ctx.now(), req, reply);
      return s ? ((await db.query<Me>('SELECT id, pass_plan AS plan, country FROM users WHERE id = $1', [s.userId]))[0] ?? null) : null;
    };
    const stream = async (id: string) => (await db.query<Stream>('SELECT id, host_id, title, audience, ended_at FROM pub_streams WHERE id = $1', [id]))[0] ?? null;

    /** A stream address someone typed, ready to use, or null once the reply says what is wrong. */
    async function typed(b: Typed, me: Me, reply: FastifyReply): Promise<{ kind: string; name: string; shape: LiveShape; server: string; key: string; host: string } | null> {
      const no = (words: string, field: string) => (void fail(reply, 'invalid', words, { field }), null);
      const kind = liveAddressesFor(me.country).find((k) => k.id === b.kind);
      if (!kind) return no('Choose where this goes.', 'kind');
      const server = typeof b.server === 'string' ? b.server.trim() : '';
      const key = typeof b.key === 'string' ? b.key.trim() : '';
      const wrong = streamServerProblem(server);
      if (wrong) return no(wrong === 'empty' ? 'Paste the server address.' : 'A server address starts with rtmp:// or rtmps://.', 'server');
      if (!key || key.length > L.address.keyMaxChars || /\s/.test(key)) return no(key ? 'Copy the stream key again; it has no spaces.' : 'Paste the stream key.', 'key');
      const host = hostOf(server)!;
      if (!(await publicHost(host))) return no("We couldn't find that server. Copy the address again.", 'server');
      const name = (typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ').trim() : '').slice(0, L.address.nameMaxChars);
      if (!kind.name && !name) return no('Give this place a name.', 'name');
      return { kind: kind.id, name: name || kind.name!, shape: shapeOf(b.shape, kind.shape), server, key, host };
    }

    // The places someone can go live to: their accounts, the addresses they kept, and where earlier ones went.
    app.get('/v1/pub/outside', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const accounts = await Promise.all(
        LIVE_ACCOUNTS.map(async (a) => {
          const l = await liveTokens(ctx, me.id, a);
          const set = (await keysFor(ctx, a)) !== null;
          return { account: a, name: accountRule(a).name, shape: L.accounts[a].shape, handle: l.handle, onlyFor: a === 'facebook' ? 'page' : null, state: !set ? 'not-set-up' : l.state };
        }),
      );
      const saved = await db.query<Saved>('SELECT id, kind, name, shape, host FROM pub_outside_saved WHERE user_id = $1 ORDER BY name, id', [me.id]);
      const before = await db.query<Outside & { title: string | null; started_at: string | Date }>("SELECT o.*, s.title, s.started_at FROM pub_outside o JOIN pub_streams s ON s.id = o.stream_id WHERE o.user_id = $1 AND o.live_at IS NOT NULL AND o.ended_at IS NOT NULL ORDER BY o.created_at DESC LIMIT 60", [me.id]);
      return reply.send({
        ok: true,
        plan: planCanGoLive(me.plan),
        accounts,
        saved,
        kinds: liveAddressesFor(me.country).map((k) => k.id),
        earlier: before.map((o) => ({ ...shown(o), pubId: o.stream_id, title: o.title, startedAt: iso(o.started_at) })),
      });
    });

    app.post<{ Body: Typed }>('/v1/pub/outside/addresses', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      if (!planCanGoLive(me.plan)) return fail(reply, 'forbidden', 'YuhPub is on YuhPass Plus and above.');
      const at = await typed(req.body ?? {}, me, reply);
      if (!at) return reply;
      if ((await db.query('SELECT 1 FROM pub_outside_saved WHERE user_id = $1', [me.id])).length >= L.maxSaved) return fail(reply, 'conflict', `You can keep up to ${L.maxSaved} addresses. Remove one first.`);
      const id = `pos_${randomBytes(12).toString('base64url')}`;
      await db.query('INSERT INTO pub_outside_saved (id, user_id, kind, name, shape, host, sealed, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [id, me.id, at.kind, at.name, at.shape, at.host, await seal(ctx.vault, streamUrl(at.server, at.key)), ctx.now().toISOString()]);
      // The key is never sent back.
      return reply.send({ ok: true, saved: { id, kind: at.kind, name: at.name, shape: at.shape, host: at.host } });
    });
    app.delete<{ Params: { id: string } }>('/v1/pub/outside/addresses/:id', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const gone = await db.query('DELETE FROM pub_outside_saved WHERE id = $1 AND user_id = $2 RETURNING id', [req.params.id, me.id]);
      return gone.length ? reply.send({ ok: true }) : fail(reply, 'notFound', 'There is nothing here.');
    });

    // Goes out to the places the host ticked. Each place answers for itself: one that says no never stops the others.
    app.post<{ Params: { id: string }; Body: { accounts?: unknown; saved?: unknown; shapes?: unknown } }>('/v1/pub/:id/outside', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const s = await stream(req.params.id);
      if (!s || s.host_id !== me.id) return fail(reply, 'forbidden', 'Only the host can do this.');
      if (s.ended_at) return fail(reply, 'conflict', 'This YuhPub has ended.');
      if (s.audience !== 'public') return fail(reply, 'forbidden', 'Only a Public YuhPub can also go out elsewhere.');
      const shapes = (req.body?.shapes ?? {}) as Record<string, unknown>;
      const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : []);
      const accounts = ids(req.body?.accounts).filter((a): a is LiveAccount => (LIVE_ACCOUNTS as string[]).includes(a));
      const saved = await db.query<Saved>('SELECT id, kind, name, shape, host, sealed FROM pub_outside_saved WHERE user_id = $1 AND id = ANY($2)', [me.id, ids(req.body?.saved)]);
      if (!accounts.length && !saved.length) return fail(reply, 'invalid', 'Choose where to go live.', { field: 'accounts' });
      const wanted: Wanted[] = accounts.map((a) => ({ place: a, name: accountRule(a).name, shape: shapeOf(shapes[a], L.accounts[a].shape) }));
      for (const a of saved) {
        const url = await unseal(ctx.vault, a.sealed);
        wanted.push({ place: liveAddressKinds.some((k) => k.id === a.kind) ? a.kind : 'other', name: a.name, shape: shapeOf(shapes[a.id], a.shape), ...(url ? { url } : {}) });
      }
      const on = (await db.query('SELECT 1 FROM pub_outside WHERE stream_id = $1 AND ended_at IS NULL', [s.id])).length;
      if (on + wanted.length > L.maxPlaces) return fail(reply, 'conflict', `A YuhPub can go out to ${L.maxPlaces} places at a time.`);
      await startOutside(ctx, s, wanted);
      return reply.send({ ok: true, ...(await view(s, me)) });
    });

    /** The host sees each place; someone on screen or asked onto it sees only where it goes and their own choice. */
    async function view(s: Stream, me: Me) {
      if (s.host_id === me.id) return { places: (await db.query<Outside>('SELECT * FROM pub_outside WHERE stream_id = $1 ORDER BY created_at, name, id', [s.id])).map(shown), you: null };
      const p = (await db.query<{ on_screen: boolean; invited_at: string | null; outside_ok: boolean }>('SELECT on_screen, invited_at, outside_ok FROM pub_people WHERE stream_id = $1 AND user_id = $2 AND left_at IS NULL AND removed_at IS NULL', [s.id, me.id]))[0];
      if (s.ended_at || !p || !(p.on_screen || p.invited_at)) return { places: [], you: null };
      const names = (await db.query<{ name: string }>("SELECT DISTINCT name FROM pub_outside WHERE stream_id = $1 AND ended_at IS NULL ORDER BY name", [s.id])).map((r) => ({ name: r.name }));
      return { places: names, you: { ok: p.outside_ok } };
    }
    app.get<{ Params: { id: string } }>('/v1/pub/:id/outside', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const s = await stream(req.params.id);
      if (!s) return fail(reply, 'notFound', 'This YuhPub is not available.');
      if (s.host_id === me.id && !s.ended_at) await checkOutside(ctx, s.id);
      return reply.send({ ok: true, ...(await view(s, me)) });
    });
    app.delete<{ Params: { id: string; out: string } }>('/v1/pub/:id/outside/:out', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const s = await stream(req.params.id);
      const mine = s?.host_id === me.id ? await db.query('SELECT 1 FROM pub_outside WHERE id = $1 AND stream_id = $2', [req.params.out, s.id]) : [];
      if (!s || !mine.length) return fail(reply, 'notFound', 'There is nothing here.');
      await stopOne(ctx, req.params.out);
      return reply.send({ ok: true, ...(await view(s, me)) });
    });

    // Someone on screen, for themselves alone and for this live alone: also be seen and heard outside YuhShi, or not.
    app.post<{ Params: { id: string }; Body: { yes?: unknown } }>('/v1/pub/:id/outside/me', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const s = await stream(req.params.id);
      if (!s || s.ended_at || s.host_id === me.id) return fail(reply, 'notFound', 'This YuhPub is not available.');
      const yes = req.body?.yes === true;
      const set = await db.query('UPDATE pub_people SET outside_ok = $3 WHERE stream_id = $1 AND user_id = $2 AND left_at IS NULL AND removed_at IS NULL AND (on_screen OR invited_at IS NOT NULL) RETURNING user_id', [s.id, me.id, yes]);
      if (!set.length) return fail(reply, 'conflict', 'You are not on screen.');
      const told = await tellOutside(ctx, s.id);
      // A no that can't be told to the outside picture stops the outside picture.
      if (!yes && !told) for (const o of await db.query<{ id: string }>('SELECT id FROM pub_outside WHERE stream_id = $1 AND ended_at IS NULL', [s.id])) await stopOne(ctx, o.id);
      return reply.send({ ok: true, ...(await view(s, me)) });
    });
  };
}
