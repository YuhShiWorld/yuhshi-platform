import { Pressable } from 'react-native';
import { floatClearFor } from './FloatingPlayer';
import { radius, touchTarget } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { Icon, type IconName } from './Icon';
import { pressStyle, useReducedMotion } from '../motion';

export interface IconButtonProps {
  icon: IconName;
  /** Required: an icon-only button must say what it does to screen-reader users. */
  accessibilityLabel: string;
  onPress: () => void;
  /** A second action on a hold (the writing bar's camera: hold to take a photo or video). Screen readers get it as an action. */
  onLongPress?: () => void;
  longPressLabel?: string;
  color?: string;
  disabled?: boolean;
  selected?: boolean;
  testID?: string;
}

export function IconButton({ icon, accessibilityLabel, onPress, onLongPress, longPressLabel, color, disabled = false, selected = false, testID }: IconButtonProps) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  return (
    <Pressable
      {...floatClearFor(icon)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, selected }}
      aria-disabled={disabled}
      aria-selected={selected}
      disabled={disabled}
      onPress={onPress}
      {...(onLongPress
        ? {
            onLongPress,
            accessibilityActions: [{ name: 'activate' }, { name: 'longpress', label: longPressLabel ?? accessibilityLabel }],
            onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => (e.nativeEvent.actionName === 'longpress' ? onLongPress() : onPress()),
          }
        : {})}
      testID={testID}
      style={({ pressed }) => ({
        width: touchTarget.min,
        height: touchTarget.min,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? colors.background.secondary : 'transparent',
        opacity: disabled ? 0.45 : 1,
        ...pressStyle(pressed, reduced, !disabled),
      })}
    >
      <Icon name={icon} color={color ?? (selected ? colors.brand.text : colors.text.primary)} selected={selected} />
    </Pressable>
  );
}
