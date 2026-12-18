'use client';

import { useEffect, useState } from 'react';

/**
 * An event's time in the reader's own time zone (registers/events.v1.json: every time shows in the reader's time zone).
 * The page is drawn in UTC, said as UTC, and changes to the reader's own zone as soon as the browser can tell it.
 */
export function LocalTime({ iso, minutes, lang }: { iso: string; minutes: number; lang: string }) {
  const [zone, setZone] = useState<string | null>(null);
  useEffect(() => {
    try {
      setZone(Intl.DateTimeFormat().resolvedOptions().timeZone || null);
    } catch {
      setZone(null);
    }
  }, []);
  const start = new Date(iso);
  const end = new Date(start.getTime() + minutes * 60_000);
  const opts: Intl.DateTimeFormatOptions = { timeZone: zone ?? 'UTC' };
  const day = new Intl.DateTimeFormat(lang, { ...opts, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(start);
  const time = (d: Date) => new Intl.DateTimeFormat(lang, { ...opts, hour: 'numeric', minute: '2-digit' }).format(d);
  const where = zone ? zone.replace(/_/g, ' ') : 'UTC';
  return (
    <time dateTime={iso}>
      {day}, {time(start)} to {time(end)} <span className="blog-meta">({where})</span>
    </time>
  );
}
