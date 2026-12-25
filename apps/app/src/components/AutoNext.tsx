/**
 * Replay and play next (owner, 2026-12-23; rule "auto-next", `registers/video.v1.json` `playback.autoNext`): the hook
 * that follows one video to its end and the two small parts it shows: "Still watching?" and "Next in 5".
 */
import { wasUseful } from '../popups';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { Button, Text, useCinema } from '@yuhshi/ui';
import { parts, radius, space } from '@yuhshi/tokens';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';
import { afterEnd, askNow, autoNextRules, idle, lowPower, movedOn, played, stillHere, testIdle, watchActivity } from '../auto-next';
import type { Handle } from '../screens/watch-tools';

export interface AutoNextFacts {
  handle: Handle | null;
  id: string;
  seconds: number;
  /** One of several in a set. */
  inSet: boolean;
  /** More than one YuhBit. */
  bits: boolean;
  /** This video is the one on screen. */
  active: boolean;
  /** A sheet, the keyboard, the controls circle or the lock is open, or a finger is down: nothing happens by itself. */
  busy: boolean;
  /** The person's choice, a screen reader, YuhShi Lite, a still with Play, a YuhYarn, your own video. */
  off: boolean;
  /** Mobile data or Data Saver: "Still watching?" comes at the shorter time. */
  metered: boolean;
  onNext: () => void;
}

export function useAutoNext(f: AutoNextFacts) {
  const [asking, setAsking] = useState(false);
  const [nextIn, setNextIn] = useState<number | null>(null);
  const plays = useRef(0);
  const endWaits = useRef(false);
  const low = useRef(false);
  const facts = useRef(f);
  facts.current = f;

  // A new video starts its own count.
  useEffect(() => {
    plays.current = 0;
    endWaits.current = false;
    setAsking(false);
    setNextIn(null);
    void lowPower().then((v) => (low.current = v));
  }, [f.id]);

  // Preview builds only: the screen checks open the question at once, with no video playing.
  useEffect(() => {
    if (f.active && !f.off && testIdle() === 0) setAsking(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.id, f.active, f.off]);

  // On the web every touch, click, key and wheel says "still here"; the phone apps say it from the player's surface.
  useEffect(() => (Platform.OS === 'web' ? watchActivity() : undefined), []);

  const end = useCallback(() => {
    const c = facts.current;
    const p = c.handle?.player;
    if (!p) return;
    plays.current += 1;
    wasUseful('video-finished');
    const what = afterEnd({ seconds: c.seconds, plays: plays.current, inSet: c.inSet, bits: c.bits, careful: low.current, off: c.off });
    if (what === 'replay') {
      p.currentTime = 0;
      p.play();
    } else if (what === 'next') {
      movedOn();
      c.onNext();
    } else if (what === 'next-up') setNextIn(autoNextRules.nextUp.countdownSeconds);
  }, []);

  // The end of the video: ask first if it is time to, otherwise replay or move on.
  useEffect(() => {
    const p = f.handle?.player;
    if (!p || f.off) return;
    const sub = p.addListener?.('playToEnd', () => {
      const c = facts.current;
      if (!c.active || c.busy) return;
      // Asked before the next video loads, so the fifth move never spends data on a video nobody sees.
      const now = idle();
      const moving = afterEnd({ seconds: c.seconds, plays: plays.current + 1, inSet: c.inSet, bits: c.bits, careful: low.current, off: c.off }) !== 'replay';
      if (askNow({ idleSeconds: now.idleSeconds, moves: now.moves + (moving ? 1 : 0), careful: low.current || c.metered, seconds: c.seconds, atEnd: true })) {
        endWaits.current = true;
        setAsking(true);
        return;
      }
      end();
    });
    return () => sub?.remove();
  }, [f.handle, f.off, end]);

  // While it plays untouched the clock runs; when it is time, the video pauses and asks.
  useEffect(() => {
    if (!f.handle || f.off || !f.active || asking) return;
    const t = setInterval(() => {
      const c = facts.current;
      const p = c.handle?.player;
      if (!p?.playing || c.busy) return;
      played(1000);
      if (askNow({ ...idle(), careful: low.current || c.metered, seconds: c.seconds, atEnd: false })) {
        p.pause();
        setAsking(true);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [f.handle, f.off, f.active, asking]);

  // "Next in 5": a long video on its own never rolls into another without a moment to stop it.
  useEffect(() => {
    if (nextIn === null) return;
    if (facts.current.busy) return;
    if (nextIn <= 0) {
      setNextIn(null);
      movedOn();
      facts.current.onNext();
      return;
    }
    const t = setTimeout(() => setNextIn((n) => (n === null ? null : n - 1)), 1000);
    return () => clearTimeout(t);
  }, [nextIn, f.busy]);

  const keep = useCallback(() => {
    stillHere();
    setAsking(false);
    if (endWaits.current) {
      endWaits.current = false;
      end();
    } else facts.current.handle?.player.play();
  }, [end]);
  const stop = useCallback(() => {
    stillHere();
    endWaits.current = false;
    setAsking(false);
  }, []);
  const cancelNext = useCallback(() => {
    stillHere();
    setNextIn(null);
  }, []);
  return { asking, keep, stop, nextIn, cancelNext, playNow: useCallback(() => setNextIn(0), []) };
}

/** "Still watching?": the video is paused; Keep watching carries on, Stop here leaves it paused. Closing it means you are here. */
export function StillWatching({ open, onKeep, onStop }: { open: boolean; onKeep: () => void; onStop: () => void }) {
  const { w } = useApp();
  if (!open) return null;
  return (
    <AppSheet open layer="overlay" title={w.t('autoNext.stillWatching')} onClose={onKeep} testID="still-watching">
      <View style={{ gap: space.md, paddingBottom: space.md }}>
        <Text variant="body.secondary" tone="secondary">{w.t('autoNext.stillWatchingHint')}</Text>
        <Button label={w.t('autoNext.keepWatching')} icon="play" onPress={onKeep} testID="still-watching-keep" />
        <Button variant="secondary" label={w.t('autoNext.stopHere')} onPress={onStop} testID="still-watching-stop" />
      </View>
    </AppSheet>
  );
}

/** "Next in 5" with Play now and Cancel, low on the video. */
export function NextUp({ seconds, onCancel, onNow }: { seconds: number | null; onCancel: () => void; onNow: () => void }) {
  const { w } = useApp();
  const cinema = useCinema();
  if (seconds === null) return null;
  return (
    <View accessibilityLiveRegion="polite" style={{ alignSelf: 'center', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingVertical: space.xs, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: cinema.glassBorder, backgroundColor: cinema.glassSolid, maxWidth: '100%' }} testID="next-up">
      <Text variant="label.control" color={cinema.ink} style={parts.rail.textShadow}>{w.t('autoNext.nextIn', { n: String(Math.max(0, seconds)) })}</Text>
      <Button size="sm" label={w.t('autoNext.playNow')} onPress={onNow} testID="next-up-now" />
      <Button size="sm" variant="secondary" label={w.t('common.cancel')} onPress={onCancel} testID="next-up-cancel" />
    </View>
  );
}
