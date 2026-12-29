/**
 * Whether a video ad was watched (registers/ads.v1.json watched): it played to its end or for this many seconds in all,
 * whichever came first. Told once for each time it was shown, with nothing about who.
 */
import { useEffect, useRef } from 'react';
import { ads as R, videoStep } from '@yuhshi/registers/ads';
import { useApp } from '../context';

interface Plays { playing: boolean; currentTime: number; duration?: number; play: () => void; pause: () => void; addListener: (name: 'playToEnd', fn: () => void) => { remove: () => void } }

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
    let step = -1;
    const whole = () => cut?.seconds || player.duration || 0;
    // How far it really played (registers/ads.v1.json results.video): each step once, as it is reached.
    const played = (ended = false) => {
      const at = seconds ? videoStep(seconds, whole()) : -1;
      const last = R.results.video.steps.length - 1;
      return reach(ended && at >= last - 1 ? last : at);
    };
    const reach = (at: number) => {
      if (at <= step) return;
      step = at;
      void session.api.post(`/v1/ads/shows/${show}`, { did: 'played', step });
    };
    const tell = () => {
      if (told) return;
      told = true;
      void session.api.post(`/v1/ads/shows/${show}`, { did: 'watched' });
    };
    // Only seconds it really played: a pause doesn't count.
    const t = setInterval(() => {
      if (!player.playing) return;
      seconds += 1;
      played();
      if (seconds >= enough) tell();
    }, 1000);
    const end = player.addListener('playToEnd', () => {
      played(true);
      tell();
    });
    return () => {
      clearInterval(t);
      end.remove();
    };
  }, [player, show, session, enough, cut?.seconds]);
}
