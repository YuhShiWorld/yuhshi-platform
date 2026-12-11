/**
 * Hashtags across YuhShi (owner, 2026-12-09, ＋ Create brief decision 8): every input that publishes something has its
 * own Hashtags field at the end. Tags are lower case (#streetfood), typed capitals are made lower case, and there is
 * no limit beyond the field's own length. A tag that comes from a YuhTopic is read by screen readers as the YuhTopic's
 * name ("hashtag Street Food"). Typing # in the main text shows "Hashtags go in the Hashtags field below" with
 * Move them. Never in comments or messages (registers/topics.v1.json).
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { hashtagOf, hashtagsIn, topicName, topics } from '@yuhshi/registers/topics';
import { parts, space, touchTarget } from '@yuhshi/tokens';
import { Banner, Icon, Text, TextField, useCinema, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';

export type Tag = { tag: string; topic: string | null };

/** Adds tags (from typing or a YuhTopic) once each, keeping their order. */
export function addTags(list: readonly Tag[], add: readonly Tag[]): Tag[] {
  const out = [...list];
  for (const t of add) if (t.tag && !out.some((o) => o.tag === t.tag)) out.push(t);
  return out;
}

/** The tag a YuhTopic adds ("Street Food" → #streetfood), remembering the topic's name for screen readers. */
export const topicTag = (topic: string): Tag => ({ tag: hashtagOf(topic), topic: topicName(topic) });

export function HashtagsField({ value, onChange, maxLength = 2000, label, testID = 'hashtags' }: { value: readonly Tag[]; onChange: (v: Tag[]) => void; maxLength?: number; label?: string; testID?: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [typing, setTyping] = useState('');
  const used = value.reduce((n, t) => n + t.tag.length + 2, 0);
  const take = (text: string, all = false) => {
    // A space, comma or Enter ends a tag; what is still being typed stays in the box.
    const pieces = text.split(/[\s,]+/);
    const keep = all ? '' : (pieces.pop() ?? '');
    const add = pieces.map((p) => ({ tag: hashtagOf(p), topic: null })).filter((t) => t.tag);
    if (add.length) onChange(addTags(value, add));
    setTyping(keep);
  };
  return (
    <View style={{ gap: space.sm }} testID={testID}>
      <TextField
        label={label ?? w.t('hashtags.label')}
        hint={w.t('hashtags.hint')}
        value={typing}
        onChangeText={(t) => take(t)}
        onBlur={() => take(typing, true)}
        onSubmitEditing={() => take(typing, true)}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={Math.max(1, Math.min(200, maxLength - used))}
        testID={`${testID}-input`}
      />
      {value.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} testID={`${testID}-list`}>
          {value.map((t) => (
            <Pressable
              key={t.tag}
              accessibilityRole="button"
              accessibilityLabel={w.t('hashtags.remove', { tag: t.topic ? w.t('hashtags.spoken', { name: t.topic }) : `#${t.tag}` })}
              onPress={() => onChange(value.filter((o) => o.tag !== t.tag))}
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

/** Under a main text box: when # is typed there, say where hashtags go and move them in one tap. */
export function HashtagNotice({ text, onMove, testID = 'hashtags-notice' }: { text: string; onMove: (rest: string, tags: Tag[]) => void; testID?: string }) {
  const { w } = useApp();
  const found = hashtagsIn(text);
  if (!found.tags.length) return null;
  return (
    <Banner
      tone="info"
      icon="edit"
      message={w.t('hashtags.moveNotice')}
      action={{ label: w.t('hashtags.move'), onPress: () => onMove(found.rest, found.tags.map((tag) => ({ tag, topic: null }))) }}
      testID={testID}
    />
  );
}

/**
 * The hashtags over a video, under its title (registers/topics.v1.json hashtags.onVideo): lower case, each whole, the
 * first few and how many more; a tap shows them all and a second tap folds them again. Each tag is its own word, so a
 * tag is never cut or broken at any width or text size; long lists scroll inside the details like the title does.
 */
export function VideoHashtags({ tags, topic = null }: { tags: readonly string[]; topic?: string | null }) {
  const { w } = useApp();
  const cinema = useCinema();
  const [open, setOpen] = useState(false);
  if (!tags.length) return null;
  const first = topics.hashtags.onVideo.shown;
  const shown = open ? tags : tags.slice(0, first);
  const more = tags.length - shown.length;
  const folds = tags.length > first;
  const word = { fontWeight: '600' as const };
  // The video's YuhTopic tag is read as the YuhTopic's name ("hashtag Street Food"), like the Hashtags field.
  const spoken = (t: string) => w.t('hashtags.spoken', { name: topic && hashtagOf(topic) === t ? topicName(topic) : t });
  return (
    <Pressable
      accessibilityRole={folds ? 'button' : 'text'}
      accessibilityLabel={`${w.t('hashtags.label')}: ${tags.map(spoken).join(', ')}`}
      accessibilityState={folds ? { expanded: open } : undefined}
      aria-expanded={folds ? open : undefined}
      disabled={!folds}
      onPress={() => setOpen(!open)}
      style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xs, rowGap: 0, alignSelf: 'flex-start', maxWidth: '100%' }}
      testID="video-hashtags"
    >
      {shown.map((t) => (
        <Text key={t} variant="body.secondary" color={cinema.ink} style={[word, parts.rail.textShadow, { flexShrink: 1 }]}>{`#${t}`}</Text>
      ))}
      {more > 0 ? <Text variant="body.secondary" color={cinema.ink} style={[word, parts.rail.textShadow]} testID="video-hashtags-more">{`+${w.number(more)}`}</Text> : null}
    </Pressable>
  );
}
