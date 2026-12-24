/**
 * Meet someone from a country now (open build list B9, "Places"): a country page, the Keep ups row or YuhHome hands
 * YuhHop the country to meet someone from, then opens it. The choice lives only for this visit (in memory, never
 * stored on the phone or the server beyond the queue), and Anywhere is the start every other time.
 */
import { useCallback, useState } from 'react';

let chosen: string | null = null;

/** Sets the country YuhHop starts with (null: anywhere). Opening YuhHop is the caller's own navigation. */
export function meetFrom(country: string | null): void {
  chosen = country && /^[A-Z]{2}$/.test(country) ? country : null;
}

/** The country YuhHop meets someone from: the one handed over, else anywhere; never your own country. */
export function useHopCountry(own: string | null | undefined): [string | null, (c: string | null) => void] {
  const [country, setState] = useState<string | null>(() => (chosen && chosen !== own ? chosen : null));
  const set = useCallback((c: string | null) => {
    chosen = c;
    setState(c);
  }, []);
  return [country && country !== own ? country : null, set];
}

/** What the queue is sent: the countries to meet someone from (the server takes up to 20; empty is anywhere). */
export function hopCountries(country: string | null): string[] {
  return country ? [country] : [];
}

/** Whether a place can offer "Meet someone from it now": never your own country (YuhHop is always across borders). */
export function canMeetFrom(country: string | null | undefined, own: string | null | undefined): boolean {
  return !!country && /^[A-Z]{2}$/.test(country) && country !== own;
}
