/**
 * YuhShi Lite for a day (NOTICE 127), why it fits (128), and YuhShi kept ready without internet (registers/notice.v1.json
 * install.tryLite, install.lite, install.offline). Lite is the same YuhShi with Lite mode on, so nothing is lost either way.
 * After the day it asks once; closing that question goes back. Later by itself (point 66): Lite where the device was short
 * of space or slow for days, and YuhShi again where that is over; a question each time, never a switch.
 */
import { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { liteLater, lookAtLine, lookAtSpace, notice, whyLite, type LineDay, type LiteLater, type LiteWhy } from '@yuhshi/registers/notice';
import { space } from '@yuhshi/tokens';
import { Button, Logo, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { deviceFacts, slowNow, today } from '../install';
import { installed, keepWhole, loadedSoFar } from '../offline-app';
import { usePopUp } from '../popups';
import type { LiteChoice } from '../settings';
import { AppSheet } from './AppSheet';
import type { Navigate } from '../screens/Shell';

declare module '../settings' {
  interface Prefs {
    /** Trying YuhShi Lite for a day (device only): what was chosen before, and until when. */
    liteTry?: { was: LiteChoice; until: number } | undefined;
    /** The days this device's line was looked at, for the suggestion of YuhShi Lite (device only, two weeks). */
    line?: LineDay[];
    /** The days this device was short of space for YuhShi (device only, while it lasts). */
    tight?: string[];
    /** Why YuhShi said Lite fits, when it was switched on; not kept where the person chose Lite by themselves. */
    liteFor?: LiteWhy | undefined;
    /** When switching or moving up was last answered with no. */
    liteNo?: Partial<Record<'lite' | 'full', { at: number; times: number }>>;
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
  const no = (to: 'lite' | 'full') => ({ liteNo: { ...prefs.liteNo, [to]: { at: Date.now(), times: (prefs.liteNo?.[to]?.times ?? 0) + 1 } } });
  return {
    until: prefs.liteTry?.until ?? null,
    start: (because?: LiteWhy | null) => setPrefs({ liteFor: because ?? undefined, liteTry: { was: prefs.lite, until: Date.now() + notice.install.tryLite.hours * 3_600_000 }, lite: 'on' }),
    keep: (because?: LiteWhy | null) => setPrefs({ lite: 'on', liteTry: undefined, ...(because === undefined ? {} : { liteFor: because ?? undefined }) }),
    // On Automatic a small device would get Lite straight back, so going back always means YuhShi.
    // Going back is a no to Lite, so it isn't offered again at once.
    back: () => setPrefs({ lite: 'off', liteTry: undefined, liteFor: undefined, ...no('lite') }),
    no: (to: 'lite' | 'full') => setPrefs(no(to)),
  };
}

export function LiteHost({ nav }: { nav: Navigate }) {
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
  // Is it time for the other one? Asked at most once in a visit, and what is asked never changes under the finger.
  const [later, setLater] = useState<LiteLater | null>(null);
  const done = useRef(false);
  const liteNow = useRef(lite);
  liteNow.current = lite;
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const look = async () => {
      const facts = await deviceFacts(now.current.line ?? []);
      const p = now.current;
      const tight = lookAtSpace(p.tight ?? [], today(), facts.freeMb);
      if (tight.join() !== (p.tight ?? []).join()) setPrefs({ tight });
      if (done.current) return;
      const next = liteLater({ lite: liteNow.current, trying: p.liteTry !== undefined, because: p.liteFor, facts, tight, line: p.line ?? [], day: today(), said: p.liteNo, now: Date.now() });
      setLater((old) => (old?.to === next?.to && old?.why === next?.why ? old : next));
    };
    const first = setTimeout(() => void look(), 6000);
    const t = setInterval(() => void look(), LOOK_MS);
    const back = () => void look();
    window.addEventListener('focus', back);
    return () => { clearTimeout(first); clearInterval(t); window.removeEventListener('focus', back); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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
  // Installed, YuhShi keeps every screen once it is quiet; not with Lite, Data Saver or mobile data. What was opened is
  // kept everywhere (kept-parts.ts).
  const inside = snap.status === 'signed-in';
  const saver = prefs.videoQuality === 'data-saver' || platform.reducedData();
  useEffect(() => {
    if (Platform.OS !== 'web' || !inside || lite || saver || snap.connection === 'offline' || !installed()) return;
    let had = -1;
    const keep = () => {
      const now = loadedSoFar();
      if (now === had || platform.meteredData()) return;
      had = now;
      void keepWhole();
    };
    const first = setTimeout(keep, notice.install.offline.startAfterSeconds * 1000);
    const later = setInterval(() => had !== -1 && keep(), 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(later);
    };
  }, [inside, snap.connection, lite, saver, platform]);
  const mine = usePopUp('lite-kept', over && !asked && inside);
  const offer = usePopUp('lite-later', later !== null && !over && !asked && inside);
  if (mine)
    return (
      <AppSheet open title={w.t('lite.over')} onClose={trial.back} testID="lite-over">
        <View style={{ gap: space.md, paddingBottom: space.sm }}>
          <Logo surface="app-header" height={32} lite />
          <Text variant="body.primary">{w.t('lite.overBody')}</Text>
          <Button fullWidth variant="secondary" label={w.t('lite.keep')} onPress={() => trial.keep()} testID="lite-over-keep" />
          <Button fullWidth variant="secondary" label={w.t('lite.back')} onPress={trial.back} testID="lite-over-back" />
          <Text variant="body.secondary" tone="secondary">{w.t('lite.overClose')}</Text>
        </View>
      </AppSheet>
    );
  if (offer && later) {
    const answer = (f: () => void) => () => {
      done.current = true;
      setLater(null);
      f();
    };
    return <LaterSheet later={later} trial={trial} answer={answer} onKept={() => nav.open('settings.this-device')} />;
  }
  return asked ? <LiteSheet onClose={() => setAsked(false)} /> : null;
}

function LaterSheet({ later, trial, answer, onKept }: { later: LiteLater; trial: ReturnType<typeof useLiteTry>; answer: (f: () => void) => () => void; onKept: () => void }) {
  const { w } = useApp();
  const lite = later.to === 'lite';
  const no = answer(() => trial.no(later.to));
  return (
    <AppSheet open title={w.t(lite ? 'liteLater.lite' : 'liteLater.full')} onClose={no} testID="lite-later">
      <View style={{ gap: space.md, paddingBottom: space.sm }}>
        <Logo surface="app-header" height={32} lite={lite} />
        <Text variant="body.primary" testID="lite-later-why">{w.t(lite ? `liteLater.why.${later.why as 'space' | 'line'}` : `liteLater.over.${later.why}`)}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t(lite ? 'lite.what' : 'liteLater.fullWhat')}</Text>
        {lite && later.why === 'space' ? (
          <View style={{ gap: space.sm, alignItems: 'flex-start' }}>
            <Text variant="body.secondary" tone="secondary">{w.t('liteLater.space')}</Text>
            <Button size="sm" variant="secondary" label={w.t('liteLater.kept')} onPress={answer(() => { trial.no('lite'); onKept(); })} testID="lite-later-kept" />
          </View>
        ) : null}
        {lite ? (
          <>
            <Button fullWidth label={w.t('lite.day')} onPress={answer(() => trial.start(later.why))} testID="lite-later-day" />
            <Button fullWidth variant="secondary" label={w.t('lite.on')} onPress={answer(() => trial.keep(later.why))} testID="lite-later-on" />
          </>
        ) : <Button fullWidth label={w.t('liteLater.move')} onPress={answer(trial.back)} testID="lite-later-move" />}
        <Button fullWidth variant="secondary" label={w.t(lite ? 'perm.notNow' : 'lite.keep')} onPress={no} testID="lite-later-no" />
      </View>
    </AppSheet>
  );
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
            <Button fullWidth variant="secondary" label={w.t('lite.keep')} onPress={then(() => trial.keep())} testID="lite-keep" />
          </>
        ) : (
          <>
            {why ? <Text variant="body.primary" testID="lite-why">{w.t(`lite.why.${why}`)}</Text> : null}
            <Text variant={why ? 'body.secondary' : 'body.primary'} {...(why ? { tone: 'secondary' as const } : {})}>{w.t('lite.what')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('lite.nothingLost')}</Text>
            {lite ? <Button fullWidth variant="secondary" label={w.t('lite.back')} onPress={then(trial.back)} testID="lite-back" /> : (
              <>
                <Button fullWidth label={w.t('lite.day')} onPress={then(() => trial.start(why))} testID="lite-day" />
                <Button fullWidth variant="secondary" label={w.t('lite.on')} onPress={then(() => trial.keep(why))} testID="lite-on" />
              </>
            )}
          </>
        )}
      </View>
    </AppSheet>
  );
}
