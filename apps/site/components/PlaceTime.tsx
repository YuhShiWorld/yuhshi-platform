'use client';

import { useEffect, useState } from 'react';

/** What time it is there now, from the reader's own clock. Drawn on the server and then every minute, never jumping. */
export function PlaceTime({ zones, now: drawn, lang }: { zones: string[]; now: string; lang: string }) {
  const [now, setNow] = useState(() => new Date(drawn));
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const t = setInterval(tick, 15_000);
    return () => clearInterval(t);
  }, []);
  const said = (timeZone: string) => new Intl.DateTimeFormat(lang, { timeZone, weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(now);
  // Zones that show the same time now are said once.
  const times = [...new Map(zones.map((z) => [said(z), z])).entries()];
  return (
    <>
      {times.map(([time, zone]) => (
        <div key={zone}>
          {time}
          {/* The city is always said: large countries have more hours than one. */}
          <span className="blog-meta"> ({zone.split('/').at(-1)!.replace(/_/g, ' ')})</span>
        </div>
      ))}
    </>
  );
}
