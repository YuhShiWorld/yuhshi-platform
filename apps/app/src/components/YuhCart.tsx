/**
 * YuhCart (owner, 2026-12-23; registers/billing.v1.json cart; ../cart.ts): what someone is about to buy, paid together
 * in the one checkout. Every price is the server's, today's. What can't be bought says why and stays out of the total.
 * No countdowns, "only 2 left", reminders or suggestions. On wide screens the total sits beside the list.
 */
import { useCallback, useEffect, useState } from 'react';
import { PixelRatio, useWindowDimensions, View } from 'react-native';
import { formatMoney } from '@yuhshi/registers';
import { billing as B } from '@yuhshi/registers/billing';
import { borderWidth, iconSize, parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Icon, Skeleton, Text, useTheme } from '@yuhshi/ui';
import { addToCart, putBack, refreshCart, removeFromCart, saveForLater, setHowMany, useCart, type CartItem } from '../cart';
import { useApp } from '../context';
import { buy, type BuyItem } from '../pay';
import type { Navigate } from '../screens/Shell';
import { isolate } from '../text-breaks';
import { CART_ICON } from './CartButton';
import { CheckoutHost, problemWords } from './Checkout';
import { Padded, Page, useWide } from './Chrome';
import { PictureImage } from './Still';

export function YuhCart({ nav }: { nav: Navigate }) {
  const { w, snap } = useApp();
  const wide = useWide();
  const { width } = useWindowDimensions();
  const cart = useCart();
  // What was just taken out or put aside, with Undo in its own line; the next change replaces it.
  const [last, setLast] = useState<{ item: CartItem; how: 'cart.removed' | 'cart.movedLater' } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void refreshCart();
  }, []);
  const usd = useCallback((minor: number) => isolate(formatMoney(minor, 'USD', w.lang as never)), [w]);
  const inside = cart.items.filter((i) => i.state === 'in');
  const later = cart.items.filter((i) => i.state === 'later');
  const paying = inside.filter((i) => !i.problem);
  const out = inside.length - paying.length;
  const offline = snap.connection === 'offline' || cart.problem === 'offline';
  const nameOf = (i: CartItem) => isolate(i.title ?? w.t('cart.unnamed'));

  const pay = async () => {
    await buy({ items: paying.map(({ kind, id, qty }): BuyItem => ({ kind, id, qty })) });
    setLast(null);
    void refreshCart();
  };
  const act = (item: CartItem) => ({
    remove: () => {
      removeFromCart(item.kind, item.id);
      setNote(null);
      setLast({ item, how: 'cart.removed' });
    },
    later: () => {
      const full = saveForLater(item.kind, item.id) === 'full';
      setNote(full ? w.t('cart.laterFull', { n: w.number(B.cart.laterMax) }) : null);
      setLast(full ? null : { item, how: 'cart.movedLater' });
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
        <Banner tone="warning" icon="failed" message={w.t('cart.failed')} action={{ label: w.t('common.tryAgain'), onPress: () => void refreshCart() }} testID="cart-problem" />
      ) : null}
      {note ? <Banner tone="info" icon="pending" message={note} testID="cart-note" /> : null}
      {last ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm }} accessibilityLiveRegion="polite" testID="cart-last">
          <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{w.t(last.how, { title: nameOf(last.item) })}</Text>
          <Button
            size="sm"
            variant="ghost"
            label={w.t('cart.undo')}
            onPress={() => {
              putBack(last.item);
              setLast(null);
            }}
            testID="cart-undo"
          />
        </View>
      ) : null}
    </>
  );
  // On a phone Pay stays in view under the list; with very large text it sits in the summary, so the list keeps its room.
  const footed = !wide && inside.length > 0 && roomy(width);
  const payButton = <Button fullWidth icon="lock" label={cart.totalMinor ? w.t('cart.pay', { price: usd(cart.totalMinor) }) : paying.length && cart.totalMinor === 0 ? w.t('pay.buttonFree') : w.t('pay.title')} disabled={offline || !paying.length || cart.totalMinor === null} onPress={() => void pay()} testID="cart-pay" />;
  const summary = (
    <Card testID="cart-summary">
      <View style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: space.md }}>
          <Text variant="heading.card" accessibilityRole="header">{w.t('cart.total')}</Text>
          {cart.totalMinor === null ? <Text variant="body.secondary" tone="secondary" testID="cart-total">{w.t('cart.priceLater')}</Text> : <Text variant="heading.section" testID="cart-total">{usd(cart.totalMinor)}</Text>}
        </View>
        <Text variant="meta.footnote" tone="secondary" testID="cart-counted">{w.tn('cart.things', paying.length)}</Text>
        {out ? <Text variant="body.secondary" testID="cart-left-out">{w.tn('cart.leftOut', out)}</Text> : null}
        {footed ? null : payButton}
      </View>
    </Card>
  );
  const lines = (items: CartItem[]) => items.map((i) => <Line key={`${i.kind}:${i.id}`} item={i} name={nameOf(i)} usd={usd} act={act(i)} />);
  const aside = later.length ? (
    <View style={{ gap: parts.page.stackGap, paddingTop: space.md }} testID="cart-later">
      <Text variant="heading.card" accessibilityRole="header">{w.t('cart.laterTitle')}</Text>
      {lines(later)}
    </View>
  ) : null;
  return (
    <Page testID="screen-profile.cart" footer={footed ? payButton : undefined}>
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t('cart.intro')}</Text>
          {said}
          {cart.loading ? (
            <Skeleton shape="record" />
          ) : !cart.items.length ? (
            offline ? null : (
              <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.giant }} testID="cart-empty">
                <Icon name={CART_ICON} size={iconSize.xl} />
                <Text variant="body.primary" tone="secondary" align="center">{w.t('cart.empty')}</Text>
              </View>
            )
          ) : wide && inside.length ? (
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.lg }} testID="cart-columns">
              <View style={{ flex: 3, minWidth: 0, gap: parts.page.stackGap }}>
                {lines(inside)}
                {aside}
              </View>
              <View style={{ flex: 2, minWidth: 0 }}>{summary}</View>
            </View>
          ) : (
            <>
              {lines(inside)}
              {inside.length ? summary : null}
              {aside}
            </>
          )}
        </View>
      </Padded>
      <CheckoutHost nav={nav} />
    </Page>
  );
}

const roomy = (width: number) => width >= 300 && PixelRatio.getFontScale() <= 1.6;

/** One thing: its picture, name, seller, kind and price, and what can be done with it. */
function Line({ item: i, name, usd, act }: { item: CartItem; name: string; usd: (minor: number) => string; act: { remove: () => void; later: () => void; back: () => void } }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const by = i.seller?.displayName ?? (i.seller?.username ? `@${i.seller.username}` : null);
  const label = (action: string) => w.t('cart.of', { action, title: name });
  const more = i.maxQty !== undefined && i.maxQty > 1;
  // Very large text or a very narrow screen: the words get the whole width, under the picture when there is one.
  const { width } = useWindowDimensions();
  const beside = roomy(width);
  const testID = `cart-item-${i.kind}-${i.id}`;
  return (
    <Card testID={testID}>
      <View style={{ gap: space.sm }}>
        <View style={{ flexDirection: beside ? 'row' : 'column', gap: space.md }}>
          {beside || i.picture ? <View style={{ width: iconSize.xl * 2, height: iconSize.xl * 2, borderRadius: radius.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background.secondary, opacity: i.problem ? 0.6 : 1 }}>
            <Icon name={KIND_ICON[i.kind]} size={iconSize.md} color={colors.text.secondary} />
            {i.picture ? <PictureImage path={i.picture} testID={`${testID}-picture`} /> : null}
          </View> : null}
          <View style={{ ...(beside ? { flex: 1 } : {}), minWidth: 0, gap: space.xxs }}>
            <Text variant="heading.card">{name}</Text>
            {by ? <Text variant="body.secondary" tone="secondary">{w.t('cart.by', { name: isolate(by) })}</Text> : null}
            {i.option ? <Text variant="body.secondary" tone="secondary">{i.option}</Text> : null}
            {i.problem ? null : i.amountMinor === undefined ? (
              <Text variant="body.secondary" tone="secondary" testID={`${testID}-price`}>{w.t('cart.priceLater')}</Text>
            ) : (
              <Text variant="body.primary" style={{ fontWeight: '700' }} testID={`${testID}-price`}>{usd(i.amountMinor)}</Text>
            )}
            {!i.problem && i.qty > 1 && i.unitMinor !== undefined ? <Text variant="meta.footnote" tone="secondary">{w.t('cart.each', { price: usd(i.unitMinor) })}</Text> : null}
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
          {/* What they have, or can't ever buy here, isn't worth keeping for later. */}
          {i.state === 'in' ? (NEVER.includes(i.problem?.why ?? '') ? null :
            <Button size="sm" variant="secondary" label={w.t('cart.later')} accessibilityLabel={label(w.t('cart.later'))} onPress={act.later} testID={`${testID}-later`} />
          ) : (
            <Button size="sm" variant="secondary" label={w.t('cart.back')} accessibilityLabel={label(w.t('cart.back'))} onPress={act.back} testID={`${testID}-back`} />
          )}
          <Button size="sm" variant="ghost" label={w.t('cart.remove')} accessibilityLabel={label(w.t('cart.remove'))} onPress={act.remove} testID={`${testID}-remove`} />
        </View>
        {i.waiting ? <Text variant="meta.footnote" tone="secondary" testID={`${testID}-kept`}>{w.t('cart.kept')}</Text> : null}
      </View>
    </Card>
  );
}
const KIND_ICON = { listing: 'market', course: 'learn', ticket: 'events', app: 'market' } as const;
const NEVER: readonly string[] = ['owned', 'yours', 'renews'];
