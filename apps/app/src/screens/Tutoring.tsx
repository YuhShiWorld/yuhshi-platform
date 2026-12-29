/**
 * Tutoring (registers/tutoring.v1.json): one-to-one lessons, live in YuhShi. Finding a tutor, your lessons, and what you
 * teach; one page for each tutor with the times they are free, and one for each lesson. Every time is on this device's own
 * clock. No stars, counts or rankings: whoever is free soonest comes first.
 */
import { DontMiss } from '../components/DontMiss';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { creatorShares } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { events as E } from '@yuhshi/registers/events';
import { explore as X } from '@yuhshi/registers/explore';
import { learn as L } from '@yuhshi/registers/learn';
import { tutoring as T } from '@yuhshi/registers/tutoring';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Choice, EmptyState, Flag, Row, Skeleton, Text, TextField } from '@yuhshi/ui';
import { HeldRoom } from '../calls/held';
import { DayField, dayHere, TimeField } from '../components/DayField';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { facts, usePrice } from '../components/LessonCard';
import { PortfolioButton } from '../components/PortfolioParts';
import { ShopButton } from '../components/ShopButton';
import { useShopWords } from '../components/ShopWords';
import { zoneName } from '../components/WhenFields';
import { PersonLine } from '../components/WorkParts';
import { useApp } from '../context';
import { languageLabel, languageOptions } from '../lists';
import { isolate, openOrder } from '../market';
import { buy } from '../pay';
import { personName, type WorkPerson } from '../work';
import { byDay, chosenLesson, chosenTutor, editOffer, keepTutorTab, lessonWhen, openTutor, openTutorLesson, tutorProblem, tutorTab, type LessonView, type OfferPage, type OfferView, type TutorTab, type WeekView } from '../tutoring';
import { breakable } from '../text-breaks';
import type { Navigate } from './Shell';
import { ReportSheet } from './WorkService';
import { need, needChange, needOnline } from '../needs';

const ANY = '__any';
const AUTO = { dir: 'auto' } as object;
type Filters = { subject: string; teaches: string; speaks: string };
const NO_FILTER: Filters = { subject: ANY, teaches: ANY, speaks: ANY };
let kept: Filters = NO_FILTER;

const nameLine = (p: WorkPerson) => (p.username ? isolate(breakable(`@${p.username}`)) : '');
function useFacts() {
  const { w } = useApp();
  const price = usePrice();
  /** "Languages · Beginner · 60 minutes · In English, Swahili · US$15.00" */
  return (o: OfferView) =>
    facts([
      o.teaches ? w.t('tutor.learn', { language: languageLabel(o.teaches, w.lang) }) : w.t(`learn.subject.${o.subject}` as WordKey),
      w.t(`learn.level.${o.level}` as WordKey),
      w.t('learn.minutes', { n: w.number(o.minutes) }),
      w.t('tutor.in', { languages: new Intl.ListFormat(w.lang, { type: 'conjunction' }).format(o.speaks.map((l) => languageLabel(l, w.lang))) }),
      o.priceCents ? price(o.priceCents, o.yours) : w.t('learn.free'),
    ]);
}

export function OfferCard({ o, nav }: { o: OfferView; nav: Navigate }) {
  const { w } = useApp();
  const said = useFacts()(o);
  const name = personName(w, o.tutor);
  return (
    <Card testID={`tutor-${o.id}`}>
      <View style={{ gap: space.md }}>
        {o.yours ? null : <PersonLine person={o.tutor} detail={facts([nameLine(o.tutor), o.tutor.country ? w.country(o.tutor.country) : null])} />}
        <View style={{ gap: space.xs }}>
          <Text variant="body.primary" style={{ fontWeight: '600' }} {...AUTO}>{isolate(o.title)}</Text>
          <Text variant="body.secondary" tone="secondary">{said}</Text>
          <Text variant="body.secondary" style={{ fontWeight: '600' }}>{facts([o.next ? w.t('tutor.nextFree', { when: lessonWhen(w, o.next) }) : w.t('tutor.noFree'), o.firstFree && (o.freeNow || o.yours) ? w.t('tutor.firstFree') : null])}</Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button size="sm" variant={o.yours ? 'secondary' : 'primary'} label={w.t(o.yours ? 'tutor.open' : 'tutor.seeTimes')} accessibilityLabel={w.t('tutor.seeTimesSaid', { title: isolate(o.title), name })} onPress={() => openTutor(nav, o.id)} testID={`tutor-open-${o.id}`} />
        </View>
      </View>
    </Card>
  );
}

function LessonRow({ l, nav }: { l: LessonView; nav: Navigate }) {
  const { w } = useApp();
  const name = personName(w, l.with);
  const state = l.cancelled ? w.t('tutor.cancelled') : l.live ? w.t('events.liveNow') : l.happened ? w.t(l.after ? 'tutor.hasAfter' : 'explore.finished') : null;
  return <Row icon={l.cancelled ? 'close' : l.live ? 'live' : l.happened ? 'check' : 'events'} title={lessonWhen(w, l.startsAt)} detail={facts([state, w.t(l.youTeach ? 'tutor.youTeach' : 'tutor.with', { name }), isolate(l.title)])} onPress={() => openTutorLesson(nav, l.id)} testID={`lesson-${l.id}`} />;
}

export function TutoringHome({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [tab, setTab] = useState<TutorTab>(tutorTab);
  const [filters, setFilters] = useState<Filters>(kept);
  const [filtering, setFiltering] = useState(false);
  const [offers, setOffers] = useState<OfferView[] | null>(null);
  const [lessons, setLessons] = useState<LessonView[] | null>(null);
  const [week, setWeek] = useState<WeekView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  kept = filters;
  keepTutorTab(tab);
  useEffect(() => {
    let live = true;
    setOffers(null);
    setLessons(null);
    setProblem(null);
    void (async () => {
      const q = tab === 'teach' ? 'view=mine' : new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== ANY)).toString();
      const [a, b, c] = await Promise.all([
        tab === 'lessons' ? null : session.api.get<{ offers: OfferView[] }>(`/v1/tutoring/offers${q && `?${q}`}`),
        tab === 'find' ? null : session.api.get<{ lessons: LessonView[] }>('/v1/tutoring/lessons'),
        tab === 'teach' ? session.api.get<{ week: WeekView | null }>('/v1/tutoring/week') : null,
      ]);
      // When your lessons are stays readable with no connection.
      const last = b && !b.ok ? await session.kept<LessonView[]>('tutor-lessons') : null;
      if (!live) return;
      const bad = [a, b, c].find((r) => r && !r.ok);
      if (bad) setProblem(tutorProblem(w, bad));
      if (b?.ok) void session.keep('tutor-lessons', b.data.lessons);
      setOffers(a?.ok ? a.data.offers : []);
      setLessons(b?.ok ? b.data.lessons : (last ?? []));
      if (c?.ok) setWeek(c.data.week);
    })();
    return () => { live = false; };
  }, [tab, filters, round, session, w]);
  const set = (f: Partial<Filters>) => setFilters((old) => ({ ...old, ...f }));
  const chosen = facts([filters.teaches !== ANY ? w.t('tutor.learn', { language: languageLabel(filters.teaches, w.lang) }) : filters.subject === ANY ? null : w.t(`learn.subject.${filters.subject}` as WordKey), filters.speaks === ANY ? null : w.t('tutor.in', { languages: languageLabel(filters.speaks, w.lang) })]);
  const mine = (lessons ?? []).filter((l) => tab !== 'teach' || l.youTeach);
  const ahead = mine.filter((l) => !l.ended);
  const before = mine.filter((l) => l.ended);
  const loading = offers === null || lessons === null;
  const languageSearch = { label: w.t('events.languageSearch'), empty: (query: string) => w.t('country.noResults', { query }) };
  const hoursOn = Boolean(week?.week.length);
  return (
    <Page testID="screen-learn.tutoring">
      <Padded>
        <Text variant="body.secondary" tone="secondary" style={{ fontWeight: '600' }}>{w.t('tutor.lead')}</Text>
        <Choice<TutorTab> order={{ fixed: 'steps' }} label={w.t('events.show')} value={tab} onChange={setTab} options={[{ value: 'find', label: w.t('tutor.tab.find') }, { value: 'lessons', label: w.t('tutor.tab.lessons') }, { value: 'teach', label: w.t('tutor.tab.teach') }]} flush testID="tutor-tab" />
        {tab === 'find' ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button size="sm" variant="secondary" icon="filters" label={chosen || w.t('learn.filter')} accessibilityLabel={chosen ? w.t('learn.filterSaid', { chosen }) : w.t('learn.filter')} onPress={() => setFiltering(true)} testID="tutor-filter" />
            {chosen ? <Button size="sm" variant="ghost" icon="close" label={w.t('learn.filterClear')} onPress={() => setFilters(NO_FILTER)} testID="tutor-filter-clear" /> : null}
          </View>
        ) : null}
        {tab === 'teach' ? (
          <>
            {snap.me && !snap.me.ageChecked ? <Banner tone="info" icon="safety" message={w.t('learn.ageFirst')} action={{ label: w.t('age.title'), onPress: () => nav.open('settings.age-check') }} testID="tutor-age" /> : null}
            <Button fullWidth icon="add" label={w.t('tutor.add')} onPress={() => editOffer(nav, null)} testID="tutor-add" />
            <Text variant="meta.footnote" tone="secondary">{w.t('tutor.addHint')}</Text>
          </>
        ) : null}
        {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => setRound((n) => n + 1) }} testID="tutor-problem" /> : null}
        {loading ? <Skeleton shape="list" rows={4} /> : null}
      </Padded>
      {tab === 'teach' && !loading ? (
        <Section>
          <Row icon="timer" title={w.t('tutor.week')} detail={w.t(week?.paused ? 'tutor.onBreak' : hoursOn ? 'tutor.weekSet' : 'tutor.weekNone')} onPress={() => nav.open('learn.tutor-week')} testID="tutor-week" />
        </Section>
      ) : null}
      {offers?.length ? <Padded><View style={{ gap: parts.business.gap }}>{offers.map((o) => <OfferCard key={o.id} o={o} nav={nav} />)}</View></Padded> : null}
      {ahead.length ? <Section title={w.t('tutor.ahead')} hint={w.t('explore.timesZone', { zone: zoneName() })}>{ahead.map((l) => <LessonRow key={l.id} l={l} nav={nav} />)}</Section> : null}
      {before.length ? <Section title={w.t('tutor.before')}>{before.map((l) => <LessonRow key={l.id} l={l} nav={nav} />)}</Section> : null}
      {!loading && !problem && !offers.length && !mine.length ? (
        <EmptyState
          kind="first-use"
          icon="learn"
          title={w.t(tab === 'find' ? (chosen ? 'tutor.noneFiltered' : 'tutor.none') : tab === 'lessons' ? 'tutor.noLessons' : 'tutor.noOffers')}
          body={w.t(tab === 'find' ? 'tutor.noneBody' : tab === 'lessons' ? 'tutor.noLessonsBody' : 'tutor.noOffersBody')}
          {...(tab === 'teach' ? {} : { action: tab === 'find' ? { label: w.t('tutor.teachSomething'), onPress: () => setTab('teach') } : { label: w.t('tutor.tab.find'), onPress: () => setTab('find') } })}
          testID="tutor-none"
        />
      ) : null}
      <AppSheet open={filtering} title={w.t('learn.filter')} onClose={() => setFiltering(false)} testID="tutor-filter-sheet">
        <View style={{ gap: space.md }}>
          <Choice first={[ANY]} label={w.t('learn.subject')} value={filters.subject} onChange={(subject) => set({ subject, ...(subject === 'languages' ? {} : { teaches: ANY }) })} options={[{ value: ANY, label: w.t('learn.anySubject') }, ...L.subjects.map((s) => ({ value: s, label: w.t(`learn.subject.${s}` as WordKey) }))]} layout="menu" flush testID="tutor-subject" />
          {filters.subject === 'languages' ? <Choice first={[ANY]} label={w.t('tutor.teaches')} value={filters.teaches} onChange={(teaches) => set({ teaches })} options={[{ value: ANY, label: w.t('events.noLanguage') }, ...languageOptions(w.lang)]} layout="menu" search={languageSearch} flush testID="tutor-teaches" /> : null}
          <Choice first={[ANY]} label={w.t('tutor.speaks')} value={filters.speaks} onChange={(speaks) => set({ speaks })} options={[{ value: ANY, label: w.t('events.noLanguage') }, ...languageOptions(w.lang)]} layout="menu" search={languageSearch} flush testID="tutor-speaks" />
          <Button fullWidth label={w.t('learn.showResults')} onPress={() => setFiltering(false)} testID="tutor-filter-done" />
        </View>
      </AppSheet>
    </Page>
  );
}

/** A day, then a time on it: only what is really free. */
function PickTime({ times, value, onChange }: { times: readonly string[]; value: string | null; onChange: (t: string | null) => void }) {
  const { w } = useApp();
  const days = useMemo(() => byDay(times), [times]);
  const [day, setDay] = useState<string | null>(null);
  const here = day && days.has(day) ? day : ([...days.keys()][0] ?? null);
  const free = here ? days.get(here)! : [];
  const clockOf = (t: string) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  return (
    <View style={{ gap: space.md }}>
      <DayField fields={[{ label: w.t('events.field.day'), value: here, onChange: (d) => { setDay(d); onChange(null); }, min: [...days.keys()][0] ?? dayHere(), max: [...days.keys()].at(-1) ?? dayHere(), only: new Set(days.keys()), testID: 'tutor-day' }]} />
      <TimeField label={w.t('events.field.time')} value={value ? clockOf(value) : null} onChange={(t) => onChange(free.find((x) => clockOf(x) === t) ?? null)} times={[...new Set(free.map(clockOf))]} testID="tutor-time" />
      <Text variant="meta.footnote" tone="secondary">{w.t('explore.timesZone', { zone: zoneName() })}</Text>
    </View>
  );
}

export function TutorPage({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const price = usePrice();
  const said = useFacts();
  const [id] = useState(chosenTutor);
  const [p, setPage] = useState<OfferPage | null>(null);
  const [gone, setGone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<{ words: string; ok: boolean } | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [wish, setWish] = useState('');
  const [wishError, setWishError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<null | 'report' | 'stop'>(null);
  const load = useCallback(async () => {
    if (!id) return setGone(true);
    const r = await session.api.get<OfferPage>(`/v1/tutoring/offers/${id}`);
    if (!r.ok && r.kind !== 'offline' && r.status === 404) return setGone(true);
    setProblem(tutorProblem(w, r));
    if (r.ok) setPage(r.data);
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  const o = p?.offer ?? null;
  const words = useShopWords(o && !o.yours && o.about ? `/v1/tutoring/offers/${o.id}` : null, o?.about ?? '');
  if (!p || !o)
    return (
      <Page testID="screen-learn.tutor">
        <Padded>{gone ? <Banner tone="info" icon="learn" message={w.t('tutor.gone')} testID="tutor-gone" /> : problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="tutor-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const name = personName(w, o.tutor);
  const book = async () => {
    if (!at) return;
    setBusy(true);
    setNote(null);
    setWishError(undefined);
    const r = await session.api.post<{ lesson?: LessonView; pay?: { kind: 'ticket'; id: string } }>(`/v1/tutoring/offers/${o.id}/lessons`, { startsAt: at, wish: wish.trim() });
    if (!r.ok) {
      setBusy(false);
      if (r.field === 'wish') return setWishError(tutorProblem(w, r)!);
      setNote({ words: tutorProblem(w, r)!, ok: false });
      setAt(null);
      return void load();
    }
    if (r.data.pay) {
      const how = await buy(r.data.pay);
      setBusy(false);
      if (how === 'closed') return void load();
      if (how === 'waiting') {
        setNote({ words: w.t('learn.payWaiting'), ok: true });
        return void load();
      }
      return openTutorLesson(nav, r.data.pay.id);
    }
    setBusy(false);
    openTutorLesson(nav, r.data.lesson!.id);
  };
  const cost = o.freeNow ? w.t(o.firstFree ? 'tutor.firstFreeNow' : 'tutor.freeNow') : w.t('tutor.pays', { price: price(o.priceCents!), hours: w.number(X.paid.moneyBackHoursBefore), after: w.number(X.paid.moneyBackHoursAfterBooking, { style: 'unit', unit: 'hour', unitDisplay: 'long' }) });
  return (
    <Page testID="screen-learn.tutor">
      <Padded>
        <View style={{ gap: space.md }}>
          <Text variant="heading.section" accessibilityRole="header" {...AUTO} testID="tutor-title">{o.title}</Text>
          <Text variant="body.secondary" tone="secondary" testID="tutor-facts">{said(o)}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <View style={{ flex: 1, minWidth: 0 }}><PersonLine person={o.tutor} detail={facts([nameLine(o.tutor), o.tutor.country ? w.country(o.tutor.country) : null])} /></View>
            {o.tutor.country ? <Flag code={o.tutor.country} size={20} /> : null}
          </View>
          {o.yours ? null : <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}><ShopButton userId={o.tutor.userId} nav={nav} /><PortfolioButton userId={o.tutor.userId} nav={nav} /></View>}
          {o.about ? <Text variant="body.primary" {...AUTO} testID="tutor-about">{isolate(words.say(o.id, 'about', o.about))}</Text> : null}
          {words.line(o.id)}
          {note ? <Banner tone={note.ok ? 'success' : 'warning'} icon={note.ok ? 'check' : 'failed'} message={note.words} testID="tutor-note" /> : null}
          {problem ? <Banner tone="info" icon="offline" message={problem} testID="tutor-problem" /> : null}
          {o.closed ? <Banner tone="info" icon="time-capsule" message={w.t('explore.closed')} testID="tutor-closed" /> : null}
        </View>
      </Padded>
      {p.lessons.length ? <Section title={w.t(o.yours ? 'tutor.ahead' : 'tutor.yoursWith')}>{p.lessons.map((l) => <LessonRow key={l.id} l={l} nav={nav} />)}</Section> : null}
      {o.yours ? (
        <>
          <Padded>
            <Text variant="body.secondary" tone="secondary" testID="tutor-share">{o.priceCents ? w.t('tutor.youGet', { share: w.number(creatorShares.market.learnThroughYuhshi, { style: 'percent' }) }) : w.t('tutor.freeOwn')}</Text>
            {p.times.length ? null : <Banner tone="info" icon="timer" message={w.t(p.paused ? 'tutor.onBreak' : 'tutor.ownNoTimes')} action={{ label: w.t('tutor.week'), onPress: () => nav.open('learn.tutor-week') }} testID="tutor-own-times" />}
          </Padded>
          <Section>
            <Row icon="edit" title={w.t('tutor.change')} onPress={() => editOffer(nav, o)} testID="tutor-edit" />
            <Row icon="timer" title={w.t('tutor.week')} onPress={() => nav.open('learn.tutor-week')} testID="tutor-week" />
            {o.closed ? null : <Row icon="close" title={w.t('tutor.stop')} onPress={() => setSheet('stop')} danger testID="tutor-stop" />}
          </Section>
        </>
      ) : o.closed ? null : (
        <Padded>
          <View style={{ gap: space.md }} testID="tutor-book">
            <Text variant="heading.card" accessibilityRole="header">{w.t('tutor.choose')}</Text>
            {p.times.length ? (
              <>
                <PickTime times={p.times} value={at} onChange={setAt} />
                <TextField label={w.t('tutor.wish')} hint={w.t('tutor.wishHint', { name })} value={wish} onChangeText={setWish} maxLength={T.words.wishMax} multiline counter error={wishError} testID="tutor-wish" />
                <Text variant="body.secondary" tone="secondary" testID="tutor-cost">{cost}</Text>
                {snap.me && !snap.me.ageChecked ? <Banner tone="info" icon="safety" message={w.t('learn.ageFirst')} action={{ label: w.t('age.title'), onPress: () => nav.open('settings.age-check') }} testID="tutor-age" /> : null}
                <Button fullWidth label={o.freeNow ? w.t('explore.book') : w.t('tutor.bookFor', { price: price(o.priceCents!) })} needs={[need(!!at, w.t('need.lessonTime')), needOnline(w, snap.connection)]} loading={busy} onPress={() => void book()} testID="tutor-take" />
              </>
            ) : <Banner tone="info" icon="timer" message={w.t('tutor.noTimes', { name })} testID="tutor-no-times" />}
            <Text variant="body.secondary" tone="secondary" testID="tutor-how">{w.t('tutor.how')}</Text>
          </View>
        </Padded>
      )}
      {o.yours ? null : <Section><Row icon="report" title={w.t('tutor.report')} onPress={() => setSheet('report')} danger testID="tutor-report" /></Section>}
      <ReportSheet
        open={sheet === 'report'}
        title={w.t('tutor.report')}
        onClose={() => setSheet(null)}
        onSend={(reason) => void session.api.post(`/v1/tutoring/offers/${o.id}/report`, { reason }).then((r) => { setSheet(null); setNote({ words: r.ok ? w.t('now.reported') : tutorProblem(w, r)!, ok: r.ok }); })}
      />
      <AppSheet open={sheet === 'stop'} title={w.t('tutor.stop')} onClose={() => setSheet(null)} testID="tutor-stop-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('tutor.stopSure')}</Text>
          <Button fullWidth variant="destructive" icon="close" label={w.t('tutor.stop')} loading={busy} onPress={() => { setBusy(true); void session.api.del(`/v1/tutoring/offers/${o.id}`).then((r) => { setBusy(false); setSheet(null); if (r.ok) nav.back(); else setNote({ words: tutorProblem(w, r)!, ok: false }); }); }} testID="tutor-stop-yes" />
        </View>
      </AppSheet>
      {words.sheet(() => o.about)}
    </Page>
  );
}

export function TutorLesson({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [id] = useState(chosenLesson);
  const [l, setLesson] = useState<LessonView | null>(null);
  const [gone, setGone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'move' | 'cancel' | 'report'>(null);
  const [times, setTimes] = useState<string[] | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [after, setAfter] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [inRoom, setInRoom] = useState(false);
  const load = useCallback(async (quiet = false) => {
    if (!id) return setGone(true);
    const r = await session.api.get<{ lesson: LessonView }>(`/v1/tutoring/lessons/${id}`);
    if (r.ok) {
      setLesson(r.data.lesson);
      return setProblem(null);
    }
    if (r.kind !== 'offline' && r.status === 404) return setGone(true);
    if (!quiet) setProblem(tutorProblem(w, r));
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  // A room opens on its own: looked at again every half minute while the page is open.
  useEffect(() => {
    const t = setInterval(() => void load(true), 30_000);
    return () => clearInterval(t);
  }, [load]);
  const theirs = l ? (l.youTeach ? l.wish : l.after) : null;
  const words = useShopWords(l && theirs ? `/v1/tutoring/lessons/${l.id}` : null, theirs ?? '');
  if (!l || gone)
    return (
      <Page testID="screen-learn.tutor-lesson">
        <Padded>{gone ? <Banner tone="info" icon="learn" message={w.t('tutor.lessonGone')} testID="lesson-gone" /> : problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="lesson-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const name = personName(w, l.with);
  const act = async (what: string, call: () => Promise<{ ok: true; data: { lesson?: LessonView } } | { ok: false; kind?: string; message?: string | null }>, done?: string) => {
    setBusy(what);
    setNote(null);
    setProblem(null);
    const r = await call();
    setBusy(null);
    setSheet(null);
    if (!r.ok) {
      setProblem(tutorProblem(w, r));
      void load(true);
      return false;
    }
    if (r.data.lesson) setLesson(r.data.lesson);
    if (done) setNote(done);
    return true;
  };
  const enter = () => void act('enter', () => session.api.post<object>(`/v1/tutoring/lessons/${l.id}/${l.youTeach ? 'start' : 'enter'}`)).then((ok) => ok && setInRoom(true));
  const askMove = () => {
    setSheet('move');
    setAt(null);
    setTimes(null);
    void session.api.get<{ times: string[] }>(`/v1/tutoring/lessons/${l.id}/times`).then((r) => {
      setTimes(r.ok ? r.data.times : []);
      if (!r.ok) setProblem(tutorProblem(w, r));
    });
  };
  /** Whether cancelling now still brings the money back. The server decides; this only says it beforehand. */
  const inTime = !l.orderId || Boolean(l.backUntil && new Date(l.backUntil) > new Date());
  const open = l.live || l.canOpen;
  const state = l.cancelled ? w.t(l.cancelled === (l.youTeach ? 'tutor' : 'learner') ? 'tutor.youCancelled' : l.cancelled === 'yuhshi' ? 'tutor.cancelled' : 'tutor.theyCancelled', { name }) : l.live ? w.t('events.liveNow') : l.happened ? w.t('explore.finished') : null;
  return (
    <Page testID="screen-learn.tutor-lesson">
      <Padded>
        <View style={{ gap: space.md }}>
          <View style={{ gap: space.xs }}>
            <Text variant="heading.section" accessibilityRole="header" testID="lesson-when">{lessonWhen(w, l.startsAt)}</Text>
            <Text variant="body.secondary" tone="secondary">{facts([state, w.t('learn.minutes', { n: w.number(l.minutes) }), w.t('explore.timesZone', { zone: zoneName() })])}</Text>
          </View>
          <Text variant="body.primary" style={{ fontWeight: '600' }} {...AUTO}>{isolate(l.title)}</Text>
          <PersonLine person={l.with} detail={facts([w.t(l.youTeach ? 'tutor.learner' : 'tutor.tutor'), nameLine(l.with)])} />
          {note ? <Banner tone="success" icon="check" message={note} testID="lesson-note" /> : null}
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="lesson-problem" /> : null}
          {l.cancelled || l.happened ? null : open ? (
            <>
              <Button fullWidth icon="live" label={w.t(l.youTeach ? (l.live ? 'explore.backIn' : 'explore.openRoom') : 'tutor.goIn')} loading={busy === 'enter'} onPress={enter} testID="lesson-go-in" />
              <Text variant="body.secondary" tone="secondary" testID="lesson-seen">{w.t('tutor.seen', { name })}</Text>
            </>
          ) : <Text variant="body.secondary" tone="secondary" testID="lesson-opens">{l.youTeach ? w.t('explore.opensAt', { minutes: w.number(E.hostOpensMinutesBefore) }) : w.t('tutor.opensSoon', { name })}</Text>}
          {l.wish ? (
            <View style={{ gap: space.xs }} testID="lesson-wish">
              <Text variant="heading.card" accessibilityRole="header">{w.t(l.youTeach ? 'tutor.wishOf' : 'tutor.wishYours', { name })}</Text>
              <Text variant="body.primary" {...AUTO}>{isolate(l.youTeach ? words.say(l.id, 'words', l.wish) : l.wish)}</Text>
              {l.youTeach ? words.line(l.id) : null}
            </View>
          ) : null}
          {l.youTeach && (l.happened || l.live) ? (
            <View style={{ gap: space.md }}>
              <TextField label={w.t('tutor.after')} hint={w.t('tutor.afterHint', { name })} value={after ?? l.after ?? ''} onChangeText={setAfter} maxLength={T.words.afterMax} multiline counter testID="lesson-after" />
              <Button fullWidth variant="secondary" label={w.t('learn.save')} needs={[needChange(w, after !== null && after !== (l.after ?? ''))]} loading={busy === 'after'} onPress={() => void act('after', () => session.api.put<{ lesson: LessonView }>(`/v1/tutoring/lessons/${l.id}/after`, { after: after ?? '' }), w.t('tutor.afterSaved', { name }))} testID="lesson-after-save" />
            </View>
          ) : !l.youTeach && l.after ? (
            <View style={{ gap: space.xs }} testID="lesson-practise">
              <Text variant="heading.card" accessibilityRole="header">{w.t('tutor.after')}</Text>
              <Text variant="body.primary" {...AUTO}>{isolate(words.say(l.id, 'words', l.after))}</Text>
              {words.line(l.id)}
            </View>
          ) : null}
        </View>
      </Padded>
      <Section>
        {l.cancelled || l.happened || l.live ? null : <DontMiss thing={{ kind: 'lesson', subject: l.id, starts: l.startsAt }} />}
        {l.youTeach ? null : <Row icon="learn" title={w.t(l.happened || l.cancelled ? 'tutor.again' : 'tutor.page')} onPress={() => openTutor(nav, l.offerId)} testID="lesson-tutor" />}
        {l.orderId ? <Row icon="wallet" title={w.t('learn.yourOrder')} detail={w.t('learn.orderHint')} onPress={() => openOrder(nav, l.orderId!)} testID="lesson-order" /> : null}
        {l.changeable && !l.youTeach ? <Row icon="events" title={w.t('tutor.move')} onPress={askMove} testID="lesson-move" /> : null}
        {l.changeable ? <Row icon="close" title={w.t('tutor.cancel')} onPress={() => setSheet('cancel')} danger testID="lesson-cancel" /> : null}
        <Row icon="report" title={w.t('tutor.reportName', { name })} onPress={() => setSheet('report')} danger testID="lesson-report" />
      </Section>
      <AppSheet open={sheet === 'move'} title={w.t('tutor.move')} onClose={() => setSheet(null)} testID="lesson-move-sheet">
        <View style={{ gap: space.md }}>
          {times === null ? <Skeleton shape="list" rows={2} /> : times.length ? (
            <>
              <PickTime times={times} value={at} onChange={setAt} />
              {l.orderId ? <Text variant="meta.footnote" tone="secondary">{w.t('tutor.moveMoney')}</Text> : null}
              <Button fullWidth label={w.t('tutor.move')} needs={[need(!!at, w.t('need.lessonTime'))]} loading={busy === 'move'} onPress={() => void act('move', () => session.api.post<{ lesson: LessonView }>(`/v1/tutoring/lessons/${l.id}/move`, { startsAt: at }), w.t('explore.moved', { when: lessonWhen(w, at!) }))} testID="lesson-move-yes" />
            </>
          ) : <Text variant="body.primary" testID="lesson-move-none">{w.t('tutor.noTimes', { name })}</Text>}
        </View>
      </AppSheet>
      <AppSheet open={sheet === 'cancel'} title={w.t('tutor.cancel')} onClose={() => setSheet(null)} testID="lesson-cancel-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary" testID="lesson-cancel-money">{l.youTeach ? w.t(l.paid ? 'tutor.cancelTutorPaid' : 'tutor.cancelTutor', { name }) : !l.orderId ? w.t('tutor.cancelFree', { name }) : inTime ? w.t('explore.backUntil', { when: lessonWhen(w, l.backUntil!) }) : w.t('explore.backOver')}</Text>
          {!l.youTeach && !inTime ? <Button fullWidth variant="secondary" icon="events" label={w.t('tutor.move')} onPress={askMove} testID="lesson-cancel-move" /> : null}
          <Button fullWidth variant="destructive" icon="close" label={w.t(!l.youTeach && !inTime ? 'tutor.cancelAnyway' : 'tutor.cancel')} loading={busy === 'cancel'} onPress={() => void act('cancel', () => session.api.post<{ lesson: LessonView }>(`/v1/tutoring/lessons/${l.id}/cancel`, inTime ? {} : { noMoney: true }))} testID="lesson-cancel-yes" />
        </View>
      </AppSheet>
      <ReportSheet
        open={sheet === 'report'}
        title={w.t('tutor.reportName', { name })}
        onClose={() => setSheet(null)}
        onSend={(reason) => void act('report', () => session.api.post<object>(`/v1/tutoring/lessons/${l.id}/report`, { reason, target: l.with.userId }), w.t('now.reported'))}
      />
      {words.sheet(() => theirs ?? '')}
      {inRoom ? (
        <HeldRoom
          eventId={l.id}
          title={l.title}
          base={`/v1/tutoring/lessons/${l.id}`}
          kind="room"
          onDone={(how) => {
            setInRoom(false);
            setNote(how === 'report' ? w.t('now.reported') : how === 'block' ? w.t('now.blocked') : null);
            void load();
          }}
        />
      ) : null}
    </Page>
  );
}
