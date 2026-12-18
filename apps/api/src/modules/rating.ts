import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { keepUp, type KeepUpSetting, type KeepUpTarget } from '@yuhshi/registers/keepup';
import { translation as T } from '@yuhshi/registers/translation';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import type { OpResult } from './sync';

/**
 * RATING (owner, 2026-12-17, LOCKED): translation ratings and each person's translation choices, and Keep up settings
 * (LOCKED under RATING). Everything a person changes goes through the outbox (works offline). Ratings are seen only by
 * staff; Keep up settings only by the person: creators never read anyone's setting and get no count.
 */
export const RATING_OPS = new Set(['translation.rated', 'translation.prefs_set', 'keep_up.settings_set']);
const refused = (opId: string, code: string, message: string): OpResult => ({ opId, state: 'failed', code, message });
const LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
const TEXT_KINDS = new Set(T.where);
const TARGETS = new Set(Object.keys(keepUp.targets));

/** Is this translation hidden for everyone (5 or more people called it offensive, not yet fixed)? */
export async function translationHidden(db: Db, kind: string, id: string, to: string): Promise<boolean> {
  return (await db.query("SELECT 1 FROM translation_urgent WHERE text_kind = $1 AND text_id = $2 AND to_lang = $3 AND fixed_at IS NULL AND (SELECT count(*) FROM translation_ratings r WHERE r.text_kind = $1 AND r.text_id = $2 AND r.to_lang = $3 AND r.reason = 'offensive') >= $4", [kind, id, to, T.offensive.hidesForEveryoneFrom])).length > 0;
}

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
  return { level: s.level as KeepUpSetting['level'], kinds, roundUp, where, pausedUntil, liveThroughQuiet: s.liveThroughQuiet === true };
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
