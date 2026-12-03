import { Platform, Pressable, View } from 'react-native';
import { parts, touchTarget } from '@yuhshi/tokens';
import { Icon, type IconName } from './Icon';
import { useCinema } from '../theme';

export interface RailButtonProps {
  icon: IconName;
  /** Read out by screen readers and shown as a tooltip on the web; no word is drawn (owner, 2026-12-03). */
  accessibilityLabel: string;
  onPress: () => void;
  selected?: boolean;
  disabled?: boolean;
  size?: number;
  testID?: string;
}

/**
 * An icon-only action over a playing video: solid white (the ink of `OnVideo`), no circle behind it, a soft shadow
 * for clarity over any picture, and a full touch target around it.
 */
export function RailButton({ icon, accessibilityLabel, onPress, selected = false, disabled = false, size = parts.rail.icon, testID }: RailButtonProps) {
  const cinema = useCinema();
  const shadow = Platform.OS === 'web' ? ({ filter: parts.rail.iconShadow } as object) : { shadowColor: '#17192A', shadowOpacity: 0.65, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected, disabled }}
      aria-selected={selected}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      {...(Platform.OS === 'web' ? ({ title: accessibilityLabel } as object) : {})}
      style={({ pressed }) => ({ minWidth: touchTarget.min, minHeight: touchTarget.min, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.5 : pressed ? 0.7 : 1, transform: [{ scale: pressed ? 0.92 : 1 }] })}
    >
      <View style={shadow}>
        <Icon name={icon} size={size} color={cinema.ink} selected={selected} />
      </View>
    </Pressable>
  );
}
