import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { exchanges } from '@yuhshi/registers';
import { chat as C, momentOf, quickReactions, signOf } from '@yuhshi/registers/chat';
import { canDeleteForEveryone, canEditWords, editSecondsLeft, edits as EDITS, showsEdited } from '@yuhshi/registers/edits';
import { isPaused, type KeepUpSetting } from '@yuhshi/registers/keepup';
import { media } from '@yuhshi/registers/media';
import { LANGUAGES, words as phrases } from '@yuhshi/i18n';
import { sizeFor } from '@yuhshi/scan';
import { requireUser } from '../auth';
import { awayFor } from '../kindly';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { intake, videoType } from '../video';
import { storeAudioFile } from './audio-files';
import { signChoices, stopDoing } from './chat-signs';
import { profileModes as MODES } from '@yuhshi/registers/profile-modes';
import { writing } from '../profile-mode';
import { talkTo } from './calls-shared';
import { attach, attachable, attachmentsFor, dropCommentMedia } from './comment-media';
import { pausedForReview, sendVideo } from './exchanges';
import { notify } from './notifications';
import { sizeKey, uploadPicture, widths } from './photos';
import { maySee, offPlatformWords, people, postFor } from './posts';
import { improvedFor, mineChoices, translationHidden } from './rating';
import { checkSound, matchWords } from './rights';
import { activeLimit, blockedEitherWay } from './safety';
import { askOf, replyState, yarnOpen } from './yarn-replies';

/**
 * YuhChat (registers/chat.v1.json; open build list B14; build session M1): private messages, only between people who
 * keep up with each other. Words live in the chat and never enter the permanent event log. Every message has the ID the
 * phone gave it, so one sent again after a dropped connection is never doubled. Staff read a message only once it is
 * reported, and every look is logged.
 */
const VIDEO = exchanges.video;
const AUDIO = media.kinds.audioFile;
const DAY = 86_400_000;
const iso = (d: string | Date) => new Date(d).toISOString();

interface Message {
  id: string; chat_id: string; sender_id: string; words: string; attachment_kind: string | null; attachment_id: string | null;
  reaction_kind: 'sticker' | 'flag' | null; reaction_id: string | null; reply_to: string | null;
  about_kind: string | null; about_id: string | null; about_at: number | null; asked: string | null; lang: string | null; ready: string | null;
  at: string | Date; received_at: string | Date | null; seen_at: string | Date | null; read_shared: boolean; edited_at: string | Date | null; edits: number; removed_at: string | Date | null; hidden_for: string[];
}

/** Whether two people can write to each other now: they keep up with each other, or a first message was answered; never across a block (profile-mode.ts). */
export async function canChat(db: Db, a: string, b: string): Promise<boolean> {
  return (await writing(db, a, b)) === 'yes';
}

/** Why this person can't write to the other one now; null when they can. */
export async function whyNotWrite(db: Db, me: string, other: string, now: Date): Promise<string | null> {
  const u = (await db.query<{ age_checked_at: string | null; real_name: string | null; display_name: string | null }>('SELECT age_checked_at, real_name, display_name FROM users WHERE id = $1', [me]))[0];
  if (!u?.real_name || !u.display_name) return 'Add your real name and the name people will see. Your real name stays private.';
  if (!u.age_checked_at) return 'Finish the age check to meet and message people. It takes a minute.';
  const limit = await activeLimit(db, me, now, 'messages');
  if (limit) return `You can't do this ${limit.until ? `until ${limit.until.slice(0, 10)}` : 'now'}. Safety in Settings shows why and how to appeal.`;
  const how = await writing(db, me, other);
  return how === 'waiting' ? 'Your message is with them. You can write more once they answer.' : how === 'no' ? NOT_BOTH : null;
}
/** What a message says to a reader: a ready answer in the reader's own language, anything else as it was written. */
export const saidTo = (m: { words: string; ready: string | null }, lang: string | null): string => (m.ready && lang && LANGUAGES.some((l) => l.code === lang) ? phrases(lang).t(`chat.ready.${m.ready}` as never) : m.words);

const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
export async function chatOf(db: Db, a: string, b: string): Promise<string | null> {
  return (await db.query<{ id: string }>('SELECT id FROM chats WHERE a_id = $1 AND b_id = $2', pair(a, b)))[0]?.id ?? null;
}
async function openChatRow(db: Db, a: string, b: string, now: Date): Promise<string> {
  const [x, y] = pair(a, b);
  await db.query('INSERT INTO chats (id, a_id, b_id, created_at, last_at) VALUES ($1, $2, $3, $4, $4) ON CONFLICT (a_id, b_id) DO NOTHING', [newId('chat', now.getTime()), x, y, now.toISOString()]);
  return (await chatOf(db, a, b))!;
}

/** The other person reported this message, or its writer: it stays as evidence and can't be removed for everyone. */
async function reported(db: Db, m: Message, other: string): Promise<boolean> {
  return (await db.query("SELECT 1 FROM reports WHERE (subject_kind = 'message' AND subject_id = $1) OR (reporter_id = $2 AND target_id = $3) LIMIT 1", [m.id, other, m.sender_id])).length > 0;
}

/** A person who turned someone's Keep up to Nothing, or paused it, gets the message but no notice (rule 41). */
async function quietFrom(db: Db, userId: string, from: string, now: Date): Promise<boolean> {
  const s = (await db.query<{ setting: KeepUpSetting }>("SELECT setting FROM keep_up_settings WHERE user_id = $1 AND target_kind = 'person' AND target_id = $2", [userId, from]))[0]?.setting;
  return !!s && (s.level === 'nothing' || isPaused(s, now));
}

/** One notice for each person: a newer one takes the place of an unread one, so nothing piles up. */
async function tell(db: Db, o: { to: string; from: string; kind: 'chat' | 'yarn-reaction'; chatId: string; now: Date }) {
  if (await quietFrom(db, o.to, o.from, o.now)) return;
  await db.query('DELETE FROM notifications WHERE user_id = $1 AND kind = $2 AND subject = $3 AND read_at IS NULL', [o.to, o.kind, o.chatId]);
  await notify(db, { userId: o.to, kind: o.kind, subject: o.chatId, actorId: o.from, link: { chatWith: o.from }, now: o.now });
}

const GONE = 'This YuhChat isn’t available.';
const NOT_BOTH = 'You can write to people who keep up with you.';
const LINK = /https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|app|me|link|co|info)\b/i;

export function chatModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
    app.addContentTypeParser(['application/octet-stream', 'video/mp4', 'video/webm'], { parseAs: 'buffer', bodyLimit: VIDEO.maxBytes + 1024 }, (_req, body, done) => done(null, body));

    /** The signed-in person and the other one, who must exist and not be across a block. */
    const both = async (req: FastifyRequest, reply: FastifyReply): Promise<{ me: string; other: string } | null> => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return null;
      const other = (req.params as { userId?: string }).userId ?? '';
      const there = isId(other, 'user') && other !== me && (await ctx.db.query('SELECT 1 FROM users WHERE id = $1', [other])).length > 0;
      if (!there || (await blockedEitherWay(ctx.db, me, other))) {
        fail(reply, 'notFound', GONE);
        return null;
      }
      return { me, other };
    };
    /** Writing: names and the age check done, no limit on the account, and both keep up with each other. */
    const writer = async (req: FastifyRequest, reply: FastifyReply) => {
      const p = await both(req, reply);
      if (!p) return null;
      const why = await whyNotWrite(ctx.db, p.me, p.other, ctx.now());
      if (!why) return { ...p, how: await writing(ctx.db, p.me, p.other) };
      fail(reply, 'forbidden', why);
      return null;
    };
    const messageFor = async (me: string, id: string) => {
      const m = isId(id, 'message') ? (await ctx.db.query<Message & { a_id: string; b_id: string }>('SELECT m.*, c.a_id, c.b_id FROM chat_messages m JOIN chats c ON c.id = m.chat_id WHERE m.id = $1 AND (c.a_id = $2 OR c.b_id = $2)', [id, me]))[0] : undefined;
      if (!m || m.hidden_for.includes(me)) return null;
      const other = m.a_id === me ? m.b_id : m.a_id;
      return (await blockedEitherWay(ctx.db, me, other)) ? null : { m, other };
    };

    // The people you can chat with: you keep up with each other, and nobody blocked anybody.
    app.get('/v1/chat/people', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const away = await awayFor(ctx.db, userId);
      const ids = (await talkTo(ctx.db, userId)).filter((id) => !away.has(id));
      const who = await people(ctx.db, ids, ctx.now());
      return reply.send({ ok: true, people: ids.map((id) => who.get(id)).filter(Boolean) });
    });

    // Your chats, the newest first: who, the last thing said, and a dot when it is new (never a number).
    app.get<{ Querystring: { lang?: string } }>('/v1/chat/list', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const rows = await ctx.db.query<Message & { other: string; fresh: boolean }>(
        `SELECT DISTINCT ON (m.chat_id) m.*, CASE WHEN c.a_id = $1 THEN c.b_id ELSE c.a_id END AS other,
                EXISTS (SELECT 1 FROM chat_messages n WHERE n.chat_id = c.id AND n.sender_id <> $1 AND n.seen_at IS NULL AND n.removed_at IS NULL AND NOT ($1 = ANY(n.hidden_for))) AS fresh
           FROM chats c JOIN chat_messages m ON m.chat_id = c.id AND NOT ($1 = ANY(m.hidden_for))
          WHERE (c.a_id = $1 OR c.b_id = $1)
            AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = c.a_id AND b.blocked_id = c.b_id) OR (b.blocker_id = c.b_id AND b.blocked_id = c.a_id))
            AND NOT EXISTS (SELECT 1 FROM hidden_items h WHERE h.user_id = $1 AND h.subject_kind = 'message' AND h.subject_id = m.id)
          ORDER BY m.chat_id, m.at DESC, m.id DESC`,
        [me],
      );
      const who = await people(ctx.db, rows.map((r) => r.other), ctx.now());
      const choices = await signChoices(ctx.db, [me, ...rows.map((r) => r.other)]);
      const asks = new Set((await ctx.db.query<{ from_id: string }>('SELECT from_id FROM first_messages WHERE to_id = $1 AND answered_at IS NULL AND no_at IS NULL', [me])).map((r) => r.from_id));
      const away = await awayFor(ctx.db, me);
      const fine = new Set((await ctx.db.query<{ from_id: string }>('SELECT from_id FROM chat_kind_fine WHERE user_id = $1', [me])).map((r) => r.from_id));
      const chats = rows
        // Someone they don't want to be reminded of stands last, without a mark.
        .sort((a, b) => Number(away.has(a.other)) - Number(away.has(b.other)) || iso(b.at).localeCompare(iso(a.at)))
        .slice(0, 300)
        .map((r) => ({
          person: who.get(r.other) ?? null,
          ...(asks.has(r.other) ? { first: true } : {}),
          ...(fine.has(r.other) ? { fine: true } : {}),
          unread: r.fresh && !away.has(r.other),
          last: {
            id: r.id, mine: r.sender_id === me, at: iso(r.at), removed: !!r.removed_at, words: r.removed_at ? '' : saidTo(r, req.query.lang ?? null).slice(0, 200),
            what: r.removed_at ? 'removed' : r.reaction_id ? 'reaction' : r.words ? 'words' : (r.attachment_kind ?? 'words'),
            ...(r.sender_id === me && !r.removed_at ? { sign: signOf(r, choices.get(me)!.read && choices.get(r.other)!.read) } : {}),
          },
        }));
      return reply.send({ ok: true, chats, unread: chats.some((c) => c.unread) });
    });

    // One chat, a page at a time, oldest first within the page.
    app.get<{ Params: { userId: string }; Querystring: { before?: string; lang?: string } }>('/v1/chat/with/:userId', async (req, reply) => {
      const p = await both(req, reply);
      if (!p) return reply;
      const { me, other } = p;
      const now = ctx.now();
      const person = (await people(ctx.db, [other], now)).get(other) ?? null;
      const how = await writing(ctx.db, me, other);
      const can = how === 'yes';
      const id = await chatOf(ctx.db, me, other);
      // Someone you neither chat with nor keep up with both ways is not opened here.
      if (!id && !can && how !== 'first') return fail(reply, 'forbidden', NOT_BOTH);
      const lang = typeof req.query.lang === 'string' && /^[a-z]{2,3}/.test(req.query.lang) ? req.query.lang.split('-')[0]! : null;
      const before = isId(req.query.before ?? '', 'message') ? (await ctx.db.query<{ at: string | Date; id: string }>('SELECT at, id FROM chat_messages WHERE id = $1 AND chat_id = $2', [req.query.before, id]))[0] : undefined;
      const rows = id
        ? await ctx.db.query<Message>(
            `SELECT * FROM chat_messages m WHERE chat_id = $1 AND NOT ($2 = ANY(hidden_for)) AND ($3::timestamptz IS NULL OR (at, id) < ($3::timestamptz, $4))
               AND NOT EXISTS (SELECT 1 FROM hidden_items h WHERE h.user_id = $2 AND h.subject_kind = 'message' AND h.subject_id = m.id)
             ORDER BY at DESC, id DESC LIMIT $5`,
            [id, me, before ? iso(before.at) : null, before?.id ?? '', C.pageSize + 1],
          )
        : [];
      const more = rows.length > C.pageSize;
      const page = rows.slice(0, C.pageSize).reverse();
      const T = ctx.providers.translate;
      if (T && lang) {
        for (const m of page.filter((r) => r.lang === null && r.words && !r.ready && !r.removed_at && r.sender_id === other)) {
          m.lang = (await T.detect(m.words).catch(() => null)) ?? 'und';
          await ctx.db.query('UPDATE chat_messages SET lang = $2 WHERE id = $1', [m.id, m.lang]);
        }
      }
      const theirs = (await mineChoices(ctx.db, [other])).get(other);
      // While a first message waits, its writer is never told that it was read.
      const shares = how !== 'waiting' && how !== 'answer' && [...(await signChoices(ctx.db, [me, other])).values()].every((s) => s.read);
      const attached = await attachmentsFor(ctx.db, me, page.filter((m) => !m.removed_at));
      const quotedIds = page.map((m) => m.reply_to).filter((x): x is string => !!x);
      const quoted = new Map((quotedIds.length ? await ctx.db.query<Message>('SELECT * FROM chat_messages WHERE id = ANY($1) AND chat_id = $2', [quotedIds, id]) : []).map((m) => [m.id, m]));
      const yarns = new Map<string, boolean>();
      for (const a of new Set(page.filter((m) => m.about_kind === 'yarn').map((m) => m.about_id!))) yarns.set(a, await yarnOpen(ctx.db, me, a, now));
      return reply.send({
        ok: true,
        person,
        canWrite: can || how === 'answer',
        how,
        translates: Boolean(T) && lang !== null,
        more,
        messages: page.map((m) => {
          const mine = m.sender_id === me;
          const base = { id: m.id, mine, at: iso(m.at) };
          if (m.removed_at) return { ...base, removed: true, words: '' };
          const q = m.reply_to ? quoted.get(m.reply_to) : undefined;
          return {
            ...base,
            words: saidTo(m, lang),
            // When Read isn't shared, an edited message of mine always says so: "Edited" never tells what the sign leaves out.
            edited: mine && !shares ? !!m.edited_at : showsEdited({ editedAt: m.edited_at ? iso(m.edited_at) : null, firstSeenAt: m.seen_at ? iso(m.seen_at) : null }),
            ...(mine ? { sign: signOf(m, shares) } : m.seen_at ? {} : { fresh: true }),
            ...(attached.has(m.id) ? { attachment: attached.get(m.id) } : {}),
            ...(m.reaction_id ? { reaction: { kind: m.reaction_kind, id: m.reaction_id } } : {}),
            ...(q ? { replyTo: { id: q.id, mine: q.sender_id === me, words: q.removed_at || q.hidden_for.includes(me) ? '' : saidTo(q, lang).slice(0, 160), removed: !!q.removed_at || q.hidden_for.includes(me), what: q.reaction_id ? 'reaction' : (q.attachment_kind ?? 'words') } } : {}),
            ...(m.about_id ? { about: { kind: m.about_kind, id: m.about_id, at: m.about_at, ...(m.about_kind === 'yarn' ? { open: yarns.get(m.about_id) === true } : {}) } } : {}),
            ...(m.asked ? { asked: m.asked } : {}),
            ...(!mine && T && lang && m.lang && m.lang !== 'und' && m.lang !== lang && theirs?.translate !== false ? { lang: m.lang } : {}),
            ...(mine ? { editSeconds: m.words && !m.reaction_id && m.edits < EDITS.words.maxEdits ? editSecondsLeft(iso(m.at), now) : 0, editsLeft: Math.max(0, EDITS.words.maxEdits - m.edits), canRemove: canDeleteForEveryone('yuhchat', iso(m.at), now) } : {}),
          };
        }),
      });
    });

    // Kind Words: my "fine between us" for them, theirs for me (so this phone doesn't ask), and a Warning a person at YuhShi gave.
    app.get<{ Params: { userId: string } }>('/v1/chat/with/:userId/kind', async (req, reply) => {
      const p = await both(req, reply);
      if (!p) return reply;
      const fine = (await ctx.db.query<{ user_id: string }>('SELECT user_id FROM chat_kind_fine WHERE (user_id = $1 AND from_id = $2) OR (user_id = $2 AND from_id = $1)', [p.me, p.other])).map((r) => r.user_id);
      const warned = (await ctx.db.query<{ until: string | Date }>("SELECT until FROM decisions WHERE target_id = $1 AND outcome = 'warning' AND reversed_at IS NULL AND until > $2 ORDER BY until DESC LIMIT 1", [p.me, ctx.now().toISOString()]))[0];
      return reply.send({ ok: true, fine: fine.includes(p.me), theirs: fine.includes(p.other), warned: warned ? iso(warned.until) : null });
    });
    // Only the person who gets the words can say they are fine; it can be taken back at any time and nobody is told.
    app.post<{ Params: { userId: string }; Body: { fine?: unknown } }>('/v1/chat/with/:userId/kind', async (req, reply) => {
      const p = await both(req, reply);
      if (!p) return reply;
      if (req.body?.fine === true) await ctx.db.query('INSERT INTO chat_kind_fine (user_id, from_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [p.me, p.other, ctx.now().toISOString()]);
      else await ctx.db.query('DELETE FROM chat_kind_fine WHERE user_id = $1 AND from_id = $2', [p.me, p.other]);
      return reply.send({ ok: true });
    });

    // Read up to now: the dot goes, and so do the notices about this person's messages. The writer sees Read only when both share it (signs).
    app.post<{ Params: { userId: string } }>('/v1/chat/with/:userId/read', async (req, reply) => {
      const p = await both(req, reply);
      if (!p) return reply;
      const id = await chatOf(ctx.db, p.me, p.other);
      const now = ctx.now().toISOString();
      if (id) {
        await ctx.db.query('UPDATE chat_messages SET seen_at = $3, received_at = COALESCE(received_at, $3), read_shared = $4 WHERE chat_id = $1 AND sender_id = $2 AND seen_at IS NULL', [id, p.other, now, (await signChoices(ctx.db, [p.me])).get(p.me)!.read]);
        await ctx.db.query("UPDATE notifications SET read_at = $3 WHERE user_id = $1 AND subject = $2 AND kind IN ('chat', 'yarn-reaction') AND read_at IS NULL", [p.me, id, now]);
      }
      return reply.send({ ok: true });
    });

    // No thank you to a first message: it goes from the list, and the one who wrote is never told.
    app.post<{ Params: { userId: string } }>('/v1/chat/with/:userId/no', async (req, reply) => {
      const p = await both(req, reply);
      if (!p) return reply;
      const id = await chatOf(ctx.db, p.me, p.other);
      if ((await ctx.db.query('UPDATE first_messages SET no_at = $3 WHERE from_id = $2 AND to_id = $1 AND answered_at IS NULL RETURNING to_id', [p.me, p.other, ctx.now().toISOString()])).length && id) {
        await ctx.db.query('UPDATE chat_messages SET hidden_for = array_append(hidden_for, $2) WHERE chat_id = $1 AND NOT ($2 = ANY(hidden_for))', [id, p.me]);
        await ctx.db.query("DELETE FROM notifications WHERE user_id = $1 AND subject = $2 AND kind = 'chat'", [p.me, id]);
      }
      return reply.send({ ok: true });
    });

    /**
     * Send: words, one attachment, or a quick reaction to a YuhYarn; about a YuhYarn (with its moment), a video or
     * another thing; answering a message; or answering an Ask sticker. The same ID sent again is the same message.
     */
    app.post<{ Params: { userId: string }; Body: Record<string, unknown> }>('/v1/chat/with/:userId/messages', async (req, reply) => {
      const p = await writer(req, reply);
      if (!p) return reply;
      const b = req.body ?? {};
      const id = typeof b.id === 'string' && isId(b.id, 'message') ? b.id : null;
      if (!id) return fail(reply, 'invalid', 'This message has no valid ID.');
      const now = ctx.now();
      const was = (await ctx.db.query<{ sender_id: string; at: string | Date }>('SELECT sender_id, at FROM chat_messages WHERE id = $1', [id]))[0];
      if (was) return was.sender_id === p.me ? reply.send({ ok: true, id, at: iso(was.at), again: true }) : fail(reply, 'conflict', 'This message is already sent.');
      const lately = (await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM chat_messages WHERE sender_id = $1 AND at > $2', [p.me, new Date(now.getTime() - 60_000).toISOString()]))[0]!.n;
      if (lately >= C.message.perMinute) return fail(reply, 'rateLimited', 'You are sending very quickly. Wait a moment, then send again.', { retryAfter: 60 });

      const words = typeof b.words === 'string' ? b.words.trim() : '';
      if ([...words].length > C.message.maxChars) return fail(reply, 'invalid', `Keep it under ${C.message.maxChars} characters.`, { field: 'words' });
      if (offPlatformWords(words)) return fail(reply, 'invalid', 'YuhChat can’t share phone numbers, addresses, other apps or payment details. To see each other, use YuhGo.', { field: 'words' });

      // A first message to someone who keeps up with you: words only, one, and a few people a day.
      if (p.how === 'first') {
        if (b.attachment || b.reaction || b.replyTo || !words || LINK.test(words)) return fail(reply, 'invalid', 'A first message is words only, without links or files.', { field: 'words' });
        if ([...words].length > MODES.firstMessage.maxChars) return fail(reply, 'invalid', `Keep it under ${MODES.firstMessage.maxChars} characters.`, { field: 'words' });
        const day = (await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM first_messages WHERE from_id = $1 AND at > $2', [p.me, new Date(now.getTime() - DAY).toISOString()]))[0]!.n;
        if (day >= MODES.firstMessage.perDay) return fail(reply, 'rateLimited', 'That is a lot of first messages for one day. Write to more people tomorrow.', { retryAfter: 3600 });
      }

      // What it is about. A YuhYarn's replies, reactions and answers follow what its creator chose.
      const about = (b.about && typeof b.about === 'object' ? b.about : null) as { kind?: unknown; id?: unknown; at?: unknown; answer?: unknown } | null;
      let aboutKind: string | null = null;
      let aboutId: string | null = null;
      let aboutAt: number | null = null;
      let asked: string | null = null;
      if (about) {
        aboutKind = typeof about.kind === 'string' && /^[a-z][a-z-]{1,23}$/.test(about.kind) ? about.kind : null;
        aboutId = typeof about.id === 'string' && /^[a-z]{2,4}_[0-9A-HJKMNP-TV-Z]{26}$/.test(about.id) ? about.id : null;
        if (!aboutKind || !aboutId) return fail(reply, 'invalid', 'This message is not linked to anything.');
        if (aboutKind === 'yarn') {
          const v = await postFor(ctx.db, aboutId);
          if (!v || v.format !== 'yarns' || v.owner_id !== p.other) return fail(reply, 'notFound', 'This YuhYarn isn’t available any more.');
          if (!(await yarnOpen(ctx.db, p.me, v.id, now))) return fail(reply, 'notFound', 'This YuhYarn isn’t available any more.');
          if (!(await replyState(ctx.db, p.me, v)).can) return fail(reply, 'forbidden', 'Replies are off for this YuhYarn.');
          aboutAt = momentOf(about.at, v.card ? null : Number(v.seconds ?? 0));
          if (about.answer === true) {
            const ask = await askOf(ctx.db, v.id);
            if (!ask || ask.kind === 'poll') return fail(reply, 'notFound', 'This question isn’t there any more.');
            if ([...words].length > C.asks.answerMaxChars) return fail(reply, 'invalid', `Keep it under ${C.asks.answerMaxChars} characters.`, { field: 'words' });
            asked = ask.question;
            aboutAt = null;
          }
        } else if (aboutKind === 'video') {
          const v = await postFor(ctx.db, aboutId);
          if (!v || !(await maySee(ctx.db, p.me, v))) return fail(reply, 'notFound', 'This video isn’t available.');
          aboutAt = momentOf(about.at, Number(v.seconds ?? 0));
        } else aboutAt = momentOf(about.at, null);
      }
      // A quick reaction: only the eight offered on this YuhYarn.
      const r = (b.reaction && typeof b.reaction === 'object' ? b.reaction : null) as { kind?: unknown; id?: unknown } | null;
      if (r) {
        const country = (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [p.other]))[0]?.country;
        if (aboutKind !== 'yarn' || !quickReactions(country).some((q) => q.kind === r.kind && q.id === r.id)) return fail(reply, 'invalid', 'Choose a reaction from the list.');
      }
      const replyTo = typeof b.replyTo === 'string' && isId(b.replyTo, 'message') ? b.replyTo : null;

      const out = await ctx.db.transaction(async (tx) => {
        const chatId = await openChatRow(tx, p.me, p.other, now);
        const attachment = r ? null : await attachable(tx, p.me, chatId, b.attachment);
        if (attachment && 'problem' in attachment) return { problem: attachment.problem };
        if (!words && !attachment && !r) return { problem: 'Write something first.' };
        if (replyTo && !(await tx.query('SELECT 1 FROM chat_messages WHERE id = $1 AND chat_id = $2 AND removed_at IS NULL', [replyTo, chatId])).length) return { problem: 'That message isn’t there any more.' };
        await tx.query(
          `INSERT INTO chat_messages (id, chat_id, sender_id, words, attachment_kind, attachment_id, reaction_kind, reaction_id, reply_to, about_kind, about_id, about_at, asked, at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [id, chatId, p.me, r ? '' : words, attachment?.kind ?? null, attachment?.id ?? null, r?.kind ?? null, r?.id ?? null, replyTo, aboutKind, aboutId, aboutAt, asked, now.toISOString()],
        );
        if (attachment) await attach(tx, attachment, id);
        if (p.how === 'first') await tx.query('INSERT INTO first_messages (from_id, to_id, at) VALUES ($1, $2, $3) ON CONFLICT (from_id, to_id) DO UPDATE SET at = $3, answered_at = NULL, no_at = NULL', [p.me, p.other, now.toISOString()]);
        if (p.how === 'answer') await tx.query('UPDATE first_messages SET answered_at = $3 WHERE from_id = $2 AND to_id = $1 AND answered_at IS NULL', [p.me, p.other, now.toISOString()]);
        await tx.query('UPDATE chats SET last_at = $2 WHERE id = $1', [chatId, now.toISOString()]);
        await tell(tx, { to: p.other, from: p.me, kind: r ? 'yarn-reaction' : 'chat', chatId, now });
        return { chatId };
      });
      if ('problem' in out) return fail(reply, 'invalid', out.problem!);
      stopDoing(p.me, p.other);
      return reply.status(201).send({ ok: true, id, at: now.toISOString() });
    });

    // Editing: 15 minutes, 5 times; "Edited" only when the other person had already read it (registers/edits.v1.json).
    app.post<{ Params: { id: string }; Body: { words?: unknown; editedAt?: unknown } }>('/v1/chat/messages/:id/edit', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const found = await messageFor(me, req.params.id);
      if (!found || found.m.sender_id !== me || found.m.removed_at || found.m.reaction_id) return fail(reply, 'notFound', 'This message isn’t available.');
      const { m } = found;
      const words = typeof req.body?.words === 'string' ? req.body.words.trim() : '';
      if (!words) return fail(reply, 'invalid', 'Write something first, or remove the message.', { field: 'words' });
      if ([...words].length > C.message.maxChars) return fail(reply, 'invalid', `Keep it under ${C.message.maxChars} characters.`, { field: 'words' });
      if (offPlatformWords(words)) return fail(reply, 'invalid', 'YuhChat can’t share phone numbers, addresses, other apps or payment details. To see each other, use YuhGo.', { field: 'words' });
      const now = ctx.now();
      const editedAt = typeof req.body?.editedAt === 'string' && !Number.isNaN(Date.parse(req.body.editedAt)) && Date.parse(req.body.editedAt) <= now.getTime() ? req.body.editedAt : now.toISOString();
      const can = canEditWords({ sentAt: iso(m.at), editedAt, receivedAt: now, edits: m.edits });
      if (!can.ok) return fail(reply, 'forbidden', can.reason === 'limit' ? `A message can be edited ${EDITS.words.maxEdits} times.` : `A message can be edited for ${EDITS.words.editMinutes} minutes. You can still remove it.`);
      if (words === m.words) return reply.send({ ok: true, edited: false });
      await ctx.db.transaction(async (tx) => {
        await tx.query('INSERT INTO chat_versions (message_id, words, saved_at) VALUES ($1, $2, $3)', [m.id, m.words, now.toISOString()]);
        await tx.query('UPDATE chat_messages SET words = $2, edited_at = $3, edits = edits + 1, lang = NULL, ready = NULL WHERE id = $1', [m.id, words, now.toISOString()]);
      });
      return reply.send({ ok: true, edited: true });
    });

    // Removing: for me any time; for everyone within 24 hours, leaving "Message removed". Reported messages stay.
    app.post<{ Params: { id: string }; Body: { for?: unknown } }>('/v1/chat/messages/:id/remove', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const found = await messageFor(me, req.params.id);
      if (!found) return fail(reply, 'notFound', 'This message isn’t available.');
      const { m, other } = found;
      const now = ctx.now();
      if (req.body?.for !== 'everyone') {
        await ctx.db.query('UPDATE chat_messages SET hidden_for = array_append(hidden_for, $2) WHERE id = $1', [m.id, me]);
        return reply.send({ ok: true });
      }
      if (m.sender_id !== me) return fail(reply, 'forbidden', 'You can remove your own messages for everyone. This one you can remove for you.');
      if (m.removed_at) return reply.send({ ok: true });
      if (!canDeleteForEveryone('yuhchat', iso(m.at), now)) return fail(reply, 'forbidden', `Messages can be removed for everyone for ${EDITS.deleting.forEveryoneHours} hours. You can still remove it for you.`);
      if (await reported(ctx.db, m, other)) return fail(reply, 'forbidden', 'This message can’t be removed for everyone. You can still remove it for you.');
      await ctx.db.transaction(async (tx) => {
        if (m.words) await tx.query('INSERT INTO chat_versions (message_id, words, saved_at) VALUES ($1, $2, $3)', [m.id, m.words, now.toISOString()]);
        await tx.query('DELETE FROM chat_translations WHERE message_id = $1', [m.id]);
        await tx.query("UPDATE chat_messages SET removed_at = $2, words = '', attachment_kind = NULL, attachment_id = NULL, reaction_kind = NULL, reaction_id = NULL, about_kind = NULL, about_id = NULL, about_at = NULL, asked = NULL, ready = NULL WHERE id = $1", [m.id, now.toISOString()]);
      });
      await dropCommentMedia(ctx, { commentId: m.id });
      return reply.send({ ok: true });
    });

    // The message in the reader's language (rule 40, "Translated from … · See original"), kept until its words change.
    app.post<{ Params: { id: string }; Body: { to?: unknown } }>('/v1/chat/messages/:id/translate', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const T = ctx.providers.translate;
      if (!T) return fail(reply, 'unavailable', 'Translation isn’t available yet.');
      const to = typeof req.body?.to === 'string' && /^[a-z]{2,3}$/.test(req.body.to) ? req.body.to : null;
      if (!to) return fail(reply, 'invalid', 'Choose a language.', { field: 'to' });
      const found = await messageFor(me, req.params.id);
      if (!found || found.m.removed_at || !found.m.words) return fail(reply, 'notFound', 'This message isn’t available.');
      const { m } = found;
      if (await translationHidden(ctx.db, 'messages', m.id, to)) return reply.send({ ok: true, hidden: true, lang: to, from: m.lang });
      const mine = (await mineChoices(ctx.db, [m.sender_id])).get(m.sender_id) ?? { translate: true, keep: [] };
      if (!mine.translate) return reply.send({ ok: true, keepsWords: true, from: m.lang });
      const kept = (await ctx.db.query<{ words: string; source: string }>('SELECT words, source FROM chat_translations WHERE message_id = $1 AND lang = $2', [m.id, to]))[0];
      if (kept && kept.source === m.words) return reply.send({ ok: true, words: kept.words, lang: to, from: m.lang, ...((await improvedFor(ctx.db, me, m.id, to, 'messages')) ? { improved: true } : {}) });
      let words: string;
      try {
        words = await T.translate(m.words, m.lang && m.lang !== 'und' ? m.lang : null, to, mine.keep);
      } catch {
        return fail(reply, 'unavailable', 'Translation isn’t available right now. Try again soon.');
      }
      await ctx.db.query('INSERT INTO chat_translations (message_id, lang, words, source, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (message_id, lang) DO UPDATE SET words = $3, source = $4, at = $5, improved_at = NULL, looked_at = NULL', [m.id, to, words, m.words, ctx.now().toISOString()]);
      return reply.send({ ok: true, words, lang: to, from: m.lang });
    });

    /*
     * Photos, videos and sound files for a message: sent first, checked exactly like YuhComment media, then named when
     * the message goes. They are kept in the same tables with the chat's own ID in the place of the video's.
     */
    const mediaChat = async (req: FastifyRequest, reply: FastifyReply) => {
      const p = await writer(req, reply);
      return p ? { ...p, chatId: await openChatRow(ctx.db, p.me, p.other, ctx.now()) } : null;
    };
    app.post<{ Params: { userId: string }; Body: { data?: unknown } }>('/v1/chat/with/:userId/media/photos', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const p = await mediaChat(req, reply);
      return p ? uploadPicture(ctx, scanner, reply, p.me, 'comment', req.body?.data, null, p.chatId) : reply;
    });
    app.post<{ Params: { userId: string }; Body: Buffer }>('/v1/chat/with/:userId/media/audio', { bodyLimit: AUDIO.pickedMaxBytes + 1024 }, async (req, reply) => {
      const p = await mediaChat(req, reply);
      if (!p) return reply;
      if (await pausedForReview(ctx.db, p.me)) return fail(reply, 'forbidden', 'Adding sound is paused while a person reviews your account.');
      const r = await storeAudioFile(ctx, req.body, p.me, { videoId: p.chatId, key: (id) => `comment-media/${p.chatId}/${id}` });
      return r.ok ? reply.status(201).send({ ok: true, id: r.id, seconds: r.seconds }) : fail(reply, 'invalid', r.message, { field: 'data' });
    });
    app.post<{ Params: { userId: string }; Body: Buffer }>('/v1/chat/with/:userId/media/video', { bodyLimit: VIDEO.maxBytes + 1024 }, async (req, reply) => {
      const p = await mediaChat(req, reply);
      if (!p) return reply;
      if (await pausedForReview(ctx.db, p.me)) return fail(reply, 'forbidden', 'Adding pictures and videos is paused while a person reviews your account.');
      if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(reply, 'invalid', 'Record or choose a video first.', { field: 'data' });
      const raw = new Uint8Array(req.body);
      const type = videoType(raw);
      const unreadable = "This video couldn't be read. Record it again in the app, or choose an MP4 or WebM video.";
      if (!type || !VIDEO.types.includes(type)) return fail(reply, 'invalid', unreadable, { field: 'data' });
      const seen = await intake(raw, type);
      if (!seen.ok) {
        const words = {
          unreadable,
          'too-long': `This video is too long. Keep it under ${Math.round(VIDEO.maxSeconds / 60)} minutes; you can trim it in the app.`,
          'too-small': `This video is too small. Choose one at least ${VIDEO.minSidePx} pixels on its shorter side.`,
          'too-large': `This video is too large. The app makes it at most ${VIDEO.maxSidePx} pixels; try again from the app.`,
        } as const;
        return fail(reply, 'invalid', words[seen.reason], { field: 'data' });
      }
      const now = ctx.now();
      const id = newId('media', now.getTime());
      const matched = matchWords(await checkSound(ctx.db, now, id, p.me, seen.print), 'video');
      if (matched) return fail(reply, 'invalid', matched, { field: 'data' });
      const key = `comment-media/${p.chatId}/${id}`;
      await ctx.files.put(key, seen.clean, type);
      await ctx.db.query(
        `INSERT INTO media_items (id, exchange_id, video_id, owner_id, participants, storage_key, bytes, stored_at, content_type, kind, status, seconds, width, height, loudness)
         VALUES ($1, NULL, $2, $3, '{}', $4, $5, $6, $7, 'video', 'checking', $8, $9, $10, $11)`,
        [id, p.chatId, p.me, key, seen.clean.length, now.toISOString(), type, seen.info.seconds, seen.info.width, seen.info.height, seen.loudness ? JSON.stringify(seen.loudness) : null],
      );
      return reply.status(202).send({ ok: true, id, status: 'checking', seconds: Math.round(seen.info.seconds) });
    });

    const missing = (reply: FastifyReply) => fail(reply, 'notFound', 'There is nothing here.');
    /** Its sender while it is checked or shown; the other person once shown and sent, unless they removed it for them. */
    const mayOpen = async (me: string, chatId: string, m: { owner: string; status: string; messageId: string | null }) => {
      if (m.owner === me) return m.status === 'shown' || m.status === 'checking';
      if (m.status !== 'shown' || !m.messageId) return false;
      return (await ctx.db.query('SELECT 1 FROM chat_messages WHERE id = $1 AND chat_id = $2 AND removed_at IS NULL AND NOT ($3 = ANY(hidden_for))', [m.messageId, chatId, me])).length > 0;
    };
    app.get<{ Params: { userId: string; mediaId: string }; Querystring: { w?: string } }>('/v1/chat/with/:userId/media/photos/:mediaId', async (req, reply) => {
      const p = await both(req, reply);
      if (!p) return reply;
      const chatId = await chatOf(ctx.db, p.me, p.other);
      const row = (await ctx.db.query<{ user_id: string; status: string; file_key: string | null; sizes: string | null; comment_id: string | null }>("SELECT user_id, status, file_key, sizes, comment_id FROM profile_photos WHERE id = $1 AND video_id = $2 AND kind = 'comment'", [req.params.mediaId, chatId]))[0];
      if (!chatId || !row?.file_key || !(await mayOpen(p.me, chatId, { owner: row.user_id, status: row.status, messageId: row.comment_id }))) return missing(reply);
      const wanted = Number(req.query.w);
      const file = await ctx.files.get(sizeKey(row.file_key, sizeFor(widths(row), Number.isFinite(wanted) && wanted > 0 ? wanted : undefined)));
      if (!file) return missing(reply);
      return reply.header('content-type', file.contentType).header('cache-control', 'private, no-store').header('x-robots-tag', 'noindex, noimageindex').send(Buffer.from(file.bytes));
    });
    for (const kind of ['audio', 'video'] as const) {
      app.get<{ Params: { userId: string; mediaId: string } }>(`/v1/chat/with/:userId/media/${kind}/:mediaId`, async (req, reply) => {
        const p = await both(req, reply);
        if (!p) return reply;
        const chatId = await chatOf(ctx.db, p.me, p.other);
        const m = (await ctx.db.query<{ owner_id: string; status: string; storage_key: string; comment_id: string | null }>('SELECT owner_id, status, storage_key, comment_id FROM media_items WHERE id = $1 AND video_id = $2 AND kind = $3 AND deleted_at IS NULL', [req.params.mediaId, chatId, kind]))[0];
        if (!chatId || !m || !(await mayOpen(p.me, chatId, { owner: m.owner_id, status: m.status, messageId: m.comment_id }))) return missing(reply);
        const file = await ctx.files.get(m.storage_key);
        if (!file) return missing(reply);
        if (kind === 'video') return sendVideo(req, reply, file);
        return reply.header('content-type', file.contentType).header('cache-control', 'private, no-store').send(Buffer.from(file.bytes));
      });
    }

    // Safety staff: a reported message with a few on each side, and its earlier words. Never any other message.
    app.get<{ Params: { id: string } }>('/internal/v1/chat/reported/:id', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const m = isId(req.params.id, 'message') && (await ctx.db.query("SELECT 1 FROM reports WHERE subject_kind = 'message' AND subject_id = $1", [req.params.id])).length
        ? (await ctx.db.query<Message>('SELECT * FROM chat_messages WHERE id = $1', [req.params.id]))[0]
        : undefined;
      if (!m) return fail(reply, 'notFound', 'There is no reported message here.');
      const n = C.reported.contextMessages;
      const before = await ctx.db.query<Message>('SELECT * FROM chat_messages WHERE chat_id = $1 AND (at, id) < ($2::timestamptz, $3) ORDER BY at DESC, id DESC LIMIT $4', [m.chat_id, iso(m.at), m.id, n]);
      const after = await ctx.db.query<Message>('SELECT * FROM chat_messages WHERE chat_id = $1 AND (at, id) > ($2::timestamptz, $3) ORDER BY at, id LIMIT $4', [m.chat_id, iso(m.at), m.id, n]);
      const versions = await ctx.db.query<{ words: string; saved_at: string | Date }>('SELECT words, saved_at FROM chat_versions WHERE message_id = $1 ORDER BY saved_at', [m.id]);
      await ctx.db.query('INSERT INTO chat_staff_looks (message_id, staff_id, at) VALUES ($1, $2, $3)', [m.id, staffId, ctx.now().toISOString()]);
      const view = (x: Message) => ({ id: x.id, senderId: x.sender_id, at: iso(x.at), words: x.words, removed: !!x.removed_at, attachment: x.attachment_kind, reported: x.id === m.id });
      return reply.send({ ok: true, messages: [...before.reverse(), m, ...after].map(view), earlier: versions.map((v) => ({ words: v.words, at: iso(v.saved_at) })) });
    });
  };
}

/**
 * Ready answers whose few seconds to undo are over (NOTICE 120): each becomes an ordinary message. When the two can't
 * write to each other any more, nothing goes and the notice is new again, so nobody believes they have answered.
 */
export async function sendAnswers(ctx: AppContext): Promise<{ sent: number }> {
  const now = ctx.now();
  let sent = 0;
  for (const { id } of await ctx.db.query<{ id: string }>('SELECT id FROM ready_answers WHERE goes_at <= $1 ORDER BY goes_at LIMIT 200', [now.toISOString()])) {
    await ctx.db.transaction(async (tx) => {
      const a = (await tx.query<{ user_id: string; other_id: string; ready: string; lang: string; reads: string[] }>('DELETE FROM ready_answers WHERE id = $1 RETURNING *', [id]))[0];
      if (!a) return;
      if (await whyNotWrite(tx, a.user_id, a.other_id, now)) return void (await tx.query('UPDATE notifications SET read_at = NULL WHERE user_id = $1 AND id = ANY($2)', [a.user_id, a.reads]));
      const chatId = await openChatRow(tx, a.user_id, a.other_id, now);
      await tx.query('INSERT INTO chat_messages (id, chat_id, sender_id, words, ready, at) VALUES ($1, $2, $3, $4, $5, $6)', [id, chatId, a.user_id, saidTo({ words: '', ready: a.ready }, a.lang), a.ready, now.toISOString()]);
      await tx.query('UPDATE chats SET last_at = $2 WHERE id = $1', [chatId, now.toISOString()]);
      await tell(tx, { to: a.other_id, from: a.user_id, kind: 'chat', chatId, now });
      sent += 1;
    });
  }
  return { sent };
}

/** Earlier words of edited and removed messages go after 30 days, unless the message is in an open report. */
export async function sweepChatVersions(ctx: AppContext): Promise<{ removed: number }> {
  const before = new Date(ctx.now().getTime() - EDITS.versions.keepDays * DAY).toISOString();
  const rows = await ctx.db.query(
    `DELETE FROM chat_versions v WHERE saved_at < $1
       AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.subject_kind = 'message' AND r.subject_id = v.message_id AND NOT EXISTS (SELECT 1 FROM decisions d WHERE d.report_id = r.id)) RETURNING message_id`,
    [before],
  );
  return { removed: rows.length };
}
