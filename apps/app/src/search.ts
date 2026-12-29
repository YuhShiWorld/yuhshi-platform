/**
 * People, videos, apps and what every service offers, found on YuhShi's server while someone types in Search (build session M1). The words go in
 * the body and are never kept; a slower, older answer never replaces a newer one.
 */
import { useEffect, useRef, useState } from 'react';
import type { WordKey } from '@yuhshi/i18n';
import { findMatches, foldForSearch, SEARCH_WORDS_FROM } from '@yuhshi/registers/find';
import { useApp } from './context';
import type { StoreCard } from './store';

export type FoundPerson = { userId: string; username: string | null; displayName: string | null; nameScript: string | null; country: string | null; keepingUp: boolean };
export type FoundVideo = { id: string; format: string; title: string | null; topic: string | null; hashtags: string[]; seconds: number; wide: boolean; country: string | null; by: string | null };
export type ThingKind = 'course' | 'event' | 'experience' | 'item' | 'service' | 'shop' | 'space' | 'kin' | 'post';
export type FoundThing = { kind: ThingKind; id: string; name: string; by: string | null; place: string | null; at: string | null };
export type Found = { state: 'idle' | 'looking' | 'ready' | 'offline' | 'slow'; words: string; people: FoundPerson[]; videos: FoundVideo[]; apps: StoreCard[]; things: FoundThing[]; more: { people: boolean; videos: boolean; things?: ThingKind[] } };
const NOTHING: Found = { state: 'idle', words: '', people: [], videos: [], apps: [], things: [], more: { people: false, videos: false, things: [] } };
/** A short rest after the last letter, so a name typed quickly is one search. */
const REST_MS = 250;
const KIN_SHOWN = 20;

export function useFound(query: string): Found & { again: () => void } {
  const { session, w } = useApp();
  // YuhKin's groups are few and have their names in each language here, so they are read once and searched on the device.
  const kin = useRef<Array<{ id: string; interest: string; name: string | null }> | null>(null);
  const [found, setFound] = useState<Found>(NOTHING);
  const [round, setRound] = useState(0);
  const latest = useRef(0);
  const words = query.trim().slice(0, 80);
  const enough = foldForSearch(words).replace(/[^\p{L}\p{N}]/gu, '').length >= SEARCH_WORDS_FROM;
  useEffect(() => {
    const mine = (latest.current += 1);
    if (!enough) return setFound(NOTHING);
    setFound((f) => ({ ...f, state: 'looking' }));
    const timer = setTimeout(() => {
      void Promise.all([
        session.api.post<Pick<Found, 'people' | 'videos' | 'things' | 'more'>>('/v1/search', { words, lang: w.lang }),
        // YuhStore isn't open everywhere: then there are simply no apps here.
        session.api.get<{ items: StoreCard[] }>(`/v1/store?q=${encodeURIComponent(words)}`),
        kin.current ? null : session.api.get<{ groups: Array<{ id: string; interest: string; core: boolean; name: string | null }> }>('/v1/kin').then((k) => void (k.ok && (kin.current = (k.data.groups ?? []).map((g) => ({ id: g.id, interest: g.interest, name: g.core ? null : g.name }))))),
      ]).then(([r, a]) => {
        if (mine !== latest.current) return;
        const apps = a.ok ? (a.data.items ?? []) : [];
        if (!r.ok) return setFound({ ...NOTHING, words, apps, state: r.code === 'rateLimited' ? 'slow' : 'offline' });
        setFound({ state: 'ready', words, people: r.data.people ?? [], videos: r.data.videos ?? [], things: [...(r.data.things ?? []), ...findMatches((kin.current ?? []).map((g) => ({ kind: 'kin' as const, id: g.id, name: g.name ?? w.t(`interest.${g.interest}` as WordKey), by: null, place: null, at: null })), words, { name: (g) => g.name }).slice(0, KIN_SHOWN)], apps, more: r.data.more ?? NOTHING.more });
      });
    }, REST_MS);
    return () => clearTimeout(timer);
  }, [words, enough, session, round, w]);
  return { ...found, again: () => setRound((n) => n + 1) };
}
