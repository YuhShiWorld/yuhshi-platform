/**
 * YuhAds (registers/ads.v1.json; the approved boards): a business's ads. What was spent and what it brought in the last
 * 30 days, the ads as a list (a table where there is room), the money for them, and who sees them, said plainly.
 */
import { useCallback, useEffect, useState } from 'react';
import { PixelRatio, Pressable, useWindowDimensions, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { ads as R, adMoneyId } from '@yuhshi/registers/ads';
import { borderWidth, parts, space, touchTarget } from '@yuhshi/tokens';
import { Banner, Button, Card, Choice, Row, Skeleton, Text, TextField, useSpacing, useTheme } from '@yuhshi/ui';
import { adProblem, adsOrg, dayWords, openAd, stateKey, usd, type AdsHome, type AdState, type AdView } from '../ads';
import { orgToShow, type OrgLine } from '../business';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { buy } from '../pay';
import { isolate } from '../text-breaks';
import { centsOf } from './MarketSell';
import type { Navigate } from './Shell';

const today = () => new Date().toISOString().slice(0, 10);
type Show = 'all' | AdState;

export function Ads({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { width } = useWindowDimensions();
  const [data, setData] = useState<AdsHome | null>(null);
  const [none, setNone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'money' | 'filter' | null>(null);
  const [show, setShow] = useState<Show>('all');
  const load = useCallback(async () => {
    let id = adsOrg();
    if (!id) {
      const r = await session.api.get<{ orgs: OrgLine[] }>('/v1/orgs');
      if (!r.ok) return setProblem(adProblem(w, r));
      id = orgToShow(r.data.orgs.filter((o) => o.role !== 'member'));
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

  const t = data.totals;
  const few = w.t('ads.few', { n: w.number(R.few) });
  const list = data.ads.filter((a) => show === 'all' || a.state === show);
  const states = [...new Set(data.ads.map((a) => a.state))];
  const roomy = PixelRatio.getFontScale() <= 1.4;
  const table = width >= parts.ads.tableFrom && roomy;
  return (
    <Page testID="screen-ads.home">
      <Padded>
        <View style={{ gap: parts.business.gap, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary" testID="ads-business">{isolate(data.name)}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button size="sm" icon="add" label={w.t('ads.create')} onPress={() => openAd(nav, data.orgId, null)} testID="ads-create" />
            <Button size="sm" variant="secondary" icon="wallet" label={w.t('ads.billing')} onPress={() => setSheet('money')} testID="ads-billing" />
          </View>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ads-problem" /> : null}
          {data.ads.some((a) => a.state === 'running') && !data.money.leftCents ? <Banner tone="info" icon="wallet" message={w.t('ads.noMoney')} action={{ label: w.t('ads.addMoney'), onPress: () => setSheet('money') }} testID="ads-no-money" /> : null}
          <Facts all={[
            [w.t('ads.spent'), usd(w, t.spentCents)],
            [w.t('ads.reached'), t.reached === null ? few : w.number(t.reached)],
            [w.t('ads.clicks'), w.number(t.clicks)],
            [w.t('ads.perResult'), t.costPerResultCents === null ? w.t('ads.nothingYet') : usd(w, t.costPerResultCents)],
          ]} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
            <Text variant="heading.section" accessibilityRole="header">{w.t('ads.campaigns')}</Text>
            {states.length > 1 ? <Button size="sm" variant="ghost" icon="filters" label={show === 'all' ? w.t('ads.filter') : w.t(`ads.state.${show}` as WordKey)} onPress={() => setSheet('filter')} testID="ads-filter" /> : null}
          </View>
        </View>
      </Padded>
      <Section>
        {!list.length ? <Row icon="add" title={w.t('ads.noneYet')} detail={w.t('ads.noneYetHint')} onPress={() => openAd(nav, data.orgId, null)} testID="ads-empty" /> : table ? <Table list={list} open={(a) => openAd(nav, data.orgId, a.id)} /> : list.map((a) => (
          <Row key={a.id} title={isolate(a.name)} detail={`${w.t(stateKey(a, today()))} · ${w.t('ads.aDay', { price: usd(w, a.dailyCents) })}\n${w.tn('ads.views', a.results.views, { count: w.number(a.results.views) })} · ${w.tn('ads.taps', a.results.clicks, { count: w.number(a.results.clicks) })}`} onPress={() => openAd(nav, data.orgId, a.id)} testID={`ad-row-${a.id}`} />
        ))}
      </Section>
      <Padded>
        <Card testID="ads-who">
          <View style={{ gap: space.xs }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('ads.whoSees')}</Text>
            <Text variant="body.primary">{w.t('ads.whoSeesBody')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('ads.whoNever')}</Text>
          </View>
        </Card>
      </Padded>
      <MoneySheet data={data} open={sheet === 'money'} onClose={() => setSheet(null)} onChanged={() => void load()} />
      <AppSheet open={sheet === 'filter'} title={w.t('ads.filter')} onClose={() => setSheet(null)} testID="ads-filter-sheet">
        <Choice<Show> flush label={w.t('ads.filter')} layout="list" order={{ fixed: 'steps' }} value={show} onChange={(s) => { setShow(s); setSheet(null); }} options={[{ value: 'all', label: w.t('ads.all') }, ...(['running', 'team', 'checking', 'fix', 'declined', 'draft', 'ended'] as const).filter((s) => states.includes(s)).map((s) => ({ value: s as Show, label: w.t(`ads.state.${s}`) }))]} testID="ads-filter-choice" />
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
        const cells = [isolate(a.name), w.t(stateKey(a, today())), w.t('ads.aDay', { price: usd(w, a.dailyCents) }), a.endsOn ? w.t('ads.fromTo', { from: dayWords(w, a.startsOn), to: dayWords(w, a.endsOn) }) : w.t('ads.from', { day: dayWords(w, a.startsOn) }), `${w.tn('ads.views', a.results.views, { count: w.number(a.results.views) })}, ${w.tn('ads.taps', a.results.clicks, { count: w.number(a.results.clicks) })}`];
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
        <Button fullWidth label={w.t('ads.addMoney')} disabled={!cents || !!wrong} onPress={() => {
          close();
          void buy({ kind: 'ads', id: adMoneyId(data.orgId, cents!) }).then(onChanged);
        }} testID="ads-add" />
      )}>
      {sure ? <Text variant="body.primary">{w.t('ads.backSure')}</Text> : (
        <View style={{ gap: space.md }}>
          <View style={{ gap: space.xxs }}>
            <Text variant="body.secondary" tone="secondary">{w.t('ads.left')}</Text>
            <Text variant="heading.screen" testID="ads-left">{usd(w, data.money.leftCents)}</Text>
          </View>
          {note ? <Banner tone={note.tone} icon={note.tone === 'success' ? 'check' : 'failed'} message={note.words} testID="ads-money-note" /> : null}
          <Choice flush label={w.t('ads.howMuch')} layout="list" order={{ fixed: 'amounts' }} value={pick} onChange={setPick} options={[...M.amounts.map((c) => ({ value: String(c), label: usd(w, c) })), { value: 'other', label: w.t('ads.otherAmount') }]} testID="ads-amount" />
          {pick === 'other' ? <TextField label={w.t('ads.amountDollars')} value={other} onChangeText={setOther} keyboardType="decimal-pad" maxLength={8} {...(wrong ? { error: wrong } : { hint: w.t('ads.amountRange', { low: usd(w, M.addMin), high: usd(w, M.addMax) }) })} testID="ads-amount-other" /> : null}
          <Text variant="body.secondary" tone="secondary">{w.t('ads.moneyHow')}</Text>
          {data.money.backCents > 0 ? <Row icon="reply" action title={w.t('ads.back')} detail={usd(w, data.money.backCents)} onPress={() => setSure(true)} testID="ads-back" /> : null}
        </View>
      )}
    </AppSheet>
  );
}
