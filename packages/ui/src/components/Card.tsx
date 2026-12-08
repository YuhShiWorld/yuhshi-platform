import { Platform, View, type ViewProps } from 'react-native';
import { borderWidth, radius, space, parts } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { useSpacing } from '../spacing';

export interface CardProps extends ViewProps {
  /** Padding from the spacing scale; default lg (16). */
  padding?: 'md' | 'lg' | 'xxl';
}

/** The card's lift (Hybrid Premium Layout V1): a whisper of shadow in light, none in dark. One rule for every card. */
export function cardLift(shadow: string): object {
  if (shadow === 'none') return {};
  if (Platform.OS === 'web') return { boxShadow: shadow };
  return { shadowColor: '#17192A', shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1 };
}

/** Neutral surface. Cards stay neutral: colour is reserved for meaning (Color Blueprint §16.12). */
export function Card({ padding = 'lg', style, ...rest }: CardProps) {
  const { colors } = useTheme();
  const { cardPadding } = useSpacing();
  return (
    <View
      style={[
        {
          backgroundColor: colors.background.card,
          borderColor: colors.border.subtle,
          borderWidth: parts.card.border,
          borderRadius: parts.card.radius,
          padding: cardPadding ?? space[padding],
          ...cardLift(colors.elevation.card),
        },
        style,
      ]}
      {...rest}
      {...({ dataSet: { part: 'card' } } as object)}
    />
  );
}
