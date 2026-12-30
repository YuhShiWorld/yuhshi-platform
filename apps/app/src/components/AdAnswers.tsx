/**
 * Everyone who asked a business from its ads (registers/ads.v1.json talks): the whole conversation, whoever wrote last,
 * and a place to write on. In one sheet for all ads, and on each ad for its own. Never who asked, only their country.
 */
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { ads as R } from '@yuhshi/registers/ads';
import { borderWidth, parts, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Row, Skeleton, Text, TextField, useTheme } from '@yuhshi/ui';
import { adProblem, openAd } from '../ads';
import { useApp } from '../context';
import { needWords } from '../needs';
import type { Navigate } from '../screens/Shell';
import { isolate } from '../text-breaks';
import { AppSheet } from './AppSheet';
import { CouldntLoad, useLoaded } from './CouldntLoad';

export type AdTalkLine = { id: string; business: boolean; words: string; at: string };
export type AdTalkOf = { id: string; adId: string; ad?: string; words: string; lang: string; answer: string | null; country?: string | null; askedAt: string; waits?: boolean; lines?: AdTalkLine[] };
/** Whether the person wrote last. */
export const talkWaits = (t: AdTalkOf): boolean => t.waits ?? (t.lines?.length ? !t.lines.at(-1)!.business : t.answer === null);

/** One conversation: what was said, and a box while they wait; Write on opens it again after that. */
export function TalkCard({ talk, onSent }: { talk: AdTalkOf; onSent: () => void }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const waits = talkWaits(talk);
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    const r = await (talk.answer === null && !talk.lines?.some((l) => l.business) ? session.api.post(`/v1/ads/${talk.adId}/asks/${talk.id}`, { answer: words }) : session.api.post(`/v1/ads/${talk.adId}/asks/${talk.id}/lines`, { words }));
    setBusy(false);
    if (!r.ok) return setProblem(adProblem(w, r));
    setProblem(null);
    setWords('');
    setOpen(false);
    onSent();
  };
  const line = (mine: boolean, text: string, key: string, lang?: string) => (
    <View key={key} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '86%', padding: space.sm, borderRadius: parts.ads.squareRadius, backgroundColor: mine ? colors.background.secondary : colors.background.card, borderWidth: borderWidth.hairline, borderColor: colors.border.subtle }}>
      <Text variant="meta.footnote" tone="secondary">{mine ? w.t('ads.talkYou') : talk.country ? w.t('ads.inbox.from', { country: w.country(talk.country) }) : w.t('ads.inbox.someone')}</Text>
      <Text variant="body.primary" {...({ dir: 'auto', ...(lang ? { lang } : {}) } as object)}>{text}</Text>
    </View>
  );
  return (
    <View style={{ gap: space.sm }} testID={`ad-ask-${talk.id}`}>
      {talk.ad ? <Text variant="body.secondary" tone="secondary">{isolate(talk.ad)}</Text> : null}
      {line(false, talk.words, 'first', talk.lang)}
      {talk.answer ? line(true, talk.answer, 'answer') : null}
      {(talk.lines ?? []).map((l) => line(l.business, l.words, l.id))}
      {waits || open ? (
        <>
          <TextField label={w.t('ads.answer')} value={words} onChangeText={(t) => { setWords(t); setProblem(null); }} multiline maxLength={R.ask.answerMax} error={problem ?? undefined} testID={`ad-answer-${talk.id}`} />
          <View style={{ alignItems: 'flex-start' }}><Button size="sm" label={w.t('ads.answerSend')} needs={[needWords(w, words, { label: w.t('ads.answer'), field: `ad-answer-${talk.id}` })]} loading={busy} onPress={() => void send()} testID={`ad-answer-send-${talk.id}`} /></View>
        </>
      ) : <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="reply" label={w.t('ads.inbox.write')} onPress={() => setOpen(true)} testID={`ad-write-on-${talk.id}`} /></View>}
    </View>
  );
}

function Talks({ talks, onSent }: { talks: readonly AdTalkOf[]; onSent: () => void }) {
  const { colors } = useTheme();
  return <>{talks.map((t, i) => <View key={t.id} style={i ? { paddingTop: space.md, borderTopWidth: borderWidth.hairline, borderTopColor: colors.border.subtle } : null}><TalkCard talk={t} onSent={onSent} /></View>)}</>;
}

/** The conversations of one ad, where it stands. */
export function Asks({ adId }: { adId: string }) {
  const { w, session } = useApp();
  const { data: asks, failed, again } = useLoaded(useCallback(() => session.api.get<{ asks: Array<Omit<AdTalkOf, 'adId'>> }>(`/v1/ads/${adId}/asks`), [session, adId]), (d) => d.asks);
  return (
    <Card testID="ad-asks">
      <View style={{ gap: space.md }}>
        <Text variant="heading.card" accessibilityRole="header">{w.t('ads.asks')}</Text>
        {asks ? <Text variant="body.secondary" tone="secondary">{w.t(asks.length ? 'ads.asksHint' : 'ads.asksNone')}</Text> : failed ? <CouldntLoad onRetry={again} testID="ad-asks-no-load" /> : <Skeleton shape="list" rows={2} />}
        <Talks talks={(asks ?? []).map((k) => ({ ...k, adId }))} onSent={again} />
      </View>
    </Card>
  );
}

/** All of them, those who wait first, and the ads that people sent forms from. */
export function AnswersSheet({ orgId, nav, onClose }: { orgId: string; nav: Navigate; onClose: () => void }) {
  const { w, session } = useApp();
  type Inbox = { talks: AdTalkOf[]; forms: Array<{ adId: string; ad: string; count: number }> };
  const { data, failed, again } = useLoaded(useCallback(() => session.api.get<Inbox>(`/v1/ads/inbox?org=${orgId}`), [session, orgId]), (d) => d);
  const waits = data?.talks.filter(talkWaits) ?? [];
  const done = data?.talks.filter((t) => !talkWaits(t)) ?? [];
  const head = (k: 'ads.inbox.waits' | 'ads.inbox.done' | 'ads.inbox.forms') => <Text variant="heading.card" accessibilityRole="header">{w.t(k)}</Text>;
  return (
    <AppSheet open title={w.t('ads.inbox.title')} onClose={onClose} closesWithKeyboard={false} testID="ads-inbox">
      {!data ? failed ? <CouldntLoad onRetry={again} testID="ads-inbox-no-load" /> : <Skeleton shape="list" rows={3} /> : !data.talks.length && !data.forms.length ? <Banner tone="info" icon="reply" message={w.t('ads.inbox.none')} testID="ads-inbox-none" /> : (
        <View style={{ gap: space.lg }}>
          {waits.length ? <View style={{ gap: space.md }} testID="ads-inbox-waits">{head('ads.inbox.waits')}<Talks talks={waits} onSent={again} /></View> : null}
          {data.forms.length ? <View testID="ads-inbox-forms">{head('ads.inbox.forms')}{data.forms.map((f) => <Row key={f.adId} title={isolate(f.ad)} detail={w.tn('ads.inbox.formsN', f.count, { count: w.number(f.count) })} onPress={() => { onClose(); openAd(nav, orgId, f.adId); }} testID={`ads-inbox-form-${f.adId}`} />)}</View> : null}
          {done.length ? <View style={{ gap: space.md }} testID="ads-inbox-done">{head('ads.inbox.done')}<Talks talks={done} onSent={again} /></View> : null}
        </View>
      )}
    </AppSheet>
  );
}
