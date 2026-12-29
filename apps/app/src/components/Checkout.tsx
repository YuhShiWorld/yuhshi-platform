/**
 * The one checkout (registers/billing.v1.json; opened from anywhere with `buy` in ../pay.ts). A short sheet: what it is,
 * what it costs now and why, one button with the exact price, and then how the payment stands. Paying happens on the
 * payment partner's own page, so YuhShi never sees a card. Closing the sheet or the app never loses a payment: YuhShi's
 * server asks the partner by itself. Honest in every state: closed in this country, offline, waiting, refused, paid.
 */
import { part } from '../part';
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Linking, Platform as RNPlatform, useWindowDimensions, View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import { formatMoney } from '@yuhshi/registers';
import { billing as B, isCartKind } from '@yuhshi/registers/billing';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Skeleton, Text } from '@yuhshi/ui';
import type { ApiResult } from '../api';
import { withConfirm } from './Confirm';
import { wayWords } from '../way-words';
import { sendPartner } from '../partners';
import { useApp } from '../context';
import { breakable, isolate } from '../text-breaks';
import { asPrice } from '../price-words';
import { connectCart, onOpenCart } from '../cart';
import { isFirstHost, onBuy, pricePath, type Ask, type BuyResult, type Missing, type PayOrder, type Price, type PricedItem, type SeveralPrice } from '../pay';
import type { Navigate } from '../screens/Shell';
import { useBusy, wasUseful } from '../popups';
import { AppSheet } from './AppSheet';
import { AddToCart } from './CartButton';
import { WIDE } from './Chrome';
import { needOnline } from '../needs';

const CartPanel = part('YuhCart.CartPanel', () => import('./YuhCart').then((m) => m.CartPanel));

/**
 * Mounted in the shell. A screen that sells something may mount it too: only the first one mounted draws. Coming back
 * from the partner's page (?order=…) opens the same payment again and says how it went.
 */
export function CheckoutHost({ nav }: { nav: Pick<Navigate, 'open'> }) {
  const { session, platform, snap } = useApp();
  // YuhCart's door works wherever the checkout does: it keeps what was added, and `openCart` finds its screen here.
  useEffect(() => connectCart(session, platform), [session, platform]);
  // The partner's link they came through, told once they are signed in and connected.
  const offline = snap.connection === 'offline';
  useEffect(() => void (offline || sendPartner(session, platform.prefs, Date.now())), [session, platform, offline]);
  // On computers and wide tablets in a browser it opens as a panel beside what they were looking at (Esc closes it).
  const [panel, setPanel] = useState(false);
  const beside = RNPlatform.OS === 'web' && useWindowDimensions().width >= WIDE;
  useEffect(() => onOpenCart(() => (beside ? setPanel(true) : nav.open('profile.cart'))), [nav, beside]);
  const [ask, setAsk] = useState<(Ask & { orderId?: string }) | null>(null);
  const askRef = useRef(ask);
  askRef.current = ask;
  // In the same moment as the screen it is on, so nothing on that screen can ask for a price before this is listening.
  useLayoutEffect(() => {
    const host = {
      api: session.api,
      ask: (a: Ask) => {
        askRef.current?.done('closed');
        setAsk(a);
      },
    };
    const off = onBuy(host);
    if (isFirstHost(host)) {
      const back = platform.location.takeQuery('order');
      if (back) setAsk({ what: { kind: 'plan', id: '' }, orderId: back, done: () => undefined });
    }
    return () => {
      off();
      askRef.current?.done('closed');
    };
  }, [session, platform]);
  useBusy('payment', ask !== null);
  const cart = panel ? (
    <Suspense fallback={null}>
      <CartPanel nav={nav} onClose={() => setPanel(false)} />
    </Suspense>
  ) : null;
  if (!ask) return cart;
  return (
    <>
    {cart}
    <Checkout
      key={ask.orderId ?? JSON.stringify(ask.what)}
      ask={ask}
      onClose={(r) => {
        ask.done(r);
        // `done` is called once: leaving the app afterwards must not answer again.
        askRef.current = null;
        setAsk(null);
      }}
      onMissing={(m) => nav.open(m === 'age' ? 'settings.age-check' : 'settings.security')}
      onHelp={() => nav.open('settings.safety.help')}
    />
    </>
  );
}

function Checkout({ ask, onClose, onMissing, onHelp }: { ask: Ask & { orderId?: string }; onClose: (r: BuyResult) => void; onMissing: (m: Missing) => void; onHelp: () => void }) {
  const { w, session, platform, country, snap } = useApp();
  const [price, setPrice] = useState<(Omit<Price, 'kind' | 'id'> & { items?: PricedItem[] }) | null>(null);
  const [order, setOrder] = useState<PayOrder | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Nothing is ever ticked beforehand: keeping a way to pay and renewing are the person's own choice, each time.
  const [renew, setRenew] = useState(false);
  const [keep, setKeep] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [withWay, setWithWay] = useState(false);
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  // One key for one purchase, so a second tap or a try after a lost connection can never charge twice.
  const key = useRef(newId('operation'));
  const says = useCallback((r: ApiResult<unknown>) => (r.ok ? null : r.kind === 'offline' ? w.t('pay.offline') : (r.message ?? w.t('common.somethingWrong'))), [w]);

  const loadPrice = useCallback(async () => {
    if ('items' in ask.what) {
      const r = await session.api.post<SeveralPrice>('/v1/pay/price', { items: ask.what.items });
      if (r.ok) {
        const { items, totalMinor, ...rest } = r.data;
        const some = items.some((i) => !i.problem);
        setPrice({ ...rest, owned: false, items, ...(some ? { amountMinor: totalMinor } : { note: w.t('cart.nothing') }) });
      }
      setProblem(says(r));
    } else {
      const r = await session.api.get<Price>(pricePath(ask.what));
      if (r.ok) setPrice(r.data);
      setProblem(says(r));
    }
  }, [session, ask, says, w]);
  const loadOrder = useCallback(
    async (id: string) => {
      const r = await session.api.get<PayOrder>(`/v1/pay/orders/${encodeURIComponent(id)}`);
      if (r.ok) {
        setOrder(r.data);
        setProblem(null);
      } else setProblem(r.kind === 'offline' ? w.t('pay.offlineWaiting') : says(r));
    },
    [session, says, w],
  );
  useEffect(() => {
    if (ask.orderId) void loadOrder(ask.orderId);
    else void loadPrice();
  }, [ask, loadOrder, loadPrice]);
  // While the payment is being confirmed, YuhShi asks again every few seconds; the sheet changes by itself.
  const paid = order?.status === 'paid';
  useEffect(() => {
    if (paid) wasUseful('ordered');
  }, [paid]);
  const waiting = order?.status === 'waiting' ? order.orderId : null;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void loadOrder(waiting), B.orders.askEverySeconds * 1000);
    return () => clearInterval(t);
  }, [waiting, loadOrder]);

  const shown = (minor: number, currency = price?.currency ?? 'USD') => asPrice(formatMoney(minor, currency, w.lang as never));
  const openPage = (url: string) => {
    if (RNPlatform.OS === 'web') platform.location.open(url);
    else void Linking.openURL(url).catch(() => setProblem(w.t('pay.pageFailed')));
  };
  const ways = price?.ways ?? [];
  const way = ways.find((x) => x.id === chosen) ?? ways[0] ?? null;
  const canRenew = !!price?.renews && !!price.eachMinor && (!!price.canKeep || !!way);
  const pay = async (using: string | null = null) => {
    if (price?.amountMinor === undefined) return;
    setBusy(true);
    setProblem(null);
    setWithWay(!!using);
    const choice = { lang: w.lang, ...(using ? { wayId: using } : {}), ...(renew && canRenew ? { renew: true } : keep && !using ? { keep: true } : {}) };
    const r = await withConfirm(() => session.api.post<PayOrder>('/v1/pay/orders', { ...(price.items ? { items: price.items.filter((i) => !i.problem).map(({ kind, id, qty }) => ({ kind, id, qty })) } : ask.what), key: key.current, seenMinor: price.amountMinor, seenCurrency: price.currency, ...choice }));
    setBusy(false);
    if (r.ok) {
      setOrder(r.data);
      // The test partner has no page of its own: the sheet's own button finishes the payment.
      if (r.data.next && !testPage(r.data)) openPage(r.data.next);
      return;
    }
    if (r.field === 'price' || r.field === 'items') {
      // Another price is another purchase: a new key, and the new price is shown before anything is paid.
      key.current = newId('operation');
      await loadPrice();
    }
    if (r.code === 'confirmNeeded') return;
    setHelp(r.field === 'paused');
    setProblem(r.kind === 'offline' ? w.t('pay.offline') : (r.message ?? w.t('common.somethingWrong')));
  };
  const finishTest = async () => {
    if (!order) return;
    setBusy(true);
    const r = await session.api.post<PayOrder>(`/v1/pay/orders/${order.orderId}/test-pay`);
    setBusy(false);
    if (r.ok) setOrder(r.data);
    setProblem(says(r));
  };
  const again = () => {
    key.current = newId('operation');
    setOrder(null);
    setPrice(null);
    setProblem(null);
    void loadPrice();
  };

  const title = order ? (order.title ?? w.t('cart.title')) : price?.items ? w.t('cart.title') : (price?.title ?? w.t('pay.title'));
  const close = () => onClose(order?.status === 'paid' ? 'paid' : order?.status === 'waiting' || order?.status === 'needs-attention' ? 'waiting' : 'closed');
  const place = country ? w.country(country) : w.t('gifts.yourCountry');

  let body = null;
  let foot = null;
  if (order) {
    const said = {
      waiting: { tone: 'info', icon: 'pending', message: w.t(order.asked === false ? 'pay.partnerQuiet' : testPage(order) ? 'pay.testWaiting' : 'pay.waiting') },
      paid: { tone: 'success', icon: 'check', message: order.kind === 'gift-pass' ? w.t('giftPass.paid', { price: shown(order.amountMinor, order.currency) }) : order.items || order.kind === 'ads' || order.kind === 'dev' || order.kind === 'campaign' ? w.t(order.amountMinor ? 'pay.doneSeveral' : 'pay.doneSeveralFree', { price: shown(order.amountMinor, order.currency) }) : order.amountMinor ? w.t('pay.done', { title: isolate(order.title ?? ''), price: shown(order.amountMinor, order.currency) }) : w.t('pay.doneFree', { title: isolate(order.title ?? '') }) },
      failed: { tone: 'warning', icon: 'failed', message: w.t(withWay ? 'pay.declined' : 'pay.failed') },
      expired: { tone: 'warning', icon: 'failed', message: w.t('pay.expired') },
      'needs-attention': { tone: 'info', icon: 'pending', message: w.t('pay.attention') },
      released: { tone: 'info', icon: 'pending', message: w.t('pay.released') },
      refunding: { tone: 'info', icon: 'pending', message: `${order.note ? `${noteWords(w, order)} ` : ''}${w.t('pay.refunding')}` },
      refunded: { tone: 'info', icon: 'check', message: `${order.note ? `${noteWords(w, order)} ` : ''}${w.t('pay.refunded')}` },
    } as const;
    // Several things: how each one went, where the payment itself has arrived.
    const went = (i: PayOrder) =>
      i.status === 'released'
        ? `${noteWords(w, i)} ${w.t('cart.notCharged')}`.trim()
        : i.status === 'refunded' || i.status === 'refunding'
        ? `${i.note ? `${noteWords(w, i)} ` : ''}${i.amountMinor ? w.t(i.status === 'refunded' ? 'pay.itemBack' : 'pay.itemGoingBack', { price: shown(i.amountMinor, i.currency) }) : ''}`.trim()
        : i.status === 'needs-attention'
          ? w.t('pay.itemAttention')
          : w.t(i.status === 'paid' ? 'pay.itemYours' : 'pay.itemWaiting');
    body = (
      <>
        <Banner {...said[order.status]} testID={`pay-${order.status}`} />
        {order.items && (order.paidAt || order.status === 'paid' || order.status === 'released') ? (
          <View style={{ gap: space.md }} testID="pay-items">
            {order.items.map((i) => (
              <PayLine key={i.orderId} title={i.title ?? ''} qty={i.qty} note={went(i)} price={i.status === 'released' ? undefined : shown(i.amountMinor, i.currency)} testID={`pay-item-${i.kind}-${i.id}`} />
            ))}
          </View>
        ) : null}
      </>
    );
    const canRetry = (order.status === 'failed' || order.status === 'expired') && ('items' in ask.what || ask.what.id);
    foot =
      order.status === 'waiting' && testPage(order) ? (
        <Button fullWidth label={w.t('pay.testFinish')} loading={busy} onPress={() => void finishTest()} testID="pay-test-finish" />
      ) : order.status === 'waiting' && order.next ? (
        <Button fullWidth icon="forward" label={w.t('pay.openPage')} onPress={() => openPage(order.next!)} testID="pay-open-page" />
      ) : canRetry ? (
        <Button fullWidth label={w.t('common.tryAgain')} onPress={again} testID="pay-again" />
      ) : (
        <Button fullWidth label={w.t('pay.close')} onPress={close} testID="pay-close" />
      );
  } else if (price?.amountMinor === undefined) {
    body = price?.note ? <Banner tone="info" icon="check" message={price.note} testID="pay-owned" /> : problem ? null : <Skeleton shape="record" />;
    foot = problem ? <Button fullWidth variant="secondary" label={w.t('common.tryAgain')} onPress={() => (ask.orderId ? void loadOrder(ask.orderId) : void loadPrice())} testID="pay-reload" /> : null;
  } else {
    const missing = price.missing ?? [];
    const age = missing.includes('age');
    body = (
      <View style={{ gap: space.md }}>
        <View style={{ gap: space.xs }}>
          <Text variant="heading.section" testID="pay-price">
            {shown(price.amountMinor)}
          </Text>
          {price.option ? <Text variant="body.primary" testID="pay-option">{(w.dir === 'rtl' ? '\u200f' : '\u200e') + isolate(breakable(price.option))}</Text> : null}
          {price.usdMinor ? <Text variant="meta.footnote" tone="secondary" testID="pay-usd">{w.t('pay.rate', { usd: shown(price.usdMinor, 'USD') })}</Text> : price.dollarsOnly ? <Text variant="meta.footnote" tone="secondary" testID="pay-dollars">{w.t('pay.dollars')}</Text> : null}
          <Text variant="body.secondary" tone="secondary" testID="pay-for">
            {price.items ? w.tn('cart.things', price.items.filter((i) => !i.problem).length) : (price.period ?? price.renews) === 'monthly' ? w.t('pay.month') : (price.period ?? price.renews) === 'yearly' ? w.t('pay.year') : w.t('pay.once')}
          </Text>
          {price.startsAt ? <Text variant="body.secondary" testID="pay-starts">{w.t('pay.startsAt', { date: w.date(price.startsAt) })}</Text> : null}
          {price.founders ? (
            <Text variant="body.secondary" testID="pay-founders">{w.t('pay.founders')}</Text>
          ) : null}
          {price.creditMinor ? (
            <Text variant="body.secondary" tone="secondary" testID="pay-credit">
              {w.t('pay.credit', { full: shown(price.fullMinor ?? 0), credit: shown(price.creditMinor) })}
            </Text>
          ) : null}
          {price.extraDays ? <Text variant="body.secondary" tone="secondary" testID="pay-extra">{w.tn('pay.extraDays', price.extraDays)}</Text> : null}
        </View>
        {price.items ? (
          <View style={{ gap: space.md }} testID="pay-items">
            {price.items.map((i) => (
              <PayLine
                key={`${i.kind}:${i.id}`}
                title={i.title ?? w.t('cart.unnamed')}
                qty={i.qty}
                note={i.problem ? `${problemWords(w, i.problem)} ${w.t('cart.notCharged')}` : (i.option ?? undefined)}
                price={i.amountMinor === undefined ? undefined : shown(i.amountMinor)}
                testID={`pay-item-${i.kind}-${i.id}`}
              />
            ))}
          </View>
        ) : null}
        {price.open === false ? (
          <Banner tone="info" icon="pending" message={w.t('pay.closed', { country: place })} testID="pay-not-open" />
        ) : missing.length ? (
          <Banner
            tone="info"
            icon="lock"
            message={w.t(age ? 'pay.needAge' : missing.length === 2 ? 'pay.needBoth' : missing[0] === 'email' ? 'pay.needEmail' : 'pay.needPhone')}
            action={{
              label: w.t(age ? 'pay.needAgeButton' : 'pay.needButton'),
              onPress: () => {
                close();
                onMissing(missing[0]!);
              },
            }}
            testID="pay-missing"
          />
        ) : null}
        {price.small ? (
          <View style={{ gap: space.sm, alignItems: 'flex-start' }} testID="pay-small">
            <Text variant="body.secondary">{w.t(price.items ? 'cart.small' : 'pay.small', { minimum: price.smallestMinor === undefined ? shown(B.orders.smallestChargeCents, 'USD') : shown(price.smallestMinor) })}</Text>
            {!('items' in ask.what) && isCartKind(ask.what.kind) ? <AddToCart kind={ask.what.kind} id={ask.what.id} title={price.title} size="sm" /> : null}
          </View>
        ) : null}
        {!price.open || missing.length || price.small ? null : (
          <>
            {canRenew ? (
              <Check
                flush
                label={w.t('pay.renew')}
                hint={w.t(price.renews === 'yearly' ? 'pay.renewYear' : 'pay.renewMonth', { price: shown(price.eachMinor!), n: w.number(B.renewals.tellDaysBefore[price.renews!]) })}
                checked={renew}
                onChange={setRenew}
                testID="pay-renew"
              />
            ) : null}
            {price.canKeep && !renew && !ways.length ? <Check flush label={w.t('pay.keep')} hint={w.t('pay.keepHint')} checked={keep} onChange={setKeep} testID="pay-keep" /> : null}
            {ways.length > 1 ? (
              <Choice order={{ fixed: 'dates' }} flush label={w.t('paying.with')} value={way!.id} onChange={(v) => v && setChosen(v)} options={ways.map((x) => ({ value: x.id, label: wayWords(w, x) }))} testID="pay-ways" />
            ) : null}
          </>
        )}
        {price.test && price.amountMinor ? <Banner tone="warning" icon="pending" message={w.t('pay.test')} testID="pay-test" /> : null}
        {/* With nothing to pay there is no partner's page to speak of. */}
        {price.amountMinor ? <Text variant="meta.footnote" tone="secondary">{w.t('pay.partnerPage')}</Text> : null}
      </View>
    );
    foot =
      price.open === false || missing.length || price.small ? (
        <Button fullWidth variant="secondary" label={w.t('pay.close')} onPress={close} testID="pay-close" />
      ) : way && price.amountMinor ? (
        <View style={{ gap: space.sm }}>
          <Button fullWidth icon="lock" label={w.t('pay.withWay', { price: shown(price.amountMinor), way: wayWords(w, way) })} loading={busy && withWay} disabled={busy} needs={[needOnline(w, snap.connection)]} onPress={() => void pay(way.id)} testID="pay-way" />
          <Button fullWidth variant="ghost" label={w.t('pay.another')} loading={busy && !withWay} disabled={busy} needs={[needOnline(w, snap.connection)]} onPress={() => void pay()} testID="pay-go" />
        </View>
      ) : (
        <Button fullWidth icon="lock" label={price.amountMinor ? w.t('pay.button', { price: shown(price.amountMinor) }) : w.t('pay.buttonFree')} loading={busy} needs={[needOnline(w, snap.connection)]} onPress={() => void pay()} testID="pay-go" />
      );
  }
  return (
    <AppSheet open title={title} onClose={close} footer={foot ?? undefined} testID="checkout">
      <View style={{ gap: space.md }} accessibilityLiveRegion="polite">
        {body}
        {problem ? <Banner tone="warning" icon={snap.connection === 'offline' ? 'offline' : 'failed'} message={problem} {...(help ? { action: { label: w.t('pay.help'), onPress: () => { close(); onHelp(); } } } : {})} testID="pay-problem" /> : null}
      </View>
    </AppSheet>
  );
}

/** Why something can't be bought, in the reader's language; a seller's own reason comes in the server's words. */
export function problemWords(w: ReturnType<typeof useApp>['w'], p: NonNullable<PricedItem['problem']>): string {
  return p.why === 'refused' ? p.message : w.t(`cart.why.${p.why}`);
}

/** Why an order was given back or never charged. */
export function noteWords(w: ReturnType<typeof useApp>['w'], o: Pick<PayOrder, 'note' | 'why'>): string {
  return o.why ? w.t(`cart.why.${o.why}`) : (o.note ?? '');
}

/** One thing in a payment of several: its name, how it stands and its price, which moves under the name when room is short. */
function PayLine({ title, qty = 1, note, price, testID }: { title: string; qty?: number; note?: string; price?: string; testID: string }) {
  const { w } = useApp();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }} testID={testID}>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2, gap: space.xxs }}>
        <Text variant="body.primary">{qty > 1 ? w.t('cart.times', { title: isolate(title), n: w.number(qty) }) : title}</Text>
        {note ? <Text variant="meta.footnote" tone="secondary">{note}</Text> : null}
      </View>
      {price ? <Text variant="body.primary">{price}</Text> : null}
    </View>
  );
}

/** The built-in test partner's address: there is no page behind it. */
const testPage = (o: PayOrder) => o.test && (o.next ?? '').startsWith('https://pay.test/');
