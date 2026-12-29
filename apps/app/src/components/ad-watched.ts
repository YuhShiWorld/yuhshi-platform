/**
 * Whether a video ad was watched (registers/ads.v1.json watched): it played to its end or for this many seconds in all,
 * whichever came first. Told once for each time it was shown, with nothing about who.
 */
import { useEffect } from 'react';
import { ads as R } from '@yuhshi/registers/ads';
import { useApp } from '../context';

interface Plays { playing: boolean; addListener: (name: 'playToEnd', fn: () => void) => { remove: () => void } }

export function useWatched(player: Plays | null, show: string | null): void {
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
    const t = setInterval(() => void (player.playing && (seconds += 1) >= R.watched.seconds && tell()), 1000);
    const end = player.addListener('playToEnd', tell);
    return () => {
      clearInterval(t);
      end.remove();
    };
  }, [player, show, session]);
}
