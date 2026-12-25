import { ORIGIN } from '@yuhshi/registers';
import { away } from '../../../../../lib/addresses';
import { calendarFile, eventIdFrom, eventOne, eventPath, slugOf } from '../../../../../lib/events';

export const dynamic = 'force-dynamic';

/** Add to calendar: one public event as an .ics file, the time in UTC and the page's address; nothing about the reader. */
export async function GET(_req: Request, { params }: { params: Promise<{ lang: string; event: string }> }) {
  const { lang, event } = await params;
  const id = eventIdFrom(event);
  const r = id ? await eventOne(id) : null;
  const e = r?.data?.event;
  if (!e || e.ended) return new Response('This event is not available.', { status: id && away(r) ? 503 : r?.status === 410 ? 410 : 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  return new Response(calendarFile(e, `${ORIGIN}${eventPath(e, lang)}`, new Date()), {
    headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `attachment; filename="${slugOf(e.title)}.ics"`, 'cache-control': 'public, max-age=60' },
  });
}
