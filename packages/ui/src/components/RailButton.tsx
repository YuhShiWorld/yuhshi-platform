import { Platform, Pressable, View } from 'react-native';
import { Text } from './Text';
import { parts, touchTarget } from '@yuhshi/tokens';
import { Icon, type IconName } from './Icon';
import { useCinema } from '../theme';
import { pressStyle, useReducedMotion } from '../motion';
import { OrbitProgress, type OrbitProgressProps } from './OrbitProgress';

export interface RailButtonProps {
  icon: IconName;
  /** Read out by screen readers and shown as a tooltip on the web; no word is drawn (owner, 2026-12-03). */
  accessibilityLabel: string;
  onPress: () => void;
  /** A second action on hold (and for screen readers, as a named action): YuhSave's Save to a list. */
  onLongPress?: () => void;
  longPressLabel?: string;
  selected?: boolean;
  disabled?: boolean;
  size?: number;
  /** Your own videos only: your private total under the icon (owner, 2026-12-08), already worded. */
  count?: string | null;
  /** The YuhShi Orbit save ring round the icon (Save to phone), with no words on screen (owner, 2026-12-10). */
  ring?: Omit<OrbitProgressProps, 'children' | 'size' | 'onStage'>;
  testID?: string;
}

/**
 * An icon-only action over a playing video: solid white (the ink of `OnVideo`), no circle behind it, a soft shadow
 * for clarity over any picture, and a full touch target around it.
 */
export function RailButton({ icon, accessibilityLabel, onPress, onLongPress, longPressLabel, selected = false, disabled = false, size = parts.rail.icon, count = null, ring, testID }: RailButtonProps) {
  const cinema = useCinema();
  const reduced = useReducedMotion();
  const shadow = Platform.OS === 'web' ? ({ filter: parts.rail.iconShadow } as object) : { shadowColor: '#17192A', shadowOpacity: 0.65, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count ? `${accessibilityLabel}, ${count}` : accessibilityLabel}
      accessibilityState={{ selected, disabled, busy: ring?.phase === 'saving' }}
      {...(ring?.phase === 'saving' ? { accessibilityValue: { min: 0, max: 100, now: Math.round(ring.progress * 100) } } : {})}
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
      {...(Platform.OS === 'web' ? ({ title: accessibilityLabel } as object) : {})}
      style={({ pressed }) => ({ minWidth: touchTarget.min, minHeight: touchTarget.min, alignItems: 'center', justifyContent: 'center', opacity: disabled && ring?.phase !== 'saving' ? 0.5 : pressed ? 0.7 : 1, ...pressStyle(pressed, reduced, !disabled) })}
    >
      {ring && ring.phase !== 'idle' ? (
        <View style={{ marginVertical: -Math.round(size * 0.36) }}>
          <OrbitProgress {...ring} onStage size={Math.round(size * (parts.saveRing.box / 30))}>
            <View style={shadow}>
              <Icon name={icon} size={size} color={cinema.ink} selected={selected} />
            </View>
          </OrbitProgress>
        </View>
      ) : (
        <View style={shadow}>
          <Icon name={icon} size={size} color={cinema.ink} selected={selected} />
        </View>
      )}
      {count ? (
        <Text variant="meta.footnote" numberOfLines={1} style={[{ color: cinema.ink, fontWeight: '700' }, parts.rail.textShadow]} testID={testID ? `${testID}-count` : undefined}>
          {count}
        </Text>
      ) : null}
    </Pressable>
  );
}
