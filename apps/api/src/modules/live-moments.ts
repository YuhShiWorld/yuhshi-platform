/**
 * Asking the room and watch parties (registers/live-moments.v1.json; Master Blueprint L23, "Interactive lives"). The host
 * of a YuhPub, a YuhEvent, a YuhSpace room, a live class or a YuhExplore session asks one thing at a time: a poll, questions, or Teach me a word. Answers go to the host alone,
 * who shows one at a time; a poll ends in words, never numbers. In a YuhEvent the host can also play a video for everyone
 * at the same moment: only its address and place on the clock are kept here, and each person's app asks for the video
 * itself, so who may see it never changes. YuhAssist can host a light game (`games`): its answer never leaves here
 * before the host shows it.
 */
import { randomInt } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { languageCodes, reportReason, safety } from '@yuhshi/registers';
import { endsBy } from '@yuhshi/registers/events';
import { liveMoments as L, outcomeOf, partyAt, type AskKind, type MomentRoom, type Outcome } from '@yuhshi/registers/live-moments';
import { gameView, isLiveGame, nextRound, type GameRound } from '@yuhshi/registers/live-games';
import { playbackGainDb } from '@yuhshi/loudness';
import { labelsForText } from '@yuhshi/scan';
import { requireUser } from '../auth';
import { reactionDoors, reactionsFor } from '../room-reactions';
import { fail, type AppContext } from '../server';
import { isOn } from '../stage-room';
import { clearBetween } from './notifications';
import { maySee, people, postFor, type Post } from './posts';
import { maySeePub } from './pub';

type Ask = { id: string; room: MomentRoom; room_id: string; host_id: string; kind: AskKind; words: string | null; options: string[]; outcome: Outcome | null; game: GameRound | null; shown_id: string | null; closed_at: string | Date | null };
type Answer = { id: string; user_id: string; choice: number | null; words: string | null; meaning: string | null; lang: string | null };
type Party = { video_id: string; playing: boolean; at_seconds: number; since: string | Date };
type Here = { userId: string; room: MomentRoom; id: string; hostId: string };

const text = (v: unknown): string => (typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim() : '');
const long = (s: string) => [...s].length;
const offPlatform = (words: string) => labelsForText(words).some((l) => l === 'contact-details' || l === 'payment-details' || l === 'sensitive-numbers');
const OFF = 'Phone numbers, addresses, other apps and payment details can’t be shared here.';
const RECENT_MS = 60_000;
const random = () => randomInt(2 ** 32) / 2 ** 32;
/** A poll and a game are answered with a choice; questions and words are written. */
const chosen = (k: AskKind) => k === 'poll' || k === 'game';

/** People who can no longer be shown to this person in this room: blocked either way, or taken out by the host. */
const HIDDEN = {
  pub: 'EXISTS (SELECT 1 FROM pub_people g WHERE g.stream_id = $2 AND g.user_id = a.user_id AND g.removed_at IS NOT NULL)',
  event: 'EXISTS (SELECT 1 FROM yuh_event_people g WHERE g.event_id = $2 AND g.user_id = a.user_id AND g.removed_at IS NOT NULL)',
  space: 'EXISTS (SELECT 1 FROM yuh_space_room_people g WHERE g.room_id = $2 AND g.user_id = a.user_id AND g.removed_at IS NOT NULL)',
  class: 'EXISTS (SELECT 1 FROM learn_class_people g WHERE g.class_id = $2 AND g.user_id = a.user_id AND g.removed_at IS NOT NULL)',
  explore: 'EXISTS (SELECT 1 FROM explore_people g WHERE g.session_id = $2 AND g.user_id = a.user_id AND g.removed_at IS NOT NULL)',
} as const;
/** The two kinds of planned rooms, for someone who is in one now. */
const ROOMS = {
  class: 'SELECT c.teacher_id AS host_id, k.starts_at, k.started_at, k.ended_at, k.cancelled_at, k.minutes FROM learn_classes k JOIN learn_courses c ON c.id = k.course_id AND c.deleted_at IS NULL JOIN learn_class_people p ON p.class_id = k.id AND p.user_id = $2 AND p.joined_at IS NOT NULL AND p.left_at IS NULL AND p.removed_at IS NULL WHERE k.id = $1',
  explore: 'SELECT x.host_id, s.starts_at, s.started_at, s.ended_at, s.cancelled_at, x.minutes FROM explore_sessions s JOIN explore_experiences x ON x.id = s.experience_id JOIN explore_people p ON p.session_id = s.id AND p.user_id = $2 AND p.joined_at IS NOT NULL AND p.left_at IS NULL AND p.removed_at IS NULL WHERE s.id = $1',
} as const;
async function answersFor(db: Db, ask: Ask, viewer: string): Promise<Answer[]> {
  return db.query<Answer>(
    `SELECT a.id, a.user_id, a.choice, a.words, a.meaning, a.lang FROM room_answers a WHERE a.ask_id = $1 AND NOT ${HIDDEN[ask.room]}
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $3 AND b.blocked_id = a.user_id) OR (b.blocker_id = a.user_id AND b.blocked_id = $3)) ORDER BY a.at, a.id`,
    [ask.id, ask.room_id, viewer],
  );
}
const openAsk = async (db: Db, room: MomentRoom, id: string): Promise<Ask | null> => (await db.query<Ask>('SELECT * FROM room_asks WHERE room = $1 AND room_id = $2 AND closed_at IS NULL', [room, id]))[0] ?? null;

/** A video everyone in the room could be shown: posted to Everyone, in a kind a watch party may play. */
const playable = (v: Post | null): v is Post => Boolean(v && v.status === 'posted' && v.visibility === L.party.visibility && !v.card && L.party.formats.includes(v.format));
const card = (v: Post, who: { displayName: string | null; username: string | null } | undefined) => ({ id: v.id, title: v.title, seconds: Number(v.seconds), wide: v.width > v.height, by: who?.displayName ?? (who?.username ? `@${who.username}` : null) });

/** How it ends: a game with a right answer shows it at any time; a poll and This or that need enough answers, and say it in words. */
const ending = (k: Ask, all: readonly Answer[]): Outcome | null => (k.game && k.game.answer !== null ? { kind: 'answer', option: k.game.answer } : outcomeOf(all.flatMap((a) => (a.choice === null ? [] : [a.choice])), k.options.length));
const sized = (c: { bytes: number; width: number; height: number }) => ({ bytes: Number(c.bytes), height: Math.min(c.width, c.height) });

/** Every hour: what was asked and answered goes a day after it was put away, or after its room ended without that. */
export async function sweepLiveMoments(ctx: AppContext): Promise<{ removed: number }> {
  const before = new Date(ctx.now().getTime() - L.keepHours * 3_600_000).toISOString();
  const gone = await ctx.db.query<{ id: string }>(
    `DELETE FROM room_asks k WHERE k.closed_at < $1
       OR (k.room = 'pub' AND NOT EXISTS (SELECT 1 FROM pub_streams s WHERE s.id = k.room_id AND (s.ended_at IS NULL OR s.ended_at >= $1)))
       OR (k.room = 'event' AND NOT EXISTS (SELECT 1 FROM yuh_events e WHERE e.id = k.room_id AND e.cancelled_at IS NULL AND (e.ended_at >= $1 OR (e.ended_at IS NULL AND k.opened_at >= $1))))
       OR (k.room = 'space' AND NOT EXISTS (SELECT 1 FROM yuh_space_rooms r WHERE r.id = k.room_id AND (r.closed_at IS NULL OR r.closed_at >= $1)))
       OR (k.room = 'class' AND NOT EXISTS (SELECT 1 FROM learn_classes r WHERE r.id = k.room_id AND r.cancelled_at IS NULL AND (r.ended_at >= $1 OR (r.ended_at IS NULL AND k.opened_at >= $1))))
       OR (k.room = 'explore' AND NOT EXISTS (SELECT 1 FROM explore_sessions r WHERE r.id = k.room_id AND r.cancelled_at IS NULL AND (r.ended_at >= $1 OR (r.ended_at IS NULL AND k.opened_at >= $1)))) RETURNING id`,
    [before],
  );
  await ctx.db.query('DELETE FROM watch_parties p USING yuh_events e WHERE e.id = p.event_id AND (e.ended_at IS NOT NULL OR e.cancelled_at IS NOT NULL OR p.since < $1)', [before]);
  return { removed: gone.length };
}

export function liveMomentsModule(ctx: AppContext) {
  const db = ctx.db;

  /** Whether this person is in the room right now, and whose room it is. */
  async function here(req: FastifyRequest<{ Params: { room: string; id: string } }>, reply: FastifyReply): Promise<Here | null> {
    const userId = await requireUser(db, ctx.now(), req, reply);
    if (!userId) return null;
    const { room, id } = req.params;
    if (room === 'pub') {
      type Stream = Parameters<typeof maySeePub>[1];
      const s = (await db.query<Stream>('SELECT * FROM pub_streams WHERE id = $1 AND ended_at IS NULL', [id]))[0];
      const m = (await db.query<Parameters<typeof maySeePub>[2]>('SELECT id, pass_plan AS plan, country, age_checked_at FROM users WHERE id = $1', [userId]))[0];
      const inside = s && m && (await maySeePub(db, s, m)) && (await db.query('SELECT 1 FROM pub_people WHERE stream_id = $1 AND user_id = $2 AND left_at IS NULL AND removed_at IS NULL AND (seen_at >= $3 OR user_id = $4)', [id, userId, new Date(ctx.now().getTime() - RECENT_MS).toISOString(), s.host_id])).length;
      if (inside) return { userId, room, id, hostId: s.host_id };
    } else if (room === 'event') {
      const e = (await db.query<{ host_id: string; starts_at: string | Date; minutes: number }>(
        `SELECT e.host_id, e.starts_at, e.minutes FROM yuh_events e JOIN yuh_event_people p ON p.event_id = e.id AND p.user_id = $2 AND p.joined_at IS NOT NULL AND p.left_at IS NULL AND p.removed_at IS NULL
          WHERE e.id = $1 AND e.started_at IS NOT NULL AND e.ended_at IS NULL AND e.cancelled_at IS NULL AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $2 AND b.blocked_id = e.host_id) OR (b.blocker_id = e.host_id AND b.blocked_id = $2))`,
        [id, userId],
      ))[0];
      if (e && ctx.now() <= endsBy({ startsAt: new Date(e.starts_at), minutes: e.minutes })) return { userId, room, id, hostId: e.host_id };
    } else if (room === 'space') {
      const r = (await db.query<{ opened_by: string }>(
        `SELECT r.opened_by FROM yuh_space_rooms r JOIN yuh_space_room_people p ON p.room_id = r.id AND p.user_id = $2 AND p.left_at IS NULL AND p.removed_at IS NULL
          WHERE r.id = $1 AND r.closed_at IS NULL AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $2 AND b.blocked_id = r.opened_by) OR (b.blocker_id = r.opened_by AND b.blocked_id = $2))`,
        [id, userId],
      ))[0];
      if (r) return { userId, room, id, hostId: r.opened_by };
    } else if (room === 'class' || room === 'explore') {
      // A live class or a YuhExplore session: the one room of ../stage-room.ts.
      const m = (await db.query<{ host_id: string; starts_at: string | Date; started_at: string | Date | null; ended_at: string | Date | null; cancelled_at: string | Date | null; minutes: number }>(
        `SELECT h.* FROM (${ROOMS[room]}) h WHERE NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $2 AND b.blocked_id = h.host_id) OR (b.blocker_id = h.host_id AND b.blocked_id = $2))`,
        [id, userId],
      ))[0];
      if (m && isOn(m, ctx.now())) return { userId, room, id, hostId: m.host_id };
    }
    fail(reply, 'notFound', 'You are not in this room right now.');
    return null;
  }
  async function hosting(req: FastifyRequest<{ Params: { room: string; id: string } }>, reply: FastifyReply): Promise<Here | null> {
    const h = await here(req, reply);
    if (!h || h.hostId === h.userId) return h;
    fail(reply, 'forbidden', 'Only the host can do this.');
    return null;
  }

  async function view(h: Here) {
    const now = ctx.now();
    const isHost = h.userId === h.hostId;
    const k = await openAsk(db, h.room, h.id);
    let ask = null;
    if (k) {
      const all = await answersFor(db, k, h.userId);
      const mine = (await db.query<Answer>('SELECT id, user_id, choice, words, meaning, lang FROM room_answers WHERE ask_id = $1 AND user_id = $2', [k.id, h.userId]))[0] ?? null;
      const shown = all.find((a) => a.id === k.shown_id) ?? null;
      const list = isHost && !chosen(k.kind) ? all.slice(-L.answersShownToHost).reverse() : [];
      const who = await people(db, [...new Set([...list, ...(shown ? [shown] : [])].map((a) => a.user_id))], now);
      const said = (a: Answer) => {
        const p = who.get(a.user_id);
        return { id: a.id, words: a.words, meaning: a.meaning, lang: a.lang, by: { userId: a.user_id, name: p?.displayName ?? (p?.username ? `@${p.username}` : null), country: p?.country ?? null } };
      };
      ask = {
        id: k.id,
        kind: k.kind,
        words: k.words,
        options: k.options,
        mine: mine ? { choice: mine.choice, words: mine.words, meaning: mine.meaning, lang: mine.lang } : null,
        outcome: k.outcome,
        game: k.game ? gameView(k.game) : null,
        shown: shown ? said(shown) : null,
        // For the host alone: what people sent, and whether a poll or a game can end now (a poll needs enough answers).
        answers: isHost ? list.map(said) : null,
        ready: isHost && chosen(k.kind) ? ending(k, all) !== null : null,
      };
    }
    let party = null;
    const p = h.room === 'event' ? (await db.query<Party>('SELECT * FROM watch_parties WHERE event_id = $1', [h.id]))[0] : undefined;
    if (p) {
      const v = await postFor(db, p.video_id);
      // A video taken down or no longer for Everyone leaves the room by itself; someone who may not see it is told so.
      if (playable(v)) party = {
        ...card(v, (await people(db, [v.owner_id], now)).get(v.owner_id)),
        may: await maySee(db, h.userId, v),
        aspect: Number(v.width) / Number(v.height),
        copies: { main: sized(v.copies.main), small: v.copies.small ? sized(v.copies.small) : null },
        captions: v.captions,
        loudness: { integrated: v.loudness?.integrated ?? null, gainDb: playbackGainDb(v.loudness?.integrated ?? null), shortTerm: v.music ? null : (v.loudness?.shortTerm ?? null), stepSeconds: v.loudness?.stepSeconds ?? 0.5, music: v.music },
        playing: p.playing, at: partyAt({ playing: p.playing, at: Number(p.at_seconds), since: new Date(p.since).getTime() }, now.getTime(), Number(v.seconds)),
      };
    }
    return { ok: true, youAreHost: isHost, ask, party, reactions: await reactionsFor(ctx, h, HIDDEN[h.room]) };
  }

  return async (app: FastifyInstance) => {
    type P = { Params: { room: string; id: string } };
    const at = '/v1/live/:room/:id/moments';
    reactionDoors(app, ctx, here, hosting);
    app.get<P>(at, async (req, reply) => {
      const h = await here(req, reply);
      return h ? reply.send(await view(h)) : reply;
    });

    /** The host asks the room; what was asked before is put away. */
    app.post<P & { Body: { kind?: unknown; words?: unknown; options?: unknown; game?: unknown } }>(`${at}/ask`, async (req, reply) => {
      const h = await hosting(req, reply);
      if (!h) return reply;
      const kind = L.kinds.find((x) => x === req.body?.kind) as AskKind | undefined;
      if (!kind) return fail(reply, 'invalid', 'Choose a poll, questions, Teach me a word or a game.', { field: 'kind' });
      const which = req.body?.game;
      if (kind === 'game' && !isLiveGame(which)) return fail(reply, 'invalid', 'Choose a game.', { field: 'game' });
      const words = kind === 'game' ? '' : text(req.body?.words);
      if (kind === 'poll' && !words) return fail(reply, 'invalid', 'Write your question first.', { field: 'words' });
      if (long(words) > L.promptMaxChars) return fail(reply, 'invalid', `Keep it under ${L.promptMaxChars} characters.`, { field: 'words' });
      const given = kind === 'poll' && Array.isArray(req.body?.options) ? req.body.options.map(text).filter(Boolean) : [];
      if (kind === 'poll' && (given.length < L.options.least || given.length > L.options.most || given.some((o) => long(o) > L.options.maxChars))) return fail(reply, 'invalid', `Give ${L.options.least} to ${L.options.most} answers, each up to ${L.options.maxChars} characters.`, { field: 'options' });
      if (new Set(given.map((o) => o.toLocaleLowerCase())).size < given.length) return fail(reply, 'invalid', 'Two answers are the same.', { field: 'options' });
      if ([words, ...given].some(offPlatform)) return fail(reply, 'invalid', OFF, { field: 'words' });
      const now = ctx.now();
      // YuhAssist's next question, never one this live has already had.
      let round: GameRound | null = null;
      if (isLiveGame(which) && kind === 'game') {
        const last = (await db.query<{ game: GameRound }>('SELECT game FROM room_asks WHERE room = $1 AND room_id = $2 AND game IS NOT NULL ORDER BY opened_at DESC, id DESC LIMIT 1', [h.room, h.id]))[0];
        round = nextRound(which, last?.game.used ?? [], now, random);
      }
      await db.transaction(async (tx) => {
        await tx.query('UPDATE room_asks SET closed_at = $3 WHERE room = $1 AND room_id = $2 AND closed_at IS NULL', [h.room, h.id, now.toISOString()]);
        await tx.query('INSERT INTO room_asks (id, room, room_id, host_id, kind, words, options, opened_at, game) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [newId('roomAsk', now.getTime()), h.room, h.id, h.userId, kind, words || null, round?.options ?? given, now.toISOString(), round ? JSON.stringify(round) : null]);
      });
      return reply.send(await view(h));
    });

    /** One answer each, changeable until the poll has ended or the ask is put away. */
    app.post<P & { Body: { ask?: unknown; choice?: unknown; words?: unknown; meaning?: unknown; lang?: unknown } }>(`${at}/answer`, async (req, reply) => {
      const h = await here(req, reply);
      if (!h) return reply;
      if (h.userId === h.hostId) return fail(reply, 'forbidden', 'You are asking this one.');
      const k = await openAsk(db, h.room, h.id);
      if (!k || k.id !== req.body?.ask || k.outcome) return fail(reply, 'conflict', 'The host has moved on.');
      const words = text(req.body?.words);
      const meaning = text(req.body?.meaning);
      const lang = typeof req.body?.lang === 'string' ? req.body.lang : null;
      const choice = Number(req.body?.choice);
      if (chosen(k.kind) && !(Number.isInteger(choice) && choice >= 0 && choice < k.options.length && req.body?.choice !== null)) return fail(reply, 'invalid', 'Choose one of the answers.', { field: 'choice' });
      if (k.kind === 'question' && (!words || long(words) > L.questionMaxChars)) return fail(reply, 'invalid', `Write your question in up to ${L.questionMaxChars} characters.`, { field: 'words' });
      if (k.kind === 'word') {
        if (!words || long(words) > L.word.maxChars) return fail(reply, 'invalid', `Write your word in up to ${L.word.maxChars} characters.`, { field: 'words' });
        if (!lang || !(languageCodes as readonly string[]).includes(lang)) return fail(reply, 'invalid', 'Choose the word’s language.', { field: 'lang' });
        if (!meaning || long(meaning) > L.word.meaningMaxChars) return fail(reply, 'invalid', `Say what it means in up to ${L.word.meaningMaxChars} characters.`, { field: 'meaning' });
      }
      if (offPlatform(words) || offPlatform(meaning)) return fail(reply, 'invalid', OFF, { field: 'words' });
      const row = chosen(k.kind) ? [choice, null, null, null] : k.kind === 'question' ? [null, words, null, null] : [null, words, meaning, lang];
      const now = ctx.now();
      // Changing your words takes them off the picture: the host shows what is there, never what it became.
      await db.transaction(async (tx) => {
        await tx.query('DELETE FROM room_answers WHERE ask_id = $1 AND user_id = $2', [k.id, h.userId]);
        await tx.query('INSERT INTO room_answers (id, ask_id, user_id, choice, words, meaning, lang, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [newId('roomAnswer', now.getTime()), k.id, h.userId, ...row, now.toISOString()]);
      });
      return reply.send(await view(h));
    });

    /** The host shows one question or word to the room, or takes it off again. */
    app.post<P & { Body: { answer?: unknown } }>(`${at}/show`, async (req, reply) => {
      const h = await hosting(req, reply);
      if (!h) return reply;
      const k = await openAsk(db, h.room, h.id);
      if (!k || chosen(k.kind)) return fail(reply, 'conflict', 'There is nothing to show.');
      const id = req.body?.answer ?? null;
      if (id !== null && !(await answersFor(db, k, h.userId)).some((a) => a.id === id)) return fail(reply, 'notFound', 'This isn’t there any more.');
      await db.query('UPDATE room_asks SET shown_id = $2 WHERE id = $1', [k.id, id]);
      return reply.send(await view(h));
    });

    /** In Guess the place, YuhAssist gives one more clue when the host asks for it. */
    app.post<P>(`${at}/clue`, async (req, reply) => {
      const h = await hosting(req, reply);
      if (!h) return reply;
      const k = await openAsk(db, h.room, h.id);
      if (!k?.game || k.outcome || k.game.out >= k.game.clues.length) return fail(reply, 'conflict', 'There are no more clues.');
      await db.query('UPDATE room_asks SET game = $2 WHERE id = $1', [k.id, JSON.stringify({ ...k.game, out: k.game.out + 1 })]);
      return reply.send(await view(h));
    });

    /** The host ends a poll and says how it went, in words; or shows a game's answer. */
    app.post<P>(`${at}/outcome`, async (req, reply) => {
      const h = await hosting(req, reply);
      if (!h) return reply;
      const k = await openAsk(db, h.room, h.id);
      if (!k || !chosen(k.kind)) return fail(reply, 'conflict', 'There is no poll to end.');
      const outcome = ending(k, await answersFor(db, k, h.userId));
      if (!outcome) return fail(reply, 'conflict', 'Not enough people have answered to say how it went.');
      await db.query('UPDATE room_asks SET outcome = $2 WHERE id = $1 AND outcome IS NULL', [k.id, JSON.stringify(outcome)]);
      return reply.send(await view(h));
    });

    app.post<P>(`${at}/away`, async (req, reply) => {
      const h = await hosting(req, reply);
      if (!h) return reply;
      await db.query('UPDATE room_asks SET closed_at = $3 WHERE room = $1 AND room_id = $2 AND closed_at IS NULL', [h.room, h.id, ctx.now().toISOString()]);
      return reply.send(await view(h));
    });

    /** Report a question or word, with its words; blocking hides you from each other at once. */
    app.post<P & { Body: { answer?: unknown; reason?: unknown; alsoBlock?: unknown } }>(`${at}/report`, async (req, reply) => {
      const h = await here(req, reply);
      if (!h) return reply;
      const now = ctx.now();
      const k = await openAsk(db, h.room, h.id);
      const a = k ? (await answersFor(db, k, h.userId)).find((x) => x.id === req.body?.answer && x.user_id !== h.userId && (h.userId === h.hostId || x.id === k.shown_id)) : undefined;
      if (!k || !a || chosen(k.kind)) return fail(reply, 'notFound', 'This isn’t there any more.');
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const recent = await db.query<{ n: number | string }>('SELECT count(*) AS n FROM reports WHERE reporter_id = $1 AND created_at > $2', [h.userId, new Date(now.getTime() - 3_600_000).toISOString()]);
      if (Number(recent[0]?.n ?? 0) >= safety.reportsPerHour) return fail(reply, 'rateLimited', 'You have sent many reports this hour. We have them all; try again a little later.');
      const note = `${k.kind === 'word' ? 'Taught the room a word' : 'Asked in the room'}: ${[a.words, a.meaning ? `(${a.meaning})` : null].filter(Boolean).join(' ')}`.slice(0, safety.noteMaxChars);
      await db.transaction(async (tx) => {
        await tx.query('INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [newId('report', now.getTime()), h.userId, a.user_id, h.room === 'space' ? 'space-room' : h.room, h.id, reason.id, note, reason.queue, now.toISOString()]);
        if (req.body?.alsoBlock === true) {
          await tx.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [h.userId, a.user_id, now.toISOString()]);
          await clearBetween(tx, h.userId, a.user_id);
        }
      });
      return reply.send(await view(h));
    });

    /** What the host can play: their own videos and those they saved, posted to Everyone. */
    app.get<P>(`${at}/party/choices`, async (req, reply) => {
      const h = await hosting(req, reply);
      if (!h) return reply;
      const rows = await db.query<Post>(
        `SELECT * FROM video_posts v WHERE v.status = 'posted' AND v.visibility = $2 AND v.card IS NULL AND v.format = ANY($3)
           AND (v.owner_id = $1 OR EXISTS (SELECT 1 FROM saved_list_items i JOIN saved_lists l ON l.id = i.list_id AND l.owner_id = $1 AND l.deleted_at IS NULL WHERE i.video_id = v.id)) ORDER BY v.posted_at DESC, v.id LIMIT ${L.party.choicesMax}`,
        [h.userId, L.party.visibility, L.party.formats],
      );
      const may = [];
      for (const v of rows) if (await maySee(db, h.userId, v)) may.push(v);
      const who = await people(db, [...new Set(may.map((v) => v.owner_id))], ctx.now());
      return reply.send({ ok: true, videos: may.map((v) => card(v, who.get(v.owner_id))) });
    });

    /** The host starts a video for everyone, plays, pauses or moves it, or ends the watch party. */
    app.post<P & { Body: { video?: unknown; playing?: unknown; at?: unknown } }>(`${at}/party`, async (req, reply) => {
      const h = await hosting(req, reply);
      if (!h) return reply;
      if (h.room !== 'event') return fail(reply, 'invalid', 'Watch parties happen in YuhEvents.');
      const now = ctx.now();
      const p = (await db.query<Party>('SELECT * FROM watch_parties WHERE event_id = $1', [h.id]))[0];
      const v = await postFor(db, String(req.body?.video ?? p?.video_id ?? ''));
      if (!playable(v) || !(await maySee(db, h.userId, v))) return fail(reply, 'notFound', 'This video can’t be played here. Choose one posted to Everyone.', { field: 'video' });
      const same = p?.video_id === v.id;
      const at_ = typeof req.body?.at === 'number' && Number.isFinite(req.body.at) ? req.body.at : same ? partyAt({ playing: p.playing, at: Number(p.at_seconds), since: new Date(p.since).getTime() }, now.getTime()) : 0;
      const playing = typeof req.body?.playing === 'boolean' ? req.body.playing : same ? p.playing : true;
      await db.query('INSERT INTO watch_parties (event_id, video_id, playing, at_seconds, since) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (event_id) DO UPDATE SET video_id = $2, playing = $3, at_seconds = $4, since = $5', [h.id, v.id, playing, Math.max(0, Math.min(at_, Number(v.seconds))), now.toISOString()]);
      return reply.send(await view(h));
    });
    app.delete<P>(`${at}/party`, async (req, reply) => {
      const h = await hosting(req, reply);
      if (!h) return reply;
      await db.query('DELETE FROM watch_parties WHERE event_id = $1', [h.id]);
      return reply.send(await view(h));
    });
  };
}
