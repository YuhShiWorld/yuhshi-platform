/**
 * The kinds of ad Facebook has, drawn YuhShi's way (registers/ads.v1.json, owner 2026-12-25): a photo in the shape of
 * its place, a video, a carousel, a collection with its page, a slideshow, a boosted post, a shop, a lead form and a
 * message ad, full-screen YuhYarn ads and in-stream ads. Each is drawn only inside `AdSlot` (or the YuhYarn player and
 * the long-video player), always with the "Ad" mark and why it is shown.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PixelRatio, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { ads as ADS } from '@yuhshi/registers/ads';
import { borderWidth, control, parts, radius, space, touchTarget } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Icon, OnVideo, PassThroughScrims, Skeleton, Text, TextField, useInputKind, useReducedMotion, useTheme } from '@yuhshi/ui';
import type { ShownAd } from '../ads';
import { useApp } from '../context';
import { useLocalPrice } from '../local-price';
import { openListing, type MarketCard } from '../market';
import type { Navigate } from '../screens/Shell';
import { openOutside } from '../outside';
import { isolate } from '../text-breaks';
import { requestWatch } from '../viewer-bus';
import { AdCreator } from './AdExtra';
import { AdBy } from './AdHead';
import { AdVideo } from './AdVideo';
import { useAd, useOpenAd, useSeen, WhySheet } from './AdSlot';
import { AppSheet } from './AppSheet';
import { MarketCardView } from './ListingCard';
import { PictureImage, StillImage } from './Still';
import { needWords } from '../needs';

const A = parts.ads;
const ratio = (shape: string | undefined) => {
  const [w, h] = (shape ?? '1:1').split(':').map(Number) as [number, number];
  return w / h;
};
const dirOf = (lang: string) => ({ dir: 'auto', lang }) as object;

/** The button Facebook calls the call to action, in the reader's words. */
export function AdButton({ ad, onPress, testID = 'ad-button' }: { ad: Pick<ShownAd, 'button'>; onPress: () => void; testID?: string }) {
  const { w } = useApp();
  if (!ad.button) return null;
  return <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t(`ads.button.${ad.button}` as WordKey)} onPress={onPress} testID={testID} /></View>;
}

/** The words under a picture: headline, text, who pays and where it goes. */
function Words({ ad }: { ad: ShownAd }) {
  const { w } = useApp();
  return (
    <View style={{ gap: space.xxs }}>
      {ad.headline ? <Text variant="body.primary" style={{ fontWeight: '700' }} {...dirOf(ad.lang)}>{ad.headline}</Text> : null}
      {ad.words ? <Text variant="body.secondary" {...dirOf(ad.lang)}>{ad.words}</Text> : null}
      <AdBy by={ad.by} host={ad.host} />
    </View>
  );
}

/** One photo, in the shape this place shows it (one photo is made into every shape). */
export function PhotoAd({ ad, open, onButton }: { ad: ShownAd; open: () => void; onButton?: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.sm }}>
      <Pressable accessibilityRole="link" accessibilityLabel={`${w.t('ads.mark')}. ${ad.headline ?? ''}. ${ad.words ?? ''}. ${ad.by}`} onPress={open} style={{ gap: space.sm }} testID="ad-open">
        <View style={{ width: '100%', aspectRatio: ratio(ad.shape), maxHeight: 520, borderRadius: A.squareRadius, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
          {ad.picture ? <PictureImage path={`${ad.picture}&w=720`} testID="ad-picture" /> : null}
        </View>
        <Words ad={ad} />
      </Pressable>
      <AdButton ad={ad} onPress={onButton ?? open} />
    </View>
  );
}

/** A video ad in a list: the still with Play, then the video with its sound (it starts on the tap). */
export function VideoAd({ ad, open, onButton }: { ad: ShownAd; open: () => void; onButton?: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [go, setGo] = useState(false);
  const v = ad.video!;
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ width: '100%', aspectRatio: Math.max(9 / 16, Math.min(16 / 9, v.aspect)), maxHeight: 520, borderRadius: A.squareRadius, overflow: 'hidden', backgroundColor: colors.background.secondary }} testID="ad-video">
        {go ? <AdVideo id={v.id} copies={v.copies} label={ad.headline ?? ad.by} show={ad.show} cut={v} /> : (
          <Pressable accessibilityRole="button" accessibilityLabel={w.t('ads.playVideo', { seconds: Math.round(v.seconds) })} onPress={() => setGo(true)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} testID="ad-video-play">
            <StillImage id={v.id} cover />
            <PlayMark />
          </Pressable>
        )}
      </View>
      <Pressable accessibilityRole="link" onPress={open} testID="ad-open"><Words ad={ad} /></Pressable>
      <AdButton ad={ad} onPress={onButton ?? open} />
    </View>
  );
}
function PlayMark() {
  return <View style={{ position: 'absolute', width: touchTarget.min, height: touchTarget.min, borderRadius: touchTarget.min, backgroundColor: A.mark, borderWidth: borderWidth.hairline, borderColor: A.markLine, alignItems: 'center', justifyContent: 'center' }}><Icon name="play" color={A.markText} /></View>;
}

/** A price as it is now, in the reader's own money; never kept with the ad. */
function usePriceOf() {
  const { w } = useApp();
  const price = useLocalPrice();
  return (cents: number) => (cents ? price(cents) : w.t('learn.free'));
}

/**
 * A carousel: 2 to 10 cards, each with its own picture, headline and page. Swiped on touch screens; with a mouse,
 * keyboard or TV, Previous and Next buttons (rule 19), and every card reachable by Tab.
 */
export function CarouselAd({ ad, openCard }: { ad: ShownAd; openCard: (card: NonNullable<ShownAd['cards']>[number]) => void }) {
  const priceOf = usePriceOf();
  const { w } = useApp();
  const { colors } = useTheme();
  const input = useInputKind();
  const { width: screen } = useWindowDimensions();
  const [room, setRoom] = useState(0);
  const [at, setAt] = useState(0);
  const ref = useRef<{ scrollTo: (o: { x: number; animated: boolean }) => void } | null>(null);
  const cards = ad.cards ?? [];
  // A card is most of the row, so the next one shows at the edge and says there is more.
  const card = (room || screen) < 300 ? Math.round((room || screen) * 0.92) : Math.max(140, Math.min(320, Math.round((room || screen) * 0.78)));
  const step = card + space.sm;
  const to = (i: number) => {
    const n = Math.max(0, Math.min(cards.length - 1, i));
    setAt(n);
    ref.current?.scrollTo({ x: n * step, animated: false });
  };
  return (
    <View style={{ gap: space.sm }} onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
      {ad.words ? <Text variant="body.secondary" {...dirOf(ad.lang)}>{ad.words}</Text> : null}
      <ScrollView ref={ref as never} horizontal showsHorizontalScrollIndicator={false} snapToInterval={step} decelerationRate="fast" {...({ dataSet: { part: 'scroll-row' } } as object)} onMomentumScrollEnd={(e) => setAt(Math.round(e.nativeEvent.contentOffset.x / step))} contentContainerStyle={{ gap: space.sm }} testID="ad-carousel">
        {cards.map((c, i) => (
          <Pressable key={c.id} accessibilityRole="link" accessibilityLabel={`${w.t('ads.cardOf', { n: w.number(i + 1), count: w.number(cards.length) })}. ${c.headline}. ${c.priceCents === undefined ? '' : `${priceOf(c.priceCents)}. `}${ad.by}`} onPress={() => openCard(c)} onFocus={() => setAt(i)} style={{ width: card, gap: space.xs }} testID={`ad-card-${i}`}>
            <View style={{ width: card, height: card, borderRadius: A.squareRadius, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
              {c.picture ? <PictureImage path={`${c.picture}?w=720`} /> : null}
            </View>
            <Text variant="body.primary" style={{ fontWeight: '700' }} {...dirOf(ad.lang)}>{c.headline}</Text>
            {c.priceCents !== undefined ? <Text variant="body.secondary" tone="secondary">{priceOf(c.priceCents)}</Text> : null}
            <AdBy by={ad.by} host={c.host} />
          </Pressable>
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
        {input.buttons ? <Button size="sm" variant="secondary" icon="back" label={w.t('ads.cardPrev')} disabled={at === 0} onPress={() => to(at - 1)} testID="ad-card-prev" /> : null}
        <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{w.t('ads.cardOf', { n: w.number(at + 1), count: w.number(cards.length) })}</Text>
        {input.buttons ? <Button size="sm" variant="secondary" icon="forward" label={w.t('ads.cardNext')} disabled={at >= cards.length - 1} onPress={() => to(at + 1)} testID="ad-card-next" /> : null}
      </View>
    </View>
  );
}

/** A collection: its cover and four of the maker's things; a tap opens the page with all of them. */
export function CollectionAd({ ad, nav, open }: { ad: ShownAd; nav: Navigate; open: () => void }) {
  const priceOf = usePriceOf();
  const { w } = useApp();
  const { colors } = useTheme();
  const [page, setPage] = useState(false);
  const [room, setRoom] = useState(0);
  const items = ad.cards ?? [];
  // Two things side by side where there is room; one under the other on small screens and large text.
  const basis = room && room < 320 ? '100%' : '45%';
  const openItem = (c: (typeof items)[number]) => {
    open();
    setPage(false);
    if (c.thing.kind === 'listing' && c.thing.id) openListing(nav, c.thing.id);
  };
  const tile = (c: (typeof items)[number], i: number) => (
    <Pressable key={c.id} accessibilityRole="link" accessibilityLabel={[c.headline, w.t(`ads.thing.${c.thing.kind}` as WordKey), c.priceCents === undefined ? null : priceOf(c.priceCents)].filter(Boolean).join('. ')} onPress={() => openItem(c)} style={{ flexGrow: 1, flexBasis: basis, minHeight: touchTarget.min, padding: space.sm, gap: space.xxs, borderRadius: A.squareRadius, backgroundColor: colors.background.secondary }} testID={`ad-item-${i}`}>
      <Text variant="body.secondary" style={{ fontWeight: '700' }} {...dirOf(ad.lang)}>{c.headline}</Text>
      <Text variant="meta.footnote" tone="secondary">{[w.t(`ads.thing.${c.thing.kind}` as WordKey), c.priceCents === undefined ? null : priceOf(c.priceCents)].filter(Boolean).join(' · ')}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: space.sm }} onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${w.t('ads.mark')}. ${ad.headline ?? ''}. ${w.t('ads.collectionOpen')}`} onPress={() => setPage(true)} testID="ad-collection-open">
        <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: A.squareRadius, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
          {ad.video ? <StillImage id={ad.video.id} cover /> : ad.picture ? <PictureImage path={`${ad.picture}&w=720`} testID="ad-picture" /> : null}
        </View>
      </Pressable>
      <Words ad={ad} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{items.slice(0, 4).map(tile)}</View>
      <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('ads.collectionOpen')} onPress={() => setPage(true)} testID="ad-collection-all" /></View>
      <AppSheet open={page} title={ad.headline || ad.by} onClose={() => setPage(false)} testID="ad-collection-page">
        <View style={{ gap: space.md }}>
          <Text variant="meta.footnote" tone="secondary">{`${w.t('ads.mark')} · ${isolate(ad.by)}`}</Text>
          {ad.words ? <Text variant="body.secondary" {...dirOf(ad.lang)}>{ad.words}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{items.map(tile)}</View>
        </View>
      </AppSheet>
    </View>
  );
}

/**
 * A slideshow: its photos one after another, lighter than a video. It stops with reduced motion, and always has
 * Pause, so nothing moves for longer than five seconds without a way to stop it.
 */
export function SlideshowAd({ ad, open, onButton }: { ad: ShownAd; open: () => void; onButton?: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const photos = (ad.cards ?? []).filter((c) => c.picture);
  const [at, setAt] = useState(0);
  const [paused, setPaused] = useState(reduced);
  useEffect(() => {
    if (paused || photos.length < 2) return;
    const t = setInterval(() => setAt((n) => (n + 1) % photos.length), (ad.secondsEach ?? ADS.formats.slideshow.photos.secondsEach) * 1000);
    return () => clearInterval(t);
  }, [paused, photos.length, ad.secondsEach]);
  const p = photos[at];
  return (
    <View style={{ gap: space.sm }}>
      <Pressable accessibilityRole="link" accessibilityLabel={`${w.t('ads.mark')}. ${ad.headline ?? ''}. ${ad.by}`} onPress={open} testID="ad-open">
        <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: A.squareRadius, overflow: 'hidden', backgroundColor: colors.background.secondary }} testID="ad-slideshow">
          {p ? <PictureImage key={p.id} path={`${p.picture}?w=720`} /> : null}
        </View>
      </Pressable>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Button size="sm" variant="secondary" icon={paused ? 'play' : 'pause'} label={w.t(paused ? 'ads.slidePlay' : 'ads.slidePause')} onPress={() => setPaused((x) => !x)} testID="ad-slideshow-pause" />
        <Text variant="meta.footnote" tone="secondary">{w.t('ads.cardOf', { n: w.number(at + 1), count: w.number(Math.max(1, photos.length)) })}</Text>
      </View>
      <Words ad={ad} />
      <AdButton ad={ad} onPress={onButton ?? open} />
    </View>
  );
}

/** A boosted post: the maker's own video, said to be boosted, opened in YuhVids. */
export function BoostAd({ ad, nav, open }: { ad: ShownAd; nav: Navigate; open: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const v = ad.boosted;
  if (!v) return null;
  const play = () => {
    open();
    requestWatch({ kind: 'video', id: v.id });
    nav.switchTo('discover');
  };
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={`${w.t('ads.boosted')}. ${v.title}. ${ad.by}`} onPress={play} style={{ gap: space.sm }} testID="ad-open">
      <View style={{ width: '100%', aspectRatio: Math.max(9 / 16, Math.min(16 / 9, v.aspect)), maxHeight: 520, borderRadius: A.squareRadius, overflow: 'hidden', backgroundColor: colors.background.secondary, alignItems: 'center', justifyContent: 'center' }} testID="ad-boost">
        <StillImage id={v.id} cover />
        <PlayMark />
      </View>
      <View style={{ gap: space.xxs }}>
        <Text variant="meta.footnote" tone="secondary" style={{ fontWeight: '700' }}>{w.t('ads.boosted')}</Text>
        {v.title ? <Text variant="body.primary" style={{ fontWeight: '700' }} numberOfLines={2} {...dirOf(ad.lang)}>{v.title}</Text> : null}
        <AdBy by={ad.by} />
      </View>
    </Pressable>
  );
}

/** A shop: up to four of the maker's YuhMarket items, the ones that fit this place first. */
export function ShopAd({ ad, nav, open }: { ad: ShownAd; nav: Navigate; open: () => void }) {
  const { w, session } = useApp();
  const [cards, setCards] = useState<MarketCard[] | null>(null);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    let live = true;
    void Promise.all((ad.items ?? []).map((id) => session.api.get<{ item: MarketCard }>(`/v1/market/items/${id}`))).then((r) => live && setCards(r.flatMap((x) => (x.ok ? [x.data.item] : []))));
    return () => {
      live = false;
    };
  }, [ad.items, session]);
  const each = Math.floor((room - space.sm) / 2);
  return (
    <View style={{ gap: space.sm }} onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
      <Text variant="body.primary" style={{ fontWeight: '700' }}>{w.t('ads.shopFrom', { business: isolate(ad.by) })}</Text>
      {cards === null ? <Skeleton shape="list" rows={2} /> : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID="ad-shop">
          {cards.map((c) => <MarketCardView key={c.id} card={c} width={each > 120 ? each : room} onPress={() => { open(); openListing(nav, c.id); }} />)}
        </View>
      )}
    </View>
  );
}

/**
 * A lead form (registers/ads.v1.json leads): only what the business chose; nothing filled in until the person taps
 * Fill from my account or types it; who gets it and their privacy page are said before Send.
 */
export function LeadSheet({ ad, open, onClose }: { ad: ShownAd; open: boolean; onClose: () => void }) {
  const { w, session, snap } = useApp();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(ad.form?.sent ?? false);
  const f = ad.form!;
  const fill = () => void session.api.get<{ name?: string | null; displayName?: string | null; email?: string | null }>('/v1/me').then((r) => {
    if (!r.ok) return;
    const me = r.data as { displayName?: string | null; realName?: string | null; email?: string | null };
    setAnswers((a) => ({ ...a, ...(f.fields.includes('name') ? { name: me.displayName ?? me.realName ?? snap.me?.username ?? '' } : {}), ...(f.fields.includes('email') && me.email ? { email: me.email } : {}) }));
  });
  const send = async () => {
    setBusy(true);
    const r = await session.api.post(`/v1/ads/shows/${ad.show}/lead`, { answers });
    setBusy(false);
    if (!r.ok) return setProblem({ field: r.field, message: r.kind === 'offline' ? w.t('ads.offline') : (r.message ?? w.t('common.somethingWrong')) });
    setProblem(null);
    setSent(true);
  };
  const err = (k: string) => (problem?.field === k ? { error: problem.message } : {});
  return (
    <AppSheet open={open} title={w.t('ads.leadTitle', { business: isolate(ad.by) })} onClose={onClose} closesWithKeyboard={false} testID="ad-lead-sheet"
      footer={sent ? <Button fullWidth label={w.t('common.close')} onPress={onClose} testID="ad-lead-close" /> : <Button fullWidth label={w.t('ads.leadSend')} loading={busy} needs={[needWords(w, Object.values(answers).find((x) => x.trim()))]} onPress={() => void send()} testID="ad-lead-send" />}>
      {sent ? <View style={{ gap: space.sm }}>{f.thanks ? <Text variant="heading.card" {...dirOf(ad.lang)} testID="ad-lead-thanks">{f.thanks}</Text> : null}<Text variant="body.primary" testID="ad-lead-sent">{w.t('ads.leadSent', { business: isolate(ad.by) })}</Text></View> : (
        <View style={{ gap: space.md }}>
          {f.intro ? <Text variant="body.primary" {...dirOf(ad.lang)} testID="ad-lead-intro">{f.intro}</Text> : null}
          {f.fields.some((x) => x === 'name' || x === 'email') ? <View style={{ alignItems: 'flex-start', gap: space.xxs }}>
            <Button size="sm" variant="secondary" icon="profile" label={w.t('ads.leadFill')} onPress={fill} testID="ad-lead-fill" />
            <Text variant="meta.footnote" tone="secondary">{w.t('ads.leadFillHint')}</Text>
          </View> : null}
          {f.fields.map((k) => (
            <TextField key={k} label={w.t(`ads.field.${k}` as WordKey)} value={answers[k] ?? ''} onChangeText={(t) => setAnswers((a) => ({ ...a, [k]: t }))} maxLength={ADS.leads.answerMax}
              {...(k === 'email' ? { keyboardType: 'email-address' as const, autoCapitalize: 'none' as const, autoComplete: 'email' as const } : k === 'phone' ? { keyboardType: 'phone-pad' as const, autoComplete: 'tel' as const } : k === 'name' ? { autoComplete: 'name' as const } : {})} {...err(k)} testID={`ad-lead-${k}`} />
          ))}
          {f.questions.map((q) => q.options ? <View key={q.id} style={{ gap: space.sm }}><Text variant="label.control" aria-hidden {...dirOf(ad.lang)}>{q.q}</Text><Choice<string> flush label={q.q} order={{ fixed: 'scale' }} value={answers[q.id] ?? null} onChange={(t) => setAnswers((a) => ({ ...a, [q.id]: t }))} options={q.options.map((o) => ({ value: o, label: o }))} testID={`ad-lead-${q.id}`} />{err(q.id).error ? <Text variant="meta.footnote" accessibilityRole="alert">{err(q.id).error}</Text> : null}</View> : <TextField key={q.id} label={isolate(q.q)} value={answers[q.id] ?? ''} onChangeText={(t) => setAnswers((a) => ({ ...a, [q.id]: t }))} maxLength={ADS.leads.answerMax} {...err(q.id)} testID={`ad-lead-${q.id}`} />)}
          <Text variant="body.secondary" tone="secondary" testID="ad-lead-sends">{w.t('ads.leadSends', { business: isolate(ad.by), days: w.number(ADS.leads.keepDays) })}</Text>
          {f.privacy ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="link" label={w.t('ads.leadPrivacy', { business: isolate(ad.by) })} onPress={() => openOutside(f.privacy!, 'page')} testID="ad-lead-privacy" /></View> : null}
          {problem && !problem.field ? <Banner tone="warning" icon="failed" message={problem.message} testID="ad-lead-problem" /> : null}
        </View>
      )}
    </AppSheet>
  );
}

type Line = { id: string; business: boolean; words: string; at: string };
/** A conversation with a business, started with Ask the business or a message ad: words only, the business never sees who. */
export function AdTalk({ id, onOpen }: { id: string; onOpen?: (by: string) => void }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const [got, setGot] = useState<{ words: string; answer: string | null; by: string; lines: Line[] } | null>(null);
  const [words, setWords] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => void session.api.get<{ ask: { words: string; answer: string | null; by: string; lines: Line[] } }>(`/v1/ads/asks/${id}`).then((r) => {
    if (!r.ok) return;
    setGot(r.data.ask);
    onOpen?.(r.data.ask.by);
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [id, session]);
  const send = async () => {
    setBusy(true);
    const r = await session.api.post(`/v1/ads/asks/${id}/lines`, { words });
    setBusy(false);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('ads.offline') : (r.message ?? w.t('common.somethingWrong')));
    setProblem(null);
    setWords('');
    load();
  };
  if (!got) return <Skeleton shape="list" rows={2} />;
  const bubble = (mine: boolean, text: string, key: string): ReactNode => (
    <View key={key} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '86%', padding: space.sm, borderRadius: A.squareRadius, backgroundColor: mine ? colors.background.secondary : colors.background.card, borderWidth: borderWidth.hairline, borderColor: colors.border.subtle }}>
      <Text variant="meta.footnote" tone="secondary">{mine ? w.t('ads.talkYou') : isolate(got.by)}</Text>
      <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{text}</Text>
    </View>
  );
  return (
    <View style={{ gap: space.sm }} testID="ad-talk">
      {bubble(true, got.words, 'first')}
      {got.answer ? bubble(false, got.answer, 'answer') : null}
      {got.lines.map((l) => bubble(!l.business, l.words, l.id))}
      {!got.answer && !got.lines.some((l) => l.business) ? <Text variant="body.secondary" tone="secondary" testID="ad-talk-waiting">{w.t('ads.replyWaiting')}</Text> : null}
      <TextField label={w.t('ads.talkWrite', { business: isolate(got.by) })} hint={w.t('ads.askHint')} value={words} onChangeText={(t) => { setWords(t); setProblem(null); }} multiline maxLength={ADS.ask.askMax} error={problem ?? undefined} testID="ad-talk-words" />
      <View style={{ alignItems: 'flex-start' }}><Button size="sm" label={w.t('ads.askSend')} needs={[needWords(w, words, { label: w.t('ads.talkWrite', { business: isolate(got.by) }), field: 'ad-talk-words' })]} loading={busy} onPress={() => void send()} testID="ad-talk-send" /></View>
    </View>
  );
}

/** "Ad" on a stage, which opens why it is shown. */
function StageMark({ onWhy }: { onWhy: () => void }) {
  const { w } = useApp();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={w.t('ads.markSaid')} onPress={onWhy} hitSlop={space.sm} style={{ minHeight: touchTarget.min, justifyContent: 'center' }} testID="ad-mark">
      <View style={{ backgroundColor: A.mark, borderRadius: A.markRadius, borderWidth: borderWidth.hairline, borderColor: A.markLine, paddingHorizontal: space.sm, paddingVertical: space.xxs }}><Text variant="meta.footnote" color={A.markText} style={{ fontWeight: '700' }}>{w.t('ads.mark')}</Text></View>
    </Pressable>
  );
}
const COVER = { position: 'absolute', top: 0, start: 0, end: 0, bottom: 0 } as const;

/** A full-screen ad between two people's YuhYarns: its words on the picture's own shade, Skip always there. */
export function YarnAdStage({ ad, onOpen, onSkip, onWhy }: { ad: ShownAd; onOpen: () => void; onSkip: () => void; onWhy: () => void }) {
  const { w } = useApp();
  const shadow = { text: parts.rail.textShadowStrong };
  return (
    <OnVideo>
      <View style={{ flex: 1, backgroundColor: '#000' }} testID="yarn-ad">
        <View style={{ flex: 1 }}>
          {ad.video ? <AdVideo stage id={ad.video.id} copies={ad.video.copies} label={ad.headline ?? ad.by} show={ad.show} cut={ad.video} /> : ad.picture ? <PictureImage path={`${ad.picture}&w=720`} testID="ad-picture" /> : null}
        </View>
        <PassThroughScrims />
        <View pointerEvents="box-none" style={[COVER, { padding: space.lg, justifyContent: 'space-between', gap: space.md }]}>
          <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <StageMark onWhy={onWhy} />
            <Text variant="body.secondary" color="#fff" style={[{ flex: 1, fontWeight: '700' }, shadow.text as object]} numberOfLines={1}>{isolate(ad.by)}</Text>
            <View style={{ backgroundColor: A.mark, borderRadius: radius.full }}><Button size="sm" variant="secondary" label={w.t('ads.skip')} onPress={onSkip} testID="yarn-ad-skip" /></View>
          </View>
          <View pointerEvents="box-none" style={{ gap: space.sm }}>
            {ad.headline ? <Text variant="heading.card" color="#fff" style={shadow.text as object} numberOfLines={2} {...dirOf(ad.lang)}>{ad.headline}</Text> : null}
            {ad.words ? <Text variant="body.secondary" color="#fff" style={shadow.text as object} numberOfLines={3} {...dirOf(ad.lang)}>{ad.words}</Text> : null}
            <AdCreator ad={ad} color="#fff" style={shadow.text as object} />
            {ad.ai ? <Text variant="meta.footnote" color="#fff" style={shadow.text as object} testID="ad-ai-mark">{w.t('ads.ai')}</Text> : null}
            <View style={{ alignItems: 'flex-start' }}><Button size="sm" label={w.t(`ads.button.${ad.button ?? 'learnMore'}` as WordKey)} onPress={onOpen} testID="yarn-ad-open" /></View>
          </View>
        </View>
      </View>
    </OnVideo>
  );
}

/** Under this height for each step of text size, a stage keeps only what has to be said: the mark, who paid, the buttons. */
const TIGHT = 240;
/** Under this width the seconds to Skip stand alone, so both buttons stay on one line. */
const NARROW = 260;
/**
 * An in-stream ad at a break in a long video (registers/ads.v1.json places.instream): it plays with its sound, Skip after
 * a few seconds, and the video goes on after it. A screen reader hears that it is an ad and that Skip is there.
 */
export function InstreamAdStage({ ad, onOpen, onDone, onWhy }: { ad: ShownAd; onOpen: () => void; onDone: () => void; onWhy: () => void }) {
  const { w } = useApp();
  const wait = ad.skipAfter ?? 5;
  const [left, setLeft] = useState(wait);
  const [room, setRoom] = useState({ tall: 0, wide: 0 });
  const shadow = { text: parts.rail.textShadowStrong };
  useEffect(() => {
    const t = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    const end = setTimeout(onDone, Math.max(wait, Math.round(ad.video?.seconds ?? wait)) * 1000 + 500);
    return () => {
      clearInterval(t);
      clearTimeout(end);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { tall, wide } = room;
  const tight = tall > 0 && tall < TIGHT * PixelRatio.getFontScale();
  // Little room at large text: the seconds alone; the whole sentence is read out.
  const waits = tight && wide < NARROW * PixelRatio.getFontScale() ? w.number(left) : w.t('ads.skipIn', { n: w.number(left) });
  return (
    <OnVideo>
      <View onLayout={(e) => setRoom({ tall: Math.round(e.nativeEvent.layout.height), wide: Math.round(e.nativeEvent.layout.width) })} style={[COVER, { backgroundColor: '#000' }]} accessibilityLabel={w.t('ads.afterAd')} testID="instream-ad">
        {ad.video ? <AdVideo stage id={ad.video.id} copies={ad.video.copies} label={ad.headline ?? ad.by} show={ad.show} cut={ad.video} /> : null}
        <PassThroughScrims />
        <View pointerEvents="box-none" style={[COVER, { padding: tight ? space.sm : space.md, justifyContent: 'space-between', gap: space.xs }]}>
          <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <StageMark onWhy={onWhy} />
            <View pointerEvents="none" style={{ flex: 1, minWidth: 0 }}>
              {ad.paidLabel ? <AdCreator ad={tight ? { ...ad, creator: null } : ad} color="#fff" style={shadow.text as object} /> : <Text variant="meta.footnote" color="#fff" style={shadow.text as object}>{w.t('ads.afterAd')}</Text>}
            </View>
          </View>
          <View pointerEvents="box-none" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
            <Button size="sm" label={w.t(`ads.button.${ad.button ?? 'learnMore'}` as WordKey)} onPress={onOpen} testID="instream-ad-open" />
            <View style={{ backgroundColor: A.mark, borderRadius: radius.full }}>{left > 0 ? <View accessible accessibilityLabel={w.t('ads.skipIn', { n: w.number(left) })} style={{ minHeight: control.heightSmall, justifyContent: 'center', paddingHorizontal: space.md }} testID="instream-ad-wait"><Text variant="label.control" color="#fff">{waits}</Text></View> : <Button size="sm" variant="secondary" label={w.t('ads.skip')} onPress={onDone} testID="instream-ad-skip" />}</View>
          </View>
        </View>
      </View>
    </OnVideo>
  );
}

/**
 * YuhStudio, Your videos › Manage: switch in-stream ads on for one long video and keep 55% of what they earn
 * (registers/ads.v1.json instream). Says plainly why a video can't have them.
 */
export function EarnFromAds({ id }: { id: string }) {
  const { w, session } = useApp();
  const [s, setS] = useState<{ can: boolean; why: string | null; on: boolean; share: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    void session.api.get<{ can: boolean; why: string | null; on: boolean; share: number }>(`/v1/videos/${id}/ads-in`).then((r) => r.ok && setS(r.data));
  }, [id, session]);
  if (!s || s.why === 'short' || s.why === 'kind') return null;
  const share = `${Math.round(s.share * 100)}%`;
  return (
    <View style={{ gap: space.xs }} testID={`mine-earn-${id}`}>
      <Check flush label={w.t('ads.earnTitle')} hint={s.can ? w.t('ads.earnHint', { share }) : w.t(`ads.earnWhy.${s.why ?? 'notPublic'}` as WordKey)} checked={s.on} onChange={(on) => {
        if (!s.can) return;
        setS({ ...s, on });
        void session.api.put(`/v1/videos/${id}/ads-in`, { on }).then((r) => {
          if (r.ok) return setProblem(null);
          setS({ ...s, on: !on });
          setProblem(r.kind === 'offline' ? w.t('ads.offline') : (r.message ?? w.t('common.somethingWrong')));
        });
      }} testID={`mine-earn-check-${id}`} />
      {problem ? <Text variant="meta.footnote" tone="secondary" accessibilityRole="alert">{problem}</Text> : null}
    </View>
  );
}

/** A break in a long video: the ad if there is one for it, else the video goes on at once. */
export function InstreamBreak({ nav, video, onDone }: { nav: Navigate; video: string; onDone: () => void }) {
  const { ad, none } = useAd({ place: 'instream', video });
  const openAd = useOpenAd(nav);
  const ref = useSeen(ad);
  const [why, setWhy] = useState(false);
  useEffect(() => {
    if (none) onDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [none]);
  if (!ad) return null;
  return (
    <View ref={ref} collapsable={false} style={{ flex: 1 }}>
      <InstreamAdStage ad={ad} onOpen={() => openAd(ad)} onDone={onDone} onWhy={() => setWhy(true)} />
      <WhySheet ad={ad} place="instream" country={null} open={why} onClose={() => setWhy(false)} onHide={onDone} nav={nav} />
    </View>
  );
}
