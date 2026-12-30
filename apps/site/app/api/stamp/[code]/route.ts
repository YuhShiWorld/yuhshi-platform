import { MAP_PLACES, placeStampSvg } from '@yuhshi/registers/passport';
import { STAMP_FONT, STAMP_INKS } from '../../../../lib/stamps';

/** One place's stamp for the home page's passport: asked for only when someone chooses a place, so the page never carries all 248. */
export async function GET(_: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!MAP_PLACES.includes(code)) return new Response(null, { status: 404 });
  const svg = placeStampSvg({ code, kind: 'cultural-exchange', inks: STAMP_INKS, size: 104, font: STAMP_FONT });
  return new Response(svg, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400', 'x-robots-tag': 'noindex' } });
}
