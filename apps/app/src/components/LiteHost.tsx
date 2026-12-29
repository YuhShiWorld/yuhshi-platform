/**
 * YuhShi Lite for a day (NOTICE 127), why it fits (128), and YuhShi kept ready without internet (registers/notice.v1.json
 * install.tryLite, install.lite, install.offline). Lite is the same YuhShi with Lite mode on, so nothing is lost either way.
 * After the day it asks once; closing that question goes back.
 */
import { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { lookAtLine, notice, whyLite, type LineDay, type LiteWhy } from '@yuhshi/registers/notice';
import { space } from '@yuhshi/tokens';
import { Button, Logo, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { deviceFacts, slowNow, today } from '../install';
import { installed, keepApp, loadedSoFar } from '../offline-app';
import { usePopUp } from '../popups';
import type { LiteChoice } from '../settings';
import { AppSheet } from './AppSheet';

declare module '../settings' {
  interface Prefs {
    /** Trying YuhShi Lite for a day (device only): what was chosen before, and until when. */
    liteTry?: { was: LiteChoice; until: number } | undefined;
    /** The days this device's line was looked at, for the suggestion of YuhShi Lite (device only, two weeks). */
    line?: LineDay[];
  }
}

const LOOK_MS = 10 * 60_000;
let opener: (() => void) | null = null;
export const openLite = (): void => opener?.();

/** Why YuhShi Lite fits this device; null when YuhShi fits, or the device doesn't tell. */
export function useWhyLite(): LiteWhy | null {
  const { prefs } = useApp();
  const [why, setWhy] = useState<LiteWhy | null>(null);
  const line = JSON.stringify(prefs.line ?? []);
  useEffect(() => {
    let live = true;
    void deviceFacts(JSON.parse(line) as LineDay[]).then((f) => live && setWhy(whyLite(f)));
    return () => { live = false; };
  }, [line]);
  return why;
}

/** Trying it, keeping it and going back, the same everywhere. */
export function useLiteTry() {
  const { prefs, setPrefs } = useApp();
  return {
    until: prefs.liteTry?.until ?? null,
    start: () => setPrefs({ liteTry: { was: prefs.lite, until: Date.now() + notice.install.tryLite.hours * 3_600_000 }, lite: 'on' }),
    keep: () => setPrefs({ lite: 'on', liteTry: undefined }),
    // On Automatic a small device would get Lite straight back, so going back always means YuhShi.
    back: () => setPrefs({ lite: 'off', liteTry: undefined }),
  };
}

export function LiteHost() {
  const { prefs, setPrefs, snap, lite, platform, w } = useApp();
  const trial = useLiteTry();
  const [asked, setAsked] = useState(false);
  const [over, setOver] = useState(false);
  const now = useRef(prefs);
  now.current = prefs;
  useEffect(() => {
    opener = () => setAsked(true);
    return () => { opener = null; };
  }, []);
  const until = trial.until;
  useEffect(() => {
    if (until === null) return setOver(false);
    const look = () => setOver(Date.now() >= until);
    look();
    const t = setInterval(look, 30_000);
    // Back after a night: asked at once, not half a minute later.
    if (Platform.OS === 'web') window.addEventListener('focus', look);
    return () => {
      clearInterval(t);
      if (Platform.OS === 'web') window.removeEventListener('focus', look);
    };
  }, [until]);
  // The line, now and then while YuhShi is open: the browser is only asked what it knows already, nothing is measured.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const look = () => {
      const slow = slowNow();
      if (slow !== null) setPrefs({ line: lookAtLine(now.current.line ?? [], today(), slow) });
    };
    const first = setTimeout(look, 5000);
    const t = setInterval(look, LOOK_MS);
    return () => { clearTimeout(first); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // YuhShi's own files, once it is quiet: what is here already, and the rest only where YuhShi is installed.
  const inside = snap.status === 'signed-in';
  const saver = prefs.videoQuality === 'data-saver' || platform.reducedData();
  useEffect(() => {
    if (Platform.OS !== 'web' || !inside || snap.connection === 'offline') return;
    let had = -1;
    const keep = () => {
      const now = loadedSoFar();
      if (now === had) return;
      had = now;
      void keepApp({ lite, whole: installed() && !saver && !platform.meteredData() });
    };
    // Again when screens were opened since, so what someone uses opens without internet too.
    const first = setTimeout(keep, notice.install.offline.startAfterSeconds * 1000);
    const later = setInterval(() => had !== -1 && keep(), 60_000);
    const leaving = () => document.visibilityState === 'hidden' && had !== -1 && keep();
    document.addEventListener('visibilitychange', leaving);
    return () => {
      clearTimeout(first);
      clearInterval(later);
      document.removeEventListener('visibilitychange', leaving);
    };
  }, [inside, snap.connection, lite, saver, platform]);
  const mine = usePopUp('lite-kept', over && !asked && inside);
  if (mine)
    return (
      <AppSheet open title={w.t('lite.over')} onClose={trial.back} testID="lite-over">
        <View style={{ gap: space.md, paddingBottom: space.sm }}>
          <Logo surface="app-header" height={32} lite />
          <Text variant="body.primary">{w.t('lite.overBody')}</Text>
          <Button fullWidth variant="secondary" label={w.t('lite.keep')} onPress={trial.keep} testID="lite-over-keep" />
          <Button fullWidth variant="secondary" label={w.t('lite.back')} onPress={trial.back} testID="lite-over-back" />
          <Text variant="body.secondary" tone="secondary">{w.t('lite.overClose')}</Text>
        </View>
      </AppSheet>
    );
  return asked ? <LiteSheet onClose={() => setAsked(false)} /> : null;
}

function LiteSheet({ onClose }: { onClose: () => void }) {
  const { w, lite } = useApp();
  const trial = useLiteTry();
  const why = useWhyLite();
  const then = (f: () => void) => () => { f(); onClose(); };
  return (
    <AppSheet open title={w.t(trial.until !== null ? 'lite.trying' : lite ? 'here.lite.on' : 'lite.try')} onClose={onClose} testID="lite-sheet">
      <View style={{ gap: space.md, paddingBottom: space.sm }}>
        <Logo surface="app-header" height={32} lite />
        {trial.until !== null ? (
          <>
            <Text variant="body.primary" testID="lite-until">{w.t('lite.until', { time: w.date(new Date(trial.until).toISOString(), { weekday: 'long', hour: 'numeric', minute: '2-digit' }) })}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('lite.nothingLost')}</Text>
            <Button fullWidth variant="secondary" label={w.t('lite.back')} onPress={then(trial.back)} testID="lite-back" />
            <Button fullWidth variant="secondary" label={w.t('lite.keep')} onPress={then(trial.keep)} testID="lite-keep" />
          </>
        ) : (
          <>
            {why ? <Text variant="body.primary" testID="lite-why">{w.t(`lite.why.${why}`)}</Text> : null}
            <Text variant={why ? 'body.secondary' : 'body.primary'} {...(why ? { tone: 'secondary' as const } : {})}>{w.t('lite.what')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('lite.nothingLost')}</Text>
            {lite ? <Button fullWidth variant="secondary" label={w.t('lite.back')} onPress={then(trial.back)} testID="lite-back" /> : (
              <>
                <Button fullWidth label={w.t('lite.day')} onPress={then(trial.start)} testID="lite-day" />
                <Button fullWidth variant="secondary" label={w.t('lite.on')} onPress={then(trial.keep)} testID="lite-on" />
              </>
            )}
          </>
        )}
      </View>
    </AppSheet>
  );
}
