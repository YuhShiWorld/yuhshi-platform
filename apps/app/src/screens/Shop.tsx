/**
 * A shop (registers/shops.v1.json): everything one person offers, on one page. Each part comes from its own service's
 * list, asked for this person, and is drawn with that service's own card, so prices, checks and rules are never copied
 * here. No counts, no ratings of the shop. A part with nothing in it is left out.
 */
import { PersonDoor } from '../components/PersonDoor';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Platform, Share, View } from 'react-native';
import { SHOP_SECTIONS, shops as R, type ShopSection } from '@yuhshi/registers/shops';
import { iconSize, parts, space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, EmptyState, Flag, ReadMore, Row, Skeleton, Text, threadHue, useSpacing } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { BringButton } from '../components/BringHost';
import { Padded, Page, Section } from '../components/Chrome';
import { MarketCardView } from '../components/ListingCard';
import { MarketItemSheet } from '../components/MarketItemSheet';
import { AppRow } from '../components/StoreParts';
import { PortfolioButton } from '../components/PortfolioParts';
import { KeepUpThing } from '../components/ThingAlerts';
import { WorkCardView } from '../components/WorkParts';
import { useShopWords } from '../components/ShopWords';
import { useApp } from '../context';
import { eventWhen, openEvent, type EventView } from '../event-bus';
import type { ExperienceView } from '../explore-bus';
import type { OfferView } from '../tutoring';
import { OfferCard } from './Tutoring';
import type { CourseView } from '../learn-bus';
import { problemWords, sellerName, type MarketCard } from '../market';
import { chosenShop, showShop, type ShopView } from '../shop';
import { openApp, type StoreCard } from '../store';
import { breakable, isolate } from '../text-breaks';
import { askFor, openService, type WorkCard } from '../work';
import { ExperienceCard } from './Explore';
import { CourseCard } from './Learn';
import type { Navigate } from './Shell';
import { ReportSheet } from './WorkService';

type Things = { market: MarketCard; app: StoreCard; work: WorkCard; course: CourseView; lessons: OfferView; experience: ExperienceView; event: EventView };
type Part<K extends ShopSection = ShopSection> = { items: Things[K][]; more: boolean; failed: boolean };
/** Each service's own list, asked for one person. The answer is looked at again here, so nobody else's thing can slip in. */
const LISTS: { [K in ShopSection]: { path: (of: string, after?: string) => string; key: string; owner: (x: Things[K]) => string | null | undefined } } = {
  market: { path: (of, after) => `/v1/market?seller=${of}${after ? `&before=${after}` : ''}`, key: 'items', owner: (x) => x.seller.userId },
  app: { path: (of, after) => `/v1/store?seller=${of}${after ? `&after=${after}` : ''}`, key: 'items', owner: (x) => x.dev.id },
  work: { path: (of, after) => `/v1/work?seller=${of}${after ? `&after=${after}` : ''}`, key: 'items', owner: (x) => x.person?.userId },
  course: { path: (of) => `/v1/learn/courses?by=${of}`, key: 'courses', owner: (x) => x.teacher?.userId },
  lessons: { path: (of) => `/v1/tutoring/offers?tutor=${of}`, key: 'offers', owner: (x) => x.tutor.userId },
  experience: { path: (of) => `/v1/explore/experiences?host=${of}`, key: 'experiences', owner: (x) => x.host?.userId },
  event: { path: (of) => `/v1/events?host=${of}`, key: 'events', owner: (x) => x.host?.userId },
};
const NAMES: Record<ShopSection, string> = { market: 'YuhMarket', app: 'YuhStore', work: 'YuhWork', course: 'YuhShi Courses', lessons: '', experience: 'YuhExplore', event: 'YuhEvents' };

export function Shop({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const { compact, edge } = useSpacing();
  const id = chosenShop();
  const [shop, setShop] = useState<ShopView | null>(null);
  const [has, setHas] = useState<Partial<Record<ShopSection, Part>> | null>(null);
  const [all, setAll] = useState<ReadonlySet<ShopSection>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [item, setItem] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [box, setBox] = useState(0);
  const [busy, setBusy] = useState<ShopSection | null>(null);

  const part = useCallback(
    async (k: ShopSection, of: string, after?: string): Promise<Part> => {
      const L = LISTS[k] as (typeof LISTS)['market'];
      const r = await session.api.get<Record<string, unknown>>(L.path(of, after));
      if (!r.ok) return { items: [], more: false, failed: true };
      return { items: ((r.data[L.key] ?? []) as MarketCard[]).filter((x) => L.owner(x) === of) as Part['items'], more: r.data.more === true, failed: false };
    },
    [session],
  );
  const load = useCallback(async () => {
    if (!id) return setGone(true);
    const r = await session.api.get<{ shop: ShopView }>(`/v1/shops/${id}`);
    if (!r.ok && r.status === 404) return setGone(true);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('shop.offline') : (r.message ?? w.t('common.somethingWrong')));
    setProblem(null);
    setShop(r.data.shop);
    const got = await Promise.all(SHOP_SECTIONS.map(async (k) => [k, await part(k, r.data.shop.userId)] as const));
    setHas(Object.fromEntries(got));
  }, [id, part, session, w]);
  useEffect(() => void load(), [load]);
  const owner = shop?.userId ?? null;
  useEffect(() => {
    showShop(owner);
    return () => showShop(null);
  }, [owner]);
  const words = useShopWords(shop && !shop.mine && (shop.line || shop.about) ? `/v1/shops/${shop.userId}` : null, `${shop?.line ?? ''}${shop?.about ?? ''}`);

  if (!shop)
    return (
      <Page testID="screen-discover.shop">
        <Padded>{gone ? <Banner tone="info" icon="market" message={w.t('shop.gone')} testID="shop-gone" /> : problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="shop-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );

  const M = parts.market;
  const columns = compact || (box > 0 && box < M.oneBelow) ? 1 : box >= M.fourFrom ? 4 : box >= M.threeFrom ? 3 : 2;
  const cell = box ? Math.floor((box - M.gap * (columns - 1)) / columns) : 0;
  const wide = box >= parts.store.cardMin * 2 + parts.store.gap;
  const half = box ? (wide ? Math.floor((box - parts.work.gap) / 2) : box) : 0;
  const share = async () => {
    try {
      if (Platform.OS === 'web') {
        await navigator.clipboard.writeText(shop.link!);
        setNote(w.t('video.more.copied'));
      } else await Share.share({ message: shop.link! });
    } catch {
      setNote(w.t('links.cantCopy'));
    }
  };
  const more = async (k: ShopSection, p: Part) => {
    // First what is already here, then the next page.
    if (!all.has(k) && p.items.length > R.each) return setAll(new Set([...all, k]));
    setBusy(k);
    const next = await part(k, shop.userId, p.items.at(-1)!.id);
    setBusy(null);
    if (next.failed) return setNote(w.t('shop.offline'));
    setAll(new Set([...all, k]));
    setHas((h) => ({ ...h, [k]: { ...next, items: [...p.items, ...next.items] } }));
  };
  const grid = (children: ReactNode, gap: number) => <View accessibilityRole="list" style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>{children}</View>;
  const draw: { [K in ShopSection]: (items: Things[K][]) => ReactNode } = {
    market: (items) => grid(items.map((c) => <MarketCardView key={c.id} card={c} width={cell} onPress={() => setItem(c.id)} />), M.gap),
    app: (items) => grid(<>{items.map((a) => <AppRow key={a.id} app={a} onPress={() => openApp(nav, a.id)} />)}{items.length % 2 ? <View style={{ flexGrow: 1, flexBasis: parts.store.cardMin, height: 0 }} /> : null}</>, parts.store.gap),
    work: (items) => grid(items.map((c) => <WorkCardView key={c.id} card={c} width={half} onAsk={() => askFor(nav, c.id)} onView={() => openService(nav, c.id)} />), parts.work.gap),
    course: (items) => <View>{items.map((c) => <CourseCard key={c.id} c={c} nav={nav} />)}</View>,
    lessons: (items) => <View style={{ gap: parts.business.gap }}>{items.map((o) => <OfferCard key={o.id} o={o} nav={nav} />)}</View>,
    experience: (items) => <View>{items.map((x) => <ExperienceCard key={x.id} x={x} nav={nav} />)}</View>,
    event: (items) => <View style={{ marginHorizontal: -edge }}>{items.map((e) => <Row key={e.id} icon={e.live ? 'live' : 'events'} title={isolate(e.title)} detail={e.live ? w.t('events.liveNow') : eventWhen(w, e.startsAt)} onPress={() => openEvent(nav, e.id)} testID={`shop-event-${e.id}`} />)}</View>,
  };
  const who = sellerName(w, shop.by);
  const shown = has ? SHOP_SECTIONS.filter((k) => has[k]?.items.length) : [];
  const failed = has ? SHOP_SECTIONS.some((k) => has[k]?.failed) : false;
  return (
    <Page testID="screen-discover.shop">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
            <PersonDoor person={{ ...shop.by, userId: shop.userId }}><Avatar name={shop.by.displayName ?? shop.by.username ?? '?'} size={parts.work.avatarLarge as never} hue={threadHue(shop.userId)} /></PersonDoor>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 180, minWidth: 0, gap: space.xxs }}>
              <Text variant="heading.section" accessibilityRole="header" {...({ dir: 'auto' } as object)} testID="shop-name">{shop.name ? isolate(shop.name) : w.t('shop.of', { name: isolate(shop.by.displayName ?? who) })}</Text>
              {shop.line ? <Text variant="body.primary" {...({ dir: 'auto' } as object)} testID="shop-line">{isolate(words.say(shop.wordsId ?? '', 'line', shop.line))}</Text> : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs }}>
                <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }} testID="shop-by">{`${w.t('shop.word')} · ${breakable(who)}`}</Text>
                {shop.by.country ? <Flag code={shop.by.country} size={iconSize.sm} /> : null}
              </View>
            </View>
          </View>
          {shop.about ? <ReadMore moreLabel={w.t('comments.readMore')} lessLabel={w.t('comments.showLess')} testID="shop-about" render={(lines) => <Text variant="body.primary" {...(lines ? { numberOfLines: lines } : {})} {...({ dir: 'auto' } as object)}>{isolate(words.say(shop.wordsId ?? '', 'about', shop.about!))}</Text>} /> : null}
          {words.line(shop.wordsId ?? '')}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {shop.mine ? <Button size="sm" icon="edit" label={w.t(shop.name ? 'shop.change' : 'shop.make')} onPress={() => nav.open('discover.shop-edit')} testID="shop-edit" /> : <KeepUpThing target="shop" id={shop.userId} name={who} />}
            {shop.mine ? null : <PortfolioButton userId={shop.userId} nav={nav} />}
            {shop.link ? <Button size="sm" variant="secondary" icon="share" label={w.t('lists.shareLink')} onPress={() => void share()} testID="shop-share" /> : null}
            {shop.mine && shop.name ? <BringButton kind="shop" id={shop.userId} title={shop.name} /> : null}
          </View>
          <View accessibilityLiveRegion="polite">{note ? <Banner tone="info" icon="check" message={note} testID="shop-note" /> : null}</View>
          {has ? null : <Skeleton shape="list" rows={4} />}
          {has && !shown.length && !failed ? <EmptyState kind="first-use" icon="market" title={w.t(shop.mine ? 'shop.emptyMine' : 'shop.empty')} body={w.t(shop.mine ? 'shop.emptyMineBody' : 'shop.emptyBody')} {...(shop.mine ? { action: { label: w.t('market.newItem'), onPress: () => nav.open('discover.market-selling') } } : {})} testID="shop-empty" /> : null}
          {has && box
            ? shown.map((k) => {
                const p = has[k]!;
                const items = all.has(k) ? p.items : p.items.slice(0, R.each);
                return (
                  <View key={k} style={{ gap: space.sm, paddingTop: space.sm }} testID={`shop-${k}`}>
                    <View>
                      <Text variant="heading.card" accessibilityRole="header">{NAMES[k] || w.t('tutor.word')}</Text>
                      <Text variant="body.secondary" tone="secondary">{w.t(`shop.in.${k}` as WordKey)}</Text>
                    </View>
                    {(draw[k] as (x: Part['items']) => ReactNode)(items)}
                    {p.more || items.length < p.items.length ? <Button size="sm" fullWidth variant="secondary" label={w.t('shop.more')} accessibilityLabel={`${w.t('shop.more')}, ${NAMES[k] || w.t('tutor.word')}`} loading={busy === k} disabled={snap.connection === 'offline' && items.length === p.items.length} onPress={() => void more(k, p)} testID={`shop-more-${k}`} /> : null}
                  </View>
                );
              })
            : null}
          {failed ? <Banner tone="info" icon="offline" message={w.t('shop.partly')} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="shop-partly" /> : null}
        </View>
      </Padded>
      {shop.mine ? null : <Section><Row danger action icon="report" title={w.t('shop.report')} onPress={() => setReporting(true)} testID="shop-report" /></Section>}
      {words.sheet(() => [shop.line, shop.about].filter(Boolean).join('\n\n'))}
      <MarketItemSheet id={item} nav={nav} onClose={() => setItem(null)} />
      <ReportSheet open={reporting} title={w.t('shop.report')} onClose={() => setReporting(false)} onSend={(reason) => void session.api.post(`/v1/shops/${shop.userId}/report`, { reason }).then((r) => {
        setReporting(false);
        setNote(r.ok ? w.t('market.reported') : problemWords(w, r));
      })} />
    </Page>
  );
}
