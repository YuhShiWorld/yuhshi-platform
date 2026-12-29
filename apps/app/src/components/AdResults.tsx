/**
 * What an ad brought (registers/ads.v1.json results): one line on how good it is, and one line, More results, that opens a
 * short list; each opens its own small sheet. Totals only, never who.
 */
import { useCallback, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { WordKey, Words } from '@yuhshi/i18n';
import { menuSort } from '@yuhshi/registers/menu-order';
import { ads as R, byKinds, type AdChange, type AdFormat, type AdReport, type ByKind, type ByRow, type QualityFix, type QualityWord, type ReportFacts } from '@yuhshi/registers/ads';
import { borderWidth, space } from '@yuhshi/tokens';
import { Banner, Button, Choice, FoldField, IconButton, Row, Skeleton, Text, TextField, useSpacing, useTheme } from '@yuhshi/ui';
import { adProblem, dayWords, usd, type AdView } from '../ads';
import { useApp } from '../context';
import { languageLabel } from '../lists';
import { need, needOnline, needWords } from '../needs';
import { isolate } from '../text-breaks';
import { hourWords, topicWords } from './AdWhere';
import { AppSheet } from './AppSheet';
import { CopyLink } from './CopySecret';
import { CouldntLoad, useLoaded } from './CouldntLoad';

const T = R.results;
type By = AdReport['by'];
type Kept = { id: string; report: AdReport; link: { url: string; until: string } | null };
type HelpNow = { out: string[]; until: string; word: 'yes' | 'no' | 'unsure' | 'stopped' | null; by: number | null };
type Help = { can: boolean; now: HelpNow | null };
type Offer = { code: string; count: number | null; on: string | null };
export type AdNote = { id: string; format: string; about: string; words: string; at: string };
type Changed = { views: number | null; clicks: number | null; spent: number | null; from: { kind: ByKind; key: string } | null; early: boolean; whats: Array<{ day: string; what: AdChange }> };
type Data = { range: { from: string | null; to: string }; facts: ReportFacts; by: By; best: Partial<Record<ByKind, string>>; quality: { word: QualityWord; fix: QualityFix[] }; changed: Changed | null; help: Help; offer: Offer | null; notes: AdNote[]; reports: Kept[] };

/** The start of a longer note, ended at a word. */
const short = (t: string) => ([...t].length > 60 ? `${[...t].slice(0, 60).join('').replace(/[\s.,;]*\S*$/, '')}…` : t);
const percent = (w: Words, n: number) => w.number(n, { style: 'percent', maximumFractionDigits: 0 });
/** A place, country, language, topic, device or part of the day, as people read it. */
export function rowName(w: Words, format: AdFormat, kind: ByKind, key: string): string {
  if (kind === 'place') return key === 'saved' ? w.t('ads.mineSaved') : w.t(`ads.place.${key}` as WordKey);
  if (kind === 'country') return w.country(key);
  if (kind === 'language') return languageLabel(key, w.lang);
  if (kind === 'device') return w.t(`ads.device.${key}` as WordKey);
  if (kind === 'hour') return w.t('ads.see.hours', { from: hourWords(w, Number(key)), to: hourWords(w, Number(key) + T.by.hourBlock) });
  return topicWords(w, format, key);
}

/** Two columns: what, and how much; the value goes under its name where there is little room. */
export function Lines({ rows, testID }: { rows: ReadonlyArray<{ key: string; name: string; value: string; mark?: string | null }>; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID}>
      {rows.map((r, i) => (
        <View key={r.key} accessible accessibilityLabel={[`${r.name}: ${r.value}`, r.mark].filter(Boolean).join('. ')} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md, rowGap: space.xxs, paddingVertical: space.sm, borderTopWidth: i ? borderWidth.hairline : 0, borderTopColor: colors.border.subtle }} testID={`${testID}-${r.key}`}>
          <View style={{ flexShrink: 1 }}>
            <Text variant="body.primary">{r.name}</Text>
            {r.mark ? <Text variant="meta.footnote" tone="secondary" style={{ fontWeight: '700' }}>{r.mark}</Text> : null}
          </View>
          <Text variant="body.primary" style={{ fontWeight: '700' }}>{r.value}</Text>
        </View>
      ))}
    </View>
  );
}
const counted = (w: Words, r: { views: number; clicks: number }) => `${w.tn('ads.views', r.views, { count: w.number(r.views) })} · ${w.tn('ads.taps', r.clicks, { count: w.number(r.clicks) })}`;
const fewWords = (w: Words, n: number | null) => (n === null ? w.t('ads.few', { n: w.number(R.few) }) : w.number(n));
/** The totals of a report, one to a line. */
function factRows(w: Words, f: ReportFacts) {
  const line = (key: string, name: WordKey, value: string | null) => (value === null ? [] : [{ key, name: w.t(name), value }]);
  const plain = (n: number | null) => (n === null ? null : w.number(n));
  return [
    ...line('views', 'ads.viewsWord', w.number(f.views)), ...line('clicks', 'ads.clicks', w.number(f.clicks)), ...line('watched', 'ads.r.watched', plain(f.watched)),
    ...line('done', 'ads.finished', plain(f.done)), ...line('leads', 'ads.r.leads', plain(f.leads)), ...line('messages', 'ads.r.messages', plain(f.messages)), ...line('installs', 'ads.r.installs', plain(f.installs)),
    ...(f.has.includes('places') ? line('places', 'ads.r.places', fewWords(w, f.places)) : []), ...(f.has.includes('sales') ? line('sales', 'ads.r.sales', fewWords(w, f.sales)) : []),
    ...(f.returned === 0 ? [] : line('returned', 'ads.see.returned', fewWords(w, f.returned))),
    ...(f.offer ? line('offer', 'ads.see.offer', w.number(f.offer.count)) : []), ...line('spent', 'ads.spent', usd(w, f.spentCents)),
  ];
}
const byLines = (w: Words, format: AdFormat, kind: ByKind, b: { rows: ByRow[]; others: { views: number; clicks: number } | null }, best: string | null | undefined) => [
  ...b.rows.map((r) => ({ key: r.key, name: isolate(rowName(w, format, kind, r.key)), value: counted(w, r), mark: r.key === best ? w.t('ads.see.bestMark') : null })),
  ...(b.others ? [{ key: 'others', name: w.t('ads.see.others'), value: counted(w, b.others) }] : []),
];
const videoLines = (w: Words, v: number[]) => v.map((n, i) => ({ key: String(i), name: w.t(`ads.see.v.${i}` as WordKey), value: `${w.number(n)} · ${percent(w, v[0] ? n / v[0] : 0)}` }));

type Which = 'best' | 'video' | 'changed' | 'help' | 'offer' | 'notes' | 'reports';
export function AdResults({ ad }: { ad: AdView }) {
  const { w, session } = useApp();
  const { edge } = useSpacing();
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState<Which | null>(null);
  const { data, failed, again, set } = useLoaded(useCallback(() => session.api.get<Data>(`/v1/ads/${ad.id}/results`), [session, ad.id]), (d) => d);
  if (failed) return <CouldntLoad onRetry={again} testID="ad-see-no-load" />;
  if (!data) return <Skeleton shape="list" rows={1} />;
  const q = data.quality;
  const mine = ad.may !== 'look' && ad.may !== 'make';
  const top = (['country', 'hour', 'device'] as const).flatMap((k) => (data.best[k] ? [rowName(w, ad.format, k, data.best[k]!)] : []));
  const h = data.help;
  const last = data.notes[0]?.words;
  const rows: Array<{ id: Which; title: string; detail: string }> = [
    { id: 'best', title: w.t('ads.see.best'), detail: top.length ? top.map(isolate).join(', ') : w.t('ads.see.bestHint') },
    ...(data.facts.video ? [{ id: 'video' as const, title: w.t('ads.see.video'), detail: w.t('ads.see.videoFinished', { share: percent(w, data.facts.video[4]! / data.facts.video[0]!) }) }] : []),
    { id: 'changed', title: w.t('ads.see.changed'), detail: w.t('ads.see.changedHint') },
    ...(h.can || h.now ? [{ id: 'help' as const, title: w.t('ads.see.help'), detail: w.t(`ads.see.help.short.${h.now ? (h.now.word ?? 'on') : 'none'}` as WordKey) }] : []),
    ...(data.offer ? [{ id: 'offer' as const, title: w.t('ads.see.offer'), detail: data.offer.count === null ? w.t('ads.see.offer.none') : w.number(data.offer.count) }] : []),
    ...(mine || last ? [{ id: 'notes' as const, title: w.t('ads.see.notes'), detail: last ? isolate(short(last)) : w.t('ads.see.nothing') }] : []),
    ...(mine || data.reports.length ? [{ id: 'reports' as const, title: w.t('ads.see.reports'), detail: data.reports.length ? w.number(data.reports.length) : w.t('ads.see.nothing') }] : []),
  ];
  const close = () => setSheet(null);
  const change = (x: Partial<Data>) => set((d) => d && { ...d, ...x });
  return (
    <View style={{ gap: space.md }} testID="ad-see">
      <View style={{ gap: space.xxs }} testID="ad-quality">
        <Text variant="body.primary" style={{ fontWeight: '700' }}>{w.t(`ads.see.quality.${q.word}` as WordKey, { n: w.number(T.quality.minViews) })}</Text>
        {q.fix.map((x) => <Text key={x} variant="body.secondary">{w.t(`ads.see.fix.${x}` as WordKey)}</Text>)}
      </View>
      <FoldField label={w.t('ads.see.more')} text={w.t('ads.see.moreHint')} open={open} onPress={() => setOpen(!open)} testID="ad-see-more" />
      {open ? <View style={{ marginHorizontal: -edge }}>{menuSort(rows, (r) => r.title, w.lang).map((r) => <Row key={r.id} title={r.title} detail={r.detail} onPress={() => setSheet(r.id)} testID={`ad-see-${r.id}`} />)}</View> : null}
      {sheet === 'best' || sheet === 'video' || sheet === 'changed' ? <PeriodSheet ad={ad} what={sheet} all={data} onClose={close} /> : null}
      {sheet === 'help' ? <HelpSheet ad={ad} help={h} mine={mine} onChange={(help) => change({ help })} onClose={close} /> : null}
      {sheet === 'offer' && data.offer ? <OfferSheet ad={ad} offer={data.offer} mine={mine} onChange={(offer) => change({ offer })} onClose={close} /> : null}
      {sheet === 'notes' ? <NotesSheet ad={ad} notes={data.notes} mine={mine} draft={top.length ? w.t('ads.see.notes.draft', { what: top.join(', ') }) : ''} onChange={(notes) => change({ notes })} onClose={close} /> : null}
      {sheet === 'reports' ? <ReportsSheet ad={ad} reports={data.reports} mine={mine} onChange={(reports) => change({ reports })} onClose={close} /> : null}
    </View>
  );
}

const dayCount = (w: Words, n: number) => w.tn('ads.see.days', n, { count: w.number(n) });
const range = (w: Words, r: { from: string | null; to: string }) => (r.from && r.from !== r.to ? w.t('ads.see.range', { from: dayWords(w, r.from), to: dayWords(w, r.to) }) : dayWords(w, r.to));

/** Where it did best, how far its video played, or what changed: for the days that are chosen. */
function PeriodSheet({ ad, what, all, onClose }: { ad: AdView; what: 'best' | 'video' | 'changed'; all: Data; onClose: () => void }) {
  const { w, session } = useApp();
  const [days, setDays] = useState(what === 'changed' ? T.periods[0]! : 0);
  const { data: got, failed, again } = useLoaded(useCallback(() => session.api.get<Data>(`/v1/ads/${ad.id}/results?days=${days}`), [session, ad.id, days]), (d) => d);
  const data = days ? got : all;
  return (
    <AppSheet open title={w.t(`ads.see.${what}` as WordKey)} onClose={onClose} testID="ad-see-sheet">
      <View style={{ gap: space.lg }}>
        <Choice flush label={w.t('ads.see.period')} order={{ fixed: 'amounts' }} value={String(days)} onChange={(d) => setDays(Number(d))} options={[...T.periods.map((d) => ({ value: String(d), label: dayCount(w, d) })), ...(what === 'changed' ? [] : [{ value: '0', label: w.t('ads.see.all') }])]} testID="ad-see-period" />
        {!data ? (failed ? <CouldntLoad onRetry={again} testID="ad-see-days-no-load" /> : <Skeleton shape="list" rows={3} />) : (
          <View style={{ gap: space.lg }}>
            <Text variant="body.secondary" tone="secondary" testID="ad-see-range">{range(w, data.range)}</Text>
            {what === 'best' ? <Best ad={ad} data={data} /> : what === 'video' ? (data.facts.video ? <Lines rows={videoLines(w, data.facts.video)} testID="ad-video-steps" /> : <Text variant="body.primary">{w.t('ads.see.none')}</Text>) : data.changed ? <WhatChanged ad={ad} c={data.changed} /> : null}
          </View>
        )}
      </View>
    </AppSheet>
  );
}
function Best({ ad, data }: { ad: AdView; data: Data }) {
  const { w } = useApp();
  const [kind, setKind] = useState<ByKind>('country');
  const b = data.by[kind];
  return (
    <View style={{ gap: space.md }}>
      <Choice<ByKind> flush label={w.t('ads.see.by')} layout="menu" value={kind} onChange={setKind} options={byKinds.map((k) => ({ value: k, label: w.t(`ads.see.by.${k}` as WordKey) }))} testID="ad-see-by" />
      {b ? <Lines rows={byLines(w, ad.format, kind, b, data.best[kind])} testID="ad-by" /> : <Text variant="body.primary" testID="ad-by-none">{w.t('ads.see.none')}</Text>}
      {b?.others && kind !== 'place' ? <Text variant="meta.footnote" tone="secondary">{w.t('ads.see.othersHint', { n: w.number(R.few) })}</Text> : null}
    </View>
  );
}
function WhatChanged({ ad, c }: { ad: AdView; c: Changed }) {
  const { w } = useApp();
  const say = (name: WordKey, by: number | null) => (by === null ? null : w.t(by === 0 ? 'ads.see.same' : by > 0 ? 'ads.see.up' : 'ads.see.down', { what: w.t(name), share: percent(w, Math.abs(by)) }));
  const lines = [say('ads.viewsWord', c.views), say('ads.clicks', c.clicks), say('ads.spent', c.spent)].filter((x) => x !== null);
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.xs }} testID="ad-changed">
        {c.early || !lines.length ? <Text variant="body.primary">{w.t('ads.see.early')}</Text> : lines.map((l) => <Text key={l} variant="body.primary" style={{ fontWeight: '700' }}>{l}</Text>)}
        {c.from ? <Text variant="body.primary">{w.t('ads.see.from', { what: isolate(rowName(w, ad.format, c.from.kind, c.from.key)) })}</Text> : null}
      </View>
      {c.whats.length ? (
        <View style={{ gap: space.xs }} testID="ad-changed-you">
          <Text variant="heading.card" accessibilityRole="header">{w.t('ads.see.you')}</Text>
          {c.whats.map((x) => <Text key={`${x.day}${x.what}`} variant="body.primary">{`${dayWords(w, x.day)}: ${w.t(`ads.see.did.${x.what}` as WordKey)}`}</Text>)}
        </View>
      ) : null}
    </View>
  );
}

/** A sheet with one thing to do at its foot, and what went wrong under it. */
function useDo<X>() {
  const { w } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (id: string, ask: () => Promise<{ ok: boolean; kind?: string; message?: string | null } & ({ ok: true; data: X } | { ok: false })>): Promise<X | null> => {
    setBusy(id);
    const r = await ask();
    setBusy(null);
    setProblem(adProblem(w, r));
    return r.ok ? r.data : null;
  };
  const said: ReactNode = problem ? <Banner tone="warning" icon="failed" message={problem} testID="ad-see-problem" /> : null;
  return { busy, run, said };
}

function HelpSheet({ ad, help, mine, onChange, onClose }: { ad: AdView; help: Help; mine: boolean; onChange: (h: Help) => void; onClose: () => void }) {
  const { w, session, snap } = useApp();
  const { busy, run, said } = useDo<{ help: Help }>();
  const go = async (on: boolean) => {
    const r = await run('go', () => session.api.post<{ help: Help }>(`/v1/ads/${ad.id}/help`, { on }));
    if (r) onChange(r.help);
  };
  const h = help.now;
  const on = h !== null && h.word === null;
  const list = new Intl.ListFormat(w.lang).format((h?.out ?? []).map((c) => w.country(c)));
  return (
    <AppSheet open title={w.t('ads.see.help')} onClose={onClose} testID="ad-help" footer={!mine || (!on && !help.can) ? undefined : <Button fullWidth variant={on ? 'secondary' : 'primary'} loading={busy === 'go'} label={w.t(on ? 'ads.see.help.stop' : h ? 'ads.see.help.again' : 'ads.see.help.start')} needs={[needOnline(w, snap.connection)]} onPress={() => void go(!on)} testID="ad-help-go" />}>
      <View style={{ gap: space.md }}>
        {h ? <Text variant="body.primary" style={{ fontWeight: '700' }} accessibilityLiveRegion="polite" testID="ad-help-says">{on ? w.t('ads.see.help.on', { day: dayWords(w, h.until.slice(0, 10)), countries: list }) : w.t(`ads.see.help.${h.word}` as WordKey, { share: percent(w, h.by ?? 0) })}</Text> : null}
        <Text variant="body.primary">{w.t('ads.see.help.how', { days: w.number(T.help.days) })}</Text>
        {said}
      </View>
    </AppSheet>
  );
}

function OfferSheet({ ad, offer, mine, onChange, onClose }: { ad: AdView; offer: Offer; mine: boolean; onChange: (o: Offer) => void; onClose: () => void }) {
  const { w, session, snap } = useApp();
  const { busy, run, said } = useDo<{ offer: Offer }>();
  const [text, setText] = useState(offer.count === null ? '' : String(offer.count));
  const n = /^\d{1,7}$/.test(text.trim()) && Number(text) <= T.offer.countMax ? Number(text) : null;
  const label = w.t('ads.see.offer.how', { code: isolate(offer.code) });
  const save = async () => {
    const r = await run('save', () => session.api.put<{ offer: Offer }>(`/v1/ads/${ad.id}/offer`, { count: n }));
    if (r) onChange(r.offer);
  };
  return (
    <AppSheet open title={w.t('ads.see.offer')} onClose={onClose} closesWithKeyboard={false} testID="ad-offer" footer={mine ? <Button fullWidth loading={busy === 'save'} label={w.t('ads.left.save')} needs={[need(n !== null, w.t('ads.see.offer.number'), 'ad-offer-count'), needOnline(w, snap.connection)]} onPress={() => void save()} testID="ad-offer-save" /> : undefined}>
      <View style={{ gap: space.md }}>
        {mine ? <TextField label={label} hint={w.t('ads.see.offer.hint')} value={text} onChangeText={setText} keyboardType="number-pad" inputMode="numeric" maxLength={7} testID="ad-offer-count" /> : null}
        {offer.count !== null && offer.on ? <Text variant="body.primary" accessibilityLiveRegion="polite" testID="ad-offer-says">{w.tn('ads.see.offer.said', offer.count, { count: w.number(offer.count), day: dayWords(w, offer.on) })}</Text> : null}
        {said}
      </View>
    </AppSheet>
  );
}

function NotesSheet({ ad, notes, mine, draft, onChange, onClose }: { ad: AdView; notes: AdNote[]; mine: boolean; /** What the figures say, as a start. */ draft: string; onChange: (n: AdNote[]) => void; onClose: () => void }) {
  const { w, session, snap } = useApp();
  const { busy, run, said } = useDo<{ notes?: AdNote[] }>();
  const [words, setWords] = useState(notes.length ? '' : draft);
  const save = async () => {
    const r = await run('save', () => session.api.post<{ notes?: AdNote[] }>(`/v1/ads/${ad.id}/notes`, { words }));
    if (!r) return;
    setWords('');
    onChange(r.notes ?? []);
  };
  const remove = async (id: string) => {
    if (await run(id, () => session.api.del<{ notes?: AdNote[] }>(`/v1/ads/notes/${id}`))) onChange(notes.filter((n) => n.id !== id));
  };
  return (
    <AppSheet open title={w.t('ads.see.notes')} onClose={onClose} closesWithKeyboard={false} testID="ad-notes" footer={mine ? <Button fullWidth loading={busy === 'save'} label={w.t('ads.see.notes.add')} needs={[needWords(w, words, { field: 'ad-note-words' }), needOnline(w, snap.connection)]} onPress={() => void save()} testID="ad-note-save" /> : undefined}>
      <View style={{ gap: space.md }}>
        {mine ? <TextField label={w.t('ads.see.notes.write')} hint={w.t('ads.see.notes.hint')} value={words} onChangeText={setWords} multiline counter maxLength={T.notes.max} testID="ad-note-words" /> : null}
        {said}
        {notes.map((n) => (
          <View key={n.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }} testID={`ad-note-${n.id}`}>
            <Text variant="body.primary" style={{ flex: 1, minWidth: 0 }} {...({ dir: 'auto' } as object)}>{n.words}</Text>
            {mine ? <IconButton icon="delete" accessibilityLabel={`${w.t('common.remove')}: ${n.words}`} onPress={() => void remove(n.id)} testID={`ad-note-remove-${n.id}`} /> : null}
          </View>
        ))}
      </View>
    </AppSheet>
  );
}

/** What worked before, offered while the next ad is made: one line that opens. */
export function WorkedBefore({ orgId, format }: { orgId: string; format: AdFormat }) {
  const { w, session } = useApp();
  const [open, setOpen] = useState(false);
  const { data } = useLoaded(useCallback(() => session.api.get<{ notes: AdNote[] }>(`/v1/ads/notes?org=${orgId}&format=${format}`), [session, orgId, format]), (d) => d.notes);
  if (!data?.length) return null;
  return (
    <View style={{ gap: space.sm }} testID="ad-worked">
      <FoldField label={w.t('ads.see.notes.before')} text={w.t('ads.see.notes.from')} open={open} onPress={() => setOpen(!open)} testID="ad-worked-open" />
      {open ? data.map((n) => (
        <View key={n.id} accessible accessibilityLabel={`${n.about}: ${n.words}`}>
          <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{n.words}</Text>
          <Text variant="meta.footnote" tone="secondary">{isolate(n.about)}</Text>
        </View>
      )) : null}
    </View>
  );
}

/** Reports: kept as they are, each with its figures and a link that ends by itself. */
function ReportsSheet({ ad, reports, mine, onChange, onClose }: { ad: AdView; reports: Kept[]; mine: boolean; onChange: (r: Kept[]) => void; onClose: () => void }) {
  const { w, session, snap } = useApp();
  const { edge } = useSpacing();
  const { busy, run, said } = useDo<{ reports: Kept[] }>();
  const [open, setOpen] = useState<string | null>(null);
  const [days, setDays] = useState('0');
  const [long, setLong] = useState(String(T.report.days[1]));
  const online = needOnline(w, snap.connection);
  const did = (r: { reports: Kept[] } | null) => r && onChange(r.reports);
  const one = reports.find((r) => r.id === open) ?? null;
  const at = `/v1/ads/${ad.id}/reports`;
  if (one)
    return (
      <AppSheet key="one" open title={range(w, one.report)} onClose={() => setOpen(null)} testID="ad-report" footer={mine ? (one.link ? <Button fullWidth variant="secondary" loading={busy === 'link'} label={w.t('ads.see.reports.stop')} needs={[online]} onPress={() => void run('link', () => session.api.put<{ reports: Kept[] }>(`${at}/${one.id}/link`, { days: null })).then(did)} testID="ad-report-stop" /> : <Button fullWidth loading={busy === 'link'} label={w.t('ads.see.reports.share')} needs={[online]} onPress={() => void run('link', () => session.api.put<{ reports: Kept[] }>(`${at}/${one.id}/link`, { days: Number(long) })).then(did)} testID="ad-report-share" />) : undefined}>
        <View style={{ gap: space.lg }}>
          <Text variant="body.secondary" tone="secondary">{w.t('ads.see.reports.made', { day: dayWords(w, one.report.madeAt.slice(0, 10)) })}</Text>
          {said}
          {mine ? (one.link ? (
            <View style={{ gap: space.xs }}>
              <CopyLink link={one.link.url} linkID="ad-report-url" testID="ad-report-copy" />
              <Text variant="body.secondary">{w.t('ads.see.reports.until', { day: dayWords(w, one.link.until.slice(0, 10)) })}</Text>
            </View>
          ) : (
            <View style={{ gap: space.sm }}>
              <Text variant="label.control" aria-hidden>{w.t('ads.see.reports.for')}</Text>
              <Choice flush label={w.t('ads.see.reports.for')} order={{ fixed: 'amounts' }} value={long} onChange={setLong} options={T.report.days.map((d) => ({ value: String(d), label: dayCount(w, d) }))} testID="ad-report-days" />
            </View>
          )) : null}
          <Lines rows={factRows(w, one.report.facts)} testID="ad-report-facts" />
          {one.report.facts.video ? <Section title={w.t('ads.see.video')}><Lines rows={videoLines(w, one.report.facts.video)} testID="ad-report-video" /></Section> : null}
          {byKinds.map((k) => (one.report.by[k] ? <Section key={k} title={w.t(`ads.see.by.${k}` as WordKey)}><Lines rows={byLines(w, one.report.format, k, one.report.by[k]!, null)} testID={`ad-report-${k}`} /></Section> : null))}
          <Text variant="meta.footnote" tone="secondary">{countHint(w, one.report)}</Text>
          {mine ? <View style={{ marginHorizontal: -edge }}><Row icon="delete" danger action title={w.t('ads.see.reports.delete')} onPress={() => void run('delete', () => session.api.del<{ reports: Kept[] }>(`${at}/${one.id}`)).then((r) => { if (r) { setOpen(null); onChange(r.reports); } })} testID="ad-report-delete" /></View> : null}
        </View>
      </AppSheet>
    );
  return (
    <AppSheet key="all" open title={w.t('ads.see.reports')} onClose={onClose} testID="ad-reports" footer={mine ? <Button fullWidth loading={busy === 'make'} label={w.t('ads.see.reports.make')} needs={[online]} onPress={() => void run('make', () => session.api.post<{ reports: Kept[] }>(at, { days: Number(days) })).then(did)} testID="ad-report-make" /> : undefined}>
      <View style={{ gap: space.md }}>
        {mine ? (
          <>
            <Text variant="body.primary">{w.t('ads.see.reports.hint')}</Text>
            <Choice flush label={w.t('ads.see.period')} order={{ fixed: 'amounts' }} value={days} onChange={setDays} options={[...T.periods.map((d) => ({ value: String(d), label: dayCount(w, d) })), { value: '0', label: w.t('ads.see.all') }]} testID="ad-report-period" />
          </>
        ) : null}
        {said}
        <View style={{ marginHorizontal: -edge }}>
          {reports.map((r) => <Row key={r.id} title={range(w, r.report)} detail={r.link ? w.t('ads.see.reports.until', { day: dayWords(w, r.link.until.slice(0, 10)) }) : w.t('ads.see.reports.made', { day: dayWords(w, r.report.madeAt.slice(0, 10)) })} onPress={() => setOpen(r.id)} testID={`ad-report-${r.id}`} />)}
        </View>
      </View>
    </AppSheet>
  );
}
function Section({ title, children }: { title: string; children: ReactNode }) {
  return <View style={{ gap: space.xs }}><Text variant="heading.card" accessibilityRole="header">{title}</Text>{children}</View>;
}
/** How many days an order counts, and returns are taken off: always beside the figures. */
export const countHint = (w: Words, r: { salesDays: number; returnDays: number } = { salesDays: T.salesDays, returnDays: T.returns.days }) => w.t('ads.r.salesHint', { days: w.number(r.salesDays), back: w.number(r.returnDays) });
