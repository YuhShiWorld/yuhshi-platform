/**
 * A poll, a question or a countdown in an ad, and whose video a creator's ad is (registers/ads.v1.json extra, creators).
 * People answer once, with one tap, and see no numbers: what they chose is only ever a total.
 */
import { useState } from 'react';
import { View, type StyleProp, type TextStyle } from 'react-native';
import type { WordKey, Words } from '@yuhshi/i18n';
import { ads as R, type AdExtra } from '@yuhshi/registers/ads';
import { iconSize, space } from '@yuhshi/tokens';
import { Button, Card, CopyLine, Icon, Text } from '@yuhshi/ui';
import { answeredAd, type AdView, type ShownAd } from '../ads';
import { useApp } from '../context';
import { breakable, isolate } from '../text-breaks';
import { dayHere } from './DayField';
import { useCopyOf } from './CopySecret';
import { PaidLabel } from './PaidLabel';

/** The answers in the reader's words: a poll's own, or Yes, No, Not sure. */
const answersIn = (w: Words, x: AdExtra): string[] => (x.kind === 'poll' ? x.options : x.kind === 'question' ? (R.extra.ready as string[]).map((r) => w.t(`ads.x.${r}` as WordKey)) : []);

/** "Opens in 3 days", "Opens today"; null once the day is over. Whole days on the reader's own clock, never a ticking one. */
export function countdownWords(w: Words, x: { label: string; day: string | null; at?: string | null }, today = dayHere()): string | null {
  const day = x.at ? dayHere(0, new Date(x.at)) : x.day;
  // An event without its day here (the maker's own preview): the word alone.
  if (!day) return w.t(`ads.x.${x.label}` as WordKey);
  const left = Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);
  return left < 0 ? null : left === 0 ? w.t(`ads.x.${x.label}Today` as WordKey) : w.tn(`ads.x.${x.label}In` as Parameters<Words['tn']>[0], left, { count: w.number(left) });
}

export function AdExtraPart({ ad }: { ad: Pick<ShownAd, 'id' | 'show' | 'lang' | 'extra'> }) {
  const { w, session } = useApp();
  const x = ad.extra;
  const [done, setDone] = useState(x && x.kind !== 'countdown' ? x.done === true : false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!x) return null;
  if (x.kind === 'countdown') {
    const says = countdownWords(w, x);
    return says ? (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingVertical: space.xs }} testID="ad-countdown">
        <Icon name="timer" size={iconSize.sm} />
        <Text variant="body.secondary" style={{ flex: 1, minWidth: 0, fontWeight: '700' }}>{says}</Text>
      </View>
    ) : null;
  }
  const answer = async (i: number) => {
    // The maker's own preview answers nothing.
    if (ad.show === 'preview') return;
    setDone(true);
    setProblem(null);
    const r = await session.api.post(`/v1/ads/shows/${ad.show}/answer`, { answer: i });
    if (r.ok) return answeredAd(ad.id);
    setDone(false);
    setProblem(r.kind === 'offline' ? w.t('ads.offline') : (r.message ?? w.t('common.somethingWrong')));
  };
  const own = { dir: 'auto', lang: ad.lang } as object;
  return (
    <View style={{ gap: space.sm, paddingVertical: space.sm }} testID="ad-extra">
      <Text variant="body.primary" style={{ fontWeight: '700' }} {...own}>{x.question}</Text>
      {done ? <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID="ad-answered">{w.t('ads.x.thanks')}</Text> : (
        <View role="group" aria-label={x.question} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {answersIn(w, x).map((a, i) => <Button key={i} size="sm" variant="secondary" label={isolate(a)} onPress={() => void answer(i)} testID={`ad-answer-${i}`} />)}
        </View>
      )}
      {problem ? <Text variant="meta.footnote" accessibilityRole="alert" testID="ad-answer-problem">{problem}</Text> : null}
    </View>
  );
}

/** A code for the business's own shop, with the copy icon (registers/ads.v1.json results.offer). */
export function AdOffer({ code }: { code: string | null | undefined }) {
  const { w } = useApp();
  const of = useCopyOf();
  if (!code) return null;
  return (
    <CopyLine copy={of(w.t('ads.code'), code, 'ad-code-copy')}>
      <Text variant="body.primary" testID="ad-code">{`${w.t('ads.code')}: `}<Text variant="body.primary" style={{ fontWeight: '700' }}>{isolate(code)}</Text></Text>
    </CopyLine>
  );
}

/** "Paid partnership with Adom Foods" and "Video by @ama", on every ad with a creator's video. */
export function AdCreator({ ad, color, style }: { ad: Pick<ShownAd, 'paidLabel' | 'creator'>; /** Over a video: its own ink. */ color?: string; style?: StyleProp<TextStyle> }) {
  const { w } = useApp();
  if (!ad.paidLabel) return null;
  return (
    <View {...(color ? {} : { style: { paddingVertical: space.xs } })} testID="ad-creator">
      <PaidLabel brand={ad.paidLabel} {...(color ? { color } : {})} style={style} />
      {ad.creator ? <Text variant="meta.footnote" {...(color ? { color } : { tone: 'secondary' as const })} style={style}>{w.t('video.untitled', { name: isolate(`@${breakable(ad.creator)}`) })}</Text> : null}
    </View>
  );
}

/** What people answered, as totals, for the business: from few answers on. */
export function AnswerResults({ ad }: { ad: AdView }) {
  const { w } = useApp();
  const x = ad.extra;
  if (!x || x.kind === 'countdown' || (ad.state !== 'running' && ad.state !== 'ended')) return null;
  const all = (ad.answers ?? []).reduce((n, v) => n + v, 0);
  return (
    <Card testID="ad-answers">
      <View style={{ gap: space.xs }}>
        <Text variant="heading.card" accessibilityRole="header">{w.t('ads.x.answers')}</Text>
        <Text variant="body.secondary" {...({ dir: 'auto', lang: ad.lang } as object)}>{x.question}</Text>
        {ad.answers ? answersIn(w, x).map((a, i) => {
          const v = `${w.number(ad.answers![i] ?? 0)} · ${w.number((ad.answers![i] ?? 0) / all, { style: 'percent' })}`;
          return (
            <View key={i} accessible accessibilityLabel={`${a}: ${v}`} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
              <Text variant="body.primary" tone="secondary">{isolate(a)}</Text>
              <Text variant="body.primary" style={{ fontWeight: '700' }}>{v}</Text>
            </View>
          );
        }) : <Text variant="body.primary" testID="ad-answers-few">{w.t('ads.x.few', { n: w.number(R.few) })}</Text>}
      </View>
    </Card>
  );
}
