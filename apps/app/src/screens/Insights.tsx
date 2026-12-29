/**
 * YuhInsights (registers/insights.v1.json; the approved boards): what a business sells and to where, over the last 7, 30
 * or 90 days or chosen ones, and its reports and surveys. Only the owner sees sales; others see what was shared with them.
 */
import { needWords } from '../needs';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PixelRatio, Pressable, useWindowDimensions, View } from 'react-native';
import { ecosystemNames } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { insights as R } from '@yuhshi/registers/insights';
import { borderWidth, parts, space, touchTarget } from '@yuhshi/tokens';
import { Banner, Button, Card, ChipTabs, Choice, Row, Skeleton, Text, TextField, useSpacing, useTheme } from '@yuhshi/ui';
import { dayWords } from '../ads';
import { chooseOrg, orgPersonName, orgToShow, type OrgLine } from '../business';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { Charts, NumberTiles, ShareSheet } from '../components/InsightsParts';
import { useApp } from '../context';
import { editSurvey, editTest, insightsOrg, insightsProblem, keepPeriod, keptPeriod, openListed, openReport, openTrends, periodQuery, periodWords, underWords, type InsightsHome, type Listed, type Period, type Report } from '../insights';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';

export function Insights({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [data, setData] = useState<InsightsHome | null>(null);
  const [none, setNone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>(keptPeriod());
  const [sheet, setSheet] = useState<'days' | 'save' | null>(null);
  const [sharing, setSharing] = useState<Listed | null>(null);
  const asked = useRef(0);
  const load = useCallback(async () => {
    const n = ++asked.current;
    let id = insightsOrg();
    if (!id) {
      const r = await session.api.get<{ orgs: OrgLine[] }>('/v1/orgs');
      if (n !== asked.current) return;
      if (!r.ok) return setProblem(insightsProblem(w, r));
      id = orgToShow(r.data.orgs);
    }
    if (!id) return setNone(true);
    chooseOrg(id);
    const r = await session.api.get<InsightsHome>(`/v1/insights?org=${id}&${periodQuery(period)}`);
    if (n !== asked.current) return;
    setProblem(insightsProblem(w, r));
    if (r.ok) setData(r.data);
  }, [period, session, w]);
  useEffect(() => void load(), [load]);
  const choose = (p: Period) => {
    keepPeriod(p);
    setPeriod(p);
    setSheet(null);
  };

  if (none || !data)
    return (
      <Page testID="screen-insights.home">
        <Padded>
          {none ? (
            <Card testID="ins-none">
              <View style={{ gap: space.md }}>
                <Text variant="heading.section" accessibilityRole="header">{w.t('ins.startTitle')}</Text>
                <Text variant="body.primary">{w.t('ins.startBody')}</Text>
                <View style={{ alignItems: 'flex-start' }}><Button label={w.t('biz.make')} onPress={() => nav.open('business.home')} testID="ins-make-business" /></View>
              </View>
            </Card>
          ) : problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="ins-problem" /> : <Skeleton shape="record" />}
        </Padded>
      </Page>
    );
  const own = data.role === 'owner';
  const manage = data.role !== 'member';
  const chosen = 'days' in period ? String(period.days) : 'custom';
  const under = underWords(w, data);
  return (
    <Page testID="screen-insights.home">
      <Padded>
        <View style={{ gap: parts.business.gap, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary" testID="ins-business">{isolate(data.name)}</Text>
          {own ? <ChipTabs label={w.t('ins.days')} wrap value={chosen} onChange={(v) => (v === null || v === 'custom' ? setSheet('days') : choose({ days: Number(v) }))} tabs={[...R.ranges.map((n, i) => ({ value: String(n), label: w.tn(i ? 'ins.daysN' : 'ins.lastDays', n, { count: w.number(n) }) })), { value: 'custom', label: chosen === 'custom' ? periodWords(w, data) : w.t('ins.custom') }]} testID="ins-days" /> : null}
          {problem ? <Banner tone="warning" icon="failed" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="ins-problem" /> : null}
          {data.numbers ? (
            <>
              <NumberTiles numbers={data.numbers} under={under} />
              <Charts numbers={data.numbers} />
              <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="rail-save" label={w.t('ins.keepReport')} onPress={() => setSheet('save')} testID="ins-keep" /></View>
            </>
          ) : (
            <Card testID="ins-not-owner"><Text variant="body.primary">{w.t(manage ? 'ins.adminSees' : 'ins.memberSees')}</Text></Card>
          )}
        </View>
      </Padded>
      <ReportList data={data} open={(x) => openListed(nav, data.orgId, x)} share={setSharing} />
      {manage ? (
        <Section>
          <Row icon="add" title={w.t('ins.newSurvey')} detail={w.t('ins.newSurveyHint')} onPress={() => editSurvey(nav, data.orgId, null)} testID="ins-new-survey" />
          <Row icon="add" title={w.t('tst.make')} detail={w.t('tst.makeHint')} onPress={() => editTest(nav, data.orgId, null)} testID="ins-new-test" />
          <Row icon="rising" title={ecosystemNames.insights.trends} detail={w.t(data.trends?.included ? 'ins.trendsIncluded' : 'ins.trendsHint')} onPress={() => openTrends(nav, data.orgId)} testID="ins-trends" />
        </Section>
      ) : null}
      <Padded>
        <Text variant="heading.section" accessibilityRole="header">{w.t('ins.howTitle')}</Text>
        <Card testID="ins-how">
          <View style={{ gap: space.xs }}>
            <Text variant="body.primary">{w.t('ins.howBody', { n: w.number(R.few) })}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('ins.howNever')}</Text>
          </View>
        </Card>
      </Padded>
      <DaysSheet key={`${data.from}-${data.to}-${String(sheet === 'days')}`} open={sheet === 'days'} data={data} onClose={() => setSheet(null)} onChoose={choose} />
      <KeepSheet open={sheet === 'save'} data={data} period={period} onClose={() => setSheet(null)} onKept={(id) => {
        setSheet(null);
        openReport(nav, id);
      }} />
      <ShareSheet open={sharing !== null} id={sharing?.id ?? ''} team={data.team.filter((p) => sharing?.kind === 'report' || p.role === 'member')} value={sharing?.sharedWith ?? []} onClose={() => setSharing(null)} onSaved={() => void load()} />
    </Page>
  );
}

/** Reports and surveys: a table where there is room, rows elsewhere. */
function ReportList({ data, open, share }: { data: InsightsHome; open: (x: Listed) => void; share: (x: Listed) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { rowInline } = useSpacing();
  const { width } = useWindowDimensions();
  const table = width >= parts.insights.tableFrom && PixelRatio.getFontScale() <= 1.4;
  const who = (x: Listed) => (x.sharedWith === null ? w.t('ins.withYou') : x.sharedWith.length ? x.sharedWith.slice(0, 2).map((u) => orgPersonName(w, data.team.find((p) => p.userId === u))).join(', ') + (x.sharedWith.length > 2 ? ` ${w.t('ins.andMore', { n: w.number(x.sharedWith.length - 2) })}` : '') : w.t('ins.nobodyYet'));
  const name = (x: Listed) => isolate(x.name || w.t('ins.untitled'));
  const kind = (x: Listed) => (x.kind === 'report' ? w.t('ins.aReport') : `${w.t(x.kind === 'test' ? 'tst.one' : 'ins.aSurvey')}, ${w.t(`ins.state.${x.state}` as WordKey)}`);
  const line = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.md, paddingHorizontal: rowInline, paddingVertical: space.sm, minHeight: touchTarget.min };
  const cols = [2, 1, 1.4];
  return (
    <Section title={w.t('ins.reports')}>
      {!data.list.length ? <Row icon="text" title={w.t('ins.noneYet')} detail={w.t(data.role === 'owner' ? 'ins.noneYetHint' : 'ins.noneShared')} testID="ins-empty" /> : table ? (
        <View testID="ins-table">
          <View aria-hidden style={line}>{(['report', 'updated', 'shared'] as const).map((k, i) => <Text key={k} variant="label.control" tone="secondary" style={{ flex: cols[i], minWidth: 0 }}>{w.t(`ins.col.${k}`)}</Text>)}</View>
          {data.list.map((x) => (
            <View key={x.id} style={{ ...line, borderTopWidth: borderWidth.hairline, borderColor: colors.border.subtle }}>
              <Pressable accessibilityRole="link" accessibilityLabel={`${x.name || w.t('ins.untitled')}. ${kind(x)}. ${dayWords(w, x.at.slice(0, 10))}`} onPress={() => open(x)} style={({ pressed }) => ({ flex: cols[0]! + cols[1]!, minWidth: 0, minHeight: touchTarget.min, flexDirection: 'row', alignItems: 'center', gap: space.md, opacity: pressed ? 0.6 : 1 })} testID={`ins-row-${x.id}`}>
                <View style={{ flex: cols[0], minWidth: 0 }}>
                  <Text variant="body.primary">{name(x)}</Text>
                  <Text variant="meta.footnote" tone="secondary">{kind(x)}</Text>
                </View>
                <Text variant="body.secondary" style={{ flex: cols[1], minWidth: 0 }}>{dayWords(w, x.at.slice(0, 10))}</Text>
              </Pressable>
              <View style={{ flex: cols[2], minWidth: 0, alignItems: 'flex-start' }}>
                {x.sharedWith === null || (x.kind !== 'report' && x.state !== 'open' && x.state !== 'closed') ? <Text variant="body.secondary" tone="secondary">{x.sharedWith === null ? who(x) : ''}</Text> : (
                  <Pressable accessibilityRole="button" accessibilityLabel={`${w.t('ins.shareWith')}: ${x.name || w.t('ins.untitled')}. ${who(x)}`} onPress={() => share(x)} style={({ pressed }) => ({ alignSelf: 'stretch', minHeight: touchTarget.min, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })} testID={`ins-shared-${x.id}`}>
                    <Text variant="body.secondary" tone="link">{who(x)}</Text>
                  </Pressable>
                )}
              </View>
            </View>
          ))}
        </View>
      ) : data.list.map((x) => <Row key={x.id} title={name(x)} detail={`${kind(x)} · ${dayWords(w, x.at.slice(0, 10))}${x.sharedWith === null || !x.sharedWith.length ? '' : `\n${w.t('ins.sharedWithN', { who: who(x) })}`}`} onPress={() => open(x)} testID={`ins-row-${x.id}`} />)}
    </Section>
  );
}

function DaysSheet({ open, data, onClose, onChoose }: { open: boolean; data: InsightsHome; onClose: () => void; onChoose: (p: Period) => void }) {
  const { w } = useApp();
  const [from, setFrom] = useState(data.from);
  const [to, setTo] = useState(data.to);
  const days: string[] = [];
  for (let d = Date.parse(data.today); d >= Date.parse(data.first); d -= 86_400_000) days.push(new Date(d).toISOString().slice(0, 10));
  const menu = (all: string[]) => all.map((d) => ({ value: d, label: w.date(`${d}T12:00:00.000Z`, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) }));
  const search = { label: w.t('ins.findDay'), empty: (query: string) => w.t('country.noResults', { query }) };
  return (
    <AppSheet open={open} title={w.t('ins.custom')} onClose={onClose} testID="ins-days-sheet" footer={<Button fullWidth label={w.t('ins.showDays')} onPress={() => onChoose({ from, to })} testID="ins-days-show" />}>
      <View style={{ gap: space.lg }}>
        {([['ins.from', from, (d: string) => { setFrom(d); if (d > to) setTo(d); }, days], ['ins.to', to, setTo, days.filter((d) => d >= from)]] as const).map(([k, v, set, all]) => (
          <View key={k} style={{ gap: space.sm }}>
            <Text variant="label.control" aria-hidden>{w.t(k)}</Text>
            <Choice flush label={w.t(k)} layout="menu" order={{ fixed: 'dates' }} value={v} onChange={set} options={menu([...all])} search={search} testID={k === 'ins.from' ? 'ins-from' : 'ins-to'} />
          </View>
        ))}
        <Text variant="body.secondary" tone="secondary">{w.t('ins.daysHint', { n: w.number(R.backDays) })}</Text>
      </View>
    </AppSheet>
  );
}

function KeepSheet({ open, data, period, onClose, onKept }: { open: boolean; data: InsightsHome; period: Period; onClose: () => void; onKept: (id: string) => void }) {
  const { w, session } = useApp();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <AppSheet open={open} title={w.t('ins.keepReport')} onClose={onClose} testID="ins-keep-sheet" footer={<Button fullWidth label={w.t('ins.keep')} loading={busy} needs={[needWords(w, name, { label: w.t('ins.reportName'), field: 'ins-keep-name' })]} onPress={() => {
      setBusy(true);
      void session.api.post<{ report: Report }>('/v1/insights/reports', { org: data.orgId, name, ...period }).then((r) => {
        setBusy(false);
        if (!r.ok) return setProblem(insightsProblem(w, r));
        setName('');
        onKept(r.data.report.id);
      });
    }} testID="ins-keep-yes" />}>
      <View style={{ gap: space.md }}>
        <TextField label={w.t('ins.reportName')} hint={w.t('ins.reportNameHint', { days: periodWords(w, data) })} value={name} onChangeText={(v) => { setProblem(null); setName(v); }} maxLength={R.reports.nameMax} {...(problem ? { error: problem } : {})} testID="ins-keep-name" />
        <Text variant="body.secondary" tone="secondary">{w.t('ins.keepHint')}</Text>
      </View>
    </AppSheet>
  );
}
