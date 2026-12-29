/**
 * YuhEvents (MVP2 World 5.6, owner 2026-12-16: "Event room", "Free events first", "Any adult, 100; Extras 1,000";
 * registers/events.v1.json): online events with registration, times in your own time zone, reminders a day and 10
 * minutes before, and an event room. Upcoming, Going and Hosting; one page per event; a host form. No public numbers:
 * only the host sees how many are going and how many came.
 */
import { needChoice, needWords } from '../needs';
import { DontMiss } from '../components/DontMiss';
import { wasUseful } from '../popups';
import { BringButton } from '../components/BringHost';
import { changes, keepsThing } from '../thing-address';
import { idPrefixes } from '@yuhshi/contracts';
import { BeingChanged } from '../components/BeingChanged';
import { CouldntLoad } from '../components/CouldntLoad';
import { HeldRoom } from '../calls/held';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { pickedOk } from '@yuhshi/registers/media';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { events as E, type EventAudience } from '@yuhshi/registers/events';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Flag, Row, Skeleton, Text, TextField } from '@yuhshi/ui';
import { useApp } from '../context';
import { AdSlot } from '../components/AdSlot';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { PictureImage } from '../components/Still';
import { editPhoto } from '../create/host';
import { watchChooser } from '../pick-file';
import { languageOptions, placeOptions } from '../lists';
import { languageName } from '../components/HopChoices';
import type { Navigate } from './Shell';
import { reportedKey } from '../calls/keep-safety';
import { creatorShares } from '@yuhshi/contracts';
import { EventAlertsButton } from '../components/EventAlerts';
import { HostPart, RecordingPart, TicketPart, type TicketFacts } from '../components/EventTickets';
import { chooseEvent, chosenEventId, eventWhen, openEvent, type EventView } from '../event-bus';
import { useLocalPrice } from '../local-price';

export { chosenEventId, eventWhen, openEvent, type EventView } from '../event-bus';

type ReasonId = (typeof safety.reasons)[number]['id'];

const eventChanging = changes<EventView>('world.event-new', idPrefixes.yuhEvent);
// Hosting for a YuhSpace: its events are for its members only.
let inSpace: string | null = null;
keepsThing('world.event-new', {
  get: (): Record<string, string> | null => (eventChanging.id() ? { id: eventChanging.id()! } : inSpace ? { space: inSpace } : null),
  set: (words) => {
    const [id, inside] = [words.get('id') ?? '', words.get('space') ?? ''];
    if (/^yev_[A-Za-z0-9]{1,40}$/.test(id)) eventChanging.chooseId(id);
    else if (/^spc_[A-Za-z0-9]{1,40}$/.test(inside)) inSpace = inside;
  },
});
export function hostInSpace(nav: Navigate, spaceId: string): void {
  eventChanging.choose(null);
  inSpace = spaceId;
  nav.open('world.event-new');
}

const EVERYWHERE = '__everywhere';
/** The host's own words keep their own direction inside any screen (an English description in an Arabic page). */
const AUTO_DIR = { dir: 'auto' } as object;

function zoneName(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' ');
  } catch {
    return '';
  }
}
const hostName = (w: { t: (k: WordKey) => string }, h: EventView['host']) => h?.displayName ?? (h?.username ? `@${h.username}` : w.t('video.someone'));

export function YuhEvents({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const price = useLocalPrice();
  const [view, setView] = useState<'upcoming' | 'going' | 'hosting' | 'recordings'>('upcoming');
  const [where, setWhere] = useState<string>(EVERYWHERE);
  const [list, setList] = useState<EventView[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const places = useMemo(() => [{ value: EVERYWHERE, label: w.t('world.everywhere') }, ...placeOptions(w, w.lang)], [w]);
  const load = useCallback(() => {
    setList(null);
    setProblem(null);
    const q = `/v1/events?view=${view}${view === 'upcoming' && where !== EVERYWHERE ? `&place=${where}` : ''}`;
    void session.api.get<{ events: EventView[] }>(q).then((r) => {
      if (r.ok) setList(r.data.events);
      else setProblem(r.kind === 'offline' ? w.t('events.offline') : (r.message ?? w.t('common.somethingWrong')));
    });
  }, [view, where, session, w]);
  useEffect(load, [load]);
  return (
    <Page testID="screen-world.events">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t('events.intro')}</Text>
          {/* A form's main button keeps its fill (rule 30). */}
          <Button fullWidth icon="add" label={w.t('events.host')} onPress={() => { eventChanging.choose(null); inSpace = null; nav.open('world.event-new'); }} testID="events-host" />
          <Choice
            label={w.t('events.show')}
            value={view}
            onChange={setView}
            options={[
              { value: 'upcoming', label: w.t('events.upcoming') },
              { value: 'going', label: w.t('events.going') },
              { value: 'hosting', label: w.t('events.hosting') },
              { value: 'recordings', label: w.t('recordings.title') },
            ]}
            flush
            testID="events-view"
          />
          {view === 'upcoming' ? (
            <Choice first={[EVERYWHERE]} label={w.t('world.from')} value={where} onChange={setWhere} options={places} layout="menu" search={{ label: w.t('country.search'), empty: (query) => w.t('country.noResults', { query }) }} flush testID="events-where" />
          ) : null}
          {problem ? <CouldntLoad onRetry={load} message={problem} testID="events-problem" /> : null}
        </View>
      </Padded>
      {list === null ? problem ? null : (
        <Padded>
          <Skeleton shape="list" rows={3} />
        </Padded>
      ) : list.length ? (
        <>
        {view === 'upcoming' ? <Padded><AdSlot nav={nav} place="events" near={list[0]!.title} country={where === EVERYWHERE ? null : where} /></Padded> : null}
        <Section>
          {list.map((e) => (
            <Row
              key={e.id}
              icon={view === 'recordings' ? 'video' : e.live ? 'live' : 'events'}
              title={e.title}
              detail={`${e.cancelled ? w.t('events.cancelledShort') : e.live ? w.t('events.liveNow') : eventWhen(w, e.startsAt)} · ${hostName(w, e.host)}${e.youAreGoing ? ` · ${w.t(e.ticket ? 'tickets.have' : 'events.youreGoing')}` : e.priceCents && view === 'upcoming' && !e.youAreHost ? ` · ${w.t('tickets.card', { price: price(e.priceCents) })}` : ''}`}
              onPress={() => openEvent(nav, e.id)}
              testID={`event-${e.id}`}
            />
          ))}
        </Section>
        </>
      ) : (
        <Padded>
          <Text variant="body.secondary" tone="secondary" testID="events-none">{w.t(view === 'going' ? 'events.noneGoing' : view === 'hosting' ? 'events.noneHosting' : view === 'recordings' ? 'recordings.none' : 'events.none')}</Text>
        </Padded>
      )}
    </Page>
  );
}

export function EventPage({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  // Chosen in the app, or opened from its public page on yuhshi.com (app.yuhshi.com/world/events/event?id=…).
  const id = chosenEventId();
  const [ev, setEv] = useState<EventView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [inRoom, setInRoom] = useState(false);
  const [sheet, setSheet] = useState<null | 'report' | 'cancel'>(null);
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [alsoBlock, setAlsoBlock] = useState(false);
  const load = useCallback(() => {
    if (!id) return setProblem(w.t('thing.gone'));
    void session.api.get<{ event: EventView }>(`/v1/events/${id}`).then((r) => {
      if (r.ok) setEv(r.data.event);
      else setProblem(r.kind === 'offline' ? w.t('events.offline') : (r.message ?? w.t('common.somethingWrong')));
    });
  }, [id, session, w]);
  useEffect(load, [load]);
  // Live state changes on its own (the host opens the room): checked again every half minute while the page is open.
  useEffect(() => {
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  // The cover (owner, 2026-12-19): one wide picture, checked like every picture, shown on the page and YuhLive cards.
  const [coverAt, setCoverAt] = useState(0);
  const chooseCover = async () => {
    if (!ev) return;
    setProblem(null);
    const stop = Platform.OS === 'web' ? watchChooser(() => setProblem(w.t('comments.filesBlocked'))) : () => {};
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    stop();
    const a = picked.canceled ? null : picked.assets[0];
    if (!a) return;
    const named = { type: a.mimeType ?? null, name: a.fileName ?? a.uri.split('?')[0]!.split('/').pop() ?? null };
    if ((a.mimeType || a.fileName) && !pickedOk('photo', named)) return setProblem(w.t('turn.photoWrongType'));
    const big = Math.max(a.width, a.height);
    let start: { uri: string };
    try {
      start = big > 2048 || /hei[cf]/i.test(`${named.type ?? ''} ${named.name ?? ''}`) ? await manipulateAsync(a.uri, big > 2048 ? [{ resize: a.width >= a.height ? { width: 2048 } : { height: 2048 } }] : [], { compress: 0.92, format: SaveFormat.JPEG }) : { uri: a.uri };
    } catch {
      return setProblem(w.t('turn.photoWrongType'));
    }
    const edited = await editPhoto(start.uri, 'thumbnailWide');
    if (!edited) return;
    setBusy('cover');
    const r = await session.api.post<{ status: 'shown' | 'held' | 'checking' | 'refused'; reason?: string }>(`/v1/events/${ev.id}/cover`, { data: edited });
    setBusy(null);
    if (!r.ok) return say(r);
    if (r.data.status === 'refused') return setProblem(w.t(`turn.refused.${r.data.reason === 'contact-details' || r.data.reason === 'payment-details' ? r.data.reason : 'other'}` as WordKey));
    if (r.data.status !== 'shown') setProblem(w.t('thumbnail.checking'));
    setCoverAt((n) => n + 1);
    load();
  };
  const removeCover = async () => {
    if (!ev) return;
    setBusy('cover');
    const r = await session.api.del(`/v1/events/${ev.id}/cover`);
    setBusy(null);
    say(r);
    setCoverAt((n) => n + 1);
    load();
  };
  const say = (r: { ok: boolean; kind?: string; message?: string | null }) => setProblem(r.ok ? null : r.kind === 'offline' ? w.t('events.offline') : (r.message ?? w.t('common.somethingWrong')));
  const going = async (on: boolean) => {
    if (on) wasUseful('booked');
    if (!ev) return;
    setBusy('going');
    const r = await session.api.post<{ event: EventView }>(`/v1/events/${ev.id}/going`, { on });
    setBusy(null);
    say(r);
    if (r.ok) setEv(r.data.event);
  };
  const enter = async () => {
    if (!ev) return;
    setBusy('enter');
    const r = await session.api.post(`/v1/events/${ev.id}/${ev.youAreHost ? 'start' : 'enter'}`);
    setBusy(null);
    say(r);
    if (r.ok) setInRoom(true);
  };
  const cancel = async () => {
    if (!ev) return;
    setBusy('cancel');
    const r = await session.api.post(`/v1/events/${ev.id}/cancel`);
    setBusy(null);
    setSheet(null);
    say(r);
    load();
  };
  const report = async () => {
    if (!ev || !reason) return;
    setBusy('report');
    const r = await session.api.post(`/v1/events/${ev.id}/report`, { reason, alsoBlock });
    setBusy(null);
    setSheet(null);
    if (r.ok) setProblem(w.t('events.reported'));
    else say(r);
    if (r.ok && alsoBlock) nav.back();
  };

  if (!ev)
    return (
      <Page testID="screen-world.event">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} {...(id ? { action: { label: w.t('common.tryAgain'), onPress: () => { setProblem(null); load(); } } } : {})} testID="event-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const when = eventWhen(w, ev.startsAt);
  const finished = ev.cancelled || ev.ended;
  return (
    <Page testID="screen-world.event">
      <Padded>
        <View style={{ gap: space.sm, paddingTop: space.md }}>
          {ev.cover ? (
            <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: parts.home.cardRadius, overflow: 'hidden' }} testID="event-cover">
              <PictureImage path={`/v1/events/${ev.id}/cover?w=720&v=${coverAt}`} />
            </View>
          ) : null}
          <Text variant="heading.section" {...AUTO_DIR} testID="event-title">{ev.title}</Text>
          <Text variant="body.primary" testID="event-when">{ev.live ? w.t('events.liveNow') : when}</Text>
          <Text variant="meta.footnote" tone="secondary" testID="event-zone">{w.t('events.yourTime', { zone: zoneName(), minutes: ev.minutes })}</Text>
          {ev.cancelled ? <Banner tone="info" icon="time-capsule" message={w.t('events.cancelled')} testID="event-cancelled" /> : ev.ended ? <Banner tone="info" icon="time-capsule" message={w.t('events.ended')} testID="event-ended" /> : null}
          {ev.removed ? <Banner tone="info" icon="safety" message={w.t('events.removed')} testID="event-removed" /> : null}
          {problem ? <Banner tone="info" icon="offline" message={problem} testID="event-problem" /> : null}
          {note ? <Banner tone="info" icon="events" message={note} testID="event-note" /> : null}
          {finished || ev.removed ? null : ev.youAreHost ? (
            <View style={{ gap: space.sm }}>
              {ev.live || ev.canOpen ? <Button fullWidth icon="live" label={w.t(ev.live ? 'events.backIn' : 'events.open')} loading={busy === 'enter'} onPress={() => void enter()} testID="event-open" /> : <Text variant="body.secondary" tone="secondary" testID="event-opens">{w.t('events.opensAt', { minutes: E.hostOpensMinutesBefore })}</Text>}
              {ev.live ? null : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button size="sm" variant="secondary" icon="edit" label={w.t('events.change')} onPress={() => { eventChanging.choose(ev); inSpace = ev.spaceId; nav.open('world.event-new'); }} testID="event-change" />
                  <Button size="sm" variant="secondary" icon="close" label={w.t('events.cancel')} onPress={() => setSheet('cancel')} testID="event-cancel" />
                  <Button size="sm" variant="secondary" icon="photo" label={w.t(ev.cover ? 'events.coverChange' : 'events.coverAdd')} loading={busy === 'cover'} onPress={() => void chooseCover()} testID="event-cover-choose" />
                  {ev.cover ? <Button size="sm" variant="secondary" icon="delete" label={w.t('events.coverRemove')} onPress={() => void removeCover()} testID="event-cover-remove" /> : null}
                  {ev.audience !== 'public' ? null : <BringButton kind="event" id={ev.id} title={ev.title} />}
                </View>
              )}
            </View>
          ) : ev.priceCents && !(ev.live && ev.youAreGoing) && !(ev.full && !ev.ticket) ? null : ev.live && ev.youAreGoing ? (
            <Button fullWidth icon="live" label={w.t('events.join')} loading={busy === 'enter'} onPress={() => void enter()} testID="event-join" />
          ) : ev.youAreGoing ? (
            <Button fullWidth variant="secondary" icon="check" label={w.t('events.goingNot')} accessibilityLabel={w.t('events.goingNotLabel')} loading={busy === 'going'} onPress={() => void going(false)} testID="event-going" />
          ) : ev.full ? (
            <Banner tone="info" icon="events" message={w.t('events.full')} testID="event-full" />
          ) : (
            <Button fullWidth icon="events" label={w.t('events.goingYes')} loading={busy === 'going'} onPress={() => void going(true)} testID="event-going" />
          )}
          {ev.record && !finished && !ev.youAreHost ? <Banner tone="info" icon="video" message={w.t('extras.recorded')} testID="event-recorded" /> : null}
          {(ev.priceCents || ev.ticket) && !ev.youAreHost ? <TicketPart ev={ev} nav={nav} when={(iso) => eventWhen(w, iso)} onChanged={load} onSay={setNote} /> : null}
          {ev.youAreGoing && !ev.live && !finished ? <EventAlertsButton id={ev.id} title={ev.title} /> : null}
          {(ev.youAreGoing || ev.youAreHost) && !ev.live && !finished ? <DontMiss thing={{ kind: 'event', subject: ev.id, starts: ev.startsAt }} /> : null}
          {ev.counts ? <Text variant="meta.footnote" tone="secondary" testID="event-counts">{w.t('events.counts', { going: w.number(ev.counts.going), capacity: w.number(ev.counts.capacity), came: w.number(ev.counts.attended) })}</Text> : null}
        </View>
      </Padded>
      {ev.youAreHost ? <HostPart ev={ev} onChanged={load} onSay={setNote} /> : null}
      <RecordingPart ev={ev} onChanged={load} onSay={setNote} />
      <Section>
        <Row icon="friends" title={hostName(w, ev.host)} detail={w.t('events.hostedBy')} trailing={ev.host?.country ? <Flag code={ev.host.country} size={20} /> : undefined} testID="event-host" />
        <Row icon="idea" title={w.t(`events.topic.${ev.topic}` as WordKey)} detail={w.t('events.kind')} testID="event-topic" />
        {ev.place ? <Row icon="map" title={w.country(ev.place)} detail={w.t('events.about.place')} trailing={<Flag code={ev.place} size={20} />} testID="event-place" /> : null}
        {ev.language ? <Row icon="translate" title={languageName(ev.language, w.lang)} detail={w.t('events.about.language')} testID="event-language" /> : null}
        <Row icon="lock" title={w.t(ev.audience === 'public' ? 'events.audience.public' : ev.audience === 'space' ? 'events.audience.space' : 'events.audience.keep-ups')} detail={w.t('events.whoSees')} testID="event-audience" />
      </Section>
      {ev.about ? (
        <Padded>
          <Text variant="body.primary" {...AUTO_DIR} testID="event-about">{ev.about}</Text>
        </Padded>
      ) : null}
      {ev.youAreHost ? null : (
        <Section>
          <Row icon="report" title={w.t('events.report')} onPress={() => setSheet('report')} testID="event-report" />
        </Section>
      )}

      <AppSheet open={sheet === 'report'} title={w.t('events.reportTitle')} onClose={() => setSheet(null)} testID="event-report-sheet">
        <View style={{ gap: space.md }}>
          <Choice order={{ fixed: 'scale' }} layout="list" label={w.t('safety.why')} value={reason} onChange={setReason} options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey) }))} testID="event-report-reason" flush />
          <Check label={w.t('safety.alsoBlock')} hint={w.t('safety.alsoBlockHint')} checked={alsoBlock} onChange={setAlsoBlock} testID="event-report-block" flush />
          <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} needs={[needChoice(w, reason, { label: w.t('safety.why'), field: 'event-report-reason' })]} loading={busy === 'report'} onPress={() => void report()} testID="event-report-send" />
        </View>
      </AppSheet>
      <AppSheet open={sheet === 'cancel'} title={w.t('events.cancelTitle')} onClose={() => setSheet(null)} testID="event-cancel-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t(ev.priceCents ? 'tickets.cancelLine' : 'events.cancelLine')}</Text>
          <Button fullWidth variant="destructive" icon="close" label={w.t('events.cancelYes')} loading={busy === 'cancel'} onPress={() => void cancel()} testID="event-cancel-yes" />
        </View>
      </AppSheet>
      {inRoom ? (
        // The app holds the room (rule "floating-player"), so it keeps going in the small player on any screen.
        <HeldRoom
          eventId={ev.id}
          title={ev.title}
          onDone={(how) => {
            setInRoom(false);
            const said: Record<typeof how, WordKey | null> = { left: null, ended: 'events.endedNow', report: reportedKey(), block: 'now.blocked', removed: 'events.removed' };
            const key = said[how];
            setProblem(key ? w.t(key) : null);
            load();
          }}
        />
      ) : null}
    </Page>
  );
}

/** Host an event, or change one: what, when (in your own time), how long, where from, in what language and for whom. */
export function HostEvent({ nav }: { nav: Navigate }) {
  return <BeingChanged what={eventChanging} path={(id) => `/v1/events/${id}`} pick={(d: { event: EventView }) => d.event}>{(was) => <EventForm nav={nav} was={was} />}</BeingChanged>;
}

function EventForm({ nav, was }: { nav: Navigate; was: EventView | null }) {
  const { w, session } = useApp();
  const spaceId = was ? was.spaceId : inSpace;
  const start = was ? new Date(was.startsAt) : null;
  const [title, setTitle] = useState(was?.title ?? '');
  const [about, setAbout] = useState(was?.about ?? '');
  const [topic, setTopic] = useState<string | null>(was?.topic ?? null);
  const [day, setDay] = useState<string | null>(start ? dayKey(start) : null);
  const [time, setTime] = useState<string | null>(start ? `${pad(start.getHours())}:${pad(Math.floor(start.getMinutes() / 15) * 15)}` : null);
  const [minutes, setMinutes] = useState<string>(String(was?.minutes ?? E.defaultMinutes));
  const [place, setPlace] = useState<string>(was?.place ?? NONE);
  const [language, setLanguage] = useState<string>(was?.language ?? NONE);
  const [audience, setAudience] = useState<EventAudience>(was && was.audience !== 'space' ? was.audience : (E.defaultAudience as EventAudience));
  const [price, setPrice] = useState(was?.priceCents ? String(was.priceCents / 100) : '');
  const priceLocked = Boolean(was?.counts?.going);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null);

  const days = useMemo(() => {
    const out: { value: string; label: string }[] = [];
    const now = new Date();
    for (let i = 0; i <= E.startsAtMostDaysAhead; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      out.push({ value: dayKey(d), label: i === 0 ? w.t('events.today') : i === 1 ? w.t('events.tomorrow') : w.date(d, { weekday: 'short', day: 'numeric', month: 'short' }) });
    }
    return out;
  }, [w]);
  const times = useMemo(() => {
    const out: { value: string; label: string }[] = [];
    for (let m = 0; m < 24 * 60; m += 15) {
      const d = new Date(2026, 0, 1, Math.floor(m / 60), m % 60);
      out.push({ value: `${pad(d.getHours())}:${pad(d.getMinutes())}`, label: w.date(d, { hour: 'numeric', minute: '2-digit' }) });
    }
    return out;
  }, [w]);
  const places = useMemo(() => [{ value: NONE, label: w.t('events.noPlace') }, ...placeOptions(w, w.lang)], [w]);
  const languages = useMemo(() => [{ value: NONE, label: w.t('events.noLanguage') }, ...languageOptions(w.lang)], [w]);

  const priceHint = w.t('tickets.priceHint', { from: E.tickets.minCents / 100, to: E.tickets.maxCents / 100, share: w.number(creatorShares.eventTickets, { style: 'percent' }) });
  const send = async () => {
    const cents = price.trim() ? Math.round(Number(price.trim().replace(',', '.')) * 100) : null;
    if (cents !== null && (!Number.isFinite(cents) || cents < E.tickets.minCents || cents > E.tickets.maxCents)) return setProblem({ field: 'priceCents', message: priceHint });
    if (!day || !time) return setProblem({ field: 'startsAt', message: w.t('events.chooseWhen') });
    const [y, mo, d] = day.split('-').map(Number) as [number, number, number];
    const [h, mi] = time.split(':').map(Number) as [number, number];
    const startsAt = new Date(y, mo - 1, d, h, mi).toISOString();
    const body = { title, about, topic, startsAt, minutes: Number(minutes), place: place === NONE ? null : place, language: language === NONE ? null : language, ...(priceLocked ? {} : { priceCents: cents }), ...(spaceId ? (was ? {} : { spaceId }) : { audience }) };
    setBusy(true);
    const r = was ? await session.api.put<{ event: EventView }>(`/v1/events/${was.id}`, body) : await session.api.post<{ event: EventView }>('/v1/events', body);
    setBusy(false);
    if (r.ok && r.data.event) {
      eventChanging.choose(null);
      inSpace = null;
      chooseEvent(r.data.event.id);
      nav.back();
      if (!was) nav.open('world.event');
      return;
    }
    if (!r.ok) setProblem({ field: r.field, message: r.kind === 'offline' ? w.t('events.offline') : r.status === 403 && !r.field ? w.t('events.ageFirst') : (r.message ?? w.t('common.somethingWrong')) });
  };
  const err = (f: string) => (problem?.field === f ? problem.message : undefined);
  return (
    <Page testID="screen-world.event-new">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t('events.hostIntro', { count: E.capacity.free })}</Text>
          <TextField label={w.t('events.field.title')} value={title} onChangeText={setTitle} maxLength={E.titleMax} counter error={err('title')} testID="host-title" />
          <TextField label={w.t('events.field.about')} hint={w.t('events.field.aboutHint')} value={about} onChangeText={setAbout} maxLength={E.aboutMax} multiline counter error={err('about')} testID="host-about" />
          <Choice label={w.t('events.kind')} value={topic} onChange={setTopic} options={E.topics.map((t) => ({ value: t, label: w.t(`events.topic.${t}` as WordKey) }))} flush testID="host-topic" />
          <Choice order={{ fixed: 'dates' }} label={w.t('events.field.day')} value={day} onChange={setDay} options={days} layout="menu" flush testID="host-day" />
          <Choice order={{ fixed: 'dates' }} label={w.t('events.field.time')} value={time} onChange={setTime} options={times} layout="menu" flush testID="host-time" />
          <Text variant="meta.footnote" tone="secondary">{w.t('events.field.timeHint', { zone: zoneName() })}</Text>
          <Choice order={{ fixed: 'amounts' }} label={w.t('events.field.length')} value={minutes} onChange={setMinutes} options={E.minutes.map((m) => ({ value: String(m), label: m < 60 ? w.t('events.minutes', { n: m }) : w.tn('events.hours', m / 60) }))} layout="menu" flush testID="host-length" />
          <Choice first={[NONE]} label={w.t('events.about.place')} value={place} onChange={setPlace} options={places} layout="menu" search={{ label: w.t('country.search'), empty: (query) => w.t('country.noResults', { query }) }} flush testID="host-place" />
          <Choice first={[NONE]} label={w.t('events.about.language')} value={language} onChange={setLanguage} options={languages} layout="menu" search={{ label: w.t('events.languageSearch'), empty: (query) => w.t('country.noResults', { query }) }} flush testID="host-language" />
          {spaceId ? (
            <Text variant="meta.footnote" tone="secondary" testID="host-space">{w.t('events.audience.spaceHint')}</Text>
          ) : (
          <Choice order={{ fixed: 'scale' }}
            label={w.t('events.whoSees')}
            value={audience}
            onChange={setAudience}
            options={(E.audiences as readonly EventAudience[]).map((a) => ({ value: a, label: w.t(`events.audience.${a}` as WordKey), hint: w.t(`events.audience.${a}Hint` as WordKey) }))}
            flush
            testID="host-audience"
          />
          )}
          {priceLocked ? <Text variant="meta.footnote" tone="secondary" testID="host-price-locked">{w.t('tickets.priceLocked')}</Text> : <TextField label={w.t('tickets.price')} hint={priceHint} value={price} onChangeText={setPrice} keyboardType="decimal-pad" error={err('priceCents')} testID="host-price" />}
          {problem && (!problem.field || problem.field === 'startsAt' || problem.field === 'topic' || problem.field === 'minutes' || problem.field === 'audience' || problem.field === 'place' || problem.field === 'language') ? <Banner tone="info" icon="events" message={problem.message} testID="host-problem" /> : null}
          <Button fullWidth icon="events" label={w.t(was ? 'events.save' : 'events.create')} needs={[needWords(w, title, { label: w.t('events.field.title'), field: 'host-title' }, 3), needChoice(w, topic, { label: w.t('events.kind'), field: 'host-topic' }), needChoice(w, day, { label: w.t('events.field.day'), field: 'host-day' }), needChoice(w, time, { label: w.t('events.field.time'), field: 'host-time' })]} loading={busy} onPress={() => void send()} testID="host-send" />
        </View>
      </Padded>
    </Page>
  );
}

const NONE = '__none';
const pad = (n: number) => String(n).padStart(2, '0');
function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
