/**
 * Installing YuhShi, or YuhShi Lite where the device is a small one (NOTICE; registers/notice.v1.json install). It comes
 * by itself from the second useful visit, when it is its turn, and is always in Settings. Not now waits 14 days, then
 * 60, then it is only in Settings. Lite is the same YuhShi with Lite mode on; either is one tap away.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { fits, mayOfferInstall } from '@yuhshi/registers/notice';
import { space } from '@yuhshi/tokens';
import { Button, Logo, Text } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { useApp } from '../context';
import { deviceFacts, installNow, installWay, onInstall, type InstallWay } from '../install';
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
    install?: { visits: number; day: string; no?: { at: number; times: number } };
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
  const { prefs, setPrefs, snap } = useApp();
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
  const mine = usePopUp('install', offered && !asked && snap.status === 'signed-in');
  const close = () => {
    if (!asked) setPrefs({ install: { visits: seen?.visits ?? 0, day: seen?.day ?? '', no: { at: Date.now(), times: (seen?.no?.times ?? 0) + 1 } } });
    setOffered(false);
    setAsked(false);
  };
  return asked || mine ? way === 'inside' ? <InsideSheet onClose={close} /> : <InstallSheet way={way} onClose={close} onBasic={() => { close(); nav.open('settings.basic-phone'); }} /> : null;
}

function InstallSheet({ way, onClose, onBasic }: { way: InstallWay; onClose: () => void; onBasic: () => void }) {
  const { w, setPrefs, lite: liteNow } = useApp();
  // The code for a phone is for people at a computer, never on the phone itself.
  const wide = useWide();
  const [kind, setKind] = useState<'full' | 'lite' | null>(null);
  const [steps, setSteps] = useState(false);
  const [done, setDone] = useState(way === 'here');
  useEffect(() => {
    let live = true;
    void deviceFacts().then((f) => live && setKind(liteNow ? 'lite' : fits(f)));
    return () => { live = false; };
    // Once: what is suggested never changes under the finger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!kind) return null;
  const go = async (k: 'full' | 'lite') => {
    setKind(k);
    setPrefs({ lite: k === 'lite' ? 'on' : 'off' });
    if (way !== 'button') return setSteps(true);
    if (await installNow()) setDone(true);
  };
  const lite = kind === 'lite';
  const other = lite ? 'full' : 'lite';
  const words = way === 'button' ? 'other' : way;
  return (
    <AppSheet open title={w.t(done ? 'install.rowOn' : way === 'elsewhere' ? 'install.phoneNone' : lite ? 'install.titleLite' : 'install.title')} onClose={onClose} testID="install-sheet">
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
                  <Button size="sm" variant="secondary" label={w.t('install.liteOn')} onPress={() => setPrefs({ lite: 'on' })} testID="install-lite-on" />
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
            <Text variant="body.primary">{w.t(lite ? 'install.bodyLite' : 'install.body')}</Text>
            {way === 'ios' ? <Text variant="body.secondary" tone="secondary" testID="install-signed-out">{w.t('homeCode.before')}</Text> : null}
            <Button fullWidth icon="download" label={w.t(lite ? 'install.doLite' : 'install.do')} onPress={() => void go(kind)} testID="install-go" />
            <Button fullWidth variant="secondary" label={w.t('install.no')} onPress={onClose} testID="install-no" />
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
