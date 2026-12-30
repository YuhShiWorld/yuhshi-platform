/**
 * YuhAds (registers/ads.v1.json; the approved boards): a business's ads. What was spent and what it brought in the last
 * 30 days, the ads as a list (a table where there is room), the money for them, and who sees them, said plainly.
 */
import { useCallback, useEffect, useState } from 'react';
import { PixelRatio, Pressable, useWindowDimensions, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { ads as R, adGoals, adMoneyId, type AdGoal } from '@yuhshi/registers/ads';
import { borderWidth, parts, space, touchTarget } from '@yuhshi/tokens';
import { Banner, Button, Card, Choice, Row, Skeleton, Text, TextField, useSpacing, useTheme } from '@yuhshi/ui';
import { findMatches } from '@yuhshi/registers/find';
import { adProblem, adsOrg, dayWords, openAd, resultsOf, stateKey, usd, type AdsHome, type AdState, type AdView, type Campaign } from '../ads';
import { WhatNeedsYou } from '../components/AdAll';
import { AnswersSheet } from '../components/AdAnswers';
import { PickCards } from '../components/AdParts';
import { HeldBanner, MoreForAds } from '../components/AdRunning';
import { BringCampaign, SecondPart } from '../components/BringAds';
import { orgToShow, type OrgLine } from '../business';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { buy } from '../pay';
import { useOwnMoney } from '../show-hide';
import { isolate } from '../text-breaks';
import { centsOf } from '../money-field';
import type { Navigate } from './Shell';
import { need } from '../needs';

const today = () => new Date().toISOString().slice(0, 10);
type Show = 'all' | AdState;
type Sort = 'campaign' | 'used' | 'cheap' | 'views';
/** From how many ads on there is a box to find one. */
const FIND_FROM = 8;
const sorted = (list: AdView[], by: Sort): AdView[] => {
  // One without results yet has no price for one: it comes last.
  const each = (a: AdView) => { const n = resultsOf(a); return n ? a.results.spentCents / n : Infinity; };
  const of = (a: AdView) => (by === 'used' ? -a.results.spentCents : by === 'views' ? -a.results.views : each(a));
  return by === 'campaign' ? list : [...list].sort((a, b) => { const [x, y] = [of(a), of(b)]; return x === y ? 0 : x - y; });
};

export function Ads({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { width } = useWindowDimensions();
  const [data, setData] = useState<AdsHome | null>(null);
  const [none, setNone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'money' | 'filter' | 'campaign' | 'more' | 'answers' | null>(null);
  const [sort, setSort] = useState<Sort>('campaign');
  const [find, setFind] = useState('');
  const [camp, setCamp] = useState<Campaign | null>(null);
  const [show, setShow] = useState<Show>('all');
  const load = useCallback(async () => {
    let id = adsOrg();
    if (!id) {
      const r = await session.api.get<{ orgs: OrgLine[] }>('/v1/orgs');
      if (!r.ok) return setProblem(adProblem(w, r));
      id = orgToShow(r.data.orgs.filter((o) => o.role !== 'member' || o.ads));
    }
    if (!id) return setNone(true);
    const r = await session.api.get<AdsHome>(`/v1/ads?org=${id}`);
    setProblem(adProblem(w, r));
    if (r.ok) setData(r.data);
  }, [session, w]);
  useEffect(() => {
    void load();
  }, [load]);

  if (none || !data)
    return (
      <Page testID="screen-ads.home">
        <Padded>
          {none ? (
            <Card testID="ads-none">
              <View style={{ gap: space.md }}>
                <Text variant="heading.section" accessibilityRole="header">{w.t('ads.startTitle')}</Text>
                <Text variant="body.primary">{w.t('ads.startBody')}</Text>
                <View style={{ alignItems: 'flex-start' }}><Button label={w.t('biz.make')} onPress={() => nav.open('business.home')} testID="ads-make-business" /></View>
              </View>
            </Card>
          ) : problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="ads-problem" /> : <Skeleton shape="record" />}
        </Padded>
      </Page>
    );

  const looks = data.may === 'look';
  const runs = !looks && data.may !== 'make';
  const t = data.totals;
  const few = w.t('ads.few', { n: w.number(R.few) });
  const list = sorted(findMatches(data.ads.filter((a) => show === 'all' || a.state === show), find, { name: (a) => a.name }), sort);
  const states = [...new Set(data.ads.map((a) => a.state))];
  const roomy = PixelRatio.getFontScale() <= 1.4;
  const table = width >= parts.ads.tableFrom && roomy;
  return (
    <Page testID="screen-ads.home">
      <Padded>
        <View style={{ gap: parts.business.gap, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary" testID="ads-business">{isolate(data.name)}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {runs ? <Button size="sm" icon="add" label={w.t('ads.newCampaign')} onPress={() => { setCamp(null); setSheet('campaign'); }} testID="ads-new-campaign" /> : null}
            {looks ? null : <Button size="sm" variant="secondary" icon="add" label={w.t('ads.create')} onPress={() => openAd(nav, data.orgId, null)} testID="ads-create" />}
            {runs ? <Button size="sm" variant="secondary" icon="wallet" label={w.t('ads.billing')} onPress={() => setSheet('money')} testID="ads-billing" /> : null}
            <Button size="sm" variant="ghost" icon="more" label={w.t('ads.run.more')} onPress={() => setSheet('more')} testID="ads-more" />
          </View>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ads-problem" /> : null}
          <HeldBanner data={data} onChanged={() => void load()} />
          <WhatNeedsYou data={data} nav={nav} onMoney={() => setSheet('money')} onAnswers={() => setSheet('answers')} onCampaign={(id) => { setCamp(data.campaigns?.find((c) => c.id === id) ?? null); setSheet('campaign'); }} />
          <Facts all={[
            [w.t('ads.spent'), usd(w, t.spentCents)],
            [w.t('ads.reached'), t.reached === null ? few : w.number(t.reached)],
            [w.t('ads.clicks'), w.number(t.clicks)],
            [w.t('ads.perResult'), t.costPerResultCents === null ? w.t('ads.nothingYet') : usd(w, t.costPerResultCents)],
          ]} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
            <Text variant="heading.section" accessibilityRole="header">{w.t('ads.campaigns')}</Text>
            {data.ads.length > 1 ? <Button size="sm" variant="ghost" icon="filters" label={[show === 'all' ? null : w.t(`ads.state.${show}` as WordKey), sort === 'campaign' ? null : w.t(`ads.sort.${sort}`)].filter(Boolean).join(' · ') || w.t('ads.filter')} onPress={() => setSheet('filter')} testID="ads-filter" /> : null}
          </View>
          {data.ads.length >= FIND_FROM ? <TextField label={w.t('ads.find')} value={find} onChangeText={setFind} autoCorrect={false} testID="ads-find" /> : null}
          {find.trim() && !list.length ? <Text variant="body.primary" accessibilityLiveRegion="polite" testID="ads-find-none">{w.t('ads.findNone', { query: find.trim() })}</Text> : null}
        </View>
      </Padded>
      {find.trim() && !list.length ? null : !list.length ? looks ? <Padded><Text variant="body.primary">{w.t('ads.run.noAds')}</Text></Padded> : <Section><Row icon="add" title={w.t('ads.noneYet')} detail={w.t('ads.noneYetHint')} onPress={() => { if (!runs) return openAd(nav, data.orgId, null); setCamp(null); setSheet('campaign'); }} testID="ads-empty" /></Section> : (data.campaigns?.length && sort === 'campaign' ? data.campaigns : [null]).map((c) => {
        // Facebook's structure: each campaign with its goal and budget, then its ads.
        const mine = list.filter((a) => (c ? a.campaign?.id === c.id : true));
        if (c && !mine.length && (show !== 'all' || c.bring || find.trim())) return null;
        if (c?.bring) return <BringCampaign key={c.id} c={c} ads={mine} today={today()} nav={nav} orgId={data.orgId} onSettings={() => { setCamp(c); setSheet('campaign'); }} onChanged={() => void load()} />;
        return (
          <View key={c?.id ?? 'all'}>
            {c ? <Padded><View style={{ gap: space.sm, paddingVertical: space.md }} testID={`ads-campaign-${c.id}`}>
              <View style={{ gap: space.xxs }}>
                <Text variant="heading.card" accessibilityRole="header">{isolate(c.name)}</Text>
                <Text variant="meta.footnote" tone="secondary">{[w.t(`ads.goal.${c.goal}` as WordKey), c.dailyCents ? w.t('ads.campaignADay', { price: usd(w, c.dailyCents) }) : w.t('ads.campaignEach'), c.totalCents ? w.t('ads.total.used', { used: usd(w, c.usedCents ?? 0), total: usd(w, c.totalCents) }) : null, c.paused ? w.t('ads.state.paused') : null].filter(Boolean).join(' · ')}</Text>
              </View>
              {looks ? null : <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Button size="sm" variant="secondary" icon="add" label={w.t('ads.addAd')} onPress={() => openAd(nav, data.orgId, null, { id: c.sets[0]!.id, goal: c.goal })} testID={`ads-campaign-add-${c.id}`} />
                {runs ? <Button size="sm" variant="ghost" icon="settings" label={w.t('ads.campaignSettings')} onPress={() => { setCamp(c); setSheet('campaign'); }} testID={`ads-campaign-edit-${c.id}`} /> : null}
              </View>}
            </View></Padded> : null}
            <Section>
              {!mine.length ? looks ? null : <Row icon="add" title={w.t('ads.addAd')} onPress={() => openAd(nav, data.orgId, null, c ? { id: c.sets[0]!.id, goal: c.goal } : null)} testID={`ads-campaign-empty-${c?.id ?? 'all'}`} /> : table ? <Table list={mine} open={(a) => openAd(nav, data.orgId, a.id)} /> : mine.map((a) => (
                <Row key={a.id} title={isolate(a.name)} detail={`${w.t(`ads.format.${a.format}` as WordKey)} · ${w.t(stateKey(a, today()))}${a.learning && !a.paused ? ` · ${w.t('ads.learn.title')}` : ''}${a.tired ? ` · ${w.t('ads.run.tiredShort')}` : ''} · ${w.t('ads.aDay', { price: usd(w, a.dailyCents) })}\n${w.tn('ads.views', a.results.views, { count: w.number(a.results.views) })} · ${w.tn('ads.taps', a.results.clicks, { count: w.number(a.results.clicks) })}`} onPress={() => openAd(nav, data.orgId, a.id)} testID={`ad-row-${a.id}`} />
              ))}
            </Section>
          </View>
        );
      })}
      {runs ? <SecondPart orgId={data.orgId} at={data} nav={nav} /> : null}
      <Padded>
        <Text variant="heading.section" accessibilityRole="header">{w.t('ads.whoSees')}</Text>
        <Card testID="ads-who">
          <View style={{ gap: space.xs }}>
            <Text variant="body.primary">{w.t('ads.whoSeesBody')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('ads.whoNever')}</Text>
          </View>
        </Card>
      </Padded>
      <MoreForAds data={data} open={sheet === 'more'} onClose={() => setSheet(null)} nav={nav} onChanged={() => void load()} />
      {sheet === 'answers' ? <AnswersSheet orgId={data.orgId} nav={nav} onClose={() => { setSheet(null); void load(); }} /> : null}
      <MoneySheet data={data} open={sheet === 'money'} onClose={() => setSheet(null)} onChanged={() => void load()} />
      <CampaignSheet data={data} camp={camp} open={sheet === 'campaign'} onClose={() => setSheet(null)} onDone={(made) => {
        setSheet(null);
        void load();
        if (made) openAd(nav, data.orgId, null, made);
      }} />
      <AppSheet open={sheet === 'filter'} title={w.t('ads.filter')} onClose={() => setSheet(null)} testID="ads-filter-sheet">
        <View style={{ gap: space.lg }}>
        <View style={{ gap: space.sm }}>
        <Text variant="label.control" aria-hidden>{w.t('ads.sort.title')}</Text>
        <Choice<Sort> flush label={w.t('ads.sort.title')} layout="menu" first={['campaign']} value={sort} onChange={(s) => { setSort(s); setSheet(null); }} options={(['campaign', 'used', 'cheap', 'views'] as const).map((s) => ({ value: s, label: w.t(`ads.sort.${s}`) }))} testID="ads-sort" />
        </View>
        {states.length > 1 ? <Choice<Show> flush label={w.t('ads.filter')} layout="list" order={{ fixed: 'steps' }} value={show} onChange={(s) => { setShow(s); setSheet(null); }} options={[{ value: 'all', label: w.t('ads.all') }, ...(['running', 'team', 'checking', 'fix', 'declined', 'draft', 'ended'] as const).filter((s) => states.includes(s)).map((s) => ({ value: s as Show, label: w.t(`ads.state.${s}`) }))]} testID="ads-filter-choice" /> : null}
        </View>
      </AppSheet>
    </Page>
  );
}

/** The four numbers, 2 across on phones and 4 where there is room. */
export function Facts({ all }: { all: ReadonlyArray<readonly [string, string]> }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { edge } = useSpacing();
  const across = PixelRatio.getFontScale() > 1.6 || width - edge * 2 < parts.business.oneBelow ? 1 : width >= parts.business.fourFrom ? 4 : 2;
  const rows = Array.from({ length: Math.ceil(all.length / across) }, (_, i) => all.slice(i * across, (i + 1) * across));
  return (
    <View style={{ gap: parts.business.gap }}>
      {rows.map((r, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: parts.business.gap }}>
          {r.map(([what, n]) => (
            <View key={what} accessible accessibilityLabel={`${what}: ${n}. ${w.t('ads.last30')}`} style={{ flex: 1, minWidth: 0, gap: space.xxs, padding: parts.business.tilePadding, backgroundColor: colors.background.card, borderWidth: parts.card.border, borderColor: colors.border.subtle, borderRadius: parts.card.radius }}>
              <Text variant="body.secondary" tone="secondary">{what}</Text>
              <Text variant="heading.section">{n}</Text>
              <Text variant="meta.footnote" tone="secondary">{w.t('ads.last30')}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

function Table({ list, open }: { list: AdView[]; open: (a: AdView) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { rowInline } = useSpacing();
  const line = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.md, paddingHorizontal: rowInline, paddingVertical: space.sm, minHeight: touchTarget.min };
  const cols = [2, 1.4, 1, 1.3, 1.3];
  return (
    <View>
      <View aria-hidden style={line}>
        {(['name', 'status', 'budget', 'dates', 'results'] as const).map((k, i) => <Text key={k} variant="label.control" tone="secondary" style={{ flex: cols[i], minWidth: 0 }}>{w.t(`ads.col.${k}`)}</Text>)}
      </View>
      {list.map((a) => {
        const cells = [isolate(a.name), `${w.t(stateKey(a, today()))}${a.learning && !a.paused ? ` · ${w.t('ads.learn.title')}` : ''}${a.tired ? ` · ${w.t('ads.run.tiredShort')}` : ''}`, w.t('ads.aDay', { price: usd(w, a.dailyCents) }), a.endsOn ? w.t('ads.fromTo', { from: dayWords(w, a.startsOn), to: dayWords(w, a.endsOn) }) : w.t('ads.from', { day: dayWords(w, a.startsOn) }), `${w.tn('ads.views', a.results.views, { count: w.number(a.results.views) })}, ${w.tn('ads.taps', a.results.clicks, { count: w.number(a.results.clicks) })}`];
        return (
          <Pressable key={a.id} accessibilityRole="link" accessibilityLabel={cells.join('. ')} onPress={() => open(a)} style={({ pressed }) => ({ ...line, borderTopWidth: borderWidth.hairline, borderColor: colors.border.subtle, backgroundColor: pressed ? colors.background.secondary : 'transparent' })} testID={`ad-row-${a.id}`}>
            {cells.map((c, i) => <Text key={i} variant={i ? 'body.secondary' : 'body.primary'} style={{ flex: cols[i], minWidth: 0 }}>{c}</Text>)}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Money is added before it is used, through the one checkout; what isn't used can go back. */
function MoneySheet({ data, open, onClose, onChanged }: { data: AdsHome; open: boolean; onClose: () => void; onChanged: () => void }) {
  const { w, session } = useApp();
  const own = useOwnMoney();
  const M = R.money;
  const [pick, setPick] = useState<string>(String(M.amounts[1]));
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState<{ tone: 'success' | 'warning'; words: string } | null>(null);
  const cents = pick === 'other' ? centsOf(other) : Number(pick);
  const wrong = pick === 'other' && other.trim() && (cents === null || cents < M.addMin || cents > M.addMax) ? w.t('ads.amountRange', { low: usd(w, M.addMin), high: usd(w, M.addMax) }) : null;
  const close = () => {
    setSure(false);
    setNote(null);
    onClose();
  };
  const back = async () => {
    setBusy(true);
    const r = await session.api.post('/v1/ads/money/back', { org: data.orgId });
    setBusy(false);
    setSure(false);
    setNote(r.ok ? { tone: 'success', words: w.t('ads.backGoing') } : { tone: 'warning', words: adProblem(w, r)! });
    onChanged();
  };
  return (
    <AppSheet open={open} title={w.t(sure ? 'ads.back' : 'ads.billing')} onClose={close} testID="ads-money"
      footer={sure ? (
        <View style={{ gap: space.sm }}>
          <Button fullWidth variant="destructive" loading={busy} label={w.t('ads.backYes', { price: usd(w, data.money.backCents) })} onPress={() => void back()} testID="ads-back-yes" />
          <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => setSure(false)} testID="ads-back-no" />
        </View>
      ) : (
        <Button fullWidth label={w.t('ads.addMoney')} needs={[need(!!cents && !wrong, wrong || w.t('need.amount'), other ? 'ads-amount' : undefined)]} onPress={() => {
          close();
          void buy({ kind: 'ads', id: adMoneyId(data.orgId, cents!) }).then(onChanged);
        }} testID="ads-add" />
      )}>
      {sure ? <Text variant="body.primary">{w.t('ads.backSure')}</Text> : (
        <View style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
              <Text variant="body.secondary" tone="secondary">{w.t('ads.left')}</Text>
              <Text variant="heading.screen" {...own.aloud} testID="ads-left">{own.say(usd(w, data.money.leftCents))}</Text>
            </View>
            {own.eye(w.t('ads.left'), 'ads-eye')}
          </View>
          {note ? <Banner tone={note.tone} icon={note.tone === 'success' ? 'check' : 'failed'} message={note.words} testID="ads-money-note" /> : null}
          <Choice flush label={w.t('ads.howMuch')} layout="list" order={{ fixed: 'amounts' }} value={pick} onChange={setPick} options={[...M.amounts.map((c) => ({ value: String(c), label: usd(w, c) })), { value: 'other', label: w.t('ads.otherAmount') }]} testID="ads-amount" />
          {pick === 'other' ? <TextField label={w.t('ads.amountDollars')} value={other} onChangeText={setOther} keyboardType="decimal-pad" maxLength={8} {...(wrong ? { error: wrong } : { hint: w.t('ads.amountRange', { low: usd(w, M.addMin), high: usd(w, M.addMax) }) })} testID="ads-amount-other" /> : null}
          <Text variant="body.secondary" tone="secondary">{w.t('ads.moneyHow')}</Text>
          {data.money.backCents > 0 ? <Row icon="reply" action title={w.t('ads.back')} detail={own.say(usd(w, data.money.backCents))} onPress={() => setSure(true)} testID="ads-back" /> : null}
        </View>
      )}
    </AppSheet>
  );
}

/** A campaign (Facebook's first step): its goal, its name, and a daily budget its ads share, or one for each ad. */
function CampaignSheet({ data, camp, open, onClose, onDone }: { data: AdsHome; camp: Campaign | null; open: boolean; onClose: () => void; onDone: (made: { id: string; goal: AdGoal } | null) => void }) {
  const { w, session } = useApp();
  const [goal, setGoal] = useState<AdGoal | null>(camp?.goal ?? null);
  const [name, setName] = useState(camp?.name ?? '');
  const [daily, setDaily] = useState(camp?.dailyCents ? String(camp.dailyCents / 100) : '');
  const plain = (c: number | null | undefined) => (c ? String(c / 100) : '');
  const [total, setTotal] = useState(plain(camp?.totalCents));
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    setGoal(camp?.goal ?? null);
    setName(camp?.name ?? '');
    setDaily(camp?.dailyCents ? String(camp.dailyCents / 100) : '');
    setTotal(plain(camp?.totalCents));
    setProblem(null);
    setSure(false);
  }, [camp, open]);
  const cents = daily.trim() ? centsOf(daily) : null;
  const go = async () => {
    if (daily.trim() && cents === null) return setProblem({ field: 'dailyCents', message: w.t('market.notAPrice') });
    const most = total.trim() ? centsOf(total) : null;
    if (total.trim() && most === null) return setProblem({ field: 'totalCents', message: w.t('market.notAPrice') });
    setBusy('save');
    const r = camp ? await session.api.put(`/v1/ads/campaigns/${camp.id}`, { name, dailyCents: cents, totalCents: most }) : await session.api.post<{ id: string; set: string }>('/v1/ads/campaigns', { org: data.orgId, goal, name, ...(cents ? { dailyCents: cents } : {}), ...(most ? { totalCents: most } : {}) });
    setBusy(null);
    if (!r.ok) return setProblem({ field: r.field, message: adProblem(w, r)! });
    onDone(camp ? null : { id: (r.data as { set: string }).set, goal: goal! });
  };
  const act = async (body: object | null) => {
    if (!camp) return;
    setBusy(body ? 'pause' : 'delete');
    const r = body ? await session.api.put(`/v1/ads/campaigns/${camp.id}`, body) : await session.api.del(`/v1/ads/${camp.bring ? 'bring' : 'campaigns'}/${camp.id}`);
    setBusy(null);
    if (!r.ok) return setProblem({ message: adProblem(w, r)! });
    onDone(null);
  };
  return (
    <AppSheet open={open} title={w.t(camp ? 'ads.campaignSettings' : 'ads.newCampaign')} onClose={onClose} closesWithKeyboard={false} testID="ads-campaign-sheet"
      footer={sure ? (
        <View style={{ gap: space.sm }}>
          <Button fullWidth variant="destructive" loading={busy === 'delete'} label={w.t('ads.campaignDelete')} onPress={() => void act(null)} testID="ads-campaign-delete-yes" />
          <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => setSure(false)} testID="ads-campaign-delete-no" />
        </View>
      ) : <Button fullWidth label={w.t(camp ? 'ads.campaignSave' : 'ads.campaignMake')} needs={[need(!!camp || !!goal, w.t('need.goal'))]} loading={busy === 'save'} onPress={() => void go()} testID="ads-campaign-save" />}>
      {sure ? <Text variant="body.primary">{w.t(camp?.bring ? 'bring.deleteSure' : 'ads.campaignDeleteSure')}</Text> : (
        <View style={{ gap: space.md }}>
          {camp ? <Text variant="body.secondary" tone="secondary">{w.t(`ads.goal.${camp.goal}` as WordKey)}</Text> : <PickCards<AdGoal> label={w.t('ads.goalTitle')} value={goal} onChange={setGoal} options={adGoals.map((g) => ({ value: g, label: w.t(`ads.goal.${g}` as WordKey), hint: w.t(`ads.goalHint.${g}` as WordKey) }))} testID="ads-campaign-goal" />}
          <TextField label={w.t('ads.campaignName')} value={name} onChangeText={setName} maxLength={R.limits.nameMax} {...(problem?.field === 'name' ? { error: problem.message } : {})} testID="ads-campaign-name" />
          <TextField label={w.t(camp?.bring ? 'bring.shared' : 'ads.campaignBudget')} hint={camp?.bring ? w.t('bring.sharedHint', { low: usd(w, data.leastDaily) }) : w.t('ads.campaignBudgetHint', { low: usd(w, data.leastDaily) })} value={daily} onChangeText={setDaily} keyboardType="decimal-pad" maxLength={8} {...(problem?.field === 'dailyCents' ? { error: problem.message } : {})} testID="ads-campaign-budget" />
          <TextField label={w.t('ads.total.label')} hint={[camp?.totalCents ? w.t('ads.total.used', { used: usd(w, camp.usedCents ?? 0), total: usd(w, camp.totalCents) }) : null, w.t('ads.total.hint')].filter(Boolean).join('. ')} value={total} onChangeText={setTotal} keyboardType="decimal-pad" maxLength={8} {...(problem?.field === 'totalCents' ? { error: problem.message } : {})} testID="ads-campaign-total" />
          {problem && !problem.field ? <Banner tone="warning" icon="failed" message={problem.message} testID="ads-campaign-problem" /> : null}
          {camp ? (
            <View>
              <Row icon={camp.paused ? 'play' : 'pause'} action title={w.t(camp.paused ? 'ads.campaignGoOn' : 'ads.campaignPause')} onPress={() => void act({ paused: !camp.paused })} testID="ads-campaign-pause" />
              <Row icon="delete" danger action title={w.t('ads.campaignDelete')} onPress={() => setSure(true)} testID="ads-campaign-delete" />
            </View>
          ) : null}
        </View>
      )}
    </AppSheet>
  );
}
