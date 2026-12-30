/**
 * Installing YuhShi, or YuhShi Lite where the device is a small one (NOTICE; registers/notice.v1.json install). It comes
 * by itself from the second useful visit, when it is its turn, and is always in Settings. Not now waits 14 days, then
 * 60, then it is only in Settings. Lite is the same YuhShi with Lite mode on; either is one tap away.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { mayOfferInstall, whyLite, type LiteWhy } from '@yuhshi/registers/notice';
import { space } from '@yuhshi/tokens';
import { Button, Logo, Text } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { useApp } from '../context';
import { deviceFacts, installNow, installWay, onInstall, type InstallWay } from '../install';
import { keepWhole, toLoad } from '../offline-app';
import { onUseful, usePopUp } from '../popups';
import { AppSheet } from './AppSheet';
import { useWide } from './Chrome';
import { HomeCode } from './HomeCode';
import { CopyPage, InsideSheet } from './InsideApp';
import { QrCode } from './QrCode';
import type { Navigate } from '../screens/Shell';

declare module '../settings' {
  interface Prefs {
    /** Installing (device only): useful visits so far, and when "Not now" was said. */
    install?: { visits: number; day: string; no?: { at: number; times: number }; /** Asked to be shown this again on Wi-Fi. */ wifi?: boolean };
  }
}

const APP = 'https://app.yuhshi.com';
let opener: (() => void) | null = null;
export const openInstall = (): void => opener?.();
/** The way to install here, following the browser when it is ready for its button. */
export function useInstallWay(): InstallWay {
  const [way, setWay] = useState(installWay);
  useEffect(() => onInstall(() => setWay(installWay())), []);
  return way;
}

export function InstallHost({ nav }: { nav: Navigate }) {
  const { prefs, setPrefs, snap, platform } = useApp();
  const way = useInstallWay();
  const [offered, setOffered] = useState(false);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    opener = () => setAsked(true);
    return () => { opener = null; };
  }, []);
  const seen = prefs.install;
  useEffect(() => onUseful(() => {
    // One useful visit a day at most, so one long evening is one visit.
    const day = new Date().toISOString().slice(0, 10);
    const visits = seen?.day === day ? seen.visits : (seen?.visits ?? 0) + 1;
    if (seen?.day !== day) setPrefs({ install: { ...seen, visits, day } });
    if (mayOfferInstall({ usefulVisits: visits, installed: way === 'here', able: way !== 'none' && way !== 'elsewhere', teen: false, said: seen?.no, now: Date.now() })) setOffered(true);
  }), [seen, way, setPrefs]);
  // "Install on Wi-Fi": it comes back once this device is on Wi-Fi, when it is its turn.
  const wifi = seen?.wifi === true;
  useEffect(() => {
    if (!wifi || way === 'here') return;
    const look = () => platform.onWifi() === true && setOffered(true);
    look();
    return platform.onConnectionChange(look);
  }, [wifi, way, platform]);
  const mine = usePopUp('install', offered && !asked && snap.status === 'signed-in');
  const close = (later?: 'wifi') => {
    if (later) setPrefs({ install: { visits: seen?.visits ?? 0, day: seen?.day ?? '', ...(seen?.no ? { no: seen.no } : {}), wifi: true } });
    else if (!asked) setPrefs({ install: { visits: seen?.visits ?? 0, day: seen?.day ?? '', no: { at: Date.now(), times: (seen?.no?.times ?? 0) + 1 } } });
    setOffered(false);
    setAsked(false);
  };
  return asked || mine ? way === 'inside' ? <InsideSheet onClose={() => close()} /> : <InstallSheet way={way} onClose={close} onBasic={() => { close(); nav.open('settings.basic-phone'); }} /> : null;
}

function InstallSheet({ way, onClose, onBasic }: { way: InstallWay; onClose: (later?: 'wifi') => void; onBasic: () => void }) {
  const { w, setPrefs, prefs, platform, lite: liteNow } = useApp();
  // The code for a phone is for people at a computer, never on the phone itself.
  const wide = useWide();
  const [kind, setKind] = useState<'full' | 'lite' | null>(null);
  const [why, setWhy] = useState<LiteWhy | null>(null);
  const [size, setSize] = useState<{ full: number; lite: number } | null>(null);
  const [steps, setSteps] = useState(false);
  const [done, setDone] = useState(way === 'here');
  useEffect(() => {
    let live = true;
    void Promise.all([deviceFacts(prefs.line), toLoad(false), toLoad(true)]).then(([f, full, small]) => {
      if (!live) return;
      const because = whyLite(f);
      setWhy(because);
      if (full !== null && small !== null) setSize({ full, lite: small });
      setKind(liteNow || because ? 'lite' : 'full');
    });
    return () => { live = false; };
    // Once: what is suggested never changes under the finger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!kind) return null;
  const go = async (k: 'full' | 'lite') => {
    setKind(k);
    setPrefs({ lite: k === 'lite' ? 'on' : 'off', liteTry: undefined, liteFor: k === 'lite' ? (why ?? undefined) : undefined });
    // The size was shown before this tap, so what is missing is loaded now, on any connection.
    if (k === 'full') void keepWhole();
    if (way !== 'button') return setSteps(true);
    if (await installNow()) setDone(true);
  };
  const lite = kind === 'lite';
  const other = lite ? 'full' : 'lite';
  const load = (n: number) => (n < 50 * 1024 ? w.t('install.nothing') : w.t('install.about', { size: w.size(n) }));
  const onData = platform.onWifi() === false;
  const words = way === 'button' ? 'other' : way;
  return (
    <AppSheet open title={w.t(done ? 'install.rowOn' : way === 'elsewhere' ? 'install.phoneNone' : lite ? 'install.titleLite' : 'install.title')} onClose={() => onClose()} testID="install-sheet">
      <View style={{ gap: space.md, paddingBottom: space.sm }}>
        <Logo surface="app-header" height={32} lite={lite} />
        {done ? <Text variant="body.primary" accessibilityLiveRegion="polite" testID="install-done">{w.t('install.done')}</Text> : way === 'none' ? (
          <Text variant="body.primary" testID="install-none">{w.t('install.desktop.none')}</Text>
        ) : way === 'elsewhere' ? (
            <View style={{ gap: space.md }} testID="install-none">
              <Text variant="body.primary">{w.t('install.phoneNoneWhy')}</Text>
              <CopyPage address={APP} testID="install" />
              {lite && !liteNow ? (
                <View style={{ gap: space.sm, alignItems: 'flex-start' }}>
                  <Text variant="body.secondary" tone="secondary">{w.t('install.phoneLite')}</Text>
                  <Button size="sm" variant="secondary" label={w.t('install.liteOn')} onPress={() => setPrefs({ lite: 'on', liteTry: undefined, liteFor: why ?? undefined })} testID="install-lite-on" />
                </View>
              ) : null}
              <View style={{ gap: space.sm, alignItems: 'flex-start' }}>
                <Text variant="body.secondary" tone="secondary">{w.t('install.basicWhy')}</Text>
                <Button size="sm" variant="secondary" label={w.t('install.basic')} onPress={onBasic} testID="install-basic" />
              </View>
            </View>
        ) : steps ? (
          <View style={{ gap: space.sm }} testID="install-steps">
            <Text variant="label.control">{w.t('install.how')}</Text>
            {[1, 2].map((n) => <Text key={n} variant="body.primary">{`${w.number(n)}. ${w.t(`install.${words}.${n}` as WordKey)}`}</Text>)}
            {way === 'ios' ? <HomeCode /> : null}
          </View>
        ) : (
          <>
            {lite && why && !liteNow ? <Text variant="body.primary" testID="install-why">{w.t(`lite.why.${why}`)}</Text> : null}
            <Text variant="body.primary">{w.t(lite ? 'install.bodyLite' : 'install.body')}</Text>
            {size ? <Text variant="body.secondary" tone="secondary" testID="install-size">{w.t('install.sizes', { full: load(size.full), lite: load(size.lite) })}</Text> : null}
            {way === 'ios' ? <Text variant="body.secondary" tone="secondary" testID="install-signed-out">{w.t('homeCode.before')}</Text> : null}
            <Button fullWidth icon="download" label={w.t(lite ? 'install.doLite' : 'install.do')} onPress={() => void go(kind)} testID="install-go" />
            <Button fullWidth variant="secondary" label={w.t('install.no')} onPress={() => onClose()} testID="install-no" />
            {onData && size && size[kind] >= 50 * 1024 ? <Button fullWidth variant="secondary" label={w.t('install.wifi')} onPress={() => onClose('wifi')} testID="install-wifi" /> : null}
            <Button variant="ghost" size="sm" label={w.t(`install.other.${other}`)} onPress={() => void go(other)} testID="install-other" />
          </>
        )}
        {wide && (way === 'none' || way === 'mac' || way === 'button') ? (
          <View style={{ gap: space.sm, alignItems: 'flex-start' }} testID="install-qr">
            <Text variant="label.control">{w.t('install.qr')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('install.qrBody')}</Text>
            <QrCode value={APP} label={w.t('install.qrBody')} />
          </View>
        ) : null}
      </View>
    </AppSheet>
  );
}
