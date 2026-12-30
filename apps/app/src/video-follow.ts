/**
 * Video that follows the connection (registers/video.v1.json stream; rule "video-stream"). Where YuhShi's server has made a
 * video's sizes, the player moves between them by itself as the connection changes, and Listen only fetches the sound alone.
 *
 * On phones and in browsers that play such a list themselves, that player does it. In the others hls.js does (Apache-2.0),
 * fetched after the first video of a visit started, so that one never waits for it. Whatever fails, and every video whose
 * sizes aren't made yet, plays the phone's own copy from the same moment.
 */
import type { VideoPlayer } from 'expo-video';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { video } from '@yuhshi/registers/video';
import type Hls from 'hls.js';
import { useApp } from './context';
import type { Plan } from './video-data';

export type Stream = { listenBytes: number | null };
const LIST = 'application/vnd.apple.mpegurl';
/** Main profile H.264 with AAC: what the server makes. */
const CODECS = 'video/mp4; codecs="avc1.4d401f,mp4a.40.2"';

/** Who moves between the sizes here: hls.js, the player itself, or nobody (then the file plays). */
export function follower(): 'part' | 'self' | null {
  if (Platform.OS !== 'web') return 'self';
  if (typeof document === 'undefined') return null;
  const g = globalThis as { ManagedMediaSource?: typeof MediaSource };
  const source = g.ManagedMediaSource ?? (typeof MediaSource === 'undefined' ? undefined : MediaSource);
  if (source?.isTypeSupported?.(CODECS)) return 'part';
  return document.createElement('video').canPlayType(LIST) ? 'self' : null;
}

let engine: typeof Hls | null = null;
let coming: Promise<typeof Hls | null> | null = null;
/** Fetches hls.js once; null when it can't be had now. */
export const readyEngine = (): Promise<typeof Hls | null> =>
  (coming ??= import('hls.js').then((m) => (engine = m.default), () => ((coming = null), null)));

/** The address of a video's list: no higher than the person's own choice, and which size their player would use. */
export function streamUri(base: string, id: string, limit: number, listen = false): string {
  if (listen) return `${base}/v1/videos/${id}/stream/listen.m3u8`;
  const want = video.renditions.find((r) => r.made === 'on-demand' && r.height === limit)?.id;
  return `${base}/v1/videos/${id}/stream/video.m3u8?most=${limit}${want ? `&want=${want}` : ''}`;
}

// ---- Listen only: one video at a time, off again with the next one. ----
let listening: string | null = null;
const heard = new Set<() => void>();
export function setListening(id: string | null): void {
  listening = id;
  for (const tell of heard) tell();
}
export const useListening = (id: string): boolean => useSyncExternalStore((f) => (heard.add(f), () => void heard.delete(f)), () => listening === id, () => false);

/** Where a video stood when its player was changed for another one (Listen only on or off, or back to the file). */
const stood = new Map<string, number>();

type Source = { uri: string; headers?: Record<string, string>; contentType?: 'hls'; useCaching?: boolean };
/**
 * What the player gets: the file as before, a list it follows itself, or nothing while hls.js feeds it (`feed`).
 */
export function useFollowed(id: string, file: Source, stream: Stream | null | undefined, limit: Plan['limit'], local: boolean, on = true): { source: Source | null; feed: string | null; failed: () => void } {
  const { platform } = useApp();
  const listen = useListening(id);
  const [broken, setBroken] = useState(false);
  const how = stream && !local && !broken ? follower() : null;
  // The first video of a visit starts at once from the file; only Listen only waits for the engine.
  // One that only gets ready waits for the engine, so it never fetches its whole file; if it is watched before that, the file.
  const [first, setFirst] = useState(() => how === 'part' && !engine && on);
  const [ready, setReady] = useState(() => !(how === 'part' && !engine));
  const waits = how === 'part' && !ready && !first && !on;
  useEffect(() => {
    if (how === 'part' && !ready && on) setFirst(true);
  }, [how, ready, on]);
  useEffect(() => {
    if (how !== 'part') return;
    let live = true;
    void readyEngine().then((e) => live && (e ? (listen || !first) && setReady(true) : setBroken(true)));
    return () => void (live = false);
  }, [how, listen, first]);
  const uri = streamUri(platform.apiBase, id, limit, listen);
  return useMemo(() => {
    const failed = () => setBroken(true);
    if (how === 'self') return { source: { uri, contentType: 'hls' as const, ...(file.headers ? { headers: file.headers } : {}) }, feed: null, failed };
    if (how === 'part' && ready) return { source: null, feed: uri, failed };
    return { source: waits ? null : file, feed: null, failed };
  }, [how, ready, waits, uri, file]);
}

/** Feeds the player from the list, goes back to the file when that fails, and carries on from the same moment. */
export function useFeed(id: string, player: VideoPlayer, o: { feed: string | null; failed: () => void; followed: boolean; autoPlay: boolean }): void {
  const { feed, failed, followed, autoPlay } = o;
  // Off while the video only gets ready, on once it is watched (video-deck.tsx).
  const wants = useRef(autoPlay);
  wants.current = autoPlay;
  const list = useRef<Hls | null>(null);
  useEffect(() => {
    if (list.current) list.current.config.maxBufferLength = autoPlay ? video.stream.aheadSeconds : video.stream.waitingSeconds;
    // Phones: only the first seconds of a video that waits; as the player likes once it is watched.
    else if (Platform.OS !== 'web') player.bufferOptions = { preferredForwardBufferDuration: autoPlay ? 0 : video.stream.waitingSeconds };
  }, [autoPlay, player]);
  useEffect(() => {
    const at = stood.get(id);
    stood.delete(id);
    if (at) player.currentTime = at;
    // Taking over from another player or source of the same video: from its moment, and playing on. A browser drops the first
    // play() while the new source is still being put in, so it is asked again once there is something to play.
    const seek = at !== undefined
      ? player.addListener('statusChange', ({ status }) => {
          if (status !== 'readyToPlay') return;
          if (at && Math.abs(player.currentTime - at) > 1) player.currentTime = at;
          if (wants.current) player.play();
          // One that only gets ready stays still: a changed source starts by itself in a browser.
          else player.pause();
          seek?.remove();
        })
      : null;
    // A browser loads the new source twice (the player puts it in, then the page draws it), and says it is ready only once:
    // so for a moment the <video> itself is asked.
    const el = seek && Platform.OS === 'web' ? document.querySelector<HTMLVideoElement>(`[data-testid="video-player-${id}"] video`) : null;
    const again = () => (wants.current ? player.play() : player.pause());
    el?.addEventListener('canplay', again);
    const settled = setTimeout(() => el?.removeEventListener('canplay', again), 1500);
    let last = at ?? 0;
    const watch = setInterval(() => (last = player.currentTime || last), 500);
    return () => {
      seek?.remove();
      clearTimeout(settled);
      el?.removeEventListener('canplay', again);
      clearInterval(watch);
      stood.set(id, last > 0.5 ? last : 0);
      // Kept only for the player that takes over at once, never for the next visit to this video.
      setTimeout(() => stood.delete(id), 4000);
    };
  }, [id, player, feed]);
  useEffect(() => {
    if (!followed) return;
    const on = player.addListener('statusChange', ({ status }) => {
      if (status === 'error') failed();
    });
    return () => on.remove();
  }, [player, followed, failed]);
  useEffect(() => {
    if (!feed || !engine || Platform.OS !== 'web') return;
    let hls: Hls | null = null;
    // It lets go of the <video> before the file goes in: letting go after it emptied the file again and the video stood still.
    const giveUp = () => {
      hls?.destroy();
      hls = null;
      list.current = null;
      failed();
    };
    let tries = 0;
    let refused = 0;
    const start = () => {
      const el = document.querySelector<HTMLVideoElement>(`[data-testid="video-player-${id}"] video, video[data-testid="video-player-${id}"]`);
      if (!el) return void (tries++ < 40 ? (timer = setTimeout(start, 25)) : giveUp());
      const E = engine!;
      // No more ahead than a swipe away wastes; never a larger picture than it is shown.
      hls = new E({ enableWorker: true, maxBufferLength: wants.current ? video.stream.aheadSeconds : video.stream.waitingSeconds, maxMaxBufferLength: video.stream.aheadSeconds * 2, capLevelToPlayerSize: true, startPosition: stood.get(id) || -1 });
      hls.on(E.Events.MANIFEST_PARSED, () => {
        if (wants.current) player.play();
      });
      hls.on(E.Events.ERROR, (_e, d) => {
        // The server says no to a piece before anything played: the file at once, not after hls.js's own patient tries.
        // Slowness and a lost connection are waited out, since a whole file would be slower still.
        if (!d.fatal) return void ((d.response?.code ?? 0) >= 400 && el.readyState < 2 && ++refused >= 2 && giveUp());
        // Once more after a broken connection or picture; then the file.
        if (tries++ < 42 && d.type === E.ErrorTypes.MEDIA_ERROR) return hls!.recoverMediaError();
        giveUp();
      });
      list.current = hls;
      hls.loadSource(feed);
      hls.attachMedia(el);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    start();
    return () => {
      clearTimeout(timer);
      hls?.destroy();
      list.current = null;
    };
  }, [feed, id, player, failed]);
}
