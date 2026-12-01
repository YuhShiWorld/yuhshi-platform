import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { placeholders } from '@yuhshi/registers';
import { useTheme } from '../theme';
import { Text } from './Text';

export interface WaitingProps {
  /** "Loading", "Working"… from the register's waiting words, in the person's language. */
  label: string;
  /** Shown after 8 seconds instead of leaving people guessing. */
  longerLabel: string;
  testID?: string;
}

/**
 * The one shared wait part (Placeholder Framework): nothing for the first 300 ms so quick answers never
 * flash, then the words, then "Taking longer than usual" after 8 seconds.
 */
export function Waiting({ label, longerLabel, testID = 'waiting' }: WaitingProps) {
  const { colors } = useTheme();
  const [phase, setPhase] = useState<'hidden' | 'shown' | 'longer'>('hidden');
  useEffect(() => {
    const a = setTimeout(() => setPhase('shown'), placeholders.waiting.showAfterMs);
    const b = setTimeout(() => setPhase('longer'), placeholders.waiting.takingLongerAfterMs);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, []);
  // Reserve the space from the start, so showing the words never moves the page.
  return (
    <View testID={testID} accessibilityLiveRegion="polite" style={{ minHeight: space.giant, alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingVertical: space.lg }}>
      {phase === 'hidden' ? null : (
        <>
          <ActivityIndicator color={colors.brand.text} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          <Text variant="body.secondary" tone="secondary" align="center" accessibilityRole="progressbar">
            {phase === 'longer' ? longerLabel : label}
          </Text>
        </>
      )}
    </View>
  );
}
