import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { giftCircles as R, isCircleReason, partsFor } from '@yuhshi/registers/gift-circles';
import { labelsForText } from '@yuhshi/scan';
import { requireUser } from '../auth';
import { circleOf, costs, endCircle, isIn, payBack, putPoints, room, takeMine, whyNotGive, type Circle } from '../gift-circles';
import { asksForGifts } from '../giving-rules';
import { readLang, sayIn } from '../market/words';
import { inLocal, localMoney } from '../rates';
import { fail, type AppContext } from '../server';
import { mutualsOf } from './calls-shared';
import { notify } from './notifications';
import { balances } from './points';
import { people } from './posts';
import { blockedWith } from './spaces';

/**
 * Gift Circles, thank-you notes and the album of thanks (registers/gift-circles.v1.json). Nobody is told who gave how
 * much, and the person a circle is for can't find it before it is given.
 */
const C = R.circle;
const DAY = 86_400_000;
const blockedIds = async (db: Db, userId: string): Promise<string[]> => [...(await blockedWith(db, userId))];
const iso = (d: string | Date) => new Date(d).toISOString();
const offPlatform = (words: string) => labelsForText(words).some((l) => l === 'contact-details' || l === 'payment-details' || l === 'sensitive-numbers');
type Moment = { moment: string; circle: boolean; reason: string | null; gift_id: string; at: string | Date; givers: string[]; receivers: string[] };

export function giftCirclesModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const me = (req: FastifyRequest, reply: FastifyReply) => requireUser(db, ctx.now(), req, reply);
    const priv = (reply: FastifyReply) => reply.header('cache-control', 'private, no-store');
    const countryOf = async (id: string) => (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [id]))[0]?.country ?? null;
    const none = (reply: FastifyReply) => fail(reply, 'notFound', 'This Gift Circle isn’t open any more.');

    async function view(c: Circle, userId: string) {
      const now = ctx.now();
      const over = c.state === 'open' && new Date(c.ends_at) <= now;
      const blocked = await blockedIds(db, userId);
      const all = await db.query<{ user_id: string; state: 'asked' | 'in' }>("SELECT user_id, state FROM gift_circle_people WHERE circle_id = $1 AND state <> 'no' AND user_id <> ALL($2) ORDER BY coalesce(in_at, at), user_id", [c.id, blocked]);
      const who = await people(db, [c.starter_id, c.receiver_id, ...all.map((p) => p.user_id)], now);
      const country = await countryOf(userId);
      const m = await localMoney(db, now, country);
      const r = await room(db, c, userId);
      const cost = costs(c, country);
      const b = await balances(db, userId);
      const starter = c.starter_id === userId;
      return {
        id: c.id, gift: c.gift_id, reason: c.reason, state: over ? ('ended' as const) : c.state, endsAt: iso(c.ends_at), doneAt: c.done_at ? iso(c.done_at) : null,
        receiver: blocked.includes(c.receiver_id) ? null : (who.get(c.receiver_id) ?? null), starter: blocked.includes(c.starter_id) ? null : (who.get(c.starter_id) ?? null), yours: starter,
        joined: all.find((p) => p.user_id === userId)?.state === 'in',
        people: all.filter((p) => p.state === 'in').map((p) => who.get(p.user_id)).filter(Boolean),
        // Only whoever began it sees who was asked and hasn't answered.
        ...(starter ? { asked: all.filter((p) => p.state === 'asked').map((p) => who.get(p.user_id)).filter(Boolean), mayAsk: Math.max(0, C.peopleMax - all.length) } : {}),
        progress: r.progress, parts: c.parts, mine: r.mine, currency: m.currency, balance: b.spending + b.cashable,
        choices: over ? [] : r.choices.map((n) => { const x = cost.of(n); return { ...x, amountMinor: x.amountMinor === null ? null : inLocal(x.amountMinor, m) }; }),
      };
    }
    const mineOf = async (id: string, userId: string): Promise<Circle | null> => {
      const c = isId(id, 'giftSend') ? await circleOf(db, id) : null;
      return c && (await isIn(db, c.id, userId)) ? c : null;
    };

    app.get('/v1/gift-circles', async (req, reply) => {
      const userId = await me(req, reply);
      if (!userId) return reply;
      const rows = await db.query<Circle & { member: 'asked' | 'in' }>(
        `SELECT c.*, p.state AS member FROM gift_circles c JOIN gift_circle_people p ON p.circle_id = c.id
          WHERE p.user_id = $1 AND p.state <> 'no' AND (c.state = 'open' OR (p.state = 'in' AND c.done_at > $2)) ORDER BY (c.state = 'open') DESC, coalesce(c.done_at, c.ends_at) DESC LIMIT 60`,
        [userId, new Date(ctx.now().getTime() - 90 * DAY).toISOString()]);
      const blocked = await blockedIds(db, userId);
      const who = await people(db, [...new Set(rows.flatMap((c) => [c.starter_id, c.receiver_id]))], ctx.now());
      const seen = (id: string) => (blocked.includes(id) ? null : (who.get(id) ?? null));
      return priv(reply).send({
        ok: true, open: ctx.givingOpen(await countryOf(userId), 'buy'),
        circles: await Promise.all(rows.map(async (c) => ({ id: c.id, gift: c.gift_id, reason: c.reason, state: c.state === 'open' && new Date(c.ends_at) <= ctx.now() ? 'ended' : c.state, receiver: seen(c.receiver_id), starter: seen(c.starter_id), yours: c.starter_id === userId, joined: c.member === 'in', endsAt: iso(c.ends_at), progress: (await room(db, c, userId)).progress }))),
      });
    });
    // Whom one can give to, and whom one can ask to join.
    app.get('/v1/gift-circles/people', async (req, reply) => {
      const userId = await me(req, reply);
      if (!userId) return reply;
      const blocked = await blockedIds(db, userId);
      const keeps = (await db.query<{ id: string; country: string | null }>('SELECT u.id, u.country FROM keep_up k JOIN users u ON u.id = k.creator_id JOIN giving_settings g ON g.user_id = u.id AND g.receiving WHERE k.user_id = $1 AND u.age_checked_at IS NOT NULL AND u.frozen_at IS NULL AND u.id <> ALL($2)', [userId, blocked])).filter((u) => ctx.givingOpen(u.country, 'receive')).map((u) => u.id);
      const friends = await mutualsOf(db, userId);
      const who = await people(db, [...new Set([...keeps, ...friends])], ctx.now());
      const list = (ids: string[]) => ids.map((id) => who.get(id)).filter((p) => p !== undefined).sort((a, b) => (a.displayName ?? a.username ?? '').localeCompare(b.displayName ?? b.username ?? ''));
      return priv(reply).send({ ok: true, receivers: list(keeps), friends: list(friends) });
    });

    const ask = async (c: Circle, starter: string, ids: unknown): Promise<string | null> => {
      const wanted = Array.isArray(ids) ? [...new Set(ids.filter((x): x is string => typeof x === 'string'))] : [];
      if (!wanted.length) return 'Choose who to ask.';
      const friends = await mutualsOf(db, starter);
      if (wanted.includes(c.receiver_id) || wanted.some((id) => !friends.includes(id))) return 'You can ask people who keep up with you too, and never the person it is for.';
      const had = Number((await db.query<{ n: number | string }>("SELECT count(*) AS n FROM gift_circle_people WHERE circle_id = $1 AND state <> 'no'", [c.id]))[0]!.n);
      if (had + wanted.length > C.peopleMax) return `A Gift Circle has room for ${C.peopleMax} people.`;
      const now = ctx.now();
      for (const id of wanted) {
        // Asked once: someone who said no isn't asked again, and nobody is told.
        const isNew = (await db.query("INSERT INTO gift_circle_people (circle_id, user_id, state, at) VALUES ($1, $2, 'asked', $3) ON CONFLICT DO NOTHING RETURNING user_id", [c.id, id, now.toISOString()])).length > 0;
        if (isNew) await notify(db, { userId: id, kind: 'circle-ask', subject: c.id, actorId: starter, now, link: { circleId: c.id } });
      }
      return null;
    };
    app.post<{ Body: { gift?: unknown; to?: unknown; reason?: unknown; parts?: unknown; days?: unknown; ask?: unknown } }>('/v1/gift-circles', async (req, reply) => {
      const userId = await me(req, reply);
      if (!userId) return reply;
      const b = req.body ?? {};
      const gift = String(b.gift ?? '');
      const to = String(b.to ?? '');
      if (!partsFor(gift).includes(Number(b.parts))) return fail(reply, 'invalid', 'Choose a gift and how many parts it has.', { field: 'gift' });
      if (!isCircleReason(b.reason)) return fail(reply, 'invalid', 'Choose what it is for.', { field: 'reason' });
      if (!C.days.includes(Number(b.days))) return fail(reply, 'invalid', 'Choose how long it stays open.', { field: 'days' });
      if (!(await db.query('SELECT 1 FROM keep_up WHERE user_id = $1 AND creator_id = $2', [userId, to])).length) return fail(reply, 'invalid', 'Choose someone you keep up with.', { field: 'to' });
      const no = await whyNotGive(ctx, db, userId, to);
      if (no) return fail(reply, 'forbidden', no, { field: 'to' });
      if (Number((await db.query<{ n: number | string }>("SELECT count(*) AS n FROM gift_circles WHERE starter_id = $1 AND state = 'open'", [userId]))[0]!.n) >= C.openPerPerson) return fail(reply, 'conflict', `You have ${C.openPerPerson} Gift Circles open. Wait until one is given or ended.`);
      const now = ctx.now();
      const c: Circle = { id: newId('giftSend', now.getTime()), starter_id: userId, receiver_id: to, gift_id: gift, reason: b.reason, parts: Number(b.parts), state: 'open', at: now, ends_at: new Date(now.getTime() + Number(b.days) * DAY), done_at: null };
      // Nobody can be asked: nothing is made.
      const friends = await mutualsOf(db, userId);
      if (!Array.isArray(b.ask) || !b.ask.some((x) => friends.includes(x as string) && x !== to)) return fail(reply, 'invalid', 'Choose who to ask.', { field: 'ask' });
      await db.transaction(async (tx) => {
        await tx.query("INSERT INTO gift_circles (id, starter_id, receiver_id, gift_id, reason, parts, state, at, ends_at) VALUES ($1, $2, $3, $4, $5, $6, 'open', $7, $8)", [c.id, userId, to, gift, c.reason, c.parts, now.toISOString(), iso(c.ends_at)]);
        await tx.query("INSERT INTO gift_circle_people (circle_id, user_id, state, at, in_at) VALUES ($1, $2, 'in', $3, $3)", [c.id, userId, now.toISOString()]);
      });
      const bad = await ask(c, userId, b.ask);
      if (bad) {
        await db.query('DELETE FROM gift_circles WHERE id = $1', [c.id]);
        return fail(reply, 'invalid', bad, { field: 'ask' });
      }
      return priv(reply).send({ ok: true, circle: await view(c, userId) });
    });
    app.get<{ Params: { id: string } }>('/v1/gift-circles/:id', async (req, reply) => {
      const userId = await me(req, reply);
      if (!userId) return reply;
      const c = await mineOf(req.params.id, userId);
      return c ? priv(reply).send({ ok: true, circle: await view(c, userId) }) : none(reply);
    });
    const after = async (id: string, userId: string, reply: FastifyReply) => priv(reply).send({ ok: true, circle: await view((await circleOf(db, id))!, userId) });
    app.post<{ Params: { id: string }; Body: { ids?: unknown } }>('/v1/gift-circles/:id/ask', async (req, reply) => {
      const userId = await me(req, reply);
      if (!userId) return reply;
      const c = await mineOf(req.params.id, userId);
      if (c?.state !== 'open' || c.starter_id !== userId || new Date(c.ends_at) <= ctx.now()) return none(reply);
      const bad = await ask(c, userId, req.body?.ids);
      return bad ? fail(reply, 'invalid', bad, { field: 'ids' }) : after(c.id, userId, reply);
    });
    app.post<{ Params: { id: string }; Body: { parts?: unknown; confirm?: unknown } }>('/v1/gift-circles/:id/put', async (req, reply) => {
      const userId = await me(req, reply);
      if (!userId) return reply;
      const c = await mineOf(req.params.id, userId);
      if (!c) return none(reply);
      const r = await putPoints(ctx, c.id, userId, Number(req.body?.parts), req.body?.confirm === true);
      if (!r.ok) return fail(reply, r.code, r.words, r.field ? { field: r.field } : {});
      if ('needsConfirm' in r) return reply.send({ ok: true, needsConfirm: true, points: r.points });
      await payBack(ctx);
      return after(c.id, userId, reply);
    });
    /** back: what I put in comes back. leave: I'm not in it. end: whoever began it ends it for everyone. */
    app.post<{ Params: { id: string }; Body: { did?: unknown } }>('/v1/gift-circles/:id', async (req, reply) => {
      const userId = await me(req, reply);
      if (!userId) return reply;
      const c = await mineOf(req.params.id, userId);
      if (c?.state !== 'open') return none(reply);
      const did = req.body?.did;
      if (did === 'end') return c.starter_id === userId && (await endCircle(ctx, c.id, userId)) ? after(c.id, userId, reply) : none(reply);
      if (did === 'back') return (await takeMine(ctx, c.id, userId)) ? after(c.id, userId, reply) : none(reply);
      if (did === 'leave' && c.starter_id !== userId) {
        await takeMine(ctx, c.id, userId);
        await db.query("UPDATE gift_circle_people SET state = 'no' WHERE circle_id = $1 AND user_id = $2", [c.id, userId]);
        return reply.send({ ok: true });
      }
      return fail(reply, 'invalid', 'Choose what to do.', { field: 'did' });
    });

    // ---- Thank-you notes and the album of thanks ----

    /** Gifts that reached someone, or that someone gave: one line for each sending, and one for each circle. */
    const moments = (where: string, args: unknown[]) => db.query<Moment>(
      `SELECT coalesce(g.circle_id, g.send_id) AS moment, bool_or(g.circle_id IS NOT NULL) AS circle, max(c.reason) AS reason, max(g.gift_id) AS gift_id, max(g.created_at) AS at, array_agg(DISTINCT g.giver_id) AS givers, array_agg(DISTINCT g.recipient_id) AS receivers
         FROM gifts_given g LEFT JOIN gift_circles c ON c.id = g.circle_id WHERE g.status = 'given' AND ${where}`, args);
    app.get<{ Querystring: { side?: string; before?: string } }>('/v1/gift-album', async (req, reply) => {
      const userId = await me(req, reply);
      if (!userId) return reply;
      const blocked = await blockedIds(db, userId);
      const before = typeof req.query.before === 'string' && !Number.isNaN(Date.parse(req.query.before)) ? iso(req.query.before) : '9999-01-01T00:00:00.000Z';
      const n = R.album.page;
      if (req.query.side === 'thanks') {
        const rows = await db.query<{ id: string; writer_id: string; words: string; at: string | Date; gift_id: string }>(
          `SELECT t.id, t.writer_id, t.words, t.at, (SELECT max(g.gift_id) FROM gifts_given g WHERE coalesce(g.circle_id, g.send_id) = t.moment) AS gift_id FROM gift_thanks t
            WHERE t.at < $2 AND t.writer_id <> ALL($3) AND EXISTS (SELECT 1 FROM gifts_given g WHERE coalesce(g.circle_id, g.send_id) = t.moment AND g.giver_id = $1 AND g.recipient_id = t.writer_id AND g.status = 'given')
              AND NOT EXISTS (SELECT 1 FROM gift_album_out o WHERE o.user_id = $1 AND o.moment = t.id) ORDER BY t.at DESC, t.id DESC LIMIT $4`, [userId, before, blocked, n + 1]);
        const who = await people(db, [...new Set(rows.map((r) => r.writer_id))], ctx.now());
        return priv(reply).send({ ok: true, more: rows.length > n, thanks: rows.slice(0, n).map((r) => ({ id: r.id, from: who.get(r.writer_id) ?? null, words: r.words, gift: r.gift_id, at: iso(r.at) })) });
      }
      const rows = await moments(
        `g.recipient_id = $1 AND NOT EXISTS (SELECT 1 FROM gift_album_out o WHERE o.user_id = $1 AND o.moment = coalesce(g.circle_id, g.send_id)) AND g.giver_id <> ALL($3)
          GROUP BY 1 HAVING max(g.created_at) < $2 ORDER BY max(g.created_at) DESC, 1 DESC LIMIT $4`, [userId, before, blocked, n + 1]);
      const who = await people(db, [...new Set(rows.flatMap((r) => r.givers))], ctx.now());
      const notes = new Map((await db.query<{ moment: string; words: string }>('SELECT moment, words FROM gift_thanks WHERE writer_id = $1 AND moment = ANY($2)', [userId, rows.map((r) => r.moment)])).map((t) => [t.moment, t.words]));
      return priv(reply).send({
        ok: true, more: rows.length > n,
        gifts: rows.slice(0, n).map((r) => ({ id: r.moment, gift: r.gift_id, circle: r.circle, reason: r.reason, at: iso(r.at), from: r.givers.map((id) => who.get(id)).filter(Boolean), thanked: notes.get(r.moment) ?? null })),
      });
    });
    app.post<{ Params: { id: string }; Body: { words?: unknown } }>('/v1/gift-album/:id/thanks', async (req, reply) => {
      const userId = await me(req, reply);
      if (!userId) return reply;
      const words = typeof req.body?.words === 'string' ? req.body.words.trim() : '';
      const m = (await moments('g.recipient_id = $1 AND coalesce(g.circle_id, g.send_id) = $2 GROUP BY 1', [userId, req.params.id]))[0];
      if (!m) return fail(reply, 'notFound', 'This gift isn’t in your album.');
      if (!words || [...words].length > R.thanks.wordsMax) return fail(reply, 'invalid', `Write up to ${R.thanks.wordsMax} characters.`, { field: 'words' });
      if (offPlatform(words)) return fail(reply, 'invalid', 'For your safety, leave out phone numbers, other apps and payment details.', { field: 'words' });
      if (asksForGifts(words)) return fail(reply, 'invalid', 'A thank-you never asks for another gift. Change those words.', { field: 'words' });
      const now = ctx.now();
      const id = newId('giftReview', now.getTime());
      if (!(await db.query('INSERT INTO gift_thanks (id, moment, writer_id, words, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING id', [id, m.moment, userId, words, now.toISOString()])).length) return fail(reply, 'conflict', 'You already said thank you for this one.');
      for (const g of m.givers) await notify(db, { userId: g, kind: 'gift-thanks', subject: id, actorId: userId, now });
      return reply.send({ ok: true, words });
    });
    app.delete<{ Params: { id: string } }>('/v1/gift-album/:id/thanks', async (req, reply) => {
      const userId = await me(req, reply);
      if (!userId) return reply;
      const gone = await db.query('DELETE FROM gift_thanks WHERE writer_id = $1 AND moment = $2 RETURNING id', [userId, req.params.id]);
      return gone.length ? reply.send({ ok: true }) : fail(reply, 'notFound', 'There is nothing to delete.');
    });
    // Taken out of the album, or put back at once (Undo). The gift itself stays theirs.
    app.post<{ Params: { id: string }; Body: { out?: unknown } }>('/v1/gift-album/:id/out', async (req, reply) => {
      const userId = await me(req, reply);
      if (!userId) return reply;
      const id = req.params.id.slice(0, 40);
      if (req.body?.out === false) await db.query('DELETE FROM gift_album_out WHERE user_id = $1 AND moment = $2', [userId, id]);
      else await db.query('INSERT INTO gift_album_out (user_id, moment) VALUES ($1, $2) ON CONFLICT DO NOTHING', [userId, id]);
      return reply.send({ ok: true });
    });
    app.post<{ Body: { to?: unknown } }>('/v1/gift-album/translate', async (req, reply) => {
      const userId = await me(req, reply);
      if (!userId) return reply;
      const to = readLang(req.body?.to);
      if (!to) return fail(reply, 'invalid', 'Choose a language.', { field: 'to' });
      const rows = await db.query<{ id: string; writer_id: string; words: string }>(
        `SELECT t.id, t.writer_id, t.words FROM gift_thanks t WHERE t.writer_id <> ALL($2) AND EXISTS (SELECT 1 FROM gifts_given g WHERE coalesce(g.circle_id, g.send_id) = t.moment AND g.giver_id = $1 AND g.recipient_id = t.writer_id AND g.status = 'given') ORDER BY t.at DESC LIMIT 40`,
        [userId, await blockedIds(db, userId)]);
      return reply.send({ ok: true, said: await sayIn(ctx, userId, to, rows.map((r) => ({ id: r.id, kind: 'messages' as const, owner: r.writer_id, texts: { words: r.words } }))) });
    });
  };
}
