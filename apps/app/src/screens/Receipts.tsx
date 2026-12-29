/**
 * Receipts (owner, 2026-12-23; registers/billing.v1.json cart.receipt): one for each payment, with every thing in it, who
 * sold it, its price, the tax in it and its own order number for a refund or an appeal. Only the buyer sees them.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { formatMoney } from '@yuhshi/registers';
import { billing } from '@yuhshi/registers/billing';
import { space } from '@yuhshi/tokens';
import { CopyLine, Banner, Button, Row, Skeleton, Text } from '@yuhshi/ui';
import { noteWords } from '../components/Checkout';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { useCopyOf } from '../components/CopySecret';
import { useApp } from '../context';
import type { PayOrder } from '../pay';
import { shareInvite } from '../invite';
import { isolate } from '../text-breaks';
import { asPrice } from '../price-words';
import { writeToSupport } from '../support';
import type { Navigate } from './Shell';

type Item = PayOrder & { option: string | null; taxMinor: number; seller: { username: string | null; displayName: string | null } | null };
export type Receipt = { id: string; at: string; currency: string; test: boolean; amountMinor: number; backMinor: number; items: Item[]; /** The secret address someone else may open, while it lasts. */ shared?: { link: string; until: string } | null };

/** The order's number in groups of four, so it can be read out, and breaks between groups at very large text. */
export const orderNumber = (id: string) => (id.replace(/^ord_/, '').match(/.{1,4}/g) ?? []).join(' ');

export function Receipts({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const copyOf = useCopyOf();
  const [list, setList] = useState<Receipt[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<Receipt | null>(null);
  const [busy, setBusy] = useState<'share' | 'stop' | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const show = (r: Receipt | null) => {
    setSaid(null);
    setOpen(r);
  };
  const put = (id: string, shared: Receipt['shared']) => {
    setList((l) => l?.map((r) => (r.id === id ? { ...r, shared: shared ?? null } : r)) ?? null);
    setOpen((r) => (r?.id === id ? { ...r, shared: shared ?? null } : r));
  };
  // Shown to someone else through a secret address that ends by itself (registers/billing.v1.json receipts.link).
  const share = async (r: Receipt) => {
    setBusy('share');
    setSaid(null);
    const made = await session.api.post<{ shared: NonNullable<Receipt['shared']> }>(`/v1/me/receipts/${r.id}/link`);
    setBusy(null);
    if (!made.ok) return setSaid(made.kind === 'offline' ? w.t('receipts.offline') : (made.message ?? w.t('common.somethingWrong')));
    put(r.id, made.data.shared);
    const how = await shareInvite(made.data.shared.link, w.t('receipts.shareWords'));
    if (how === 'copied') setSaid(w.t('pub.linkCopied'));
  };
  const stop = async (r: Receipt) => {
    setBusy('stop');
    const gone = await session.api.del(`/v1/me/receipts/${r.id}/link`);
    setBusy(null);
    if (!gone.ok) return setSaid(gone.kind === 'offline' ? w.t('receipts.offline') : (gone.message ?? w.t('common.somethingWrong')));
    put(r.id, null);
    setSaid(w.t('receipts.stopped'));
  };
  const load = useCallback(async () => {
    const r = await session.api.get<{ receipts: Receipt[] }>('/v1/me/receipts');
    if (r.ok) setList(r.data.receipts);
    setProblem(r.ok ? null : r.kind === 'offline' ? w.t('receipts.offline') : (r.message ?? w.t('common.somethingWrong')));
  }, [session, w]);
  useEffect(() => {
    void load();
  }, [load]);
  const money = (minor: number, currency: string) => (minor ? asPrice(formatMoney(minor, currency, w.lang as never)) : w.t('receipts.free'));
  const nameOf = (r: Receipt) => {
    const first = isolate(r.items[0]?.title ?? '');
    return r.items.length > 1 ? w.t('receipts.more', { title: first, n: w.number(r.items.length - 1) }) : first;
  };
  return (
    <Page testID="screen-profile.receipts">
      {!list ? (
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="receipts-problem" /> : <Skeleton shape="record" />}</Padded>
      ) : list.length ? (
        <Section>
          {list.map((r) => (
            <Row key={r.id} icon="pay-receipt" title={nameOf(r)} detail={[money(r.amountMinor, r.currency), w.date(r.at)].join(' · ')} onPress={() => show(r)} testID={`receipt-${r.id}`} />
          ))}
        </Section>
      ) : (
        <Padded>
          <Text variant="body.primary" tone="secondary" testID="receipts-empty">{w.t('receipts.empty')}</Text>
        </Padded>
      )}
      {open ? (
        <AppSheet open title={w.date(open.at)} onClose={() => show(null)} testID="receipt">
          <View style={{ gap: space.lg }}>
            {open.items.map((i) => {
              const by = i.seller?.displayName ?? (i.seller?.username ? `@${i.seller.username}` : null);
              const back = i.status === 'refunded' || i.status === 'refunding';
              return (
                <View key={i.orderId} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }} testID={`receipt-item-${i.orderId}`}>
                  <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2, gap: space.xxs }}>
                    <Text variant="body.primary">{(i.qty ?? 1) > 1 ? w.t('cart.times', { title: isolate(i.title ?? ''), n: w.number(i.qty!) }) : i.title}</Text>
                    {by ? <Text variant="body.secondary" tone="secondary">{w.t('cart.by', { name: isolate(by) })}</Text> : null}
                    {i.option ? <Text variant="body.secondary" tone="secondary">{i.option}</Text> : null}
                    {i.note ? <Text variant="body.secondary">{noteWords(w, i)}</Text> : null}
                    {i.status === 'released' ? <Text variant="body.secondary">{w.t('cart.notCharged')}</Text> : null}
                    {i.bankLooks ? <Text variant="body.secondary" testID={`receipt-bank-${i.orderId}`}>{w.t('receipts.bankLooks')}</Text> : null}
                    {back ? <Text variant="body.secondary">{w.t(i.status === 'refunded' ? 'pay.itemBack' : 'pay.itemGoingBack', { price: money(i.amountMinor, i.currency) })}</Text> : null}
                    {i.taxMinor ? <Text variant="meta.footnote" tone="secondary">{w.t('receipts.tax', { price: money(i.taxMinor, i.currency) })}</Text> : null}
                    {i.status === 'released' ? null : <CopyLine copy={copyOf(w.t('receipts.order', { id: orderNumber(i.orderId) }), orderNumber(i.orderId), `receipt-copy-${i.orderId}`)}><Text variant="meta.footnote" tone="secondary" selectable>{w.t('receipts.order', { id: isolate(orderNumber(i.orderId)) })}</Text></CopyLine>}
                  </View>
                  {i.status === 'released' ? null : <Text variant="body.primary">{money(i.amountMinor, i.currency)}</Text>}
                </View>
              );
            })}
            <View style={{ gap: space.xs }}>
              <Total label={w.t('receipts.paid')} value={money(open.amountMinor, open.currency)} testID="receipt-paid" />
              {open.backMinor ? <Total label={w.t('receipts.back')} value={money(open.backMinor, open.currency)} testID="receipt-back" /> : null}
            </View>
            <View style={{ gap: space.sm }}>
              <Button fullWidth icon="share" label={w.t('receipts.share')} loading={busy === 'share'} onPress={() => void share(open)} testID="receipt-share" />
              <Text variant="body.secondary" tone="secondary" testID="receipt-share-about">{w.t(open.shared ? 'receipts.sharedUntil' : 'receipts.shareAbout', open.shared ? { date: w.date(open.shared.until) } : { days: w.number(billing.receipts.link.days) })}</Text>
              {open.shared ? <Button fullWidth variant="secondary" label={w.t('receipts.stop')} loading={busy === 'stop'} onPress={() => void stop(open)} testID="receipt-stop" /> : null}
              {said ? <Text variant="body.secondary" accessibilityLiveRegion="polite" testID="receipt-said">{said}</Text> : null}
            </View>
            <Button fullWidth variant="secondary" icon="text" label={w.t('support.getHelp')} onPress={() => { setOpen(null); writeToSupport(nav, { service: 'yuhwallet', area: 'receipt', item: open.items.length === 1 ? open.items[0]!.orderId : null }); }} testID="receipt-help" />
            {open.test ? <Text variant="meta.footnote" tone="secondary" testID="receipt-test">{w.t('receipts.test')}</Text> : null}
          </View>
        </AppSheet>
      ) : null}
    </Page>
  );
}

function Total({ label, value, testID }: { label: string; value: string; testID: string }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }} testID={testID}>
      <Text variant="heading.card">{label}</Text>
      <Text variant="heading.card">{value}</Text>
    </View>
  );
}
