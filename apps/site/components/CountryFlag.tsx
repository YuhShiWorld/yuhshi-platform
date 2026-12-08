'use client';

/**
 * A country's round flag from YuhShi's own flag set (decision 10, owner 2026-12-08: never emoji flags, which differ by
 * phone and show as letters on some). Each flag is its own small file, fetched only when shown. Flags are decorative:
 * the country's name is always written beside it.
 */
import { useEffect, useState } from 'react';
import { loadFlag } from '@yuhshi/icons/src/flags/index';

export function CountryFlag({ code }: { code: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setSvg(null);
    if (code) void loadFlag(code).then((s) => live && setSvg(s)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [code]);
  // The SVG text is YuhShi's own generated file (yuhshi-icons), never anything a person typed.
  return <span className="flag" aria-hidden="true" data-loaded={svg ? 'true' : undefined} dangerouslySetInnerHTML={svg ? { __html: svg } : undefined} />;
}
