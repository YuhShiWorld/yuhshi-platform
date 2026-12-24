'use client';

import { useEffect, useState } from 'react';
import { dayFor, leftUntil } from '@yuhshi/registers/yuhshi-day';

/** What is left until midnight where the reader lives. The page is drawn for UTC and turns to their own zone at once. */
export function DayCount({ lang, start, now: drawn }: { lang: string; start: string; now: string }) {
  const [at, setAt] = useState<{ zone: string; now: Date } | null>(null);
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const tick = () => setAt({ zone, now: new Date() });
    tick();
    const t = setInterval(tick, 15_000);
    return () => clearInterval(t);
  }, []);
  const now = at?.now ?? new Date(drawn);
  const d = dayFor(now, at?.zone ?? 'UTC');
  const next = d.phase === 'after' ? d.next : d;
  const left = leftUntil(d.phase === 'on' ? d.endsAt : next.startsAt, now);
  const date = new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${at ? next.date : start}T12:00:00Z`));
  const two = (n: number) => new Intl.NumberFormat(lang, { minimumIntegerDigits: 2 }).format(n);
  const units = d.phase === 'on' ? ([['hours', left.days * 24 + left.hours], ['minutes', left.minutes]] as const) : ([['days', left.days], ['hours', left.hours], ['minutes', left.minutes]] as const);
  return (
    <>
      <p><strong>{date}</strong>{d.phase === 'on' ? '. It is YuhShi Day where you are, with this much left:' : ', starting at midnight your time.'}</p>
      <dl>
        {units.map(([unit, n]) => <div key={unit}><dt>{unit}</dt><dd>{two(n)}</dd></div>)}
      </dl>
    </>
  );
}
