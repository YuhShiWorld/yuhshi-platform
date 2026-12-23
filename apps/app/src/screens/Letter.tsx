/**
 * YuhLetter in the app (registers/letter.v1.json; build session M1): turn it on for your own email, confirmed from that
 * email first, choose topics, day and time, or stop, which deletes the address at once.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { letter as L } from '@yuhshi/registers/letter';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Skeleton, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import { breakable, isolate } from '../text-breaks';
import type { Navigate } from './Shell';

interface Mine { email: string | null; state: 'on' | 'waiting' | 'off'; topics: string[]; day: string; hour: number; known: Array<{ id: string; name: string }> }

const TOPIC_WORDS = new Set(['product-news', 'safety', 'culture', 'creators', 'learning', 'company', 'release-notes']);

export function Letter({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [mine, setMine] = useState<Mine | null>(null);
  const [note, setNote] = useState<{ tone: 'success' | 'warning'; words: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const offline = snap.connection === 'offline';
  const load = useCallback(async () => {
    setFailed(false);
    const r = await session.api.get<Mine>('/v1/me/letter');
    if (r.ok) setMine(r.data);
    else if (r.kind === 'signed-out') void session.ended();
    else setFailed(true);
  }, [session]);
  useEffect(() => {
    if (!offline) void load();
  }, [load, offline]);

  const change = (c: Partial<Mine>) => {
    setNote(null);
    setMine((m) => (m ? { ...m, ...c } : m));
  };
  const send = async (on: boolean) => {
    if (!mine) return;
    if (on && !mine.topics.length) return setNote({ tone: 'warning', words: w.t('letter.chooseTopic') });
    setBusy(true);
    const r = await session.api.put<{ state: Mine['state'] }>('/v1/me/letter', on ? { topics: mine.topics, day: mine.day, hour: mine.hour, lang: w.lang, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } : { on: false });
    setBusy(false);
    if (!r.ok) return setNote({ tone: 'warning', words: r.kind === 'offline' ? w.t('common.unreachable') : (r.message ?? w.t('common.somethingWrong')) });
    setMine({ ...mine, state: r.data.state });
    setNote(on ? (r.data.state === 'on' ? { tone: 'success', words: w.t('letter.saved') } : null) : { tone: 'success', words: w.t('letter.stopped') });
  };
  // A long address breaks at its dots and after the @, never inside a word.
  const to = mine?.email ? w.t('letter.to', { email: isolate(breakable(mine.email).replace('@', '@\u200B')) }) : '';
  const time = (h: number) => new Intl.DateTimeFormat(w.lang, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 1, h)));

  return (
    <Page testID="letter">
      <Padded><Text variant="body.primary" tone="secondary">{w.t('letter.intro')}</Text></Padded>
      {offline || failed ? (
        <Padded><Banner icon="offline" tone="warning" message={offline ? w.t('letter.offline') : w.t('common.unreachable')} {...(failed && !offline ? { action: { label: w.t('common.tryAgain'), onPress: () => void load() } } : {})} testID="letter-offline" /></Padded>
      ) : !mine ? (
        <Padded><Skeleton shape="form" rows={4} /></Padded>
      ) : !mine.email ? (
        <Padded><Banner icon="lock" tone="info" message={w.t('letter.noEmail')} action={{ label: w.t('letter.security'), onPress: () => nav.open('settings.security') }} testID="letter-no-email" /></Padded>
      ) : (
        <>
          <Padded>
            <Banner icon={mine.state === 'on' ? 'check' : 'text'} tone={mine.state === 'on' ? 'success' : 'info'} message={mine.state === 'on' ? `${w.t('letter.on')}. ${to}` : mine.state === 'waiting' ? w.t('letter.sent') : to} testID={`letter-${mine.state}`} />
          </Padded>
          <Section title={w.t('letter.topics')} hint={w.t('letter.topicsHint')}>
            {mine.known.map((t) => (
              <Check key={t.id} label={TOPIC_WORDS.has(t.id) ? w.t(`letter.topic.${t.id}` as WordKey) : t.name} checked={mine.topics.includes(t.id)} onChange={(on) => change({ topics: on ? [...mine.topics, t.id] : mine.topics.filter((x) => x !== t.id) })} testID={`letter-topic-${t.id}`} />
            ))}
          </Section>
          <Padded>
            <View style={{ gap: space.xs }}>
              <Text variant="label.control">{w.t('letter.day')}</Text>
              <Choice flush order={{ fixed: 'steps' }} label={w.t('letter.day')} options={L.choices.days.map((d) => ({ value: d, label: w.t(`letter.day.${d}` as WordKey) }))} value={mine.day} onChange={(day) => change({ day })} testID="letter-day" />
            </View>
            <View style={{ gap: space.xs }}>
              <Text variant="label.control">{w.t('letter.time')}</Text>
              <Text variant="meta.footnote" tone="secondary">{w.t('letter.timeHint')}</Text>
              <Choice flush order={{ fixed: 'scale' }} label={`${w.t('letter.time')} (${w.t('letter.timeHint')})`} options={L.choices.hours.map((h) => ({ value: String(h), label: time(h) }))} value={String(mine.hour)} onChange={(h) => change({ hour: Number(h) })} testID="letter-hour" />
            </View>
            {note ? <Banner icon={note.tone === 'success' ? 'check' : 'text'} tone={note.tone} message={note.words} testID="letter-note" /> : null}
            <View style={{ gap: space.sm }}>
              <Button label={w.t(mine.state === 'on' ? 'letter.save' : mine.state === 'waiting' ? 'letter.again' : 'letter.start')} onPress={() => void send(true)} disabled={busy} testID="letter-send" />
              {mine.state === 'off' ? null : <Button variant="secondary" label={w.t('letter.stopIt')} onPress={() => void send(false)} disabled={busy} testID="letter-stop" />}
            </View>
          </Padded>
        </>
      )}
    </Page>
  );
}
