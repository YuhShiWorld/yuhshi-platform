/**
 * The full emoji picker (owner, 2026-12-11: "Every single emoji ... should be available", in WhatsApp's groups,
 * "Applicable across all Applicable areas of Yuhshi"; "Phone's own emoji"). Used wherever people write to people:
 * comments and replies, YuhShi turns. The list (registers/emoji.v1.json) loads the first time the picker opens.
 *
 * Recent first, then the eight groups; a search that matches the start of words; one skin tone for the person. The
 * tone and the last emoji used are kept on the device. Search reads the person's own language's emoji words
 * (packages/i18n/emoji, owner: "It should work for 122 languages") and the English ones, so it works in every
 * language from its first day.
 */
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { parts, space } from '@yuhshi/tokens';
import { KeyboardGroup, KeyboardScroll, Skeleton, Text, TextField, useKeyboardTop, useTheme } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { loadEmojiWords } from '@yuhshi/i18n/emoji-words';
import { useApp } from '../context';

type Emoji = typeof import('@yuhshi/registers/emoji');
type Tone = 0 | 1 | 2 | 3 | 4 | 5;

const C = parts.composer;
/** Rows of emoji shown at once; the rest scroll inside the picker. */
const ROWS = 5;
const TONE_HAND = ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'];
const RECENT_MAX = 30;

let loaded: Emoji | null = null;
let loading: Promise<Emoji> | null = null;
/** Starts loading the emoji list ahead of the first open (for example when an emoji button appears). */
export function loadEmoji(): Promise<Emoji> {
  if (loaded) return Promise.resolve(loaded);
  loading ??= import('@yuhshi/registers/emoji').then((m) => (loaded = m));
  return loading;
}

/** Keeps the emoji just used at the front of Recent. */
export function addRecent(list: readonly string[] | undefined, e: string, max = RECENT_MAX): string[] {
  return [e, ...(list ?? []).filter((x) => x !== e)].slice(0, max);
}

/**
 * `fill`: the picker fills a panel in the keyboard's place (the writing bar), its grid taking what the search and tabs
 * leave. While the search has the keyboard up (touch screens), the panel keeps only the search and one row of matches
 * that scrolls sideways, as phones' own keyboards do, so the box, the search and the matches all sit above the keyboard
 * on any screen (owner's screenshot, 2026-12-11: "The input field is cut. Adjust it so the suggested emojis show").
 */
export function EmojiPicker({ onPick, testID, fill }: { onPick: (e: string) => void; testID?: string; fill?: boolean }) {
  const { w, prefs, setPrefs } = useApp();
  const { colors } = useTheme();
  const [data, setData] = useState<Emoji | null>(loaded);
  const recent = prefs.emojiRecent ?? [];
  const [group, setGroup] = useState<string>(recent.length ? 'recent' : 'smileys');
  const [query, setQuery] = useState('');
  const tone = (prefs.emojiTone ?? 0) as Tone;
  const keyboardUp = useKeyboardTop() !== null;
  // The search is typed in with the keyboard up: just the search and one row of matches.
  const compact = !!fill && keyboardUp;
  const [local, setLocal] = useState<Readonly<Record<string, string>> | null>(null);

  useEffect(() => {
    let live = true;
    if (!data) void loadEmoji().then((m) => live && setData(m));
    return () => {
      live = false;
    };
  }, [data]);

  // The person's own language's emoji words, alongside the English ones.
  useEffect(() => {
    let live = true;
    void loadEmojiWords(w.lang).then((x) => live && setLocal(x));
    return () => {
      live = false;
    };
  }, [w.lang]);

  const shown = useMemo<string[]>(() => {
    if (!data) return [];
    if (query.trim()) return data.searchEmoji(query, 120, local).map((e) => data.inTone(e, tone));
    if (group === 'recent') return recent;
    const g = data.emoji.groups.find((x) => x.id === group);
    return g ? g.emoji.map((e) => data.inTone(e, tone)) : [];
  }, [data, query, group, tone, recent, local]);

  const pick = (e: string) => {
    onPick(e);
    setPrefs({ emojiRecent: addRecent(prefs.emojiRecent, e, data?.emoji.recentMax ?? RECENT_MAX) });
  };

  const cell = C.emojiPick;
  const tabs = data ? [{ id: 'recent', tab: '🕘' }, ...data.emoji.groups.map((g) => ({ id: g.id, tab: g.tab }))] : [];
  const groupName = (id: string) => w.t(`emoji.group.${id}` as WordKey);

  return (
    <View style={{ gap: space.xs, ...(fill ? { flex: 1, minHeight: 0 } : null) }} accessibilityLabel={w.t('comments.emoji')} testID={testID}>
      {!data ? (
        <Skeleton shape="list" />
      ) : (
        // The search box and its matches stay above the keyboard together (rule "keyboard").
        <KeyboardGroup style={{ gap: space.xs, ...(fill ? { flex: 1, minHeight: 0 } : null) }}>
          <TextField label={w.t('emoji.search')} value={query} onChangeText={setQuery} autoCorrect={false} autoCapitalize="none" returnKeyType="search" testID={`${testID}-search`} />
          {query.trim() || compact ? null : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              // Marked for the screen checks: a row that scrolls sideways inside itself may run past the edge.
              {...({ dataSet: { part: 'scroll-row' } } as object)}
              contentContainerStyle={{ gap: space.xxs }}
              accessibilityRole="tablist"
              accessibilityLabel={w.t('emoji.groups')}
            >
              {tabs.map((t) => (
                <Pressable
                  key={t.id}
                  accessibilityRole="tab"
                  accessibilityLabel={groupName(t.id)}
                  accessibilityState={{ selected: group === t.id }}
                  onPress={() => setGroup(t.id)}
                  style={{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center', borderRadius: parts.card.radius, backgroundColor: group === t.id ? colors.background.secondary : 'transparent' }}
                  testID={`${testID}-group-${t.id}`}
                >
                  <Text variant="body.primary" style={{ fontSize: cell * 0.5, lineHeight: cell * 0.7 }}>{t.tab}</Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          {!compact && (query.trim() || group === 'smileys') ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xxs }} accessibilityRole="radiogroup" accessibilityLabel={w.t('emoji.tone')}>
              {TONE_HAND.map((h, i) => (
                <Pressable
                  key={h}
                  accessibilityRole="radio"
                  accessibilityLabel={w.t(`emoji.tone.${i}` as WordKey)}
                  accessibilityState={{ checked: tone === i }}
                  onPress={() => setPrefs({ emojiTone: i as Tone })}
                  hitSlop={space.xxs}
                  style={{ width: cell * 0.8, height: cell * 0.8, alignItems: 'center', justifyContent: 'center', borderRadius: parts.card.radius, borderWidth: tone === i ? 2 : 0, borderColor: colors.brand.text }}
                  testID={`${testID}-tone-${i}`}
                >
                  <Text variant="body.primary" style={{ fontSize: cell * 0.4, lineHeight: cell * 0.56 }}>{h}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {compact ? null : (
            <Text variant="meta.footnote" tone="secondary" accessibilityRole="header">
              {query.trim() ? w.t('emoji.results', { query: query.trim() }) : groupName(group)}
            </Text>
          )}
          {compact ? (
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="handled"
              showsHorizontalScrollIndicator={false}
              {...({ dataSet: { part: 'scroll-row' } } as object)}
              style={{ flexGrow: 0, minHeight: cell }}
              contentContainerStyle={{ gap: space.xxs, alignItems: 'center' }}
              accessibilityLabel={query.trim() ? w.t('emoji.results', { query: query.trim() }) : groupName(group)}
              testID={`${testID}-grid`}
            >
              {shown.length ? (
                shown.map((e) => (
                  <Pressable
                    key={e}
                    accessibilityRole="button"
                    accessibilityLabel={w.t('comments.addEmoji', { emoji: e })}
                    onPress={() => pick(e)}
                    style={{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center' }}
                    testID={`${testID}-e-${e}`}
                  >
                    <Text variant="body.primary" style={{ fontSize: cell * 0.55, lineHeight: cell * 0.75 }}>{e}</Text>
                  </Pressable>
                ))
              ) : (
                <Text variant="body.secondary" tone="secondary">{query.trim() ? w.t('emoji.none', { query: query.trim() }) : w.t('emoji.noRecent')}</Text>
              )}
            </ScrollView>
          ) : (
          <KeyboardScroll
            style={fill ? { flex: 1, minHeight: cell } : { maxHeight: cell * ROWS + space.xxs * (ROWS - 1) }}
            testID={`${testID}-grid`}
          >
            {shown.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xxs }}>
                {shown.map((e) => (
                  <Pressable
                    key={e}
                    accessibilityRole="button"
                    accessibilityLabel={w.t('comments.addEmoji', { emoji: e })}
                    onPress={() => pick(e)}
                    style={{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center' }}
                    testID={`${testID}-e-${e}`}
                  >
                    <Text variant="body.primary" style={{ fontSize: cell * 0.55, lineHeight: cell * 0.75 }}>{e}</Text>
                  </Pressable>
                ))}
              </View>
            ) : (
              <Text variant="body.secondary" tone="secondary">{query.trim() ? w.t('emoji.none', { query: query.trim() }) : w.t('emoji.noRecent')}</Text>
            )}
          </KeyboardScroll>
          )}
        </KeyboardGroup>
      )}
    </View>
  );
}
