/**
 * Choose a YuhTopic (owner, 2026-12-09, ＋ Create brief decision 7): Title Case topics, members may add their own
 * (made Title Case; the same words in any capitalisation are one topic). Rising YuhTopics carry a small ↗ and the
 * word Rising for screen readers: never a number, a position or a ranking of people.
 */
import { needWords } from '../needs';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { topicKey, topicName, topics } from '@yuhshi/registers/topics';
import { parts, space, touchTarget } from '@yuhshi/tokens';
import { Button, Icon, Text, TextField, useTheme, useMenuSort } from '@yuhshi/ui';
import { useApp } from '../context';

/** Rising YuhTopics, fetched when a picker opens (none offline: the starters are always there). */
export function useRisingTopics(): string[] {
  const { session, snap } = useApp();
  const [rising, setRising] = useState<string[]>([]);
  const online = snap.connection !== 'offline';
  useEffect(() => {
    if (!online) return;
    let live = true;
    void session.api.get<{ rising: string[] }>('/v1/topics/rising').then((r) => live && r.ok && setRising(r.data.rising));
    return () => {
      live = false;
    };
  }, [session, online]);
  return rising;
}

/** The topics to offer: rising first (marked), then the starters, then the person's own, each once. */
export function topicChoices(rising: readonly string[], own: readonly string[]): Array<{ name: string; rising: boolean }> {
  const out: Array<{ name: string; rising: boolean }> = [];
  const seen = new Set<string>();
  const add = (name: string, isRising: boolean) => {
    const k = topicKey(name);
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push({ name: topicName(name), rising: isRising });
  };
  rising.forEach((r) => add(r, true));
  topics.topic.starters.forEach((s) => add(s, false));
  own.forEach((o) => add(o, false));
  return out;
}

export function TopicPicker({ value, onChange, testID = 'topic' }: { value: string | null; onChange: (topic: string | null) => void; testID?: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const rising = useRisingTopics();
  const [own, setOwn] = useState<string[]>(value ? [value] : []);
  const [adding, setAdding] = useState(false);
  const [words, setWords] = useState('');
  // A–Z for the reader (rule "menu-order").
  const sortMenu = useMenuSort();
  const choices = sortMenu(topicChoices(rising, own), (c) => c.name);
  const add = () => {
    const name = topicName(words);
    if (!name) return;
    setOwn((o) => [...o, name]);
    onChange(name);
    setWords('');
    setAdding(false);
  };
  return (
    <View style={{ gap: space.sm }} testID={testID}>
      <Text variant="label.control" tone="primary">{w.t('topics.choose')}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={w.t('topics.choose')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
        {choices.map((c) => {
          const on = value !== null && topicKey(value) === topicKey(c.name);
          return (
            <Pressable
              key={c.name}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              aria-checked={on}
              accessibilityLabel={c.rising ? `${c.name}, ${w.t('topics.rising')}` : c.name}
              onPress={() => onChange(on ? null : c.name)}
              testID={`${testID}-${topicKey(c.name).replace(/\s+/g, '-')}`}
              style={({ pressed }) => ({
                minHeight: touchTarget.min,
                maxWidth: '100%',
                flexDirection: 'row',
                alignItems: 'center',
                gap: parts.chip.gap,
                paddingHorizontal: parts.chip.paddingInline,
                borderRadius: parts.chip.radius,
                borderWidth: 1,
                // Chosen: the brand button shade with white words (white words on colour, 2026-12-09).
                borderColor: on ? colors.brand.fill : colors.border.control,
                backgroundColor: on ? colors.brand.fill : pressed ? colors.background.secondary : colors.background.card,
              })}
            >
              {on ? <Icon name="check" size={16} color={colors.brand.onFill} /> : null}
              <Text variant="label.control" color={on ? colors.brand.onFill : colors.text.primary} style={{ flexShrink: 1 }}>{c.name}</Text>
              {c.rising ? <Icon name="rising" size={16} color={on ? colors.brand.onFill : colors.brand.text} /> : null}
            </Pressable>
          );
        })}
        {adding ? null : (
          <Button size="sm" variant="ghost" icon="add" label={w.t('topics.add')} onPress={() => setAdding(true)} testID={`${testID}-add`} />
        )}
      </View>
      {adding ? (
        <View style={{ gap: space.sm }}>
          <TextField label={w.t('topics.yours')} hint={w.t('topics.yoursHint')} value={words} onChangeText={setWords} onSubmitEditing={add} maxLength={topics.topic.maxLength} autoFocus testID={`${testID}-words`} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button size="sm" label={w.t('topics.addThis')} needs={[needWords(w, topicName(words) ? words : '')]} onPress={add} testID={`${testID}-add-this`} />
            <Button size="sm" variant="ghost" label={w.t('common.cancel')} onPress={() => setAdding(false)} />
          </View>
        </View>
      ) : null}
    </View>
  );
}
