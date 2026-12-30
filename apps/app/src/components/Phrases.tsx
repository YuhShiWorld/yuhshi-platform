import { CouldntLoad, useLoaded } from './CouldntLoad';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import now from '../../../../registers/now.v1.json';
import type { WordKey } from '@yuhshi/i18n';
import { newId } from '@yuhshi/contracts';
import { cultureNotesIn } from '@yuhshi/registers/translation';
import { radius, space, touchTarget } from '@yuhshi/tokens';
import { Button, Check, Choice, Icon, Row, Skeleton, Text, TextField, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { languageLabel } from '../lists';
import { Padded } from './Chrome';
import { needWords } from '../needs';

/**
 * RATING (owner, 2026-12-17, LOCKED), the rest: tap a word, culture notes, My phrases and the writer's own choices.
 * Everything a person changes goes through the outbox, so it works offline; phrases and choices are seen by no one else.
 */

/** "Culture note": local meaning in the original words (YuhAtlas and the phrasebook; registers/culture-notes.v1.json). */
export function CultureNotes({ words, testID }: { words: string; testID?: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const notes = useMemo(() => cultureNotesIn(words), [words]);
  if (!notes.length) return null;
  return (
    <View style={{ gap: space.xxs }} testID={testID}>
      {notes.map((n) => (
        <View key={n.id} style={{ flexDirection: 'row', gap: space.xs, alignItems: 'flex-start' }}>
          <Icon name="world" size={16} color={colors.text.secondary} />
          <Text variant="meta.footnote" tone="secondary" style={{ flex: 1 }}>
            <Text variant="meta.footnote" tone="secondary" bold>{w.t('culture.title')}</Text>
            {` · ${w.t(`culture.${n.id}` as WordKey)}`}
          </Text>
        </View>
      ))}
    </View>
  );
}

const wordsOf = (text: string) => [...new Set(text.split(/[\s.,!?;:¿¡؟،"“”()]+/u).filter((x) => x && !/^[@#]/.test(x) && !/^https?:/.test(x)))].slice(0, 40);

/** Tap a word: its meaning in the reader's language and a culture note, then Save to My phrases. */
export function TapAWord({ original, from, to }: { original: string; from: string; to: string }) {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const [picked, setPicked] = useState<string | null>(null);
  const [meaning, setMeaning] = useState<{ words: string; meaning: string | null; notes: { id: string }[] } | 'busy' | null>(null);
  const [saved, setSaved] = useState(false);
  const words = useMemo(() => wordsOf(original), [original]);
  const pick = async (word: string) => {
    setPicked(word);
    setSaved(false);
    setMeaning('busy');
    const r = await session.api.post<{ meaning: string | null; notes: { id: string }[] }>('/v1/translate/word', { words: word, from, to });
    setMeaning(r.ok ? { words: word, meaning: r.data.meaning, notes: r.data.notes } : { words: word, meaning: null, notes: cultureNotesIn(word) });
  };
  const save = () => {
    if (!meaning || meaning === 'busy' || !meaning.meaning) return;
    void session.queue('phrasebook.saved', snap.me?.userId ?? '', { id: newId('phrase'), original: meaning.words, meaning: meaning.meaning, from, to, note: meaning.notes[0]?.id ?? null }, 'essential');
    setSaved(true);
  };
  if (!words.length) return null;
  return (
    <View style={{ gap: space.sm }} testID="tap-word">
      <View style={{ gap: space.xxs }}>
        <Text variant="label.control">{w.t('translation.tapWord')}</Text>
        <Text variant="meta.footnote" tone="secondary">{w.t('translation.tapWordHint')}</Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} {...({ lang: from } as object)}>
        {words.map((x) => (
          <Pressable
            key={x}
            accessibilityRole="button"
            accessibilityState={{ selected: picked === x }}
            onPress={() => void pick(x)}
            style={({ pressed }) => ({ minHeight: touchTarget.min - space.sm, paddingHorizontal: space.md, borderRadius: radius.full, justifyContent: 'center', backgroundColor: picked === x ? colors.text.primary : colors.background.secondary, opacity: pressed ? 0.8 : 1 })}
            testID={`tap-word-${x}`}
          >
            <Text variant="label.control" color={picked === x ? colors.background.main : colors.text.primary}>{x}</Text>
          </Pressable>
        ))}
      </View>
      {meaning === 'busy' ? <Skeleton shape="text" rows={1} /> : null}
      {meaning && meaning !== 'busy' ? (
        <View style={{ gap: space.xs, padding: space.md, borderRadius: radius.md, backgroundColor: colors.background.secondary }} accessibilityLiveRegion="polite" testID="tap-word-meaning">
          <Text variant="body.primary" bold {...({ lang: from } as object)}>{meaning.words}</Text>
          <Text variant="body.secondary" tone={meaning.meaning ? 'primary' : 'secondary'} {...({ lang: to } as object)}>{meaning.meaning ?? w.t('translation.meaningNone')}</Text>
          <CultureNotes words={meaning.words} testID="tap-word-culture" />
          {meaning.meaning ? (
            saved ? (
              <Text variant="meta.footnote" tone="secondary" testID="tap-word-saved">{w.t('translation.savedPhrase')}</Text>
            ) : (
              <View style={{ alignItems: 'flex-start' }}>
                <Button size="sm" variant="secondary" icon="phrasebook" label={w.t('translation.savePhrase')} onPress={save} testID="tap-word-save" />
              </View>
            )
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

type Phrase = { id: string; original: string; from: string; meaning: string; to: string; note: string | null };

/** One useful sentence: tap to hear it with the device's own voice, with what it means in the reader's language. In calls and in the Phrasebook. */
export function SaidPhrase({ line, lang, meaning }: { line: string; lang: string; meaning: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  // The phrase is read in its own direction, and stands over its meaning on the reader's side.
  const dir = { writingDirection: lang === 'ar' ? 'rtl' : 'ltr', textAlign: w.dir === 'rtl' ? 'right' : 'left' } as const;
  const say = () => {
    if (Platform.OS !== 'web' || typeof speechSynthesis === 'undefined') return;
    const u = new SpeechSynthesisUtterance(line);
    u.lang = lang;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${line}. ${meaning}`} onPress={say} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm }}>
      <Icon name="pronounce" color={colors.brand.text} />
      <View style={{ flex: 1 }}>
        <Text variant="label.control" style={dir} {...({ lang } as object)}>{line}</Text>
        <Text variant="meta.footnote" tone="secondary">{meaning}</Text>
      </View>
    </Pressable>
  );
}

const USEFUL = now.phrasebook;
/** Useful sentences, on the device and without a connection: the same ones calls offer (registers/now.v1.json phrasebook). */
export function UsefulPhrases() {
  const { w } = useApp();
  const others = (Object.keys(USEFUL.languages) as (keyof typeof USEFUL.languages)[]).filter((l) => l !== w.lang);
  const [lang, setLang] = useState(others[0]!);
  return (
    <View style={{ paddingTop: space.lg }} testID="useful-phrases">
      <Padded>
        <View style={{ gap: space.sm }}>
          <Text variant="heading.section" accessibilityRole="header">{w.t('phrases.useful')}</Text>
          <Choice label={w.t('phrases.language')} value={lang} onChange={setLang} options={others.map((l) => ({ value: l, label: languageLabel(l, w.lang) }))} testID="useful-language" flush />
          <View>
            {USEFUL.languages[lang].map((line, i) => <SaidPhrase key={`${lang}-${i}`} line={line} lang={lang} meaning={w.t(`now.phrase.${USEFUL.ids[i]}` as WordKey)} />)}
          </View>
          <Text variant="meta.footnote" tone="secondary">{w.t('phrases.tapToHear')}</Text>
        </View>
      </Padded>
    </View>
  );
}

/** My phrases, at the top of the Phrasebook: what the person saved from translations, newest first. */
export function MyPhrases() {
  const { w, session, snap } = useApp();
  const { data: list, failed, again, set: setList } = useLoaded(useCallback(() => session.api.get<{ phrases: Phrase[] }>('/v1/me/phrases'), [session]), (d) => d.phrases);
  const [note, setNote] = useState<string | null>(null);
  const remove = (p: Phrase) => {
    void session.queue('phrasebook.removed', snap.me?.userId ?? '', { id: p.id }, 'essential');
    setList((l) => (l ?? []).filter((x) => x.id !== p.id));
    setNote(w.t('phrases.removed'));
  };
  return (
    <View style={{ gap: space.sm, paddingTop: space.md }} testID="my-phrases">
      <Padded>
        <Text variant="heading.section" accessibilityRole="header">{w.t('phrases.title')}</Text>
        {failed ? <CouldntLoad onRetry={again} testID="my-phrases-problem" /> : list === null ? <Skeleton shape="list" rows={2} /> : null}
        {list && !list.length ? <Text variant="body.secondary" tone="secondary" testID="my-phrases-empty">{w.t('phrases.empty')}</Text> : null}
      </Padded>
      {(list ?? []).map((p) => (
        <View key={p.id} style={{ gap: space.xxs }} testID={`my-phrase-${p.id}`}>
          <Row
            icon="phrasebook"
            title={p.original}
            detail={`${p.meaning} · ${languageLabel(p.from, w.lang)}`}
            trailing={<Button size="sm" variant="ghost" label={w.t('phrases.remove')} onPress={() => remove(p)} testID={`my-phrase-remove-${p.id}`} />}
          />
          {p.note ? (
            <Padded>
              <CultureNotes words={p.original} />
            </Padded>
          ) : null}
        </View>
      ))}
      {note ? (
        <Padded>
          <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{note}</Text>
        </Padded>
      ) : null}
    </View>
  );
}

/** Translating your words (RATING creator choices): translate them for others or not, words kept as written, where shown. */
export function YourWords() {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const [mine, setMine] = useState<{ translate: boolean; keep: string[]; shownIn: string[] } | null>(null);
  const [adding, setAdding] = useState('');
  useEffect(() => {
    let alive = true;
    void session.api.get<{ translate: boolean; keep: string[]; shownIn: string[] }>('/v1/me/translation-mine').then((r) => alive && setMine(r.ok ? r.data : { translate: true, keep: [], shownIn: [] }));
    return () => {
      alive = false;
    };
  }, [session]);
  const change = (next: { translate: boolean; keep: string[] }) => {
    setMine((m) => ({ ...(m ?? { shownIn: [] }), ...next }));
    void session.queue('translation.mine_set', snap.me?.userId ?? '', next, 'essential');
  };
  if (!mine) return <Skeleton shape="form" rows={2} />;
  const add = () => {
    const word = adding.replace(/\s+/g, ' ').trim();
    if (!word || mine.keep.includes(word)) return setAdding('');
    change({ translate: mine.translate, keep: [...mine.keep, word].slice(0, 50) });
    setAdding('');
  };
  return (
    <View style={{ gap: space.md }} testID="your-words">
      <Check label={w.t('mine.translate')} hint={w.t('mine.translateHint')} checked={mine.translate} onChange={(on) => change({ translate: on, keep: mine.keep })} testID="your-words-translate" />
      <View style={{ gap: space.xs }}>
        <TextField label={w.t('mine.keep')} hint={w.t('mine.keepHint')} value={adding} onChangeText={setAdding} maxLength={60} returnKeyType="done" onSubmitEditing={add} testID="your-words-keep" />
        <View style={{ alignItems: 'flex-start' }}>
          <Button size="sm" variant="secondary" icon="add" label={w.t('mine.add')} needs={[needWords(w, adding, { label: w.t('mine.keep'), field: 'your-words-keep' })]} onPress={add} testID="your-words-add" />
        </View>
        {mine.keep.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} testID="your-words-kept">
            {mine.keep.map((k) => (
              <Pressable
                key={k}
                accessibilityRole="button"
                accessibilityLabel={w.t('mine.removeWord', { word: k })}
                onPress={() => change({ translate: mine.translate, keep: mine.keep.filter((x) => x !== k) })}
                style={({ pressed }) => ({ minHeight: touchTarget.min - space.sm, flexDirection: 'row', alignItems: 'center', gap: space.xxs, paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.background.secondary, opacity: pressed ? 0.8 : 1 })}
                testID={`your-words-kept-${k}`}
              >
                <Text variant="label.control">{k}</Text>
                <Icon name="close" size={14} color={colors.text.secondary} />
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
      <Text variant="meta.footnote" tone="secondary" testID="your-words-shown">
        {mine.shownIn.length ? w.t('mine.shownIn', { languages: mine.shownIn.map((l) => languageLabel(l, w.lang)).join(', ') }) : w.t('mine.shownNone')}
      </Text>
    </View>
  );
}
