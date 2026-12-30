/**
 * Looking after running ads (registers/ads.v1.json running): one short list, More, with the calendar, a practice ad, taking
 * something out of every ad and who does what; and the spending a new sign-in stopped.
 */
import { useCallback, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { menuSort } from '@yuhshi/registers/menu-order';
import { ads as R, onDay, sameArea, type AdRole, type AdThing, type WhereChoice } from '@yuhshi/registers/ads';
import { control, radius, space, touchTarget } from '@yuhshi/tokens';
import { Banner, Button, Choice, Icon, IconButton, Row, Skeleton, Text, TextField, useTheme } from '@yuhshi/ui';
import { adProblem, dayWords, openAd, stateKey, usd, type AdsHome, type AdView } from '../ads';
import { openTeam, orgPersonName, type OrgPerson } from '../business';
import { useApp } from '../context';
import { needChoice, needOnline, needWords } from '../needs';
import type { Navigate } from '../screens/Shell';
import { isolate } from '../text-breaks';
import { AppSheet } from './AppSheet';
import { AlwaysSheet, FileSheet, ManySheet, RulesSheet } from './AdAll';
import { AnswersSheet } from './AdAnswers';
import { withConfirm } from './Confirm';
import { CouldntLoad, useLoaded } from './CouldntLoad';
import { dayHere, useNarrow, weekStartOf } from './DayField';

type Which = 'calendar' | 'out' | 'team' | 'rules' | 'always' | 'answers' | 'many' | 'file';
export function MoreForAds({ data, open, onClose, nav, onChanged }: { data: AdsHome; open: boolean; onClose: () => void; nav: Navigate; onChanged: () => void }) {
  const { w } = useApp();
  const [sheet, setSheet] = useState<Which | null>(null);
  const runs = data.may !== 'look' && data.may !== 'make';
  const go = (x: Which) => {
    onClose();
    setSheet(x);
  };
  const rows = [
    { id: 'calendar', title: w.t('ads.run.calendar'), detail: w.t('ads.run.calendarHint'), press: () => go('calendar') },
    ...(data.may === 'look' ? [] : [{ id: 'practice', title: w.t('ads.run.practice'), detail: w.t('ads.run.practiceHint'), press: () => { onClose(); openAd(nav, data.orgId, null, null, true); } }]),
    ...(runs ? [
      { id: 'rules', title: w.t('ads.rule.title'), detail: w.t('ads.rule.hint'), press: () => go('rules') },
      { id: 'always', title: w.t('ads.always.title'), detail: w.t('ads.always.hint'), press: () => go('always') },
      { id: 'answers', title: w.t('ads.inbox.title'), detail: w.t('ads.inbox.hint'), press: () => go('answers') },
      { id: 'many', title: w.t('ads.many.title'), detail: w.t('ads.many.hint'), press: () => go('many') },
      { id: 'file', title: w.t('ads.file.title'), detail: w.t('ads.file.hint'), press: () => go('file') },
      { id: 'out', title: w.t('ads.run.out'), detail: w.t('ads.run.outHint'), press: () => go('out') },
      { id: 'team', title: w.t('ads.run.team'), detail: w.t('ads.run.teamHint'), press: () => go('team') },
    ] : []),
  ];
  return (
    <>
      <AppSheet open={open} title={w.t('ads.run.more')} onClose={onClose} testID="ads-more-sheet">
        <View>{menuSort(rows, (r) => r.title, w.lang).map((r) => <Row key={r.id} title={r.title} detail={r.detail} onPress={r.press} testID={`ads-more-${r.id}`} />)}</View>
      </AppSheet>
      {sheet === 'calendar' ? <CalendarSheet data={data} nav={nav} onClose={() => setSheet(null)} /> : null}
      {sheet === 'out' ? <OutSheet data={data} onClose={() => setSheet(null)} onChanged={onChanged} /> : null}
      {sheet === 'rules' ? <RulesSheet data={data} nav={nav} onClose={() => { setSheet(null); onChanged(); }} /> : null}
      {sheet === 'always' ? <AlwaysSheet orgId={data.orgId} onClose={() => setSheet(null)} /> : null}
      {sheet === 'answers' ? <AnswersSheet orgId={data.orgId} nav={nav} onClose={() => { setSheet(null); onChanged(); }} /> : null}
      {sheet === 'many' ? <ManySheet data={data} onClose={() => setSheet(null)} onChanged={onChanged} /> : null}
      {sheet === 'file' ? <FileSheet orgId={data.orgId} onClose={() => setSheet(null)} /> : null}
      {sheet === 'team' ? <TeamSheet orgId={data.orgId} nav={nav} onClose={() => setSheet(null)} /> : null}
    </>
  );
}

const noon = (day: string) => `${day}T12:00:00.000Z`;
const UTC = { timeZone: 'UTC' } as const;
const plus = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
/** Every ad by its days: a dot on a day with ads, and under the month the ads of the chosen day, with those that want the same area. */
function CalendarSheet({ data, nav, onClose }: { data: AdsHome; nav: Navigate; onClose: () => void }) {
  const { w, country } = useApp();
  const { colors } = useTheme();
  const narrow = useNarrow();
  const today = dayHere();
  const [day, setDay] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const ads = useMemo(() => data.ads.filter((a) => !a.practice && a.state !== 'ended' && a.state !== 'declined'), [data.ads]);
  const start = weekStartOf(w.lang, country);
  const first = `${month}-01`;
  const lead = (new Date(first).getUTCDay() - start + 7) % 7;
  const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1)).toISOString().slice(0, 7);
  const count = Math.round((Date.parse(`${next}-01`) - Date.parse(first)) / 86_400_000);
  const turn = (by: 1 | -1) => setMonth(by === 1 ? next : plus(first, -1).slice(0, 7));
  const on = ads.filter((a) => onDay(a, day));
  const shape = (a: AdView) => ({ startsOn: a.startsOn, endsOn: a.endsOn, format: a.format, where: a as Partial<WhereChoice> });
  const weeks = Array.from({ length: Math.ceil((lead + count) / 7) }, (_, i) => Array.from({ length: 7 }, (_x, k) => i * 7 + k - lead));
  const long = (d: string) => w.date(noon(d), { weekday: 'long', day: 'numeric', month: 'long', ...UTC });
  return (
    <AppSheet open title={w.t('ads.run.calendar')} onClose={onClose} testID="ads-calendar">
      <View style={{ gap: space.md }}>
        <View style={{ gap: space.xs }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <IconButton icon="back" accessibilityLabel={w.t('dayPick.previous')} onPress={() => turn(-1)} testID="ads-calendar-previous" />
            <Text variant="heading.card" accessibilityRole="header" accessibilityLiveRegion="polite" align="center" style={{ flex: 1, minWidth: 0 }}>{w.date(noon(`${month}-15`), { month: narrow ? 'short' : 'long', year: 'numeric', ...UTC })}</Text>
            <IconButton icon="forward" accessibilityLabel={w.t('dayPick.next')} onPress={() => turn(1)} testID="ads-calendar-next" />
          </View>
          <View aria-hidden style={{ flexDirection: 'row' }}>{Array.from({ length: 7 }, (_, i) => <Text key={i} variant="meta.footnote" tone="secondary" align="center" style={{ flex: 1 }}>{w.date(noon(`2026-01-${String(4 + ((start + i) % 7)).padStart(2, '0')}`), { weekday: 'narrow', ...UTC })}</Text>)}</View>
          {weeks.map((week, i) => (
            <View key={i} style={{ flexDirection: 'row' }}>
              {week.map((n) => {
                if (n < 0 || n >= count) return <View key={n} style={{ flex: 1 }} />;
                const d = plus(first, n);
                const has = ads.filter((a) => onDay(a, d)).length;
                const chosen = d === day;
                return (
                  <Pressable key={n} accessibilityRole="button" accessibilityState={{ selected: chosen }} aria-pressed={chosen} accessibilityLabel={`${long(d)}. ${has ? w.tn('ads.run.adsN', has, { count: w.number(has) }) : w.t('ads.run.noAds')}`} onPress={() => setDay(d)} style={{ flex: 1, minHeight: touchTarget.min, alignItems: 'center', justifyContent: 'center', borderRadius: control.radius, backgroundColor: chosen ? colors.selected.fill : 'transparent', borderWidth: d === today || chosen ? control.borderWidth : 0, borderColor: chosen ? colors.brand.text : colors.border.control }} testID={`ads-day-${d}`}>
                    <Text variant="body.primary" style={{ fontWeight: has ? '700' : '400' }}>{w.number(n + 1)}</Text>
                    <View style={{ width: space.xs, height: space.xs, borderRadius: radius.full, backgroundColor: has ? colors.brand.text : 'transparent' }} />
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
        <View testID="ads-calendar-day">
          <Text variant="heading.card" accessibilityRole="header">{long(day)}</Text>
          {on.length ? on.map((a) => {
            const same = on.filter((b) => b.id !== a.id && sameArea(shape(a), shape(b)));
            return <Row key={a.id} title={isolate(a.name)} detail={[w.t(stateKey(a, today)), ...(same.length ? [w.t('ads.run.same', { names: same.map((b) => isolate(b.name)).join(', ') })] : [])].join('\n')} onPress={() => { onClose(); openAd(nav, data.orgId, a.id); }} testID={`ads-calendar-${a.id}`} />;
          }) : <Text variant="body.secondary" tone="secondary">{w.t('ads.run.noAds')}</Text>}
        </View>
      </View>
    </AppSheet>
  );
}

type Stop = { id: string; word: string | null; thing: { kind: AdThing; title: string | null } | null; at: string };
/** One word or product out of every ad at once; which ads stop is said before any does. */
function OutSheet({ data, onClose, onChanged }: { data: AdsHome; onClose: () => void; onChanged: () => void }) {
  const { w, session, snap } = useApp();
  const { data: loaded, failed, again } = useLoaded(useCallback(() => session.api.get<{ stops: Stop[] }>(`/v1/ads/stops?org=${data.orgId}`), [session, data.orgId]), (d) => d.stops);
  const [now, setNow] = useState<Stop[] | null>(null);
  const stops = now ?? loaded;
  const things = useMemo(() => [...new Map(data.ads.flatMap((a) => (a.thing?.id && a.thing.title && !['shop', 'form', 'talk'].includes(a.thing.kind) ? [[a.thing.id, { kind: a.thing.kind, id: a.thing.id, title: a.thing.title }] as const] : []))).values()], [data.ads]);
  const [what, setWhat] = useState<'word' | 'thing'>('word');
  const [word, setWord] = useState('');
  const [thing, setThing] = useState<string | null>(null);
  const [touches, setTouches] = useState<{ count: number; names: string[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const picked = things.find((t) => t.id === thing);
  const body = { org: data.orgId, ...(what === 'word' ? { word } : { thing: picked ? { kind: picked.kind, id: picked.id } : {} }) };
  const start = () => {
    setTouches(null);
    setProblem(null);
    setDone(null);
  };
  const go = async (sure: boolean) => {
    setBusy('go');
    const r = await session.api.post<{ count?: number; touches?: Array<{ name: string }>; stopped?: number; stops?: Stop[] }>('/v1/ads/stops', { ...body, ...(sure ? { sure } : {}) });
    setBusy(null);
    setProblem(adProblem(w, r));
    if (!r.ok) return;
    if (!sure) return setTouches({ count: r.data.count ?? 0, names: (r.data.touches ?? []).map((t) => t.name) });
    setNow(r.data.stops ?? []);
    setTouches(null);
    setWord('');
    setThing(null);
    setDone(w.tn('ads.run.stopped', r.data.stopped ?? 0, { count: w.number(r.data.stopped ?? 0) }));
    onChanged();
  };
  const allow = async (s: Stop) => {
    setBusy(s.id);
    const r = await session.api.del<{ stops: Stop[] }>(`/v1/ads/stops/${s.id}`);
    setBusy(null);
    setProblem(adProblem(w, r));
    if (!r.ok) return;
    setNow(r.data.stops);
    setDone(w.t('ads.run.allowed'));
    onChanged();
  };
  const named = (s: Stop) => isolate(s.word ?? s.thing?.title ?? w.t('ads.run.product'));
  const least = what === 'word' ? needWords(w, word, { label: w.t('ads.run.word'), field: 'ads-out-word' }, R.running.stops.wordMin) : needChoice(w, thing, { label: w.t('ads.run.product'), field: 'ads-out-thing' });
  return (
    <AppSheet open title={w.t('ads.run.out')} onClose={onClose} closesWithKeyboard={false} testID="ads-out" footer={touches ? (
      <View style={{ gap: space.sm }}>
        <Button fullWidth variant="destructive" loading={busy === 'go'} label={w.t('ads.run.outYes')} onPress={() => void go(true)} testID="ads-out-yes" />
        <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={start} testID="ads-out-no" />
      </View>
    ) : <Button fullWidth loading={busy === 'go'} label={w.t('ads.run.outFind')} needs={[least, needOnline(w, snap.connection)]} onPress={() => void go(false)} testID="ads-out-find" />}>
      <View style={{ gap: space.md }}>
        {touches ? (
          <View style={{ gap: space.xs }} testID="ads-out-touches">
            <Text variant="body.primary" style={{ fontWeight: '700' }}>{isolate(what === 'word' ? word.trim() : (picked?.title ?? ''))}</Text>
            <Text variant="body.primary" accessibilityLiveRegion="polite">{touches.count ? w.tn('ads.run.willStop', touches.count, { count: w.number(touches.count) }) : w.t('ads.run.willNone')}</Text>
            {touches.names.map((n, i) => <Text key={i} variant="body.secondary">{isolate(n)}</Text>)}
          </View>
        ) : (
          <>
            {things.length ? <Choice<'word' | 'thing'> flush label={w.t('ads.run.out')} value={what} onChange={(x) => { setWhat(x); start(); }} options={[{ value: 'word', label: w.t('ads.run.word') }, { value: 'thing', label: w.t('ads.run.product') }]} testID="ads-out-what" /> : null}
            {what === 'word' ? <TextField label={w.t('ads.run.word')} hint={w.t('ads.run.wordHint')} value={word} onChangeText={(t) => { setWord(t); start(); }} maxLength={R.running.stops.wordMax} testID="ads-out-word" /> : <Choice flush label={w.t('ads.run.product')} layout="menu" value={thing} onChange={(t) => { setThing(t); start(); }} options={things.map((t) => ({ value: t.id, label: isolate(t.title) }))} testID="ads-out-thing" />}
          </>
        )}
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ads-out-problem" /> : null}
        {done ? <Banner tone="success" icon="check" message={done} testID="ads-out-done" /> : null}
        {touches ? null : failed && !now ? <CouldntLoad onRetry={again} testID="ads-out-no-load" /> : stops?.length ? (
          <View style={{ gap: space.sm }} testID="ads-out-list">
            <Text variant="heading.card" accessibilityRole="header">{w.t('ads.run.outNow')}</Text>
            {stops.map((s) => (
              <View key={s.id} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                <Text variant="body.primary" style={{ flexGrow: 1, flexShrink: 1 }}>{named(s)}</Text>
                <Button size="sm" variant="secondary" label={w.t('ads.run.allow')} accessibilityLabel={`${w.t('ads.run.allow')}: ${named(s)}`} loading={busy === s.id} onPress={() => void allow(s)} testID={`ads-out-allow-${s.id}`} />
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </AppSheet>
  );
}

/** Who does what with the ads: owners and managers everything, others what is chosen here. */
function TeamSheet({ orgId, nav, onClose }: { orgId: string; nav: Navigate; onClose: () => void }) {
  const { w, session } = useApp();
  type One = OrgPerson & { userId: string; role: AdRole | null };
  const { data, failed, again } = useLoaded(useCallback(() => session.api.get<{ team: One[] }>(`/v1/ads/team?org=${orgId}`), [session, orgId]), (d) => d.team);
  const [now, setNow] = useState<One[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const team = now ?? data;
  const change = async (userId: string, role: string) => {
    setNow((team ?? []).map((p) => (p.userId === userId ? { ...p, role: role === 'none' ? null : (role as AdRole) } : p)));
    const r = await session.api.put<{ team: One[] }>('/v1/ads/team', { org: orgId, userId, role: role === 'none' ? null : role });
    setProblem(adProblem(w, r));
    if (r.ok) setNow(r.data.team);
    else setNow(team);
  };
  return (
    <AppSheet open title={w.t('ads.run.team')} onClose={onClose} testID="ads-team">
      <View style={{ gap: space.lg }}>
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ads-team-problem" /> : null}
        {!team ? (failed ? <CouldntLoad onRetry={again} testID="ads-team-no-load" /> : <Skeleton shape="list" rows={2} />) : team.map((p) => (p.role === 'owner' || p.role === 'admin' ? (
          <View key={p.userId} testID={`ads-team-${p.userId}`}>
            <Text variant="body.primary" style={{ fontWeight: '700' }}>{orgPersonName(w, p)}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t(`ads.role.${p.role}` as WordKey)}</Text>
          </View>
        ) : (
          <View key={p.userId} style={{ gap: space.sm }} testID={`ads-team-${p.userId}`}>
            <Text variant="body.primary" style={{ fontWeight: '700' }} aria-hidden>{orgPersonName(w, p)}</Text>
            <Choice flush label={orgPersonName(w, p)} layout="menu" order={{ fixed: 'scale' }} value={p.role ?? 'none'} onChange={(r) => void change(p.userId, r)} options={(['none', 'look', 'make'] as const).map((r) => ({ value: r, label: w.t(`ads.role.${r}`), hint: w.t(`ads.role.${r}Hint`) }))} testID={`ads-role-${p.userId}`} />
          </View>
        )))}
        <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="add" label={w.t('ads.run.ask')} onPress={() => { onClose(); openTeam(nav, orgId); }} testID="ads-team-ask" /></View>
      </View>
    </AppSheet>
  );
}

/** A new sign-in raised the ads far above what is usual: nothing is spent until someone confirms it is them. */
export function HeldBanner({ data, onChanged }: { data: AdsHome; onChanged: () => void }) {
  const { w, session } = useApp();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data.hold) return null;
  const mine = data.may === 'owner' || data.may === 'admin';
  const release = async () => {
    setBusy(true);
    const r = await withConfirm(() => session.api.post('/v1/ads/hold/release', { org: data.orgId }));
    setBusy(false);
    setProblem(adProblem(w, r));
    if (r.ok) onChanged();
  };
  return (
    <View style={{ gap: space.sm }}>
      <Banner tone="warning" icon="lock" message={`${w.t('ads.run.held', { price: usd(w, data.hold.cents), day: dayWords(w, data.hold.at.slice(0, 10)) })}${mine ? ` ${w.t('ads.run.heldNot')}` : ''}`} testID="ads-held" />
      {mine ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" label={w.t('ads.run.heldYes')} loading={busy} onPress={() => void release()} testID="ads-held-yes" /></View> : null}
      {problem ? <Text variant="body.secondary" accessibilityRole="alert" testID="ads-held-problem">{problem}</Text> : null}
    </View>
  );
}

/** What needs a look at a running ad, each in a line: far more taps than usual, or people have seen it often enough. */
export function HowItGoes({ ad, onFresh, busy }: { ad: AdView; /** Makes a copy with new words, to test beside this one. */ onFresh: (() => void) | null; busy: boolean }) {
  const { w } = useApp();
  if (ad.state !== 'running' || ad.practice || (!ad.odd && !ad.tired)) return null;
  return (
    <View style={{ gap: space.sm }} testID="ad-how-it-goes">
      {ad.odd ? <Banner tone="warning" icon="rising" message={w.t('ads.run.odd')} testID="ad-odd" /> : null}
      {ad.tired ? (
        <>
          <View style={{ flexDirection: 'row', gap: space.sm }}><Icon name="timer" /><Text variant="body.primary" style={{ flex: 1, minWidth: 0 }} testID="ad-tired">{w.t('ads.run.tired', { share: w.number(ad.tired, { style: 'percent', maximumFractionDigits: 0 }) })}</Text></View>
          {onFresh && !ad.test ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="add" label={w.t('ads.run.fresh')} loading={busy} onPress={onFresh} testID="ad-fresh" /></View> : null}
        </>
      ) : null}
    </View>
  );
}
