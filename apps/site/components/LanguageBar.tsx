'use client';
import { useEffect, useState } from 'react';

/**
 * Offers the page in the reader's own language where yuhshi.com is in it, and never moves them by itself (Address
 * Framework, owner 2026-12-09). The languages are named in their own words, so nothing needs translating. It lies over
 * the foot of the page, so nothing jumps, and keeps nothing on the device.
 */
export function LanguageBar({ lang, languages, close }: { lang: string; languages: ReadonlyArray<{ code: string; name: string; dir: 'ltr' | 'rtl' }>; close: string }) {
  const [offer, setOffer] = useState<{ code: string; name: string; dir: 'ltr' | 'rtl'; href: string } | null>(null);
  useEffect(() => {
    const reads = (navigator.languages ?? [navigator.language]).map((l) => l.toLowerCase().split('-')[0]);
    if (reads.includes(lang)) return;
    const to = reads.map((r) => languages.find((l) => l.code === r)).find(Boolean);
    if (!to) return;
    const path = location.pathname.replace(new RegExp(`^/${lang}(?=/|$)`), '') || '/';
    setOffer({ ...to, href: `${to.code === 'en' ? '' : `/${to.code}`}${path === '/' && to.code !== 'en' ? '' : path}${location.search}` });
  }, [lang, languages]);
  if (!offer) return null;
  return (
    <div className="language-bar" lang={offer.code} dir={offer.dir}>
      <a href={offer.href} hrefLang={offer.code}>{offer.name}</a>
      <button
        type="button"
        aria-label={close}
        onClick={() => setOffer(null)}
      >
        ×
      </button>
    </div>
  );
}
