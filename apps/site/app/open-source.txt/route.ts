import { licenceTexts } from '../../lib/credits';

/** Every licence in full, made once when the site is built. */
export const dynamic = 'force-static';
export function GET() {
  return new Response(licenceTexts(), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}
