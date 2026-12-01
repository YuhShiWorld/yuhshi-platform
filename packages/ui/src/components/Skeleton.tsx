import { View } from 'react-native';
import { radius, space, touchTarget } from '@yuhshi/tokens';
import { placeholders } from '@yuhshi/registers';
import { useTheme } from '../theme';

export type SkeletonShape = (typeof placeholders.skeletonShapes)[number];

/**
 * The shape of what is coming (Placeholder Framework): still blocks in the layout's own sizes, so nothing jumps when
 * it arrives. No shimmer, so it is calm with reduced motion. Hidden from screen readers; the Waiting words speak.
 */
export function Skeleton({ shape, rows = 3 }: { shape: 'list' | 'record' | 'form' | 'text'; rows?: number }) {
  const { colors } = useTheme();
  const bar = (w: `${number}%`, h: number, key: number) => <View key={key} style={{ width: w, height: h, borderRadius: radius.sm, backgroundColor: colors.background.secondary }} />;
  return (
    <View testID={`skeleton-${shape}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={{ gap: space.lg, paddingHorizontal: space.lg }}>
      {Array.from({ length: rows }, (_, i) =>
        shape === 'form' ? (
          <View key={i} style={{ gap: space.xs }}>
            {bar('30%', space.md, 0)}
            {bar('100%', touchTarget.comfortable, 1)}
          </View>
        ) : shape === 'text' ? (
          bar(i === rows - 1 ? '60%' : '100%', space.lg, i)
        ) : (
          <View key={i} style={{ gap: space.xs, minHeight: touchTarget.comfortable, justifyContent: 'center' }}>
            {bar(shape === 'record' ? '40%' : '70%', space.lg, 0)}
            {bar('45%', space.md, 1)}
          </View>
        ),
      )}
    </View>
  );
}
