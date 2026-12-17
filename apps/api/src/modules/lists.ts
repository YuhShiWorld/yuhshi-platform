import type { FastifyInstance } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { labelsForText } from '@yuhshi/scan';
import { video } from '@yuhshi/registers/video';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { item, maySee, people, postFor, withCodes, type Post } from './posts';
import { blockedEitherWay } from './safety';
import type { OpResult } from './sync';

/**
 * Save to a list (owner, 2026-12-17: "option to save to lists for later like Favourite, etc option to create your
 * List, also make it public or private"). Everyone has Watch later (always private) and Favourites; people make their
 * own lists, public or private. Saving never tells the creator and adds to no public number. A public list shows on
 * the person's profile, and others see only the videos in it they may see. Names stay in the list, never in the log.
 */
const L = video.lists;
const BUILT_IN = L.builtIn.map((b) => b.kind) as readonly string[];
export type ListKind = 'later' | 'favourites' | 'own';
type ListRow = { id: string; owner_id: string; kind: ListKind; name: string | null; visibility: 'private' | 'public'; updated_at: string | Date };

export const LIST_OPS = new Set(['list.created', 'list.changed', 'list.deleted', 'list.saved', 'list.unsaved']);

const offPlatform = (text: string) => labelsForText(text).some((l) => l === 'contact-details' || l === 'payment-details' || l === 'sensitive-numbers');
const refused = (opId: string, code: string, message: string): OpResult => ({ opId, state: 'failed', code, message });
const canBePublic = (kind: ListKind) => kind === 'own' || (L.builtIn.find((b) => b.kind === kind)?.canBePublic ?? false);

/** A clean list name, or the reason it can't be used. */
export function listNameProblem(raw: unknown): { name: string } | { problem: string } {
  const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (!name) return { problem: 'Give the list a name.' };
  if ([...name].length > L.nameMaxChars) return { problem: `Keep the name under ${L.nameMaxChars} characters.` };
  if (offPlatform(name)) return { problem: 'List names can’t share phone numbers, addresses, other apps or payment details.' };
  return { name };
}

/** A person's list by its id, or a built-in one by its kind (made the first time it is used). */
async function listFor(tx: Db, userId: string, ref: string, now: Date, make: boolean): Promise<ListRow | null> {
  if (BUILT_IN.includes(ref)) {
    const found = (await tx.query<ListRow>('SELECT * FROM saved_lists WHERE owner_id = $1 AND kind = $2 AND deleted_at IS NULL', [userId, ref]))[0];
    if (found || !make) return found ?? null;
    const id = newId('savedList', now.getTime());
    await tx.query("INSERT INTO saved_lists (id, owner_id, kind, visibility, created_at, updated_at) VALUES ($1, $2, $3, 'private', $4, $4)", [id, userId, ref, now.toISOString()]);
    return (await tx.query<ListRow>('SELECT * FROM saved_lists WHERE id = $1', [id]))[0]!;
  }
  if (!isId(ref, 'savedList')) return null;
  return (await tx.query<ListRow>('SELECT * FROM saved_lists WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL', [ref, userId]))[0] ?? null;
}

async function ageChecked(tx: Db, userId: string): Promise<boolean> {
  return Boolean((await tx.query<{ age_checked_at: string | null }>('SELECT age_checked_at FROM users WHERE id = $1', [userId]))[0]?.age_checked_at);
}

/** Applies a list change inside the sync transaction; the payload kept in the log names no list and no words. */
export async function applyListOp(ctx: AppContext, tx: Db, userId: string, op: { type: string; subject: string; payload: Record<string, unknown>; opId: string }): Promise<{ refused: OpResult } | { payload: Record<string, unknown> }> {
  const { type, subject, payload, opId } = op;
  const now = ctx.now();
  const no = (code: string, message: string) => ({ refused: refused(opId, code, message) });
  if (subject !== userId) return no('invalid', 'Lists are kept in your own account.');
  const ref = typeof payload.list === 'string' ? payload.list : '';
  const visibility = payload.visibility === 'public' ? 'public' : payload.visibility === 'private' ? 'private' : null;
  if (visibility === 'public' && !(await ageChecked(tx, userId))) return no('forbidden', 'Finish the age check to make a list public.');

  if (type === 'list.created') {
    if (!isId(ref, 'savedList')) return no('invalid', 'This list has no valid ID.');
    if (await listFor(tx, userId, ref, now, false)) return { payload: {} };
    const n = (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM saved_lists WHERE owner_id = $1 AND deleted_at IS NULL', [userId]))[0]!.n;
    if (n >= L.maxLists) return no('invalid', `You can have up to ${L.maxLists} lists. Delete one to make another.`);
    const name = listNameProblem(payload.name);
    if ('problem' in name) return no('invalid', name.problem);
    await tx.query('INSERT INTO saved_lists (id, owner_id, kind, name, visibility, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $6)', [ref, userId, 'own', name.name, visibility ?? 'private', now.toISOString()]);
    return { payload: { visibility: visibility ?? 'private' } };
  }

  const list = await listFor(tx, userId, ref, now, type === 'list.saved' || type === 'list.changed');
  if (!list) return no('notFound', 'This list isn’t there any more.');

  if (type === 'list.changed') {
    const sets: string[] = [];
    const values: unknown[] = [list.id];
    if (payload.name !== undefined) {
      if (list.kind !== 'own') return no('invalid', 'Watch later and Favourites keep their names.');
      const name = listNameProblem(payload.name);
      if ('problem' in name) return no('invalid', name.problem);
      values.push(name.name);
      sets.push(`name = $${values.length}`);
    }
    if (visibility) {
      if (visibility === 'public' && !canBePublic(list.kind)) return no('invalid', 'Watch later is always private.');
      values.push(visibility);
      sets.push(`visibility = $${values.length}`);
    }
    if (!sets.length) return no('invalid', 'Nothing to change.');
    values.push(now.toISOString());
    await tx.query(`UPDATE saved_lists SET ${sets.join(', ')}, updated_at = $${values.length} WHERE id = $1`, values);
    return { payload: visibility ? { visibility } : {} };
  }
  if (type === 'list.deleted') {
    if (list.kind !== 'own') return no('invalid', 'Watch later and Favourites can be emptied, not deleted.');
    await tx.query('DELETE FROM saved_list_items WHERE list_id = $1', [list.id]);
    await tx.query('UPDATE saved_lists SET deleted_at = $2, updated_at = $2 WHERE id = $1', [list.id, now.toISOString()]);
    return { payload: {} };
  }

  const videoId = typeof payload.video === 'string' ? payload.video : '';
  if (type === 'list.unsaved') {
    await tx.query('DELETE FROM saved_list_items WHERE list_id = $1 AND video_id = $2', [list.id, videoId]);
    await tx.query('UPDATE saved_lists SET updated_at = $2 WHERE id = $1', [list.id, now.toISOString()]);
    return { payload: {} };
  }
  // list.saved
  const v = await postFor(tx, videoId);
  if (!v || !(L.formats as readonly string[]).includes(v.format) || !(await maySee(tx, userId, v))) return no('notFound', 'This video isn’t available.');
  const n = (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM saved_list_items WHERE list_id = $1', [list.id]))[0]!.n;
  if (n >= L.maxItems) return no('invalid', `A list holds up to ${L.maxItems} videos.`);
  await tx.query('INSERT INTO saved_list_items (list_id, video_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [list.id, videoId, now.toISOString()]);
  await tx.query('UPDATE saved_lists SET updated_at = $2 WHERE id = $1', [list.id, now.toISOString()]);
  return { payload: {} };
}

type ListOut = { id: string; kind: ListKind; name: string | null; visibility: 'private' | 'public'; count: number; cover: string | null; updatedAt: string };

/** Lists as one person may see them: the owner all of theirs (built-ins first), others only public ones. */
async function listsOf(db: Db, ownerId: string, viewerId: string): Promise<ListOut[]> {
  const mine = ownerId === viewerId;
  const rows = await db.query<ListRow>(`SELECT * FROM saved_lists WHERE owner_id = $1 AND deleted_at IS NULL ${mine ? '' : "AND visibility = 'public'"} ORDER BY CASE kind WHEN 'later' THEN 0 WHEN 'favourites' THEN 1 ELSE 2 END, updated_at DESC LIMIT $2`, [ownerId, L.maxLists]);
  const out: ListOut[] = [];
  for (const r of rows) {
    const videos = await visibleItems(db, r.id, viewerId, 100);
    out.push({ id: r.kind === 'own' ? r.id : r.kind, kind: r.kind, name: r.name, visibility: r.visibility, count: videos.length, cover: videos[0]?.id ?? null, updatedAt: new Date(r.updated_at).toISOString() });
  }
  // Watch later and Favourites always show for their owner, even before the first save.
  if (mine) for (const kind of BUILT_IN as ListKind[]) if (!out.some((l) => l.kind === kind)) out.splice(kind === 'later' ? 0 : 1, 0, { id: kind, kind, name: null, visibility: 'private', count: 0, cover: null, updatedAt: new Date(0).toISOString() });
  return out;
}

/** The videos in a list that this viewer may see, newest saved first. */
async function visibleItems(db: Db, listId: string, viewerId: string, limit: number): Promise<Post[]> {
  const rows = await db.query<Post>("SELECT v.* FROM saved_list_items i JOIN video_posts v ON v.id = i.video_id WHERE i.list_id = $1 AND v.status = 'posted' ORDER BY i.at DESC LIMIT $2", [listId, Math.min(limit, L.maxItems)]);
  const out: Post[] = [];
  for (const v of rows) if (await maySee(db, viewerId, v)) out.push(v);
  return out;
}

export function listsModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    // Your lists, and for one video, which of them hold it (the ticks in Save to).
    app.get<{ Querystring: { video?: string } }>('/v1/me/lists', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const lists = await listsOf(ctx.db, userId, userId);
      const v = typeof req.query.video === 'string' && isId(req.query.video, 'video') ? req.query.video : null;
      const holding = v ? (await ctx.db.query<{ id: string; kind: ListKind }>('SELECT l.id, l.kind FROM saved_list_items i JOIN saved_lists l ON l.id = i.list_id WHERE l.owner_id = $1 AND l.deleted_at IS NULL AND i.video_id = $2', [userId, v])).map((r) => (r.kind === 'own' ? r.id : r.kind)) : [];
      return reply.send({ ok: true, lists, holding });
    });

    // A person's public lists (their own: all of them). Never across a block.
    app.get<{ Params: { userId: string } }>('/v1/people/:userId/lists', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const owner = req.params.userId;
      if (!isId(owner, 'user') || (owner !== userId && (await blockedEitherWay(ctx.db, userId, owner)))) return fail(reply, 'notFound', 'There is nothing here.');
      return reply.send({ ok: true, lists: await listsOf(ctx.db, owner, userId) });
    });

    // One list and the videos in it the viewer may see. A private list opens only for its owner.
    app.get<{ Params: { userId: string; list: string } }>('/v1/people/:userId/lists/:list', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const owner = req.params.userId;
      if (!isId(owner, 'user') || (owner !== userId && (await blockedEitherWay(ctx.db, userId, owner)))) return fail(reply, 'notFound', 'There is nothing here.');
      const list = await listFor(ctx.db, owner, req.params.list, ctx.now(), false);
      const empty = BUILT_IN.includes(req.params.list) && owner === userId && !list;
      if (!empty && (!list || (owner !== userId && list.visibility !== 'public'))) return fail(reply, 'notFound', 'There is nothing here.');
      const videos = list ? await visibleItems(ctx.db, list.id, userId, L.maxItems) : [];
      const who = await people(ctx.db, [...new Set(videos.map((v) => v.owner_id))], ctx.now());
      return reply.send({
        ok: true,
        list: { id: req.params.list, kind: list?.kind ?? req.params.list, name: list?.name ?? null, visibility: list?.visibility ?? 'private', mine: owner === userId },
        items: (await withCodes(ctx.db, videos)).map((v) => item(v, who.get(v.owner_id))),
      });
    });
  };
}
