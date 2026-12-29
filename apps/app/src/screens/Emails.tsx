/**
 * Settings › Emails (registers/emails.v1.json; Master Blueprint L39, the approved boards; build session M1): where
 * emails go, the safety word, what a person chooses, summaries, a pause, and everything that was sent to them.
 */
import { needChange, needChoice, needWords } from '../needs';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { chooseableLanguages, type WordKey } from '@yuhshi/i18n';
import { emails as E, safetyWord, suggestWord } from '@yuhshi/registers/emails';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Row, Segmented, Skeleton, Text, TextField } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { breakable, isolate } from '../text-breaks';
import { screenForPath } from '../nav';
import { PREVIEW } from '../settings';
import type { Navigate } from './Shell';

interface Mine { email: string | null; stopped: boolean; word: string | null; summaries: 'daily' | 'weekly' | 'never'; pausedUntil: string | null; choices: Record<string, boolean> }
interface Sent { id: string; subject: string; at: string }
interface One { id: string; lang: string; translated: boolean; at: string; subject: string; body: string[]; facts: Array<[string, string]>; button: { label: string; path: string } | null }

export function Emails({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const offline = snap.connection === 'offline';
  const [mine, setMine] = useState<Mine | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    setFailed(false);
    const r = await session.api.get<Mine>('/v1/me/emails');
    if (r.ok) setMine(r.data);
    else if (r.kind === 'signed-out') void session.ended();
    else setFailed(true);
  }, [session]);
  useEffect(() => {
    if (!offline) void load();
  }, [load, offline]);
  /** Shown at once, and put back if YuhShi didn't take it. */
  const change = async (now: Partial<Mine>, body: object, path = '/v1/me/emails') => {
    const was = mine;
    setNote(null);
    setMine((m) => (m ? { ...m, ...now } : m));
    const r = await session.api.post<Mine>(path, body);
    if (r.ok) setMine(r.data);
    else {
      setMine(was);
      setNote(r.kind === 'offline' ? w.t('common.unreachable') : (r.message ?? w.t('emails.failed')));
    }
    return r.ok;
  };
  if (offline && !mine) return <Page testID="emails"><Padded><Banner icon="offline" tone="warning" message={w.t('emails.offline')} testID="emails-offline" /></Padded></Page>;
  if (failed && !mine) return <Page testID="emails"><Padded><Banner icon="offline" tone="warning" message={w.t('common.unreachable')} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="emails-failed" /></Padded></Page>;
  if (!mine) return <Page testID="emails"><Padded><Skeleton shape="form" rows={5} /></Padded></Page>;
  const paused = mine.pausedUntil;
  return (
    <Page testID="emails">
      {note ? <Padded><Banner icon="text" tone="warning" message={note} testID="emails-note" /></Padded> : null}
      {mine.stopped ? <Padded><Banner icon="text" tone="warning" message={w.t('emails.stopped')} action={{ label: w.t('emails.startAgain'), onPress: () => void change({ stopped: false }, {}, '/v1/me/emails/again') }} testID="emails-stopped" /></Padded> : null}
      {mine.email ? (
        <Section title={w.t('emails.to')}>
          <Padded><View style={{ paddingVertical: space.md }}><Text variant="body.primary" testID="emails-to">{isolate(breakable(mine.email).replace('@', '@\u200B'))}</Text></View></Padded>
        </Section>
      ) : <Padded><Banner icon="lock" tone="info" message={w.t('emails.none')} action={{ label: w.t('letter.security'), onPress: () => nav.open('settings.security') }} testID="emails-none" /></Padded>}
      <Word word={mine.word} save={(word) => change({}, { word })} />
      <Section title={w.t('emails.what')}>
        <Row icon="check" title={w.t('emails.always')} detail={w.t('emails.alwaysHint')} trailing={<Text variant="label.control" tone="secondary">{w.t('emails.alwaysOn')}</Text>} testID="emails-always" />
        {E.choices.map((c) => <Check key={c.id} label={w.t(`emails.choice.${c.id}` as WordKey)} hint={w.t(`emails.choiceHint.${c.id}` as WordKey)} checked={mine.choices[c.id] ?? c.on} onChange={(on) => void change({ choices: { ...mine.choices, [c.id]: on } }, { choices: { [c.id]: on } })} testID={`emails-choice-${c.id}`} />)}
        <Row icon="yuh-letter" title={w.t('letter.title')} detail={w.t('emails.letterHint')} onPress={() => nav.open('profile.letter')} testID="emails-letter" />
      </Section>
      <Section flat title={w.t('emails.summaries')}>
        <Padded>
          <View style={{ gap: space.md }}>
            <Segmented showLabel={false} label={w.t('emails.summaries')} options={E.summaries.map((s) => ({ value: s as Mine['summaries'], label: w.t(`emails.summaries.${s}` as WordKey) }))} value={mine.summaries} onChange={(summaries) => void change({ summaries }, { summaries })} testID="emails-summaries" />
            <Text variant="meta.footnote" tone="secondary">{w.t('emails.quiet')}</Text>
          </View>
        </Padded>
      </Section>
      <Section flat title={w.t('emails.pause')}>
        <Padded>
          {paused ? (
            <View style={{ gap: space.sm, alignItems: 'flex-start' }}>
              <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID="emails-paused">{paused === 'always' ? w.t('emails.pausedAlways') : w.t('emails.pausedUntil', { date: w.date(paused, { dateStyle: 'medium' }) })}</Text>
              <Button size="sm" variant="secondary" label={w.t('emails.pauseEnd')} onPress={() => void change({ pausedUntil: null }, { pause: null })} testID="emails-pause-end" />
            </View>
          ) : <Choice flush layout="menu" order={{ fixed: 'scale' }} label={w.t('emails.pause')} options={[{ value: 'off', label: w.t('emails.pauseOff') }, ...E.pauses.map((p) => ({ value: p.id, label: w.t(`emails.pause.${p.id}` as WordKey) }))]} value="off" onChange={(pause) => pause !== 'off' && void change({}, { pause })} testID="emails-pause" />}
        </Padded>
      </Section>
      <SentToYou nav={nav} />
    </Page>
  );
}

/** Two words in every email from YuhShi: a fake one can't know them. */
function Word({ word, save }: { word: string | null; save: (word: string) => Promise<boolean> }) {
  const { w } = useApp();
  const [value, setValue] = useState(word ?? '');
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const keep = async () => {
    if (!safetyWord(value)) return setSaid(w.t('emails.wordWrong'));
    setBusy(true);
    const ok = await save(value);
    setBusy(false);
    setSaid(ok ? w.t('emails.wordSaved') : null);
  };
  const changed = value.trim() !== (word ?? '');
  return (
    <Section title={w.t('emails.wordTitle')}>
      <Padded>
        <View style={{ gap: space.md, paddingVertical: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t(word ? 'emails.wordHint' : 'emails.wordNone')}</Text>
          <TextField label={w.t('emails.wordLabel')} hint={w.t('emails.wordTooPlain')} value={value} onChangeText={(v) => { setValue(v); setSaid(null); }} maxLength={E.word.most} autoCorrect={false} testID="emails-word" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button size="sm" label={w.t('emails.wordSave')} needs={[needChange(w, changed), needWords(w, value, { label: w.t('emails.wordLabel'), field: 'emails-word' })]} loading={busy} onPress={() => void keep()} testID="emails-word-save" />
            <Button size="sm" variant="ghost" label={w.t('emails.wordOther')} onPress={() => { setValue(suggestWord()); setSaid(null); }} testID="emails-word-other" />
          </View>
          {said ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="emails-word-said">{said}</Text> : null}
        </View>
      </Padded>
    </Section>
  );
}

function SentToYou({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [items, setItems] = useState<Sent[] | null>(null);
  const [more, setMore] = useState(false);
  const [one, setOne] = useState<One | null>(null);
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState(false);
  const load = useCallback(async (before?: string) => {
    const r = await session.api.get<{ items: Sent[]; more: boolean }>(`/v1/me/emails/sent${before ? `?before=${encodeURIComponent(before)}` : ''}`);
    setProblem(!r.ok);
    if (!r.ok) return;
    setItems((was) => (before ? [...(was ?? []), ...r.data.items] : r.data.items));
    setMore(r.data.more);
  }, [session]);
  useEffect(() => void load(), [load]);
  const read = async (id: string, lang?: string) => {
    if (!lang) setOne(null);
    setOpen(true);
    const r = await session.api.get<One>(`/v1/me/emails/sent/${encodeURIComponent(id)}${lang ? `?lang=${lang}` : ''}`);
    if (r.ok) setOne(r.data);
    else {
      setOpen(false);
      setProblem(true);
    }
  };
  const langs = chooseableLanguages(PREVIEW);
  return (
    <Section title={w.t('emails.sent')} hint={w.t('emails.sentHint')}>
      {problem ? <Padded><View style={{ paddingVertical: space.md }}><Banner icon="offline" tone="warning" message={w.t('common.unreachable')} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="emails-sent-failed" /></View></Padded> : null}
      {items === null ? (problem ? null : <Skeleton shape="list" rows={2} />) : items.length ? items.map((i) => <Row key={i.id} icon="text" title={isolate(i.subject)} detail={w.date(i.at, { dateStyle: 'medium', timeStyle: 'short' })} onPress={() => void read(i.id)} testID={`emails-sent-${i.id}`} />) : <Padded><View style={{ paddingVertical: space.md }}><Text variant="body.secondary" tone="secondary" testID="emails-sent-none">{w.t('emails.sentNone')}</Text></View></Padded>}
      {more && items ? <Padded><View style={{ paddingVertical: space.md, alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('emails.sentMore')} onPress={() => void load(items.at(-1)!.at)} testID="emails-sent-more" /></View></Padded> : null}
      <AppSheet open={open} title={w.t('emails.sent')} onClose={() => setOpen(false)} testID="emails-one">
          {!one ? <Skeleton shape="form" rows={3} /> : (
            <View style={{ gap: space.md, paddingBottom: space.lg }}>
              {one.translated && langs.length > 1 ? <Choice flush layout="menu" label={w.t('emails.readIn')} options={langs.map((l) => ({ value: l.code, label: l.autonym }))} value={one.lang} onChange={(l) => void read(one.id, l)} testID="emails-read-in" /> : null}
              <Text variant="heading.section" accessibilityRole="header" testID="emails-one-subject">{isolate(one.subject)}</Text>
              <Text variant="meta.footnote" tone="secondary">{w.date(one.at, { dateStyle: 'medium', timeStyle: 'short' })}</Text>
              {one.body.map((b, i) => <Text key={i} variant="body.primary">{isolate(b)}</Text>)}
              {one.facts.map(([k, v]) => <View key={k} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }}><Text variant="body.secondary" tone="secondary">{k}</Text><Text variant="body.secondary">{isolate(v)}</Text></View>)}
              {one.button ? <Button label={one.button.label} onPress={() => { setOpen(false); const to = screenForPath(one.button!.path); if (to) nav.open(to.id); }} testID="emails-one-open" /> : null}
            </View>
          )}
      </AppSheet>
    </Section>
  );
}
