import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { TestImageScanner, type ImageLabel, type ImageScanner } from '@yuhshi/providers';
import { imageScan } from '@yuhshi/registers/scan';
import { hostOf, linkPreviews, type LinkPreview } from '@yuhshi/registers/link-previews';
import { cleanRebuild, labelsForText, sizeFor } from '@yuhshi/scan';
import { requireUser } from '../auth';
import { sniffType } from '../pictures';
import { fail, type AppContext } from '../server';
import { decidePhoto } from './photos';
import { openCase } from './cases';
import { siteBlocked } from '../check-links';

/**
 * Link previews (owner, 2026-12-18: "allow for link pasting in the comment section and it should automatically make a
 * preview of what ever is in the link with preview size same as that of Facebook ... through out the YuhShi ecosystem";
 * registers/link-previews.v1.json). The page is read by YuhShi's server, never the reader's device, so nobody's address
 * reaches the linked site; its words are kept short and its picture is rebuilt clean and scanned like every picture.
 * Previews are kept by address for a week (a failed one for 6 hours), shared by everyone who pastes the same address.
 */
const F = linkPreviews.fetch;

type Row = { id: string; url: string; status: 'ok' | 'none' | 'blocked'; title: string | null; description: string | null; site: string | null; image_key: string | null; image_sizes: string | null; image_width: number | null; image_height: number | null; fetched_at: string | Date; rule?: string | null };

/** One stored preview per address, by a hash of the address as written after its #. */
export function previewId(url: string): string {
  return createHash('sha256').update(url.split('#')[0]!).digest('hex').slice(0, 32);
}

/** A pasted address the server may read: http or https, not too long, and not a contact, messaging or payment link. */
export function allowedUrl(raw: string): string | null {
  if (!raw || raw.length > linkPreviews.maxUrlLength) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (!linkPreviews.schemes.includes(url.protocol.replace(':', ''))) return null;
  if (url.username || url.password || (url.port && url.port !== '80' && url.port !== '443')) return null;
  if (!/\./.test(url.hostname)) return null;
  if (labelsForText(url.href, { webLinks: true }).some((l) => l === 'contact-details' || l === 'payment-details')) return null;
  url.hash = '';
  return url.href;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
function decode(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Math.min(Number(d), 0x10ffff)))
    .replace(/&([a-z]+|#39);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m);
}
/** Plain words: tags, controls and runs of space taken out, at most 300 characters on a word boundary. */
function plain(s: string | undefined | null): string | null {
  if (!s) return null;
  const t = decode(s).replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (t.length <= 300) return t;
  const cut = t.slice(0, 300);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 200))}…`;
}

/** The card's words and picture address from a page's HTML (Open Graph first, then Twitter cards, then the page). */
export function readPage(html: string, pageUrl: string): { title: string | null; description: string | null; site: string | null; image: string | null } {
  const head = html.slice(0, 400_000);
  const meta = new Map<string, string>();
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const attr = (n: string) => tag.match(new RegExp(`\\b${n}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
    const key = attr('property') ?? attr('name');
    const content = attr('content');
    if (!key || !content) continue;
    const k = (key[2] ?? key[3] ?? key[4] ?? '').toLowerCase();
    if (!meta.has(k)) meta.set(k, content[2] ?? content[3] ?? content[4] ?? '');
  }
  const title = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const image = meta.get('og:image:secure_url') ?? meta.get('og:image') ?? meta.get('og:image:url') ?? meta.get('twitter:image') ?? meta.get('twitter:image:src') ?? null;
  let imageUrl: string | null = null;
  if (image) {
    try {
      imageUrl = new URL(decode(image.trim()), pageUrl).href;
    } catch {
      imageUrl = null;
    }
  }
  return {
    title: plain(meta.get('og:title') ?? meta.get('twitter:title') ?? title),
    description: plain(meta.get('og:description') ?? meta.get('twitter:description') ?? meta.get('description')),
    site: plain(meta.get('og:site_name')),
    image: imageUrl && /^https?:/i.test(imageUrl) ? imageUrl : null,
  };
}

function charsetOf(type: string, bytes: Uint8Array): string {
  const fromHeader = type.match(/charset=([\w-]+)/i)?.[1];
  const fromPage = Buffer.from(bytes.subarray(0, 2048)).toString('latin1').match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1];
  const label = (fromHeader ?? fromPage ?? 'utf-8').toLowerCase();
  try {
    new TextDecoder(label);
    return label;
  } catch {
    return 'utf-8';
  }
}

export function linkPreviewsModule(ctx: AppContext) {
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  const inFlight = new Map<string, Promise<Row>>();

  /** Follows up to the register's redirects, every hop checked again. */
  async function follow(url: string, accept: string, maxBytes: number) {
    let at = url;
    for (let hop = 0; hop <= F.maxRedirects; hop++) {
      const res = await ctx.pageFetch(at, { maxBytes, accept, timeoutMs: F.timeoutMs, userAgent: F.userAgent });
      if (res.status >= 300 && res.status < 400 && res.location) {
        const next = allowedUrl(new URL(res.location, at).href);
        if (!next) return null;
        at = next;
        continue;
      }
      return res.status >= 200 && res.status < 300 ? { ...res, url: at } : null;
    }
    return null;
  }

  async function picture(id: string, imageUrl: string, pageUrl: string, by: string): Promise<{ key: string; sizes: string; width: number; height: number } | 'blocked' | null> {
    const got = await follow(imageUrl, F.imageTypes.join(','), F.maxImageBytes).catch(() => null);
    if (!got || got.bytes.length >= F.maxImageBytes) return null;
    const type = sniffType(got.bytes);
    if (!type) return null;
    let rebuilt: Awaited<ReturnType<typeof cleanRebuild>>;
    try {
      rebuilt = await cleanRebuild(got.bytes, type, 'link');
    } catch {
      return null;
    }
    if (Math.min(rebuilt.upright.width, rebuilt.upright.height) < 100) return null;
    // YuhShi's own scan, like every picture: anything it labels is never shown; an escalated one stops the card.
    let labels: ImageLabel[];
    try {
      labels = await Promise.race([scanner.scan({ original: got.bytes, pixels: rebuilt.upright }), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('scan timed out')), imageScan.timeoutMs).unref?.())]);
    } catch {
      return null;
    }
    const d = decidePhoto(labels);
    if (d.status === 'escalated') {
      // Kept as received under a restricted key only as the law requires, with the address, for the urgent queue.
      await ctx.files.put(`evidence/link-previews/${id}`, got.bytes, 'application/octet-stream');
      // Straight to the urgent safety queue, with the page and the person who pasted it (never shown to anyone else).
      await openCase(ctx.db, ctx.now(), { kind: 'safety-mail', source: 'system', subjectUserId: by, subjectRef: pageUrl, urgent: true, body: { what: 'link-preview-escalated', page: pageUrl, picture: imageUrl, rule: d.rule, evidence: `evidence/link-previews/${id}` } });
      return 'blocked';
    }
    if (d.status !== 'shown') return null;
    const key = `link-previews/${id}/`;
    for (const s of rebuilt.sizes) await ctx.files.put(`${key}${s.width}`, s.bytes, 'image/webp');
    return { key, sizes: rebuilt.sizes.map((s) => s.width).join(','), width: rebuilt.upright.width, height: rebuilt.upright.height };
  }

  async function make(url: string, id: string, by: string): Promise<Row> {
    const now = ctx.now();
    const row: Row = { id, url, status: 'none', title: null, description: null, site: null, image_key: null, image_sizes: null, image_width: null, image_height: null, fetched_at: now.toISOString() };
    const page = await follow(url, F.pageTypes.join(','), F.maxPageBytes).catch(() => null);
    if (page && F.pageTypes.includes(page.type)) {
      const html = new TextDecoder(charsetOf(page.type, page.bytes)).decode(page.bytes);
      const read = readPage(html, page.url);
      row.title = read.title;
      row.description = read.description;
      row.site = read.site;
      // The page's own words follow YuhShi's rules too: none of contact or payment details.
      const words = `${row.title ?? ''}\n${row.description ?? ''}`;
      if (labelsForText(words, { webLinks: true }).some((l) => l === 'contact-details' || l === 'payment-details' || l === 'sensitive-numbers')) {
        row.title = row.title && !labelsForText(row.title, { webLinks: true }).length ? row.title : null;
        row.description = null;
      }
      const pic = read.image ? await picture(id, read.image, url, by) : null;
      if (pic === 'blocked') {
        row.status = 'blocked';
        row.rule = 'escalated';
      }
      else {
        if (pic) Object.assign(row, { image_key: pic.key, image_sizes: pic.sizes, image_width: pic.width, image_height: pic.height });
        row.status = row.title || row.description || pic ? 'ok' : 'none';
      }
    }
    await ctx.db.query(
      `INSERT INTO link_previews (id, url, status, title, description, site, image_key, image_sizes, image_width, image_height, fetched_at, rule)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (id) DO UPDATE SET url = $2, status = $3, title = $4, description = $5, site = $6, image_key = $7, image_sizes = $8, image_width = $9, image_height = $10, fetched_at = $11, rule = $12`,
      [row.id, row.url, row.status, row.title, row.description, row.site, row.image_key, row.image_sizes, row.image_width, row.image_height, row.fetched_at, row.rule ?? null],
    );
    return row;
  }

  const view = (r: Row): LinkPreview | null =>
    r.status !== 'ok'
      ? null
      : { url: r.url, host: hostOf(r.url), site: r.site ?? hostOf(r.url), title: r.title, description: r.description, image: r.image_key && r.image_width && r.image_height ? { id: r.id, width: r.image_width, height: r.image_height } : null };

  return async (app: FastifyInstance) => {
    // The card for one pasted address. Signed in only, so nobody can use YuhShi to read pages for them.
    app.get<{ Querystring: { url?: string } }>('/v1/link-previews', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const url = allowedUrl(String(req.query.url ?? ''));
      // A site YuhCheck blocks gets no card, also when one was made before.
      if (!url || (await siteBlocked(ctx, url))) return reply.send({ ok: true, preview: null });
      const id = previewId(url);
      const kept = (await ctx.db.query<Row>('SELECT * FROM link_previews WHERE id = $1', [id]))[0];
      const age = kept ? ctx.now().getTime() - new Date(kept.fetched_at).getTime() : Infinity;
      const fresh = kept && age < (kept.status === 'ok' ? F.keptDays * 86_400_000 : F.failedKeptHours * 3_600_000);
      // An escalated address never gets a card again.
      let row = fresh || kept?.status === 'blocked' ? kept! : null;
      if (!row) {
        let p = inFlight.get(id);
        if (!p) {
          p = make(url, id, userId).finally(() => inFlight.delete(id));
          inFlight.set(id, p);
        }
        row = await p;
      }
      return reply.send({ ok: true, preview: view(row) });
    });

    // The card's picture, as YuhShi rebuilt it (public: the page's own picture, never anything of a person's).
    app.get<{ Params: { id: string }; Querystring: { w?: string } }>('/v1/link-previews/:id/image', async (req, reply) => {
      const r = /^[0-9a-f]{32}$/.test(req.params.id) ? (await ctx.db.query<Row>("SELECT * FROM link_previews WHERE id = $1 AND status = 'ok'", [req.params.id]))[0] : undefined;
      const sizes = r?.image_sizes?.split(',').map(Number) ?? [];
      const file = r?.image_key && sizes.length ? await ctx.files.get(`${r.image_key}${sizeFor(sizes, Number(req.query.w) || undefined)}`) : null;
      if (!file) return fail(reply, 'notFound', 'There is nothing here.');
      return reply.header('content-type', 'image/webp').header('cache-control', 'public, max-age=86400').header('x-robots-tag', 'noindex, noimageindex').send(Buffer.from(file.bytes));
    });
  };
}
