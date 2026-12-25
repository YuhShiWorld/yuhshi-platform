/** Copying what an eye hides works without showing it (rule "show-hide"), and says so when it is done or can't be. */
import { useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, Text } from '@yuhshi/ui';
import { useApp } from '../context';

export function CopySecret({ label, value, testID }: { label: string; value: string; testID: string }) {
  const { w, platform } = useApp();
  const [said, setSaid] = useState<string | null>(null);
  // Phones have no copying in the app yet: there the eye shows it, to be chosen by hand.
  if (platform.kind !== 'web' || typeof navigator === 'undefined' || !navigator.clipboard) return null;
  return (
    <View style={{ gap: space.xs, alignItems: 'flex-start' }}>
      <Button size="sm" variant="secondary" label={label} onPress={() => void navigator.clipboard.writeText(value).then(() => setSaid(w.t('continueDev.copied')), () => setSaid(w.t('dev.cantCopy')))} testID={testID} />
      <View accessibilityLiveRegion="polite">{said ? <Text variant="meta.footnote" tone="secondary" testID={`${testID}-said`}>{said}</Text> : null}</View>
    </View>
  );
}

export function CopyCodes({ recoveryCode, backupCodes }: { recoveryCode: string; backupCodes: string[] }) {
  const { w } = useApp();
  return <CopySecret label={w.t('codes.copy')} value={[`${w.t('codes.recovery')}: ${recoveryCode}`, `${w.t('codes.backup')}:`, ...backupCodes].join('\n')} testID="codes-copy" />;
}
