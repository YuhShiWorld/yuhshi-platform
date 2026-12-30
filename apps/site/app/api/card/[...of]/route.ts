import { company, ORIGIN } from '@yuhshi/registers';
import { publicFetch, API_ORIGIN, type PublicItem } from '../../../../lib/addresses';
import { drawCard, type Card } from '../../../../lib/card';
import { SAID, type Said } from '../../../../lib/card-link';
import { metaIn } from '../../../../lib/card-read';
import create from '../../../../../../registers/create.v1.json';

/** The page itself, asked inside this machine: never an address someone else names. */
const HERE = `http://127.0.0.1:${process.env.PORT ?? 3000}`;
const VIDEO = /^\/(glint|drop|yarn)\/([2-9a-hjkmnp-z]{8,16})$/;
const HOST = new URL(ORIGIN).host;

const kinds = create.mark.endCard.kinds as Record<string, { name: string }>;

/** A video: what the public item says, and its frame where the server gives one. */
async function videoCard(kind: string, code: string): Promise<Card | null> {
  const v = (await publicFetch<PublicItem>(`/v1/public/items/${kind}/${code}`))?.data;
  if (!v || v.from) return null;
  if (v.private) return { title: `A video on ${company.name}`, about: 'It opens in the app for the people allowed to see it.', address: `${HOST}/${kind}/${code}` };
  const r = v.still && API_ORIGIN ? await fetch(`${API_ORIGIN}/v1/public/items/${kind}/${code}/still`, { headers: { 'yuhshi-request': '1' }, cache: 'no-store' }).catch(() => null) : null;
  const name = kinds[v.format ?? '']?.name ?? null;
  return {
    title: v.title ?? `${name ?? 'A video'} on ${company.name}`,
    kind: name ?? company.name,
    by: v.creator?.username ?? null,
    flag: v.flag ?? null,
    paid: v.paidBy ?? null,
    still: r?.ok ? { bytes: Buffer.from(await r.arrayBuffer()), wide: v.still!.wide } : null,
  };
}

/** Any other page: its own title, words and direction. What isn't there, was taken down or moved has no picture. */
async function pageCard(path: string): Promise<Card | null> {
  const r = await fetch(`${HERE}${path}`, { redirect: 'manual', cache: 'no-store', headers: { 'accept-language': 'en', 'x-forwarded-host': HOST } }).catch(() => null);
  if (r?.status !== 200 || !r.headers.get('content-type')?.startsWith('text/html')) return null;
  const m = metaIn(await r.text());
  const end = ` · ${company.name}`;
  return m.title ? { title: m.title.endsWith(end) ? m.title.slice(0, -end.length) : m.title, about: m.about, rtl: m.rtl, flag: m.flag, address: `${HOST}${path === '/' ? '' : path}` } : null;
}

// The last ones drawn are kept for a few minutes: when a link goes round, every app asks at the same moment.
const KEEP = { ms: 5 * 60_000, most: 60 };
const kept = new Map<string, { at: number; made: Promise<{ body: Buffer; type: string } | null> }>();
let busy = 0;

async function make(path: string): Promise<{ body: Buffer; type: string } | null> {
  const said = /^\/said\/([a-z-]+)$/.exec(path)?.[1];
  const video = VIDEO.exec(path);
  const card = said ? (Object.hasOwn(SAID, said) ? { ...SAID[said as Said], address: HOST } : null) : video ? await videoCard(video[1]!, video[2]!) ?? (await pageCard(path)) : await pageCard(path);
  if (!card) return null;
  return { body: await drawCard(card), type: 'still' in card && card.still ? 'image/jpeg' : 'image/png' };
}

export async function GET(_req: Request, { params }: { params: Promise<{ of: string[] }> }) {
  const joined = `/${(await params).of.join('/')}`;
  const path = joined === '/index.png' ? '/' : joined.replace(/\.png$/, '');
  if (!joined.endsWith('.png') || path.length > 300 || /^\/(api|_next)\b|[?#\\]|\.\.|\/\//.test(path)) return new Response('Not found', { status: 404 });
  const now = Date.now();
  let k = kept.get(path);
  if (!k || now - k.at > KEEP.ms) {
    // Drawing is the only heavy work here, so a crowd of different addresses can't take the whole machine.
    if (busy >= 8) return new Response('Try again in a moment', { status: 503, headers: { 'retry-after': '5' } });
    busy += 1;
    k = { at: now, made: make(path).catch(() => null).finally(() => void (busy -= 1)) };
    kept.set(path, k);
    if (kept.size > KEEP.most) kept.delete(kept.keys().next().value!);
  }
  const r = await k.made;
  if (!r) {
    kept.delete(path);
    return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  }
  return new Response(new Uint8Array(r.body), { headers: { 'content-type': r.type, 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex, noimageindex', 'cache-control': VIDEO.test(path) ? 'public, max-age=300' : 'public, max-age=3600' } });
}
