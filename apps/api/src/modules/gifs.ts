/**
 * GIFs from free partners (owner, 2026-12-17: "Add all free partners. No paid"): KLIPY, asked by YuhShi's server so the
 * partner never learns who searches (an opaque, per-person id that is not their YuhShi id), with the safe content
 * filter on and YuhShi's own word checks before any search leaves YuhShi. Every GIF shown is remembered here briefly,
 * so a YuhComment can only carry a GIF YuhShi itself handed out (`gifAttachable`). Without a partner key, the GIF tab
 * shows YuhShi's own animated GIFs only and these answer `available: false`.
 */
import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { klipyGifs, vaultName, type Gif, type GifPartner } from '@yuhshi/providers';
import type { Db } from '@yuhshi/db';
import { mayLandHard } from '@yuhshi/registers/kind-words';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { partnersOn } from '../switches';
import { offPlatform } from './posts';

const PER_PAGE = 24;

/** The GIF partner switched on: one passed in (tests, the preview), or KLIPY once its key is in the vault. */
export async function gifPartner(ctx: AppContext): Promise<GifPartner | null> {
  if (ctx.providers.gifs) return ctx.providers.gifs;
  const key = await ctx.vault.get(vaultName('klipy', ctx.environment, 'apiKey')).catch(() => undefined);
  if (key && !(await partnersOn(ctx.db, ['klipy'], null)).length) return null;
  return key ? klipyGifs({ apiKey: key, fetch: ctx.fetch as never }) : null;
}

/** The id a partner sees for a person: the same for them every time, never their YuhShi id. */
function customerFor(userId: string, partner: string): string {
  return createHash('sha256').update(`gif-customer:${partner}:${userId}`).digest('hex').slice(0, 32);
}

async function remember(db: Db, gifs: Gif[], now: Date): Promise<Array<Gif & { key: string }>> {
  const out: Array<Gif & { key: string }> = [];
  for (const g of gifs) {
    const key = `${g.partner}:${g.id}`;
    await db.query(
      'INSERT INTO gifs_seen (key, partner, partner_id, title, preview, full_file, at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (key) DO UPDATE SET preview = $5, full_file = $6, at = $7',
      [key, g.partner, g.id, g.title, JSON.stringify(g.preview), JSON.stringify(g.full), now.toISOString()],
    );
    out.push({ ...g, key });
  }
  return out;
}

/** Whether a GIF may go on a YuhComment: one YuhShi handed out from a partner host. */
export async function gifAttachable(db: Db, key: string): Promise<boolean> {
  return (await db.query('SELECT 1 FROM gifs_seen WHERE key = $1', [key])).length > 0;
}

/** A sent GIF as the app draws it. */
export async function gifView(db: Db, key: string): Promise<{ key: string; title: string; preview: Gif['preview']; full: Gif['full']; partner: string } | null> {
  const r = (await db.query<{ title: string; preview: Gif['preview'] | string; full_file: Gif['full'] | string; partner: string }>('SELECT title, preview, full_file, partner FROM gifs_seen WHERE key = $1', [key]))[0];
  if (!r) return null;
  const parse = <T,>(x: T | string): T => (typeof x === 'string' ? (JSON.parse(x) as T) : x);
  return { key, title: r.title, preview: parse(r.preview), full: parse(r.full_file), partner: r.partner };
}

export function gifRoutes(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const answer = async (req: { query: { q?: string; page?: string; locale?: string } }, userId: string) => {
      const partner = await gifPartner(ctx);
      if (!partner) return { ok: true, available: false, gifs: [], credit: null };
      const q = String(req.query.q ?? '').trim().slice(0, 60);
      // YuhShi's own checks first: nothing hard-landing or off-platform ever reaches the partner.
      if (q && (mayLandHard(q) || offPlatform(q))) return { ok: true, available: true, gifs: [], credit: partner.credit };
      const o = { locale: /^[a-z]{2}(_[A-Z]{2})?$/.test(String(req.query.locale)) ? String(req.query.locale) : 'en', page: Math.max(1, Math.min(20, Number(req.query.page) || 1)), perPage: PER_PAGE, customer: customerFor(userId, partner.id) };
      try {
        const found = q ? await partner.search(q, o) : await partner.trending(o);
        const safe = found.filter((g) => [g.preview.url, g.full.url].every((u) => partner.hosts.includes(new URL(u).hostname)));
        return { ok: true, available: true, credit: partner.credit, gifs: await remember(ctx.db, safe, ctx.now()) };
      } catch {
        return null;
      }
    };
    app.get<{ Querystring: { q?: string; page?: string; locale?: string } }>('/v1/gifs', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const r = await answer(req, userId);
      return r ? reply.send(r) : fail(reply, 'unavailable', 'GIFs aren’t available right now. Try again soon.');
    });
  };
}
