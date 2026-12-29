/**
 * YuhMeet and YuhSpotlight (MVP2, owner 2026-12-16; registers/meet.v1.json).
 *
 * YuhMeet lists only people who chose to be shown, who are age-checked and finished signing up, never the viewer,
 * never anyone blocked either way, restricted or frozen. No counts, popularity or ranks: shared interests first, then a
 * fresh order each day. Never the real name (L19).
 *
 * YuhSpotlight: staff choose a posted video with a reason, the creator is asked, and it shows only after their yes,
 * until they take it out.
 */
import { isHere } from '../profile-mode';
import type { FastifyInstance } from 'fastify';
import { isId } from '@yuhshi/contracts';
import { isCountryCode } from '@yuhshi/geo';
import { languageCodes } from '@yuhshi/registers';
import { cleanInterests, INTEREST_IDS, meet, meetOrder } from '@yuhshi/registers/meet';
import { labelsForText } from '@yuhshi/scan';
import { requireUser } from '../auth';
import { notAway } from '../kindly';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { notify } from './notifications';

const M = meet.meet;
const offPlatform = (text: string) => labelsForText(text).some((l) => l === 'contact-details' || l === 'payment-details' || l === 'sensitive-numbers');

type MeetRow = { id: string; display_name: string | null; country: string | null; languages: string[]; interests: string[]; meet_intro: string | null; name: string | null };

export function meetModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    // Your own YuhMeet settings.
    app.get('/v1/me/meet', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const u = (await ctx.db.query<{ meet_visible: boolean; interests: string[]; meet_intro: string | null }>('SELECT meet_visible, interests, meet_intro FROM users WHERE id = $1', [userId]))[0];
      return reply.send({ ok: true, visible: u?.meet_visible ?? false, interests: u?.interests ?? [], intro: u?.meet_intro ?? '' });
    });

    app.put<{ Body: { visible?: unknown; interests?: unknown; intro?: unknown } }>('/v1/me/meet', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const b = req.body ?? {};
      const sets: string[] = [];
      const values: unknown[] = [userId];
      if (b.visible !== undefined) {
        if (typeof b.visible !== 'boolean') return fail(reply, 'invalid', 'Choose whether to be shown in YuhMeet.', { field: 'visible' });
        if (b.visible) {
          const u = (await ctx.db.query<{ age_checked_at: string | null }>('SELECT age_checked_at FROM users WHERE id = $1', [userId]))[0];
          if (!u?.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first: YuhMeet is for adults.', { field: 'visible' });
        }
        values.push(b.visible);
        sets.push(`meet_visible = $${values.length}`);
      }
      if (b.interests !== undefined) {
        if (!Array.isArray(b.interests)) return fail(reply, 'invalid', 'Choose your interests from the list.', { field: 'interests' });
        if (b.interests.length > M.interestsMax) return fail(reply, 'invalid', `Choose up to ${M.interestsMax} interests.`, { field: 'interests' });
        values.push(cleanInterests(b.interests));
        sets.push(`interests = $${values.length}`);
      }
      if (b.intro !== undefined) {
        const intro = typeof b.intro === 'string' ? b.intro.trim() : '';
        if ([...intro].length > M.introMax) return fail(reply, 'invalid', `Keep your intro under ${M.introMax} characters.`, { field: 'intro' });
        if (offPlatform(intro)) return fail(reply, 'invalid', 'Your intro can’t share phone numbers, addresses, other apps or payment details. People meet you on YuhShi.', { field: 'intro' });
        values.push(intro || null);
        sets.push(`meet_intro = $${values.length}`);
      }
      if (sets.length) await ctx.db.query(`UPDATE users SET ${sets.join(', ')} WHERE id = $1`, values);
      return reply.send({ ok: true });
    });

    // The people to meet, filtered by country, language or interest.
    app.get<{ Querystring: { country?: string; language?: string; interest?: string } }>('/v1/meet', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const country = req.query.country ? String(req.query.country).toUpperCase() : null;
      if (country !== null && !isCountryCode(country)) return fail(reply, 'invalid', 'Choose a country from the list.', { field: 'country' });
      const language = req.query.language ? String(req.query.language) : null;
      if (language !== null && !languageCodes.includes(language)) return fail(reply, 'invalid', 'Choose a language from the list.', { field: 'language' });
      const interest = req.query.interest ? String(req.query.interest) : null;
      if (interest !== null && !INTEREST_IDS.includes(interest)) return fail(reply, 'invalid', 'Choose an interest from the list.', { field: 'interest' });
      const now = ctx.now().toISOString();
      const rows = await ctx.db.query<MeetRow>(
        `SELECT u.id, u.display_name, u.country, u.languages, u.interests, u.meet_intro, n.name
           FROM users u LEFT JOIN usernames n ON n.owner_id = u.id AND n.status = 'current'
          WHERE u.meet_visible AND u.id <> $1 AND u.age_checked_at IS NOT NULL AND u.signup_completed_at IS NOT NULL
            AND u.frozen_at IS NULL AND (u.restricted_until IS NULL OR u.restricted_until < $2)
            AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $1))
            AND ${notAway('$1', 'u.id')}
            AND ${isHere('u.id')}
            AND ($3::text IS NULL OR u.country = $3)
            AND ($4::text IS NULL OR $4 = ANY(u.languages))
            AND ($5::text IS NULL OR $5 = ANY(u.interests))
          LIMIT 500`,
        [userId, now, country, language, interest],
      );
      const me = (await ctx.db.query<{ interests: string[]; meet_visible: boolean }>('SELECT interests, meet_visible FROM users WHERE id = $1', [userId]))[0];
      const people = meetOrder(
        rows.map((r) => ({ userId: r.id, displayName: r.display_name, username: r.name, country: r.country, languages: r.languages, interests: r.interests, intro: r.meet_intro })),
        me?.interests ?? [],
        now.slice(0, 10),
      ).slice(0, M.pageSize);
      return reply.send({ ok: true, people, youAreShown: me?.meet_visible ?? false });
    });

    // YuhSpotlight: whether there is anything to play (never how much).
    app.get('/v1/spotlight', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const r = await ctx.db.query("SELECT 1 FROM spotlight s JOIN video_posts v ON v.id = s.video_id WHERE s.answer = 'yes' AND s.removed_at IS NULL AND v.status = 'posted' AND v.visibility = 'everyone' LIMIT 1");
      return reply.send({ ok: true, available: r.length > 0 });
    });

    // Staff with the content role choose a posted, public video with a reason; the creator is asked.
    app.post<{ Body: { videoId?: unknown; reason?: unknown } }>('/internal/v1/spotlight', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const videoId = typeof req.body?.videoId === 'string' ? req.body.videoId : '';
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      if (!isId(videoId, 'video')) return fail(reply, 'invalid', 'Choose a video.', { field: 'videoId' });
      if (!reason) return fail(reply, 'invalid', 'Say why it is meaningful.', { field: 'reason' });
      const v = (await ctx.db.query<{ owner_id: string; status: string; visibility: string }>('SELECT owner_id, status, visibility FROM video_posts WHERE id = $1', [videoId]))[0];
      if (!v || v.status !== 'posted' || v.visibility !== 'everyone') return fail(reply, 'invalid', 'Only posted, public videos can be in YuhSpotlight.', { field: 'videoId' });
      const now = ctx.now();
      const added = await ctx.db.query('INSERT INTO spotlight (video_id, chosen_by, reason, asked_at) VALUES ($1, $2, $3, $4) ON CONFLICT (video_id) DO NOTHING RETURNING video_id', [videoId, staffId, reason, now.toISOString()]);
      if (added.length) await notify(ctx.db, { userId: v.owner_id, kind: 'spotlight', subject: videoId, link: { videoId }, now });
      return reply.send({ ok: true, asked: added.length > 0 });
    });

    // What staff have chosen, newest first, with each creator's answer (never view counts).
    app.get('/internal/v1/spotlight', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const rows = await ctx.db.query<{ video_id: string; title: string | null; name: string | null; reason: string; asked_at: string | Date; answer: string | null; removed_at: string | Date | null }>(
        `SELECT s.video_id, v.title, n.name, s.reason, s.asked_at, s.answer, s.removed_at
           FROM spotlight s JOIN video_posts v ON v.id = s.video_id
           LEFT JOIN usernames n ON n.owner_id = v.owner_id AND n.status = 'current'
          ORDER BY s.asked_at DESC LIMIT 100`,
      );
      const iso = (d: string | Date | null) => (d === null ? null : new Date(d).toISOString());
      return reply.send({ ok: true, items: rows.map((r) => ({ videoId: r.video_id, title: r.title, creator: r.name, reason: r.reason, askedAt: iso(r.asked_at), state: r.removed_at ? 'out' : (r.answer ?? 'asked') })) });
    });

    // The creator's answer: yes shows it, no or out takes it away, at any time.
    app.post<{ Params: { id: string }; Body: { answer?: unknown } }>('/v1/videos/:id/spotlight', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const answer = req.body?.answer;
      if (answer !== 'yes' && answer !== 'no' && answer !== 'out') return fail(reply, 'invalid', 'Choose yes or no.', { field: 'answer' });
      const s = (await ctx.db.query<{ owner_id: string }>('SELECT v.owner_id FROM spotlight s JOIN video_posts v ON v.id = s.video_id WHERE s.video_id = $1', [req.params.id]))[0];
      if (!s || s.owner_id !== userId) return fail(reply, 'notFound', 'That video isn’t waiting for YuhSpotlight.');
      const now = ctx.now().toISOString();
      if (answer === 'out') await ctx.db.query('UPDATE spotlight SET removed_at = $2 WHERE video_id = $1', [req.params.id, now]);
      else await ctx.db.query('UPDATE spotlight SET answer = $2, answered_at = $3, removed_at = NULL WHERE video_id = $1', [req.params.id, answer, now]);
      return reply.send({ ok: true });
    });
  };
}
