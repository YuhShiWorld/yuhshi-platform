import { dayCalendar, dayFor } from '@yuhshi/registers/yuhshi-day';

export const dynamic = 'force-dynamic';

/** The next YuhShi Day for a calendar, all day wherever the calendar is. */
export function GET() {
  const now = new Date();
  const d = dayFor(now, 'Pacific/Pago_Pago');
  const year = d.phase === 'after' ? d.next.year : d.year;
  return new Response(dayCalendar(year, { title: 'YuhShi Day', about: 'World Exchange Day: meet anyone, anywhere, person to person. It starts at midnight your time.' }, now), {
    headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `attachment; filename="yuhshi-day-${year}.ics"`, 'cache-control': 'public, max-age=3600' },
  });
}
