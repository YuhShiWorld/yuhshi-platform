/**
 * A code that signs in YuhShi on the Home Screen of this iPhone (NOTICE 116; registers/ways-in.v1.json homeCode). Shown
 * plainly, because it is made to be read or copied into the other window, works once and ends by itself.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { copyText } from '../copy-text';
import { needOnline } from '../needs';
import { withConfirm } from './Confirm';

/** Two groups, easier to read and type; the space means nothing. */
export const spaced = (code: string) => `${code.slice(0, 5)} ${code.slice(5)}`;

export function HomeCode() {
  const { w, session, snap } = useApp();
  const [made, setMade] = useState<{ code: string; until: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!made) return;
    const t = setTimeout(() => {
      setMade(null);
      setSaid(w.t('homeCode.ended'));
    }, Math.max(0, Date.parse(made.until) - Date.now()));
    return () => clearTimeout(t);
  }, [made, w]);
  const make = async () => {
    setBusy(true);
    setSaid(null);
    const r = await withConfirm(() => session.api.post<{ code: string; until: string }>('/v1/me/home-code', {}));
    setBusy(false);
    if (r.ok) setMade(r.data);
    else if (!(r.kind === 'refused' && r.code === 'confirmNeeded')) setSaid(w.t(r.kind === 'offline' ? 'signIn.needsConnection' : r.kind === 'refused' && r.code === 'forbidden' ? 'homeCode.shared' : 'common.somethingWrong'));
  };
  return (
    <View style={{ gap: space.sm }} testID="home-code">
      <Text variant="label.control" accessibilityRole="header">{w.t('homeCode.title')}</Text>
      <Text variant="body.secondary" tone="secondary">{w.t('homeCode.why')}</Text>
      {made ? (
        <>
          <View accessible accessibilityLabel={w.t('homeCode.read', { code: made.code.split('').join(' ') })}><Text variant="heading.section" style={{ fontVariant: ['tabular-nums'], writingDirection: 'ltr' }} testID="home-code-code">{spaced(made.code)}</Text></View>
          <Text variant="body.secondary" tone="secondary">{w.t('homeCode.until', { time: w.date(made.until, { dateStyle: undefined, timeStyle: 'short' }) })}</Text>
          <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('homeCode.copy')} onPress={() => void copyText(made.code).then((ok) => setSaid(w.t(ok ? 'homeCode.copied' : 'homeCode.cantCopy')))} testID="home-code-copy" /></View>
        </>
      ) : <View style={{ alignItems: 'flex-start' }}><Button needs={[needOnline(w, snap.connection)]} size="sm" variant="secondary" label={w.t('homeCode.make')} loading={busy} onPress={() => void make()} testID="home-code-make" /></View>}
      {said ? <Text variant="body.secondary" accessibilityLiveRegion="polite" testID="home-code-said">{said}</Text> : null}
    </View>
  );
}
