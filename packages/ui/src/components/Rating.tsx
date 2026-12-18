import { Pressable, View } from 'react-native';
import { radius, space, touchTarget } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { Icon } from './Icon';
import { Text } from './Text';

/**
 * The one star choice (RATING and YuhFeedback, owner 2026-12-17): 1 to 5, each a labelled radio with its word; the
 * word of the chosen one is read out. Ratings are only ever seen by YuhShi staff.
 */
export function StarRating({ value, onChange, words, label, testID }: { value: number | null; onChange: (n: number) => void; words: [string, string, string, string, string]; label: string; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} testID={testID}>
        {[1, 2, 3, 4, 5].map((n) => {
          const on = value !== null && n <= value;
          return (
            <Pressable
              key={n}
              accessibilityRole="radio"
              accessibilityState={{ checked: value === n }}
              aria-checked={value === n}
              accessibilityLabel={`${n}, ${words[n - 1]}`}
              onPress={() => onChange(n)}
              style={({ pressed }) => ({ width: touchTarget.min, height: touchTarget.min, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, opacity: pressed ? 0.7 : 1 })}
              testID={testID ? `${testID}-${n}` : undefined}
            >
              <Text variant="heading.section" color={on ? colors.brand.text : colors.text.secondary} accessible={false}>{on ? '★' : '☆'}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite">{value ? words[value - 1] : ' '}</Text>
    </View>
  );
}

/**
 * RATING (owner, 2026-12-17, LOCKED): the quiet line under anything YuhShi translated that a person wrote,
 * "Translated from French · Rate", with YuhShi's own translate mark. It never pops up or asks; Rate opens the
 * translation sheet; See original switches back in place. Screen readers hear "Translated from French".
 */
export function TranslatedText({ from, showingOriginal, onToggle, onRate, words, improved = false, testID }: { from: string; showingOriginal: boolean; onToggle: () => void; onRate: () => void; words: { translatedFrom: string; original: string; seeOriginal: string; seeTranslation: string; rate: string; improved?: string }; improved?: boolean; testID?: string }) {
  const { colors } = useTheme();
  const link = { color: colors.brand.text, fontWeight: '600' as const };
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs, rowGap: space.xxs }} testID={testID}>
      <Icon name="translate" size={16} color={colors.text.secondary} />
      <Text variant="meta.footnote" tone="secondary">{showingOriginal ? words.original : words.translatedFrom.replace('{language}', from)}</Text>
      {/* Retranslated after low ratings and checked again (RATING): said to the people who rated it low. */}
      {improved && !showingOriginal && words.improved ? (
        <>
          <Text variant="meta.footnote" tone="secondary" accessible={false}>·</Text>
          <Text variant="meta.footnote" color={colors.brand.text} testID={testID ? `${testID}-improved` : undefined}>{words.improved}</Text>
        </>
      ) : null}
      <Text variant="meta.footnote" tone="secondary" accessible={false}>·</Text>
      <Pressable accessibilityRole="button" onPress={onToggle} hitSlop={space.xs} testID={testID ? `${testID}-toggle` : undefined}>
        <Text variant="meta.footnote" style={link}>{showingOriginal ? words.seeTranslation : words.seeOriginal}</Text>
      </Pressable>
      <Text variant="meta.footnote" tone="secondary" accessible={false}>·</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={words.rate} onPress={onRate} hitSlop={space.xs} testID={testID ? `${testID}-rate` : undefined}>
        <Text variant="meta.footnote" style={link}>{words.rate}</Text>
      </Pressable>
    </View>
  );
}
