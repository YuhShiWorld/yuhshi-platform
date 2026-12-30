/**
 * The money side of a YuhEvent's page (registers/events.v1.json tickets, extras): the ticket for someone who goes, the
 * host's part and YuhAddon Event Extras for the host, and the recording. Prices show in the reader's own money, as the
 * checkout says them; the host sees the price they set, in US dollars.
 */
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { creatorShares, planNames, planPrices } from '@yuhshi/contracts';
import { formatMoney } from '@yuhshi/registers';
import { events as E, ticketBackUntil } from '@yuhshi/registers/events';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Row, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { useLocalPrice } from '../local-price';
import { asPrice } from '../price-words';
import { openOrder } from '../market';
import { buy } from '../pay';
import type { Navigate } from '../screens/Shell';
import { AppSheet } from './AppSheet';
import { Section } from './Chrome';
import { useDollars } from './LessonCard';

export type TicketFacts = {
  id: string; title: string; startsAt: string; youAreHost: boolean; youAreGoing: boolean; full: boolean; live: boolean; cancelled: boolean; ended: boolean; removed: boolean;
  priceCents?: number | null;
  ticket?: { orderId: string; backUntil: string | null; moneyBack: boolean } | null;
  sales?: { tickets: number; yoursMinor: number } | null;
  record?: boolean;
  extras?: boolean | null;
  recording?: { status: 'recording' | 'checking' | 'ready' | 'removed' | 'failed'; seconds: number | null; until?: string | null; shared?: boolean; sound?: { from: number; to: number }[] } | null;
};
type Said = { ok: boolean; kind?: string; message?: string | null };
const ROW = { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm } as const;
type Say = (words: string | null) => void;
const problemOf = (w: ReturnType<typeof useApp>['w'], r: Said) => (r.kind === 'offline' ? w.t('events.offline') : (r.message ?? w.t('common.somethingWrong')));

/** Buying a ticket, having one, and giving it up. `when`: how this page writes a time. */
export function TicketPart({ ev, nav, when, onChanged, onSay }: { ev: TicketFacts; nav: Navigate; when: (iso: string) => string; onChanged: () => void; onSay: Say }) {
  const { w, session } = useApp();
  const price = useLocalPrice();
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const t = ev.ticket ?? null;
  const over = ev.cancelled || ev.ended;
  const inTime = Boolean(t?.backUntil) && new Date(t!.backUntil!) > new Date();
  const pay = async () => {
    setBusy('buy');
    onSay(null);
    const how = await buy({ kind: 'ticket', id: ev.id });
    setBusy(null);
    if (how !== 'closed') onSay(w.t(how === 'paid' ? 'tickets.bought' : 'learn.payWaiting'));
    onChanged();
  };
  const place = async (on: boolean) => {
    setBusy('place');
    const r = await session.api.post(`/v1/events/${ev.id}/going`, on ? { on } : { on, ...(inTime ? {} : { noMoney: true }) });
    setBusy(null);
    setAsking(false);
    onSay(r.ok ? (on ? w.t('tickets.bought') : w.t(inTime ? 'tickets.gaveUp' : 'tickets.gaveUpLate')) : problemOf(w, r));
    onChanged();
  };
  const order = t ? <Button size="sm" variant="secondary" icon="wallet" label={w.t('learn.yourOrder')} accessibilityHint={w.t('learn.orderHint')} onPress={() => openOrder(nav, t.orderId)} testID="ticket-order" /> : null;
  if (t?.moneyBack) return <View style={{ gap: space.sm }}><Banner tone="info" icon="wallet" message={w.t('tickets.moneyBack')} testID="ticket-money-back" />{order ? <View style={ROW}>{order}</View> : null}</View>;
  if (over || ev.removed) return order ? <View style={ROW}>{order}</View> : null;
  if (!t) {
    if (ev.full) return null;
    const late = ticketBackUntil(new Date(ev.startsAt)) <= new Date();
    return (
      <View style={{ gap: space.sm }}>
        <Button fullWidth icon="events" label={w.t('tickets.buy', { price: price(ev.priceCents!) })} loading={busy === 'buy'} onPress={() => void pay()} testID="ticket-buy" />
        <Text variant="meta.footnote" tone="secondary" testID="ticket-rules">{w.t(late ? 'tickets.guestLate' : 'tickets.guest', { hours: w.number(E.tickets.moneyBackHoursBefore) })}</Text>
      </View>
    );
  }
  return (
    <View style={{ gap: space.sm }}>
      {ev.youAreGoing ? (
        <>
          <Text variant="heading.card" testID="ticket-have">{w.t('tickets.have')}</Text>
          {ev.live ? null : (
              <Text variant="body.secondary" tone="secondary" testID="ticket-money">{inTime ? w.t('tickets.backUntil', { when: when(t.backUntil!) }) : w.t('tickets.backOver')}</Text>
          )}
        </>
      ) : ev.full ? null : <Button fullWidth icon="events" label={w.t('tickets.again')} loading={busy === 'place'} onPress={() => void place(true)} testID="ticket-again" />}
      <View style={ROW}>
        {ev.youAreGoing && !ev.live ? <Button size="sm" variant="secondary" icon="close" label={w.t('tickets.giveUp')} onPress={() => setAsking(true)} testID="ticket-give-up" /> : null}
        {order}
      </View>
      <AppSheet open={asking} title={w.t('tickets.giveUp')} onClose={() => setAsking(false)} testID="ticket-give-up-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t(inTime ? 'tickets.giveUpBack' : 'tickets.giveUpLate')}</Text>
          <Button fullWidth variant="destructive" icon="close" label={w.t(inTime ? 'tickets.giveUp' : 'tickets.giveUpAnyway')} loading={busy === 'place'} onPress={() => void place(false)} testID="ticket-give-up-yes" />
        </View>
      </AppSheet>
    </View>
  );
}

/** For the host: what a ticket costs and brings in, and YuhAddon Event Extras with Record this event. */
export function HostPart({ ev, onChanged, onSay }: { ev: TicketFacts; onChanged: () => void; onSay: Say }) {
  const { w, session } = useApp();
  const dollars = useDollars();
  const price = useLocalPrice();
  const [cost, setCost] = useState<string | null>(null);
  const over = ev.cancelled || ev.ended;
  const count = w.number(E.capacity.withEventExtras);
  const offered = !over && ev.extras === false;
  // The host's own price where they live, worked out by the server like every price.
  useEffect(() => {
    if (!offered) return;
    let on = true;
    void session.api.get<{ amountMinor?: number; currency?: string }>(`/v1/pay/price?kind=event-extras&id=${ev.id}`).then((r) => {
      if (on && r.ok && r.data.amountMinor !== undefined && r.data.currency) setCost(asPrice(formatMoney(r.data.amountMinor, r.data.currency, w.lang as never)));
    });
    return () => {
      on = false;
    };
  }, [offered, ev.id, session, w]);
  const add = async () => {
    onSay(null);
    const how = await buy({ kind: 'event-extras', id: ev.id });
    if (how !== 'closed') onSay(how === 'paid' ? w.t('extras.added', { count }) : w.t('learn.payWaiting'));
    onChanged();
  };
  const record = async (on: boolean) => {
    const r = await session.api.put(`/v1/events/${ev.id}`, { record: on });
    onSay(r.ok ? null : problemOf(w, r));
    onChanged();
  };
  return (
    <>
      {ev.priceCents ? (
        <Section>
          <Row icon="wallet" title={w.t('tickets.card', { price: dollars(ev.priceCents) })} detail={over ? undefined : w.t('tickets.host', { share: w.number(creatorShares.eventTickets, { style: 'percent' }) })} testID="ticket-host" />
          {ev.sales?.tickets ? <Row icon="profile" title={dollars(ev.sales.yoursMinor)} detail={w.t('tickets.sales')} testID="ticket-sales" /> : null}
        </Section>
      ) : null}
      {over ? null : ev.extras ? (
        <Section title={planNames.addon.eventExtras} hint={w.t('extras.has', { count })}>
          {ev.live ? null : <Check label={w.t('extras.record')} hint={w.t('extras.recordHint')} checked={Boolean(ev.record)} onChange={(v) => void record(v)} testID="event-record" />}
        </Section>
      ) : offered ? (
        <Section>
          <Row icon="add" title={planNames.addon.eventExtras} detail={`${w.t('extras.row', { count, price: cost ?? price(planPrices.addon.eventExtras) })} ${w.t('extras.back')}`} onPress={() => void add()} testID="event-extras" />
        </Section>
      ) : null}
    </>
  );
}

/** The recording: the host's own with what they can do with it, or one the host shared. */
export function RecordingPart({ ev, onChanged, onSay }: { ev: TicketFacts; onChanged: () => void; onSay: Say }) {
  const { w, session } = useApp();
  const [watching, setWatching] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const r = ev.recording;
  const being = r?.status === 'recording' || r?.status === 'checking';
  // Checking finishes on its own: looked at again every few seconds while the page is open.
  useEffect(() => {
    if (!being) return;
    const t = setTimeout(onChanged, 10_000);
    return () => clearTimeout(t);
  });
  if (!r || (r.status === 'recording' && !ev.ended && !ev.cancelled)) return null;
  const change = async (body: { shared?: boolean; keep?: boolean } | null) => {
    setBusy(true);
    const x = body ? await session.api.put(`/v1/events/${ev.id}/recording`, body) : await session.api.del(`/v1/events/${ev.id}/recording`);
    setBusy(false);
    setAsking(false);
    onSay(x.ok ? null : problemOf(w, x));
    onChanged();
  };
  if (r.status !== 'ready')
    return (
      <Section title={w.t('recordings.one')}>
        <Text variant="body.secondary" tone="secondary" testID={`recording-${r.status}`}>{w.t(r.status === 'failed' ? 'recordings.failed' : r.status === 'removed' ? 'recordings.removed' : 'recordings.checking')}</Text>
      </Section>
    );
  const length = r.seconds ? (r.seconds < 60 ? w.t('video.length', { seconds: r.seconds }) : w.tn('replays.minutes', Math.round(r.seconds / 60))) : null;
  return (
    <>
      <Section title={w.t('recordings.one')}>
        <Row icon="play" title={w.t('recordings.watch')} detail={[length, ev.youAreHost ? (r.until ? w.t('recordings.until', { date: w.date(r.until) }) : w.t('recordings.kept')) : null].filter(Boolean).join(' · ')} onPress={() => setWatching(true)} testID="recording-watch" />
        {ev.youAreHost ? (
          <>
            {r.sound?.length ? <Text variant="body.secondary" tone="secondary" testID="recording-sound">{w.t('recordings.sound')}</Text> : <Check label={w.t('recordings.share')} hint={w.t('recordings.shareHint')} checked={Boolean(r.shared)} onChange={(shared) => void change({ shared })} testID="recording-share" />}
            {r.until ? <Row icon="check" title={w.t('recordings.keep')} onPress={() => void change({ keep: true })} action testID="recording-keep" /> : null}
            <Row icon="delete" title={w.t('recordings.delete')} onPress={() => setAsking(true)} danger testID="recording-delete" />
          </>
        ) : null}
      </Section>
      <AppSheet open={watching} title={ev.title} onClose={() => setWatching(false)} testID="recording-sheet">
        <RecordingPlayer id={ev.id} label={ev.title} />
      </AppSheet>
      <AppSheet open={asking} title={w.t('recordings.delete')} onClose={() => setAsking(false)} testID="recording-delete-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('recordings.deleteSure')}</Text>
          <Button fullWidth variant="destructive" icon="delete" label={w.t('recordings.delete')} loading={busy} onPress={() => void change(null)} testID="recording-delete-yes" />
        </View>
      </AppSheet>
    </>
  );
}

/** Plays it with sound (rule 22), signed in on every device: the cookie on the web, the token in the apps. */
function RecordingPlayer({ id, label }: { id: string; label: string }) {
  const { platform, prefs } = useApp();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  const source = useMemo(() => ({ uri: `${platform.apiBase}/v1/events/${id}/recording`, ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) }), [platform, id, token]);
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    // With sound, unless the person chose to start videos muted (rule "autoplay-sound").
    p.muted = prefs.videoMuted === true;
    p.play();
  });
  return <VideoView playsInline player={player} nativeControls contentFit="contain" accessibilityLabel={label} style={{ width: '100%', aspectRatio: 16 / 9 }} testID="recording-player" />;
}
