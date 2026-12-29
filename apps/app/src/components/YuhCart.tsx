/**
 * YuhCart (owner, 2026-12-23; registers/billing.v1.json cart; ../cart.ts): what someone is about to buy, paid together
 * in the one checkout. Every price is the server's, today's; a price or time that changed since the last look shows once,
 * old beside new. What can't be bought says why and stays out of the total. No countdowns, "only 2 left", reminders or
 * suggestions, and nothing flies into the cart. A full screen with Pay always in view on phones, the total beside the
 * list on wide screens, and a panel beside the page (`CartPanel`) when opened from a cart icon on a computer.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { PixelRatio, useWindowDimensions, View } from 'react-native';
import { formatMoney } from '@yuhshi/registers';
import { billing as B } from '@yuhshi/registers/billing';
import { borderWidth, iconSize, parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Icon, Skeleton, Text, useTheme } from '@yuhshi/ui';
import { addToCart, emptyCart, putBack, refreshCart, removeFromCart, saveForLater, setHowMany, useCart, type CartItem } from '../cart';
import { useApp } from '../context';
import { buy, type BuyItem } from '../pay';
import type { Navigate } from '../screens/Shell';
import { isolate } from '../text-breaks';
import { asPrice } from '../price-words';
import { AppSheet } from './AppSheet';
import { CART_ICON } from './CartButton';
import { problemWords } from './Checkout';
import { Padded, Page, useWide } from './Chrome';
import { PictureImage } from './Still';
import { need, needOnline } from '../needs';

/** Remembered while YuhCart is open: what changed since the last look, kept in sight until it is closed. */
type Changed = Map<string, Pick<CartItem, 'wasMinor' | 'wasWhen'>>;
type Last = { items: CartItem[]; words: string };

function useYuhCart(nav: Pick<Navigate, 'open'>, room: 'screen' | 'panel', onLeave?: () => void): { body: ReactNode; footer: ReactNode } {
  const { w, snap } = useApp();
  const wide = useWide() && room === 'screen';
  const cart = useCart();
  const [last, setLast] = useState<Last | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const changed = useRef<Changed>(new Map());
  for (const i of cart.items) if (i.wasMinor !== undefined || i.wasWhen) changed.current.set(`${i.kind}:${i.id}`, { wasMinor: i.wasMinor, wasWhen: i.wasWhen });
  useEffect(() => {
    void refreshCart(true);
  }, []);
  // Undo stays for its seconds, then goes quietly.
  useEffect(() => {
    if (!last) return;
    const t = setTimeout(() => setLast(null), B.cart.undoSeconds * 1000);
    return () => clearTimeout(t);
  }, [last]);
  const shown = useCallback((minor: number, currency = cart.currency) => asPrice(formatMoney(minor, currency, w.lang as never)), [w, cart.currency]);
  const inside = cart.items.filter((i) => i.state === 'in');
  const later = cart.items.filter((i) => i.state === 'later');
  const paying = inside.filter((i) => !i.problem);
  const out = inside.length - paying.length;
  const offline = snap.connection === 'offline' || cart.problem === 'offline';
  const nameOf = (i: CartItem) => isolate(i.title ?? w.t('cart.unnamed'));

  const pay = async (what: BuyItem | null) => {
    await buy(what ? { kind: what.kind, id: what.id } : { items: paying.map(({ kind, id, qty }): BuyItem => ({ kind, id, qty })) });
    setLast(null);
    void refreshCart(true);
  };
  const act = (item: CartItem) => ({
    buy: () => void pay(item),
    remove: () => {
      removeFromCart(item.kind, item.id);
      setNote(null);
      setLast({ items: [item], words: w.t('cart.removed', { title: nameOf(item) }) });
    },
    later: () => {
      const full = saveForLater(item.kind, item.id) === 'full';
      setNote(full ? w.t('cart.laterFull', { n: w.number(B.cart.laterMax) }) : null);
      setLast(full ? null : { items: [item], words: w.t('cart.movedLater', { title: nameOf(item) }) });
    },
    back: () => {
      const full = addToCart({ kind: item.kind, id: item.id, qty: item.qty, ...(item.title ? { title: item.title } : {}) }) === 'full';
      setNote(full ? w.t('cart.full', { n: w.number(B.cart.max) }) : null);
      setLast(null);
    },
  });

  const said = (
    <>
      {/* YuhShi's own offline line is at the top already, so this one only says what it means for paying. */}
      {snap.connection === 'offline' && cart.items.length ? (
        <Text variant="body.secondary" testID="cart-offline">{w.t('cart.offlinePay')}</Text>
      ) : offline ? (
        <Banner tone="info" icon="offline" message={w.t(cart.items.length ? 'cart.offline' : 'cart.offlineEmpty')} testID="cart-offline" />
      ) : cart.problem ? (
        <Banner tone="warning" icon="failed" message={w.t('cart.failed')} action={{ label: w.t('common.tryAgain'), onPress: () => void refreshCart(true) }} testID="cart-problem" />
      ) : null}
      {inside.length && !cart.together ? <Banner tone="info" icon="pending" message={w.t('cart.apart')} testID="cart-apart" /> : null}
      {note ? <Banner tone="info" icon="pending" message={note} testID="cart-note" /> : null}
      {last ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm }} accessibilityLiveRegion="polite" testID="cart-last">
          <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{last.words}</Text>
          <Button
            size="sm"
            variant="ghost"
            label={w.t('cart.undo')}
            onPress={() => {
              last.items.forEach(putBack);
              setLast(null);
            }}
            testID="cart-undo"
          />
        </View>
      ) : null}
    </>
  );
  // Pay stays in view under the list on phones and in the panel; on wide screens it sits with the total beside it.
  const footed = !wide && inside.length > 0 && cart.together;
  const small = cart.small && !offline;
  const payButton = (
    <Button
      fullWidth
      icon="lock"
      label={cart.totalMinor ? w.t('cart.pay', { price: shown(cart.totalMinor) }) : paying.length && cart.totalMinor === 0 ? w.t('pay.buttonFree') : w.t('pay.title')}
      needs={[needOnline(w, offline ? 'offline' : 'online'), need(paying.length > 0, w.t('need.cart')), offline || !paying.length ? false : need(cart.totalMinor !== null && !small, w.t('need.cartTotal'))]}
      onPress={() => void pay(null)}
      testID="cart-pay"
    />
  );
  const summary = (
    <Card testID="cart-summary">
      <View style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: space.md }} accessibilityLiveRegion="polite" aria-atomic>
          <Text variant="heading.card" accessibilityRole="header">{w.t('cart.total')}</Text>
          {cart.totalMinor === null ? <Text variant="body.secondary" tone="secondary" testID="cart-total">{w.t('cart.priceLater')}</Text> : <Text variant="heading.section" testID="cart-total">{shown(cart.totalMinor)}</Text>}
          {cart.usdMinor && cart.totalMinor ? <Text variant="meta.footnote" tone="secondary" testID="cart-usd">{w.t('pay.rate', { usd: shown(cart.usdMinor, 'USD') })}</Text> : cart.dollarsOnly && cart.totalMinor ? <Text variant="meta.footnote" tone="secondary" testID="cart-dollars">{w.t('pay.dollars')}</Text> : null}
        </View>
        <Text variant="meta.footnote" tone="secondary" testID="cart-counted">{w.tn('cart.things', paying.length)}</Text>
        {out ? <Text variant="body.secondary" testID="cart-left-out">{w.tn('cart.leftOut', out)}</Text> : null}
        {small ? <Text variant="body.secondary" testID="cart-small">{w.t('cart.small', { minimum: cart.smallestMinor === undefined ? shown(B.orders.smallestChargeCents, 'USD') : shown(cart.smallestMinor) })}</Text> : null}
        {footed || !cart.together ? null : payButton}
      </View>
    </Card>
  );
  const lines = (items: CartItem[]) => items.map((i) => <Line key={`${i.kind}:${i.id}`} item={i} was={changed.current.get(`${i.kind}:${i.id}`)} name={nameOf(i)} shown={shown} act={act(i)} alone={!cart.together && !offline} />);
  const aside = later.length ? (
    <View style={{ gap: parts.page.stackGap, paddingTop: space.md }} testID="cart-later">
      <Text variant="heading.card" accessibilityRole="header">{w.t('cart.laterTitle')}</Text>
      {lines(later)}
    </View>
  ) : null;
  const all = !cart.items.length ? null : sure ? (
    <Card testID="cart-all-sure">
      <View style={{ gap: space.md }} accessibilityLiveRegion="polite">
        <Text variant="body.primary">{w.t('cart.removeAllSure')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button
            size="sm"
            variant="destructive"
            label={w.t('cart.removeAll')}
            onPress={() => {
              setSure(false);
              setNote(null);
              setLast({ items: emptyCart(), words: w.t('cart.removedAll') });
            }}
            testID="cart-all-yes"
          />
          <Button size="sm" variant="secondary" label={w.t('cart.removeAllNo')} onPress={() => setSure(false)} testID="cart-all-no" />
        </View>
      </View>
    </Card>
  ) : cart.items.length > 1 ? (
    <View style={{ alignItems: 'flex-start' }}>
      <Button size="sm" variant="ghost" label={w.t('cart.removeAll')} onPress={() => setSure(true)} testID="cart-all" />
    </View>
  ) : null;
  const body = (
    <View style={{ gap: space.md, paddingTop: room === 'screen' ? space.md : 0 }}>
      <Text variant="body.secondary" tone="secondary">{w.t('cart.intro')}</Text>
      {said}
      {cart.loading ? (
        <Skeleton shape="record" />
      ) : !cart.items.length ? (
        // Empty is only said when YuhShi answered that it is.
        offline || cart.problem ? null : (
          <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.giant }} testID="cart-empty">
            <Icon name={CART_ICON} size={iconSize.xl} />
            <Text variant="body.primary" tone="secondary" align="center">{w.t('cart.empty')}</Text>
            <View>
              <Button
                size="sm"
                variant="secondary"
                label={w.t('cart.toMarket')}
                onPress={() => {
                  onLeave?.();
                  nav.open('discover.market');
                }}
                testID="cart-to-market"
              />
            </View>
          </View>
        )
      ) : wide && inside.length ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.lg }} testID="cart-columns">
          <View style={{ flex: 3, minWidth: 0, gap: parts.page.stackGap }}>
            {lines(inside)}
            {aside}
            {all}
          </View>
          <View style={{ flex: 2, minWidth: 0 }}>{summary}</View>
        </View>
      ) : (
        <>
          {lines(inside)}
          {inside.length ? summary : null}
          {aside}
          {all}
        </>
      )}
    </View>
  );
  return { body, footer: footed ? payButton : undefined };
}

export function YuhCart({ nav }: { nav: Navigate }) {
  const { body, footer } = useYuhCart(nav, 'screen');
  return (
    <Page testID="screen-profile.cart" footer={footer}>
      <Padded>{body}</Padded>
    </Page>
  );
}

/** Beside the page on computers and wide tablets in a browser: what they were looking at stays in view. */
export function CartPanel({ nav, onClose }: { nav: Pick<Navigate, 'open'>; onClose: () => void }) {
  const { w } = useApp();
  const { body, footer } = useYuhCart(nav, 'panel', onClose);
  return (
    <AppSheet open side sideWidth={parts.commentsStage.sideWidth} title={w.t('cart.title')} onClose={onClose} footer={footer} testID="cart-panel">
      {body}
    </AppSheet>
  );
}

/** One thing: its picture, name, seller, kind and price, and what can be done with it. */
function Line({ item: i, was, name, shown, act, alone }: { item: CartItem; was?: Pick<CartItem, 'wasMinor' | 'wasWhen'>; name: string; shown: (minor: number) => string; act: { buy: () => void; remove: () => void; later: () => void; back: () => void }; /** Bought on its own: paying together is switched off. */ alone: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const by = i.seller?.displayName ?? (i.seller?.username ? `@${i.seller.username}` : null);
  const label = (action: string) => w.t('cart.of', { action, title: name });
  const more = i.maxQty !== undefined && i.maxQty > 1;
  // Very large text or a very narrow screen: the words get the whole width, under the picture when there is one.
  const { width } = useWindowDimensions();
  const beside = width >= 300 && PixelRatio.getFontScale() <= 1.6;
  const testID = `cart-item-${i.kind}-${i.id}`;
  const when = (iso: string) => isolate(w.when(iso));
  return (
    <Card testID={testID}>
      <View style={{ gap: space.sm }}>
        <View style={{ flexDirection: beside ? 'row' : 'column', gap: space.md }}>
          {beside || i.picture ? (
            <View style={{ width: iconSize.xl * 2, height: iconSize.xl * 2, borderRadius: radius.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background.secondary, opacity: i.problem ? 0.6 : 1 }}>
              <Icon name={KIND_ICON[i.kind]} size={iconSize.md} color={colors.text.secondary} />
              {i.picture ? <PictureImage path={i.picture} testID={`${testID}-picture`} /> : null}
            </View>
          ) : null}
          <View style={{ ...(beside ? { flex: 1 } : {}), minWidth: 0, gap: space.xxs }}>
            <Text variant="heading.card">{name}</Text>
            {by ? <Text variant="body.secondary" tone="secondary">{w.t('cart.by', { name: isolate(by) })}</Text> : null}
            {i.option ? <Text variant="body.secondary" tone="secondary">{i.option}</Text> : null}
            {i.when && !i.problem ? (
              <Text variant="body.secondary" tone={was?.wasWhen ? 'primary' : 'secondary'} testID={`${testID}-when`}>{was?.wasWhen ? w.t('cart.timeChanged', { now: when(i.when), was: when(was.wasWhen) }) : when(i.when)}</Text>
            ) : null}
            {i.problem ? null : i.amountMinor === undefined ? (
              <Text variant="body.secondary" tone="secondary" testID={`${testID}-price`}>{w.t('cart.priceLater')}</Text>
            ) : (
              <Text variant="body.primary" style={{ fontWeight: '700' }} testID={`${testID}-price`}>{shown(i.amountMinor)}</Text>
            )}
            {!i.problem && was?.wasMinor !== undefined && i.unitMinor !== undefined ? <Text variant="body.secondary" testID={`${testID}-changed`}>{w.t('cart.changed', { was: shown(was.wasMinor), now: shown(i.unitMinor) })}</Text> : null}
            {!i.problem && i.qty > 1 && i.unitMinor !== undefined ? <Text variant="meta.footnote" tone="secondary">{w.t('cart.each', { price: shown(i.unitMinor) })}</Text> : null}
            {i.problem ? (
              <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }} testID={`${testID}-problem`}>
                <Icon name="pending" size={iconSize.sm} color={colors.text.secondary} />
                <Text variant="body.secondary" style={{ flex: 1 }}>{problemWords(w, i.problem)}</Text>
              </View>
            ) : null}
          </View>
        </View>
        {/* How many: tickets only, up to what one person may buy. */}
        {more && i.state === 'in' ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm }} accessibilityLabel={w.t('cart.howMany')}>
            <Text variant="body.secondary" tone="secondary">{w.t('cart.howMany')}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, borderWidth: borderWidth.hairline, borderColor: colors.border.subtle, borderRadius: radius.full }}>
              <Button size="sm" variant="ghost" label="−" accessibilityLabel={label(w.t('cart.fewer'))} disabled={i.qty <= 1} onPress={() => setHowMany(i.kind, i.id, i.qty - 1)} testID={`${testID}-fewer`} />
              <Text variant="body.primary" accessibilityLiveRegion="polite" testID={`${testID}-qty`}>{w.number(i.qty)}</Text>
              <Button size="sm" variant="ghost" label="+" accessibilityLabel={label(w.t('cart.more'))} disabled={i.qty >= i.maxQty!} onPress={() => setHowMany(i.kind, i.id, i.qty + 1)} testID={`${testID}-more`} />
            </View>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {alone && i.state === 'in' && !i.problem ? <Button size="sm" label={w.t('cart.buy')} accessibilityLabel={label(w.t('cart.buy'))} onPress={act.buy} testID={`${testID}-buy`} /> : null}
          {/* What they have, or can't ever buy here, isn't worth keeping for later. */}
          {i.state === 'later' ? (
            <Button size="sm" variant="secondary" label={w.t('cart.back')} accessibilityLabel={label(w.t('cart.back'))} onPress={act.back} testID={`${testID}-back`} />
          ) : NEVER.includes(i.problem?.why ?? '') ? null : (
            <Button size="sm" variant="secondary" label={w.t('cart.later')} accessibilityLabel={label(w.t('cart.later'))} onPress={act.later} testID={`${testID}-later`} />
          )}
          <Button size="sm" variant="ghost" label={w.t('cart.remove')} accessibilityLabel={label(w.t('cart.remove'))} onPress={act.remove} testID={`${testID}-remove`} />
        </View>
        {i.waiting ? <Text variant="meta.footnote" tone="secondary" testID={`${testID}-kept`}>{w.t('cart.kept')}</Text> : null}
      </View>
    </Card>
  );
}
const KIND_ICON = { listing: 'market', course: 'learn', ticket: 'events', app: 'market' } as const;
const NEVER: readonly string[] = ['owned', 'yours', 'renews', 'cancelled'];
