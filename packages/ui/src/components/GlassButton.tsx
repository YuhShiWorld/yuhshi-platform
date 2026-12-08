/**
 * Premium Fusion glass control (parts.glass): a round, see-through button over video. Solid instead of see-through
 * on Lite and when the person asks for less transparency, so it stays fast and readable; follows the theme (light
 * glass with dark ink, or dark glass with white ink), and the ink always sits on enough tint to pass contrast.
 */
import { Pressable, View } from 'react-native';
import { parts, space } from '@yuhshi/tokens';
import { useCinema } from '../theme';
import { pressStyle, useReducedMotion } from '../motion';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type GlassButtonProps = {
  icon: IconName;
  accessibilityLabel: string;
  onPress: () => void;
  /** A short visible word under the button (the action rail); omit for icon-only controls with a clear meaning. */
  label?: string;
  size?: number;
  selected?: boolean;
  solid?: boolean;
  testID?: string;
};

export function GlassButton({ icon, accessibilityLabel, onPress, label, size = parts.glass.size, selected = false, solid = false, testID }: GlassButtonProps) {
  const cinema = useCinema();
  const reduced = useReducedMotion();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      aria-selected={selected}
      onPress={onPress}
      testID={testID}
      style={{ alignItems: 'center', gap: space.xxs, minWidth: size }}
    >
      {({ pressed }) => (
        <>
          <View
            style={[
              {
                width: size,
                height: size,
                borderRadius: parts.glass.radius,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 1,
                borderColor: selected ? cinema.ink : cinema.glassBorder,
                backgroundColor: solid ? cinema.glassSolid : pressed ? cinema.glassStrong : cinema.glass,
                ...pressStyle(pressed, reduced),
              },
              // Web only: the blur behind the glass. Native and solid mode keep the tint alone.
              solid ? null : ({ backdropFilter: `blur(${parts.glass.blur}px)`, WebkitBackdropFilter: `blur(${parts.glass.blur}px)` } as object),
            ]}
          >
            <Icon name={icon} color={cinema.ink} selected={selected} />
          </View>
          {label ? (
            // On strong glass, not a text shadow alone: the label must stay readable over any video, bright or dark.
            <View style={{ borderRadius: parts.glass.radius, paddingHorizontal: space.xs + 2, backgroundColor: solid ? cinema.glassSolid : cinema.glassStrong }}>
              <Text variant="meta.footnote" color={cinema.ink} align="center">
                {label}
              </Text>
            </View>
          ) : null}
        </>
      )}
    </Pressable>
  );
}
