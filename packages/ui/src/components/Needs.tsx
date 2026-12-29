import type { ComponentType } from 'react';
import { Pressable, View } from 'react-native';
import { byLevel } from '@yuhshi/registers/checks';
import { parts, space, touchTarget } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { goToField, saysItself, type Need } from '../needs';
import { Check } from './Check';
import { Icon } from './Icon';
import { Text } from './Text';

/**
 * What a button still needs, said just above it (rule "before-sending"): put right (it can't be sent), look first (a yes is
 * enough) or good to know. Each has its own words, icon and edge, never colour alone, and each box is one tap away.
 */
export function Needs({ needs, seen, onSeen, loud, button: Go, testID }: { /** The button for what has to come first; given by `Button`, which draws this note. */ button: ComponentType<{ label: string; onPress: () => void; testID?: string }>; needs: readonly Need[]; seen: readonly string[]; onSeen: (words: string[]) => void; loud: boolean; testID?: string }) {
  const { colors, needWords } = useTheme();
  // One box says it itself, and the person is already there: no list for one thing.
  if (!needs.length || (needs.length === 1 && needs[0]!.field && saysItself(needs[0]!.field) && (needs[0]!.level ?? 'error') === 'error')) return null;
  const all = byLevel(needs.map((n) => ({ ...n, id: n.words, level: n.level ?? 'error', fix: '' })));
  const levels = (['error', 'attention', 'warning'] as const).filter((l) => all.some((n) => n.level === l));
  const boxes = all.filter((n) => n.level === 'error' && n.field);
  const look = { error: { ...colors.state.error, icon: 'failed' as const }, attention: { ...colors.state.warning, icon: 'show' as const }, warning: { ...colors.state.info, icon: 'idea' as const } };
  return (
    <View style={{ width: '100%', gap: space.sm }} accessibilityLiveRegion={loud ? 'assertive' : 'polite'} testID={testID}>
      {levels.map((level) => (
        <View key={level} accessibilityRole={level === 'error' ? 'alert' : undefined} style={{ gap: space.xxs, paddingVertical: parts.notice.paddingBlock, paddingHorizontal: parts.notice.paddingInline, borderRadius: parts.notice.radius, backgroundColor: colors.background.secondary, borderStartWidth: parts.notice.accent, borderStartColor: look[level].fill }} testID={testID ? `${testID}-${level}` : undefined}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: parts.notice.gap }}>
            <Icon name={look[level].icon} size={20} color={look[level].text} />
            <View style={{ flex: 1, minWidth: 0 }}><Text variant="label.control" color={look[level].text}>{needWords?.[level] ?? { error: 'Put this right', attention: 'Look at this first', warning: 'Good to know' }[level]}</Text></View>
          </View>
          {level === 'error' && boxes.length ? (
            // Each box says for itself what to do; here only its name, one tap away.
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md }}>
              {boxes.map((n) => (
                <Pressable key={n.id} accessibilityRole="link" accessibilityLabel={n.words} accessibilityHint={needWords?.go ?? 'Goes to the box'} onPress={() => goToField(n.field!)} style={{ minHeight: touchTarget.min, maxWidth: '100%', justifyContent: 'center' }} testID={testID ? `${testID}-to-${n.field}` : undefined}>
                  <Text variant="body.secondary" color={colors.brand.text} style={{ textDecorationLine: 'underline' }}>{n.label ?? n.words}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {all.filter((n) => n.level === level && !(level === 'error' && n.field)).map((n) =>
            level === 'attention' ? (
              <View key={n.id}>
                <Text variant="body.secondary">{n.words}</Text>
                <Check flush label={needWords?.seen ?? 'I’ve seen this, go on'} checked={seen.includes(n.words)} onChange={(on) => onSeen(on ? [...seen, n.words] : seen.filter((x) => x !== n.words))} testID={testID ? `${testID}-seen` : undefined} />
              </View>
            ) : (
              <View key={n.id} style={{ gap: space.xs }}>
                <Text variant="body.secondary">{n.words}</Text>
                {n.go ? <Go label={n.go.label} onPress={n.go.onPress} testID={testID ? `${testID}-go` : undefined} /> : null}
              </View>
            ),
          )}
        </View>
      ))}
    </View>
  );
}
