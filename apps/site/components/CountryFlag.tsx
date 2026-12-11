'use client';

/**
 * A country's round flag from YuhShi's own flag set (decision 10, owner 2026-12-08: never emoji flags, which differ by
 * phone and show as letters on some). All flags are one flag file (owner, 2026-12-11: flags show at once, never filling
 * in late). The page starts it when someone first reaches for the country box (`loadFlagsSoon`), so the flag is there
 * the moment a country is chosen. Flags are decorative: the country's name is always written beside it.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { flagSvg, flagsReady, loadFlags, onFlagsReady } from '@yuhshi/icons/src/flags/index';

/**
 * Starts the one flag file early, by YuhShi's prefetch rule (registers/navigation.v1.json: network prefetch only on
 * Wi-Fi or with data saver off). With data saver on it waits until a flag is actually shown.
 */
export function loadFlagsSoon(): void {
  if (flagsReady()) return;
  const c = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { connection?: { saveData?: boolean; type?: string } }).connection;
  if (c?.saveData === true && c.type !== 'wifi') return;
  void loadFlags().catch(() => undefined);
}

export function CountryFlag({ code }: { code: string }) {
  const ready = useSyncExternalStore(onFlagsReady, flagsReady, () => false);
  const svg = ready && code ? flagSvg(code) : null;
  useEffect(() => {
    if (!ready && code) void loadFlags().catch(() => undefined);
  }, [ready, code]);
  // The SVG text is YuhShi's own generated file (yuhshi-icons), never anything a person typed.
  return <span className="flag" aria-hidden="true" data-loaded={svg ? 'true' : undefined} dangerouslySetInnerHTML={svg ? { __html: svg } : undefined} />;
}
