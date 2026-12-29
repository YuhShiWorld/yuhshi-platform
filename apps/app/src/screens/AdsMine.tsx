/**
 * Ads and you (registers/ads.v1.json saved, leads, talks): the ads you saved while they run, the lead forms you sent
 * (each one deleted for you and the business in one tap, and by itself after its days), and your conversations with
 * businesses. Nothing here is ever shown to a business but the words you sent it.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { ads as ADS } from '@yuhshi/registers/ads';
import { menuSort } from '@yuhshi/registers/menu-order';
import { borderWidth, space } from '@yuhshi/tokens';
import { Banner, Button, Card, ChipTabs, NewSpark, Row, Skeleton, Text, useTheme } from '@yuhshi/ui';
import { lessOf, seeLess, type ShownAd } from '../ads';
import { AdTalk } from '../components/AdKinds';
import { AdSlotFor } from '../components/AdSlot';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page } from '../components/Chrome';
import { useApp } from '../context';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';

type Side = 'saved' | 'forms' | 'talks' | 'less';
type Form = { id: string; by: string; headline: string; at: string; answers: Array<{ field: string; question: string | null; answer: string }> };
type Talk = { id: string; words: string; by: string; at: string; fresh: boolean };

export function AdsMine({ nav }: { nav: Navigate }) {
  const { w, session, platform } = useApp();
  const [less, setLess] = useState(() => lessOf(platform));
  const { colors } = useTheme();
  const [side, setSide] = useState<Side>('saved');
  const [saved, setSaved] = useState<ShownAd[] | null>(null);
  const [forms, setForms] = useState<Form[] | null>(null);
  const [talks, setTalks] = useState<Talk[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [talk, setTalk] = useState<string | null>(null);
  const [by, setBy] = useState<string | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const fail = (r: { ok: boolean; kind?: string; message?: string | null }) => setProblem(r.kind === 'offline' ? w.t('ads.offline') : (r.message ?? w.t('common.somethingWrong')));
  const load = useCallback(async () => {
    setProblem(null);
    const [a, b, c] = await Promise.all([session.api.get<{ ads: ShownAd[] }>('/v1/me/saved-ads'), session.api.get<{ forms: Form[] }>('/v1/me/ad-forms'), session.api.get<{ talks: Talk[] }>('/v1/me/ad-talks')]);
    if (a.ok) setSaved(a.data.ads); else fail(a);
    if (b.ok) setForms(b.data.forms); else fail(b);
    if (c.ok) setTalks(c.data.talks); else fail(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);
  useEffect(() => void load(), [load]);
  const drop = async (id: string) => {
    const r = await session.api.del(`/v1/me/ad-forms/${id}`);
    if (!r.ok) return fail(r);
    setForms((f) => (f ?? []).filter((x) => x.id !== id));
    setGone(w.t('ads.formDeleted'));
  };
  const answerOf = (a: Form['answers'][number]) => `${a.question ?? w.t(`ads.field.${a.field}` as WordKey)}: ${a.answer}`;
  return (
    <Page testID="screen-ads.mine">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t('ads.mineHint')}</Text>
          <ChipTabs<Side> label={w.t('ads.mine')} value={side} onChange={(v) => v && setSide(v)} tabs={[{ value: 'saved', label: w.t('ads.mineSaved') }, { value: 'forms', label: w.t('ads.mineForms') }, { value: 'talks', label: w.t('ads.mineTalks') }, ...(less.length || side === 'less' ? [{ value: 'less' as const, label: w.t('ads.mineLess') }] : [])]} testID="ads-mine-tabs" />
          {problem ? <Banner tone="warning" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="ads-mine-problem" /> : null}
          {gone ? <Banner tone="success" icon="check" message={gone} testID="ads-mine-done" /> : null}

          {side === 'saved' ? (saved === null ? problem ? null : <Skeleton shape="record" /> : !saved.length ? <Text variant="body.primary" testID="ads-mine-empty">{w.t('ads.mineSavedNone')}</Text> : (
            <View style={{ gap: space.md }}>{saved.map((a) => <AdSlotFor key={a.id} ad={a} nav={nav} />)}</View>
          )) : null}

          {side === 'forms' ? (forms === null ? problem ? null : <Skeleton shape="list" rows={2} /> : !forms.length ? <Text variant="body.primary" testID="ads-mine-empty">{w.t('ads.mineFormsNone', { days: w.number(ADS.leads.keepDays) })}</Text> : (
            <View style={{ gap: space.md }}>
              <Text variant="meta.footnote" tone="secondary">{w.t('ads.mineFormsHint', { days: w.number(ADS.leads.keepDays) })}</Text>
              {forms.map((f) => (
                <Card key={f.id} testID={`ads-form-${f.id}`}>
                  <View style={{ gap: space.xs }}>
                    <Text variant="body.primary" style={{ fontWeight: '700' }} {...({ dir: 'auto' } as object)}>{f.headline || isolate(f.by)}</Text>
                    <Text variant="meta.footnote" tone="secondary">{`${isolate(f.by)} · ${w.date(f.at, { day: 'numeric', month: 'short' })}`}</Text>
                    {f.answers.map((a) => <Text key={a.field} variant="body.secondary" {...({ dir: 'auto' } as object)}>{answerOf(a)}</Text>)}
                    <View style={{ alignItems: 'flex-start', paddingTop: space.xs }}><Button size="sm" variant="secondary" icon="delete" label={w.t('ads.formDelete')} onPress={() => void drop(f.id)} testID={`ads-form-delete-${f.id}`} /></View>
                  </View>
                </Card>
              ))}
            </View>
          )) : null}

          {side === 'talks' ? (talks === null ? problem ? null : <Skeleton shape="list" rows={2} /> : !talks.length ? <Text variant="body.primary" testID="ads-mine-empty">{w.t('ads.mineTalksNone')}</Text> : (
            <View style={{ borderTopWidth: borderWidth.hairline, borderTopColor: colors.border.subtle }}>
              {talks.map((t) => (
                <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}><Row icon="reply" action title={isolate(t.by)} detail={t.words} onPress={() => setTalk(t.id)} testID={`ads-talk-${t.id}`} /></View>
                  {t.fresh ? <NewSpark label={w.t('ads.talkNew')} /> : null}
                </View>
              ))}
            </View>
          )) : null}
          {side === 'less' ? (!less.length ? <Text variant="body.primary" testID="ads-mine-empty">{w.t('ads.mineLessNone')}</Text> : (
            <View style={{ gap: space.md }}>
              <Text variant="meta.footnote" tone="secondary">{w.t('ads.mineLessHint', { days: w.number(ADS.less.everyDays) })}</Text>
              {menuSort(less.map((s) => ({ s, name: w.t(`ads.subject.${s}` as WordKey) })), (x) => x.name, w.lang).map(({ s, name }) => (
                <View key={s} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                  <Text variant="body.primary" style={{ flexGrow: 1, flexShrink: 1 }}>{name}</Text>
                  <Button size="sm" variant="secondary" label={w.t('ads.mineLessAgain')} accessibilityLabel={`${w.t('ads.mineLessAgain')}: ${name}`} onPress={() => { seeLess(platform, s, false); setLess(lessOf(platform)); }} testID={`ads-less-${s}`} />
                </View>
              ))}
            </View>
          )) : null}
        </View>
      </Padded>
      <AppSheet open={talk !== null} title={by ? w.t('ads.reply', { business: by }) : w.t('ads.mineTalks')} onClose={() => { setTalk(null); void load(); }} closesWithKeyboard={false} testID="ads-talk-sheet">
        {talk ? <AdTalk id={talk} onOpen={setBy} /> : null}
      </AppSheet>
    </Page>
  );
}
