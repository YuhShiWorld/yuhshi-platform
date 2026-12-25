/**
 * YuhMarket, YuhStore and YuhWork on yuhshi.com (registers/market.v1.json publicPages): what anyone may read without an
 * account, and the maker's own choice to be found there. Only what people on YuhShi already see is shown, from the
 * approved copy, and nothing counts people. No price: each place has its own, so it says Free or Paid.
 *
 * The item addresses are the web address system's (`/v1/public/items/:kind/:code`, links.ts): the site's own proxy asks
 * them for the current address (301), removed items (410) and ones that aren't open to everyone.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { market as M, marketCategory, type Prices } from '@yuhshi/registers/market';
import { isCode, itemPath, shareLink } from '@yuhshi/registers/links';
import { store as S, type AppPrice } from '@yuhshi/registers/store';
import { work as W } from '@yuhshi/registers/work';
import { sizeFor } from '@yuhshi/scan';
import { requireSession } from '../auth';
import { fail, type AppContext } from '../server';
import { ownedBy, shopAsked, shopPathOf } from '../shops';
import { SHOWN as ITEM_SHOWN } from './market';
import { people } from './posts';
import { SHOWN as APP_SHOWN } from './store';
import { SHOWN as SERVICE_SHOWN } from './work';

const P = M.publicPages;
const GONE = { ok: false, code: 'gone', message: 'This was removed.' } as const;
const NOTHING = 'There is nothing here.';
/** Pictures here are the clean normal size, never the large one. */
const WIDE = 640;

type Kind = 'market' | 'app' | 'work';
type Live = { category: string; title?: string; name?: string; line?: string; about: string; languages: string[]; pictures: string[]; icon?: string | null; files?: string[]; clip?: string | null; prices?: Prices; price?: AppPrice; sample?: string | null; offline?: boolean | string; lite?: boolean; kind?: string; uses?: string[]; days?: number | null };
type Row = { id: string; owner_id: string; code: string; state: string; live: Live | null; searchable: boolean; shown: boolean; off: boolean };
const KINDS: Record<Kind, { table: string; as: string; shown: string; off: string; pictures: string; of: string; prefix: string }> = {
  market: { table: 'market_listings', as: 'l', shown: ITEM_SHOWN, off: 'l.taken_down_at', pictures: 'market_previews', of: 'listing_id', prefix: 'c' },
  app: { table: 'store_apps', as: 'a', shown: APP_SHOWN, off: 'a.off_at', pictures: 'store_pictures', of: 'app_id', prefix: '' },
  work: { table: 'work_services', as: 's', shown: SERVICE_SHOWN, off: 's.taken_down_at', pictures: 'work_pictures', of: 'service_id', prefix: '' },
};
const isKind = (k: string): k is Kind => k in KINDS;
const select = (k: Kind) => {
  const t = KINDS[k];
  return `SELECT ${t.as}.id, ${t.as}.owner_id, ${t.as}.code, ${t.as}.state, ${t.as}.live, ${t.as}.searchable, (${t.shown}) AS shown, ${t.off} IS NOT NULL AS off FROM ${t.table} ${t.as}`;
};
const titleOf = (v: Live) => v.title ?? v.name ?? '';

/** The kinds a list may be narrowed to: a group of YuhMarket or one of its categories, or a category of the others. */
export function narrowed(kind: Kind, group: unknown, category: unknown): string[] | null {
  if (kind === 'market') {
    const g = M.groups.find((x) => x.id === group);
    const ids = g?.categories.map((c) => c.id) ?? [];
    return g ? (ids.includes(category as string) ? [category as string] : ids) : null;
  }
  const all: readonly string[] = kind === 'app' ? S.categories : W.categories.map((c) => c.id);
  return all.includes(category as string) ? [category as string] : null;
}

export function shopPublicModule(ctx: AppContext) {
  const db = ctx.db;
  const cached = (reply: FastifyReply) => reply.header('cache-control', `public, max-age=${P.cacheSeconds}`);

  async function cards(kind: Kind, rows: Row[]) {
    const who = await people(db, [...new Set(rows.map((r) => r.owner_id))], ctx.now());
    const wanted = rows.flatMap((r) => [...(r.live!.icon ? [r.live!.icon] : []), ...r.live!.pictures]);
    const ready = new Set((await db.query<{ id: string }>(`SELECT id FROM ${KINDS[kind].pictures} WHERE id = ANY($1) AND status = 'shown'`, [wanted])).map((p) => p.id));
    return rows.map((r) => {
      const v = r.live!;
      const w = who.get(r.owner_id);
      return {
        code: r.code, title: titleOf(v), line: v.line || null, category: v.category, group: kind === 'market' ? marketCategory(v.category).group.id : null,
        free: kind === 'work' ? null : Boolean(v.prices?.free ?? v.price?.free),
        picture: v.pictures.find((p) => ready.has(p)) ?? null, icon: v.icon && ready.has(v.icon) ? v.icon : null,
        by: w?.username || w?.displayName ? { username: w.username, displayName: w.displayName, country: w.country } : null,
        path: itemPath(kind, { code: r.code, title: titleOf(v) }),
      };
    });
  }

  async function item(kind: Kind, raw: string, reply: FastifyReply) {
    const code = raw.toLowerCase();
    const r = isCode(code) ? (await db.query<Row>(`${select(kind)} WHERE ${KINDS[kind].as}.code = $1`, [code]))[0] : undefined;
    // A draft nobody has approved has never had a page.
    if (!r || (!r.live && r.state !== 'removed')) return fail(reply, 'notFound', NOTHING);
    if (r.state === 'removed' || r.off) return reply.status(410).send(GONE);
    if (!r.shown) return reply.send({ ok: true, kind, code, private: true, canonical: itemPath(kind, { code }) });
    const v = r.live!;
    const pics = new Set((await db.query<{ id: string }>(`SELECT id FROM ${KINDS[kind].pictures} WHERE id = ANY($1) AND status = 'shown'`, [v.pictures])).map((p) => p.id));
    const files = kind === 'market' ? await db.query<{ ext: string }>('SELECT ext FROM market_files WHERE id = ANY($1)', [v.files ?? []]) : [];
    return cached(reply).send({
      ok: true, kind, code, private: false, title: titleOf(v), index: r.searchable, canonical: itemPath(kind, { code, title: titleOf(v) }),
      thing: {
        ...(await cards(kind, [r]))[0]!, id: r.id, shop: await shopPathOf(db, r.owner_id), about: v.about, languages: v.languages, pictures: v.pictures.filter((p) => pics.has(p)),
        ...(kind === 'market' ? { files: { count: files.length, types: [...new Set(files.map((f) => f.ext))].sort() }, sample: v.sample ?? null, offline: v.offline === true, clip: ['audio', 'video'].includes(marketCategory(v.category).category.preview) } : {}),
        ...(kind === 'app' ? { appKind: v.kind, uses: v.uses ?? [], offline: v.offline, lite: v.lite === true } : {}),
        ...(kind === 'work' ? { days: v.days ?? null } : {}),
      },
    });
  }

  return async (app: FastifyInstance) => {
    for (const kind of Object.keys(KINDS) as Kind[]) app.get<{ Params: { code: string } }>(`/v1/public/items/${kind}/:code`, (req, reply) => item(kind, req.params.code, reply));

    // The public lists: newest first, only what its maker put there.
    app.get<{ Params: { kind: string }; Querystring: { group?: string; category?: string; shop?: string } }>('/v1/public/shop/:kind', async (req, reply) => {
      const { kind } = req.params;
      if (!isKind(kind)) return fail(reply, 'notFound', NOTHING);
      const t = KINDS[kind];
      const only = narrowed(kind, req.query.group, req.query.category);
      const rows = await db.query<Row>(`${select(kind)} WHERE ${t.shown} AND ${t.as}.searchable AND ($1::text[] IS NULL OR ${t.as}.live->>'category' = ANY($1)) AND ${ownedBy(`${t.as}.owner_id`, 2)} ORDER BY ${t.as}.listed_at DESC, ${t.as}.id LIMIT ${P.listMax}`, [only, shopAsked(req.query.shop)]);
      return cached(reply).send({ ok: true, items: await cards(kind, rows) });
    });

    // One picture, only while anyone may see what it belongs to.
    app.get<{ Params: { kind: string; code: string; pid: string } }>('/v1/public/shop/:kind/:code/pictures/:pid', async (req, reply) => {
      const { kind, code, pid } = req.params;
      const r = isKind(kind) && isCode(code) ? (await db.query<Row>(`${select(kind)} WHERE ${KINDS[kind].as}.code = $1`, [code]))[0] : undefined;
      if (!r?.shown || !isKind(kind) || !(r.live!.pictures.includes(pid) || r.live!.icon === pid)) return fail(reply, 'notFound', NOTHING);
      const p = (await db.query<{ storage_key: string; sizes: string }>(`SELECT storage_key, sizes FROM ${KINDS[kind].pictures} WHERE id = $1 AND ${KINDS[kind].of} = $2 AND status = 'shown'`, [pid, r.id]))[0];
      const file = p ? await ctx.files.get(`${p.storage_key}${KINDS[kind].prefix}${sizeFor(p.sizes.split(',').map(Number), WIDE)}.webp`) : null;
      if (!file) return fail(reply, 'notFound', NOTHING);
      return cached(reply).header('content-type', 'image/webp').header('x-content-type-options', 'nosniff').header('x-robots-tag', 'noimageindex').send(Buffer.from(file.bytes));
    });

    // Its maker's choice. It changes nothing people see in YuhShi, so it needs no new check.
    const mine = async (kind: string, id: string, userId: string) => (isKind(kind) ? (await db.query<Row>(`${select(kind)} WHERE ${KINDS[kind].as}.id = $1 AND ${KINDS[kind].as}.owner_id = $2 AND ${KINDS[kind].as}.state <> 'removed'`, [id, userId]))[0] : undefined);
    const said = (kind: Kind, r: Row) => ({ ok: true, on: r.searchable, link: r.shown ? shareLink(kind, { code: r.code, title: titleOf(r.live!) }) : null });
    app.get<{ Params: { kind: string; id: string } }>('/v1/shop/:kind/:id/on-site', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const r = await mine(req.params.kind, req.params.id, s.userId);
      return r ? reply.send(said(req.params.kind as Kind, r)) : fail(reply, 'notFound', NOTHING);
    });
    app.put<{ Params: { kind: string; id: string }; Body: { on?: unknown } }>('/v1/shop/:kind/:id/on-site', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const r = await mine(req.params.kind, req.params.id, s.userId);
      if (!r) return fail(reply, 'notFound', NOTHING);
      if (typeof req.body?.on !== 'boolean') return fail(reply, 'invalid', 'Say on or off.');
      await db.query(`UPDATE ${KINDS[req.params.kind as Kind].table} SET searchable = $2 WHERE id = $1`, [r.id, req.body.on]);
      return reply.send(said(req.params.kind as Kind, { ...r, searchable: req.body.on }));
    });
  };
}
