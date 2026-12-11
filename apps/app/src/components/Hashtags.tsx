/**
 * Hashtags across YuhShi (owner, 2026-12-09, ＋ Create brief decision 8): every input that publishes something has its
 * own Hashtags field at the end, never mixed into the text. Tags are lower case (#streetfood), typed capitals are made
 * lower case, and there are at most 5, a YuhTopic's tag included (owner, 2026-12-11). A tag that comes from a YuhTopic is read by screen readers as the YuhTopic's
 * name ("hashtag Street Food"). Typing # in the main text shows "Hashtags go in the Hashtags field below" with
 * Move them. Never in comments or messages (registers/topics.v1.json).
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { HASHTAG_LIMIT, hashtagOf, hashtagsIn, topicName, withinLimit } from '@yuhshi/registers/topics';
import { parts, space, touchTarget } from '@yuhshi/tokens';
import { Banner, Icon, Text, TextField, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';

export type Tag = { tag: string; topic: string | null };

/** Adds tags (from typing or a YuhTopic) once each, keeping their order, up to the limit of 5. */
export function addTags(list: readonly Tag[], add: readonly Tag[]): Tag[] {
  const out = [...list];
  for (const t of add) if (t.tag && !out.some((o) => o.tag === t.tag)) out.push(t);
  return withinLimit(out);
}

/** A YuhTopic's tag goes first, so choosing a YuhTopic always adds its tag; the others follow up to the limit. */
export function withTopic(list: readonly Tag[], topic: string | null): Tag[] {
  const rest = list.filter((o) => !o.topic);
  return topic ? addTags([topicTag(topic)], rest) : rest;
}

/** The tag a YuhTopic adds ("Street Food" → #streetfood), remembering the topic's name for screen readers. */
export const topicTag = (topic: string): Tag => ({ tag: hashtagOf(topic), topic: topicName(topic) });

export function HashtagsField({ value, onChange, maxLength = 2000, label, testID = 'hashtags' }: { value: readonly Tag[]; onChange: (v: Tag[]) => void; maxLength?: number; label?: string; testID?: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [typing, setTyping] = useState('');
  const [left, setLeft] = useState<string[]>([]);
  const used = value.reduce((n, t) => n + t.tag.length + 2, 0);
  const full = value.length >= HASHTAG_LIMIT;
  const take = (text: string, all = false) => {
    // A space, comma or Enter ends a tag; what is still being typed stays in the box.
    const pieces = text.split(/[\s,]+/);
    const keep = all ? '' : (pieces.pop() ?? '');
    const add = pieces.map((p) => ({ tag: hashtagOf(p), topic: null })).filter((t) => t.tag && !value.some((o) => o.tag === t.tag));
    if (add.length) {
      const next = addTags(value, add);
      // At most 5 (owner, 2026-12-11): say which ones did not fit, never drop them without a word.
      setLeft(add.filter((t) => !next.some((o) => o.tag === t.tag)).map((t) => t.tag));
      onChange(next);
    }
    setTyping(keep);
  };
  return (
    <View style={{ gap: space.sm }} testID={testID}>
      <TextField
        label={label ?? w.t('hashtags.label')}
        hint={full ? w.t('hashtags.full', { n: HASHTAG_LIMIT }) : `${w.t('hashtags.count', { n: value.length, of: HASHTAG_LIMIT })} ${w.t('hashtags.hint')}`}
        editable={!full}
        value={typing}
        onChangeText={(t) => take(t)}
        onBlur={() => take(typing, true)}
        onSubmitEditing={() => take(typing, true)}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={Math.max(1, Math.min(200, maxLength - used))}
        testID={`${testID}-input`}
      />
      {left.length ? (
        <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID={`${testID}-left`}>{w.t('hashtags.didntFit', { n: HASHTAG_LIMIT, tags: left.map((t) => `#${t}`).join(' ') })}</Text>
      ) : null}
      {value.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} testID={`${testID}-list`}>
          {value.map((t) => (
            <Pressable
              key={t.tag}
              accessibilityRole="button"
              accessibilityLabel={w.t('hashtags.remove', { tag: t.topic ? w.t('hashtags.spoken', { name: t.topic }) : `#${t.tag}` })}
              onPress={() => { setLeft([]); onChange(value.filter((o) => o.tag !== t.tag)); }}
              testID={`${testID}-${t.tag}`}
              style={({ pressed }) => ({
                minHeight: touchTarget.min,
                flexDirection: 'row',
                alignItems: 'center',
                gap: parts.chip.gap,
                paddingHorizontal: parts.chip.paddingInline,
                borderRadius: parts.chip.radius,
                borderWidth: 1,
                borderColor: colors.border.control,
                backgroundColor: pressed ? colors.background.secondary : colors.background.card,
                maxWidth: '100%',
              })}
            >
              <Text variant="label.control" tone="primary" style={{ flexShrink: 1 }}>{`#${t.tag}`}</Text>
              <Icon name="close" size={16} color={colors.text.secondary} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Under a main text box: when # is typed there, say where hashtags go and move them in one tap. `have` is the tags
 * already in the Hashtags field, so the notice says plainly when not all of them fit in the 5.
 */
export function HashtagNotice({ text, have = [], onMove, testID = 'hashtags-notice' }: { text: string; have?: readonly Tag[]; onMove: (rest: string, tags: Tag[]) => void; testID?: string }) {
  const { w } = useApp();
  const found = hashtagsIn(text);
  if (!found.tags.length) return null;
  const fresh = found.tags.filter((t) => !have.some((o) => o.tag === t));
  const room = Math.max(0, HASHTAG_LIMIT - have.length);
  const extra = fresh.slice(room);
  return (
    <Banner
      tone="info"
      icon="edit"
      message={extra.length ? `${w.t('hashtags.moveNotice')} ${w.t('hashtags.onlyFit', { n: HASHTAG_LIMIT, tags: extra.map((t) => `#${t}`).join(' ') })}` : w.t('hashtags.moveNotice')}
      action={{ label: w.t('hashtags.move'), onPress: () => onMove(found.rest, found.tags.map((tag) => ({ tag, topic: null }))) }}
      testID={testID}
    />
  );
}
