/** One line of a check: a tick, a cross, or only to know (NOTICE, the alert check). */
import { View } from 'react-native';
import { iconSize, space } from '@yuhshi/tokens';
import { Icon, Text, useTheme, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';

export function Line({ ok, title, detail, testID }: { ok: boolean | null; title: string; detail?: string; testID: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const icon: IconName = ok === null ? 'pending' : ok ? 'check' : 'close';
  const c = ok === null ? colors.text.secondary : ok ? colors.state.success.text : colors.state.error.text;
  return (
    <View accessible accessibilityLabel={`${w.t(ok === null ? 'health.note' : ok ? 'health.good' : 'health.bad')}: ${title}${detail ? `. ${detail}` : ''}`} style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }} testID={testID}>
      <Icon name={icon} size={iconSize.md} color={c} />
      <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
        <Text variant="body.primary">{title}</Text>
        {detail ? <Text variant="body.secondary" tone="secondary">{detail}</Text> : null}
      </View>
    </View>
  );
}
