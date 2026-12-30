/**
 * The one way an ad shows anywhere in YuhShi (registers/ads.v1.json): the place asks for one ad for what is open now, and
 * draws nothing when there is none. Every ad says "Ad"; tapping that says why it is shown, with Hide and Report. On YuhShi
 * Lite and with less data nothing is asked for. A view counts once half of it was on the screen for a second.
 */
import { useCallback, useEffect, useRef, useState, type ComponentRef, type RefObject, type ReactNode } from 'react';
import { Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { ads as ADS, canSeeLess, topicWord, type AdPlace } from '@yuhshi/registers/ads';
import { borderWidth, parts, space, touchTarget } from '@yuhshi/tokens';
import { Button, cardLift, Choice, Icon, Row, Text, TextField, useTheme } from '@yuhshi/ui';
import { adAllowedNow, adAskNow, adShownNow, dropAd, keepShownAd, keptAd, mayShowAd, seeLess, withOf, type HouseCard, type ShownAd } from '../ads';
import { openApp } from '../store';
import { openService } from '../work';
import { openOutside } from '../outside';
import { useApp } from '../context';
import { openExperience } from '../explore-bus';
import { openCourse, openLesson } from '../learn-bus';
import { openListing, type MarketCard } from '../market';
import { useLocalPrice } from '../local-price';
import { eventWhen, openEvent, type EventView } from '../event-bus';
import type { Navigate } from '../screens/Shell';
import { isolate } from '../text-breaks';
import { requestCreate, requestWatch } from '../viewer-bus';
import { AdCreator, AdExtraPart, AdOffer } from './AdExtra';
import { AdBy, AdHead } from './AdHead';
import { AdVideo } from './AdVideo';
import { AdTalk, BoostAd, CarouselAd, CollectionAd, LeadSheet, PhotoAd, ShopAd, SlideshowAd, VideoAd } from './AdKinds';
import { AppSheet } from './AppSheet';
import { LearnCard, LessonCard, stillPath } from './LessonCard';
import { MarketCardView } from './ListingCard';
import { PictureImage, StillImage } from './Still';
import { needWords } from '../needs';

const A = parts.ads;
type Ask = { place: AdPlace; country?: string | null; topic?: string | null; query?: string | null; /** The title of what it stands beside, for ads about a town; compared and not kept. */ near?: string | null; /** A YuhSpace feed: the space (its owner switches ads on). */ space?: string | null; /** In-stream: the long video it comes in. */ video?: string | null; /** An ad already here (saved ads): shown as it is, nothing asked. */ given?: ShownAd | null };

/** The small dark "Ad" mark. Never in another word, colour or size. */
export function AdMark() {
  const { w } = useApp();
  return (
    <View style={{ alignSelf: 'flex-start', backgroundColor: A.mark, borderRadius: A.markRadius, borderWidth: borderWidth.hairline, borderColor: A.markLine, paddingHorizontal: space.sm, paddingVertical: space.xxs }}>
      <Text variant="meta.footnote" color={A.markText} style={{ fontWeight: '700' }}>{w.t('ads.mark')}</Text>
    </View>
  );
}

/** One ad for a place, or null. Asked again when what is open changes; a search is asked only once typing rests. */
export function useAd(ask: Ask): { ad: ShownAd | null; /** Asked, and there is none (or it was hidden). */ none: boolean; hide: () => void; /** YuhShi's own card, with no paid ad in a list place. */ house: HouseCard | null } {
  const { session, lite, platform, snap, w } = useApp();
  const [ad, setAd] = useState<ShownAd | null>(null);
  const [house, setHouse] = useState<HouseCard | null>(null);
  const [none, setNone] = useState(false);
  const { place, country = null, topic = null, query = null, near = null, space: spaceId = null, video = null, given = null } = ask;
  const quiet = lite || platform.reducedData?.() === true || snap.connection === 'offline';
  // A slot that already showed an ad may ask again (what is open changed); the visit's limit is for new places.
  const mine = useRef(false);
  const who = useRef<string | null>(null);
  who.current = snap.me?.userId ?? null;
  useEffect(() => {
    let live = true;
    setAd(null);
    setHouse(null);
    setNone(false);
    if (given) return setAd(given);
    const key = JSON.stringify([place, country, topic, query, near, spaceId, video, w.lang]);
    const kept = quiet ? null : keptAd(key, who.current);
    if (kept) {
      mine.current = true;
      return setAd(kept);
    }
    // One ad in any few minutes of use, across every place (registers/ads.v1.json visit).
    if (quiet || (place === 'search' && !query) || (!mine.current && !adAllowedNow(place))) return setNone(true);
    const t = setTimeout(() => {
      // The hour and the day by this device's own clock, for ads that run only then; nothing else about the person.
      const now = adAskNow();
      void session.api.post<{ ad: ShownAd | null; house?: HouseCard | null }>('/v1/ads/one', { place, country, topic, query, lang: w.lang, ...now, ...(near ? { near } : {}), ...(spaceId ? { space: spaceId } : {}), ...(video ? { video } : {}) }).then((r) => {
        if (!live) return;
        // Someone who wants less of this sees none: it is left out here, before it is seen, and nobody is told.
        const left = r.ok && !!r.data.ad && !mayShowAd(platform, r.data.ad);
        const got = r.ok && r.data.ad && !left ? withOf(r.data.ad, { language: w.lang, topic, device: now.device, hour: now.hour }) : null;
        if (got) {
          mine.current = true;
          adShownNow(place);
          keepShownAd(key, who.current, got);
        }
        setAd(got);
        setHouse(r.ok && !got && !left ? (r.data.house ?? null) : null);
        setNone(!r.ok || !got);
      });
    }, query ? 700 : 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [session, place, country, topic, query, near, quiet, w.lang, spaceId, video, given, platform]);
  const hide = useCallback(() => {
    if (ad) dropAd(ad.id);
    setAd(null);
    setHouse(null);
    setNone(true);
  }, [ad]);
  return { ad, none, hide, house };
}

/** Counts the view once at least half of it has been on the screen for a second. */
export function useSeen(ad: ShownAd | null): RefObject<ComponentRef<typeof View> | null> {
  const { session } = useApp();
  const ref = useRef<ComponentRef<typeof View>>(null);
  const { height, width } = useWindowDimensions();
  useEffect(() => {
    if (!ad) return;
    let since: number | null = null;
    const t = setInterval(() => {
      if (Platform.OS === 'web' && typeof document !== 'undefined' && document.visibilityState === 'hidden') return void (since = null);
      ref.current?.measureInWindow((x, y, wide, tall) => {
        const up = Math.min(y + tall, height) - Math.max(y, 0);
        const over = Math.min(x + wide, width) - Math.max(x, 0);
        if (!wide || !tall || up * Math.max(0, over) < (wide * tall) / 2 || up <= 0) return void (since = null);
        since ??= Date.now();
        if (Date.now() - since < A.seenMs) return;
        clearInterval(t);
        void session.api.post(`/v1/ads/shows/${ad.show}`, { did: 'seen', of: ad.of });
      });
    }, A.lookMs);
    return () => clearInterval(t);
  }, [ad, height, width, session]);
  return ref;
}

const OPENS = { listing: openListing, event: openEvent, lesson: openLesson, course: openCourse, experience: openExperience, app: openApp, service: openService };
/** Opens one card of a carousel: its page or its thing, counted as the ad's tap. */
export function useOpenCard(nav: Navigate) {
  const { session } = useApp();
  return (ad: ShownAd, card: NonNullable<ShownAd['cards']>[number]) => {
    const told = session.api.post<{ link?: string }>(`/v1/ads/shows/${ad.show}`, { did: 'tap', of: ad.of });
    if (card.thing.kind && card.thing.id && card.thing.kind in OPENS) return OPENS[card.thing.kind as keyof typeof OPENS](nav, card.thing.id);
    if (card.host) {
      // Like every address that leaves YuhShi: the site and what YuhCheck says first.
      void told.then(async () => {
        const r = await session.api.get<{ cards: Array<{ id: string; link: string | null }> }>(`/v1/ads/shows/${ad.show}/cards`);
        const link = r.ok ? r.data.cards.find((c) => c.id === card.id)?.link : null;
        if (link) openOutside(link);
      });
    }
  };
}
export function useOpenAd(nav: Navigate) {
  const { session } = useApp();
  return (ad: ShownAd) => {
    const told = session.api.post<{ link?: string }>(`/v1/ads/shows/${ad.show}`, { did: 'tap', of: ad.of });
    const { kind, id } = ad.thing;
    if (kind === 'link') {
      // Like every address that leaves YuhShi: the site and what YuhCheck says first.
      void told.then((r) => { if (r.ok && r.data.link) openOutside(r.data.link); });
    } else if (kind && id && kind in OPENS) OPENS[kind as keyof typeof OPENS](nav, id);
  };
}

/** Why someone sees an ad, in the words of what was used: the place, the country, the language, the topic. */
export function WhySheet({ ad, place, country, open, onClose, onHide, nav }: { ad: ShownAd; place: AdPlace; country: string | null; open: boolean; onClose: () => void; onHide: () => void; nav?: Navigate }) {
  const { w, session, platform, country: mine } = useApp();
  const [less, setLess] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [saved, setSaved] = useState(ad.saved === true);
  const [done, setDone] = useState(false);
  type Reason = (typeof safety.reasons)[number]['id'];
  const where = place === 'country' && country ? country : mine;
  const close = () => {
    setReporting(false);
    onClose();
    if (done || less) onHide();
  };
  return (
    <AppSheet open={open} title={w.t(reporting ? 'ads.report' : less ? 'ads.less' : 'ads.why')} onClose={close} testID="ad-why">
      {done ? (
        <View style={{ gap: space.md }}>
          <Text variant="body.primary" testID="ad-reported">{w.t('ads.reported')}</Text>
          <Button fullWidth label={w.t('common.close')} onPress={close} testID="ad-why-close" />
        </View>
      ) : less ? (
        <View style={{ gap: space.md }}>
          <Text variant="body.primary" accessibilityLiveRegion="polite" testID="ad-less-says">{w.t('ads.less.done', { subject: w.t(`ads.subject.${ad.subject}` as WordKey), days: w.number(ADS.less.everyDays) })}</Text>
          <Button fullWidth variant="secondary" label={w.t('common.undo')} onPress={() => { seeLess(platform, ad.subject!, false); setLess(false); }} testID="ad-less-undo" />
        </View>
      ) : reporting ? (
        <Choice<Reason> flush label={w.t('ads.reportWhy')} layout="full" value={null} options={safety.reasons.map((r) => ({ value: r.id, label: w.t(`safety.reason.${r.id}` as WordKey) }))}
          onChange={(reason) => {
            setDone(true);
            void session.queue('report.filed', newId('report'), { subjectKind: 'ad', subjectId: ad.id, reason });
          }} testID="ad-report-reason" />
      ) : (
        <View style={{ gap: space.sm }}>
          <Text variant="body.primary" testID="ad-why-words">
            {[w.t(ad.why.search ? 'ads.because.search' : (`ads.because.${place}` as WordKey)), ad.why.country && where ? w.t('ads.because.inCountry', { country: w.country(where) }) : null, ad.why.language ? w.t('ads.because.language') : null, ad.why.topic && topicWord(ad.format, ad.why.topic) ? w.t('ads.because.topic', { topic: w.t(topicWord(ad.format, ad.why.topic) as WordKey) }) : null, ad.why.hour ? w.t('ads.because.hour') : null, ad.why.device ? w.t('ads.because.device') : null, ad.why.town ? w.t('ads.because.town') : null].filter(Boolean).join(' ')}
          </Text>
          <Text variant="body.secondary" tone="secondary">{w.t('ads.paidBy', { business: isolate(ad.by) })} {w.t('ads.noTracking')}</Text>
          <View>
            <Row icon={saved ? 'check' : 'rail-save'} action title={w.t(saved ? 'ads.unsaveAd' : 'ads.saveAd')} onPress={() => {
              void session.api.post(`/v1/ads/${ad.id}/save`, { on: !saved });
              setSaved((x) => !x);
            }} testID="ad-save" />
            {nav ? <Row icon="text-card" action title={w.t('ads.mine')} onPress={() => { onClose(); nav.open('ads.mine'); }} testID="ad-mine" /> : null}
            <Row icon="hide" action title={w.t('ads.hide')} onPress={() => {
              void session.api.post(`/v1/ads/${ad.id}/hide`, {});
              onClose();
              onHide();
            }} testID="ad-hide" />
            {canSeeLess(ad.subject) ? <Row icon="filter" action title={w.t('ads.less')} detail={w.t(`ads.subject.${ad.subject}` as WordKey)} onPress={() => { seeLess(platform, ad.subject!, true); setLess(true); }} testID="ad-less" /> : null}
            <Row icon="report" danger action title={w.t('ads.report')} onPress={() => setReporting(true)} testID="ad-report" />
          </View>
        </View>
      )}
    </AppSheet>
  );
}

/** The mark over an ad's corner, or on its own line: a tap says why it is shown. */
export function MarkButton({ over = false, onPress }: { over?: boolean; onPress: () => void }) {
  const { w } = useApp();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={w.t('ads.markSaid')} onPress={onPress} hitSlop={space.sm} style={over ? { position: 'absolute', top: space.lg, start: space.lg, minWidth: touchTarget.min, minHeight: touchTarget.min, zIndex: 2, padding: space.xs } : { minHeight: touchTarget.min, justifyContent: 'center', alignSelf: 'flex-start' }} testID="ad-mark">
      <AdMark />
    </Pressable>
  );
}

/** An ad with its own words: a wide picture over them, or a square one beside them. */
export function AdWords({ ad, picture, video, wide, bare = false, onPress }: { /** A moving picture in place of the photo. */ video?: string | null; ad: Pick<ShownAd, 'by' | 'headline' | 'words' | 'host' | 'lang'>; picture: string | null; wide: boolean; /** The words alone, under a moving picture. */ bare?: boolean; onPress?: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const stacked = wide || width < 300;
  const words = (
    <View style={{ gap: space.xxs, ...(stacked ? {} : { flex: 1, minWidth: 0 }) }}>
      <Text variant="body.primary" style={{ fontWeight: '700' }} {...({ dir: 'auto', lang: ad.lang } as object)}>{ad.headline || w.t('ads.f.headline')}</Text>
      <Text variant="body.secondary" {...({ dir: 'auto', lang: ad.lang } as object)}>{ad.words || w.t('ads.f.words')}</Text>
      <AdBy by={ad.by} host={ad.host} />
    </View>
  );
  const face = (
    <View style={{ flexDirection: stacked ? 'column' : 'row', gap: space.md, alignItems: stacked ? 'stretch' : 'center' }}>
      {bare ? null : <View style={{ ...(wide ? { width: '100%', aspectRatio: 16 / 9 } : { width: A.square, height: A.square }), borderRadius: A.squareRadius, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
        {video ? <StillImage id={video} cover /> : picture ? <PictureImage path={picture} testID="ad-picture" /> : null}
      </View>}
      {words}
    </View>
  );
  return onPress ? <Pressable accessibilityRole="link" accessibilityLabel={`${w.t('ads.mark')}. ${ad.headline}. ${ad.words}. ${ad.by}`} onPress={onPress} testID="ad-open">{face}</Pressable> : face;
}

/** A country window's moving picture: the still with Play, then the video with its sound. */
function WindowVideo({ ad }: { ad: ShownAd }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [go, setGo] = useState(false);
  const v = ad.video!;
  return (
    <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: A.squareRadius, overflow: 'hidden', backgroundColor: colors.background.secondary }} testID="ad-video">
      {go ? <AdVideo id={v.id} copies={v.copies} label={ad.headline ?? ad.by} show={ad.show} cut={v} /> : (
        <Pressable accessibilityRole="button" accessibilityLabel={w.t('ads.playVideo', { seconds: Math.round(v.seconds) })} onPress={() => setGo(true)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} testID="ad-video-play">
          <StillImage id={v.id} cover />
          <View style={{ width: touchTarget.min, height: touchTarget.min, borderRadius: touchTarget.min, backgroundColor: A.mark, borderWidth: borderWidth.hairline, borderColor: A.markLine, alignItems: 'center', justifyContent: 'center' }}><Icon name="play" color={A.markText} /></View>
        </Pressable>
      )}
    </View>
  );
}

/** A sponsored mission beside YuhShi's own: who pays, what to show, the reward in words, and taking part. */
function MissionCard({ ad, nav, onOpen }: { ad: ShownAd; nav: Navigate; onOpen: () => void }) {
  const { w } = useApp();
  return (
    <View style={{ gap: space.sm }}>
      <AdWords ad={ad} picture={`/v1/ads/${ad.id}/picture?w=360`} wide={false} />
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
        <Icon name="mission" />
        <Text variant="body.secondary" style={{ flex: 1, minWidth: 0 }} testID="ad-reward">{w.t('ads.reward', { reward: isolate(ad.reward ?? '') })}</Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button icon="add" label={w.t('missions.takePart')} onPress={() => { onOpen(); requestCreate('glints', ad.tag); }} testID="ad-mission-take" />
        <Button variant="secondary" icon="play" label={w.t('missions.see')} onPress={() => { onOpen(); requestWatch({ kind: 'topic', topics: [ad.tag!] }); nav.switchTo('discover'); }} testID="ad-mission-see" />
      </View>
    </View>
  );
}

/** What an ad promotes on YuhShi, as its own card, with its own title, date and price. */
function ThingCard({ ad, nav, width, open }: { ad: ShownAd; nav: Navigate; width?: number | undefined; open: () => void }) {
  const { w, session } = useApp();
  const narrow = useWindowDimensions().width;
  const price = useLocalPrice();
  const { kind, id } = ad.thing;
  const [thing, setThing] = useState<MarketCard | EventView | { title: string; still: string | null; seconds: number; lessonCount: number; teacher: Parameters<typeof LearnCard>[0]['by']; rating: number | null } | null>(null);
  useEffect(() => {
    let live = true;
    setThing(null);
    const path = kind === 'listing' ? `/v1/market/items/${id}` : kind === 'event' ? `/v1/events/${id}` : kind === 'course' ? `/v1/learn/courses/${id}` : null;
    if (path) void session.api.get<Record<string, never>>(path).then((r) => live && r.ok && setThing(((r.data as Record<string, unknown>).item ?? (r.data as Record<string, unknown>).event ?? (r.data as Record<string, unknown>).course) as never));
    return () => {
      live = false;
    };
  }, [kind, id, session]);
  if (kind === 'lesson') return <LessonCard id={id!} nav={nav} onPress={open} testID="ad-open" />;
  // A promoted app, service or experience: its own name, from YuhStore, YuhWork or YuhExplore, with a plain way in.
  if (kind === 'app' || kind === 'service' || kind === 'experience') {
    const title = ad.thing.title ?? '';
    // In very little room (small phones, large text) the picture sits above the words, so no name breaks.
    const stacked = narrow < 300;
    return (
      <Pressable accessibilityRole="link" accessibilityLabel={`${w.t('ads.mark')}. ${title}. ${ad.by}`} onPress={open} style={{ flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'flex-start' : 'center', gap: space.md, minHeight: touchTarget.min }} testID="ad-open">
        <View style={{ width: A.square, height: A.square, borderRadius: A.squareRadius, alignItems: 'center', justifyContent: 'center', backgroundColor: A.mark }}>
          <Icon name={kind === 'app' ? 'studio' : kind === 'service' ? 'services' : 'passport'} color={A.markText} />
        </View>
        <View style={{ ...(stacked ? { alignSelf: 'stretch' } : { flex: 1 }), minWidth: 0, gap: space.xxs }}>
          <Text variant="body.primary" style={{ fontWeight: '700' }} {...({ dir: 'auto' } as object)}>{title}</Text>
          <Text variant="meta.footnote" tone="secondary">{w.t(`ads.thing.${kind}` as WordKey)}</Text>
          <AdBy by={ad.by} />
        </View>
      </Pressable>
    );
  }
  if (!thing) return null;
  if (kind === 'listing') return <MarketCardView card={thing as MarketCard} {...(width ? { width } : {})} onPress={open} />;
  if (kind === 'event') {
    const e = thing as EventView;
    const line = [e.live ? w.t('events.liveNow') : eventWhen(w, e.startsAt), e.priceCents ? w.t('tickets.card', { price: price(e.priceCents) }) : w.t('learn.free')].join(' · ');
    return (
      <Pressable accessibilityRole="link" accessibilityLabel={`${w.t('ads.mark')}. ${e.title}. ${line}`} onPress={open} style={{ gap: space.sm }} testID="ad-open">
        {e.cover ? <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: A.squareRadius, overflow: 'hidden' }}><PictureImage path={`/v1/events/${e.id}/cover?w=720`} /></View> : null}
        <View style={{ gap: space.xxs }}>
          <Text variant="body.primary" style={{ fontWeight: '700' }} {...({ dir: 'auto' } as object)}>{e.title}</Text>
          <Text variant="body.secondary" tone="secondary">{line}</Text>
        </View>
      </Pressable>
    );
  }
  const c = thing as { title: string; still: string | null; seconds: number; lessonCount: number; teacher: Parameters<typeof LearnCard>[0]['by']; rating: number | null };
  const details = w.tn('learn.lessons', c.lessonCount);
  return <LearnCard picture={c.still ? stillPath(c.still) : null} corner={w.t('learn.minutes', { n: w.number(Math.round(c.seconds / 60)) })} progress={0} title={c.title} by={c.teacher} details={details} rating={c.rating} label={`${w.t('ads.mark')}. ${c.title}. ${details}`} onPress={open} testID="ad-open" />;
}

/**
 * An ad in its place. `width` sizes it like the cards beside it (YuhMarket's grid); `frame` puts it in a card of its own;
 * `onAd` says whether there is one, for a place that waits for it (between YuhHop matches).
 */
export function AdSlot({ nav, width, frame = true, onAd, footer, ...ask }: Ask & { nav: Navigate; width?: number | undefined; frame?: boolean; onAd?: (there: boolean) => void; footer?: ReactNode }) {
  const { colors } = useTheme();
  const { w } = useApp();
  const { ad, none, hide, house } = useAd(ask);
  const [asking, setAsking] = useState(false);
  const [leading, setLeading] = useState(false);
  const ref = useSeen(ad);
  const openAd = useOpenAd(nav);
  const openCardOf = useOpenCard(nav);
  const [why, setWhy] = useState(false);
  useEffect(() => {
    if (ad) onAd?.(true);
    else if (none) onAd?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ad, none]);
  if (!ad) return house ? <HouseSlot card={house} nav={nav} place={ask.place} frame={frame} /> : null;
  // The phrase of the day's one line: brought to you by the business, under YuhWorld today.
  if (ask.place === 'today') {
    return (
      <View ref={ref} collapsable={false} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }} testID="ad-today">
        <MarkButton onPress={() => setWhy(true)} />
        <Pressable accessibilityRole="link" accessibilityLabel={`${w.t('ads.mark')}. ${w.t('ads.today', { business: ad.by })}. ${ad.headline ?? ''}`} onPress={() => openAd(ad)} style={{ flex: 1, minWidth: 160, minHeight: touchTarget.min, justifyContent: 'center' }} testID="ad-open">
          <Text variant="meta.footnote" tone="secondary">{w.t('ads.today', { business: isolate(ad.by) })}</Text>
          {ad.headline ? <Text variant="body.secondary" style={{ fontWeight: '700' }} {...({ dir: 'auto', lang: ad.lang } as object)}>{ad.headline}</Text> : null}
        </Pressable>
        <WhySheet ad={ad} place={ask.place} country={ask.country ?? null} open={why} onClose={() => setWhy(false)} onHide={hide} />
      </View>
    );
  }
  const own = ad.headline === undefined;
  const listing = own && ad.thing.kind === 'listing';
  const over = listing || (ad.format === 'window' && !ad.video);
  const open = () => openAd(ad);
  const openCard = (c: NonNullable<ShownAd['cards']>[number]) => openCardOf(ad, c);
  // Facebook's kinds, drawn YuhShi's way (AdKinds); the older kinds as before.
  const button = ad.format === 'lead' ? () => setLeading(true) : ad.format === 'message' ? () => setAsking(true) : open;
  const kinds: Partial<Record<string, ReactNode>> = {
    photo: <PhotoAd ad={ad} open={open} onButton={button} />, lead: <PhotoAd ad={ad} open={button} onButton={button} />, message: <PhotoAd ad={ad} open={button} onButton={button} />,
    video: ad.video ? <VideoAd ad={ad} open={open} /> : null, carousel: <CarouselAd ad={ad} openCard={openCard} />, collection: <CollectionAd ad={ad} nav={nav} open={open} />,
    slideshow: <SlideshowAd ad={ad} open={open} />, boost: <BoostAd ad={ad} nav={nav} open={open} />, shop: <ShopAd ad={ad} nav={nav} open={open} />,
  };
  const inside = ad.format in kinds ? kinds[ad.format] : ad.tag ? <MissionCard ad={ad} nav={nav} onOpen={open} /> : ad.video ? <View style={{ gap: space.sm }}><WindowVideo ad={ad} /><AdWords ad={ad} picture={null} video={null} wide bare onPress={open} /></View> : own ? <ThingCard ad={ad} nav={nav} width={listing ? width : undefined} open={open} /> : <AdWords ad={ad} picture={`/v1/ads/${ad.id}/picture?w=${ad.format === 'window' ? 720 : 360}`} wide={ad.format === 'window'} onPress={open} />;
  return (
    <View ref={ref} collapsable={false} style={listing ? { flexDirection: 'row', ...(width ? { width } : { flexGrow: 1 }) } : frame ? { padding: space.md, gap: space.xs, backgroundColor: colors.background.card, borderWidth: parts.card.border, borderColor: colors.border.subtle, borderRadius: parts.card.radius, ...cardLift(colors.elevation.card) } : { gap: space.xs }} testID={`ad-${ask.place}`}>
      {/* Over a picture the mark sits on it; in a list it shares its line with the business. */}
      {over ? <><MarkButton over onPress={() => setWhy(true)} />{inside}</> : <AdHead mark={<MarkButton onPress={() => setWhy(true)} />} by={ad.format === 'shop' ? null : ad.by}>{inside}</AdHead>}
      <AdCreator ad={ad} />
      <AdOffer code={ad.offer} />
      <AdExtraPart key={ad.show} ad={ad} />
      {ad.ai ? <Text variant="meta.footnote" tone="secondary" testID="ad-ai-mark">{w.t('ads.ai')}</Text> : null}
      {/* Ask the business: the words reach it, never who asked; its answer comes back as a notice. */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {ad.remind ? <RemindMe ad={ad} /> : null}
        {ad.format !== 'mission' && ad.format !== 'break' && ad.format !== 'message' && ad.format !== 'lead' && !listing ? (
          <Button size="sm" variant="secondary" icon="reply" label={w.t('ads.ask')} onPress={() => setAsking(true)} testID="ad-ask" />
        ) : null}
      </View>
      {footer}
      <WhySheet ad={ad} place={ask.place} country={ask.country ?? null} open={why} onClose={() => setWhy(false)} onHide={hide} nav={nav} />
      <AskSheet ad={ad} open={asking} onClose={() => setAsking(false)} />
      {ad.form ? <LeadSheet ad={ad} open={leading} onClose={() => setLeading(false)} /> : null}
    </View>
  );
}

/** Remind me (registers/ads.v1.json remind): only on the person's own tap are they going, with the event's own reminders. */
function RemindMe({ ad }: { ad: ShownAd }) {
  const { w, session } = useApp();
  const [on, setOn] = useState<'no' | 'asking' | 'yes'>('no');
  const [problem, setProblem] = useState<string | null>(null);
  const press = async () => {
    setOn('asking');
    await session.api.post(`/v1/ads/shows/${ad.show}`, { did: 'tap', of: ad.of });
    const r = await session.api.post(`/v1/events/${ad.thing.id}/going`, { on: true });
    setOn(r.ok ? 'yes' : 'no');
    setProblem(r.ok ? null : r.kind === 'offline' ? w.t('ads.offline') : (r.message ?? w.t('common.somethingWrong')));
  };
  return (
    <View style={{ gap: space.xs, alignItems: 'flex-start' }}>
      <Button size="sm" variant="secondary" icon={on === 'yes' ? 'check' : 'notifications'} label={w.t(on === 'yes' ? 'home.reminded' : 'home.remind')} loading={on === 'asking'} disabled={on === 'yes'} onPress={() => void press()} testID="ad-remind" />
      {problem ? <Text variant="meta.footnote" accessibilityRole="alert" testID="ad-remind-problem">{problem}</Text> : null}
    </View>
  );
}

/** Ask the business (registers/ads.v1.json ask): words only, checked here and on the server; never who asked. */
/** What people often ask: a tap opens the answer here at once; nothing is sent (registers/ads.v1.json readyAnswers). */
function ReadyAnswers({ ad }: { ad: ShownAd }) {
  const { w } = useApp();
  const [open, setOpen] = useState<number | null>(null);
  const as = { dir: 'auto', lang: ad.lang } as object;
  return (
    <View style={{ gap: space.sm }} testID="ad-ready">
      <Text variant="heading.card" accessibilityRole="header">{w.t('ads.ready.often')}</Text>
      {ad.ready!.map((x, i) => (
        <View key={i} style={{ gap: space.xs }}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open === i }} aria-expanded={open === i} onPress={() => setOpen(open === i ? null : i)} style={{ minHeight: touchTarget.min, flexDirection: 'row', alignItems: 'center', gap: space.sm }} testID={`ad-ready-${i}`}>
            <Text variant="body.primary" style={{ flex: 1, minWidth: 0, fontWeight: '700' }} {...as}>{x.q}</Text>
            <Icon name={open === i ? 'collapse' : 'expand'} />
          </Pressable>
          {open === i ? <Text variant="body.primary" accessibilityLiveRegion="polite" {...as} testID={`ad-ready-answer-${i}`}>{x.a}</Text> : null}
        </View>
      ))}
      <Text variant="heading.card" accessibilityRole="header">{w.t('ads.ready.own')}</Text>
    </View>
  );
}
export function AskSheet({ ad, open, onClose }: { ad: ShownAd; open: boolean; onClose: () => void }) {
  const { w, session } = useApp();
  const [words, setWords] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => {
    onClose();
    setSent(null);
    setProblem(null);
  };
  const send = async () => {
    setBusy(true);
    const r = await session.api.post<{ id: string }>(`/v1/ads/shows/${ad.show}/ask`, { words, lang: w.lang });
    setBusy(false);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('ads.offline') : (r.message ?? w.t('common.somethingWrong')));
    setWords('');
    setSent(r.data.id);
  };
  return (
    <AppSheet open={open} title={w.t('ads.ask')} onClose={close} closesWithKeyboard={false} testID="ad-ask-sheet">
      {sent ? (
        <View style={{ gap: space.md }}>
          <Text variant="body.secondary" tone="secondary" testID="ad-asked">{w.t('ads.asked', { business: isolate(ad.by) })}</Text>
          <AdTalk id={sent} />
        </View>
      ) : (
        <View style={{ gap: space.md }}>
          {ad.ready?.length ? <ReadyAnswers ad={ad} /> : null}
          {/* The hint goes with the field, so nothing above it is scrolled under the title when the keyboard takes the room. */}
          <TextField label={w.t('ads.askLabel')} hint={w.t('ads.askHint')} value={words} onChangeText={(t) => { setWords(t); setProblem(null); }} multiline maxLength={ADS.ask.askMax} error={problem ?? undefined} testID="ad-ask-words" />
          <Button fullWidth label={w.t('ads.askSend')} needs={[needWords(w, words, { label: w.t('ads.askLabel'), field: 'ad-ask-words' }, 2)]} loading={busy} onPress={() => void send()} testID="ad-ask-send" />
        </View>
      )}
    </AppSheet>
  );
}

/**
 * YuhShi's own card, where a list place has no paid ad (registers/ads.v1.json house): YuhPass Plus, YuhShi Courses or
 * YuhExplore. It says "From YuhShi", never "Ad", and is never paid for.
 */
function HouseSlot({ card, nav, place, frame }: { card: HouseCard; nav: Navigate; place: AdPlace; frame: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const to = card === 'pass' ? 'profile.plans' : card === 'learn' ? 'home.lessons' : 'explore.home';
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={`${w.t('ads.house')}. ${w.t(`ads.house.${card}` as WordKey)}`} onPress={() => nav.open(to)} style={frame ? { padding: space.md, gap: space.xs, backgroundColor: colors.background.card, borderWidth: parts.card.border, borderColor: colors.border.subtle, borderRadius: parts.card.radius, ...cardLift(colors.elevation.card) } : { gap: space.xs }} testID={`ad-house-${place}`}>
      <Text variant="meta.footnote" tone="secondary" style={{ fontWeight: '700' }}>{w.t('ads.house')}</Text>
      <Text variant="body.primary" style={{ fontWeight: '700' }}>{w.t(`ads.house.${card}` as WordKey)}</Text>
      <Text variant="body.secondary" tone="secondary">{w.t(`ads.houseBody.${card}` as WordKey)}</Text>
    </Pressable>
  );
}

/** A saved ad, shown again just as it was (Ads and you). */
export function AdSlotFor({ ad, nav }: { ad: ShownAd; nav: Navigate }) {
  return <AdSlot nav={nav} place={'saved' as AdPlace} given={ad} />;
}
