/**
 * Whether a video ad was watched (registers/ads.v1.json watched): it played to its end or for this many seconds in all,
 * whichever came first. Told once for each time it was shown, with nothing about who.
 */
import { useEffect, useRef } from 'react';
import { ads as R } from '@yuhshi/registers/ads';
import { useApp } from '../context';

interface Plays { playing: boolean; currentTime: number; play: () => void; pause: () => void; addListener: (name: 'playToEnd', fn: () => void) => { remove: () => void } }

/** The part of a video an ad plays (registers/ads.v1.json cut): from where the business says, and no further. */
export interface Cut { from?: number; seconds: number }
export function useCut(player: Plays | null, cut: Cut | null, onEnd?: () => void): void {
  const end = useRef(onEnd);
  end.current = onEnd;
  const [from, seconds] = [cut?.from, cut?.seconds ?? 0];
  useEffect(() => {
    if (!player || from === undefined) return;
    let over = false;
    const look = () => {
      const t = player.currentTime;
      if (over) {
        // Played again after its end: from the beginning of the part.
        if (player.playing) {
          over = false;
          player.currentTime = from;
        }
      } else if (t >= from + seconds) {
        over = true;
        player.pause();
        end.current?.();
      } else if (player.playing && t < from - 0.5) player.currentTime = from;
    };
    look();
    const timer = setInterval(look, 200);
    return () => clearInterval(timer);
  }, [player, from, seconds]);
}

export function useWatched(player: Plays | null, show: string | null, cut: Cut | null = null): void {
  // A part shorter than that is watched once all of it has played.
  const enough = Math.min(R.watched.seconds, cut?.from === undefined ? Infinity : Math.floor(cut.seconds));
  const { session } = useApp();
  useEffect(() => {
    if (!player || !show) return;
    let seconds = 0;
    let told = false;
    const tell = () => {
      if (told) return;
      told = true;
      clearInterval(t);
      void session.api.post(`/v1/ads/shows/${show}`, { did: 'watched' });
    };
    // Only seconds it really played: a pause doesn't count.
    const t = setInterval(() => void (player.playing && (seconds += 1) >= enough && tell()), 1000);
    const end = player.addListener('playToEnd', tell);
    return () => {
      clearInterval(t);
      end.remove();
    };
  }, [player, show, session, enough]);
}
