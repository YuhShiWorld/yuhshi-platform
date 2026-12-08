'use client';

import { useEffect, useState } from 'react';
import { copyrightLine, msUntilNewYear } from '@yuhshi/contracts';

/**
 * The fixed copyright line. The year is the visitor's local year, worked out in their browser
 * and never stored in the page (Footer Framework 8.3). A page left open over New Year changes
 * its year at local midnight on 1 January (Master Blueprint L38).
 */
export function CopyrightLine() {
  const [year, setYear] = useState<number | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = new Date();
      setYear(now.getFullYear());
      timer = setTimeout(tick, msUntilNewYear(now));
    };
    tick();
    return () => clearTimeout(timer);
  }, []);
  const text = year === null ? copyrightLine(0).replace(' 0 ', ' ') : copyrightLine(year);
  return <p className="copyright">{text}</p>;
}
