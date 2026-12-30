/**
 * Will saved videos stay? (NOTICE, point 126.) A browser may delete what a site keeps when the device is short of space,
 * unless it agreed not to. It is asked once the first video is saved, and this says honestly what it answered. Nothing
 * shows where all is well, except straight after saving, and nothing in the phone apps, where nobody deletes them.
 */
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { downloadsSupported, listDownloads } from '../downloads';
import { installWay, onInstall } from '../install';
import { keepAsks, keptSafe, onSystemChange, where } from '../media-door';
import { keepOffline, onKept } from '../permissions';
import { openInstall } from './InstallHost';

export function KeptSafely({ just = false }: { /** A video was saved a moment ago: a yes is said too. */ just?: boolean }) {
  const { w } = useApp();
  const [safe, setSafe] = useState<boolean | null>(null);
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState(false);
  const look = useCallback(() => void keptSafe().then(setSafe), []);
  useEffect(() => {
    look();
    const off = [onKept(look), onSystemChange(look)];
    return () => off.forEach((f) => f());
  }, [look]);
  if (safe === null) return null;
  const way = installWay();
  const canInstall = way !== 'here' && way !== 'none' && way !== 'elsewhere' && way !== 'inside';
  // Safari also clears a site that wasn't used for a week, whatever it answered; not once YuhShi is on the Home Screen.
  const week = way !== 'here' && where().browser.startsWith('safari');
  if (safe && !just && !week) return null;
  // Firefox asks the person, so there YuhShi never asks again by itself, and installing changes nothing.
  const no = keepAsks() ? 'vkeep.refusedAsk' : 'vkeep.refused';
  const ask = async () => {
    setBusy(true);
    const ok = await keepOffline({ again: true });
    setBusy(false);
    setSafe(ok);
    setRefused(!ok);
    AccessibilityInfo.announceForAccessibility(w.t(ok ? 'vkeep.yes' : no));
  };
  return (
    <View style={{ gap: space.sm, alignItems: 'flex-start', paddingBottom: space.sm }} testID="kept-safely">
      {safe && !just ? null : <Text variant="body.secondary" tone="secondary" testID={safe ? 'kept-yes' : refused ? 'kept-refused' : 'kept-no'}>{w.t(safe ? 'vkeep.yes' : refused ? no : 'vkeep.no')}</Text>}
      {week ? <Text variant="body.secondary" tone="secondary" testID="kept-week">{w.t('vkeep.week')}</Text> : null}
      {safe && !week ? null : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {safe || refused ? null : <Button size="sm" variant="secondary" label={w.t('vkeep.ask')} loading={busy} onPress={() => void ask()} testID="kept-ask" />}
          {canInstall && (week || (refused && !keepAsks())) ? <Button size="sm" variant="secondary" icon="download" label={w.t('install.title')} onPress={openInstall} testID="kept-install" /> : null}
        </View>
      )}
    </View>
  );
}

/**
 * Browsers that decide by themselves say yes more easily once YuhShi is installed or may send alerts, so it is asked again
 * then and each time YuhShi opens, without a word, as long as a video is saved here.
 */
export function KeepAgain({ me }: { me: string }) {
  const { prefs } = useApp();
  const alerts = prefs.alerts?.on === true;
  useEffect(() => {
    if (!downloadsSupported()) return;
    const again = () => void listDownloads(me, 'all').then((l) => (l.length ? keepOffline({ quiet: true }) : false)).catch(() => false);
    const t = setTimeout(again, 5000);
    const off = onInstall(again);
    return () => {
      clearTimeout(t);
      off();
    };
  }, [me, alerts]);
  return null;
}
