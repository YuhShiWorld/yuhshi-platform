/**
 * YuhHome (HOME, owner 2026-12-19, LOCKED: "Lock this as HOME"; claude/patches/build-brief-2026-12-19-home.md): the home
 * page and first tab. The YuhShi logo with YuhMarket, the bell and search; topic chips that filter every video row;
 * YuhYarns first; then the families in rows that scroll sideways, each with its description and "All …"; widgets only
 * when there is something to show; Meet someone now at the top for new people and at the end for everyone else; and an
 * end, never an endless feed. Only real things are shown: a row with nothing in it is left out, a row that fails says
 * so in place, and offline puts what is on the phone first.
 */
import { PersonDoor } from '../components/PersonDoor';
import { openYarns } from '../yarns';
import { Fragment, Suspense, useCallback, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, Platform, Pressable, RefreshControl, ScrollView, View, PixelRatio } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { newId } from '@yuhshi/contracts';
import { countryPack, places } from '@yuhshi/registers';
import { cultureNotes } from '@yuhshi/registers/translation';
import { video as VIDEO } from '@yuhshi/registers/video';
import { borderWidth, brand, cinemaDark, fusion, iconSize, neutral, parts, radius, space, textCards, touchTarget, type TextCardId } from '@yuhshi/tokens';
import type { WordKey } from '@yuhshi/i18n';
import { Avatar, Button, Flag, GlassButton, Icon, Logo, OnVideo, PassThroughScrims, Skeleton, Text, KeyboardScroll, move, pressStyle, threadHue, useOnVideoShadow, useSpacing, useTheme, useReducedMotion, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import { part } from '../part';
import { adSpots } from '@yuhshi/registers/ads';
import { DayCard } from '../components/DayCard';
import { Bell, HomeBar } from '../components/Chrome';
import { useUnread } from '../dots';
import { AppSheet } from '../components/AppSheet';
import { PictureImage, StillImage } from '../components/Still';
import { openLesson } from '../learn-bus';
import { HomeMarket } from '../components/MarketOnHome';
import { requestCreate, requestWatch } from '../viewer-bus';
import { watchPub, type PubLive } from '../calls/pub';
import { readPositions } from '../resume';
import { downloadsSupported, listDownloads, type Download } from '../downloads';
import { choosePlace } from '../world-bus';
import { PREVIEW } from '../settings';
import { useDayOn } from '../day';
import { CHIPS, SOON_MINUTES, YARNS_NOW, blocksFor, clockPlaces, dayPart, finishCandidate, hasNewer, isNewPerson, minutesUntil, phraseOfTheDay, rowQuery, timeIn, topicTarget, yarnPeople, greetingIn, type ChipId } from '../home';
import simple from '../../../../registers/simple.v1.json';
import type { Navigate } from './Shell';

// An ad, when there is one, comes after the page itself.
const AdSlot = part('AdSlot.AdSlot', () => import('../components/AdSlot').then((m) => m.AdSlot), { silent: true });

/** A video as the rows show it (the viewer's Item; only what a card needs is read here). */
type Card = {
  id: string;
  format: 'glints' | 'yarns' | 'sagas' | 'lessons';
  seconds: number;
  aspect: number;
  title: string | null;
  description: string | null;
  country: string | null;
  creator: { userId: string; username: string | null; displayName: string | null; country: string | null } | null;
  still?: { bytes: number; tint?: string | null } | null;
  thumb?: boolean;
  topic?: string | null;
  postedAt?: string | null;
  captions?: { tracks: Array<{ lang: string }> } | null;
  translations?: Record<string, { title: string | null }>;
  source?: { kind: 'yuhhop' | 'yuhpub' | 'yuhgo' | 'g-yuhgo' | 'yuhduet'; countries: string[] } | null;
  signed?: boolean;
  newVoice?: boolean;
} & Record<string, unknown>;
type Row<T> = { items: T[] | null; problem: boolean };
const EMPTY: Row<never> = { items: null, problem: false };
type Person = { userId: string; displayName: string | null; username: string | null; country?: string | null };
type MeetPerson = Person & { languages: string[]; interests: string[] };
type EventView = { id: string; title: string; startsAt: string; live: boolean; ended: boolean; cancelled: boolean; youAreGoing: boolean; host: Person | null; place: string | null; cover?: boolean; picture?: boolean };
type Exchange = { id: string; away?: boolean; status: string; next: string | null; partner: Person | null; prompt: string | null; country: string | null; turns?: Array<{ by: string; words: string | null }> };
type Finish = { item: Card; s: number };
type Why = { item: Card; row: 'drops' | 'glints' | 'vista' | 'save' } | null;

/** YuhLearn opens when YuhLessons can be posted (registers/video.v1.json posting.formatsOpen). */
const LEARN_OPEN = (VIDEO as unknown as { posting: { formatsOpen: string[] } }).posting.formatsOpen.includes('lessons');

const SOURCE_NAMES = { yuhhop: 'YuhHop', yuhpub: 'YuhPub', yuhgo: 'YuhGo', 'g-yuhgo': 'G-YuhGo', yuhduet: 'YuhDuet' } as const;

/** Whether YuhShi is open in this country (as YuhVids asks); in a preview build every country is. */
function openHere(country: string | null): boolean {
  return Boolean(country) && (PREVIEW || countryPack(country!).status === 'open');
}

export function YuhHome({ nav, active }: { nav: Navigate; active: boolean }) {
  const { w, session, snap, country, platform, prefs } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const bar = useContext(HomeBar);
  const offline = snap.connection === 'offline';
  const me = snap.me;
  const [chip, setChip] = useState<ChipId>('for-you');
  const [people, setPeople] = useState<Person[] | null>(null);
  const [yarns, setYarns] = useState<Card[] | null>(null);
  const [lessons, setLessons] = useState<Card[]>([]);
  const [rows, setRows] = useState<{ drops: Row<Card>; glints: Row<Card>; vista: Row<Card> }>({ drops: EMPTY, glints: EMPTY, vista: EMPTY });
  const [live, setLive] = useState<Row<{ kind: 'pub'; pub: PubLive } | { kind: 'event'; ev: EventView }>>(EMPTY);
  const [save, setSave] = useState<Row<Card>>(EMPTY);
  const [saved, setSaved] = useState<Download[]>([]);
  const [turn, setTurn] = useState<Exchange | null>(null);
  const [finish, setFinish] = useState<Finish | null>(null);
  const [meetPeople, setMeetPeople] = useState<MeetPerson[] | null>(null);
  const [asked, setAsked] = useState<Record<string, boolean>>({});
  const [reminded, setReminded] = useState<Record<string, boolean>>({});
  const [why, setWhy] = useState<Why>(null);
  const [note, setNote] = useState<string | null>(null);
  const [newer, setNewer] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [round, setRound] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const newPerson = me ? isNewPerson({ joinedAt: me.joinedAt, keepUps: people ? people.length : null, now, teen: false }) : false;
  // Simple mode leaves rows out until Show everything is tapped, for this visit.
  const [whole, setWhole] = useState(false);
  const less = prefs.simple === true && !whole;
  const blocks = blocksFor({ newPerson, offline, simple: less });

  // The clocks keep real time while YuhHome is on screen.
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, [active]);

  const loadRows = useCallback(
    (which: Array<'drops' | 'glints' | 'vista'>) => {
      for (const r of which) {
        setRows((old) => ({ ...old, [r]: { items: old[r].items, problem: false } }));
        void session.api.get<{ set: { items: Card[] } }>(`/v1/videos/sets?${rowQuery(r, chip, country)}`).then((res) =>
          setRows((old) => ({ ...old, [r]: res.ok ? { items: res.data.set.items, problem: false } : { items: old[r].items ?? null, problem: true } })),
        );
      }
    },
    [session, chip, country],
  );

  // Everything YuhHome shows, from the server; video rows again whenever the topic changes.
  useEffect(() => {
    if (!active || offline || !me) return;
    loadRows(['drops', 'glints', 'vista']);
  }, [active, offline, me, loadRows, round]);

  useEffect(() => {
    if (!active || !me) return;
    let alive = true;
    const set = <T,>(f: (v: T) => void) => (v: T) => alive && f(v);
    if (!offline) {
      void session.api.get<{ keepingUpWith: Person[] }>('/v1/me/keep-up').then((r) => set(setPeople)(r.ok ? r.data.keepingUpWith : []));
      void session.api.get<{ set: { items: Card[] } }>(YARNS_NOW).then((r) => set(setYarns)(r.ok ? yarnPeople(r.data.set.items) : []));
      // YuhLearn: YuhLessons as soon as there are any (none can be posted until YuhLearn opens).
      void session.api.get<{ set: { items: Card[] } }>(`/v1/videos/sets?format=lessons&kind=fresh`).then((r) => set(setLessons)(r.ok ? r.data.set.items : []));
      void session.api.get<{ exchanges: Exchange[] }>('/v1/exchanges').then((r) => set(setTurn)(r.ok ? (r.data.exchanges.find((x) => !x.away && x.status === 'active' && x.next && x.partner) ?? null) : null));
      void Promise.all([session.api.get<{ live: PubLive[] }>('/v1/pub/live'), session.api.get<{ events: EventView[] }>('/v1/events')]).then(([p, e]) => {
        if (!alive) return;
        if (!p.ok && !e.ok) return setLive({ items: null, problem: true });
        const t = new Date();
        const evs = (e.ok ? e.data.events : []).filter((x) => !x.cancelled && !x.ended && (x.live || (minutesUntil(x.startsAt, t) ?? Infinity) <= SOON_MINUTES));
        setLive({ items: [...(p.ok ? p.data.live : []).map((pub) => ({ kind: 'pub' as const, pub })), ...evs.sort((a, b) => Number(b.live) - Number(a.live) || a.startsAt.localeCompare(b.startsAt)).map((ev) => ({ kind: 'event' as const, ev }))], problem: false });
      });
      void session.api.get<{ items: Card[] }>(`/v1/people/${me.userId}/lists/later`).then((r) => set(setSave)(r.ok ? { items: r.data.items, problem: false } : { items: null, problem: true }));
      const pick = finishCandidate(readPositions(platform.prefs.get('yuh_resume'), Date.now()), Date.now());
      if (pick)
        void Promise.all([session.api.get<{ set: { items: Card[] } }>(`/v1/videos/sets?kind=one&video=${pick.id}`), session.api.get<{ people: { userId: string }[] }>('/v1/me/kindly')]).then(([r, away]) => {
          const found = r.ok ? r.data.set.items[0] : undefined;
          // Never a video of someone they don't want to be reminded of.
          const item = found && !(away.ok && away.data.people?.some((p) => p.userId === found.creator?.userId)) ? found : undefined;
          set(setFinish)(item ? { item, s: pick.s } : null);
        });
      else setFinish(null);
    }
    if (downloadsSupported()) void listDownloads(me.userId).then(set(setSaved));
    return () => {
      alive = false;
    };
  }, [active, offline, me, session, platform, round]);

  // People to say hello to, only for someone new (owner, 2026-12-19 01:32).
  useEffect(() => {
    if (!active || offline || !newPerson || meetPeople) return;
    void session.api.get<{ people: MeetPerson[] }>('/v1/meet').then((r) => setMeetPeople(r.ok ? r.data.people.slice(0, parts.home.people) : []));
  }, [active, offline, newPerson, meetPeople, session]);

  // New videos while reading: a pill, never a page that moves under the finger.
  useEffect(() => {
    if (!active || offline) return;
    const t = setInterval(() => {
      void session.api.get<{ set: { items: Card[] } }>(`/v1/videos/sets?${rowQuery('glints', chip, country)}`).then((r) => {
        if (r.ok && hasNewer((rows.glints.items ?? []).map((x) => x.id), r.data.set.items.map((x) => x.id))) setNewer(true);
      });
    }, parts.home.refreshMinutes * 60_000);
    return () => clearInterval(t);
  }, [active, offline, session, chip, country, rows.glints.items]);

  // The top folds away and the tiles slide off while scrolling down; both come back on the way up (quick return).
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [topH, setTopH] = useState(0);
  const [chipsH, setChipsH] = useState(0);
  const fold = useRef(new Animated.Value(0)).current;
  const folded = useRef(false);
  const lastY = useRef(0);
  const setFolded = (on: boolean) => {
    if (folded.current === on) return;
    folded.current = on;
    bar.setAway(on);
    if (reduced) fold.setValue(on ? -topH : 0);
    else Animated.timing(fold, { toValue: on ? -topH : 0, ...move(on ? 'out' : 'in'), useNativeDriver: Platform.OS !== 'web' }).start();
  };
  const onScroll = (y: number) => {
    if (y > lastY.current + 4 && y > topH + chipsH) setFolded(true);
    else if (y < lastY.current - 4 || y < topH) setFolded(false);
    lastY.current = y;
  };
  useEffect(() => {
    if (!active && folded.current) setFolded(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const pass = (words: string) => {
    setNote(words);
    setTimeout(() => setNote(null), parts.home.refreshMinutes * 600);
  };
  const refresh = () => {
    setRefreshing(true);
    setNewer(false);
    setMeetPeople(null);
    setRound((n) => n + 1);
    setTimeout(() => setRefreshing(false), parts.home.rise * 100);
  };
  const toTop = () => {
    refresh();
    scrollRef.current?.scrollTo({ y: 0, animated: !reduced });
  };

  const playRow = (items: Card[], at: number, side: 'glints' | 'watch') => requestWatch({ kind: 'play', items, at, side });
  const sideOf = (c: Card) => (c.aspect >= 1.15 ? 'watch' : 'glints');

  if (!openHere(country)) {
    // Until YuhShi opens in this country, YuhHome says so honestly (the same words as YuhVids).
    return (
      <View style={{ flex: 1, backgroundColor: colors.background.canvas }} testID="home">
        <HomeTop nav={nav} />
        <View style={{ padding: edge }}>
          <Text variant="body.secondary" tone="secondary">{w.t('empty.discover.body')}</Text>
        </View>
      </View>
    );
  }

  const ownCountry = me?.country ?? country;
  const clocks = clockPlaces(ownCountry, [...(people ?? []).map((p) => p.country), ...(rows.glints.items ?? []).map((x) => x.country), ...(rows.vista.items ?? []).map((x) => x.country)]);
  const block = (b: string): ReactNode => {
    switch (b) {
      case 'yarns':
        return <Yarns key={b} yarns={yarns} me={me?.displayName ?? me?.username ?? null} />;
      case 'meet-top':
        return <MeetTop key={b} nav={nav} people={meetPeople} asked={asked} onHello={async (p) => {
          const ok = await session.queue('exchange.requested', newId('exchange'), { matching: 'yuhmeet', to: p.userId, length: 'classic' }, 'essential');
          setAsked((o) => ({ ...o, [p.userId]: ok }));
        }} />;
      case 'turn':
        return turn ? (
          <Widget key={b} icon="exchange" title={w.t('home.turnWith', { name: turn.partner?.displayName ?? (turn.partner?.username ? `@${turn.partner.username}` : w.t('video.someone')) })} detail={[turn.partner?.country ? w.country(turn.partner.country) : null, sharedBy(turn) ?? (turn.prompt ? w.t(`yuhshi.prompt.${turn.prompt}` as WordKey) : null)].filter(Boolean).join(' · ')} flag={turn.partner?.country ?? null} action={w.t('home.open')} onPress={() => nav.open('world.yuhshi')} testID="home-turn" />
        ) : null;
      case 'live':
        return live.items && !live.items.length && !live.problem ? null : (
          <Family key={b} id="live" name="YuhLive" about={w.t('home.liveAbout')} all={w.t('home.allLive')} onAll={() => nav.open('home.live')} problem={live.problem} onRetry={() => setRound((n) => n + 1)} loading={live.items === null && !live.problem} tall>
            {(live.items ?? []).map((l) =>
              l.kind === 'pub' ? (
                <LiveCard key={l.pub.id} title={l.pub.host.displayName ?? (l.pub.host.username ? `@${l.pub.host.username}` : w.t('video.someone'))} sub="YuhPub" badge={w.t('home.liveBadge')} hue={threadHue(l.pub.host.userId)} flag={l.pub.host.country} picture={l.pub.picture ? `/v1/pub/${l.pub.id}/picture?w=360&r=${round}` : null} onPress={() => watchPub(l.pub.id)} testID={`home-live-${l.pub.id}`} />
              ) : (
                <LiveCard
                  key={l.ev.id}
                  title={l.ev.title}
                  sub="YuhEvent"
                  badge={l.ev.live ? w.t('home.liveBadge') : w.t('home.inMinutes', { n: minutesUntil(l.ev.startsAt, now) ?? 1 })}
                  soon={!l.ev.live}
                  hue={threadHue(l.ev.host?.userId ?? l.ev.id)}
                  flag={l.ev.place}
                  picture={l.ev.live && l.ev.picture ? `/v1/events/${l.ev.id}/picture?w=360&r=${round}` : l.ev.cover ? `/v1/events/${l.ev.id}/cover?w=360` : null}
                  remind={l.ev.live ? undefined : { on: reminded[l.ev.id] ?? l.ev.youAreGoing, press: async () => {
                    setReminded((o) => ({ ...o, [l.ev.id]: true }));
                    const r = await session.api.post(`/v1/events/${l.ev.id}/going`, { on: true });
                    if (!r.ok) setReminded((o) => ({ ...o, [l.ev.id]: false }));
                  } }}
                  onPress={() => void import('./Events').then((m) => m.openEvent(nav, l.ev.id))}
                  testID={`home-event-${l.ev.id}`}
                />
              ),
            )}
          </Family>
        );
      case 'finish':
        return finish ? (
          <Widget key={b} icon="play" title={w.t('home.finish')} detail={w.t('home.finishLeft', { time: clock(Math.max(0, finish.item.seconds - finish.s)), title: titleOf(w, finish.item) })} progress={finish.s / Math.max(1, finish.item.seconds)} still={finish.item} action={w.t('home.play')} actionIcon="play" onPress={() => playRow([finish.item], 0, sideOf(finish.item))} testID="home-finish" />
        ) : null;
      case 'world':
        // YuhShi Day (L37; owner, 2026-12-24): its card sits above YuhWorld today, only from 7 days before the Day until 7 days after.
        return <Fragment key={b}><DayCard nav={nav} spaced /><WorldToday nav={nav} now={now} clocks={clocks} name={me?.displayName?.split(/\s+/)[0] ?? null} languages={me?.languages} /></Fragment>;
      case 'drops':
      case 'glints':
      case 'vista': {
        const r = rows[b];
        if (r.items && !r.items.length && !r.problem) return null;
        const side = b === 'vista' ? 'watch' : b === 'drops' ? 'drops' : 'glints';
        return (
          <Family key={b} id={b} name={b === 'drops' ? 'YuhDrops' : b === 'glints' ? 'YuhGlints' : 'YuhVista'} about={w.t(`home.${b}About` as WordKey)} all={w.t(`home.all${b === 'drops' ? 'Drops' : b === 'glints' ? 'Glints' : 'Vista'}` as WordKey)} onAll={() => requestWatch({ kind: 'side', side })} problem={r.problem} onRetry={() => loadRows([b])} loading={r.items === null && !r.problem} tall={b !== 'vista'}>
            {(r.items ?? []).map((it, k) =>
              b === 'vista' ? (
                <Fragment key={it.id}>
                  {/* One promoted card in the YuhVista row, the 4th (owner, 2026-12-24, for the locked HOME). */}
                  {adSpots('home', r.items!.length).includes(k) ? <View style={{ width: parts.home.wide.width }}><Suspense fallback={null}><AdSlot nav={nav} place="home" /></Suspense></View> : null}
                  <WideCard item={it} onPress={() => playRow(r.items!, k, 'watch')} onMore={() => setWhy({ item: it, row: b })} />
                </Fragment>
              ) : (
                <TallCard key={it.id} item={it} drop={b === 'drops'} onPress={() => playRow(r.items!, k, 'glints')} onMore={() => setWhy({ item: it, row: b })} />
              ),
            )}
          </Family>
        );
      }
      case 'save': {
        if (offline) {
          if (!saved.length) return null;
          return (
            <Family key={b} id="save" name="YuhSave" about={w.t('home.saveAbout')} all={w.t('home.allSave')} onAll={() => nav.open('home.save')} problem={false} onRetry={() => {}} loading={false}>
              {saved.map((d) => (
                <WideCard key={d.id} item={{ id: d.id, format: d.format, seconds: d.seconds, aspect: d.aspect, title: d.title, description: null, country: null, creator: { userId: d.id, username: null, displayName: d.creator, country: null } }} ready onPress={() => nav.open('home.save')} />
              ))}
            </Family>
          );
        }
        if (save.items && !save.items.length && !save.problem) return null;
        const ready = new Set(saved.map((d) => d.id));
        const at = readPositions(platform.prefs.get('yuh_resume'), Date.now());
        return (
          <Family key={b} id="save" name="YuhSave" about={w.t('home.saveAbout')} all={w.t('home.allSave')} onAll={() => nav.open('home.save')} problem={save.problem} onRetry={() => setRound((n) => n + 1)} loading={save.items === null && !save.problem}>
            {(save.items ?? []).map((it, k) => (
              <WideCard key={it.id} item={it} ready={ready.has(it.id)} at={at[it.id]?.s} onPress={() => playRow(save.items!, k, sideOf(it))} onMore={() => setWhy({ item: it, row: 'save' })} />
            ))}
          </Family>
        );
      }
      case 'learn':
        return (
          <Family key={b} id="learn" name="YuhLearn" about={w.t('home.learnAbout')} all={w.t('home.allLessons')} onAll={() => nav.open('home.lessons')} problem={false} onRetry={() => {}} loading={false} soon={LEARN_OPEN ? undefined : w.t('home.openingSoon')}>
            {lessons.length ? lessons.map((it) => <WideCard key={it.id} item={it} onPress={() => openLesson(nav, it.id)} onMore={() => setWhy({ item: it, row: 'vista' })} />) : <Pressable accessibilityRole="button" accessibilityLabel={`${w.t('home.lessons')}. ${w.t('home.openingSoon')}`} onPress={() => nav.open('home.lessons')} style={({ pressed }) => [{ width: parts.home.wide.width, height: parts.home.wide.height, borderRadius: parts.home.cardRadius, overflow: 'hidden', backgroundColor: colors.brand.cardFill, alignItems: 'flex-start', justifyContent: 'flex-end', padding: space.md, gap: space.xs }, pressStyle(pressed, reduced)]} testID="home-learn-soon">
              <View style={{ borderRadius: radius.full, paddingHorizontal: space.sm, paddingVertical: space.xxs, backgroundColor: colors.background.card }}>
                <Text variant="meta.footnote" style={{ fontWeight: '700' }}>{w.t('home.openingSoon')}</Text>
              </View>
              <Text variant="heading.card" color={neutral.white}>{w.t('home.lessons')}</Text>
              <Edge />
            </Pressable>}
          </Family>
        );
      case 'market':
        // YuhMarket's one row (owner approved, 2026-12-25, for the locked HOME): after YuhLearn, never for someone new.
        // Only once the Keep ups say so: a new person's first moment never holds a shop.
        return people === null ? null : <HomeMarket key={b} nav={nav} active={active} chip={chip} round={round} onRetry={() => setRound((n) => n + 1)} say={pass} Row={Family} Edge={Edge} />;
      case 'meet-end':
        return <MeetEnd key={b} nav={nav} />;
      case 'end':
        return (
          <View key={b} style={{ alignItems: 'center', gap: space.sm, paddingHorizontal: edge, paddingVertical: space.xxl }} testID="home-end">
            <View style={{ width: touchTarget.comfortable, height: touchTarget.comfortable, borderRadius: radius.full, backgroundColor: colors.connection.fill, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="check" size={iconSize.md} color={neutral.white} />
            </View>
            {/* People have stopped watching: one ad here, never inside a row (registers/ads.v1.json places.end). */}
            {offline ? null : <View style={{ alignSelf: 'stretch' }}><Suspense fallback={null}><AdSlot nav={nav} place="end" /></Suspense></View>}
            <Text variant="heading.section" align="center" accessibilityRole="header">{w.t('home.caught')}</Text>
            <Text variant="body.secondary" tone="secondary" align="center">{w.t('home.caughtBody')}</Text>
            {offline ? null : <View><Button size="sm" variant="secondary" label={w.t('home.newSet')} onPress={toTop} testID="home-new-set" /></View>}
            {less ? <View><Button size="sm" variant="ghost" label={w.t('simple.all')} onPress={() => setWhole(true)} testID="home-show-all" /></View> : null}
          </View>
        );
      default:
        return null;
    }
  };

  const topicOf = why?.item.topic ?? null;
  return (
    <View style={{ flex: 1, backgroundColor: colors.background.canvas }} testID="home">
      <KeyboardScroll
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: topH + chipsH + (offline ? space.xxxl : 0), paddingBottom: bar.room + space.xl, width: '100%', maxWidth: parts.page.maxWidth, alignSelf: 'center' }}
        onScroll={(e) => onScroll(e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={32}
        refreshControl={offline ? undefined : <RefreshControl refreshing={refreshing} onRefresh={refresh} progressViewOffset={topH + chipsH} />}
        accessibilityLabel={w.t('tabs.discover')}
        testID="home-scroll"
      >
        {blocks.map(block)}
      </KeyboardScroll>
      <Animated.View style={{ position: 'absolute', top: 0, start: 0, end: 0, zIndex: 2, transform: [{ translateY: fold }], backgroundColor: colors.background.canvas }}>
        <View onLayout={(e) => setTopH(Math.round(e.nativeEvent.layout.height))} style={{ paddingTop: insets.top }}>
          <HomeTop nav={nav} />
        </View>
        <View onLayout={(e) => setChipsH(Math.round(e.nativeEvent.layout.height))}>
          {less && !simple.home.chips ? null : <Chips chip={chip} onChip={(c) => setChip(c)} country={ownCountry} />}
        </View>
        {offline ? (
          <View accessibilityRole="alert" style={{ paddingHorizontal: edge, paddingVertical: space.sm, backgroundColor: colors.background.secondary }} testID="home-offline">
            <Text variant="meta.footnote" style={{ fontWeight: '600' }}>{w.t('home.offline')}</Text>
          </View>
        ) : null}
      </Animated.View>
      {newer ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', top: topH + chipsH + space.sm, start: 0, end: 0, alignItems: 'center', zIndex: 3 }}>
          <Button size="sm" label={w.t('home.newVideos')} onPress={toTop} testID="home-new-videos" />
        </View>
      ) : null}
      {note ? (
        <View pointerEvents="none" accessibilityLiveRegion="polite" style={{ position: 'absolute', bottom: bar.room + space.md, start: edge, end: edge, alignItems: 'center', zIndex: 3 }}>
          <View style={{ borderRadius: radius.full, paddingHorizontal: edge, paddingVertical: space.sm, backgroundColor: colors.text.primary }}>
            <Text variant="meta.footnote" color={colors.background.canvas} style={{ fontWeight: '600' }}>{note}</Text>
          </View>
        </View>
      ) : null}
      <AppSheet open={why !== null} title={w.t('home.why')} onClose={() => setWhy(null)} testID="home-why">
        {why ? (
          <View style={{ gap: space.xs, paddingBottom: space.md }}>
            <Text variant="body.secondary" tone="secondary">
              {why.row === 'save' ? w.t('home.whySave') : chip === 'country' && why.item.country ? w.t('home.whyCountry', { country: w.country(why.item.country) }) : chip !== 'for-you' ? w.t('home.whyTopic', { topic: w.t(`home.chip.${chip}` as WordKey) }) : w.t('home.whyNew')}
            </Text>
            {why.row === 'save' ? null : (
              <>
                <Button variant="ghost" fullWidth label={w.t('home.notInterested')} onPress={async () => {
                  const id = why.item.id;
                  setWhy(null);
                  for (const r of ['drops', 'glints', 'vista'] as const) setRows((o) => ({ ...o, [r]: { ...o[r], items: o[r].items?.filter((x) => x.id !== id) ?? null } }));
                  await session.api.post('/v1/videos/hide', { target: id });
                  setNote(w.t('home.lessLikeThis'));
                  setTimeout(() => setNote(null), parts.home.refreshMinutes * 600);
                }} testID="home-not-interested" />
                {topicOf && topicTarget(topicOf) ? (
                  <Button variant="ghost" fullWidth label={w.t('home.fewerTopic')} onPress={async () => {
                    const target = topicTarget(topicOf)!;
                    setWhy(null);
                    for (const r of ['drops', 'glints', 'vista'] as const) setRows((o) => ({ ...o, [r]: { ...o[r], items: o[r].items?.filter((x) => !x.topic || topicTarget(x.topic) !== target) ?? null } }));
                    await session.api.post('/v1/videos/hide', { target });
                    setNote(w.t('home.lessLikeThis'));
                    setTimeout(() => setNote(null), parts.home.refreshMinutes * 600);
                  }} testID="home-fewer-topic" />
                ) : null}
                <Button variant="ghost" fullWidth label={w.t('home.report')} onPress={() => {
                  setWhy(null);
                  nav.open('settings.safety.report');
                }} testID="home-report" />
              </>
            )}
          </View>
        ) : null}
      </AppSheet>
    </View>
  );

}

/** A card's colour before its picture loads: the picture's own (from the server), else the creator's colour (HOME). */
function tintOf(item: Card, fallback: string): string {
  const t = item.still?.tint;
  return t && /^#[0-9a-f]{6}$/i.test(t) ? t : item.creator ? threadHue(item.creator.userId) : fallback;
}

/** What the other person shared last in a YuhShi (the agreed design: "what they shared"), on one short line. */
function sharedBy(x: Exchange): string | null {
  const theirs = [...(x.turns ?? [])].reverse().find((t) => t.by === 'them' && t.words?.trim());
  const words = theirs?.words?.trim().split(/\n/)[0] ?? null;
  return words ? (words.length > 60 ? `${words.slice(0, 59).trimEnd()}…` : words) : null;
}

/** A text YuhYarn's own card colour and ink (the brand palette, AA for its words). */
function cardOf(item: Card): { fill: string; ink: string } {
  const id = (item.card as { card?: string } | undefined)?.card;
  return id && id in textCards ? textCards[id as TextCardId] : textCards.spirit;
}

/** The YuhViews mineral everyone may see (rule 31), or null below 5. */
function mineralOf(item: Card): string | null {
  const m = (item.engagement as { mineral?: string | null } | undefined)?.mineral;
  return typeof m === 'string' && /^[a-z]+$/.test(m) ? m : null;
}

/** "4:40" from seconds. */
function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

function titleOf(w: ReturnType<typeof useApp>['w'], it: Card): string {
  return it.translations?.[w.lang]?.title ?? it.title ?? it.description ?? w.t(`video.kind.${it.format}` as WordKey);
}

function nameOf(w: ReturnType<typeof useApp>['w'], p: Person | null | undefined): string {
  return p?.displayName ?? (p?.username ? `@${p.username}` : w.t('video.someone'));
}

/** The top of YuhHome: the official YuhShi logo, then YuhMarket, the bell and search. */
function HomeTop({ nav }: { nav: Navigate }) {
  const { w, lite } = useApp();
  const { edge, compact } = useSpacing();
  const unread = useUnread() > 0;
  const dayOn = useDayOn();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: edge, paddingVertical: space.sm, gap: space.xs }} testID="home-top">
      <View accessible accessibilityRole="header" accessibilityLabel={w.t('tabs.discover')} style={{ flexShrink: 1 }}>
        {/* Below 360 CSS px (small phones, zoom, very large text) the emblem stands for the logo (rule 12: full logo only from 96 px), alone: there is no room for the Lite tag beside the buttons. */}
        <Logo surface="app-header" height={parts.home.logo} emblemOnly={compact} lite={lite && !compact} ring={dayOn} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, marginStart: 'auto' }}>
        {compact ? null : <GlassButton icon="market" size={touchTarget.min} solid accessibilityLabel={w.t('discover.market')} onPress={() => nav.open('discover.market')} testID="home-market" />}
        <Bell glass unread={unread} onPress={() => nav.open('notifications')} />
        <GlassButton icon="search" size={touchTarget.min} solid accessibilityLabel={w.t('search.label')} onPress={nav.search} testID="home-search" />
      </View>
    </View>
  );
}


/** Topic chips: For you, the YuhTopics and Your country; the chosen one is YuhShi indigo with white words. */
function Chips({ chip, onChip, country }: { chip: ChipId; onChip: (c: ChipId) => void; country: string | null }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const reduced = useReducedMotion();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" accessibilityLabel={w.t('home.chips')} contentContainerStyle={{ paddingHorizontal: edge, paddingBottom: space.sm, gap: space.xs }} {...({ dataSet: { part: 'scroll-row' } } as object)} testID="home-chips">
      {CHIPS.filter((c) => c !== 'country' || country).map((c) => {
        const on = c === chip;
        return (
          <Pressable
            key={c}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            aria-selected={on}
            onPress={() => onChip(c)}
            hitSlop={{ top: space.xxs, bottom: space.xxs }}
            style={({ pressed }) => [
              { minHeight: touchTarget.min - space.xs, paddingHorizontal: parts.chip.paddingInline + space.xs, borderRadius: parts.chip.radius, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.brand.fill : colors.background.card, borderWidth: borderWidth.hairline, borderColor: on ? colors.brand.fill : colors.border.subtle },
              Platform.OS === 'web' && !reduced ? ({ transitionProperty: 'background-color, border-color', transitionDuration: `${parts.press.duration * 2}ms` } as object) : null,
              pressStyle(pressed, reduced),
            ]}
            testID={`home-chip-${c}`}
          >
            <Text variant={parts.chip.label} color={on ? neutral.white : colors.text.primary} style={{ fontWeight: '600' }}>{w.t(`home.chip.${c}` as WordKey)}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A row rises a little into place the first time it shows; at once with reduced motion. */
function Rise({ children, testID }: { children: ReactNode; testID?: string }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (!reduced) Animated.timing(v, { toValue: 1, ...move('in'), useNativeDriver: Platform.OS !== 'web' }).start();
  }, [reduced, v]);
  return (
    <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [parts.home.rise, 0] }) }] }} testID={testID}>
      {children}
    </Animated.View>
  );
}

/**
 * A family: its Yuh name and one line about it, "All …" beside the name (the whole heading opens the family), then its
 * cards in a row that scrolls sideways, its shape while loading, or "Couldn't load · Try again" in place.
 */
function Family({ id, name, about, all, onAll, problem, onRetry, loading, tall = false, soon, children }: { id: string; name: string; about: string; all: string; onAll: () => void; problem: boolean; onRetry: () => void; loading: boolean; tall?: boolean; soon?: string; children: ReactNode }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const reduced = useReducedMotion();
  const size = tall ? parts.home.tall : parts.home.wide;
  return (
    <Rise testID={`home-${id}`}>
      <View style={{ paddingTop: space.lg, gap: space.sm }}>
        <Pressable accessibilityRole="link" accessibilityLabel={`${name}. ${about}. ${all}${soon ? `. ${soon}` : ''}`} onPress={onAll} style={({ pressed }) => [{ paddingHorizontal: edge, minHeight: touchTarget.min, gap: space.xxs }, pressStyle(pressed, reduced)]} testID={`home-${id}-all`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: space.sm, flexWrap: 'wrap' }}>
            <Text variant="heading.section" style={{ flexShrink: 1 }}>{name}</Text>
            {soon ? (
              <View style={{ borderRadius: radius.full, paddingHorizontal: space.sm, paddingVertical: space.xxs, backgroundColor: colors.background.secondary }} testID={`home-${id}-soon-chip`}>
                <Text variant="meta.footnote" tone="secondary" style={{ fontWeight: '600' }}>{soon}</Text>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xxs, marginStart: 'auto' }}>
              <Text variant="body.secondary" color={colors.brand.text} style={{ fontWeight: '600' }}>{all}</Text>
              <Icon name="forward" size={iconSize.sm} color={colors.brand.text} />
            </View>
          </View>
          <Text variant="body.secondary" tone="secondary" style={{ fontWeight: '600' }}>{about}</Text>
        </Pressable>
        {problem ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', paddingHorizontal: edge, gap: space.xs }} testID={`home-${id}-problem`}>
            <Text variant="body.secondary" tone="secondary">{w.t('home.couldntLoad')}</Text>
            <Button size="sm" variant="ghost" label={w.t('home.tryAgain')} onPress={onRetry} testID={`home-${id}-retry`} />
          </View>
        ) : loading ? (
          <View style={{ flexDirection: 'row', gap: space.sm, paddingHorizontal: edge }} aria-hidden testID={`home-${id}-loading`}>
            {[0, 1, 2].map((k) => (
              <View key={k} style={{ width: size.width, height: size.height, borderRadius: parts.home.cardRadius, backgroundColor: colors.background.secondary }} />
            ))}
          </View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="list" accessibilityLabel={name} contentContainerStyle={{ paddingHorizontal: edge, gap: space.sm, alignItems: 'flex-start' }} {...({ dataSet: { part: 'scroll-row' } } as object)} testID={`home-${id}-row`}>
            {children}
          </ScrollView>
        )}
      </View>
    </Rise>
  );
}

/** The fine see-through edge over every card, on light and dark and any picture. */
function Edge({ round = parts.home.cardRadius }: { round?: number }) {
  const { scheme } = useTheme();
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, start: 0, end: 0, bottom: 0, borderRadius: round, borderWidth: borderWidth.hairline, borderColor: scheme === 'dark' ? parts.home.edgeDark : parts.home.edgeLight }} />;
}

/** Words on a picture: plain white with the on-video shadow. */
function OnPic({ children, size = 'meta.footnote', bold = false, lines = 1 }: { children: ReactNode; size?: 'meta.footnote' | 'body.secondary' | 'label.control'; bold?: boolean; lines?: number }) {
  const shadow = useOnVideoShadow();
  return (
    <Text variant={size} color={neutral.white} numberOfLines={lines} style={[shadow.text, bold ? { fontWeight: '800' } : { fontWeight: '600' }]}>
      {children}
    </Text>
  );
}

/** One card label size for every family (owner, 2026-12-19 01:27): 14 bold white, flags at the same height. */
function KindTag({ name, flags }: { name: string; flags?: readonly string[] }) {
  const shadow = useOnVideoShadow();
  const big = PixelRatio.getFontScale() > 1.6;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.xxs }}>
      <Text variant="label.control" color={neutral.white} style={[shadow.text, { fontWeight: '800', fontSize: big ? parts.home.labelBig : parts.home.label }]}>{name}</Text>
      {flags?.slice(0, 3).map((c) => <Flag key={c} code={c} size={big ? parts.home.labelBig : parts.home.label} />)}
    </View>
  );
}

/** A small pill on a picture: Live, In 20 min, Ready offline, captions. */
function Pill({ children, live = false, icon }: { children: string; live?: boolean; icon?: IconName }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xxs, alignSelf: 'flex-start', borderRadius: radius.full, paddingHorizontal: space.sm, paddingVertical: space.xxs, backgroundColor: live ? colors.pulse.fill : cinemaDark.glass }}>
      {live && !icon ? <View aria-hidden style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: neutral.white }} /> : null}
      {icon ? <Icon name={icon} size={iconSize.xs} color={neutral.white} /> : null}
      <Text variant="meta.timestamp" color={neutral.white} style={{ fontWeight: '700' }}>{children}</Text>
    </View>
  );
}

/** What helps you watch (the agreed design): captions in your language, Sign language, New voice for new creators. */
function Helps({ item, captioned }: { item: Card; captioned: boolean | undefined }) {
  const { w } = useApp();
  return (
    <>
      {captioned ? <Pill icon="captions">{languageName(w.lang, w.lang)}</Pill> : null}
      {item.signed ? <Pill icon="sign-language">{w.t('home.signed')}</Pill> : null}
      {item.newVoice ? <Pill>{w.t('home.newVoice')}</Pill> : null}
    </>
  );
}

/** Tall cards (YuhDrops, YuhGlints): 140 × 236, the picture full bleed, the kind at the top and who at the foot. */
function TallCard({ item, drop = false, onPress, onMore }: { item: Card; drop?: boolean; onPress: () => void; onMore: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const big = PixelRatio.getFontScale() > 1.6;
  const kind = item.source && (drop || item.source.kind === 'yuhduet') ? SOURCE_NAMES[item.source.kind] : w.t(`video.kind.${item.format}` as WordKey);
  const captioned = item.captions?.tracks.some((t) => t.lang.split('-')[0] === w.lang);
  const who = drop && item.source ? item.title ?? nameOf(w, item.creator) : nameOf(w, item.creator);
  const width = big ? parts.home.tall.width * 1.4 : parts.home.tall.width;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${kind}. ${titleOf(w, item)}. ${nameOf(w, item.creator)}`} onPress={onPress} onLongPress={onMore} accessibilityActions={[{ name: 'more', label: w.t('home.why') }]} onAccessibilityAction={onMore} style={({ pressed }) => [{ width, minHeight: parts.home.tall.height, borderRadius: parts.home.cardRadius, overflow: 'hidden', backgroundColor: tintOf(item, colors.background.secondary) }, pressStyle(pressed, reduced)]} testID={`home-card-${item.id}`}>
      {item.still || item.thumb ? <StillImage id={item.id} cover thumb={!!item.thumb} /> : null}
      <OnVideo>
        <PassThroughScrims />
      </OnVideo>
      <View style={{ flex: 1, padding: space.sm, justifyContent: 'space-between', gap: space.sm }}>
        {drop ? (
          <View style={{ gap: space.xxs }}>
            <KindTag name={kind} flags={item.source?.countries ?? []} />
            {captioned ? <Pill icon="captions">{languageName(w.lang, w.lang)}</Pill> : null}
          </View>
        ) : (
          // YuhGlints (the agreed design): who made it at the top start, with their country, and the captions beside.
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.xs }}>
            <View aria-hidden>
              <View style={{ borderRadius: radius.full, borderWidth: 2, borderColor: neutral.white }}>
                <PersonDoor person={item.creator} inside><Avatar name={nameOf(w, item.creator)} size={26} hue={threadHue(item.creator?.userId)} /></PersonDoor>
              </View>
              {item.country ? (
                <View style={{ position: 'absolute', end: -space.xxs, bottom: -space.xxs }}>
                  <Flag code={item.country} size={iconSize.xs} ring={threadHue(item.creator?.userId)} />
                </View>
              ) : null}
            </View>
            <Helps item={item} captioned={captioned} />
          </View>
        )}
        {drop ? (
          <OnPic bold lines={2} size="label.control">{who}</OnPic>
        ) : (
          <View style={{ gap: space.xxs }}>
            {item.title ? <OnPic bold lines={2} size="label.control">{titleOf(w, item)}</OnPic> : null}
            <OnPic bold={!item.title} lines={1}>{who}</OnPic>
          </View>
        )}
      </View>
      <Edge />
    </Pressable>
  );
}

/** Wide cards (YuhVista, YuhSave): 280 × 158, then the creator's picture, the title and the quiet line under it. */
function WideCard({ item, onPress, onMore, ready = false, at }: { item: Card; onPress: () => void; onMore?: () => void; ready?: boolean; at?: number }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const big = PixelRatio.getFontScale() > 1.6;
  const kind = w.t(`video.kind.${item.format}` as WordKey);
  const width = big ? parts.home.wide.width * 1.15 : parts.home.wide.width;
  const captioned = item.captions?.tracks.some((t) => t.lang.split('-')[0] === w.lang);
  return (
    <View style={{ width, gap: space.xs }} testID={`home-card-${item.id}`}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${kind}. ${titleOf(w, item)}. ${nameOf(w, item.creator)}${ready ? `. ${w.t('home.ready')}` : ''}`} onPress={onPress} style={({ pressed }) => [{ width, height: (width * parts.home.wide.height) / parts.home.wide.width, borderRadius: parts.home.cardRadius, overflow: 'hidden', backgroundColor: tintOf(item, colors.background.secondary) }, pressStyle(pressed, reduced)]} testID={`home-card-${item.id}-picture`}>
        {item.still || item.thumb ? <StillImage id={item.id} cover thumb={!!item.thumb} /> : null}
        <OnVideo>
        <PassThroughScrims />
      </OnVideo>
        <View style={{ flex: 1, padding: space.sm, justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.xs, flexWrap: 'wrap' }}>
            {ready ? <Pill icon="saved-locally">{w.t('home.ready')}</Pill> : <KindTag name={kind} />}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.xs }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xxs, flexShrink: 1 }}>
              <Helps item={item} captioned={captioned} />
            </View>
            <Pill>{at !== undefined && at > 0 ? w.t('home.left', { time: clock(Math.max(0, item.seconds - at)) }) : clock(item.seconds)}</Pill>
          </View>
        </View>
        {at !== undefined && at > 0 ? (
          <View aria-hidden style={{ position: 'absolute', start: 0, end: 0, bottom: 0, height: 3, backgroundColor: cinemaDark.glass }}>
            <View style={{ width: `${Math.round(Math.min(1, at / Math.max(1, item.seconds)) * 100)}%`, height: 3, backgroundColor: brand.pulse }} />
          </View>
        ) : null}
        <Edge />
      </Pressable>
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
        <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <PersonDoor person={item.creator} inside><Avatar name={nameOf(w, item.creator)} size={32} hue={threadHue(item.creator?.userId)} /></PersonDoor>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
          <Text variant="body.secondary" numberOfLines={2} style={{ fontWeight: '700' }}>{titleOf(w, item)}</Text>
          <Text variant="meta.footnote" tone="secondary" numberOfLines={1}>{[nameOf(w, item.creator), mineralOf(item) ? w.t(`engagement.mineral.${mineralOf(item)}` as WordKey) : null, item.postedAt ? w.ago(item.postedAt).short : null].filter(Boolean).join(' · ')}</Text>
        </View>
        {onMore ? (
          <Pressable accessibilityRole="button" accessibilityLabel={w.t('home.why')} onPress={onMore} hitSlop={space.sm} style={{ width: touchTarget.min, height: touchTarget.min, alignItems: 'center', justifyContent: 'center', marginTop: -space.sm, marginEnd: -space.sm }} testID={`home-more-${item.id}`}>
            <Icon name="more" size={iconSize.sm} color={colors.text.secondary} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** YuhLive cards: who is live or what starts soon, in the person's own colour; Remind me for what starts soon. */
function LiveCard({ title, sub, badge, soon = false, hue, flag, picture, remind, onPress, testID }: { title: string; sub: string; badge: string; soon?: boolean; hue: string; flag: string | null; picture?: string | null; remind?: { on: boolean; press: () => void }; onPress: () => void; testID: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const big = PixelRatio.getFontScale() > 1.6;
  const width = big ? parts.home.tall.width * 1.4 : parts.home.tall.width;
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [picture]);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${badge}. ${title}. ${sub}`} onPress={onPress} style={({ pressed }) => [{ width, minHeight: parts.home.tall.height, borderRadius: parts.home.cardRadius, overflow: 'hidden', backgroundColor: hue }, pressStyle(pressed, reduced)]} testID={testID}>
      {/* The live picture (the host's camera, checked) or the YuhEvent's cover; else the host's colour and initials. */}
      {picture && !failed ? <PictureImage path={picture} testID={`${testID}-picture`} onFail={() => setFailed(true)} /> : null}
      <OnVideo>
        <PassThroughScrims />
      </OnVideo>
      <View style={{ flex: 1, padding: space.sm, justifyContent: 'space-between', gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.xxs }}>
          <Pill live={!soon} icon={soon ? 'events' : undefined}>{badge}</Pill>
          {flag ? <Flag code={flag} size={parts.home.label} /> : null}
        </View>
        <View style={{ alignItems: 'center' }} aria-hidden>
          {picture && !failed ? null : <Avatar name={title} size={56} hue={hue} />}
        </View>
        <View style={{ gap: space.xs }}>
          <OnPic bold lines={2} size="label.control">{title}</OnPic>
          <OnPic>{sub}</OnPic>
          {remind ? (
            <Pressable accessibilityRole="button" accessibilityState={{ selected: remind.on }} onPress={remind.on ? undefined : remind.press} style={({ pressed }) => [{ minHeight: touchTarget.min - space.sm, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: space.xxs, paddingHorizontal: space.sm, backgroundColor: remind.on ? colors.connection.fill : neutral.white }, pressStyle(pressed, reduced)]} testID={`${testID}-remind`}>
              {remind.on ? <Icon name="check" size={iconSize.sm} color={neutral.white} /> : <Icon name="notifications" size={iconSize.sm} color={brand.universe} />}
              <Text variant="meta.footnote" color={remind.on ? neutral.white : brand.universe} style={{ fontWeight: '700' }}>{remind.on ? w.t('home.reminded') : w.t('home.remind')}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      <Edge />
    </Pressable>
  );
}

/** A one-line widget with one button (Your YuhTurn, Finish watching), shown only when there is something to show. */
function Widget({ icon, title, detail, flag, action, actionIcon, onPress, progress, still, testID }: { icon: IconName; title: string; detail: string; flag?: string | null; action: string; actionIcon?: IconName; onPress: () => void; progress?: number; still?: Card; testID: string }) {
  const { colors } = useTheme();
  const { edge } = useSpacing();
  return (
    <Rise testID={testID}>
      <View style={{ marginHorizontal: edge, marginTop: space.lg, borderRadius: parts.home.cardRadius, backgroundColor: colors.background.card, padding: space.md, flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
        {still ? (
          // Finish watching (the agreed design): the video's picture, its progress along its foot.
          <View style={{ width: touchTarget.min * 1.75, aspectRatio: 16 / 9, borderRadius: radius.md, overflow: 'hidden', backgroundColor: tintOf(still, colors.background.secondary) }} aria-hidden>
            {still.still || still.thumb ? <StillImage id={still.id} cover thumb={!!still.thumb} /> : null}
            {progress !== undefined ? (
              <View style={{ position: 'absolute', start: 0, end: 0, bottom: 0, height: 3, backgroundColor: cinemaDark.glass }}>
                <View style={{ width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`, height: 3, backgroundColor: brand.pulse }} />
              </View>
            ) : null}
          </View>
        ) : (
          <View style={{ width: touchTarget.min, height: touchTarget.min, borderRadius: radius.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background.secondary }} aria-hidden>
            <Icon name={icon} size={iconSize.md} color={colors.brand.text} />
          </View>
        )}
        <View style={{ flex: 1, minWidth: 160, gap: space.xxs }}>
          <Text variant="body.primary" style={{ fontWeight: '700' }}>{title}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            {flag ? <Flag code={flag} size={iconSize.sm} /> : null}
            <Text variant="meta.footnote" tone="secondary" style={{ flexShrink: 1 }}>{detail}</Text>
          </View>

        </View>
        {actionIcon ? (
          <Pressable accessibilityRole="button" accessibilityLabel={action} onPress={onPress} style={({ pressed }) => [{ minWidth: touchTarget.min * 1.5, height: touchTarget.min, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.brand.fill }, pressStyle(pressed, false)]} testID={`${testID}-action`}>
            <Icon name={actionIcon} size={iconSize.sm} color={neutral.white} />
          </Pressable>
        ) : (
          <Button size="sm" label={action} onPress={onPress} testID={`${testID}-action`} />
        )}
        <Edge />
      </View>
    </Rise>
  );
}

/** YuhYarns first, like Facebook's stories in YuhShi's own design: Add a YuhYarn, then the people you keep up with
 * who have one up now, each on the picture of their newest (a text YuhYarn on its own colour). */
function Yarns({ yarns, me }: { yarns: Card[] | null; me: string | null }) {
  const { w } = useApp();
  const { colors, scheme } = useTheme();
  const { edge } = useSpacing();
  const reduced = useReducedMotion();
  const big = PixelRatio.getFontScale() > 1.6;
  const size = { width: big ? parts.home.yarn.width * 1.35 : parts.home.yarn.width, minHeight: parts.home.yarn.height };
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="list" accessibilityLabel="YuhYarns" contentContainerStyle={{ paddingHorizontal: edge, paddingTop: space.sm, gap: space.sm, alignItems: 'stretch' }} {...({ dataSet: { part: 'scroll-row' } } as object)} testID="home-yarns">
      <Pressable accessibilityRole="button" accessibilityLabel={w.t('home.addYarn')} onPress={() => requestCreate('yarns')} style={({ pressed }) => [{ ...size, borderRadius: parts.home.cardRadius, overflow: 'hidden', backgroundColor: scheme === 'dark' ? parts.home.mineLowDark : parts.home.mineLowLight }, pressStyle(pressed, reduced)]} testID="home-yarn-add">
        <View style={{ backgroundColor: colors.brand.fill, alignItems: 'center', paddingTop: space.md, paddingBottom: space.xl }} aria-hidden>
          <Avatar name={me ?? w.t('home.you')} size={40} hue={brand.human} />
        </View>
        <View style={{ alignItems: 'center', marginTop: -space.lg }} aria-hidden>
          <View style={{ borderRadius: radius.md, borderWidth: 3, borderColor: scheme === 'dark' ? parts.home.mineLowDark : parts.home.mineLowLight }}>
            <View style={{ width: 32, height: 32, borderRadius: radius.sm, backgroundColor: brand.spirit, borderStartWidth: 3, borderStartColor: brand.human, borderEndWidth: 3, borderEndColor: brand.pulse, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="add" size={iconSize.sm} color={neutral.white} />
            </View>
          </View>
        </View>
        <View style={{ flex: 1, justifyContent: 'flex-end', padding: space.xs }}>
          <Text variant="meta.footnote" align="center" style={{ fontWeight: '700' }}>{w.t('home.addYarn')}</Text>
        </View>
      </Pressable>
      {(yarns ?? []).map((y) => {
        const p = y.creator!;
        const name = nameOf(w, p);
        return (
          <Pressable key={p.userId} accessibilityRole="button" accessibilityLabel={w.t('discover.yarnOf', { name })} onPress={() => openYarns({ from: p.userId })} style={({ pressed }) => [{ ...size, borderRadius: parts.home.cardRadius, overflow: 'hidden', backgroundColor: tintOf(y, threadHue(p.userId)), padding: space.xs, justifyContent: 'space-between' }, pressStyle(pressed, reduced)]} testID={`home-yarn-${p.userId}`}>
            {y.still || y.thumb ? <StillImage id={y.id} cover thumb={!!y.thumb} /> : null}
            {typeof (y.card as { words?: unknown } | undefined)?.words === 'string' ? (
              // A text YuhYarn: its own words on its colour (the agreed design).
              <View aria-hidden style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, padding: space.sm, justifyContent: 'center', backgroundColor: cardOf(y).fill }}>
                <Text variant="meta.footnote" color={cardOf(y).ink} numberOfLines={5} style={{ fontWeight: '700' }}>{(y.card as { words: string }).words}</Text>
              </View>
            ) : null}
            <OnVideo>
        <PassThroughScrims />
      </OnVideo>
            <View aria-hidden style={{ alignSelf: 'flex-start' }}>
              {/* A new YuhYarn: the Fusion ring (indigo into teal); one you have watched: grey (the agreed design). */}
              <View style={{ borderRadius: radius.full, padding: 2, borderWidth: 2, ...(y.seen ? { borderColor: neutral.borderGrey } : { borderTopColor: fusion.indigo, borderStartColor: fusion.indigo, borderBottomColor: fusion.teal, borderEndColor: fusion.teal }) }} testID={`home-yarn-ring-${y.seen ? 'seen' : 'new'}`}>
                <PersonDoor person={p} inside><Avatar name={name} size={32} hue={threadHue(p.userId)} /></PersonDoor>
              </View>
              {p.country ? (
                <View style={{ position: 'absolute', end: -space.xxs, bottom: -space.xxs }}>
                  <Flag code={p.country} size={iconSize.xs} ring={threadHue(p.userId)} />
                </View>
              ) : null}
            </View>
            <OnPic bold lines={2}>{name}</OnPic>
            <Edge />
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** YuhWorld today: a greeting on this device's clock, the phrase of the day, and the clocks of the page's places. */
function WorldToday({ nav, now, clocks, name, languages }: { nav: Navigate; now: Date; clocks: string[]; name: string | null; languages?: string[] }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const reduced = useReducedMotion();
  const part = dayPart(now.getHours());
  const note = phraseOfTheDay(cultureNotes.notes as ReadonlyArray<{ id: string; place: string; langs: string[]; phrases: string[] }>, now);
  const phrase = note ? note.phrases[0]!.replace(/^./, (c) => c.toUpperCase()) : null;
  const other = greetingIn((cultureNotes as unknown as { greetings: Parameters<typeof greetingIn>[0] }).greetings, languages, w.lang, part);
  const speak = Platform.OS === 'web' && typeof globalThis !== 'undefined' && 'speechSynthesis' in globalThis;
  return (
    <Rise testID="home-world">
      <View style={{ paddingTop: space.lg, gap: space.sm }}>
        <Pressable accessibilityRole="link" accessibilityLabel={`${w.t('home.worldToday')}. ${w.t('home.allWorld')}`} onPress={() => nav.switchTo('world')} style={({ pressed }) => [{ paddingHorizontal: edge, minHeight: touchTarget.min, gap: space.xxs }, pressStyle(pressed, reduced)]} testID="home-world-all">
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: space.sm }}>
            <Text variant="heading.section" style={{ flexShrink: 1 }}>{w.t('home.worldToday')}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xxs, marginStart: 'auto' }}>
              <Text variant="body.secondary" color={colors.brand.text} style={{ fontWeight: '600' }}>{w.t('home.allWorld')}</Text>
              <Icon name="forward" size={iconSize.sm} color={colors.brand.text} />
            </View>
          </View>
          <Text variant="body.secondary" tone="secondary" style={{ fontWeight: '600' }}>{name ? w.t(`home.greeting.${part}` as WordKey, { name }) : w.t(`home.greetingPlain.${part}` as WordKey)}{other ? ` · ${w.t('home.greetingIn', { words: other.words, language: languageName(w.lang, other.lang) })}` : ''}</Text>
        </Pressable>
        {note && phrase ? (
          <View style={{ marginHorizontal: edge, borderRadius: parts.home.cardRadius, backgroundColor: colors.background.card, padding: space.md, flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }} testID="home-phrase">
            <Flag code={note.place} size={iconSize.lg} />
            <View style={{ flex: 1, minWidth: 160, gap: space.xxs }}>
              <Text variant="meta.footnote" tone="secondary">{w.t('home.phrase')}</Text>
              <Text variant="body.primary" style={{ fontWeight: '700' }} {...({ lang: note.langs[0] } as object)}>{phrase}</Text>
              <Text variant="meta.footnote" tone="secondary">{w.t(`culture.${note.id}` as WordKey)}</Text>
            </View>
            {speak ? (
              <Button size="sm" variant="secondary" icon="sound" label={w.t('home.hear')} onPress={() => {
                try {
                  const u = new SpeechSynthesisUtterance(phrase);
                  u.lang = note.langs[0] ?? 'en';
                  speechSynthesis.cancel();
                  speechSynthesis.speak(u);
                } catch {
                  // The device has no voice for it: nothing is said, nothing breaks.
                }
              }} testID="home-hear" />
            ) : null}
            <Edge />
          </View>
        ) : null}
        {/* Phrase of the day, brought to you by one business per country a day (registers/ads.v1.json places.today). */}
        {note && phrase ? <View style={{ marginHorizontal: edge }}><Suspense fallback={null}><AdSlot nav={nav} place="today" frame={false} /></Suspense></View> : null}
        {clocks.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="list" accessibilityLabel={w.t('home.clocks')} contentContainerStyle={{ paddingHorizontal: edge, gap: space.sm }} {...({ dataSet: { part: 'scroll-row' } } as object)} testID="home-clocks">
            {clocks.map((c) => {
              const zone = places.find((p) => p.code === c)?.timeZones[0];
              const t = zone ? timeIn(zone, now, w.lang) : null;
              const label = [w.country(c), t ? `${t.time} · ${w.t(`home.part.${dayPart(t.hour)}` as WordKey)}` : null].filter(Boolean).join(', ');
              return (
                <Pressable key={c} accessibilityRole="link" accessibilityLabel={label} onPress={() => {
                  choosePlace(c);
                  nav.open('world.country');
                }} style={({ pressed }) => [{ minWidth: 118, borderRadius: parts.home.cardRadius, backgroundColor: colors.background.card, padding: space.md, gap: space.xxs }, pressStyle(pressed, reduced)]} testID={`home-clock-${c}`}>
                  <Flag code={c} size={iconSize.md} />
                  <Text variant="body.secondary" style={{ fontWeight: '700' }} numberOfLines={2}>{w.country(c)}</Text>
                  {t ? <Text variant="meta.footnote" tone="secondary">{`${t.time} · ${w.t(`home.part.${dayPart(t.hour)}` as WordKey)}`}</Text> : null}
                  <Edge />
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>
    </Rise>
  );
}

/** The Meet someone now card: YuhHop or Open YuhMeet; for new people, larger with the safety line. */
function MeetCard({ nav, isNew }: { nav: Navigate; isNew: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { edge, compact } = useSpacing();
  return (
    <View style={[{ marginHorizontal: edge, borderRadius: radius.xl, padding: compact ? space.md : space.lg, gap: space.md, backgroundColor: colors.brand.fill }, Platform.OS === 'web' ? ({ backgroundImage: `linear-gradient(160deg, ${brand.spirit}, ${brand.spirit} 30%, ${brand.human})` } as object) : null]} testID={isNew ? 'home-meet-new' : 'home-meet-card'}>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.md }}>
        <View aria-hidden style={{ width: 52, height: 52, borderRadius: radius.full, backgroundColor: cinemaDark.glass, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="yuhshi" size={iconSize.lg} color={neutral.white} />
        </View>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 160, minWidth: 0, gap: space.xxs }}>
          <Text variant="heading.card" color={neutral.white} accessibilityRole="header">{w.t('home.meet')}</Text>
          <Text variant="body.secondary" color={neutral.white}>{isNew ? w.t('home.meetNew') : w.t('home.meetBody')}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <OnFillButton label="YuhHop" main onPress={() => nav.open('world.now')} testID="home-meet-hop" />
        <OnFillButton label={w.t('home.openMeet')} onPress={() => nav.open('discover.meet')} testID="home-meet-open" />
      </View>
      {isNew ? (
        <View style={{ flexDirection: 'row', gap: space.xs, alignItems: 'flex-start' }}>
          <Icon name="check" size={iconSize.sm} color={neutral.white} />
          <Text variant="meta.footnote" color={neutral.white} style={{ flex: 1 }}>{w.t('home.safeFirst')}</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * The Meet card's two buttons (rule 30): the same white pill for both; the main one, YuhHop, only has its word bold and
 * a step larger (`parts.mainAction`). The small button's height (rule 33).
 */
function OnFillButton({ label, onPress, main = false, testID }: { label: string; onPress: () => void; main?: boolean; testID: string }) {
  const reduced = useReducedMotion();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [{ flexGrow: 1, flexBasis: 130, minHeight: touchTarget.min, paddingHorizontal: space.md, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: neutral.white }, pressStyle(pressed, reduced)]} testID={testID}>
      <Text variant={main ? 'body.primary' : 'label.control'} color={brand.spirit} align="center" style={{ fontWeight: main ? '700' : '600' }}>{label}</Text>
    </Pressable>
  );
}

/** For someone new: the card under YuhYarns, then people to say hello to (age-checked, chosen to be met, never blocked). */
function MeetTop({ nav, people, asked, onHello }: { nav: Navigate; people: MeetPerson[] | null; asked: Record<string, boolean>; onHello: (p: MeetPerson) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const big = PixelRatio.getFontScale() > 1.6;
  return (
    <Rise testID="home-meet-top">
      <View style={{ paddingTop: space.lg, gap: space.md }}>
        <MeetCard nav={nav} isNew />
        {people && people.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="list" accessibilityLabel={w.t('home.people')} contentContainerStyle={{ paddingHorizontal: edge, gap: space.sm }} {...({ dataSet: { part: 'scroll-row' } } as object)} testID="home-meet-people">
            {people.map((p) => (
              <View key={p.userId} style={{ width: big ? 240 : 176, borderRadius: parts.home.cardRadius, backgroundColor: colors.background.card, padding: space.md, alignItems: 'center', gap: space.xxs }} testID={`home-person-${p.userId}`}>
                <View aria-hidden>
                  <PersonDoor person={p} inside><Avatar name={nameOf(w, p)} size={56} hue={threadHue(p.userId)} /></PersonDoor>
                  {p.country ? (
                    <View style={{ position: 'absolute', end: -space.xxs, bottom: -space.xxs }}>
                      <Flag code={p.country} size={iconSize.sm} ring={colors.background.card} />
                    </View>
                  ) : null}
                </View>
                <Text variant="body.secondary" align="center" numberOfLines={2} style={{ fontWeight: '700' }}>{nameOf(w, p)}</Text>
                <Text variant="meta.footnote" tone="secondary" align="center" numberOfLines={2}>{[p.country ? w.country(p.country) : null, ...p.languages.slice(0, 2).map((l) => languageName(w.lang, l))].filter(Boolean).join(' · ')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xxs, paddingVertical: space.xxs }}>
                  {p.interests.slice(0, 2).map((i) => (
                    <View key={i} style={{ borderRadius: radius.full, paddingHorizontal: space.sm, paddingVertical: 2, backgroundColor: colors.background.secondary }}>
                      <Text variant="meta.timestamp" style={{ fontWeight: '600' }}>{w.t(`interest.${i}` as WordKey)}</Text>
                    </View>
                  ))}
                </View>
                <Button size="sm" fullWidth label={asked[p.userId] ? w.t('home.helloSent') : w.t('home.sayHello')} disabled={asked[p.userId] === true} onPress={() => onHello(p)} testID={`home-hello-${p.userId}`} />
                <Edge />
              </View>
            ))}
          </ScrollView>
        ) : null}
      </View>
    </Rise>
  );
}

/** For everyone else: one small card before the end (YuhMeet lives in YuhWorld). */
function MeetEnd({ nav }: { nav: Navigate }) {
  return (
    <Rise testID="home-meet-end">
      <View style={{ paddingTop: space.xl }}>
        <MeetCard nav={nav} isNew={false} />
      </View>
    </Rise>
  );
}

function languageName(lang: string, code: string): string {
  try {
    return new Intl.DisplayNames([lang], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}
