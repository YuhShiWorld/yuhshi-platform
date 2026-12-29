import { View } from 'react-native';
import { control, parts, space } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { Text } from './Text';
import { Icon, type IconName } from './Icon';
import { Button } from './Button';

export interface BannerProps {
  tone: 'info' | 'warning' | 'error' | 'success';
  icon: IconName;
  message: string;
  action?: { label: string; onPress: () => void };
  testID?: string;
}

/** A calm message in the page (offline, slow connection, a result): icon and words, announced politely. */
export function Banner({ tone, icon, message, action, testID }: BannerProps) {
  const { colors } = useTheme();
  const c = colors.state[tone];
  return (
    <View
      testID={testID}
      accessibilityLiveRegion="polite"
      accessibilityRole={tone === 'error' ? 'alert' : 'text'}
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: parts.notice.gap,
        paddingVertical: parts.notice.paddingBlock,
        paddingHorizontal: parts.notice.paddingInline,
        borderRadius: parts.notice.radius,
        backgroundColor: colors.background.secondary,
        borderStartWidth: parts.notice.accent,
        borderStartColor: c.fill,
      }}
    >
      <Icon name={icon} size={20} color={c.text} />
      <View style={{ flex: 1, gap: space.sm }}>
        <Text variant="body.secondary">{message}</Text>
        {/* The words of the button start where the message starts, so a long word keeps its room on small screens. */}
        {action ? <View style={{ marginHorizontal: -control.buttonPaddingInlineSmall }}><Button label={action.label} onPress={action.onPress} variant="ghost" size="sm" /></View> : null}
      </View>
    </View>
  );
}
