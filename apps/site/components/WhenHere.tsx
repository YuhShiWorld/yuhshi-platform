'use client';

import { useEffect, useState } from 'react';

/** A moment on the reader's own clock; drawn in UTC, said as UTC, until the browser knows better. */
export function WhenHere({ iso, lang }: { iso: string; lang: string }) {
  const [zone, setZone] = useState<string | null>(null);
  useEffect(() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone || null), []);
  return <time dateTime={iso}>{new Intl.DateTimeFormat(lang, { timeZone: zone ?? 'UTC', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso))}{zone ? '' : ' UTC'}</time>;
}
