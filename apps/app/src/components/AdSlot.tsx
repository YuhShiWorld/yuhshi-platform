/**
 * The one way an ad shows anywhere in YuhShi (registers/ads.v1.json): the place asks for one ad for what is open now, and
 * draws nothing when there is none. Every ad says "Ad"; tapping that says why it is shown, with Hide and Report. On YuhShi
 * Lite and with less data nothing is asked for. A view counts once half of it was on the screen for a second.
 */
import { useCallback, useEffect, useRef, useState, type ComponentRef, type RefObject, type ReactNode } from 'react';
import { Linking, Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import type { AdPlace } from '@yuhshi/registers/ads';
import { borderWidth, parts, space, touchTarget } from '@yuhshi/tokens';
import { Button, cardLift, Choice, Icon, Row, Text, useTheme } from '@yuhshi/ui';
import type { ShownAd } from '../ads';
import { useApp } from '../context';
import { openExperience } from '../explore-bus';
import { openCourse, openLesson } from '../learn-bus';
import { openListing, type MarketCard } from '../market';
import { useLocalPrice } from '../local-price';
import { eventWhen, openEvent, type EventView } from '../event-bus';
import type { Navigate } from '../screens/Shell';
import { breakable, isolate } from '../text-breaks';
import { requestCreate, requestWatch } from '../viewer-bus';
import { AdVideo } from './AdVideo';
import { AppSheet } from './AppSheet';
import { LearnCard, LessonCard, stillPath } from './LessonCard';
import { MarketCardView } from './ListingCard';
import { PictureImage, StillImage } from './Still';

const A = parts.ads;
type Ask = { place: AdPlace; country?: string | null; topic?: string | null; query?: string | null };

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
export function useAd(ask: Ask): { ad: ShownAd | null; /** Asked, and there is none (or it was hidden). */ none: boolean; hide: () => void } {
  const { session, lite, platform, snap, w } = useApp();
  const [ad, setAd] = useState<ShownAd | null>(null);
  const [none, setNone] = useState(false);
  const { place, country = null, topic = null, query = null } = ask;
  const quiet = lite || platform.reducedData?.() === true || snap.connection === 'offline';
  useEffect(() => {
    let live = true;
    setAd(null);
    setNone(false);
    if (quiet || (place === 'search' && !query)) return setNone(true);
    const t = setTimeout(() => {
      void session.api.post<{ ad: ShownAd | null }>('/v1/ads/one', { place, country, topic, query, lang: w.lang }).then((r) => {
        if (!live) return;
        setAd(r.ok ? (r.data.ad ?? null) : null);
        setNone(!r.ok || !r.data.ad);
      });
    }, query ? 700 : 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [session, place, country, topic, query, quiet, w.lang]);
  const hide = useCallback(() => {
    setAd(null);
    setNone(true);
  }, []);
  return { ad, none, hide };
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
        void session.api.post(`/v1/ads/shows/${ad.show}`, { did: 'seen' });
      });
    }, A.lookMs);
    return () => clearInterval(t);
  }, [ad, height, width, session]);
  return ref;
}

export function useOpenAd(nav: Navigate) {
  const { session } = useApp();
  return (ad: ShownAd) => {
    const told = session.api.post<{ link?: string }>(`/v1/ads/shows/${ad.show}`, { did: 'tap' });
    const { kind, id } = ad.thing;
    if (kind === 'link') {
      // The window opens on the tap itself (a browser refuses one that opens later), then goes to the page.
      const page = Platform.OS === 'web' && typeof window !== 'undefined' ? window.open('', '_blank') : null;
      if (page) page.opener = null;
      void told.then((r) => {
        if (!r.ok || !r.data.link) return page?.close();
        if (page) page.location.href = r.data.link;
        else void Linking.openURL(r.data.link).catch(() => undefined);
      });
    } else if (kind && id) ({ listing: openListing, event: openEvent, lesson: openLesson, course: openCourse, experience: openExperience })[kind](nav, id);
  };
}

/** Why someone sees an ad, in the words of what was used: the place, the country, the language, the topic. */
export function WhySheet({ ad, place, country, open, onClose, onHide }: { ad: ShownAd; place: AdPlace; country: string | null; open: boolean; onClose: () => void; onHide: () => void }) {
  const { w, session, country: mine } = useApp();
  const [reporting, setReporting] = useState(false);
  const [done, setDone] = useState(false);
  type Reason = (typeof safety.reasons)[number]['id'];
  const where = place === 'country' && country ? country : mine;
  const close = () => {
    setReporting(false);
    onClose();
    if (done) onHide();
  };
  return (
    <AppSheet open={open} title={w.t(reporting ? 'ads.report' : 'ads.why')} onClose={close} testID="ad-why">
      {done ? (
        <View style={{ gap: space.md }}>
          <Text variant="body.primary" testID="ad-reported">{w.t('ads.reported')}</Text>
          <Button fullWidth label={w.t('common.close')} onPress={close} testID="ad-why-close" />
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
            {[w.t(ad.why.search ? 'ads.because.search' : (`ads.because.${place}` as WordKey)), ad.why.country && where ? w.t('ads.because.inCountry', { country: w.country(where) }) : null, ad.why.language ? w.t('ads.because.language') : null].filter(Boolean).join(' ')}
          </Text>
          <Text variant="body.secondary" tone="secondary">{w.t('ads.paidBy', { business: isolate(ad.by) })} {w.t('ads.noTracking')}</Text>
          <View>
            <Row icon="hide" action title={w.t('ads.hide')} onPress={() => {
              void session.api.post(`/v1/ads/${ad.id}/hide`, {});
              onClose();
              onHide();
            }} testID="ad-hide" />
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
      <Text variant="meta.footnote" tone="secondary">{[isolate(ad.by), ad.host ? isolate(breakable(ad.host)) : null].filter(Boolean).join(' · ')}</Text>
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
      {go ? <AdVideo id={v.id} copies={v.copies} label={ad.headline ?? ad.by} /> : (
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
  const { ad, none, hide } = useAd(ask);
  const ref = useSeen(ad);
  const openAd = useOpenAd(nav);
  const [why, setWhy] = useState(false);
  useEffect(() => {
    if (ad) onAd?.(true);
    else if (none) onAd?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ad, none]);
  if (!ad) return null;
  const own = ad.headline === undefined;
  const listing = own && ad.thing.kind === 'listing';
  const open = () => openAd(ad);
  const inside = ad.tag ? <MissionCard ad={ad} nav={nav} onOpen={open} /> : ad.video ? <View style={{ gap: space.sm }}><WindowVideo ad={ad} /><AdWords ad={ad} picture={null} video={null} wide bare onPress={open} /></View> : own ? <ThingCard ad={ad} nav={nav} width={listing ? width : undefined} open={open} /> : <AdWords ad={ad} picture={`/v1/ads/${ad.id}/picture?w=${ad.format === 'window' ? 720 : 360}`} wide={ad.format === 'window'} onPress={open} />;
  return (
    <View ref={ref} collapsable={false} style={listing ? { flexDirection: 'row', ...(width ? { width } : { flexGrow: 1 }) } : frame ? { padding: space.md, gap: space.xs, backgroundColor: colors.background.card, borderWidth: parts.card.border, borderColor: colors.border.subtle, borderRadius: parts.card.radius, ...cardLift(colors.elevation.card) } : { gap: space.xs }} testID={`ad-${ask.place}`}>
      <MarkButton over={listing || (ad.format === 'window' && !ad.video)} onPress={() => setWhy(true)} />
      {inside}
      {footer}
      <WhySheet ad={ad} place={ask.place} country={ask.country ?? null} open={why} onClose={() => setWhy(false)} onHide={hide} />
    </View>
  );
}
