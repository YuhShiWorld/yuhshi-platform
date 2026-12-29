import { View } from 'react-native';
import { iconSize, radius, space } from '@yuhshi/tokens';
import { placeholders } from '@yuhshi/registers';
import { useSpacing } from '../spacing';
import { useTheme } from '../theme';
import { Text } from './Text';
import { Icon, type IconName } from './Icon';
import { Button } from './Button';

export type EmptyKind = (typeof placeholders.emptyStates)[number];

export interface EmptyStateProps {
  /** One of the register's empty-state kinds (Placeholder and Footer Framework, Part 1). */
  kind: EmptyKind;
  icon: IconName;
  title: string;
  body: string;
  action?: { label: string; onPress: () => void };
  testID?: string;
}

/**
 * Honest emptiness: what will appear here and, when there is one, the next step. Never filler, fake
 * activity or "people online" (register: neverOnScreen).
 */
export function EmptyState({ kind, icon, title, body, action, testID }: EmptyStateProps) {
  const { colors } = useTheme();
  // On small screens and at large text the words get the room, so a long one is never cut.
  const { compact } = useSpacing();
  return (
    <View testID={testID ?? `empty-${kind}`} style={{ alignItems: 'center', gap: space.md, paddingVertical: space.xxxl, paddingHorizontal: compact ? 0 : space.xxl, maxWidth: 520, alignSelf: 'center', width: '100%' }}>
      <View
        style={{ width: space.giant, height: space.giant, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background.secondary }}
      >
        <Icon name={icon} size={iconSize.xl} color={colors.brand.text} />
      </View>
      <Text variant={compact ? 'heading.card' : 'heading.section'} align="center">{title}</Text>
      <Text variant="body.secondary" tone="secondary" align="center">{body}</Text>
      {/* In its own box, so the button stands in the middle like the words above it. */}
      {action ? <View><Button label={action.label} onPress={action.onPress} variant="secondary" /></View> : null}
    </View>
  );
}
