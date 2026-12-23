/**
 * The one checkout (registers/billing.v1.json; opened from anywhere with `buy` in ../pay.ts). A short sheet: what it is,
 * what it costs now and why, one button with the exact price, and then how the payment stands. Paying happens on the
 * payment partner's own page, so YuhShi never sees a card. Closing the sheet or the app never loses a payment: YuhShi's
 * server asks the partner by itself. Honest in every state: closed in this country, offline, waiting, refused, paid.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Linking, Platform as RNPlatform, View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import { formatMoney } from '@yuhshi/registers';
import { billing as B } from '@yuhshi/registers/billing';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Skeleton, Text } from '@yuhshi/ui';
import type { ApiResult } from '../api';
import { useApp } from '../context';
import { isolate } from '../text-breaks';
import { connectCart } from '../cart';
import { isFirstHost, onBuy, pricePath, type Ask, type BuyResult, type PayOrder, type Price } from '../pay';
import type { Navigate } from '../screens/Shell';
import { AppSheet } from './AppSheet';

/**
 * Mounted in the shell. A screen that sells something may mount it too: only the first one mounted draws. Coming back
 * from the partner's page (?order=…) opens the same payment again and says how it went.
 */
export function CheckoutHost({ nav }: { nav: Pick<Navigate, 'open'> }) {
  const { session, platform } = useApp();
  // YuhCart's door works wherever the checkout does.
  useEffect(() => connectCart(session, platform), [session, platform]);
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
  if (!ask) return null;
  return (
    <Checkout
      key={ask.orderId ?? `${ask.what.kind}:${ask.what.id}`}
      ask={ask}
      onClose={(r) => {
        ask.done(r);
        // `done` is called once: leaving the app afterwards must not answer again.
        askRef.current = null;
        setAsk(null);
      }}
      onSecurity={() => nav.open('settings.security')}
    />
  );
}

function Checkout({ ask, onClose, onSecurity }: { ask: Ask & { orderId?: string }; onClose: (r: BuyResult) => void; onSecurity: () => void }) {
  const { w, session, platform, country, snap } = useApp();
  const [price, setPrice] = useState<Price | null>(null);
  const [order, setOrder] = useState<PayOrder | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // One key for one purchase, so a second tap or a try after a lost connection can never charge twice.
  const key = useRef(newId('operation'));
  const says = useCallback((r: ApiResult<unknown>) => (r.ok ? null : r.kind === 'offline' ? w.t('pay.offline') : (r.message ?? w.t('common.somethingWrong'))), [w]);

  const loadPrice = useCallback(async () => {
    const r = await session.api.get<Price>(pricePath(ask.what));
    if (r.ok) setPrice(r.data);
    setProblem(says(r));
    return r.ok;
  }, [session, ask, says]);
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
  const waiting = order?.status === 'waiting' ? order.orderId : null;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void loadOrder(waiting), B.orders.askEverySeconds * 1000);
    return () => clearInterval(t);
  }, [waiting, loadOrder]);

  const usd = (minor: number, currency = 'USD') => isolate(formatMoney(minor, currency, w.lang as never));
  const openPage = (url: string) => {
    if (RNPlatform.OS === 'web') platform.location.open(url);
    else void Linking.openURL(url).catch(() => setProblem(w.t('pay.pageFailed')));
  };
  const pay = async () => {
    if (price?.amountMinor === undefined) return;
    setBusy(true);
    setProblem(null);
    const r = await session.api.post<PayOrder>('/v1/pay/orders', { ...ask.what, key: key.current, seenMinor: price.amountMinor });
    setBusy(false);
    if (r.ok) {
      setOrder(r.data);
      // The test partner has no page of its own: the sheet's own button finishes the payment.
      if (r.data.next && !testPage(r.data)) openPage(r.data.next);
      return;
    }
    if (r.field === 'price') {
      // Another price is another purchase: a new key, and the new price is shown before anything is paid.
      key.current = newId('operation');
      await loadPrice();
    }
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

  const title = order?.title ?? price?.title ?? w.t('pay.title');
  const close = () => onClose(order?.status === 'paid' ? 'paid' : order?.status === 'waiting' || order?.status === 'needs-attention' ? 'waiting' : 'closed');
  const place = country ? w.country(country) : w.t('gifts.yourCountry');

  let body = null;
  let foot = null;
  if (order) {
    const said = {
      waiting: { tone: 'info', icon: 'pending', message: w.t(order.asked === false ? 'pay.partnerQuiet' : testPage(order) ? 'pay.testWaiting' : 'pay.waiting') },
      paid: { tone: 'success', icon: 'check', message: order.amountMinor ? w.t('pay.done', { title: isolate(order.title), price: usd(order.amountMinor, order.currency) }) : w.t('pay.doneFree', { title: isolate(order.title) }) },
      failed: { tone: 'warning', icon: 'failed', message: w.t('pay.failed') },
      expired: { tone: 'warning', icon: 'failed', message: w.t('pay.expired') },
      'needs-attention': { tone: 'info', icon: 'pending', message: w.t('pay.attention') },
      refunded: { tone: 'info', icon: 'check', message: w.t('pay.refunded') },
    } as const;
    body = <Banner {...said[order.status]} testID={`pay-${order.status}`} />;
    const canRetry = (order.status === 'failed' || order.status === 'expired') && ask.what.id;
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
    body = (
      <View style={{ gap: space.md }}>
        <View style={{ gap: space.xs }}>
          <Text variant="heading.section" testID="pay-price">
            {usd(price.amountMinor)}
          </Text>
          <Text variant="body.secondary" tone="secondary" testID="pay-for">
            {price.period === 'monthly' ? w.t('pay.month') : price.period === 'yearly' ? w.t('pay.year') : w.t('pay.once')}
          </Text>
          {price.startsAt ? <Text variant="body.secondary" testID="pay-starts">{w.t('pay.startsAt', { date: w.date(price.startsAt) })}</Text> : null}
          {price.founders ? (
            <Text variant="body.secondary" testID="pay-founders">{w.t('pay.founders')}</Text>
          ) : null}
          {price.creditMinor ? (
            <Text variant="body.secondary" tone="secondary" testID="pay-credit">
              {w.t('pay.credit', { full: usd(price.fullMinor ?? 0), credit: usd(price.creditMinor) })}
            </Text>
          ) : null}
          {price.extraDays ? <Text variant="body.secondary" tone="secondary" testID="pay-extra">{w.tn('pay.extraDays', price.extraDays)}</Text> : null}
        </View>
        {price.open === false ? (
          <Banner tone="info" icon="pending" message={w.t('pay.closed', { country: place })} testID="pay-not-open" />
        ) : missing.length ? (
          <Banner
            tone="info"
            icon="lock"
            message={w.t(missing.length === 2 ? 'pay.needBoth' : missing[0] === 'email' ? 'pay.needEmail' : 'pay.needPhone')}
            action={{
              label: w.t('pay.needButton'),
              onPress: () => {
                close();
                onSecurity();
              },
            }}
            testID="pay-missing"
          />
        ) : null}
        {price.test && price.amountMinor ? <Banner tone="warning" icon="pending" message={w.t('pay.test')} testID="pay-test" /> : null}
        {/* With nothing to pay there is no partner's page to speak of. */}
        {price.amountMinor ? <Text variant="meta.footnote" tone="secondary">{w.t('pay.partnerPage')}</Text> : null}
      </View>
    );
    foot =
      price.open === false || missing.length ? (
        <Button fullWidth variant="secondary" label={w.t('pay.close')} onPress={close} testID="pay-close" />
      ) : (
        <Button fullWidth icon="lock" label={price.amountMinor ? w.t('pay.button', { price: usd(price.amountMinor) }) : w.t('pay.buttonFree')} loading={busy} disabled={snap.connection === 'offline'} onPress={() => void pay()} testID="pay-go" />
      );
  }
  return (
    <AppSheet open title={title} onClose={close} footer={foot ?? undefined} testID="checkout">
      <View style={{ gap: space.md }} accessibilityLiveRegion="polite">
        {body}
        {problem ? <Banner tone="warning" icon={snap.connection === 'offline' ? 'offline' : 'failed'} message={problem} testID="pay-problem" /> : null}
      </View>
    </AppSheet>
  );
}

/** The built-in test partner's address: there is no page behind it. */
const testPage = (o: PayOrder) => o.test && (o.next ?? '').startsWith('https://pay.test/');
