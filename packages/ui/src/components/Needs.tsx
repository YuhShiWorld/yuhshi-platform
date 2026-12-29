import { Pressable, View } from 'react-native';
import { byLevel } from '@yuhshi/registers/checks';
import { parts, space, touchTarget } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { goToField, type Need } from '../needs';
import { Check } from './Check';
import { Icon } from './Icon';
import { Text } from './Text';

/**
 * What a button still needs, said just above it (rule "before-sending"): put right (it can't be sent), look first (a yes is
 * enough) or good to know. Each has its own words, icon and edge, never colour alone, and each box is one tap away.
 */
export function Needs({ needs, seen, onSeen, loud, testID }: { needs: readonly Need[]; seen: readonly string[]; onSeen: (words: string[]) => void; loud: boolean; testID?: string }) {
  const { colors, needWords } = useTheme();
  if (!needs.length) return null;
  const all = byLevel(needs.map((n) => ({ ...n, id: n.words, level: n.level ?? 'error', fix: '' })));
  const levels = (['error', 'attention', 'warning'] as const).filter((l) => all.some((n) => n.level === l));
  const look = { error: { ...colors.state.error, icon: 'failed' as const }, attention: { ...colors.state.warning, icon: 'show' as const }, warning: { ...colors.state.info, icon: 'idea' as const } };
  return (
    <View style={{ width: '100%', gap: space.sm }} accessibilityLiveRegion={loud ? 'assertive' : 'polite'} testID={testID}>
      {levels.map((level) => (
        <View key={level} accessibilityRole={level === 'error' ? 'alert' : undefined} style={{ gap: space.xxs, paddingVertical: parts.notice.paddingBlock, paddingHorizontal: parts.notice.paddingInline, borderRadius: parts.notice.radius, backgroundColor: colors.background.secondary, borderStartWidth: parts.notice.accent, borderStartColor: look[level].fill }} testID={testID ? `${testID}-${level}` : undefined}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: parts.notice.gap }}>
            <Icon name={look[level].icon} size={20} color={look[level].text} />
            <View style={{ flex: 1, minWidth: 0 }}><Text variant="label.control" color={look[level].text}>{needWords?.[level] ?? { error: 'Put this right', attention: 'Look at this first', warning: 'Good to know' }[level]}</Text></View>
          </View>
          {all.filter((n) => n.level === level).map((n) =>
            level === 'attention' ? (
              <View key={n.id}>
                <Text variant="body.secondary">{n.words}</Text>
                <Check flush label={needWords?.seen ?? 'I’ve seen this, go on'} checked={seen.includes(n.words)} onChange={(on) => onSeen(on ? [...seen, n.words] : seen.filter((x) => x !== n.words))} testID={testID ? `${testID}-seen` : undefined} />
              </View>
            ) : n.field && level === 'error' ? (
              <Pressable key={n.id} accessibilityRole="link" accessibilityLabel={n.words} accessibilityHint={needWords?.go ?? 'Goes to the box'} onPress={() => goToField(n.field!)} style={{ minHeight: touchTarget.min, justifyContent: 'center' }} testID={testID ? `${testID}-to-${n.field}` : undefined}>
                <Text variant="body.secondary" color={colors.brand.text} style={{ textDecorationLine: 'underline' }}>{n.words}</Text>
              </Pressable>
            ) : (
              <Text key={n.id} variant="body.secondary">{n.words}</Text>
            ),
          )}
        </View>
      ))}
    </View>
  );
}
