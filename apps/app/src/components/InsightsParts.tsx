/** YuhInsights' own parts (approved boards, 2026-12-08): the four numbers, orders over time, by country, a survey question's answers, and who a report is shared with. */
import { PersonDoor } from './PersonDoor';
import { useState } from 'react';
import { PixelRatio, Pressable, useWindowDimensions, View } from 'react-native';
import { taskAnswers, insights as R, type Question, type Total } from '@yuhshi/registers/insights';
import { borderWidth, iconSize, parts, space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, Card, Flag, IconButton, Row, Text, threadHue, useSpacing, useTheme } from '@yuhshi/ui';
import { dayWords } from '../ads';
import { orgPersonName } from '../business';
import { useApp } from '../context';
import { fewOr, insightsProblem, type Mate, type Numbers } from '../insights';
import { isolate } from '../text-breaks';
import { AppSheet } from './AppSheet';

const P = parts.insights;
/** Very large text or a very narrow window: words get the whole line, so a long name is never broken. */
const useLittleRoom = () => useWindowDimensions().width < 300 || PixelRatio.getFontScale() > 1.6;

/** The four numbers, 2 across on phones and 4 where there is room, each with the days it is about. */
export function NumberTiles({ numbers: n, under }: { numbers: Numbers; under: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { edge } = useSpacing();
  const across = PixelRatio.getFontScale() > 1.6 || width - edge * 2 < parts.business.oneBelow ? 1 : width >= parts.business.fourFrom ? 4 : 2;
  const all = [[w.t('ins.visitors'), fewOr(w, n.visitors)], [w.t('ins.orders'), w.number(n.orders)], [w.t('ins.repeat'), fewOr(w, n.repeat)], [w.t('ins.countries'), fewOr(w, n.countries)]] as const;
  return (
    <View style={{ gap: parts.business.gap }} testID="ins-numbers">
      {Array.from({ length: 4 / across }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: parts.business.gap }}>
          {all.slice(i * across, (i + 1) * across).map(([what, v]) => (
            <View key={what} accessible accessibilityLabel={`${what}: ${v}. ${under}`} style={{ flex: 1, minWidth: 0, gap: space.xxs, padding: parts.business.tilePadding, backgroundColor: colors.background.card, borderWidth: parts.card.border, borderColor: colors.border.subtle, borderRadius: parts.card.radius }}>
              <Text variant="body.secondary" tone="secondary">{what}</Text>
              <Text variant={/^\P{N}/u.test(v) ? 'heading.card' : 'heading.section'}>{v}</Text>
              <Text variant="meta.footnote" tone="secondary">{under}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** The next round number at or above the highest bar, so the lines beside the chart are whole orders. */
const roundUp = (n: number): number => {
  if (n <= 4) return Math.max(2, n + (n % 2));
  const p = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 4, 5, 10].map((x) => x * p).find((x) => x >= n && x % 2 === 0) ?? 10 * p;
};

/** Orders over time: thin bars from one line; a tap or the mouse says a bar's days and orders, and the same numbers are a table. */
export function OrdersChart({ series }: { series: Numbers['series'] }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [at, setAt] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const [box, setBox] = useState(0);
  const most = Math.max(...series.map((s) => s.orders), 0);
  const top = roundUp(most);
  const days = (s: Numbers['series'][number]) => (s.from === s.to ? dayWords(w, s.from) : w.t('ads.fromTo', { from: dayWords(w, s.from), to: dayWords(w, s.to) }));
  const orders = (n: number) => w.tn('ins.ordersN', n, { count: w.number(n) });
  const one = at === null ? null : series[at];
  const total = series.reduce((n, s) => n + s.orders, 0);
  const best = series.find((s) => s.orders === most);
  const line = (v: number) => (
    <View key={v} style={{ position: 'absolute', start: 0, end: 0, bottom: (v / top) * P.chart, borderTopWidth: borderWidth.hairline, borderColor: v ? colors.border.subtle : colors.border.control }} />
  );
  return (
    <Card testID="ins-chart">
      <View style={{ gap: space.md }}>
        <Text variant="heading.card" accessibilityRole="header">{w.t('ins.overTime')}</Text>
        {!most ? <Text variant="body.secondary" tone="secondary" testID="ins-chart-none">{w.t('ins.noOrders')}</Text> : table ? (
          <View testID="ins-chart-table">
            {series.map((s) => (
              <View key={s.from} accessible accessibilityLabel={`${days(s)}: ${orders(s.orders)}`} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md, paddingVertical: space.xs, borderTopWidth: borderWidth.hairline, borderColor: colors.border.subtle }}>
                <Text variant="body.secondary">{days(s)}</Text>
                <Text variant="body.secondary" style={{ fontWeight: '700' }}>{w.number(s.orders)}</Text>
              </View>
            ))}
          </View>
        ) : (
          <View style={{ gap: space.sm }}>
            <Text variant="body.secondary" tone="secondary" aria-live="polite" testID="ins-chart-said">{one ? `${days(one)} · ${orders(one.orders)}` : w.t('ins.best', { days: days(best!), orders: orders(most) })}</Text>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <View accessible accessibilityRole="image" accessibilityLabel={w.t('ins.chartSaid', { orders: orders(total), from: dayWords(w, series[0]!.from), to: dayWords(w, series.at(-1)!.to), best: `${days(best!)}, ${orders(most)}` })} style={{ flex: 1, minWidth: 0, height: P.chart }} onLayout={(e) => setBox(e.nativeEvent.layout.width)} testID="ins-bars">
                <View aria-hidden style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 }}>{[0, top / 2, top].map(line)}</View>
                <View aria-hidden style={{ flex: 1, flexDirection: 'row' }}>
                  {series.map((s, i) => (
                    // The whole height of the column answers, not only the bar.
                    <Pressable key={s.from} focusable={false} tabIndex={-1} onPress={() => setAt(at === i ? null : i)} onHoverIn={() => setAt(i)} onHoverOut={() => setAt(null)} style={{ flex: 1, height: P.chart, justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: box / series.length > 8 ? P.barGap / 2 : 0.5 }} testID={`ins-bar-${i}`}>
                      <View style={{ width: '100%', maxWidth: P.barMax, height: s.orders ? Math.max(P.barGap, (s.orders / top) * P.chart) : 0, backgroundColor: colors.brand.fill, opacity: at === null || at === i ? 1 : P.back, borderTopStartRadius: P.barRadius, borderTopEndRadius: P.barRadius }} />
                    </Pressable>
                  ))}
                </View>
              </View>
              <View aria-hidden style={{ justifyContent: 'space-between', height: P.chart }}>
                <Text variant="meta.footnote" tone="secondary" maxFontSizeMultiplier={1.4}>{w.number(top)}</Text>
                <Text variant="meta.footnote" tone="secondary" maxFontSizeMultiplier={1.4}>{w.number(0)}</Text>
              </View>
            </View>
            <View aria-hidden style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
              <Text variant="meta.footnote" tone="secondary">{dayWords(w, series[0]!.from)}</Text>
              <Text variant="meta.footnote" tone="secondary">{dayWords(w, series.at(-1)!.to)}</Text>
            </View>
          </View>
        )}
        {most ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" label={w.t(table ? 'ins.asChart' : 'ins.asTable')} onPress={() => setTable(!table)} testID="ins-chart-turn" /></View> : null}
      </View>
    </Card>
  );
}

/** One line of a bar list: its name, how many, and a bar against the largest. */
export function BarLine({ name, value, share, leading, label }: { name: string; value: string; share: number; leading?: React.ReactNode; label: string }) {
  const { colors } = useTheme();
  const big = useLittleRoom();
  return (
    <View accessible accessibilityLabel={label} style={{ gap: space.xs }}>
      <View style={{ flexDirection: big ? 'column' : 'row', alignItems: big ? 'flex-start' : 'center', gap: big ? space.xxs : space.sm }}>
        {leading}
        <Text variant="body.primary" style={big ? {} : { flex: 1, minWidth: 0 }}>{name}</Text>
        <Text variant="body.primary" style={{ fontWeight: '700' }}>{value}</Text>
      </View>
      <View aria-hidden style={{ height: P.track, borderRadius: P.barRadius, backgroundColor: colors.background.secondary, overflow: 'hidden' }}>
        <View style={{ width: `${Math.round(share * 100)}%` as `${number}%`, height: '100%', backgroundColor: colors.brand.fill, borderTopEndRadius: P.barRadius, borderBottomEndRadius: P.barRadius }} />
      </View>
    </View>
  );
}

export function ByCountry({ numbers: n }: { numbers: Numbers }) {
  const { w } = useApp();
  const most = Math.max(...n.byCountry.map((c) => c.orders), n.others, 1);
  const orders = (x: number) => w.tn('ins.ordersN', x, { count: w.number(x) });
  return (
    <Card testID="ins-countries">
      <View style={{ gap: space.md }}>
        <Text variant="heading.card" accessibilityRole="header">{w.t('ins.byCountry')}</Text>
        {!n.orders ? <Text variant="body.secondary" tone="secondary">{w.t('ins.noOrders')}</Text> : null}
        {n.byCountry.map((c) => <BarLine key={c.country} name={w.country(c.country)} value={w.number(c.orders)} share={c.orders / most} leading={<Flag code={c.country} size={iconSize.md} />} label={`${w.country(c.country)}: ${orders(c.orders)}`} />)}
        {n.others ? <BarLine name={w.t(n.byCountry.length ? 'ins.others' : 'ins.allCountries')} value={w.number(n.others)} share={n.others / most} label={`${w.t(n.byCountry.length ? 'ins.others' : 'ins.allCountries')}: ${orders(n.others)}`} /> : null}
        {n.orders ? <Text variant="meta.footnote" tone="secondary">{w.t('ins.fiveHint', { n: w.number(R.few) })}</Text> : null}
      </View>
    </Card>
  );
}

/** Two charts side by side where there is room, one under the other elsewhere. */
export function Charts({ numbers }: { numbers: Numbers }) {
  const [box, setBox] = useState(0);
  const two = box >= P.twoFrom && PixelRatio.getFontScale() <= 1.6;
  const cell = two ? { flex: 1, minWidth: 0 } : {};
  return (
    <View style={{ flexDirection: two ? 'row' : 'column', alignItems: two ? 'flex-start' : 'stretch', gap: parts.business.gap }} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
      <View style={cell}><OrdersChart key={`${numbers.series[0]?.from}-${numbers.series.length}`} series={numbers.series} /></View>
      <View style={cell}><ByCountry numbers={numbers} /></View>
    </View>
  );
}

/** What people answered to one question: a bar for each option, or their words in no order. */
export function Answers({ question: q, total: t, lang, onReport }: { question: Question; total: Total; lang: string; onReport?: ((words: string) => void) | undefined }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [all, setAll] = useState(false);
  const big = useLittleRoom();
  const names = q.kind === 'scale' ? t.counts.map((_, i) => w.number(i + 1)) : q.kind === 'task' ? taskAnswers.map((a) => w.t(`tst.a.${a}`)) : q.options;
  const percent = (n: number) => w.t('ins.percent', { n: w.number(t.answered ? Math.round((n / t.answered) * 100) : 0) });
  const people = (n: number) => w.tn('ins.peopleN', n, { count: w.number(n) });
  const shown = all ? t.words : t.words.slice(0, 5);
  return (
    <Card testID="ins-answers">
      <View style={{ gap: space.md }}>
        <View style={{ gap: space.xxs }}>
          <Text variant="heading.card" accessibilityRole="header" {...({ dir: 'auto', lang } as object)}>{isolate(q.ask)}</Text>
          <Text variant="meta.footnote" tone="secondary">{[w.tn('ins.answeredN', t.answered, { count: w.number(t.answered) }), q.kind === 'several' ? w.t('ins.several') : q.kind === 'scale' && t.answered ? w.t('ins.average', { n: w.number(Math.round((t.counts.reduce((n, c, i) => n + c * (i + 1), 0) / t.answered) * 10) / 10) }) : null].filter(Boolean).join(' · ')}</Text>
        </View>
        {q.kind === 'words' ? (
          <View>
            {shown.map((x, i) => (
              <View key={i} style={{ flexDirection: big ? 'column' : 'row', alignItems: big ? 'flex-end' : 'center', gap: space.sm, paddingVertical: space.xs, borderTopWidth: borderWidth.hairline, borderColor: colors.border.subtle }}>
                <Text variant="body.primary" style={big ? { alignSelf: 'stretch' } : { flex: 1, minWidth: 0 }} {...({ dir: 'auto' } as object)}>{isolate(x)}</Text>
                {onReport ? <IconButton icon="report" accessibilityLabel={`${w.t('ins.notRight')}: ${x}`} onPress={() => onReport(x)} testID={`ins-not-right-${i}`} /> : null}
              </View>
            ))}
            {t.words.length > shown.length ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('ins.allWords', { n: w.number(t.words.length) })} onPress={() => setAll(true)} testID="ins-all-words" /></View> : null}
          </View>
        ) : t.counts.map((n, i) => <BarLine key={i} name={isolate(names[i]!)} value={percent(n)} share={t.answered ? n / t.answered : 0} label={`${names[i]}: ${percent(n)}, ${people(n)}`} />)}
      </View>
    </Card>
  );
}

/** Ticking the people in the team who may open a report or a survey's results. */
export function ShareSheet({ open, id, team, value, onClose, onSaved }: { open: boolean; id: string; team: readonly Mate[]; value: readonly string[]; onClose: () => void; onSaved: (people: string[]) => void }) {
  const { w, session } = useApp();
  const [picked, setPicked] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const on = picked ?? [...value];
  const close = () => {
    setPicked(null);
    setProblem(null);
    onClose();
  };
  return (
    <AppSheet open={open} title={w.t('ins.shareWith')} onClose={close} testID="ins-share-sheet" footer={team.length ? <Button fullWidth label={w.t('ins.shareSave')} loading={busy} onPress={() => {
      setBusy(true);
      void session.api.put<{ sharedWith: string[] }>(`/v1/insights/shares/${id}`, { people: on }).then((r) => {
        setBusy(false);
        if (!r.ok) return setProblem(insightsProblem(w, r));
        onSaved(r.data.sharedWith);
        close();
      });
    }} testID="ins-share-save" /> : null}>
      <View style={{ gap: space.sm }}>
        <Text variant="body.secondary" tone="secondary">{w.t(team.length ? 'ins.shareHint' : 'ins.shareNobody')}</Text>
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ins-share-problem" /> : null}
        {team.map((p) => <Row key={p.userId} leading={<PersonDoor person={p} inside><Avatar name={p.displayName ?? p.username ?? '?'} hue={threadHue(p.userId)} size={40} /></PersonDoor>} title={orgPersonName(w, p)} detail={w.t(`biz.role.${p.role}`)} checked={on.includes(p.userId)} onPress={() => setPicked(on.includes(p.userId) ? on.filter((x) => x !== p.userId) : [...on, p.userId])} testID={`ins-share-${p.userId}`} />)}
      </View>
    </AppSheet>
  );
}
