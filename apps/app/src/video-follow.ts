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
export function useFollowed(id: string, file: Source, stream: Stream | null | undefined, limit: Plan['limit'], local: boolean): { source: Source | null; feed: string | null; failed: () => void } {
  const { platform } = useApp();
  const listen = useListening(id);
  const [broken, setBroken] = useState(false);
  const how = stream && !local && !broken ? follower() : null;
  // The first video of a visit starts at once from the file; only Listen only waits for the engine.
  const [first] = useState(() => how === 'part' && !engine);
  const [ready, setReady] = useState(!first);
  useEffect(() => {
    if (how !== 'part') return;
    let live = true;
    void readyEngine().then((e) => live && (e ? listen && setReady(true) : setBroken(true)));
    return () => void (live = false);
  }, [how, listen]);
  const uri = streamUri(platform.apiBase, id, limit, listen);
  return useMemo(() => {
    const failed = () => setBroken(true);
    if (how === 'self') return { source: { uri, contentType: 'hls' as const, ...(file.headers ? { headers: file.headers } : {}) }, feed: null, failed };
    if (how === 'part' && ready) return { source: null, feed: uri, failed };
    return { source: file, feed: null, failed };
  }, [how, ready, uri, file]);
}

/** Feeds the player from the list, goes back to the file when that fails, and carries on from the same moment. */
export function useFeed(id: string, player: VideoPlayer, o: { feed: string | null; failed: () => void; followed: boolean; autoPlay: boolean }): void {
  const { feed, failed, followed, autoPlay } = o;
  const wants = useRef(autoPlay);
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
          seek?.remove();
        })
      : null;
    let last = at ?? 0;
    const watch = setInterval(() => (last = player.currentTime || last), 500);
    // In browsers the video library loads a changed source twice, the second time a moment later when its view is drawn
    // again: that stops a video that plays and lets one that only waits begin, with its sound. So whenever the element was
    // emptied, what should be going on is put right once there is a picture.
    const el = Platform.OS === 'web' ? document.querySelector<HTMLVideoElement>(`[data-testid="video-player-${id}"] video, video[data-testid="video-player-${id}"]`) : null;
    let emptied = false;
    const gone = () => void (emptied = true);
    const back = () => {
      if (!emptied) return;
      emptied = false;
      if (last > 1 && Math.abs(player.currentTime - last) > 1) player.currentTime = last;
      if (wants.current) player.play();
      else {
        player.pause();
        player.currentTime = 0;
      }
    };
    el?.addEventListener('emptied', gone);
    el?.addEventListener('loadeddata', back);
    return () => {
      seek?.remove();
      el?.removeEventListener('emptied', gone);
      el?.removeEventListener('loadeddata', back);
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
    let tries = 0;
    let refused = 0;
    const start = () => {
      const el = document.querySelector<HTMLVideoElement>(`[data-testid="video-player-${id}"] video, video[data-testid="video-player-${id}"]`);
      if (!el) return void (tries++ < 40 ? (timer = setTimeout(start, 25)) : failed());
      const E = engine!;
      // No more ahead than a swipe away wastes; never a larger picture than it is shown.
      hls = new E({ enableWorker: true, maxBufferLength: video.stream.aheadSeconds, maxMaxBufferLength: video.stream.aheadSeconds * 2, capLevelToPlayerSize: true, startPosition: stood.get(id) || -1 });
      hls.on(E.Events.MANIFEST_PARSED, () => {
        if (wants.current) player.play();
      });
      hls.on(E.Events.ERROR, (_e, d) => {
        // The server says no to a piece before anything played: the file at once, not after hls.js's own patient tries.
        // Slowness and a lost connection are waited out, since a whole file would be slower still.
        if (!d.fatal) return void ((d.response?.code ?? 0) >= 400 && el.readyState < 2 && ++refused >= 2 && failed());
        // Once more after a broken connection or picture; then the file.
        if (tries++ < 42 && d.type === E.ErrorTypes.MEDIA_ERROR) return hls!.recoverMediaError();
        failed();
      });
      hls.loadSource(feed);
      hls.attachMedia(el);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    start();
    return () => {
      clearTimeout(timer);
      hls?.destroy();
    };
  }, [feed, id, player, failed]);
}

/** Loads the first seconds of a video that comes next, small, so a swipe shows it at once. Never the whole file. */
export async function warmStream(base: string, id: string, limit: number): Promise<void> {
  const at = `${base}/v1/videos/${id}/stream/`;
  const get = async (url: string, range?: string) => {
    const r = await fetch(url, { credentials: 'same-origin', ...(range ? { headers: { range } } : {}) });
    return r.ok ? r : null;
  };
  const list = await (await get(streamUri(base, id, limit)))?.text();
  const level = list?.split('\n').find((l) => l && !l.startsWith('#'));
  const sound = /AUDIO="(\w+)"/.exec(list?.split('\n').find((l) => l.startsWith('#EXT-X-STREAM-INF')) ?? '')?.[1];
  for (const name of [level, sound && `${sound}.m3u8`]) {
    if (!name) continue;
    const pieces = await (await get(at + name))?.text();
    const map = /#EXT-X-MAP:URI="([^"]+)",BYTERANGE="(\d+)@(\d+)"/.exec(pieces ?? '');
    const one = /#EXT-X-BYTERANGE:(\d+)@(\d+)/.exec(pieces ?? '');
    if (!map || !one) continue;
    await get(at + map[1], `bytes=${map[3]}-${Number(map[3]) + Number(map[2]) - 1}`).then((r) => r?.arrayBuffer());
    await get(at + map[1], `bytes=${one[2]}-${Number(one[2]) + Number(one[1]) - 1}`).then((r) => r?.arrayBuffer());
  }
}
