import { ORIGIN } from '@yuhshi/registers';
import contacts from '../../../../../registers/contacts.v1.json';

export const dynamic = 'force-dynamic';

/** Where to report a weakness (RFC 9116). The address comes from the contacts register; the date moves on by itself. */
export async function GET() {
  const to = contacts.contacts.find((a) => a.id === 'security')!.address;
  const day = new Date(Date.now() + 180 * 86_400_000);
  day.setUTCHours(0, 0, 0, 0);
  return new Response(`Contact: mailto:${to}\nExpires: ${day.toISOString()}\nPreferred-Languages: en\nCanonical: ${ORIGIN}/.well-known/security.txt\n`, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' } });
}
