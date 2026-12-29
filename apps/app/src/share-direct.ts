/**
 * Share Out, direct posting in the app (owner, 2026-12-24: "directly post on it be it status, story, feed or where ever
 * applicable"). The member's connected accounts (never a token: the server keeps them sealed), connecting one with
 * the platform's own sign-in in a window of its own, sending each part of the file made on the phone to the place
 * chosen, and following each post until it is up, with honest words when it is not.
 */
import { sendPieces, sendsInPieces } from './upload-pieces';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Api, ApiResult } from './api';

export type LinkState = 'connected' | 'again' | 'off' | 'not-set-up';
export type ShareLink = { account: string; name: string; state: LinkState; handle: string | null; onlyFor: string | null };
export type DirectState = 'waiting' | 'processing' | 'posted' | 'failed' | 'attention';
export type DirectPost = { id: string; destination: string; place: string; part: number; parts: number; state: DirectState; link: string | null; problem: string | null };
export type TikTokCreator = { nickname: string | null; privacy: string[]; commentOff: boolean; duetOff: boolean; stitchOff: boolean; maxSeconds: number | null };

export const POLL_MS = 3000;
export const finished = (p: DirectPost) => p.state === 'posted' || p.state === 'failed' || p.state === 'attention';

/** The member's accounts, asked again whenever the window comes back (after signing in somewhere else). */
export function useShareLinks(api: Api, open: boolean) {
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [problem, setProblem] = useState<ApiResult<unknown> | null>(null);
  const load = useCallback(async () => {
    const r = await api.get<{ accounts: ShareLink[] }>('/v1/share/links');
    if (!r.ok) return setProblem(r);
    setProblem(null);
    setLinks(r.data.accounts);
  }, [api]);
  useEffect(() => {
    if (!open) return;
    void load();
    if (typeof window === 'undefined') return;
    const again = () => void load();
    const heard = (e: MessageEvent) => {
      if (e.origin === window.location.origin && (e.data as { type?: string })?.type === 'yuhshi-share-link') void load();
    };
    window.addEventListener('focus', again);
    window.addEventListener('message', heard);
    return () => {
      window.removeEventListener('focus', again);
      window.removeEventListener('message', heard);
    };
  }, [open, load]);
  return { links, problem, reload: load };
}

/**
 * Connect: a window is opened at once on the tap (browsers block one opened after waiting), then sent to the
 * platform's sign-in. Where no window can open, the sign-in opens in this tab and its page leads back.
 */
export async function connectAccount(api: Api, account: string, live = false): Promise<ApiResult<{ url: string }>> {
  const win = typeof window !== 'undefined' ? window.open('', 'yuhshi-connect', 'popup,width=520,height=720') : null;
  const r = await api.post<{ url: string }>(`/v1/share/links/${account}`, live ? { live: true } : undefined);
  if (!r.ok) {
    win?.close();
    return r;
  }
  if (win) win.location.href = r.data.url;
  else if (typeof window !== 'undefined') window.location.assign(r.data.url);
  return r;
}

export const disconnectAccount = (api: Api, account: string) => api.del(`/v1/share/links/${account}`);

/** Sends each part of the made file to the place chosen; the server carries each on by itself. */
export async function postDirect(
  api: Api,
  a: { video: string; destination: string; files: File[]; caption: string; tiktok?: { privacy: string; comments: boolean; duet: boolean; stitch: boolean } | null },
  onPart?: (k: number) => void,
): Promise<ApiResult<{ post: DirectPost }>[]> {
  const out: ApiResult<{ post: DirectPost }>[] = [];
  for (let i = 0; i < a.files.length; i++) {
    const q = new URLSearchParams({ video: a.video, destination: a.destination, part: String(i + 1), parts: String(a.files.length), caption: a.caption });
    if (a.tiktok) {
      q.set('privacy', a.tiktok.privacy);
      q.set('comments', a.tiktok.comments ? '1' : '0');
      q.set('duet', a.tiktok.duet ? '1' : '0');
      q.set('stitch', a.tiktok.stitch ? '1' : '0');
    }
    // A big one goes in pieces: no single upload may be larger than what stands in front of YuhShi lets through.
    const file = a.files[i]!;
    const r = sendsInPieces(file.size)
      ? await sendPieces<{ post: DirectPost }>(api, file, { piece: (set, n) => `/v1/share/pieces?set=${set}&n=${n}`, finish: (set, count) => api.post<{ post: DirectPost }>(`/v1/share/posts?${q.toString()}`, { set, count }) })
      : await api.upload<{ post: DirectPost }>(`/v1/share/posts?${q.toString()}`, file, 'video/mp4');
    out.push(r);
    onPart?.(i + 1);
    if (!r.ok) break;
  }
  return out;
}

/** The posts of one video, asked every few seconds while any is still on its way and the sheet is open. */
export function useDirectPosts(api: Api, video: string, open: boolean) {
  const [posts, setPosts] = useState<DirectPost[]>([]);
  const live = useRef(true);
  const load = useCallback(async () => {
    const r = await api.get<{ posts: DirectPost[] }>(`/v1/share/posts?video=${encodeURIComponent(video)}`);
    if (r.ok && live.current) setPosts(r.data.posts);
    return r.ok ? r.data.posts : null;
  }, [api, video]);
  useEffect(() => {
    live.current = true;
    if (!open) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const go = async () => {
      const got = await load();
      if (live.current && got && got.some((p) => !finished(p))) t = setTimeout(() => void go(), POLL_MS);
    };
    void go();
    return () => {
      live.current = false;
      if (t) clearTimeout(t);
    };
  }, [open, load]);
  return { posts, reload: load, again: (id: string) => api.post(`/v1/share/posts/${id}/again`).then(() => load()) };
}
