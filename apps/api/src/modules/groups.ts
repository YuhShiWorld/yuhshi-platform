/**
 * Group YuhShi (registers/group-yuhshi.v1.json; Master Blueprint L23): 3 to 6 people from different countries who each
 * asked for one play one round of a Swap Game. Clues show together, then everyone guesses. Nobody goes first, nothing is
 * scored, and leaving is never told or held against anyone.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomInt } from 'node:crypto';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { exchanges, reportReason, safety } from '@yuhshi/registers';
import { groupYuhshi as G, nextGroup } from '@yuhshi/registers/group-yuhshi';
import { answersOf, choicesFor, isThreeLines, swapGame, swapGames as S } from '@yuhshi/registers/swap-games';
import { wingPhrase, type Wing, type WingKind } from '@yuhshi/registers/turn-wings';
import { labelsForText, sizeFor } from '@yuhshi/scan';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { clearBetween, notify } from './notifications';
import { removePhoto, sizeKey, uploadPicture, widths } from './photos';
import { people } from './posts';
import { activeLimit, blockedEitherWay } from './safety';

const HOUR = 3_600_000;
type Round = { id: string; game: string; status: 'clues' | 'guesses' | 'done' | 'ended'; created_at: string | Date; due_at: string | Date };
type Member = { user_id: string; country: string; words: string | null; photo_id: string | null; photo_status: string | null; answer: string | null; choices: string[] | null; clue_at: string | Date | null };
type Guess = { of_id: string; by_id: string; guess: string };

const iso = (d: string | Date) => new Date(d).toISOString();
const random = () => randomInt(1_000_000) / 1_000_000;
const text = (v: unknown): string => (typeof v === 'string' ? v.normalize('NFC').replace(/[^\S\n]+/g, ' ').trim() : '');
const offPlatform = (words: string) => labelsForText(words).some((l) => l === 'contact-details' || l === 'payment-details' || l === 'sensitive-numbers');
const OFF = 'A game can’t share phone numbers, addresses, other apps or payment details.';

/** A drawing goes with its group, except one the safety team is still looking at. */
const FREE = "status <> 'escalated' AND NOT EXISTS (SELECT 1 FROM reports t WHERE t.subject_kind = 'group' AND t.subject_id = profile_photos.exchange_id AND t.target_id = profile_photos.user_id AND t.status = 'open')";
const membersOf = (db: Db, id: string) => db.query<Member>('SELECT m.user_id, m.country, m.words, m.photo_id, p.status AS photo_status, m.answer, m.choices, m.clue_at FROM group_people m LEFT JOIN profile_photos p ON p.id = m.photo_id WHERE m.group_id = $1 AND m.left_at IS NULL ORDER BY m.user_id', [id]);
const guessesOf = (db: Db, id: string) => db.query<Guess>('SELECT of_id, by_id, guess FROM group_guesses WHERE group_id = $1 ORDER BY at, by_id', [id]);
const wingsIn = (db: Db, id: string) => db.query<{ of_id: string; by_id: string; kind: WingKind; lang: string; form: number }>('SELECT of_id, by_id, kind, lang, form FROM group_wings WHERE group_id = $1 ORDER BY at, by_id', [id]);
const roundFor = async (db: Db, id: string, userId: string) => (await db.query<Round>('SELECT r.* FROM group_rounds r JOIN group_people m ON m.group_id = r.id WHERE r.id = $1 AND m.user_id = $2 AND m.left_at IS NULL', [id, userId]))[0] ?? null;
/** Everyone in `ids` with a block between them and this person, either way. */
async function apart(db: Db, userId: string, ids: string[]): Promise<Set<string>> {
  const rows = await db.query<{ a: string; b: string }>('SELECT blocker_id AS a, blocked_id AS b FROM blocks WHERE (blocker_id = $1 AND blocked_id = ANY($2)) OR (blocked_id = $1 AND blocker_id = ANY($2))', [userId, ids]);
  return new Set(rows.map((r) => (r.a === userId ? r.b : r.a)));
}

async function tell(ctx: AppContext, db: Db, id: string, step: string) {
  for (const m of await membersOf(db, id)) await notify(db, { userId: m.user_id, kind: 'group-ready', subject: `${id}:${step}`, now: ctx.now() });
}

/** Moves a round on when everyone is ready or its time is up. Safe to call at any time, by anyone. */
async function moveOn(ctx: AppContext, id: string): Promise<void> {
  const step = await ctx.db.transaction(async (tx) => {
    const r = (await tx.query<Round>("SELECT * FROM group_rounds WHERE id = $1 AND status IN ('clues', 'guesses') FOR UPDATE", [id]))[0];
    if (!r) return null;
    const now = ctx.now();
    const late = new Date(r.due_at) <= now;
    const all = await membersOf(tx, id);
    const clues = all.filter((m) => m.clue_at);
    const end = (status: 'done' | 'ended') => tx.query('UPDATE group_rounds SET status = $2, ended_at = $3 WHERE id = $1', [id, status, now.toISOString()]);
    if (r.status === 'clues') {
      if (all.length < 2 || (late && clues.length < 2)) {
        await end('ended');
        return 'ended';
      }
      if (!late && clues.length < all.length) return null;
      await tx.query("UPDATE group_rounds SET status = 'guesses', due_at = $2 WHERE id = $1", [id, new Date(now.getTime() + G.guessHours * HOUR).toISOString()]);
      return 'guesses';
    }
    const given = new Set((await guessesOf(tx, id)).map((g) => `${g.of_id} ${g.by_id}`));
    let waiting = false;
    for (const m of all) {
      const away = await apart(tx, m.user_id, all.map((o) => o.user_id));
      if (clues.some((c) => c.user_id !== m.user_id && !away.has(c.user_id) && !given.has(`${c.user_id} ${m.user_id}`))) waiting = true;
    }
    if (waiting && !late && clues.length) return null;
    await end('done');
    return 'done';
  });
  if (step === 'guesses' || step === 'done') await tell(ctx, ctx.db, id, step);
}

/** Every minute: puts waiting people together, moves rounds on whose time is up, and deletes what is past its days. */
export async function sweepGroups(ctx: AppContext): Promise<{ made: number; removed: number }> {
  const now = ctx.now();
  await ctx.db.query('DELETE FROM group_waits WHERE since < $1', [new Date(now.getTime() - G.waiting.hours * HOUR).toISOString()]);
  const rows = await ctx.db.query<{ user_id: string; since: string | Date; country: string }>('SELECT w.user_id, w.since, u.country FROM group_waits w JOIN users u ON u.id = w.user_id WHERE u.age_checked_at IS NOT NULL AND u.frozen_at IS NULL AND u.country IS NOT NULL ORDER BY w.since, w.user_id LIMIT 500');
  const waiting = [];
  for (const w of rows) if (!(await activeLimit(ctx.db, w.user_id, now, 'meet'))) waiting.push({ id: w.user_id, country: w.country, since: new Date(w.since).getTime() });
  const ids = waiting.map((w) => w.id);
  const no = new Set<string>();
  const both = (a: string, b: string) => {
    no.add(`${a} ${b}`);
    no.add(`${b} ${a}`);
  };
  for (const b of await ctx.db.query<{ a: string; b: string }>('SELECT blocker_id AS a, blocked_id AS b FROM blocks WHERE blocker_id = ANY($1) AND blocked_id = ANY($1)', [ids])) both(b.a, b.b);
  // Nor someone one of them doesn't want to be reminded of (kindly.ts).
  for (const b of await ctx.db.query<{ a: string; b: string }>('SELECT user_id AS a, person_id AS b FROM kind_pauses WHERE user_id = ANY($1) AND person_id = ANY($1)', [ids])) both(b.a, b.b);
  // Never again after "uncomfortable" or a safety concern in a YuhShi, either way.
  for (const b of await ctx.db.query<{ a: string; b: string }>('SELECT user_id AS a, about_id AS b FROM exchange_feedback WHERE user_id = ANY($1) AND about_id = ANY($1) AND choices && $2', [ids, exchanges.feedback.never])) both(b.a, b.b);
  let made = 0;
  let left = waiting;
  for (;;) {
    const group = nextGroup(left, now.getTime(), (a, b) => !no.has(`${a} ${b}`));
    if (!group) break;
    const id = newId('group', now.getTime());
    const game = G.games[randomInt(G.games.length)]!;
    const members = group.map((g) => g.id);
    await ctx.db.transaction(async (tx) => {
      await tx.query("INSERT INTO group_rounds (id, game, status, created_at, due_at) VALUES ($1, $2, 'clues', $3, $4)", [id, game, now.toISOString(), new Date(now.getTime() + G.clueHours * HOUR).toISOString()]);
      for (const g of group) await tx.query('INSERT INTO group_people (group_id, user_id, country) VALUES ($1, $2, $3)', [id, g.id, g.country]);
      await tx.query('DELETE FROM group_waits WHERE user_id = ANY($1)', [members]);
    });
    await tell(ctx, ctx.db, id, 'clues');
    left = left.filter((p) => !members.includes(p.id));
    made++;
  }
  for (const r of await ctx.db.query<{ id: string }>("SELECT id FROM group_rounds WHERE status IN ('clues', 'guesses') AND due_at <= $1 LIMIT 200", [now.toISOString()])) await moveOn(ctx, r.id);
  const old = await ctx.db.query<{ id: string }>("SELECT id FROM group_rounds WHERE status IN ('done', 'ended') AND ended_at < $1 LIMIT 200", [new Date(now.getTime() - G.keepDays * 24 * HOUR).toISOString()]);
  for (const r of old) {
    for (const p of await ctx.db.query<{ id: string; user_id: string; file_key: string | null; sizes: string | null }>(`SELECT id, user_id, file_key, sizes FROM profile_photos WHERE exchange_id = $1 AND ${FREE}`, [r.id])) await removePhoto(ctx, p);
    await ctx.db.query('DELETE FROM group_rounds WHERE id = $1', [r.id]);
  }
  return { made, removed: old.length };
}

export function groupsModule(ctx: AppContext) {
  const db = ctx.db;
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();

  /** The rounds a person is in, as they may see them. */
  async function mine(userId: string) {
    const wait = (await db.query<{ since: string | Date }>('SELECT since FROM group_waits WHERE user_id = $1', [userId]))[0];
    const rounds = await db.query<Round>("SELECT r.* FROM group_rounds r JOIN group_people m ON m.group_id = r.id WHERE m.user_id = $1 AND m.left_at IS NULL ORDER BY r.created_at DESC LIMIT 10", [userId]);
    const groups = [];
    for (const r of rounds) {
      const all = await membersOf(db, r.id);
      const away = await apart(db, userId, all.map((m) => m.user_id));
      const here = all.filter((m) => !away.has(m.user_id));
      const who = await people(db, here.map((m) => m.user_id), ctx.now());
      const guesses = (await guessesOf(db, r.id)).filter((g) => !away.has(g.of_id) && !away.has(g.by_id) && here.some((m) => m.user_id === g.by_id));
      const wings = (await wingsIn(db, r.id)).filter((x) => !away.has(x.of_id) && !away.has(x.by_id));
      const wing = (x: (typeof wings)[number]): Wing => ({ kind: x.kind, lang: x.lang, form: x.form });
      const open = r.status === 'guesses' || r.status === 'done';
      groups.push({
        id: r.id,
        game: r.game,
        status: r.status,
        dueAt: iso(r.due_at),
        people: here.map((m) => ({ userId: m.user_id, displayName: who.get(m.user_id)?.displayName ?? null, username: who.get(m.user_id)?.username ?? null, country: m.country, isYou: m.user_id === userId, ready: r.status === 'clues' ? !!m.clue_at : r.status === 'guesses' ? here.every((o) => o.user_id === m.user_id || !o.clue_at || guesses.some((g) => g.of_id === o.user_id && g.by_id === m.user_id)) : true })),
        clues: here
          .filter((m) => m.clue_at && (open || m.user_id === userId))
          .map((m) => {
            const own = m.user_id === userId;
            const guess = guesses.find((g) => g.of_id === m.user_id && g.by_id === userId)?.guess ?? null;
            const answered = own || guess !== null || r.status === 'done';
            return {
              of: m.user_id,
              words: m.words,
              photo: m.photo_id ? { id: m.photo_id, status: m.photo_status === 'shown' ? 'shown' : own && m.photo_status === 'refused' ? 'refused' : 'checking' } : null,
              choices: m.choices,
              guess,
              answer: answered ? m.answer : null,
              // Seen only by the two of them: yours on this clue, or everyone's on your own.
              wing: own ? null : (wings.filter((x) => x.of_id === m.user_id && x.by_id === userId).map(wing)[0] ?? null),
              wings: own ? wings.filter((x) => x.of_id === userId).map((x) => ({ by: x.by_id, wing: wing(x) })) : [],
              guesses: r.status === 'done' ? guesses.filter((g) => g.of_id === m.user_id && g.by_id !== userId).map((g) => ({ by: g.by_id, guess: g.guess })) : [],
            };
          }),
      });
    }
    return { ok: true, waitingSince: wait ? iso(wait.since) : null, groups };
  }

  async function inRound(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply): Promise<{ userId: string; r: Round } | null> {
    const userId = await requireUser(db, ctx.now(), req, reply);
    if (!userId) return null;
    const r = await roundFor(db, req.params.id, userId);
    if (r) return { userId, r };
    fail(reply, 'notFound', 'This group isn’t available.');
    return null;
  }
  async function takeOut(id: string, userId: string) {
    const photos = await db.query<{ id: string; user_id: string; file_key: string | null; sizes: string | null }>(`SELECT id, user_id, file_key, sizes FROM profile_photos WHERE exchange_id = $1 AND user_id = $2 AND ${FREE}`, [id, userId]);
    await db.transaction(async (tx) => {
      await tx.query('UPDATE group_people SET left_at = $3, words = NULL, photo_id = NULL, answer = NULL, choices = NULL, clue_at = NULL WHERE group_id = $1 AND user_id = $2', [id, userId, ctx.now().toISOString()]);
      await tx.query('DELETE FROM group_wings WHERE group_id = $1 AND (of_id = $2 OR by_id = $2)', [id, userId]);
      await tx.query('DELETE FROM group_guesses WHERE group_id = $1 AND (of_id = $2 OR by_id = $2)', [id, userId]);
    });
    for (const p of photos) await removePhoto(ctx, p);
    await moveOn(ctx, id);
  }

  return async (app: FastifyInstance) => {
    app.get('/v1/groups', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      return userId ? reply.send(await mine(userId)) : reply;
    });

    /** Asking for a group: only then can a person be put in one. */
    app.post('/v1/groups/join', async (req, reply) => {
      const now = ctx.now();
      const userId = await requireUser(db, now, req, reply);
      if (!userId) return reply;
      const u = (await db.query<{ age_checked_at: string | null; country: string | null; display_name: string | null }>('SELECT age_checked_at, country, display_name FROM users WHERE id = $1', [userId]))[0];
      if (!u?.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age once, then you can join a group.');
      if (!u.display_name) return fail(reply, 'namesNeeded', 'Add the name people will see first.');
      if (!u.country) return fail(reply, 'conflict', 'Choose the country you live in first.');
      if (await activeLimit(db, userId, now, 'meet')) return fail(reply, 'forbidden', 'You can’t join groups while your account has a limit.');
      const open = await db.query("SELECT 1 FROM group_rounds r JOIN group_people m ON m.group_id = r.id WHERE m.user_id = $1 AND m.left_at IS NULL AND r.status IN ('clues', 'guesses')", [userId]);
      if (open.length >= G.openMost) return fail(reply, 'conflict', 'Finish or leave the group you are in first.');
      await db.query('INSERT INTO group_waits (user_id, since) VALUES ($1, $2) ON CONFLICT DO NOTHING', [userId, now.toISOString()]);
      return reply.send(await mine(userId));
    });
    app.delete('/v1/groups/join', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      await db.query('DELETE FROM group_waits WHERE user_id = $1', [userId]);
      return reply.send(await mine(userId));
    });

    app.post<{ Params: { id: string }; Body: { data?: unknown } }>('/v1/groups/:id/photos', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const g = await inRound(req, reply);
      if (!g) return reply;
      if (g.r.status !== 'clues' || g.r.game !== 'draw-word') return fail(reply, 'conflict', 'Clues are closed for this round.');
      return uploadPicture(ctx, scanner, reply, g.userId, 'exchange', req.body?.data, g.r.id);
    });
    app.get<{ Params: { id: string; photoId: string }; Querystring: { w?: string } }>('/v1/groups/:id/photos/:photoId', async (req, reply) => {
      const g = await inRound(req, reply);
      if (!g) return reply;
      const missing = () => fail(reply, 'notFound', 'There is nothing here.');
      const p = (await db.query<{ user_id: string; status: string; file_key: string | null; sizes: string | null }>('SELECT p.user_id, p.status, p.file_key, p.sizes FROM profile_photos p JOIN group_people m ON m.photo_id = p.id AND m.group_id = $2 WHERE p.id = $1', [req.params.photoId, g.r.id]))[0];
      const own = p?.user_id === g.userId;
      if (!p?.file_key || !(p.status === 'shown' || (own && p.status === 'checking')) || (!own && (g.r.status === 'clues' || (await blockedEitherWay(db, g.userId, p.user_id))))) return missing();
      const wanted = Number(req.query.w);
      const file = await ctx.files.get(sizeKey(p.file_key, sizeFor(widths(p), Number.isFinite(wanted) && wanted > 0 ? wanted : undefined)));
      if (!file) return missing();
      return reply.header('content-type', file.contentType).header('cache-control', 'private, no-store').header('x-robots-tag', 'noindex, noimageindex').send(Buffer.from(file.bytes));
    });

    app.post<{ Params: { id: string }; Body: { words?: unknown; photo?: unknown; answer?: unknown } }>('/v1/groups/:id/clue', async (req, reply) => {
      const g = await inRound(req, reply);
      if (!g) return reply;
      if (g.r.status !== 'clues') return fail(reply, 'conflict', 'Clues are closed for this round.');
      const game = swapGame(g.r.game)!;
      const words = text(req.body?.words);
      const answer = text(req.body?.answer);
      const photo = typeof req.body?.photo === 'string' ? req.body.photo : null;
      if (game.clue === 'drawing' && !(photo && (await db.query("SELECT 1 FROM profile_photos WHERE id = $1 AND user_id = $2 AND exchange_id = $3 AND status IN ('checking', 'held', 'shown')", [photo, g.userId, g.r.id])).length)) return fail(reply, 'invalid', 'Draw something first.', { field: 'photo' });
      if (game.clue === 'lines' && !isThreeLines(words)) return fail(reply, 'invalid', 'Write all three lines first.', { field: 'words' });
      if (game.clue === 'words' && !words) return fail(reply, 'invalid', 'Describe the dish first.', { field: 'words' });
      if (words.length > exchanges.turns.textMaxChars) return fail(reply, 'invalid', `Keep it under ${exchanges.turns.textMaxChars} characters.`, { field: 'words' });
      if (game.answer === 'own' ? !answer || [...answer].length > S.own.maxChars : !answersOf(game)!.includes(answer)) return fail(reply, 'invalid', game.answer === 'own' ? `Name the dish in up to ${S.own.maxChars} letters.` : 'Choose the answer first.', { field: 'answer' });
      if (offPlatform(words) || (game.answer === 'own' && offPlatform(answer))) return fail(reply, 'invalid', OFF, { field: 'words' });
      await db.query('UPDATE group_people SET words = $3, photo_id = $4, answer = $5, choices = $6, clue_at = $7 WHERE group_id = $1 AND user_id = $2 AND clue_at IS NULL', [g.r.id, g.userId, words || null, game.clue === 'drawing' ? photo : null, answer, choicesFor(game, answer, random), ctx.now().toISOString()]);
      await moveOn(ctx, g.r.id);
      return reply.send(await mine(g.userId));
    });

    app.post<{ Params: { id: string }; Body: { of?: unknown; guess?: unknown } }>('/v1/groups/:id/guess', async (req, reply) => {
      const g = await inRound(req, reply);
      if (!g) return reply;
      if (g.r.status !== 'guesses') return fail(reply, 'conflict', 'Guessing is closed for this round.');
      const clue = (await membersOf(db, g.r.id)).find((m) => m.user_id === req.body?.of && m.user_id !== g.userId && m.clue_at);
      if (!clue || (await blockedEitherWay(db, g.userId, clue.user_id))) return fail(reply, 'notFound', 'This clue isn’t available any more.');
      const guess = text(req.body?.guess);
      if (!guess || (clue.choices ? !clue.choices.includes(guess) : [...guess].length > S.own.maxChars)) return fail(reply, 'invalid', clue.choices ? 'Choose one of the answers.' : `Write your guess in up to ${S.own.maxChars} letters.`, { field: 'guess' });
      if (!clue.choices && offPlatform(guess)) return fail(reply, 'invalid', OFF, { field: 'guess' });
      await db.query('INSERT INTO group_guesses (group_id, of_id, by_id, guess, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING', [g.r.id, clue.user_id, g.userId, guess, ctx.now().toISOString()]);
      await moveOn(ctx, g.r.id);
      return reply.send(await mine(g.userId));
    });

    /** One wing on someone's clue, once you have guessed it (registers/turn-wings.v1.json `group`); `kind` null takes it back. Nobody is notified. */
    app.post<{ Params: { id: string }; Body: { of?: unknown; kind?: unknown; lang?: unknown; form?: unknown } }>('/v1/groups/:id/wing', async (req, reply) => {
      const g = await inRound(req, reply);
      if (!g) return reply;
      const clue = (await membersOf(db, g.r.id)).find((m) => m.user_id === req.body?.of && m.user_id !== g.userId && m.clue_at);
      const seen = clue && (g.r.status === 'done' || (await guessesOf(db, g.r.id)).some((x) => x.of_id === clue.user_id && x.by_id === g.userId));
      if (!clue || !seen || (await blockedEitherWay(db, g.userId, clue.user_id))) return fail(reply, 'notFound', 'This clue isn’t available any more.');
      const { kind, lang, form = 0 } = req.body;
      if (kind === null) await db.query('DELETE FROM group_wings WHERE group_id = $1 AND of_id = $2 AND by_id = $3', [g.r.id, clue.user_id, g.userId]);
      else if (!wingPhrase({ kind, lang, form })) return fail(reply, 'invalid', 'Choose one from the list.');
      else await db.query('INSERT INTO group_wings (group_id, of_id, by_id, kind, lang, form, at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (group_id, of_id, by_id) DO UPDATE SET kind = $4, lang = $5, form = $6, at = $7', [g.r.id, clue.user_id, g.userId, kind, lang, form, ctx.now().toISOString()]);
      return reply.send(await mine(g.userId));
    });

    /** Leaving takes your clue and guesses with you. The others are not told who left. */
    app.post<{ Params: { id: string } }>('/v1/groups/:id/leave', async (req, reply) => {
      const g = await inRound(req, reply);
      if (!g) return reply;
      await takeOut(g.r.id, g.userId);
      return reply.send(await mine(g.userId));
    });

    /** Report someone in the group: their clue goes with the report, and blocking hides you from each other at once. */
    app.post<{ Params: { id: string }; Body: { target?: unknown; reason?: unknown; alsoBlock?: unknown } }>('/v1/groups/:id/report', async (req, reply) => {
      const g = await inRound(req, reply);
      if (!g) return reply;
      const now = ctx.now();
      const them = (await membersOf(db, g.r.id)).find((m) => m.user_id === req.body?.target && m.user_id !== g.userId);
      if (!them) return fail(reply, 'invalid', 'Choose who you are reporting.', { field: 'target' });
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const recent = await db.query<{ n: number | string }>('SELECT count(*) AS n FROM reports WHERE reporter_id = $1 AND created_at > $2', [g.userId, new Date(now.getTime() - HOUR).toISOString()]);
      if (Number(recent[0]?.n ?? 0) >= safety.reportsPerHour) return fail(reply, 'rateLimited', 'You have sent many reports this hour. We have them all; try again a little later.');
      const seen = g.r.status === 'clues' || !them.clue_at ? null : `Group YuhShi clue: ${[them.words, them.photo_id ? `drawing ${them.photo_id}` : null, them.answer ? `(${them.answer})` : null].filter(Boolean).join(' ')}`.slice(0, safety.noteMaxChars);
      await db.transaction(async (tx) => {
        await tx.query('INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [newId('report', now.getTime()), g.userId, them.user_id, 'group', g.r.id, reason.id, seen, reason.queue, now.toISOString()]);
        if (req.body?.alsoBlock === true) {
          await tx.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [g.userId, them.user_id, now.toISOString()]);
          await clearBetween(tx, g.userId, them.user_id);
        }
      });
      await moveOn(ctx, g.r.id);
      return reply.send(await mine(g.userId));
    });
  };
}
