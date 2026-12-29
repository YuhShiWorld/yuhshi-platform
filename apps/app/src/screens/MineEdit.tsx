/**
 * Changing a posted video's words (owner, 2026-12-09, editing and change rules): title, description, YuhTopic and
 * hashtags any time, with no Edited label (the video itself never changes); the creator's own earlier versions can be
 * restored for 30 days; the creator fixes their own translations per language; and several videos' YuhTopic or
 * hashtags change together.
 */
import { CouldntLoad } from '../components/CouldntLoad';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { edits } from '@yuhshi/registers/edits';
import { video } from '@yuhshi/registers/video';
import { space } from '@yuhshi/tokens';
import { Banner, Button, OptionRow, Row, Text, TextField } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { addTags, HashtagNotice, HashtagsField, topicTag, withTopic, type Tag } from '../components/Hashtags';
import { useMentionProblem } from '../components/Mentions';
import { TopicPicker } from '../components/Topics';

type Words = { title: string | null; description: string | null; topic: string | null; hashtags: string[] };
export type EditableVideo = Words & { id: string; translations?: Record<string, { title: string | null; description: string | null; by: 'creator' }> };

/** A language's name in the person's language (CLDR), falling back to its code. */
function nameOf(uiLang: string, code: string): string {
  try {
    return new Intl.DisplayNames([uiLang], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

const tagsOf = (hashtags: string[], topic: string | null): Tag[] => hashtags.map((tag) => ({ tag, topic: topic && topicTag(topic).tag === tag ? topic : null }));

export function MineWords({ v, open, onClose, onSaved }: { v: EditableVideo; open: boolean; onClose: () => void; onSaved: () => void }) {
  const { w, session, snap } = useApp();
  const [title, setTitle] = useState(v.title ?? '');
  const [description, setDescription] = useState(v.description ?? '');
  const [topic, setTopic] = useState<string | null>(v.topic);
  const [tags, setTags] = useState<Tag[]>(tagsOf(v.hashtags, v.topic));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const [versions, setVersions] = useState<Array<{ id: string; savedAt: string; words: Words }> | null>(null);
  const [tab, setTab] = useState<'words' | 'earlier' | 'translations'>('words');
  const langs = (snap.me?.languages ?? []).filter((l) => l !== w.lang);
  const [lang, setLang] = useState<string>(langs[0] ?? (w.lang === 'en' ? 'fr' : 'en'));
  const [tTitle, setTTitle] = useState('');
  const [tDescription, setTDescription] = useState('');
  // @mentions follow the YuhComments rule in every language; one that can't be used is said under its box.
  const titleMention = useMentionProblem(title);
  const descriptionMention = useMentionProblem(description);
  const tTitleMention = useMentionProblem(tTitle);
  const tDescriptionMention = useMentionProblem(tDescription);
  useEffect(() => {
    const t = v.translations?.[lang];
    setTTitle(t?.title ?? '');
    setTDescription(t?.description ?? '');
  }, [lang, v.translations]);
  const [failed, setFailed] = useState(false);
  const readEarlier = useCallback(() => {
    if (!open || tab !== 'earlier') return;
    setFailed(false);
    void session.api.get<{ versions: Array<{ id: string; savedAt: string; words: Words }> }>(`/v1/me/videos/${v.id}/versions`).then((r) => (r.ok ? setVersions(r.data.versions) : setFailed(true)));
  }, [open, tab, session, v.id]);
  useEffect(readEarlier, [readEarlier]);

  async function save() {
    setBusy(true);
    const r = await session.api.post(`/v1/me/videos/${v.id}/words`, { title, description, topic, hashtags: tags.map((t) => t.tag) });
    setBusy(false);
    if (!r.ok) return setNote({ tone: 'warning', text: r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')) });
    setNote({ tone: 'success', text: w.t('edits.saved') });
    onSaved();
  }
  async function restore(id: string) {
    const r = await session.api.post<{ words: Words }>(`/v1/me/videos/${v.id}/restore`, { version: id });
    if (!r.ok) return setNote({ tone: 'warning', text: r.message ?? w.t('common.somethingWrong') });
    setTitle(r.data.words.title ?? '');
    setDescription(r.data.words.description ?? '');
    setTopic(r.data.words.topic);
    setTags(tagsOf(r.data.words.hashtags, r.data.words.topic));
    setNote({ tone: 'success', text: w.t('edits.restored') });
    setTab('words');
    onSaved();
  }
  async function saveTranslation() {
    const r = await session.api.post(`/v1/me/videos/${v.id}/translations`, { lang, title: tTitle, description: tDescription });
    setNote(r.ok ? { tone: 'success', text: w.t('edits.translationSaved', { language: nameOf(w.lang, lang) }) } : { tone: 'warning', text: r.message ?? w.t('common.somethingWrong') });
    if (r.ok) onSaved();
  }

  return (
    <AppSheet
      open={open}
      title={w.t('edits.editVideoWords')}
      onClose={onClose}
      testID={`mine-words-${v.id}`}
      footer={tab === 'words' ? <Button fullWidth label={w.t('edits.save')} loading={busy} needs={[Boolean(titleMention) && { say: w.t('need.mention'), field: `mine-title-${v.id}` }, Boolean(descriptionMention) && { say: w.t('need.mention'), field: `mine-description-${v.id}` }]} onPress={() => void save()} testID={`mine-words-save-${v.id}`} /> : tab === 'translations' ? <Button fullWidth label={w.t('edits.saveTranslation')} needs={[Boolean(tTitleMention) && { say: w.t('need.mention'), field: `mine-translation-title-${v.id}` }, Boolean(tDescriptionMention) && { say: w.t('need.mention'), field: `mine-translation-description-${v.id}` }]} onPress={() => void saveTranslation()} testID={`mine-translation-save-${v.id}`} /> : undefined}
    >
      <View style={{ gap: space.lg }}>
        <OptionRow
          label={w.t('edits.editVideoWords')}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'words', label: w.t('edits.tab.words') },
            { value: 'earlier', label: w.t('edits.tab.earlier') },
            { value: 'translations', label: w.t('edits.tab.translations') },
          ]}
          testID={`mine-words-tabs-${v.id}`}
        />
        {note ? <Banner tone={note.tone} icon={note.tone === 'success' ? 'check' : 'failed'} message={note.text} testID={`mine-words-note-${v.id}`} /> : null}
        {tab === 'words' ? (
          <>
            <Text variant="meta.footnote" tone="secondary">{w.t('edits.videoWordsHint')}</Text>
            <TextField label={w.t('video.titleField')} error={titleMention ?? undefined} value={title} onChangeText={setTitle} maxLength={video.posting.titleMaxChars} counter testID={`mine-title-${v.id}`} />
            <View style={{ gap: space.sm }}>
              <TextField label={w.t('video.description')} error={descriptionMention ?? undefined} value={description} onChangeText={setDescription} multiline maxLength={video.posting.descriptionMaxChars} counter testID={`mine-description-${v.id}`} />
              <HashtagNotice text={description} have={tags} onMove={(rest, moved) => { setDescription(rest); setTags((t) => addTags(t, moved)); }} />
            </View>
            <TopicPicker value={topic} onChange={(t) => { setTopic(t); setTags((old) => withTopic(old, t)); }} testID={`mine-topic-${v.id}`} />
            <HashtagsField value={tags} onChange={setTags} testID={`mine-hashtags-${v.id}`} />
          </>
        ) : tab === 'earlier' ? (
          <>
            <Text variant="meta.footnote" tone="secondary">{w.t('edits.earlierHint', { days: edits.versions.keepDays })}</Text>
            {versions === null ? failed ? <CouldntLoad onRetry={readEarlier} testID="versions-problem" /> : null : versions.length ? (
              versions.map((x) => (
                <View key={x.id} style={{ gap: space.xs }} testID={`version-${x.id}`}>
                  <Row icon="time-capsule" title={x.words.title ?? w.t('edits.noTitle')} detail={[w.date(x.savedAt, { dateStyle: 'medium', timeStyle: 'short' }), x.words.topic, x.words.hashtags.map((t) => `#${t}`).join(' ')].filter(Boolean).join(' · ')} />
                  <Button size="sm" variant="secondary" icon="reset" label={w.t('edits.restore')} onPress={() => void restore(x.id)} testID={`restore-${x.id}`} />
                </View>
              ))
            ) : (
              <Text variant="body.secondary" tone="secondary" testID={`versions-none-${v.id}`}>{w.t('edits.noEarlier')}</Text>
            )}
          </>
        ) : (
          <>
            <Text variant="meta.footnote" tone="secondary">{w.t('edits.translationsHint')}</Text>
            <OptionRow
              label={w.t('edits.language')}
              value={lang}
              onChange={setLang}
              options={[...new Set([...langs, 'en', 'fr', 'ar', 'pt', 'yo', 'hi'])].filter((l) => l !== w.lang).map((l) => ({ value: l, label: nameOf(w.lang, l), marked: Boolean(v.translations?.[l]) }))}
              testID={`mine-translation-lang-${v.id}`}
            />
            <TextField label={w.t('edits.translatedTitle')} error={tTitleMention ?? undefined} value={tTitle} onChangeText={setTTitle} maxLength={video.posting.titleMaxChars} counter testID={`mine-translation-title-${v.id}`} />
            <TextField label={w.t('edits.translatedDescription')} error={tDescriptionMention ?? undefined} value={tDescription} onChangeText={setTDescription} multiline maxLength={video.posting.descriptionMaxChars} counter testID={`mine-translation-description-${v.id}`} />
          </>
        )}
      </View>
    </AppSheet>
  );
}

/** Several videos at once: one YuhTopic, or hashtags added and removed (improvement 7). */
export function BulkEdit({ ids, open, onClose, onDone }: { ids: string[]; open: boolean; onClose: () => void; onDone: () => void }) {
  const { w, session } = useApp();
  const [topic, setTopic] = useState<string | null>(null);
  const [add, setAdd] = useState<Tag[]>([]);
  const [remove, setRemove] = useState<Tag[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  async function apply() {
    setBusy(true);
    const r = await session.api.post<{ changed: number }>('/v1/me/videos/bulk', { ids, ...(topic ? { topic } : {}), addHashtags: add.map((t) => t.tag), removeHashtags: remove.map((t) => t.tag) });
    setBusy(false);
    if (!r.ok) return setNote(r.message ?? w.t('common.somethingWrong'));
    onDone();
  }
  return (
    <AppSheet open={open} title={w.tn('edits.bulkTitle', ids.length)} onClose={onClose} testID="bulk-edit" footer={<Button fullWidth label={w.t('edits.bulkApply')} loading={busy} needs={[(!topic && !add.length && !remove.length) && w.t('need.change')]} onPress={() => void apply()} testID="bulk-apply" />}>
      <View style={{ gap: space.lg }}>
        <TopicPicker value={topic} onChange={setTopic} testID="bulk-topic" />
        <HashtagsField label={w.t('edits.bulkAdd')} value={add} onChange={setAdd} testID="bulk-add" />
        <HashtagsField label={w.t('edits.bulkRemove')} value={remove} onChange={setRemove} testID="bulk-remove" />
        {note ? <Text variant="meta.footnote" tone="secondary">{note}</Text> : null}
      </View>
    </AppSheet>
  );
}
