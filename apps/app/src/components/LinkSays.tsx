/** What YuhCheck says about an address, the same in the notice before leaving YuhShi and on YuhCheck's own page. */
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import type { LinkCheck } from '@yuhshi/registers/yuhcheck';
import { space } from '@yuhshi/tokens';
import { Banner, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { isolate } from '../text-breaks';

const TONE = { checked: 'success', unknown: 'info', blocked: 'error' } as const;
const ICON = { checked: 'check', unknown: 'idea', blocked: 'block' } as const;
export function LinkSays({ check, testID = 'link-says' }: { check: LinkCheck; testID?: string }) {
  const { w } = useApp();
  return (
    <View style={{ gap: space.sm }} accessibilityLiveRegion="polite" testID={testID}>
      <Banner tone={TONE[check.result]} icon={ICON[check.result]} message={w.t(check.because ? (`yc.because.${check.because}` as WordKey) : (`yc.link.${check.result}` as WordKey))} testID={`${testID}-${check.result}`} />
      {check.notes.map((n) => <Text key={n} variant="body.secondary" tone="secondary" testID={`${testID}-${n}`}>{w.t(`yc.note.${n}` as WordKey, { site: isolate(check.to ?? check.host) })}</Text>)}
    </View>
  );
}
