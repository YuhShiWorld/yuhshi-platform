/**
 * YuhShi opened from a link inside another app (NOTICE 114; registers/notice.v1.json inside): how to open it in the
 * browser, where installing, alerts and every way of signing in work. The steps are the same in every app, because each of
 * them moves its menu now and then; the last one always works.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { insideName } from '@yuhshi/registers/notice';
import { space } from '@yuhshi/tokens';
import { Button, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { copyText } from '../copy-text';
import { insideHere } from '../install';
import { AppSheet } from './AppSheet';

/** The page to open there: where the person is, without anything after ? or # that only this visit knows. */
const pageHere = () => (typeof window === 'undefined' ? 'https://app.yuhshi.com' : `${window.location.origin}${window.location.pathname}`);

export function useInsideName(): string | null {
  const { w } = useApp();
  const a = insideHere();
  return a ? (insideName(a) ?? w.t('inside.other')) : null;
}
/** Copies the page, and says the address when copying is refused. */
export function CopyPage({ address = pageHere(), testID = 'inside' }: { address?: string | undefined; testID?: string }) {
  const { w } = useApp();
  const [said, setSaid] = useState<string | null>(null);
  return (
    <>
      <Button fullWidth label={w.t('inside.copy')} onPress={() => void copyText(address).then((ok) => setSaid(w.t(ok ? 'inside.copied' : 'inside.cantCopy', { address })))} testID={`${testID}-copy`} />
      {said ? <Text variant="body.secondary" selectable accessibilityLiveRegion="polite" testID={`${testID}-said`}>{said}</Text> : null}
    </>
  );
}
export function InsideSteps({ address }: { address?: string | undefined }) {
  const { w } = useApp();
  return (
    <View style={{ gap: space.md }} testID="inside-steps">
      <Text variant="body.primary">{w.t('inside.why')}</Text>
      <Text variant="label.control" accessibilityRole="header">{w.t('install.how')}</Text>
      {([1, 2, 3] as const).map((n) => <Text key={n} variant="body.primary">{`${w.number(n)}. ${w.t(`inside.${n}`)}`}</Text>)}
      <CopyPage address={address} />
    </View>
  );
}
export function InsideSheet({ address, onClose }: { address?: string | undefined; onClose: () => void }) {
  const { w } = useApp();
  return <AppSheet open title={w.t('inside.title')} onClose={onClose} testID="inside-sheet"><View style={{ paddingBottom: space.sm }}><InsideSteps address={address} /></View></AppSheet>;
}
