import type { FastifyInstance } from 'fastify';
import { safety } from '@yuhshi/registers';
import { sizeFor } from '@yuhshi/scan';
import { removePictureFiles, showPicture, sizeKey, widths, type PhotoRow } from './photos';
import { serveStored } from '../large-files';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';

/**
 * Console, Pictures (Image Upload Criteria Framework, "held for a person"): profile and cover photos, pictures and
 * short videos in YuhShis, YuhComments, events and lives that a check wasn't sure of. Staff see the picture, why it was
 * held and where it is, never whose it is, and never their own. Pictures in YuhChat never come here: staff read
 * messages only after a report. Ads, shops and portfolios keep their own desks.
 */
const iso = (v: string | Date) => new Date(v).toISOString();
type Held = { id: string; owner: string; what: 'picture' | 'video'; kind: string; rule: string | null; found: string[] | null; at: string | Date };
const HELD = `SELECT id, user_id AS owner, 'picture' AS what, kind, rule, found, created_at AS at FROM profile_photos WHERE status = 'held' AND kind <> 'ad'
  UNION ALL SELECT id, owner_id, 'video', CASE WHEN video_id IS NULL THEN 'exchange' ELSE 'comment' END, rule, found, stored_at FROM media_items WHERE status = 'held' AND kind = 'video' AND deleted_at IS NULL`;

export function picturesDeskModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const one = async (id: string) => (await db.query<Held>(`SELECT * FROM (${HELD}) h WHERE id = $1`, [id]))[0] ?? null;
    app.get('/internal/v1/pictures', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const rows = await db.query<Held>(`SELECT * FROM (${HELD}) h WHERE owner <> $1 ORDER BY at LIMIT 100`, [me]);
      return reply.header('cache-control', 'no-store').send({ ok: true, items: rows.map((r) => ({ id: r.id, what: r.what, kind: r.kind, rule: r.rule, found: r.found ?? [], at: iso(r.at) })) });
    });
    app.get<{ Params: { id: string } }>('/internal/v1/pictures/:id/file', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const h = await one(req.params.id);
      const none = () => fail(reply, 'notFound', 'There is nothing here.');
      if (!h || h.owner === me) return none();
      reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex, noimageindex');
      if (h.what === 'video') {
        const m = (await db.query<{ storage_key: string; content_type: string }>('SELECT storage_key, content_type FROM media_items WHERE id = $1', [h.id]))[0];
        return (m && (await serveStored(req, reply, ctx.files, m.storage_key, m.content_type))) ?? none();
      }
      const p = (await db.query<PhotoRow>('SELECT id, user_id, kind, file_key, sizes FROM profile_photos WHERE id = $1', [h.id]))[0];
      const file = p?.file_key ? await ctx.files.get(sizeKey(p.file_key, sizeFor(widths(p), 1280))) : null;
      return file ? reply.header('content-type', file.contentType).send(Buffer.from(file.bytes)) : none();
    });
    app.post<{ Params: { id: string }; Body: { did?: unknown; rule?: unknown } }>('/internal/v1/pictures/:id', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const did = req.body?.did;
      const rule = typeof req.body?.rule === 'string' && safety.guidelines.some((g) => g.id === req.body.rule) ? req.body.rule : null;
      if (did !== 'show' && did !== 'refuse') return fail(reply, 'invalid', 'Choose what to do.', { field: 'did' });
      if (did === 'refuse' && !rule) return fail(reply, 'invalid', 'Choose the Community Guideline it breaks.', { field: 'rule' });
      const h = await one(req.params.id);
      if (!h) return fail(reply, 'conflict', 'This one has moved on. Load the page again.');
      if (h.owner === me) return fail(reply, 'forbidden', 'Someone else has to look at your own picture.');
      const at = ctx.now().toISOString();
      const table = h.what === 'video' ? 'media_items' : 'profile_photos';
      // Two people at once: only the first decision counts.
      const taken = did === 'show'
        ? await db.query(`UPDATE ${table} SET status = 'shown', rule = NULL, reviewed_by = $2, checked_at = $3 WHERE id = $1 AND status = 'held' RETURNING id`, [h.id, me, at])
        : await db.query(`UPDATE ${table} SET status = 'refused', reason = $4, rule = $5, reviewed_by = $2, checked_at = $3 WHERE id = $1 AND status = 'held' RETURNING id`, [h.id, me, at, h.found?.[0] ?? null, rule]);
      if (!taken.length) return fail(reply, 'conflict', 'Someone else has just decided this one.');
      if (h.what === 'video') {
        if (did === 'refuse') {
          const m = (await db.query<{ storage_key: string }>('UPDATE media_items SET deleted_at = $2 WHERE id = $1 RETURNING storage_key', [h.id, at]))[0];
          if (m) await ctx.files.remove(m.storage_key);
        }
      } else {
        const p = (await db.query<PhotoRow>('SELECT id, user_id, kind, file_key, sizes FROM profile_photos WHERE id = $1', [h.id]))[0]!;
        if (did === 'show') await showPicture(ctx, p);
        else await removePictureFiles(ctx, p);
      }
      return reply.send({ ok: true });
    });
  };
}
