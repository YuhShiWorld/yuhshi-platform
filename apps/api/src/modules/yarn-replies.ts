import type { FastifyInstance } from 'fastify';
import { isId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { chat as C, cleanAsk, quickReactions, type Ask, type YarnReplyWho } from '@yuhshi/registers/chat';
import { video } from '@yuhshi/registers/video';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { mutualsOf } from './calls-shared';
import { maySee, offPlatformWords, people, postFor } from './posts';
import { activeLimit, blockedEitherWay } from './safety';

/**
 * Replies, reactions and answers to YuhYarns (owner approved, 2026-12-23; registers/chat.v1.json yarnReplies, asks):
 * private to the creator, in YuhChat. The creator chooses for each YuhYarn who can reply, and can put one Ask sticker
 * on it. The creator sees who sent something, never who watched; nobody else sees any of it.
 */
const YARN_HOURS = (video.formats.find((f) => f.id === 'yarns') as unknown as { story: { lifetimeHours: number } }).story.lifetimeHours;
type Yarn = NonNullable<Awaited<ReturnType<typeof postFor>>>;

/** A YuhYarn still opens for this person: they may see it, and it is within its 24 hours or pinned by its creator. */
export async function yarnOpen(db: Db, viewerId: string, id: string, now: Date): Promise<boolean> {
  const v = await postFor(db, id);
  if (!v || v.format !== 'yarns' || v.status !== 'posted' || !(await maySee(db, viewerId, v))) return false;
  if (v.posted_at && now.getTime() - new Date(v.posted_at).getTime() <= YARN_HOURS * 3_600_000) return true;
  return (await db.query('SELECT 1 FROM yarn_collection_items i JOIN yarn_collections c ON c.id = i.collection_id WHERE i.video_id = $1 AND c.deleted_at IS NULL LIMIT 1', [id])).length > 0;
}

async function settingOf(db: Db, id: string): Promise<{ who: YarnReplyWho; chosen: string[] }> {
  return (await db.query<{ who: YarnReplyWho; chosen: string[] }>('SELECT who, chosen FROM yarn_reply_settings WHERE video_id = $1', [id]))[0] ?? { who: C.yarnReplies.default as YarnReplyWho, chosen: [] };
}

/** Whether this person can reply, react and answer, and what the bar says when they can't. Never says they were left out. */
export async function replyState(db: Db, viewerId: string, v: Pick<Yarn, 'id' | 'owner_id'>): Promise<{ can: boolean; why: 'own' | 'not-both' | 'off' | null }> {
  if (v.owner_id === viewerId) return { can: false, why: 'own' };
  if (await blockedEitherWay(db, viewerId, v.owner_id)) return { can: false, why: 'off' };
  const mutual = await db.query('SELECT 1 FROM keep_up x JOIN keep_up y ON y.user_id = x.creator_id AND y.creator_id = x.user_id WHERE x.user_id = $1 AND x.creator_id = $2', [viewerId, v.owner_id]);
  if (!mutual.length) return { can: false, why: 'not-both' };
  const s = await settingOf(db, v.id);
  return s.who === 'keepups' || (s.who === 'chosen' && s.chosen.includes(viewerId)) ? { can: true, why: null } : { can: false, why: 'off' };
}

export async function askOf(db: Db, id: string): Promise<Ask | null> {
  const r = (await db.query<Ask>('SELECT kind, question, options FROM yarn_asks WHERE video_id = $1', [id]))[0];
  return r ? { kind: r.kind, question: r.question, options: r.options ?? [] } : null;
}

/**
 * What the creator chose on the post screen (in the post's own transaction): who can reply, and one Ask sticker. A
 * choice that can't be used (nobody left who keeps up both ways, a sticker with contact details) falls back to the
 * safest one rather than losing the YuhYarn: nobody, and no sticker.
 */
export async function repliesFromPost(tx: Db, id: string, userId: string, payload: Record<string, unknown>, at: Date): Promise<void> {
  const r = (payload.replies && typeof payload.replies === 'object' ? payload.replies : null) as { who?: unknown; chosen?: unknown } | null;
  if (r && (C.yarnReplies.who as string[]).includes(String(r.who)) && r.who !== C.yarnReplies.default) {
    let who = r.who as YarnReplyWho;
    let chosen: string[] = [];
    if (who === 'chosen') {
      const both = new Set(await mutualsOf(tx, userId));
      chosen = Array.isArray(r.chosen) ? [...new Set(r.chosen.filter((x): x is string => typeof x === 'string' && both.has(x)))].slice(0, C.yarnReplies.chosenMax) : [];
      if (!chosen.length) who = 'nobody';
    }
    await tx.query('INSERT INTO yarn_reply_settings (video_id, who, chosen) VALUES ($1, $2, $3) ON CONFLICT (video_id) DO UPDATE SET who = $2, chosen = $3', [id, who, chosen]);
  }
  if (!payload.ask) return;
  const c = cleanAsk(payload.ask);
  if (!c.ok || offPlatformWords([c.ask.question, ...c.ask.options].join('\n'))) return;
  await tx.query('INSERT INTO yarn_asks (video_id, kind, question, options, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (video_id) DO UPDATE SET kind = $2, question = $3, options = $4, at = $5', [id, c.ask.kind, c.ask.question, JSON.stringify(c.ask.options), at.toISOString()]);
}

export function yarnRepliesModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const ownYarn = async (userId: string, id: string) => {
      const v = isId(id, 'video') ? await postFor(ctx.db, id) : null;
      return v && v.owner_id === userId && v.format === 'yarns' && v.status !== 'deleted' ? v : null;
    };

    // For the YuhYarns in the player: whether you can reply, the Ask sticker and your own answer, the quick reactions.
    app.get<{ Querystring: { ids?: string } }>('/v1/yarns/replies', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const ids = [...new Set(String(req.query.ids ?? '').split(','))].filter((x) => isId(x, 'video')).slice(0, 100);
      const out: Record<string, unknown> = {};
      for (const id of ids) {
        const v = await postFor(ctx.db, id);
        if (!v || v.format !== 'yarns' || !(await maySee(ctx.db, me, v))) continue;
        const state = await replyState(ctx.db, me, v);
        const ask = await askOf(ctx.db, id);
        const own = v.owner_id === me;
        const country = (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [v.owner_id]))[0]?.country ?? null;
        const answer = ask?.kind === 'poll' && !own ? (await ctx.db.query<{ choice: string }>('SELECT choice FROM yarn_poll_answers WHERE video_id = $1 AND user_id = $2', [id, me]))[0]?.choice ?? null : null;
        out[id] = { ...state, ...(ask ? { ask: { ...ask, answer } } : {}), quick: quickReactions(country), ...(own ? { setting: await settingOf(ctx.db, id) } : {}) };
      }
      return reply.send({ ok: true, replies: out });
    });

    // The creator's choice for one YuhYarn: Keep ups, Chosen people or Nobody.
    app.put<{ Params: { id: string }; Body: { who?: unknown; chosen?: unknown } }>('/v1/yarns/:id/replies', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const v = await ownYarn(me, req.params.id);
      if (!v) return fail(reply, 'notFound', 'This YuhYarn isn’t available.');
      const who = req.body?.who as YarnReplyWho;
      if (!(C.yarnReplies.who as string[]).includes(who)) return fail(reply, 'invalid', 'Choose who can reply.', { field: 'who' });
      let chosen: string[] = [];
      if (who === 'chosen') {
        const both = new Set(await mutualsOf(ctx.db, me));
        chosen = Array.isArray(req.body?.chosen) ? [...new Set(req.body.chosen.filter((x): x is string => typeof x === 'string' && both.has(x)))].slice(0, C.yarnReplies.chosenMax) : [];
        if (!chosen.length) return fail(reply, 'invalid', 'Choose at least one person who keeps up with you, and you with them.', { field: 'chosen' });
      }
      await ctx.db.query('INSERT INTO yarn_reply_settings (video_id, who, chosen) VALUES ($1, $2, $3) ON CONFLICT (video_id) DO UPDATE SET who = $2, chosen = $3', [v.id, who, chosen]);
      return reply.send({ ok: true, setting: { who, chosen } });
    });

    // One Ask sticker: a question, a poll or "Teach me a word". Changing or taking it off clears its poll answers.
    app.put<{ Params: { id: string }; Body: { ask?: unknown } }>('/v1/yarns/:id/ask', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const v = await ownYarn(me, req.params.id);
      if (!v) return fail(reply, 'notFound', 'This YuhYarn isn’t available.');
      if (req.body?.ask === null) {
        await ctx.db.transaction(async (tx) => {
          await tx.query('DELETE FROM yarn_poll_answers WHERE video_id = $1', [v.id]);
          await tx.query('DELETE FROM yarn_asks WHERE video_id = $1', [v.id]);
        });
        return reply.send({ ok: true, ask: null });
      }
      if (await activeLimit(ctx.db, me, ctx.now(), 'messages')) return fail(reply, 'forbidden', 'You can’t do this now. Safety in Settings shows why and how to appeal.');
      const c = cleanAsk(req.body?.ask);
      if (!c.ok) {
        const words = { kind: 'Choose a question, a poll or Teach me a word.', question: `Write your question in up to ${C.asks.questionMaxChars} characters.`, options: `Give ${C.asks.optionsMin} to ${C.asks.optionsMax} different answers, up to ${C.asks.optionMaxChars} characters each.` } as const;
        return fail(reply, 'invalid', words[c.reason], { field: c.reason });
      }
      if (offPlatformWords([c.ask.question, ...c.ask.options].join('\n'))) return fail(reply, 'invalid', 'Ask stickers can’t share phone numbers, addresses, other apps or payment details.', { field: 'question' });
      await ctx.db.transaction(async (tx) => {
        await tx.query('DELETE FROM yarn_poll_answers WHERE video_id = $1', [v.id]);
        await tx.query('INSERT INTO yarn_asks (video_id, kind, question, options, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (video_id) DO UPDATE SET kind = $2, question = $3, options = $4, at = $5', [v.id, c.ask.kind, c.ask.question, JSON.stringify(c.ask.options), ctx.now().toISOString()]);
      });
      return reply.send({ ok: true, ask: c.ask });
    });

    // Answering a poll: one choice, changeable; null takes it back. Only the creator sees it.
    app.post<{ Params: { id: string }; Body: { choice?: unknown } }>('/v1/yarns/:id/poll', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const v = isId(req.params.id, 'video') ? await postFor(ctx.db, req.params.id) : null;
      if (!v || !(await yarnOpen(ctx.db, me, v.id, ctx.now()))) return fail(reply, 'notFound', 'This YuhYarn isn’t available any more.');
      const s = await replyState(ctx.db, me, v);
      if (!s.can) return fail(reply, 'forbidden', s.why === 'not-both' ? 'Answers are for people who keep up with each other.' : 'Replies are off for this YuhYarn.');
      const ask = await askOf(ctx.db, v.id);
      if (ask?.kind !== 'poll') return fail(reply, 'notFound', 'This question isn’t there any more.');
      if (req.body?.choice === null) {
        await ctx.db.query('DELETE FROM yarn_poll_answers WHERE video_id = $1 AND user_id = $2', [v.id, me]);
        return reply.send({ ok: true, answer: null });
      }
      const choice = String(req.body?.choice ?? '');
      if (!ask.options.includes(choice)) return fail(reply, 'invalid', 'Choose one of the answers.', { field: 'choice' });
      await ctx.db.query('INSERT INTO yarn_poll_answers (video_id, user_id, choice, at) VALUES ($1, $2, $3, $4) ON CONFLICT (video_id, user_id) DO UPDATE SET choice = $3, at = $4', [v.id, me, choice, ctx.now().toISOString()]);
      return reply.send({ ok: true, answer: choice });
    });

    // "Replies and reactions": the creator alone sees who sent a YuhLike, a reaction, a reply or an answer to this one.
    app.get<{ Params: { id: string } }>('/v1/yarns/:id/got', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const v = await ownYarn(me, req.params.id);
      if (!v) return fail(reply, 'notFound', 'This YuhYarn isn’t available.');
      const free = `NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $2 AND b.blocked_id = x.u) OR (b.blocker_id = x.u AND b.blocked_id = $2))`;
      const likes = await ctx.db.query<{ u: string; kind: string }>(`SELECT x.* FROM (SELECT user_id AS u, kind FROM video_reactions WHERE video_id = $1) x WHERE x.u <> $2 AND ${free}`, [v.id, me]);
      const sent = await ctx.db.query<{ u: string; reaction_kind: string | null; reaction_id: string | null; asked: string | null; words: string; at: string | Date }>(
        `SELECT x.* FROM (SELECT sender_id AS u, reaction_kind, reaction_id, asked, words, at FROM chat_messages WHERE about_kind = 'yarn' AND about_id = $1 AND removed_at IS NULL AND NOT ($2 = ANY(hidden_for))) x WHERE x.u <> $2 AND ${free} ORDER BY x.at`,
        [v.id, me],
      );
      const polls = await ctx.db.query<{ u: string; choice: string }>(`SELECT x.* FROM (SELECT user_id AS u, choice, at FROM yarn_poll_answers WHERE video_id = $1) x WHERE ${free} ORDER BY x.at`, [v.id, me]);
      const ids = [...new Set([...sent.map((r) => r.u), ...polls.map((r) => r.u), ...likes.map((r) => r.u)])];
      const who = await people(ctx.db, ids, ctx.now());
      return reply.send({
        ok: true,
        ask: await askOf(ctx.db, v.id),
        people: ids.filter((id) => who.has(id)).map((id) => {
          const mine = sent.filter((r) => r.u === id);
          const last = mine.filter((r) => r.reaction_id).pop();
          return {
            person: who.get(id),
            liked: likes.find((l) => l.u === id)?.kind ?? null,
            reaction: last ? { kind: last.reaction_kind, id: last.reaction_id } : null,
            replied: mine.some((r) => !r.reaction_id && !r.asked),
            answer: polls.find((r) => r.u === id)?.choice ?? mine.filter((r) => r.asked).pop()?.words ?? null,
            chat: mine.length > 0,
          };
        }),
      });
    });
  };
}
