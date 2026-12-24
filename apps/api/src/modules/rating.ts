import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { isPersonSound } from '@yuhshi/registers/push';
import { keepUp, type KeepUpSetting, type KeepUpTarget } from '@yuhshi/registers/keepup';
import { cultureNotesIn, retranslationChecks, translation as T } from '@yuhshi/registers/translation';
import { newId, isId } from '@yuhshi/contracts';
import { notify } from './notifications';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import type { OpResult } from './sync';

/**
 * RATING (owner, 2026-12-17, LOCKED): translation ratings and each person's translation choices, and Keep up settings
 * (LOCKED under RATING). Everything a person changes goes through the outbox (works offline). Ratings are seen only by
 * staff; Keep up settings only by the person: creators never read anyone's setting and get no count.
 */
export const RATING_OPS = new Set(['translation.rated', 'translation.prefs_set', 'translation.mine_set', 'phrasebook.saved', 'phrasebook.removed', 'keep_up.settings_set']);
const refused = (opId: string, code: string, message: string): OpResult => ({ opId, state: 'failed', code, message });
const LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
const TEXT_KINDS = new Set(T.where);
const TARGETS = new Set(Object.keys(keepUp.targets));

/** Is this translation hidden for everyone (5 or more people called it offensive, not yet fixed)? */
export async function translationHidden(db: Db, kind: string, id: string, to: string): Promise<boolean> {
  return (await db.query("SELECT 1 FROM translation_urgent WHERE text_kind = $1 AND text_id = $2 AND to_lang = $3 AND fixed_at IS NULL AND (SELECT count(*) FROM translation_ratings r WHERE r.text_kind = $1 AND r.text_id = $2 AND r.to_lang = $3 AND r.reason = 'offensive') >= $4", [kind, id, to, T.offensive.hidesForEveryoneFrom])).length > 0;
}

/** A writer's own choices (RATING creator choices): translate my words for others (default yes) and words kept as written. */
export type MineChoices = { translate: boolean; keep: string[] };
export async function mineChoices(db: Db, userIds: readonly string[]): Promise<Map<string, MineChoices>> {
  if (!userIds.length) return new Map();
  const rows = await db.query<{ id: string; translation_prefs: { mine?: Partial<MineChoices> } | null }>('SELECT id, translation_prefs FROM users WHERE id = ANY($1)', [[...new Set(userIds)]]);
  return new Map(rows.map((r) => [r.id, { translate: r.translation_prefs?.mine?.translate !== false, keep: r.translation_prefs?.mine?.keep ?? [] }]));
}
const KEEP_MAX = 50;
const PHRASES_MAX = 500;
const KEEP_WORD_MAX = 60;

/** A clean Keep up setting, or null: only the register's levels, kinds, timings and places. */
function cleanSetting(target: KeepUpTarget, v: unknown): KeepUpSetting | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as Record<string, unknown>;
  if (!(keepUp.levels as readonly string[]).includes(s.level as string)) return null;
  const kinds: Record<string, 'now' | 'daily' | 'weekly' | 'off'> = {};
  for (const k of keepUp.targets[target]) {
    const t = (s.kinds as Record<string, unknown> | undefined)?.[k];
    kinds[k] = t === 'now' || t === 'daily' || t === 'weekly' ? t : 'off';
  }
  const roundUp = s.roundUp === 'weekly' ? 'weekly' : 'daily';
  const where = Array.isArray(s.where) ? (s.where.filter((w) => (keepUp.where as readonly string[]).includes(w as string)) as KeepUpSetting['where']) : ['phone', 'app'];
  const pausedUntil = typeof s.pausedUntil === 'string' && !Number.isNaN(Date.parse(s.pausedUntil)) ? new Date(s.pausedUntil).toISOString() : null;
  return { level: s.level as KeepUpSetting['level'], kinds, roundUp, where, pausedUntil, liveThroughQuiet: s.liveThroughQuiet === true, ...(s.liveThroughQuiet === true && isPersonSound(s.sound) ? { sound: s.sound } : {}) };
}

export async function applyRatingOp(ctx: AppContext, tx: Db, userId: string, op: { type: string; subject: string; payload: Record<string, unknown>; opId: string }): Promise<{ refused: OpResult } | { payload: Record<string, unknown> }> {
  const { type, subject, payload, opId } = op;
  const now = ctx.now();
  const no = (code: string, message: string) => ({ refused: refused(opId, code, message) });
  if (subject !== userId) return no('invalid', 'This is kept in your own account.');

  if (type === 'translation.rated') {
    const kind = String(payload.textKind ?? '');
    const id = String(payload.textId ?? '').slice(0, 64);
    const from = String(payload.from ?? '');
    const to = String(payload.to ?? '');
    const stars = Number(payload.stars);
    if (!TEXT_KINDS.has(kind) || !id || !LANG.test(from) || !LANG.test(to)) return no('invalid', 'This translation can’t be rated.');
    if (!Number.isInteger(stars) || stars < T.rating.min || stars > T.rating.max) return no('invalid', 'Choose from 1 to 5 stars.');
    const reason = typeof payload.reason === 'string' && (T.reasons as readonly string[]).includes(payload.reason) ? payload.reason : null;
    const better = typeof payload.better === 'string' ? payload.better.trim().slice(0, T.betterWordingMax) || null : null;
    await tx.query(
      'INSERT INTO translation_ratings (user_id, text_kind, text_id, from_lang, to_lang, stars, reason, better, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (user_id, text_kind, text_id, to_lang) DO UPDATE SET stars = $6, reason = $7, better = $8, at = $9',
      [userId, kind, id, from, to, stars, reason, better, now.toISOString()],
    );
    // "Offensive" goes to the urgent fix queue at once (the reader's own copy is hidden on their device already).
    if (reason === 'offensive') await tx.query('INSERT INTO translation_urgent (text_kind, text_id, to_lang, first_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [kind, id, to, now.toISOString()]);
    return { payload: { textKind: kind } };
  }

  if (type === 'translation.prefs_set') {
    const prefs = (await tx.query<{ translation_prefs: { understood?: string[]; choices?: Record<string, string> } }>('SELECT translation_prefs FROM users WHERE id = $1', [userId]))[0]?.translation_prefs ?? {};
    const next = { understood: prefs.understood ?? [], choices: { ...(prefs.choices ?? {}) } };
    if (typeof payload.lang === 'string' && LANG.test(payload.lang)) {
      const lang = payload.lang.split('-')[0]!;
      if (payload.choice === 'ask' || payload.choice === 'always' || payload.choice === 'never') next.choices[lang] = payload.choice;
    }
    if (Array.isArray(payload.understood)) next.understood = [...new Set(payload.understood.filter((l): l is string => typeof l === 'string' && LANG.test(l)).map((l) => l.split('-')[0]!))].slice(0, 20);
    await tx.query('UPDATE users SET translation_prefs = $2 WHERE id = $1', [userId, JSON.stringify(next)]);
    return { payload: {} };
  }

  if (type === 'translation.mine_set') {
    const prefs = (await tx.query<{ translation_prefs: Record<string, unknown> }>('SELECT translation_prefs FROM users WHERE id = $1', [userId]))[0]?.translation_prefs ?? {};
    const was = (prefs.mine ?? {}) as Partial<MineChoices>;
    const keep = Array.isArray(payload.keep)
      ? [...new Set(payload.keep.filter((k): k is string => typeof k === 'string').map((k) => k.replace(/\s+/g, ' ').trim().slice(0, KEEP_WORD_MAX)).filter(Boolean))].slice(0, KEEP_MAX)
      : (was.keep ?? []);
    const mine: MineChoices = { translate: typeof payload.translate === 'boolean' ? payload.translate : was.translate !== false, keep };
    await tx.query('UPDATE users SET translation_prefs = $2 WHERE id = $1', [userId, JSON.stringify({ ...prefs, mine })]);
    // A changed list of kept words means old translations of this person's words are made again when next asked.
    if (JSON.stringify(keep) !== JSON.stringify(was.keep ?? [])) {
      await tx.query("UPDATE comment_translations SET source = '' WHERE comment_id IN (SELECT id FROM video_comments WHERE user_id = $1)", [userId]);
      await tx.query("UPDATE chat_translations SET source = '' WHERE message_id IN (SELECT id FROM chat_messages WHERE sender_id = $1)", [userId]);
    }
    return { payload: {} };
  }

  if (type === 'phrasebook.saved') {
    const id = String(payload.id ?? '');
    const original = String(payload.original ?? '').trim().slice(0, 200);
    const meaning = String(payload.meaning ?? '').trim().slice(0, 300);
    const from = String(payload.from ?? '');
    const to = String(payload.to ?? '');
    if (!isId(id, 'phrase') || !original || !meaning || !LANG.test(from) || !LANG.test(to)) return no('invalid', 'This phrase can’t be saved.');
    const note = typeof payload.note === 'string' && cultureNotesIn(original).some((n) => n.id === payload.note) ? payload.note : null;
    const n = (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM saved_phrases WHERE user_id = $1', [userId]))[0]!.n;
    if (n >= PHRASES_MAX) return no('invalid', `You can keep up to ${PHRASES_MAX} phrases. Remove one to save another.`);
    await tx.query('INSERT INTO saved_phrases (id, user_id, original, from_lang, meaning, to_lang, note, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING', [id, userId, original, from, meaning, to, note, now.toISOString()]);
    return { payload: {} };
  }

  if (type === 'phrasebook.removed') {
    await tx.query('DELETE FROM saved_phrases WHERE id = $1 AND user_id = $2', [String(payload.id ?? ''), userId]);
    return { payload: {} };
  }

  if (type === 'keep_up.settings_set') {
    const target = String(payload.target ?? '') as KeepUpTarget;
    const id = String(payload.targetId ?? '').slice(0, 64);
    if (!TARGETS.has(target) || !id) return no('invalid', 'Choose what you keep up with.');
    const setting = cleanSetting(target, payload.setting);
    if (!setting) return no('invalid', 'Choose how much you want to hear.');
    if (setting.liveThroughQuiet) {
      // Teen accounts arrive with their own age band; until then every account here is an adult (age-checked).
      const teen = false;
      const chosen = (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM keep_up_settings WHERE user_id = $1 AND (setting->>'liveThroughQuiet')::boolean AND NOT (target_kind = $2 AND target_id = $3)", [userId, target, id]))[0]!.n;
      if (teen) return no('forbidden', 'Live through quiet hours isn’t available on teen accounts.');
      if (chosen >= keepUp.liveThroughQuiet.max) return no('invalid', `Live can come through quiet hours for up to ${keepUp.liveThroughQuiet.max}.`);
    }
    await tx.query('INSERT INTO keep_up_settings (user_id, target_kind, target_id, setting, updated_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, target_kind, target_id) DO UPDATE SET setting = $4, updated_at = $5', [userId, target, id, JSON.stringify(setting), now.toISOString()]);
    // Only the kind of thing is in the log, never which setting.
    return { payload: { target } };
  }
  return no('invalid', 'Unknown step.');
}

export function ratingModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const db = ctx.db;
    // Your own translation choices (never translate from …, languages you understand).
    app.get('/v1/me/translation-prefs', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const p = (await db.query<{ translation_prefs: { understood?: string[]; choices?: Record<string, string> } }>('SELECT translation_prefs FROM users WHERE id = $1', [userId]))[0]?.translation_prefs ?? {};
      return reply.send({ ok: true, understood: p.understood ?? [], choices: p.choices ?? {} });
    });

    // Your own words: translate them for others or not, the words kept as written, and the languages they were shown
    // in (privately, never a count; RATING creator choices).
    app.get('/v1/me/translation-mine', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const mine = (await mineChoices(db, [userId])).get(userId) ?? { translate: true, keep: [] };
      const shown = await db.query<{ lang: string }>('SELECT t.lang FROM comment_translations t JOIN video_comments c ON c.id = t.comment_id WHERE c.user_id = $1 UNION SELECT t.lang FROM chat_translations t JOIN chat_messages m ON m.id = t.message_id WHERE m.sender_id = $1 ORDER BY lang', [userId]);
      return reply.send({ ok: true, ...mine, shownIn: shown.map((r) => r.lang) });
    });

    // Your own phrases (Tap a word, Learn this phrase): newest first; seen by no one else.
    app.get('/v1/me/phrases', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await db.query<{ id: string; original: string; from_lang: string; meaning: string; to_lang: string; note: string | null; at: string | Date }>('SELECT id, original, from_lang, meaning, to_lang, note, at FROM saved_phrases WHERE user_id = $1 ORDER BY at DESC LIMIT 500', [userId]);
      return reply.send({ ok: true, phrases: rows.map((r) => ({ id: r.id, original: r.original, from: r.from_lang, meaning: r.meaning, to: r.to_lang, note: r.note, at: new Date(r.at).toISOString() })) });
    });

    // Tap a word: its meaning in the reader's language, and a culture note when it carries local meaning. Only through
    // YuhShi's own translation engine; nothing without one.
    app.post<{ Body: { words?: unknown; from?: unknown; to?: unknown } }>('/v1/translate/word', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const words = typeof req.body?.words === 'string' ? req.body.words.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
      const from = typeof req.body?.from === 'string' && LANG.test(req.body.from) ? req.body.from : null;
      const to = typeof req.body?.to === 'string' && LANG.test(req.body.to) ? req.body.to : null;
      if (!words || !to) return fail(reply, 'invalid', 'Choose a word.');
      const notes = cultureNotesIn(words).map((n) => ({ id: n.id, place: n.place }));
      const engine = ctx.providers.translate;
      if (!engine) return reply.send({ ok: true, meaning: null, notes });
      try {
        return reply.send({ ok: true, meaning: await engine.translate(words, from, to), notes });
      } catch {
        return fail(reply, 'unavailable', 'The meaning isn’t available right now. Try again soon.');
      }
    });

    // Your own Keep up settings; the creator side has no route at all.
    app.get('/v1/me/keep-up-settings', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await db.query<{ target_kind: string; target_id: string; setting: KeepUpSetting }>('SELECT target_kind, target_id, setting FROM keep_up_settings WHERE user_id = $1', [userId]);
      return reply.send({ ok: true, settings: rows.map((r) => ({ target: r.target_kind, targetId: r.target_id, setting: r.setting })) });
    });

    // Staff: ratings by language pair and kind of text, lowest first; groups under 5 hidden; reasons as totals.
    app.get('/internal/v1/translation/ratings', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, 'translation');
      if (!staff) return reply;
      const rows = await db.query<{ from_lang: string; to_lang: string; text_kind: string; n: number; average: number; offensive: number }>(
        "SELECT from_lang, to_lang, text_kind, count(*)::int AS n, round(avg(stars)::numeric, 1)::float AS average, count(*) FILTER (WHERE reason = 'offensive')::int AS offensive FROM translation_ratings GROUP BY from_lang, to_lang, text_kind HAVING count(*) >= $1 ORDER BY avg(stars), count(*) DESC",
        [T.rating.groupsFrom],
      );
      // The urgent fix queue: translations someone called offensive, not yet fixed (oldest first). No names, never who.
      const urgent = await db.query<{ text_kind: string; text_id: string; to_lang: string; first_at: string }>('SELECT text_kind, text_id, to_lang, first_at FROM translation_urgent WHERE fixed_at IS NULL ORDER BY first_at LIMIT 100');
      return reply.send({
        ok: true,
        pairs: rows.map((r) => ({ from: r.from_lang, to: r.to_lang, kind: r.text_kind, n: r.n, average: r.average, offensive: r.offensive })),
        urgent: urgent.map((u) => ({ kind: u.text_kind, id: u.text_id, to: u.to_lang, since: new Date(u.first_at).toISOString() })),
      });
    });

    // Marked fixed once a corrected translation passed testing (the retranslate job calls this too).
    app.post<{ Body: { textKind?: unknown; textId?: unknown; to?: unknown } }>('/internal/v1/translation/fixed', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, 'translation');
      if (!staff) return reply;
      if (typeof req.body?.textKind !== 'string' || typeof req.body?.textId !== 'string' || typeof req.body?.to !== 'string') return fail(reply, 'invalid', 'Say which translation.');
      await db.query('UPDATE translation_urgent SET fixed_at = $4 WHERE text_kind = $1 AND text_id = $2 AND to_lang = $3', [req.body.textKind, req.body.textId, req.body.to, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });
  };
}

/**
 * RATING, improvement 7 and 15: a translated comment that 5 or more people rated low since it was made is translated
 * again and checked (`retranslationChecks`: not empty, changed, nothing kept as written lost, a length that fits). Only
 * a passing one replaces it; then the people who rated it low get a quiet "Translation improved" dot and the line
 * says "Improved" to them. Offensive reports stay in the urgent queue until staff mark them fixed. Runs every hour.
 */
export async function retranslateSweep(ctx: AppContext): Promise<{ checked: number; improved: number }> {
  const engine = ctx.providers.translate;
  if (!engine) return { checked: 0, improved: 0 };
  const now = ctx.now();
  const due = await ctx.db.query<{ text_id: string; to_lang: string; words: string; source: string; lang: string | null; user_id: string; video_id: string; made: string | Date }>(
    `SELECT t.comment_id AS text_id, t.lang AS to_lang, t.words, t.source, c.lang, c.user_id, c.video_id, COALESCE(t.improved_at, t.at) AS made
       FROM comment_translations t JOIN video_comments c ON c.id = t.comment_id
      WHERE c.status = 'shown' AND t.source = c.words
        AND (SELECT count(*) FROM translation_ratings r WHERE r.text_kind = 'comments' AND r.text_id = t.comment_id AND r.to_lang = t.lang AND r.stars <= $1 AND r.at >= COALESCE(t.improved_at, t.at)) >= $2
      LIMIT 50`,
    [T.rating.lowUpTo, T.retranslate.lowRatingsFrom],
  );
  let improved = 0;
  for (const d of due) {
    const mine = (await mineChoices(ctx.db, [d.user_id])).get(d.user_id);
    if (mine && !mine.translate) continue;
    let after: string;
    try {
      after = await engine.translate(d.source, d.lang && d.lang !== 'und' ? d.lang : null, d.to_lang, mine?.keep ?? []);
    } catch {
      continue;
    }
    if (retranslationChecks({ original: d.source, before: d.words, after, keep: mine?.keep ?? [] }).length) continue;
    await ctx.db.query('UPDATE comment_translations SET words = $3, improved_at = $4 WHERE comment_id = $1 AND lang = $2', [d.text_id, d.to_lang, after, now.toISOString()]);
    const raters = await ctx.db.query<{ user_id: string }>("SELECT user_id FROM translation_ratings WHERE text_kind = 'comments' AND text_id = $1 AND to_lang = $2 AND stars <= $3", [d.text_id, d.to_lang, T.rating.lowUpTo]);
    for (const r of raters) await notify(ctx.db, { userId: r.user_id, kind: 'translation-improved', subject: d.text_id, link: { videoId: d.video_id, commentId: d.text_id }, now });
    improved++;
  }
  const messages = await retranslateMessages(ctx, engine);
  return { checked: due.length + messages.checked, improved: improved + messages.improved };
}

/**
 * The same for YuhChat. A chat has one reader, so one low rating is every reader's: the words are made again once, and
 * only a version that passes the checks replaces them. Nobody at YuhShi reads the message.
 */
async function retranslateMessages(ctx: AppContext, engine: NonNullable<AppContext['providers']['translate']>): Promise<{ checked: number; improved: number }> {
  const now = ctx.now();
  const due = await ctx.db.query<{ message_id: string; to_lang: string; words: string; source: string; lang: string | null; sender_id: string; user_id: string }>(
    `SELECT t.message_id, t.lang AS to_lang, t.words, t.source, m.lang, m.sender_id, r.user_id
       FROM chat_translations t JOIN chat_messages m ON m.id = t.message_id
       JOIN translation_ratings r ON r.text_kind = 'messages' AND r.text_id = t.message_id AND r.to_lang = t.lang
      WHERE m.removed_at IS NULL AND t.source = m.words AND r.stars <= $1 AND r.at >= COALESCE(t.looked_at, t.at)
      LIMIT 50`,
    [T.rating.lowUpTo],
  );
  let improved = 0;
  for (const d of due) {
    const mine = (await mineChoices(ctx.db, [d.sender_id])).get(d.sender_id);
    let after = '';
    try {
      if (!mine || mine.translate) after = await engine.translate(d.source, d.lang && d.lang !== 'und' ? d.lang : null, d.to_lang, mine?.keep ?? []);
    } catch {
      continue; // The translator is away: tried again in the next hour.
    }
    const better = !retranslationChecks({ original: d.source, before: d.words, after, keep: mine?.keep ?? [] }).length;
    await ctx.db.query('UPDATE chat_translations SET looked_at = $3, words = $4, improved_at = COALESCE($5, improved_at) WHERE message_id = $1 AND lang = $2', [d.message_id, d.to_lang, now.toISOString(), better ? after : d.words, better ? now.toISOString() : null]);
    if (!better) continue;
    await notify(ctx.db, { userId: d.user_id, kind: 'translation-improved', subject: d.message_id, link: { chatWith: d.sender_id }, now });
    improved++;
  }
  return { checked: due.length, improved };
}

/** Whether this reader rated a translation low before it was improved (the line then says "Improved"). */
export async function improvedFor(db: Db, userId: string, textId: string, to: string, kind: 'comments' | 'messages' = 'comments'): Promise<boolean> {
  const [table, id] = kind === 'messages' ? ['chat_translations', 'message_id'] : ['comment_translations', 'comment_id'];
  return (await db.query(`SELECT 1 FROM ${table} t JOIN translation_ratings r ON r.text_kind = $5 AND r.text_id = t.${id} AND r.to_lang = t.lang WHERE t.${id} = $1 AND t.lang = $2 AND t.improved_at IS NOT NULL AND r.user_id = $3 AND r.stars <= $4 AND r.at < t.improved_at`, [textId, to, userId, T.rating.lowUpTo, kind])).length > 0;
}
