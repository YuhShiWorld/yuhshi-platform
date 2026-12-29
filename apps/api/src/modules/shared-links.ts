import type { FastifyInstance } from 'fastify';
import { partOpen } from '../profile-mode';
import { isCode, links as L } from '@yuhshi/registers/links';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { maySee } from './posts';
import { dropByCode } from './drops';
import { pubByCode } from './pub';
import { blockedEitherWay } from './safety';

/**
 * What a shared address opens inside YuhShi (app.yuhshi.com/glint/…, /yarn/…, /@name/lists/…; registers/addresses.v1.json
 * items.appLinks.shared). Only for someone who may see it; anything else answers the same "nothing here", so an address
 * never tells that something private exists.
 */
const FORMAT = { glint: 'glints', drop: 'glints', yarn: 'yarns' } as const;
const NOTHING = 'This isn’t here any more, or it isn’t shared with you.';
const YARN_MS = (L.kinds.find((k) => k.id === 'yarn') as { goneAfterHours: number }).goneAfterHours * 3_600_000;

export function sharedLinksModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    app.get<{ Params: { kind: string; code: string } }>('/v1/shared/:kind/:code', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const code = req.params.code.toLowerCase();
      const nothing = () => fail(reply, 'notFound', NOTHING);
      if (!isCode(code)) return nothing();
      if (req.params.kind === 'list') {
        const list = (await ctx.db.query<{ id: string; kind: string; owner_id: string }>("SELECT id, kind, owner_id FROM saved_lists WHERE code = $1 AND visibility = 'public' AND deleted_at IS NULL", [code]))[0];
        if (!list || (await blockedEitherWay(ctx.db, userId, list.owner_id)) || !(await partOpen(ctx.db, userId, list.owner_id, 'lists', ctx.now()))) return nothing();
        return reply.send({ ok: true, ownerId: list.owner_id, id: list.kind === 'own' ? list.id : list.kind });
      }
      if (req.params.kind === 'live') {
        const id = await pubByCode(ctx.db, code, userId);
        return id ? reply.send({ ok: true, id }) : nothing();
      }
      if (req.params.kind === 'set' || req.params.kind === 'drop') {
        const d = await dropByCode(ctx.db, code, userId);
        if (d) return d === 'nothing' ? nothing() : reply.send({ ok: true, id: d.id, what: 'drop' });
      }
      const format = Object.hasOwn(FORMAT, req.params.kind) ? FORMAT[req.params.kind as keyof typeof FORMAT] : null;
      if (!format) return nothing();
      const v = (await ctx.db.query<Parameters<typeof maySee>[2] & { id: string; format: string; posted_at: string | Date | null }>('SELECT id, owner_id, status, visibility, format, posted_at, except_ids, duet_of FROM video_posts WHERE code = $1', [code]))[0];
      const over = v?.format === 'yarns' && v.posted_at !== null && ctx.now().getTime() - new Date(v.posted_at).getTime() >= YARN_MS;
      if (!v || v.format !== format || v.status !== 'posted' || over || !(await maySee(ctx.db, userId, v))) return nothing();
      return reply.send({ ok: true, id: v.id, yours: v.owner_id === userId });
    });
  };
}
