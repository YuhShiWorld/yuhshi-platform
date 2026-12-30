/**
 * One YuhMarket item (approved preview, 2026-12-09): its preview, clean at normal size; Zoom in and Download preview, which
 * carry the YuhShi mark and the author's @username until the item is yours; what it costs and how it is sold; the facts.
 * The server draws the marks and decides who gets which copy. Buying is the one checkout (`pay.ts`); what is sold once can
 * wait in YuhCart, a monthly pack is bought on its own. YuhSave keeps it in the same lists as videos (rule 34).
 */
import { BringButton } from './BringHost';
import { KeepUpThing } from './ThingAlerts';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, ScrollView, useWindowDimensions, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Choice, KeyboardScroll, Row, Skeleton, Text, useInputKind, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { askForLicence } from '../licences';
import { useShopWords } from './ShopWords';
import { languageLabel } from '../lists';
import { buy } from '../pay';
import { categoryName, groupColor, isolate, problemWords, sellerName, useSay, type MarketItem, takeReporting } from '../market';
import { NoScreenshots } from '../no-screenshots';
import { saveFile } from '../save/save-file';
import type { Navigate } from '../screens/Shell';
import { breakable } from '../text-breaks';
import { AppSheet } from './AppSheet';
import { AddToCart } from './CartButton';
import { listIcon, listName, useMyLists } from './Lists';
import { MarketTag } from './ListingCard';
import { ShopButton } from './ShopButton';
import { needChoice, needOnline } from '../needs';

export function useMediaHeaders(): Record<string, string> | undefined {
  const { platform } = useApp();
  const [headers, setHeaders] = useState<Record<string, string>>();
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then((t) => setHeaders(t ? { authorization: `Bearer ${t}` } : undefined));
  }, [platform]);
  return headers;
}

type ReasonId = (typeof safety.reasons)[number]['id'];

/** `nav` is left out where a list opens an item (`Lists.tsx`): everything works but the way to the library. */
export function MarketItemSheet({ id, nav, want, onClose, onChanged }: { id: string | null; nav?: Navigate; /** Opened for one use (Licensing): that licence is chosen already. */ want?: string; onClose: () => void; onChanged?: () => void }) {
  const { w, session, platform, snap } = useApp();
  const say = useSay();
  const headers = useMediaHeaders();
  const [item, setItem] = useState<MarketItem | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [zoom, setZoom] = useState(false);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<'save' | 'report' | null>(null);
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [way, setWay] = useState<string | null>(null);
  const input = useInputKind();
  const load = useCallback(async () => {
    if (!id) return;
    const r = await session.api.get<{ item: MarketItem }>(`/v1/market/items/${id}`);
    if (r.ok) {
      setItem(r.data.item);
      if (takeReporting(id) && !r.data.item.mine) setPanel('report');
    }
    else setProblem(problemWords(w, r));
  }, [id, session, w]);
  useEffect(() => {
    setItem(null);
    setProblem(null);
    setNote(null);
    setZoom(false);
    setPage(0);
    setPanel(null);
    setReason(null);
    setWay(want ?? null);
    void load();
  }, [load, want]);

  const words = useShopWords(item && !item.mine ? `/v1/market/items/${item.id}` : null, item?.about ?? '');
  const get = async () => {
    if (!item) return;
    setBusy(true);
    const r = await session.api.post(`/v1/market/items/${item.id}/get`);
    setBusy(false);
    setNote(r.ok ? w.t('market.gotIt') : r.status === 403 ? w.t('market.ageFirst') : problemWords(w, r));
    if (r.ok) {
      await load();
      onChanged?.();
    }
  };
  // Someone who has a licence can still buy a wider one.
  const LADDER = ['personal', 'commercial', 'extended'];
  const widest = Math.max(-1, ...(item?.held ?? []).map((x) => LADDER.indexOf(x)));
  const ways = !item?.has ? (item?.ways ?? []) : item.mine || widest < 0 ? [] : item.ways.filter((x) => LADDER.indexOf(x.way) > widest);
  const chosen = ways.find((x) => x.way === way) ?? ways[0] ?? null;
  const pay = async () => {
    if (!chosen) return;
    const how = await buy({ kind: 'listing', id: chosen.saleId });
    if (how === 'closed') return;
    setNote(w.t(how === 'paid' ? 'market.bought' : 'market.payWaiting'));
    await load();
    onChanged?.();
  };
  const priceOf = (x: MarketItem['ways'][number]) => (x.way === 'monthly' ? w.t('market.perMonth', { price: say(x.amount, item!.currency) }) : say(x.amount, item!.currency));
  const download = async () => {
    if (!item) return;
    const pic = item.pictures[page];
    const path = item.clip ? `/v1/market/items/${item.id}/clip?use=download` : pic ? `/v1/market/items/${item.id}/pictures/${pic.id}?use=download` : null;
    if (!path) return;
    const ext = item.clip ? (item.clip.kind === 'audio' ? 'm4a' : 'mp4') : 'webp';
    const r = await saveFile({ url: `${platform.apiBase}${path}`, name: `yuhshi-preview-${item.code}.${ext}`, ...(headers ? { headers } : {}) });
    setNote(r === 'failed' ? w.t('market.downloadFailed') : item.clean ? w.t('market.downloadedClean') : w.t(item.clip?.kind === 'audio' ? 'market.downloadedTag' : 'market.downloadedMark', { name: sellerName(w, item.seller) }));
  };
  const saved = Boolean(item?.saved.length);
  const save = async () => {
    if (!item) return;
    // One tap saves to Watch later; a mouse or keyboard, or an item already saved, opens the lists (rule 34).
    if (saved || input.buttons) return setPanel('save');
    const r = await session.api.post(`/v1/market/items/${item.id}/save`, { list: 'later' });
    setNote(r.ok ? w.t('lists.savedTo', { name: w.t('lists.later') }) : problemWords(w, r));
    if (r.ok) setItem({ ...item, saved: ['later'] });
  };
  const report = async () => {
    if (!item || !reason) return;
    const r = await session.api.post(`/v1/market/items/${item.id}/report`, { reason });
    setPanel(null);
    setNote(r.ok ? w.t('market.reported') : problemWords(w, r));
  };

  const facts: [string, string][] = item
    ? [
        [w.t('market.fact.category'), categoryName(w, item.category)],
        [w.t('market.fact.price'), item.free ? w.t('market.free') : item.priceCountry ? w.t('market.priceHere', { country: w.country(item.priceCountry) }) : w.t('market.taxNote')],
        [w.t('market.fact.sold'), item.free ? w.t('market.freeKeep') : item.licence ? w.t('market.asLicence') : item.monthly ? w.t('market.asMonthly') : w.t('market.asOnce')],
        [w.t('market.fact.seller'), `${breakable(sellerName(w, item.seller))}${item.seller.country ? ` · ${w.country(item.seller.country)}` : ''}`],
        [w.t('market.fact.files'), `${item.files.types.map((t) => t.toUpperCase()).join(', ')} · ${w.size(item.files.bytes)}`],
        [w.t('market.fact.offline'), w.t(item.offline ? 'market.yes' : 'market.no')],
        ...(item.languages.length ? [[w.t('market.fact.languages'), item.languages.map((l) => languageLabel(l, w.lang)).join(', ')] as [string, string]] : []),
      ]
    : [];

  return (
    <AppSheet open={id !== null} title={panel === 'save' ? w.t('market.save') : panel === 'report' ? w.t('market.report') : item ? isolate(item.title) : w.t('discover.market')} onClose={panel ? () => setPanel(null) : onClose} testID="market-sheet">
      {!item ? (
        problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="market-sheet-problem" /> : <Skeleton shape="record" />
      ) : panel === 'save' ? (
        <SaveLists item={item} onChange={(s) => setItem({ ...item, saved: s })} />
      ) : panel === 'report' ? (
        <View style={{ gap: space.md }}>
          <Choice order={{ fixed: 'scale' }} layout="list" label={w.t('safety.why')} value={reason} onChange={setReason} options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey) }))} testID="market-report-reason" flush />
          <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} needs={[needChoice(w, reason, { label: w.t('safety.why'), field: 'market-report-reason' })]} onPress={() => void report()} testID="market-report-send" />
        </View>
      ) : (
        <View style={{ gap: space.md }}>
          {/* Until it is theirs, Android takes no screenshot of it; elsewhere the mark protects it. */}
          {item.clean ? null : <NoScreenshots />}
          <Preview item={item} zoom={zoom} page={page} headers={headers} />
          {item.pictures.length > 1 && !item.clip ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
              <Button size="sm" variant="secondary" icon="back" label={w.t('market.previous')} disabled={page === 0} onPress={() => setPage(page - 1)} testID="market-page-back" />
              <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="market-page">{w.t('market.pageOf', { n: w.number(page + 1), total: w.number(item.pictures.length) })}</Text>
              <Button size="sm" variant="secondary" icon="forward" label={w.t('market.next')} disabled={page === item.pictures.length - 1} onPress={() => setPage(page + 1)} testID="market-page-next" />
            </View>
          ) : null}
          <View accessibilityLiveRegion="polite" style={{ gap: space.xxs }}>
            <Text variant="label.control" testID="market-status">{w.t(item.has ? 'market.status.yours' : item.mine ? 'market.status.mine' : item.free ? 'market.status.free' : 'market.status.not')}</Text>
            <Text variant="body.secondary" tone="secondary" testID="market-status-line">{note ?? w.t(item.clean ? 'market.clean' : item.clip?.kind === 'audio' ? 'market.tagged' : zoom ? 'market.marked' : 'market.markLater', { name: breakable(sellerName(w, item.seller)) })}</Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {item.clip?.kind === 'audio' || (!item.clip && !item.pictures.length) ? null : <Button size="sm" variant="secondary" icon={zoom ? 'full-screen-leave' : 'full-screen'} label={w.t(zoom ? 'market.zoomOut' : 'market.zoomIn')} selected={zoom} onPress={() => { setNote(null); setZoom(!zoom); }} testID="market-zoom" />}
            {item.clip || item.pictures.length ? <Button size="sm" variant="secondary" icon="download" label={w.t('market.downloadPreview')} onPress={() => void download()} testID="market-download" /> : null}
            <Button size="sm" variant="secondary" icon="rail-save" label={w.t(saved ? 'market.saved' : 'market.save')} selected={saved} onPress={() => void save()} testID="market-save" />
            {item.mine ? null : <KeepUpThing target="shop" id={item.seller.userId} name={sellerName(w, item.seller)} named />}
            {nav ? <ShopButton userId={item.seller.userId} nav={nav} onOpen={onClose} /> : null}
            {item.mine && nav ? <BringButton kind="listing" id={item.id} title={item.title} onBefore={onClose} /> : null}
          </View>
          {(item.has || item.mine) && nav ? (
            <Button fullWidth icon={item.mine ? 'edit' : 'download'} label={w.t(item.mine ? 'market.openSelling' : 'market.openLibrary')} onPress={() => { onClose(); nav.open(item.mine ? 'discover.market-selling' : 'discover.market-library'); }} testID="market-open-yours" />
          ) : null}
          {(item.has || item.mine) && !ways.length ? null : item.free ? (
            <Button fullWidth icon="add" label={w.t('market.getFree')} loading={busy} needs={[needOnline(w, snap.connection)]} onPress={() => void get()} testID="market-get" />
          ) : (
            <View style={{ gap: space.sm }} testID="market-ways">
              {item.has ? <Text variant="heading.card" accessibilityRole="header">{w.t('market.lic.wider')}</Text> : null}
              {ways.length > 1 ? (
                <Choice order={{ fixed: 'scale' }} layout="list" flush label={w.t('market.chooseWay')} value={chosen?.way ?? null} onChange={(v) => setWay(v)} options={ways.map((x) => ({ value: x.way as string, label: w.t('market.wayPrice', { way: w.t(`market.way.${x.way}` as WordKey), price: priceOf(x) }), hint: w.t(`market.wayHint.${x.way}` as WordKey) }))} testID="market-way" />
              ) : (
                ways.map((x) => (
                  <View key={x.way} accessible style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: space.sm }} testID={`market-way-${x.way}`}>
                    {/* A long price in large text goes under the words instead of squeezing them. */}
                    <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 160 }}>
                      <Text variant="label.control">{w.t(`market.way.${x.way}` as WordKey)}</Text>
                      <Text variant="meta.footnote" tone="secondary">{w.t(`market.wayHint.${x.way}` as WordKey)}</Text>
                    </View>
                    <MarketTag label={priceOf(x)} />
                  </View>
                ))
              )}
              {item.sellerFull || !item.onSale || !chosen ? (
                <Banner tone="info" icon="wallet" message={w.t(item.sellerFull ? 'market.sellerFull' : 'store.notNow')} testID="market-cant-buy" />
              ) : (
                <>
                  <Button fullWidth icon="wallet" label={w.t(chosen.way === 'monthly' ? 'market.buyMonth' : 'market.buy', { price: say(chosen.amount, item.currency) })} needs={[needOnline(w, snap.connection)]} onPress={() => void pay()} testID="market-buy" />
                  {chosen.way === 'monthly' ? null : <AddToCart key={chosen.saleId} fullWidth kind="listing" id={chosen.saleId} title={item.title} testID="market-cart" />}
                  <Text variant="meta.footnote" tone="secondary">{w.t('market.buySafe')}</Text>
                </>
              )}
            </View>
          )}
          {item.asks && nav ? <Row flush icon="add" title={w.t('market.lic.askTitle')} detail={w.t('market.lic.askRow')} onPress={() => { onClose(); askForLicence(nav, item.id); }} testID="market-ask-licence" /> : null}
          {item.about ? <Text variant="body.primary" {...({ dir: 'auto' } as object)} testID="market-about">{isolate(words.say(item.id, 'about', item.about))}</Text> : null}
          {words.line(item.id)}
          {words.sheet(() => item.about ?? '')}
          <View style={{ gap: space.xs }} testID="market-facts">
            {facts.map(([k, v]) => (
              <View key={k} accessible style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }}>
                <Text variant="body.secondary" style={{ fontWeight: '700' }}>{k}</Text>
                <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{v}</Text>
              </View>
            ))}
          </View>
          {item.updates.length ? (
            <View style={{ gap: space.xs }} testID="market-updates">
              <Text variant="label.control" accessibilityRole="header">{w.t('market.whatChanged')}</Text>
              {item.updates.map((u) => (
                <Text key={u.version} variant="body.secondary" tone="secondary">{`${w.date(u.at, { day: 'numeric', month: 'short', year: 'numeric' })} · ${isolate(u.note)}`}</Text>
              ))}
            </View>
          ) : null}
          {item.mine ? null : <Row danger action icon="report" title={w.t('market.report')} onPress={() => setPanel('report')} testID="market-report" />}
        </View>
      )}
    </AppSheet>
  );
}

/** The preview itself: a picture (whole, never cropped), pages, a sample in words, a sound or a video. */
function Preview({ item, zoom, page, headers }: { item: MarketItem; zoom: boolean; page: number; headers: Record<string, string> | undefined }) {
  const { w, platform } = useApp();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const [box, setBox] = useState(0);
  const height = width >= parts.market.wideFrom ? parts.market.viewWide : parts.market.view;
  const frame = { height, borderRadius: radius.lg, overflow: 'hidden' as const, backgroundColor: groupColor(item.category) };
  const label = w.t('market.previewOf', { title: item.title });
  if (item.clip?.kind === 'audio') return <SoundPreview item={item} headers={headers} />;
  if (item.clip) return <VideoPreview key={zoom ? 'zoom' : 'view'} item={item} zoom={zoom} headers={headers} label={label} />;
  const pic = item.pictures[page];
  if (!pic)
    return (
      <View style={{ ...frame, height: undefined, minHeight: height / 2, padding: space.lg, justifyContent: 'center' }} testID="market-sample">
        <Text variant={item.category === 'fonts' ? 'heading.section' : 'body.primary'} color={colors.brand.onFill} selectable={item.clean} {...({ dir: 'auto' } as object)}>
          {isolate(item.sample ?? categoryName(w, item.category))}
        </Text>
      </View>
    );
  const uri = `${platform.apiBase}/v1/market/items/${item.id}/pictures/${pic.id}?${zoom ? 'use=zoom' : 'w=640'}`;
  const wide = box * (zoom ? parts.market.zoom : 1);
  const image = <Image source={{ uri, ...(headers ? { headers } : {}) }} resizeMode="contain" accessibilityLabel={label} style={{ width: wide, height: zoom ? Math.max(height, (wide * pic.height) / pic.width) : height }} testID={zoom ? 'market-view-zoomed' : 'market-view'} />;
  return (
    <View style={frame} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
      {!box ? null : zoom ? (
        // Zoomed in, the picture moves under the finger both ways inside its frame; the page stays still.
        <ScrollView horizontal nestedScrollEnabled accessibilityLabel={w.t('market.zoomed')} {...({ dataSet: { part: 'scroll-row' }, tabIndex: 0 } as object)}>
          <KeyboardScroll nestedScrollEnabled style={{ height }} {...({ dataSet: { part: 'scroll-row' } } as object)}>{image}</KeyboardScroll>
        </ScrollView>
      ) : (
        image
      )}
    </View>
  );
}

const BARS = Array.from({ length: parts.market.waveBars }, (_, i) => 0.18 + Math.abs(Math.sin(i * 1.7)) * 0.82);
function SoundPreview({ item, headers }: { item: MarketItem; headers: Record<string, string> | undefined }) {
  const { w, platform } = useApp();
  const { colors } = useTheme();
  // The address changes once the item is theirs, so the clean clip is fetched rather than the marked one played again.
  const source = useMemo(() => ({ uri: `${platform.apiBase}/v1/market/items/${item.id}/clip?v=${item.clean ? 'clean' : 'tag'}`, ...(headers ? { headers } : {}) }), [platform, item.id, item.clean, headers]);
  const player = useAudioPlayer(source);
  const status = useAudioPlayerStatus(player);
  const share = status.duration > 0 ? status.currentTime / status.duration : 0;
  return (
    <View style={{ borderRadius: radius.lg, overflow: 'hidden', backgroundColor: groupColor(item.category), alignItems: 'center', gap: space.md, paddingVertical: space.lg, paddingHorizontal: space.md }} testID="market-sound">
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={{ flexDirection: 'row', alignItems: 'center', height: parts.market.wave, gap: 3, maxWidth: '100%', overflow: 'hidden' }}>
        {BARS.map((h, i) => (
          <View key={i} style={{ width: parts.market.waveBar, height: h * parts.market.wave, borderRadius: parts.market.waveBar / 2, backgroundColor: colors.brand.onFill, opacity: i / BARS.length <= share && share > 0 ? 1 : 0.5 }} />
        ))}
      </View>
      <View>
      <Button
        size="sm"
        icon={status.playing ? 'pause' : 'play'}
        label={w.t(status.playing ? 'market.pauseClip' : 'market.playClip', { n: w.number(Math.round(item.clip!.seconds)) })}
        onPress={() => {
          if (status.playing) return player.pause();
          if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration)) void player.seekTo(0);
          player.play();
        }}
        testID="market-play"
      />
      </View>
    </View>
  );
}

function VideoPreview({ item, zoom, headers, label }: { item: MarketItem; zoom: boolean; headers: Record<string, string> | undefined; label: string }) {
  const { platform, prefs, lite } = useApp();
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const still = lite || platform.reducedData?.() === true;
  const source = useMemo(() => ({ uri: `${platform.apiBase}/v1/market/items/${item.id}/clip?v=${item.clean ? 'clean' : 'mark'}${zoom ? '&use=zoom' : ''}`, ...(headers ? { headers } : {}) }), [platform, item.id, item.clean, zoom, headers]);
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    // With sound at once, unless the person starts videos muted or saves data (rule "autoplay-sound").
    p.muted = prefs.videoMuted === true;
    if (!still) p.play();
  });
  const aspect = item.clip!.width && item.clip!.height ? item.clip!.width / item.clip!.height : 16 / 9;
  const most = zoom ? height * 0.55 : width >= parts.market.wideFrom ? parts.market.viewWide : parts.market.view;
  return <VideoView playsInline player={player} surfaceType={item.clean ? 'surfaceView' : 'textureView'} nativeControls contentFit="contain" accessibilityLabel={label} style={{ width: '100%', maxWidth: Math.round(most * aspect), aspectRatio: aspect, alignSelf: 'center', borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.background.secondary }} testID={zoom ? 'market-video-zoomed' : 'market-video'} />;
}

/** The same lists videos are saved to: Watch later, Favourites and the person's own (rule 34). */
function SaveLists({ item, onChange }: { item: MarketItem; onChange: (saved: string[]) => void }) {
  const { w, session } = useApp();
  const mine = useMyLists(null);
  const [note, setNote] = useState<string | null>(null);
  return (
    <View style={{ gap: space.xs }}>
      {mine.lists.map((l) => {
        const on = item.saved.includes(l.id);
        return (
          <Row
            key={l.id}
            icon={listIcon(l)}
            title={listName(w, l)}
            detail={w.t(l.visibility === 'public' ? 'lists.public' : 'lists.private')}
            checked={on}
            onPress={() =>
              void session.api.post(`/v1/market/items/${item.id}/save`, { list: l.id, on: !on }).then((r) => {
                setNote(r.ok ? w.t(on ? 'lists.removedFrom' : 'lists.savedTo', { name: listName(w, l) }) : problemWords(w, r));
                if (r.ok) onChange(on ? item.saved.filter((x) => x !== l.id) : [...item.saved, l.id]);
              })
            }
            testID={`market-save-${l.id}`}
          />
        );
      })}
      <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="market-save-note">{note ?? w.t('market.saveNote')}</Text>
    </View>
  );
}
