/**
 * Your library (L18): what you have from YuhMarket, free or bought, to download again whenever you like and use offline,
 * with what changed in new versions; what you saved; and your orders. An order's page shows its number and steps, Received,
 * and Report a problem while its review time runs; the seller's side answers there too.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey, Words } from '@yuhshi/i18n';
import { orders as O } from '@yuhshi/registers';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, Card, ChipTabs, Choice, EmptyState, Row, Skeleton, Text, TextField, useSpacing } from '@yuhshi/ui';
import { FileCheckLine } from '../components/MarketFileCheck';
import { Padded, Page, Section } from '../components/Chrome';
import { MarketCardView, MarketThumb } from '../components/ListingCard';
import { useMediaHeaders } from '../components/MarketItemSheet';
import { useApp } from '../context';
import { openExperience } from '../explore-bus';
import { openTutorLesson } from '../tutoring';
import { openCourse } from '../learn-bus';
import { openEvent } from './Events';
import { chosenOrder, isolate, money, openListing, openOrder, problemWords, sellerName, type LibraryItem, type MarketCard, type OrderView } from '../market';
import { saveFile } from '../save/save-file';
import { openApp } from '../store';
import { writeToSupport } from '../support';
import { breakable } from '../text-breaks';
import { openPlace } from '../campaign';
import { openWork } from '../work';
import { LicencesList } from './Licensing';
import type { Navigate } from './Shell';
import { needWords } from '../needs';

type Tab = 'items' | 'licences' | 'saved' | 'orders';
let keptTab: Tab = 'items';
const day = (w: Words, at: string) => w.date(at, { day: 'numeric', month: 'short', year: 'numeric' });
/** What an order's state means for the person looking at it. */
export function orderLine(w: Words, o: OrderView): string {
  if (o.step === 'in-dispute' && o.problem?.decision) return w.t(o.money === 'refund' ? 'market.order.refunding' : 'market.order.settled');
  if (o.step === 'in-dispute') return w.t('market.order.problemOpen');
  if (o.step === 'delivered' && o.reviewUntil) return w.t(o.role === 'seller' ? 'market.order.buyerUntil' : 'market.order.untilDay', { day: day(w, o.reviewUntil) });
  return w.t(o.step === 'paid-out' && o.sent ? 'market.order.sent' : (`market.step.${o.step}` as WordKey));
}

export function MarketLibrary({ nav }: { nav: Navigate }) {
  const { w, session, platform } = useApp();
  const headers = useMediaHeaders();
  const { compact } = useSpacing();
  const [tab, setTab] = useState<Tab>(keptTab);
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [saved, setSaved] = useState<MarketCard[] | null>(null);
  const [orders, setOrders] = useState<OrderView[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [box, setBox] = useState(0);
  keptTab = tab;
  const load = useCallback(async () => {
    setProblem(null);
    // The licences read themselves (Licensing.tsx).
    if (tab === 'licences') return;
    const r = tab === 'items' ? await session.api.get<{ items: LibraryItem[] }>('/v1/market/library') : tab === 'saved' ? await session.api.get<{ items: MarketCard[] }>('/v1/market/saved') : await session.api.get<{ orders: OrderView[] }>('/v1/market/orders');
    if (!r.ok) return setProblem(problemWords(w, r));
    if (tab === 'items') setItems((r.data as { items: LibraryItem[] }).items);
    else if (tab === 'saved') setSaved((r.data as { items: MarketCard[] }).items);
    else setOrders((r.data as { orders: OrderView[] }).orders);
  }, [tab, session, w]);
  useEffect(() => void load(), [load]);
  const download = async (it: LibraryItem, f: LibraryItem['files'][number]) => {
    const r = await saveFile({ url: `${platform.apiBase}/v1/market/library/${it.id}/files/${f.id}`, name: f.name, ...(headers ? { headers } : {}) });
    setNote(w.t(r === 'failed' ? 'market.downloadFailed' : 'market.downloading', { name: isolate(f.name) }));
  };
  const columns = compact ? 1 : box >= parts.market.fourFrom ? 4 : box >= parts.market.threeFrom ? 3 : 2;
  const empty = (icon: 'download' | 'rail-save' | 'wallet', key: string) => <EmptyState kind="first-use" icon={icon} title={w.t(`market.${key}.none` as WordKey)} body={w.t(`market.${key}.noneBody` as WordKey)} action={{ label: w.t('market.browse'), onPress: () => nav.open('discover.market') }} testID={`market-${key}-none`} />;
  const now = tab === 'items' ? items : tab === 'saved' ? saved : orders;
  return (
    <Page testID="screen-discover.market-library">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
          <ChipTabs label={w.t('market.library')} value={tab} onChange={(t) => setTab(t ?? 'items')} tabs={[{ value: 'items', label: w.t('market.library.tab') }, { value: 'licences', label: w.t('market.lic.tab') }, { value: 'saved', label: w.t('market.savedTab') }, { value: 'orders', label: w.t('market.ordersTab') }]} testID="market-library-tab" />
          {note ? <Banner tone="success" icon="download" message={note} testID="market-library-note" /> : null}
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="market-library-problem" /> : null}
          {!now && !problem && tab !== 'licences' ? <Skeleton shape="list" rows={3} /> : null}
        </View>
      </Padded>
      {tab === 'items' && items ? (
        items.length ? (
          <Padded>
            {items.map((it) => (
              <Card key={it.id} testID={`market-mine-${it.id}`}>
                <View style={{ gap: space.md }}>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'center' }}>
                    <View style={{ width: parts.market.thumbSmall }}><MarketThumb card={it} height={parts.market.thumbSmall} words={false} /></View>
                    <View style={{ flexShrink: 1, flexGrow: 1, flexBasis: 140, gap: space.xxs }}>
                      <Text variant="heading.card" {...({ dir: 'auto' } as object)}>{isolate(it.title)}</Text>
                      <Text variant="meta.footnote" tone="secondary">{`${breakable(sellerName(w, it.seller))} · ${w.t(`market.way.${it.way}` as WordKey)}`}</Text>
                      {it.until ? <Text variant="meta.footnote" tone="secondary">{w.t('market.runsUntil', { day: day(w, it.until) })}</Text> : null}
                    </View>
                  </View>
                  {it.whatsNew ? <Text variant="body.secondary" testID={`market-new-${it.id}`}>{w.t('market.newVersion', { note: isolate(it.whatsNew.note) })}</Text> : null}
                  {it.files.map((f) => (
                    <View key={f.id} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
                      <View style={{ flexShrink: 1, flexGrow: 1, flexBasis: 140 }}>
                        <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{isolate(f.name)}</Text>
                        <Text variant="meta.footnote" tone="secondary">{w.size(f.bytes)}</Text>
                        <FileCheckLine check={f.check} who="have" id={f.id} />
                      </View>
                      {f.check === 'harmful' ? null : <Button size="sm" variant="secondary" icon="download" label={w.t('market.download')} accessibilityLabel={w.t('market.downloadName', { name: f.name })} onPress={() => void download(it, f)} testID={`market-file-${f.id}`} />}
                    </View>
                  ))}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    <Button size="sm" variant="secondary" label={w.t('market.seeItem')} onPress={() => openListing(nav, it.id)} testID={`market-see-${it.id}`} />
                    {it.orderId ? <Button size="sm" variant="secondary" label={w.t('market.seeOrder')} onPress={() => openOrder(nav, it.orderId!)} testID={`market-order-of-${it.id}`} /> : null}
                  </View>
                </View>
              </Card>
            ))}
          </Padded>
        ) : empty('download', 'library')
      ) : null}
      {tab === 'licences' ? <LicencesList nav={nav} /> : null}
      {tab === 'saved' && saved ? (
        saved.length ? (
          <Padded>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: parts.market.gap }}>
              {saved.map((c) => <MarketCardView key={c.id} card={c} width={box ? Math.floor((box - parts.market.gap * (columns - 1)) / columns) : undefined} onPress={() => openListing(nav, c.id)} />)}
            </View>
          </Padded>
        ) : empty('rail-save', 'saved')
      ) : null}
      {tab === 'orders' && orders ? (
        orders.length ? (
          <Section>
            {orders.map((o) => <Row key={o.id} icon="market" title={isolate(o.title)} detail={`${o.number} · ${orderLine(w, o)}`} onPress={() => openOrder(nav, o.id)} testID={`market-order-${o.id}`} />)}
          </Section>
        ) : empty('wallet', 'orders')
      ) : null}
    </Page>
  );
}

const STEPS = ['placed', 'paid', 'accepted', 'in-progress', 'delivered', 'in-dispute', 'received', 'paid-out', 'refunded', 'cancelled', 'late'];
export function MarketOrder({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const id = chosenOrder();
  const [o, setOrder] = useState<OrderView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [kind, setKind] = useState<string | null>(null);
  const [words, setWords] = useState('');
  const [asking, setAsking] = useState<'problem' | 'appeal' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!id) return setError(w.t('market.order.gone'));
    const r = await session.api.get<{ order: OrderView }>(`/v1/market/orders/${id}`);
    if (r.ok) {
      setOrder(r.data.order);
      setError(null);
    } else setError(problemWords(w, r));
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  const act = async (what: string, body: Record<string, unknown>, said: WordKey) => {
    setBusy(what);
    const r = await session.api.post(`/v1/market/orders/${id}/${what}`, body);
    setBusy(null);
    setNote(r.ok ? w.t(said) : problemWords(w, r));
    if (r.ok) {
      setAsking(null);
      setWords('');
      await load();
    }
  };
  if (!o)
    return (
      <Page testID="screen-discover.market-order">
        <Padded>{error ? <Banner tone="info" icon="offline" message={error} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="market-order-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const p = o.problem;
  const buyer = o.role === 'buyer';
  const open = o.step === 'in-dispute' && !p?.decision;
  const steps = [...o.steps].sort((a, b) => STEPS.indexOf(a.step) - STEPS.indexOf(b.step));
  const field = (label: WordKey, send: () => void, sendLabel: WordKey, testID: string) => (
    <>
      <TextField label={w.t(label)} value={words} onChangeText={setWords} multiline maxLength={O.problems.noteMax} counter testID={`${testID}-words`} />
      <Button fullWidth label={w.t(sendLabel)} needs={[needWords(w, words, { label: w.t(label), field: `${testID}-words` }, 5)]} loading={busy !== null} onPress={send} testID={`${testID}-send`} />
    </>
  );
  return (
    <Page testID="screen-discover.market-order">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <Text variant="heading.section" {...({ dir: 'auto' } as object)}>{isolate(o.title)}</Text>
          <Text variant="body.secondary" tone="secondary" testID="market-order-number">{w.t('market.order.number', { number: isolate(o.number) })}</Text>
          <Text variant="body.primary" testID="market-order-line">{orderLine(w, o)}</Text>
          {note ? <Banner tone="info" icon="market" message={note} testID="market-order-note" /> : null}
        </View>
      </Padded>
      <Section title={w.t('market.order.steps')}>
        {steps.map((s) => <Row key={s.step} icon={s.step === 'in-dispute' ? 'report' : 'check'} title={w.t(s.step === 'paid-out' && o.sent ? 'market.order.sent' : (`market.step.${s.step}` as WordKey))} detail={w.when(s.at)} testID={`market-step-${s.step}`} />)}
      </Section>
      <Section title={w.t('market.order.about')}>
        <Row icon="wallet" title={o.charged ? money(w, o.charged.minor, o.charged.currency) : money(w, o.amount, o.currency)} detail={w.t(`market.way.${o.way}` as WordKey)} />
        {o.sellerGets !== undefined ? <Row icon="wallet" title={money(w, o.sellerGets, o.currency)} detail={w.t('market.order.youGet')} testID="market-order-gets" /> : null}
        {o.terms ? <Row icon="lock" title={w.t(`market.way.${o.way}` as WordKey)} detail={w.t(`market.wayHint.${o.way}` as WordKey)} testID="market-order-terms" /> : null}
        <Row icon="safety" title={w.t('market.order.held')} detail={w.t('market.order.heldHint')} />
      </Section>
      {p ? (
        <Section title={w.t('market.order.problemTitle')}>
          <Row icon="report" title={w.t(`market.problem.${p.kind}` as WordKey)} detail={isolate(p.note)} testID="market-problem" />
          {p.answer ? <Row icon="reply" title={w.t(buyer ? 'market.order.sellerSaid' : 'market.order.youSaid')} detail={isolate(p.answer)} testID="market-problem-answer" /> : p.fixBy && !p.decision ? <Row icon="timer" title={w.t(buyer ? 'market.order.sellerHas' : 'market.order.youHave', { day: day(w, p.fixBy) })} testID="market-problem-by" /> : null}
          {p.decision ? <Row icon="check" title={w.t(p.decision === 'buyer' ? 'market.order.forBuyer' : 'market.order.forSeller')} detail={p.decisionNote ? isolate(p.decisionNote) : undefined} testID="market-problem-decision" /> : null}
        </Section>
      ) : null}
      <Padded>
        <View style={{ gap: space.md }}>
          {asking === 'problem' ? (
            <>
              <Text variant="heading.card" accessibilityRole="header">{w.t('market.order.whatHappened')}</Text>
              <Choice order={{ fixed: 'steps' }} layout="list" label={w.t('market.order.whatHappened')} value={kind} onChange={setKind} options={(o.kind === 'session' || o.kind === 'ticket' ? ['did-not-happen', 'not-as-described'] : ['does-not-open', 'not-as-described', 'not-delivered']).map((k) => ({ value: k, label: w.t(`market.problem.${k}` as WordKey) }))} testID="market-problem-kind" flush />
              {field('market.order.tellSeller', () => (kind ? void act('problem', { kind, note: words }, 'market.order.problemSent') : setNote(w.t('market.order.chooseKind'))), 'market.order.sendProblem', 'market-problem')}
              <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setAsking(null)} testID="market-problem-cancel" />
            </>
          ) : asking === 'appeal' ? (
            <>
              {field('market.order.lookAgain', () => void act('appeal', { note: words }, 'market.order.appealSent'), 'market.order.sendAppeal', 'market-appeal')}
              <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setAsking(null)} testID="market-appeal-cancel" />
            </>
          ) : (
            <>
              {buyer && (o.step === 'delivered' || open) ? <Button fullWidth icon="check" label={w.t('market.order.received')} accessibilityHint={w.t('market.order.receivedHint')} loading={busy === 'received'} onPress={() => void act('received', {}, 'market.order.thanks')} testID="market-received" /> : null}
              {buyer && o.step === 'delivered' && o.reviewUntil ? <Button fullWidth variant="secondary" icon="report" label={w.t('market.order.report')} onPress={() => setAsking('problem')} testID="market-report-problem" /> : null}
              {!buyer && open ? (
                <>
                  {field('market.order.yourAnswer', () => void act('answer', { note: words }, 'market.order.answered'), 'market.order.sendAnswer', 'market-answer')}
                  <Button fullWidth variant="secondary" icon="undo" label={w.t('market.order.refundAll')} loading={busy === 'answer'} onPress={() => void act('answer', { refund: true, note: words }, 'market.order.refundSaid')} testID="market-refund" />
                </>
              ) : null}
              {p?.canAppeal ? <Button fullWidth variant="secondary" label={w.t('market.order.appeal')} onPress={() => setAsking('appeal')} testID="market-appeal" /> : null}
              <Button fullWidth variant="secondary" icon="text" label={w.t('support.getHelp')} onPress={() => writeToSupport(nav, { service: 'yuhmarket', area: 'order', item: o.id })} testID="market-order-help" />
              {o.way === 'campaign' ? <Button fullWidth variant="secondary" icon="mission" label={w.t('camp.seeCampaign')} onPress={() => openPlace(nav, o.listingId)} testID="market-order-campaign" /> : o.kind === 'service' ? <Button fullWidth variant="secondary" icon="services" label={w.t('work.seeWork')} onPress={() => openWork(nav, o.listingId)} testID="market-order-work" /> : o.kind === 'app' ? <Button fullWidth variant="secondary" label={w.t('store.seePage')} onPress={() => openApp(nav, o.listingId)} testID="market-order-app" /> : o.way === 'course' ? <Button fullWidth variant="secondary" icon="learn" label={w.t('learn.course')} onPress={() => openCourse(nav, o.listingId)} testID="market-order-course" /> : o.way === 'lesson' ? <Button fullWidth variant="secondary" icon="learn" label={w.t('tutor.lessonTitle')} onPress={() => openTutorLesson(nav, o.listingId)} testID="market-order-lesson" /> : o.way === 'place' ? <Button fullWidth variant="secondary" icon="events" label={w.t('explore.page')} onPress={() => openExperience(nav, o.listingId)} testID="market-order-experience" /> : o.way === 'ticket' ? <Button fullWidth variant="secondary" icon="events" label={w.t('tickets.event')} onPress={() => openEvent(nav, o.listingId)} testID="market-order-event" /> : buyer ? <Button fullWidth variant="secondary" icon="download" label={w.t('market.openLibrary')} onPress={() => { keptTab = 'items'; nav.open('discover.market-library'); }} testID="market-order-library" /> : null}
            </>
          )}
        </View>
      </Padded>
    </Page>
  );
}
