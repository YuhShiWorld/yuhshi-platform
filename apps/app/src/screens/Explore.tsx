/**
 * YuhExplore (registers/explore.v1.json): live, small group experiences hosted by people from where they live. What is
 * coming up, what you booked and what you host; one page per experience with its times. Every time is in the reader's
 * own time zone. No public numbers: a full time says so in words; only the host sees who booked.
 */
import { PersonDoor } from '../components/PersonDoor';
import { DontMiss } from '../components/DontMiss';
import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { creatorShares } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { events as E } from '@yuhshi/registers/events';
import { explore as X } from '@yuhshi/registers/explore';
import { pickedOk } from '@yuhshi/registers/media';
import { iconSize, parts, space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, Check, Choice, EmptyState, Flag, Icon, Row, Skeleton, Text, threadHue, useTheme } from '@yuhshi/ui';
import { BringButton } from '../components/BringHost';
import { HeldRoom } from '../calls/held';
import { ShopButton } from '../components/ShopButton';
import { useApp } from '../context';
import { AdSlot } from '../components/AdSlot';
import { adSpots } from '@yuhshi/registers/ads';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { languageName } from '../components/HopChoices';
import { facts, LearnCard, teacherName, usePrice } from '../components/LessonCard';
import { PictureImage } from '../components/Still';
import { momentOf, whenFrom, WhenFields, zoneName, type When } from '../components/WhenFields';
import { editPhoto } from '../create/host';
import { chosenExperience, editExperience, openExperience, placeAsked, type ExperienceView, type SessionView } from '../explore-bus';
import { languageOptions, placeOptions } from '../lists';
import { openOrder } from '../market';
import { buy } from '../pay';
import { watchChooser } from '../pick-file';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';
import { needChoice } from '../needs';

const ANY = '__any';
const AUTO = { dir: 'auto' } as object;
type View3 = 'open' | 'booked' | 'hosting';
type Filters = { kind: string; place: string; language: string };
const NO_FILTER: Filters = { kind: ANY, place: ANY, language: ANY };
// Kept while YuhShi is open, so Back from an experience returns to the same list.
let kept: { view: View3; filters: Filters } = { view: 'open', filters: NO_FILTER };
type ReasonId = (typeof safety.reasons)[number]['id'];
type Said = { ok: boolean; kind?: string; message?: string | null };

/** "Sat 27 Dec, 19:00", on this device's own clock. */
const whenSaid = (w: { date: (d: string, o?: Intl.DateTimeFormatOptions) => string }, at: string) => w.date(at, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const coverOf = (x: ExperienceView, width: number, v = 0) => `/v1/explore/experiences/${x.id}/cover?w=${width}${v ? `&v=${v}` : ''}`;

export function ExperienceCard({ x, nav }: { x: ExperienceView; nav: Navigate }) {
  const { w } = useApp();
  const price = usePrice();
  const next = x.sessions.find((s) => !s.cancelled && !s.ended);
  const when = next ? (next.live ? w.t('events.liveNow') : whenSaid(w, next.startsAt)) : w.t(x.sessions.some((s) => s.cancelled) ? 'explore.cancelled' : 'explore.noTimes');
  const details = facts([w.t(`explore.kind.${x.kind}` as WordKey), x.language ? languageName(x.language, w.lang) : null, x.priceCents ? price(x.priceCents, x.youHost) : w.t('learn.free')]);
  const state = next?.booked ? w.t('explore.booked') : x.youHost && next ? w.tn('explore.bookedCount', next.guests?.length ?? 0) : x.sessions.length && x.sessions.every((s) => s.full) ? w.t('explore.full') : null;
  const minutes = w.t('learn.minutes', { n: w.number(x.minutes) });
  return (
    <LearnCard
      picture={x.cover ? coverOf(x, 360) : null}
      icon="map"
      corner={minutes}
      progress={0}
      title={x.title}
      by={x.youHost ? null : x.host}
      details={details}
      rating={null}
      note={<Text variant="meta.footnote" style={{ fontWeight: '600' }}>{facts([when, state])}</Text>}
      label={[x.title, x.host && !x.youHost ? teacherName(w, x.host) : null, when, minutes, details, state].filter(Boolean).join('. ')}
      onPress={() => openExperience(nav, x.id)}
      testID={`experience-${x.id}`}
    />
  );
}

export function ExploreHome({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [start] = useState(() => {
    const from = placeAsked();
    return from ? { view: 'open' as View3, filters: { ...NO_FILTER, place: from } } : kept;
  });
  const [view, setView] = useState<View3>(start.view);
  const [filters, setFilters] = useState<Filters>(start.filters);
  const [filtering, setFiltering] = useState(false);
  const [list, setList] = useState<ExperienceView[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  kept = { view, filters };
  useEffect(() => {
    let live = true;
    setList(null);
    setProblem(null);
    const q = new URLSearchParams(view === 'open' ? Object.entries(filters).filter(([, v]) => v !== ANY) : [['view', view]]).toString();
    void session.api.get<{ experiences: ExperienceView[] }>(`/v1/explore/experiences${q && `?${q}`}`).then(async (r) => {
      if (!live) return;
      if (r.ok) {
        setList(r.data.experiences);
        // What you booked stays readable with no connection: its time is what matters.
        if (view === 'booked') void session.keep('explore-booked', { experiences: r.data.experiences });
        return;
      }
      setProblem(r.kind === 'offline' ? w.t('explore.offline') : (r.message ?? w.t('common.somethingWrong')));
      const last = view === 'booked' ? await session.kept<{ experiences: ExperienceView[] }>('explore-booked') : null;
      if (live) setList(last?.experiences ?? []);
    });
    return () => { live = false; };
  }, [view, filters, round, session, w]);
  const set = (f: Partial<Filters>) => setFilters((old) => ({ ...old, ...f }));
  const chosen = facts([filters.kind === ANY ? null : w.t(`explore.kind.${filters.kind}` as WordKey), filters.place === ANY ? null : w.country(filters.place), filters.language === ANY ? null : languageName(filters.language, w.lang)]);
  const empty = view === 'open' ? (chosen ? 'noneFiltered' : 'none') : view === 'booked' ? 'noneBooked' : 'noneHosting';
  return (
    <Page testID="screen-explore.home">
      <Padded>
        <Text variant="body.secondary" tone="secondary" style={{ fontWeight: '600' }}>{w.t('explore.about')}</Text>
        <Choice<View3>
          order={{ fixed: 'steps' }}
          label={w.t('events.show')}
          value={view}
          onChange={setView}
          options={[{ value: 'open', label: w.t('explore.view.open') }, { value: 'booked', label: w.t('explore.view.booked') }, { value: 'hosting', label: w.t('explore.view.hosting') }]}
          flush
          testID="explore-view"
        />
        {view === 'open' ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button size="sm" variant="secondary" icon="filters" label={chosen || w.t('learn.filter')} accessibilityLabel={chosen ? w.t('learn.filterSaid', { chosen }) : w.t('learn.filter')} onPress={() => setFiltering(true)} testID="explore-filter" />
            {chosen ? <Button size="sm" variant="ghost" icon="close" label={w.t('learn.filterClear')} onPress={() => setFilters(NO_FILTER)} testID="explore-filter-clear" /> : null}
          </View>
        ) : null}
        {view === 'open' ? <Row flush icon="photo" title={w.t('exb.title')} detail={w.t('exb.short')} onPress={() => nav.open('explore.exhibitions')} testID="open-exhibitions" /> : null}
        {view === 'hosting' ? (
          <>
            {snap.me && !snap.me.ageChecked ? <Banner tone="info" icon="safety" message={w.t('learn.ageFirst')} action={{ label: w.t('age.title'), onPress: () => nav.open('settings.age-check') }} testID="explore-age" /> : null}
            <Button fullWidth icon="add" label={w.t('explore.host')} onPress={() => editExperience(nav, null)} testID="explore-host" />
            <Text variant="meta.footnote" tone="secondary">{w.t('explore.hostHint', { count: w.number(X.group.max) })}</Text>
          </>
        ) : null}
        {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => setRound((n) => n + 1) }} testID="explore-problem" /> : null}
        {list === null ? <Skeleton shape="list" rows={4} /> : null}
      </Padded>
      {list && !list.length && !problem ? (
        <EmptyState
          kind="first-use"
          icon="map"
          title={w.t(`explore.${empty}` as WordKey)}
          body={w.t(`explore.${empty}Body` as WordKey)}
          {...(empty === 'none' ? { action: { label: w.t('explore.host'), onPress: () => editExperience(nav, null) } } : {})}
          testID="explore-none"
        />
      ) : null}
      {list?.length ? <Padded><View>{list.map((x, k) => [
        // One promoted experience after the first (registers/ads.v1.json places.explore).
        adSpots('explore', list.length).includes(k) ? <View key="ad" style={{ paddingVertical: space.sm, width: '100%', minWidth: 0 }}><AdSlot nav={nav} place="explore" near={list[k - 1]?.title ?? null} /></View> : null,
        <ExperienceCard key={x.id} x={x} nav={nav} />,
      ])}</View></Padded> : null}
      <AppSheet open={filtering} title={w.t('learn.filter')} onClose={() => setFiltering(false)} testID="explore-filter-sheet">
        <View style={{ gap: space.md }}>
          <Choice first={[ANY]} label={w.t('explore.kind')} value={filters.kind} onChange={(kind) => set({ kind })} options={[{ value: ANY, label: w.t('explore.anyKind') }, ...X.kinds.map((k) => ({ value: k, label: w.t(`explore.kind.${k}` as WordKey) }))]} layout="menu" flush testID="explore-kind" />
          <Choice first={[ANY]} label={w.t('world.from')} value={filters.place} onChange={(p) => set({ place: p })} options={[{ value: ANY, label: w.t('world.everywhere') }, ...placeOptions(w, w.lang)]} layout="menu" search={{ label: w.t('country.search'), empty: (query) => w.t('country.noResults', { query }) }} flush testID="explore-place" />
          <Choice first={[ANY]} label={w.t('events.about.language')} value={filters.language} onChange={(language) => set({ language })} options={[{ value: ANY, label: w.t('events.noLanguage') }, ...languageOptions(w.lang)]} layout="menu" search={{ label: w.t('events.languageSearch'), empty: (query) => w.t('country.noResults', { query }) }} flush testID="explore-language" />
          <Button fullWidth label={w.t('learn.showResults')} onPress={() => setFiltering(false)} testID="explore-filter-done" />
        </View>
      </AppSheet>
    </Page>
  );
}

type SheetName = null | 'place' | 'late' | 'move' | 'hosted' | 'time' | 'cancel' | 'stop' | 'report';

export function ExperiencePage({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const price = usePrice();
  const [id] = useState(chosenExperience);
  const [x, setX] = useState<ExperienceView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetName>(null);
  const [about, setAbout] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [inRoom, setInRoom] = useState<string | null>(null);
  const [when, setWhen] = useState<When>({ day: null, time: null });
  const [whenError, setWhenError] = useState<string>();
  const [coverAt, setCoverAt] = useState(1);
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [alsoBlock, setAlsoBlock] = useState(false);
  const words = useCallback((r: Said) => (r.kind === 'offline' ? w.t('explore.offline') : (r.message ?? w.t('common.somethingWrong'))), [w]);
  const load = useCallback(async (quiet = false) => {
    if (!id) return setProblem(w.t('explore.gone'));
    const r = await session.api.get<{ experience: ExperienceView }>(`/v1/explore/experiences/${id}`);
    if (r.ok) {
      setX(r.data.experience);
      setProblem(null);
    } else if (!quiet) setProblem(words(r));
  }, [id, session, w, words]);
  useEffect(() => void load(), [load]);
  // A room opens on its own: looked at again every half minute while the page is open.
  useEffect(() => {
    const t = setInterval(() => void load(true), 30_000);
    return () => clearInterval(t);
  }, [load]);
  /** Sends one thing and shows what came of it. */
  const act = async (what: string, call: () => Promise<Said & { data?: { experience?: ExperienceView } }>, done?: string) => {
    setBusy(what);
    setNote(null);
    setProblem(null);
    const r = await call();
    setBusy(null);
    if (!r.ok) {
      setProblem(words(r));
      setSheet(null);
      return false;
    }
    if (r.data?.experience) setX(r.data.experience);
    else await load(true);
    if (done) setNote(done);
    setSheet(null);
    return true;
  };
  if (!x)
    return (
      <Page testID="screen-explore.experience">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="experience-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const own = x.youHost;
  const name = teacherName(w, x.host);
  const s = x.sessions.find((q) => q.id === about) ?? null;
  const open = (q: SessionView, which: SheetName) => {
    setAbout(q.id);
    setSheet(which);
  };
  const enter = (q: SessionView) => void act(`enter-${q.id}`, () => session.api.post(`/v1/explore/sessions/${q.id}/${own ? 'start' : 'enter'}`)).then((ok) => ok && setInRoom(q.id));
  const ahead = x.sessions.filter((q) => !q.cancelled && !q.ended);
  const mine = ahead.find((q) => q.booked);
  // A room that is open, or that the host can open now: the one main thing to do, above everything else.
  const now = ahead.find((q) => !q.removed && (own ? q.live || q.canOpen : q.live && q.booked));
  const chooseCover = async () => {
    setProblem(null);
    const stop = Platform.OS === 'web' ? watchChooser(() => setProblem(w.t('comments.filesBlocked'))) : () => {};
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    stop();
    const a = picked.canceled ? null : picked.assets[0];
    if (!a) return;
    const named = { type: a.mimeType ?? null, name: a.fileName ?? a.uri.split('?')[0]!.split('/').pop() ?? null };
    if ((a.mimeType || a.fileName) && !pickedOk('photo', named)) return setProblem(w.t('turn.photoWrongType'));
    let from = a.uri;
    try {
      if (Math.max(a.width, a.height) > 2048 || /hei[cf]/i.test(`${named.type ?? ''} ${named.name ?? ''}`)) from = (await manipulateAsync(a.uri, Math.max(a.width, a.height) > 2048 ? [{ resize: a.width >= a.height ? { width: 2048 } : { height: 2048 } }] : [], { compress: 0.92, format: SaveFormat.JPEG })).uri;
    } catch {
      return setProblem(w.t('turn.photoWrongType'));
    }
    const edited = await editPhoto(from, 'thumbnailWide');
    if (!edited) return;
    setBusy('cover');
    const r = await session.api.post<{ status: string; reason?: string }>(`/v1/explore/experiences/${x.id}/cover`, { data: edited });
    setBusy(null);
    if (!r.ok) return setProblem(words(r));
    if (r.data.status === 'refused') return setProblem(w.t(`turn.refused.${r.data.reason === 'contact-details' || r.data.reason === 'payment-details' ? r.data.reason : 'other'}` as WordKey));
    if (r.data.status !== 'shown') setNote(w.t('thumbnail.checking'));
    setCoverAt((n) => n + 1);
    void load(true);
  };
  const saveTime = async () => {
    const startsAt = momentOf(when);
    if (!startsAt) return setWhenError(w.t('events.chooseWhen'));
    setBusy('time');
    const r = about ? await session.api.put<{ experience: ExperienceView }>(`/v1/explore/sessions/${about}`, { startsAt }) : await session.api.post<{ experience: ExperienceView }>(`/v1/explore/experiences/${x.id}/sessions`, { startsAt });
    setBusy(null);
    if (!r.ok) return setWhenError(words(r));
    setX(r.data.experience);
    setSheet(null);
  };
  const askTime = (q: SessionView | null) => {
    setAbout(q?.id ?? null);
    setWhen(whenFrom(q?.startsAt ?? null));
    setWhenError(undefined);
    setSheet('time');
  };
  const stateOf = (q: SessionView) => (q.moneyBack ? w.t('explore.moneyBack') : q.cancelled ? w.t('explore.cancelled') : q.ended ? w.t('explore.finished') : q.removed ? w.t('explore.removed') : q.live ? w.t('events.liveNow') : own ? w.tn('explore.bookedCount', q.guests?.length ?? 0) : q.booked ? w.t('explore.booked') : q.full ? w.t('explore.full') : w.t('explore.hasRoom'));
  const pay = async (q: SessionView) => {
    setBusy(`buy-${q.id}`);
    setNote(null);
    setProblem(null);
    const how = await buy({ kind: 'ticket', id: q.id });
    setBusy(null);
    if (how !== 'closed') setNote(w.t(how === 'paid' ? 'explore.bookedNote' : 'learn.payWaiting'));
    await load(true);
  };
  const giveUp = (q: SessionView, noMoney = false) => void act('give', () => session.api.post(`/v1/explore/sessions/${q.id}/book`, { on: false, ...(noMoney ? { noMoney } : {}) }), w.t(q.orderId && !noMoney ? 'explore.gaveUpPaid' : 'explore.gaveUp'));
  /** Whether giving this place up now still brings the money back. The server decides; this only says it beforehand. */
  const inTime = (q: SessionView) => !q.orderId || (Boolean(q.backUntil) && new Date(q.backUntil!) > new Date());
  /** The one thing to do about a time, small beside it; the rest is a tap away. */
  const doing = (q: SessionView) => {
    if (q.cancelled || q.ended || q.removed) return null;
    if (own || q.booked) return null;
    if (q.full || q.live || x.closed) return null;
    if (x.priceCents) return <Button size="sm" variant={mine ? 'secondary' : 'primary'} label={w.t('learn.buy')} accessibilityLabel={w.t('explore.buySaid', { when: whenSaid(w, q.startsAt) })} loading={busy === `buy-${q.id}`} onPress={() => void pay(q)} testID={`time-buy-${q.id}`} />;
    return <Button size="sm" variant={mine ? 'secondary' : 'primary'} label={w.t('explore.book')} accessibilityLabel={w.t('explore.bookSaid', { when: whenSaid(w, q.startsAt) })} loading={busy === `book-${q.id}`} onPress={() => void act(`book-${q.id}`, () => session.api.post(`/v1/explore/sessions/${q.id}/book`), w.t('explore.bookedNote'))} testID={`time-book-${q.id}`} />;
  };
  return (
    <Page testID="screen-explore.experience">
      <Padded>
        {x.cover ? (
          <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: parts.home.cardRadius, overflow: 'hidden' }} testID="experience-cover">
            <PictureImage path={coverOf(x, 720, coverAt)} />
          </View>
        ) : null}
        <Text variant="heading.section" accessibilityRole="header" {...AUTO} testID="experience-title">{x.title}</Text>
        <Text variant="body.secondary" tone="secondary" testID="experience-facts">{facts([w.t(`explore.kind.${x.kind}` as WordKey), x.language ? languageName(x.language, w.lang) : null, w.t('learn.minutes', { n: w.number(x.minutes) }), w.t('explore.group', { count: w.number(x.groupSize) }), x.priceCents ? w.t('explore.perPlace', { price: price(x.priceCents, own) }) : w.t('learn.free')])}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <PersonDoor person={x.host}><Avatar name={name} size={parts.thread.avatar} hue={threadHue(x.host?.userId)} /></PersonDoor>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="body.primary" style={{ fontWeight: '600' }} testID="experience-host">{name}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs }}>
              {x.place ? <><Text variant="meta.footnote" tone="secondary" style={{ flexShrink: 1 }}>{w.country(x.place)}</Text><Flag code={x.place} size={iconSize.xs} /></> : x.host?.username ? <Text variant="meta.footnote" tone="secondary">{isolate(`@${x.host.username}`)}</Text> : null}
            </View>
          </View>
        </View>
        {x.host ? <View style={{ flexDirection: 'row' }}><ShopButton userId={x.host.userId} nav={nav} /></View> : null}
        {note ? <Banner tone="success" icon="check" message={note} testID="experience-note" /> : null}
        {problem ? <Banner tone="info" icon="offline" message={problem} testID="experience-problem" /> : null}
        {x.closed ? <Banner tone="info" icon="time-capsule" message={w.t('explore.closed')} testID="experience-closed" /> : x.priceCents ? <Text variant="meta.footnote" tone="secondary" testID="experience-paying">{own ? w.t('explore.payHost', { share: w.number(creatorShares.explore, { style: 'percent' }) }) : w.t('explore.payGuest', { price: price(x.priceCents), hours: w.number(X.paid.moneyBackHoursBefore), after: w.number(X.paid.moneyBackHoursAfterBooking, { style: 'unit', unit: 'hour', unitDisplay: 'long' }) })}</Text> : null}
        {now ? <Button fullWidth icon="live" label={w.t(!own ? 'explore.join' : now.live ? 'explore.backIn' : 'explore.openRoom')} loading={busy === `enter-${now.id}`} onPress={() => enter(now)} testID={`time-${own ? 'open' : 'join'}-${now.id}`} /> : null}
        {own && !x.closed ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button size="sm" variant="secondary" icon="edit" label={w.t('explore.edit')} onPress={() => editExperience(nav, x)} testID="experience-edit" />
            <Button size="sm" variant="secondary" icon="photo" label={w.t(x.cover ? 'events.coverChange' : 'events.coverAdd')} loading={busy === 'cover'} onPress={() => void chooseCover()} testID="experience-cover-choose" />
            {x.cover ? <Button size="sm" variant="secondary" icon="delete" label={w.t('events.coverRemove')} onPress={() => void act('uncover', () => session.api.del(`/v1/explore/experiences/${x.id}/cover`))} testID="experience-cover-remove" /> : null}
            <BringButton kind="experience" id={x.id} title={x.title} />
          </View>
        ) : null}
      </Padded>
      <Section title={w.t('explore.times')} hint={w.t('explore.timesZone', { zone: zoneName() })}>
        {x.sessions.map((q) => {
          const more = own ? !q.cancelled && !q.ended : q.booked && !q.cancelled && !q.ended;
          return <Row key={q.id} icon={q.cancelled || q.removed ? 'close' : q.live ? 'live' : q.booked ? 'check' : 'events'} title={whenSaid(w, q.startsAt)} detail={stateOf(q)} trailing={doing(q) ?? undefined} {...(more ? { onPress: () => open(q, own ? 'hosted' : 'place') } : q.orderId ? { onPress: () => openOrder(nav, q.orderId!) } : {})} testID={`time-${q.id}`} />;
        })}
        {!x.sessions.length ? <Row icon="events" title={w.t('explore.noTimes')} testID="time-none" /> : null}
        {own && !x.closed ? <Row icon="add" title={w.t('explore.addTime')} onPress={() => askTime(null)} action testID="time-add" /> : null}
      </Section>
      {mine && x.reminds ? <Padded><Text variant="meta.footnote" tone="secondary" testID="experience-reminds">{w.t('explore.reminds')}</Text></Padded> : null}
      {x.about ? <Padded><Text variant="body.primary" {...AUTO} testID="experience-about">{x.about}</Text></Padded> : null}
      {x.ready.length ? (
        <Padded>
          <View style={{ gap: space.sm }} testID="experience-ready">
            <Text variant="heading.card" accessibilityRole="header">{w.t('explore.ready')}</Text>
            {x.ready.map((r, k) => (
              <View key={k} style={{ flexDirection: 'row', gap: space.sm }}>
                <Icon name="check" size={iconSize.sm} color={colors.state.success.text} />
                <Text variant="body.primary" style={{ flex: 1 }} {...AUTO}>{r}</Text>
              </View>
            ))}
          </View>
        </Padded>
      ) : null}
      {own ? null : <Padded><Text variant="body.secondary" tone="secondary" testID="experience-how">{w.t('explore.how')}</Text></Padded>}
      {own && x.closed ? null : (
        <Section>
          {own ? <Row icon="close" title={w.t('explore.stop')} onPress={() => setSheet('stop')} danger testID="experience-stop" /> : <Row icon="report" title={w.t('explore.report')} onPress={() => setSheet('report')} danger testID="experience-report" />}
        </Section>
      )}

      <AppSheet open={sheet === 'place' && Boolean(s)} title={w.t('explore.yourPlace')} onClose={() => setSheet(null)} testID="place-sheet">
        {s ? (
          <View style={{ gap: space.md }}>
            <Text variant="body.primary" testID="place-when">{whenSaid(w, s.startsAt)}</Text>
            {s.live ? <Button fullWidth icon="live" label={w.t('explore.join')} loading={busy === `enter-${s.id}`} onPress={() => enter(s)} testID="place-join" /> : (
              <>
                <Text variant="body.secondary" tone="secondary">{w.t('explore.opensSoon')}</Text>
                <DontMiss thing={{ kind: 'experience', subject: s.id, starts: s.startsAt }} />
                <Button fullWidth variant="secondary" icon="events" label={w.t('explore.move')} onPress={() => setSheet('move')} testID="place-move" />
                {s.orderId ? <Text variant="body.secondary" tone="secondary" testID="place-money">{inTime(s) ? w.t('explore.backUntil', { when: whenSaid(w, s.backUntil!) }) : w.t('explore.backOver')}</Text> : null}
                <Button fullWidth variant="destructive" icon="close" label={w.t(s.orderId && inTime(s) ? 'explore.giveUpPaid' : 'explore.giveUp')} loading={busy === 'give'} onPress={() => (inTime(s) ? giveUp(s) : setSheet('late'))} testID="place-give-up" />
              </>
            )}
            {s.orderId ? <Row icon="wallet" title={w.t('learn.yourOrder')} detail={w.t('learn.orderHint')} onPress={() => { setSheet(null); openOrder(nav, s.orderId!); }} testID="place-order" /> : null}
          </View>
        ) : null}
      </AppSheet>
      <AppSheet open={sheet === 'late' && Boolean(s)} title={w.t('explore.giveUp')} onClose={() => setSheet(null)} testID="late-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('explore.giveUpSure')}</Text>
          <Text variant="body.secondary" tone="secondary">{w.t('explore.backOver')}</Text>
          <Button fullWidth variant="secondary" icon="events" label={w.t('explore.move')} onPress={() => setSheet('move')} testID="late-move" />
          <Button fullWidth variant="destructive" icon="close" label={w.t('explore.giveUpAnyway')} loading={busy === 'give'} onPress={() => s && giveUp(s, true)} testID="late-yes" />
        </View>
      </AppSheet>
      <AppSheet open={sheet === 'move' && Boolean(s)} title={w.t('explore.move')} onClose={() => setSheet(null)} testID="move-sheet">
        {ahead.filter((q) => q.id !== s?.id && !q.booked && !q.full && !q.live).map((q) => (
          <Row key={q.id} icon="events" title={whenSaid(w, q.startsAt)} onPress={() => void act('move', () => session.api.post(`/v1/explore/sessions/${s!.id}/move`, { to: q.id }), w.t('explore.moved', { when: whenSaid(w, q.startsAt) }))} action testID={`move-${q.id}`} />
        ))}
        {ahead.every((q) => q.id === s?.id || q.booked || q.full || q.live) ? <Text variant="body.secondary" tone="secondary" testID="move-none">{w.t('explore.noOther')}</Text> : null}
      </AppSheet>
      <AppSheet open={sheet === 'hosted' && Boolean(s)} title={s ? whenSaid(w, s.startsAt) : ''} onClose={() => setSheet(null)} testID="hosted-sheet">
        {s ? (
          <View style={{ gap: space.md }}>
            {s.live || s.canOpen ? <Button fullWidth icon="live" label={w.t(s.live ? 'explore.backIn' : 'explore.openRoom')} loading={busy === `enter-${s.id}`} onPress={() => enter(s)} testID="hosted-open" /> : <Text variant="body.secondary" tone="secondary">{w.t('explore.opensAt', { minutes: w.number(E.hostOpensMinutesBefore) })}</Text>}
            <View>
              <Text variant="heading.card" accessibilityRole="header">{w.t('explore.whoBooked')}</Text>
              <Text variant="meta.footnote" tone="secondary">{w.t(s.guests?.length ? 'explore.onlyYou' : 'explore.nobody')}</Text>
            </View>
            {s.guests?.map((g) => <Row key={g.userId} leading={<PersonDoor person={g} inside><Avatar name={teacherName(w, g)} size={parts.thread.avatar} hue={threadHue(g.userId)} /></PersonDoor>} title={teacherName(w, g)} detail={g.username ? isolate(`@${g.username}`) : undefined} trailing={g.country ? <Flag code={g.country} size={20} /> : undefined} testID={`guest-${g.userId}`} />)}
            {s.live ? null : (
              <>
                <DontMiss thing={{ kind: 'experience', subject: s.id, starts: s.startsAt }} />
                <Button fullWidth variant="secondary" icon="events" label={w.t('explore.changeTime')} onPress={() => askTime(s)} testID="hosted-change" />
                <Button fullWidth variant="destructive" icon="close" label={w.t('explore.cancelTime')} onPress={() => setSheet('cancel')} testID="hosted-cancel" />
              </>
            )}
          </View>
        ) : null}
      </AppSheet>
      <AppSheet open={sheet === 'time'} title={w.t(about ? 'explore.changeTime' : 'explore.addTime')} onClose={() => setSheet(null)} testID="time-sheet">
        <View style={{ gap: space.md }}>
          {about ? <Text variant="body.secondary" tone="secondary">{w.t('explore.changeTimeNote')}</Text> : null}
          <WhenFields value={when} onChange={setWhen} aheadDays={X.times.aheadDays} error={whenError} />
          <Button fullWidth label={w.t('learn.save')} loading={busy === 'time'} needs={[needChoice(w, when.day, { label: w.t('events.field.day'), field: 'when-day' }), needChoice(w, when.time, { label: w.t('events.field.time'), field: 'when-time' })]} onPress={() => void saveTime()} testID="time-save" />
        </View>
      </AppSheet>
      <AppSheet open={sheet === 'cancel' && Boolean(s)} title={w.t('explore.cancelTime')} onClose={() => setSheet(null)} testID="cancel-sheet">
        <View style={{ gap: space.md }}>
          {s ? <Text variant="body.primary">{whenSaid(w, s.startsAt)}</Text> : null}
          <Text variant="body.secondary" tone="secondary">{w.t(x.priceCents ? 'explore.cancelPaidSure' : 'explore.cancelTimeSure')}</Text>
          <Button fullWidth variant="destructive" icon="close" label={w.t('explore.cancelTime')} loading={busy === 'cancel'} onPress={() => void act('cancel', () => session.api.post(`/v1/explore/sessions/${about}/cancel`))} testID="cancel-yes" />
        </View>
      </AppSheet>
      <AppSheet open={sheet === 'stop'} title={w.t('explore.stop')} onClose={() => setSheet(null)} testID="stop-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t(x.priceCents ? 'explore.stopPaidSure' : 'explore.stopSure')}</Text>
          <Button fullWidth variant="destructive" icon="close" label={w.t('explore.stop')} loading={busy === 'stop'} onPress={() => void act('stop', () => session.api.del(`/v1/explore/experiences/${x.id}`)).then((ok) => ok && nav.back())} testID="stop-yes" />
        </View>
      </AppSheet>
      <AppSheet open={sheet === 'report'} title={w.t('explore.report')} onClose={() => setSheet(null)} testID="experience-report-sheet">
        <View style={{ gap: space.md }}>
          <Choice order={{ fixed: 'scale' }} layout="list" label={w.t('safety.why')} value={reason} onChange={setReason} options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey) }))} testID="explore-report-reason" flush />
          <Check label={w.t('safety.alsoBlock')} hint={w.t('safety.alsoBlockHint')} checked={alsoBlock} onChange={setAlsoBlock} testID="explore-report-block" flush />
          <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} needs={[needChoice(w, reason, { label: w.t('safety.why'), field: 'explore-report-reason' })]} loading={busy === 'report'} onPress={() => void act('report', () => session.api.post(`/v1/explore/experiences/${x.id}/report`, { reason, alsoBlock }), w.t('events.reported')).then((ok) => ok && alsoBlock && nav.back())} testID="explore-report-send" />
        </View>
      </AppSheet>
      {inRoom ? (
        // The app holds the room (rule "floating-player"): it goes on in the small player on any screen.
        <HeldRoom
          eventId={inRoom}
          title={x.title}
          base={`/v1/explore/sessions/${inRoom}`}
          kind="room"
          onDone={(how) => {
            setInRoom(null);
            const said: Record<typeof how, WordKey | null> = { left: null, ended: 'spaces.room.closed', report: 'now.reported', block: 'now.blocked', removed: 'explore.removed' };
            const key = said[how];
            void load(true);
            setNote(key ? w.t(key) : null);
          }}
        />
      ) : null}
    </Page>
  );
}
