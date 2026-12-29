/** One kept report, a survey's results, and YuhInsights Trends (registers/insights.v1.json). */
import { needWords } from '../needs';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { countriesAlphabetical } from '@yuhshi/geo';
import type { WordKey } from '@yuhshi/i18n';
import { insights as R, type TrendKind } from '@yuhshi/registers/insights';
import { iconSize, parts, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Choice, Icon, Row, Skeleton, Text, TextField, useTheme, type IconName } from '@yuhshi/ui';
import { dayWords } from '../ads';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { Answers, Charts, NumberTiles, ShareSheet } from '../components/InsightsParts';
import { useMediaHeaders } from '../components/MarketItemSheet';
import { useApp } from '../context';
import { chosenReport, chosenSurvey, insightsOrg, insightsProblem, openInsights, underWords, type InsightsHome, type Mate, type Report, type SurveyResults, type Trends } from '../insights';
import { useLocalPrice } from '../local-price';
import { buy } from '../pay';
import { saveFile } from '../save/save-file';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';

/** The team of a business, for sharing. */
function useTeam(orgId: string | null | undefined, on: boolean): Mate[] {
  const { session } = useApp();
  const [team, setTeam] = useState<Mate[]>([]);
  useEffect(() => {
    if (orgId && on) void session.api.get<InsightsHome>(`/v1/insights?org=${orgId}`).then((r) => r.ok && setTeam(r.data.team));
  }, [on, orgId, session]);
  return team;
}
const Waits = ({ id, problem, again, nav }: { id: string; problem: string | null; again: (() => void) | null; nav: Navigate }) => {
  const { w } = useApp();
  return <Page testID={id}><Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={again ? { label: w.t('common.tryAgain'), onPress: again } : { label: 'YuhInsights', onPress: () => openInsights(nav, null) }} testID="ins-problem" /> : <Skeleton shape="record" />}</Padded></Page>;
};

export function InsightsReport({ nav }: { nav: Navigate }) {
  const { w, session, platform } = useApp();
  const headers = useMediaHeaders();
  const id = chosenReport();
  const [r, setReport] = useState<Report | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'share' | 'name' | 'delete' | null>(null);
  const [name, setName] = useState('');
  const team = useTeam(r?.orgId, r?.mine === true);
  const load = useCallback(async () => {
    if (!id) return setProblem(w.t('ins.gone'));
    const x = await session.api.get<{ report: Report }>(`/v1/insights/reports/${id}`);
    setProblem(insightsProblem(w, x));
    if (x.ok) setReport(x.data.report);
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  if (!r) return <Waits id="screen-insights.report" problem={problem} again={id ? () => void load() : null} nav={nav} />;
  const change = async (what: string, body: object) => {
    setBusy(what);
    const x = await session.api.put<{ report: Report }>(`/v1/insights/reports/${r.id}`, body);
    setBusy(null);
    setProblem(insightsProblem(w, x));
    if (x.ok) setReport(x.data.report);
    return x.ok;
  };
  return (
    <Page testID="screen-insights.report">
      <Padded>
        <View style={{ gap: parts.business.gap, paddingTop: space.sm }}>
          <View style={{ gap: space.xxs }}>
            <Text variant="heading.section" accessibilityRole="header" testID="report-name">{isolate(r.name)}</Text>
            <Text variant="body.secondary" tone="secondary" testID="report-under">{[isolate(r.business), w.t('ads.fromTo', { from: dayWords(w, r.from), to: dayWords(w, r.to) }), w.t('ins.updated', { day: dayWords(w, r.at.slice(0, 10)) })].join(' · ')}</Text>
          </View>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ins-problem" /> : null}
          <NumberTiles numbers={r.numbers} under={underWords(w, r)} />
          <Charts numbers={r.numbers} />
        </View>
      </Padded>
      <Section>
        <Row action icon="download" title={w.t('ins.download')} detail={w.t('ins.downloadHint')} onPress={() => void saveFile({ url: `${platform.apiBase}/v1/insights/reports/${r.id}/file`, name: 'yuhinsights-report.csv', ...(headers ? { headers } : {}) }).then((x) => x === 'failed' && setProblem(w.t('work.downloadFailed')))} testID="report-download" />
        {r.mine ? (
          <>
            <Row action icon="edit" title={w.t('ins.rename')} onPress={() => { setName(r.name); setSheet('name'); }} testID="report-rename" />
            <Row action icon="friends" title={w.t('ins.shareWith')} detail={r.sharedWith?.length ? w.tn('ins.sharedPeople', r.sharedWith.length, { count: w.number(r.sharedWith.length) }) : w.t('ins.nobodyYet')} onPress={() => setSheet('share')} testID="report-share" />
            <Row action icon="reset" title={w.t('ins.renew')} detail={w.t(r.days ? 'ins.renewHint' : 'ins.renewSame')} onPress={() => void change('renew', { renew: true })} testID="report-renew" />
            <Row action danger icon="delete" title={w.t('ins.deleteReport')} onPress={() => setSheet('delete')} testID="report-delete" />
          </>
        ) : null}
      </Section>
      <ShareSheet open={sheet === 'share'} id={r.id} team={team} value={r.sharedWith ?? []} onClose={() => setSheet(null)} onSaved={(sharedWith) => setReport({ ...r, sharedWith })} />
      <AppSheet open={sheet === 'name'} title={w.t('ins.rename')} onClose={() => setSheet(null)} testID="report-name-sheet" footer={<Button fullWidth label={w.t('biz.save')} needs={[needWords(w, name, { label: w.t('ins.reportName'), field: 'report-name-field' })]} loading={busy === 'name'} onPress={() => void change('name', { name }).then((ok) => ok && setSheet(null))} testID="report-name-save" />}>
        <TextField label={w.t('ins.reportName')} value={name} onChangeText={setName} maxLength={R.reports.nameMax} {...(problem ? { error: problem } : {})} testID="report-name-field" />
      </AppSheet>
      <AppSheet open={sheet === 'delete'} title={w.t('ins.deleteReport')} onClose={() => setSheet(null)} testID="report-delete-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('ins.deleteSure')}</Text>
          <Button fullWidth variant="destructive" label={w.t('ins.deleteReport')} loading={busy === 'delete'} onPress={() => {
            setBusy('delete');
            void session.api.del(`/v1/insights/reports/${r.id}`).then((x) => {
              setBusy(null);
              setSheet(null);
              if (x.ok) nav.back();
              else setProblem(insightsProblem(w, x));
            });
          }} testID="report-delete-yes" />
          <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setSheet(null)} testID="report-delete-no" />
        </View>
      </AppSheet>
    </Page>
  );
}

const EVERYONE = 'all';
export function InsightsResults({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const id = chosenSurvey();
  const [data, setData] = useState<SurveyResults | null>(null);
  const [country, setCountry] = useState(EVERYONE);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'share' | 'close' | null>(null);
  const [report, setReporting] = useState<{ question: number; words: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const team = useTeam(data?.survey.orgId, data?.survey.manage === true);
  const load = useCallback(async () => {
    if (!id) return setProblem(w.t('ins.gone'));
    const x = await session.api.get<SurveyResults>(`/v1/insights/surveys/${id}${country === EVERYONE ? '' : `?country=${country}`}`);
    setProblem(insightsProblem(w, x));
    if (x.ok) setData(x.data);
  }, [country, id, session, w]);
  useEffect(() => void load(), [load]);
  if (!data) return <Waits id="screen-insights.results" problem={problem} again={id ? () => void load() : null} nav={nav} />;
  const { survey: s, results: r } = data;
  const act = async (path: string, body: object, done: string | null) => {
    setBusy(true);
    const x = await session.api.post(`/v1/surveys/${s.id}/${path}`, body);
    setBusy(false);
    setSheet(null);
    setReporting(null);
    setNote(x.ok ? done : null);
    await load();
    if (!x.ok) setProblem(insightsProblem(w, x));
  };
  return (
    <Page testID="screen-insights.results">
      <Padded>
        <View style={{ gap: parts.business.gap, paddingTop: space.sm }}>
          <View style={{ gap: space.xxs }}>
            <Text variant="heading.section" accessibilityRole="header" {...({ dir: 'auto', lang: s.lang } as object)}>{isolate(s.title)}</Text>
            <Text variant="body.primary" testID="results-state">{[s.state === 'open' ? null : w.t(`ins.state.${s.state}` as WordKey), w.t('ins.answeredOf', { n: w.number(r.answered), of: w.number(s.people) }), s.state === 'open' && s.closesAt ? w.t('ins.closes', { day: dayWords(w, s.closesAt.slice(0, 10)) }) : null].filter(Boolean).join(' · ')}</Text>
          </View>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ins-problem" /> : note ? <Banner tone="success" icon="check" message={note} testID="results-note" /> : null}
          {r.countries.length ? (
            <View style={{ gap: space.sm }}>
              <Text variant="label.control" aria-hidden>{w.t('ins.whose')}</Text>
              <Choice flush label={w.t('ins.whose')} layout="menu" value={country} onChange={setCountry} first={[EVERYONE]} options={[{ value: EVERYONE, label: w.t('ins.everyone') }, ...r.countries.map((c) => ({ value: c.country, label: w.country(c.country) }))]} testID="results-country" />
            </View>
          ) : null}
          {!r.totals ? <Card testID="results-few"><Text variant="body.primary">{w.t(s.state === 'open' ? 'ins.fewYet' : 'ins.fewEnd', { n: w.number(R.few) })}</Text></Card> : s.questions.map((q, i) => <Answers key={`${country}-${i}`} question={q} total={r.totals![i]!} lang={s.lang} onReport={s.manage ? (words) => setReporting({ question: i, words }) : undefined} />)}
          {r.totals ? <Text variant="meta.footnote" tone="secondary">{w.t(s.state === 'open' ? (s.kind === 'test' ? 'tst.inFives' : 'ins.inFives') : 'ins.noNames', { n: w.number(R.results.steps) })}</Text> : null}
        </View>
      </Padded>
      {s.manage ? (
        <Section>
          <Row action icon="friends" title={w.t('ins.shareWith')} detail={s.sharedWith?.length ? w.tn('ins.sharedPeople', s.sharedWith.length, { count: w.number(s.sharedWith.length) }) : w.t('ins.nobodyYet')} onPress={() => setSheet('share')} testID="results-share" />
          {s.state === 'open' ? <Row action icon="close" title={w.t(s.kind === 'test' ? 'tst.close' : 'ins.closeSurvey')} onPress={() => setSheet('close')} testID="results-close" /> : null}
        </Section>
      ) : null}
      <ShareSheet open={sheet === 'share'} id={s.id} team={team.filter((p) => p.role === 'member')} value={s.sharedWith ?? []} onClose={() => setSheet(null)} onSaved={(sharedWith) => setData({ ...data, survey: { ...s, sharedWith } })} />
      <AppSheet open={sheet === 'close'} title={w.t(s.kind === 'test' ? 'tst.close' : 'ins.closeSurvey')} onClose={() => setSheet(null)} testID="results-close-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t(s.kind === 'test' ? 'tst.closeSure' : 'ins.closeSure')}</Text>
          <Button fullWidth variant="destructive" label={w.t(s.kind === 'test' ? 'tst.close' : 'ins.closeSurvey')} loading={busy} onPress={() => void act('close', {}, null)} testID="results-close-yes" />
          <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setSheet(null)} testID="results-close-no" />
        </View>
      </AppSheet>
      <AppSheet open={report !== null} title={w.t('ins.notRight')} onClose={() => setReporting(null)} testID="results-report-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{isolate(report?.words ?? '')}</Text>
          <Text variant="body.secondary" tone="secondary">{w.t('ins.notRightHint', { n: w.number(R.taking.looksDays) })}</Text>
          <Button fullWidth label={w.t('ins.askLook')} loading={busy} onPress={() => void act('look', report!, w.t('ins.looking'))} testID="results-report-yes" />
        </View>
      </AppSheet>
    </Page>
  );
}

const LEVEL: Record<string, IconName> = { new: 'add', fast: 'rising', growing: 'rising', steady: 'forward', slowing: 'expand' };
export function InsightsTrends({ nav }: { nav: Navigate }) {
  const { w, session, country: home } = useApp();
  const { colors } = useTheme();
  const price = useLocalPrice();
  const id = insightsOrg();
  const [t, setTrends] = useState<Trends | null>(null);
  const [country, setCountry] = useState(EVERYONE);
  const [problem, setProblem] = useState<string | null>(null);
  const [cost, setCost] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!id) return setProblem(w.t('ins.gone'));
    const x = await session.api.get<Trends>(`/v1/insights/trends?org=${id}${country === EVERYONE ? '' : `&country=${country}`}`);
    setProblem(insightsProblem(w, x));
    if (!x.ok) return;
    setTrends(x.data);
    if (!x.data.open && x.data.owner) {
      const p = await session.api.get<{ amountMinor: number; usdMinor?: number; currency: string }>(`/v1/pay/price?kind=trends&id=${id}`);
      if (p.ok) setCost(price(p.data.usdMinor ?? p.data.amountMinor));
    }
  }, [country, id, price, session, w]);
  useEffect(() => void load(), [load]);
  if (!t) return <Waits id="screen-insights.trends" problem={problem} again={id ? () => void load() : null} nav={nav} />;
  const name = (k: TrendKind, n: string) => (k === 'topics' ? isolate(n) : w.t((k === 'market' ? `market.cat.${n}` : `events.topic.${n}`) as WordKey));
  return (
    <Page testID="screen-insights.trends">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <Text variant="body.primary">{w.t('ins.trendsWhat', { n: w.number(R.trends.days) })}</Text>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ins-problem" /> : null}
          {!t.open ? (
            <Card testID="trends-closed">
              <View style={{ gap: space.md }}>
                <Text variant="heading.card" accessibilityRole="header">{cost ? w.t('ins.trendsPrice', { price: cost }) : w.t('ins.trendsNot')}</Text>
                <Text variant="body.secondary" tone="secondary">{w.t(t.owner ? 'ins.trendsBuy' : 'ins.trendsAsk')}</Text>
                {t.owner ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    <Button size="sm" label={w.t('ins.trendsStart')} onPress={() => void buy({ kind: 'trends', id: t.orgId }).then(() => load())} testID="trends-buy" />
                    <Button size="sm" variant="secondary" label={w.t('ins.trendsPlan')} onPress={() => nav.open('business.team')} testID="trends-plan" />
                  </View>
                ) : null}
              </View>
            </Card>
          ) : (
            <View style={{ gap: space.sm }}>
              <Text variant="label.control" aria-hidden>{w.t('ins.where')}</Text>
              <Choice flush label={w.t('ins.where')} layout="menu" value={country} onChange={setCountry} first={[EVERYONE, ...(home ? [home] : [])]} options={[{ value: EVERYONE, label: w.t('ins.everywhere') }, ...countriesAlphabetical(w.lang).map((c) => ({ value: c.code as string, label: w.country(c.code) }))]} search={{ label: w.t('country.search'), empty: (query) => w.t('country.noResults', { query }) }} testID="trends-country" />
            </View>
          )}
        </View>
      </Padded>
      {t.open ? (R.trends.kinds as TrendKind[]).map((k) => (
        <Section key={k} title={w.t(`ins.trend.${k}`)}>
          {t.kinds[k].length ? t.kinds[k].map((x, i) => <Row key={x.name} title={`${w.number(i + 1)}. ${name(k, x.name)}`} detail={w.t(`ins.level.${x.level}` as WordKey)} trailing={<View aria-hidden><Icon name={LEVEL[x.level]!} size={iconSize.sm} color={x.level === 'slowing' ? colors.text.secondary : colors.brand.text} /></View>} testID={`trend-${k}-${i}`} />) : <Row icon="timer" title={w.t('ins.trendNone')} detail={w.t('ins.trendNoneHint', { n: w.number(R.few) })} testID={`trend-${k}-none`} />}
        </Section>
      )) : null}
      {t.open ? <Padded><Text variant="meta.footnote" tone="secondary" testID="trends-until">{[t.day ? w.t('ins.updated', { day: dayWords(w, t.day) }) : null, t.included ? w.t('ins.trendsIncluded') : w.t('ins.trendsUntil', { day: dayWords(w, t.until!.slice(0, 10)) })].filter(Boolean).join(' · ')}</Text></Padded> : null}
    </Page>
  );
}
