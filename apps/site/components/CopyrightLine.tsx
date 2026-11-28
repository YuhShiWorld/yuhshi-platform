'use client';

import { useEffect, useState } from 'react';
import { copyrightLine } from '@yuhshi/contracts';

/**
 * The fixed copyright line. The year is the visitor's local year, worked out in their browser
 * and never stored in the page (Footer Framework 8.3).
 */
export function CopyrightLine() {
  const [year, setYear] = useState<number | null>(null);
  useEffect(() => setYear(new Date().getFullYear()), []);
  const text = year === null ? copyrightLine(0).replace(' 0 ', ' ') : copyrightLine(year);
  return <p className="copyright">{text}</p>;
}
