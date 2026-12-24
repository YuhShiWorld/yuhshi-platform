/** An "Add to calendar" file for a YuhEvent: the time in UTC and the way back into YuhShi, nothing about the reader (build session M1). */
const safe = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** Calendar files keep to 75 bytes a line; a longer one goes on after a space (RFC 5545), never inside a letter. */
function folded(line: string): string {
  const out: string[] = [];
  let now = '';
  let size = 0;
  for (const c of line) {
    const bytes = new TextEncoder().encode(c).length;
    if (size + bytes > 74) {
      out.push(now);
      now = '';
      size = 0;
    }
    now += c;
    size += bytes;
  }
  return [...out, now].join('\r\n ');
}
export function eventCalendar(e: { id: string; title: string; about: string | null; startsAt: string; minutes: number; link: string }, now: Date): string {
  const start = new Date(e.startsAt);
  return `${[
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CruxOmni Group//YuhShi YuhEvents//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${e.id}@yuhshi.com`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(start.getTime() + e.minutes * 60_000))}`,
    `SUMMARY:${safe(e.title)}`, `DESCRIPTION:${safe(`${e.about ? `${e.about}\n\n` : ''}${e.link}`)}`, `URL:${e.link}`, 'LOCATION:YuhShi', 'END:VEVENT', 'END:VCALENDAR',
  ].map(folded).join('\r\n')}\r\n`;
}
