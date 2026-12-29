/** Writing a brief: what it is, what to post, who for, by when and what it pays, on one page, with the cost worked out as you type. */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { campaign as R, campaignCost, campaignFee, type CampaignPost } from '@yuhshi/registers/campaign';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Choice, Row, Skeleton, Text, TextField } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { dayWords, usd } from '../ads';
import type { ApiResult } from '../api';
import { briefState, campaignOrg, campaignProblem, categoryWords, chosenBrief, keepBrief, postWords, type BrandBrief } from '../campaign';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page } from '../components/Chrome';
import { useApp } from '../context';
import { languageOptions, placeOptions } from '../lists';
import { isolate } from '../text-breaks';
import { Many } from './AdEdit';
import { centsOf, plain } from './MarketSell';
import type { Navigate } from './Shell';
import { needOnline } from '../needs';

const dayKey = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
type Fields = { title: string; brief: string; lang: string; category: string; postKind: CampaignPost; postCount: number; postDays: number; changes: number; places: string; pay: string; applyBy: string; countries: string[]; languages: string[] };
const from = (w: ReturnType<typeof useApp>['w'], b: BrandBrief): Fields => ({ title: b.title, brief: b.brief, lang: b.lang, category: b.category, postKind: b.post.kind, postCount: b.post.count, postDays: b.post.days, changes: b.changes, places: String(b.places), pay: plain(w, b.payCents), applyBy: b.applyBy, countries: b.countries, languages: b.languages });
const upTo = (n: number, first = 1) => Array.from({ length: n - first + 1 }, (_, i) => i + first);

export function CampaignEdit({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const org = campaignOrg();
  const [b, setBrief] = useState<BrandBrief | null>(null);
  const [loading, setLoading] = useState(chosenBrief() !== null);
  const [f, setF] = useState<Fields>({ title: '', brief: '', lang: w.lang, category: R.categories[0]!.id, postKind: 'glints', postCount: 1, postDays: 14, changes: 1, places: '1', pay: plain(w, 5000), applyBy: dayKey(14), countries: [], languages: [w.lang] });
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    const id = chosenBrief();
    if (!id || !org) return setLoading(false);
    void session.api.get<{ brief: BrandBrief }>(`/v1/campaigns/${id}/creators`).then((r) => {
      setLoading(false);
      if (!r.ok) return setProblem({ message: campaignProblem(w, r)! });
      setBrief(r.data.brief);
      setF(from(w, r.data.brief));
    });
    // Once, for the brief that was opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);
  if (loading || !org) return <Page testID="screen-campaign.edit"><Padded>{loading ? <Skeleton shape="record" /> : <Banner tone="info" icon="offline" message={problem?.message ?? w.t('camp.gone')} action={{ label: w.t('camp.yourBriefs'), onPress: () => nav.open('campaign.brand') }} testID="edit-gone" />}</Padded></Page>;
  const set = (x: Partial<Fields>) => {
    setSaved(false);
    setF((o) => ({ ...o, ...x }));
  };
  const err = (k: string) => (problem?.field === k ? { error: problem.message } : {});
  const bad = (k: string) => (problem?.field === k ? <Banner tone="warning" icon="failed" message={problem.message} testID={`edit-problem-${k}`} /> : null);
  const pay = centsOf(f.pay);
  const places = Number(f.places.replace(/[^\d]/g, ''));
  const took = (r: ApiResult<{ brief: BrandBrief }>): BrandBrief | null => {
    if (!r.ok) return setProblem({ field: r.field, message: campaignProblem(w, r)! }), null;
    setProblem(null);
    setBrief(r.data.brief);
    keepBrief(r.data.brief.id);
    return r.data.brief;
  };
  const save = async (): Promise<BrandBrief | null> => {
    if (pay === null) return setProblem({ field: 'payCents', message: w.t('market.notAPrice') }), null;
    const body = { title: f.title, brief: f.brief, lang: f.lang, category: f.category, postKind: f.postKind, postCount: f.postCount, postDays: f.postDays, changes: f.changes, places, payCents: pay, applyBy: f.applyBy, countries: f.countries, languages: f.languages };
    return took(b ? await session.api.put<{ brief: BrandBrief }>(`/v1/campaigns/${b.id}`, body) : await session.api.post<{ brief: BrandBrief }>('/v1/campaigns', { org, ...body }));
  };
  const run = (what: string, go: () => Promise<unknown>) => {
    setBusy(what);
    void go().finally(() => setBusy(null));
  };
  const send = () => run('send', async () => {
    const x = await save();
    if (x) took(await session.api.post<{ brief: BrandBrief }>(`/v1/campaigns/${x.id}/send`, {}));
  });
  const waiting = b?.state === 'team';
  const label = (k: WordKey) => <Text variant="label.control" aria-hidden>{w.t(k)}</Text>;
  const days = Array.from({ length: R.applyDays.max }, (_, i) => dayKey(i + 1));
  const offline = snap.connection === 'offline';
  const known = ['title', 'brief', 'payCents', 'places', 'applyBy'];
  return (
    <Page key={b?.state ?? 'new'} testID="screen-campaign.edit">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          {b ? (
            <Card testID="edit-state">
              <View style={{ gap: space.xs }}>
                <Text variant="heading.card" accessibilityRole="header">{briefState(w, b)}</Text>
                <Text variant="body.primary">{b.state === 'declined' ? w.t(`camp.reason.${b.reason ?? 'unclear'}` as WordKey) : w.t(`camp.stSays.${b.state}`)}</Text>
                {b.note ? <Banner tone="warning" icon="text" message={isolate(b.note)} testID="edit-note" /> : null}
              </View>
            </Card>
          ) : null}
          <TextField label={w.t('camp.e.title')} hint={w.t('camp.e.titleHint')} value={f.title} onChangeText={(title) => set({ title })} maxLength={R.brief.titleMax} counter {...err('title')} testID="edit-title" />
          <TextField label={w.t('camp.e.brief')} hint={w.t('camp.e.briefHint')} value={f.brief} onChangeText={(brief) => set({ brief })} multiline counter maxLength={R.brief.wordsMax} {...err('brief')} testID="edit-brief" />
          <View style={{ gap: space.sm }}>
            {label('camp.e.lang')}
            <Choice flush label={w.t('camp.e.lang')} layout="menu" value={f.lang} onChange={(lang) => set({ lang })} first={[w.lang]} options={languageOptions(w.lang)} search={{ label: w.t('camp.e.lang'), empty: (query) => w.t('country.noResults', { query }) }} testID="edit-lang" />
          </View>
          <View style={{ gap: space.sm }}>
            {label('camp.about')}
            <Choice flush label={w.t('camp.about')} layout="menu" value={f.category} onChange={(category) => set({ category })} options={R.categories.map((c) => ({ value: c.id, label: categoryWords(w, c.id) }))} testID="edit-category" />
          </View>
          <View style={{ gap: space.sm }}>
            {label('camp.f.post')}
            <Choice<CampaignPost> flush label={w.t('camp.f.post')} value={f.postKind} onChange={(postKind) => set({ postKind })} options={(R.post.kinds as CampaignPost[]).map((k) => ({ value: k, label: w.t(`camp.kind.${k}`) }))} testID="edit-kind" />
          </View>
          <View style={{ gap: space.sm }}>
            {label('camp.e.howMany')}
            <Choice flush label={w.t('camp.e.howMany')} layout="menu" order={{ fixed: 'amounts' }} value={String(f.postCount)} onChange={(v) => set({ postCount: Number(v) })} options={upTo(R.post.maxEach).map((n) => ({ value: String(n), label: postWords(w, { kind: f.postKind, count: n }) }))} testID="edit-count" />
          </View>
          <View style={{ gap: space.sm }}>
            {label('camp.f.days')}
            <Choice flush label={w.t('camp.f.days')} layout="menu" order={{ fixed: 'amounts' }} value={String(f.postDays)} onChange={(v) => set({ postDays: Number(v) })} options={R.post.days.map((n) => ({ value: String(n), label: w.tn('camp.days', n, { count: w.number(n) }) }))} testID="edit-days" />
          </View>
          <View style={{ gap: space.sm }}>
            {label('camp.f.changes')}
            <Choice flush label={w.t('camp.f.changes')} layout="menu" order={{ fixed: 'amounts' }} value={String(f.changes)} onChange={(v) => set({ changes: Number(v) })} options={upTo(R.changesMax, 0).map((n) => ({ value: String(n), label: w.tn('camp.rounds', n, { count: w.number(n) }) }))} testID="edit-changes" />
            <Text variant="meta.footnote" tone="secondary">{w.t('camp.e.changesHint')}</Text>
          </View>
          <Many label={w.t('camp.f.countries')} all={w.t('camp.everyCountry')} value={f.countries} onChange={(countries) => set({ countries })} options={placeOptions(w, w.lang)} search={w.t('country.search')} testID="edit-countries" />
          <Many label={w.t('camp.f.languages')} all={w.t('camp.anyLanguage')} value={f.languages} onChange={(languages) => set({ languages })} options={languageOptions(w.lang).map((o) => ({ value: o.value, label: o.label }))} search={w.t('camp.f.languages')} testID="edit-languages" />
          <TextField label={w.t('camp.e.places')} hint={w.t('camp.e.placesHint', { n: w.number(R.places.max) })} value={f.places} onChangeText={(places2) => set({ places: places2 })} keyboardType="number-pad" maxLength={2} {...err('places')} testID="edit-places" />
          <TextField label={w.t('camp.e.pay')} hint={w.t('camp.e.payHint')} value={f.pay} onChangeText={(p) => set({ pay: p })} keyboardType="decimal-pad" maxLength={8} {...err('payCents')} testID="edit-pay" />
          <View style={{ gap: space.sm }}>
            {label('camp.f.applyBy')}
            <Choice flush label={w.t('camp.f.applyBy')} layout="menu" order={{ fixed: 'dates' }} value={f.applyBy} onChange={(applyBy) => set({ applyBy })} options={[...(days.includes(f.applyBy) ? [] : [{ value: f.applyBy, label: dayWords(w, f.applyBy) }]), ...days.map((d) => ({ value: d, label: dayWords(w, d) }))]} testID="edit-by" />
            {bad('applyBy')}
          </View>
          {pay !== null && pay >= R.pay.minCents && places >= 1 ? (
            <Card testID="edit-cost">
              <View style={{ gap: space.xs }}>
                {([[w.t('camp.cost.pay'), usd(w, pay)], [w.t('camp.cost.fee'), usd(w, campaignFee(pay))], [w.t('camp.cost.each'), usd(w, campaignCost(pay))], ...(places > 1 ? [[w.tn('camp.cost.all', places, { count: w.number(places) }), usd(w, campaignCost(pay) * places)] as const] : [])] as ReadonlyArray<readonly [string, string]>).map(([k, v]) => (
                  <View key={k} accessible accessibilityLabel={`${k}: ${v}`} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
                    <Text variant="body.primary" tone="secondary">{k}</Text>
                    <Text variant="body.primary" style={{ fontWeight: '700' }}>{v}</Text>
                  </View>
                ))}
                <Text variant="meta.footnote" tone="secondary">{w.t('camp.cost.when')}</Text>
              </View>
            </Card>
          ) : null}
          {problem && !known.includes(problem.field ?? '') ? <Banner tone="warning" icon="failed" message={problem.message} testID="edit-problem" /> : saved ? <Banner tone="success" icon="check" message={w.t('camp.saved')} testID="edit-saved" /> : null}
          <View style={{ gap: space.sm }}>
            {waiting ? null : <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="send" label={w.t('camp.sendBrief')} loading={busy === 'send'} onPress={send} testID="edit-send" />}
            <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth variant="secondary" label={w.t(waiting ? 'camp.saveAgain' : 'camp.saveDraft')} loading={busy === 'save'} onPress={() => run('save', async () => setSaved((await save()) !== null))} testID="edit-save" />
            <Text variant="meta.footnote" tone="secondary">{w.t('camp.e.never')}</Text>
          </View>
          {b && b.state !== 'open' ? <Row icon="delete" danger action title={w.t('camp.deleteBrief')} onPress={() => setSure(true)} testID="edit-delete" /> : null}
        </View>
      </Padded>
      <AppSheet open={sure} title={w.t('camp.deleteBrief')} onClose={() => setSure(false)} testID="edit-delete-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('camp.deleteSure')}</Text>
          <Button fullWidth variant="destructive" label={w.t('camp.deleteBrief')} loading={busy === 'delete'} onPress={() => run('delete', async () => {
            const r = await session.api.del(`/v1/campaigns/${b!.id}`);
            setSure(false);
            if (r.ok) nav.back();
            else setProblem({ message: campaignProblem(w, r)! });
          })} testID="edit-delete-yes" />
          <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setSure(false)} testID="edit-delete-no" />
        </View>
      </AppSheet>
    </Page>
  );
}
