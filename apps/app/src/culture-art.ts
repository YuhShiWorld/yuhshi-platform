/** Culture gifts and patterns the advisors approved (registers/lenses.v1.json culture.kinds), read once a visit. */
import { useEffect, useMemo, useState } from 'react';
import type { CultureGift, CulturePattern } from '@yuhshi/registers/culture-art';
import { cultureDaysBetween } from '@yuhshi/registers/culture-days';
import { rememberCultureGifts } from '@yuhshi/registers/gifts';
import type { ChoiceOption } from '@yuhshi/ui';
import { dayHere } from './components/DayField';
import { useApp } from './context';
import { placeOptions } from './lists';
import type { AppSession } from './session';

const heard = new Set<() => void>();
const kept: { gifts?: CultureGift[]; patterns?: CulturePattern[] } = {};
/** Without a connection nothing new is known; the next opening asks again. */
async function load(from: AppSession, what: 'gifts' | 'patterns') {
  if (kept[what]) return;
  if (what === 'gifts') {
    const r = await from.api.get<{ gifts?: CultureGift[]; had?: CultureGift[] }>('/v1/gifts/culture');
    if (!r.ok || !Array.isArray(r.data.gifts)) return;
    rememberCultureGifts([...r.data.gifts, ...(r.data.had ?? [])]);
    kept.gifts = r.data.gifts;
  } else {
    const r = await from.api.get<{ patterns?: CulturePattern[] }>('/v1/patterns');
    if (!r.ok || !Array.isArray(r.data.patterns)) return;
    kept.patterns = r.data.patterns;
  }
  for (const tell of heard) tell();
}
function useKept(what: 'gifts' | 'patterns') {
  const { session } = useApp();
  const [, again] = useState(0);
  useEffect(() => {
    const tell = () => again((n) => n + 1);
    heard.add(tell);
    void load(session, what);
    return () => void heard.delete(tell);
  }, [session, what]);
}
/** Also gives every culture gift its name on a screen that shows gifts someone has. */
export function useCultureGifts(): CultureGift[] {
  useKept('gifts');
  return kept.gifts ?? NO_GIFTS;
}
export function useCulturePatterns(): CulturePattern[] {
  useKept('patterns');
  return kept.patterns ?? NO_PATTERNS;
}
const NO_GIFTS: CultureGift[] = [];
const NO_PATTERNS: CulturePattern[] = [];

/**
 * One place at a time (gifts.v1.json culture.order), so a long list stays short and none stands above another: a place with a
 * culture day today, else the reader's own, else the first.
 */
export function usePlaceOf<T extends { id: string; places: string[] }>(all: readonly T[], chosen: string | undefined): { place: string; choose: (code: string) => void; options: ChoiceOption<string>[]; shown: T[] } {
  const { w, country } = useApp();
  const [picked, choose] = useState<string | null>(null);
  const options = useMemo(() => {
    const has = new Set(all.flatMap((x) => x.places));
    return placeOptions(w, w.lang).filter((o) => has.has(o.value));
  }, [all, w]);
  const start = useMemo(() => {
    const has = (code: string | null | undefined): code is string => !!code && options.some((o) => o.value === code);
    const theirs = all.find((x) => x.id === chosen)?.places.find(has);
    const today = cultureDaysBetween(dayHere(), dayHere()).flatMap((d) => d.day.places);
    return theirs ?? (has(country) && today.includes(country) ? country : today.find(has)) ?? (has(country) ? country : (options[0]?.value ?? ''));
    // What is chosen decides only where it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, options, country]);
  const place = picked ?? start;
  return { place, choose, options, shown: all.filter((x) => x.places.includes(place)) };
}
