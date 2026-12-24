/**
 * People, videos and apps found on YuhShi's server while someone types in Search (build session M1). The words go in
 * the body and are never kept; a slower, older answer never replaces a newer one.
 */
import { useEffect, useRef, useState } from 'react';
import { foldForSearch, SEARCH_WORDS_FROM } from '@yuhshi/registers/find';
import { useApp } from './context';
import type { StoreCard } from './store';

export type FoundPerson = { userId: string; username: string | null; displayName: string | null; nameScript: string | null; country: string | null; keepingUp: boolean };
export type FoundVideo = { id: string; format: string; title: string | null; topic: string | null; hashtags: string[]; seconds: number; wide: boolean; country: string | null; by: string | null };
export type Found = { state: 'idle' | 'looking' | 'ready' | 'offline' | 'slow'; words: string; people: FoundPerson[]; videos: FoundVideo[]; apps: StoreCard[]; more: { people: boolean; videos: boolean } };
const NOTHING: Found = { state: 'idle', words: '', people: [], videos: [], apps: [], more: { people: false, videos: false } };
/** A short rest after the last letter, so a name typed quickly is one search. */
const REST_MS = 250;

export function useFound(query: string): Found & { again: () => void } {
  const { session } = useApp();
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
        session.api.post<Pick<Found, 'people' | 'videos' | 'more'>>('/v1/search', { words }),
        // YuhStore isn't open everywhere: then there are simply no apps here.
        session.api.get<{ items: StoreCard[] }>(`/v1/store?q=${encodeURIComponent(words)}`),
      ]).then(([r, a]) => {
        if (mine !== latest.current) return;
        const apps = a.ok ? (a.data.items ?? []) : [];
        if (!r.ok) return setFound({ ...NOTHING, words, apps, state: r.code === 'rateLimited' ? 'slow' : 'offline' });
        setFound({ state: 'ready', words, people: r.data.people ?? [], videos: r.data.videos ?? [], apps, more: r.data.more ?? NOTHING.more });
      });
    }, REST_MS);
    return () => clearTimeout(timer);
  }, [words, enough, session, round]);
  return { ...found, again: () => setRound((n) => n + 1) };
}
