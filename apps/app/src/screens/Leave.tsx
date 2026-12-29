/**
 * Delete my account and Download my data (registers/leave.v1.json; owner approved, 2026-12-23; build session M1):
 * plainly what goes, what stays and for how long, a copy first for those who want one, and thirty days to change one's mind.
 */
import { needTick } from '../needs';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { formatMoney } from '@yuhshi/registers';
import { leave as L } from '@yuhshi/registers/leave';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Row, Skeleton, Text } from '@yuhshi/ui';
import { withConfirm } from '../components/Confirm';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { asPrice } from '../price-words';
import { saveFile } from '../save/save-file';
import type { Navigate } from './Shell';

interface Part { name: string; bytes: number; kind: 'data' | 'video' }
interface State { first: Array<'orders' | 'explore' | 'live' | 'payout' | 'staff'>; lose?: { usdMinor: number; gifts: number; refundable: number }; download: { id: string; status: 'making' | 'ready'; until: string | null; again: boolean; parts: Part[] } | null }

/** What both screens read, again every few seconds while a copy is being made. */
function useLeaving() {
  const { session, snap } = useApp();
  const [state, setState] = useState<State | null>(null);
  const [failed, setFailed] = useState(false);
  const offline = snap.connection === 'offline';
  const load = useCallback(async () => {
    setFailed(false);
    const r = await session.api.get<State>('/v1/me/leaving');
    if (r.ok) setState(r.data);
    else if (r.kind === 'signed-out') void session.ended();
    else setFailed(true);
  }, [session]);
  useEffect(() => {
    if (!offline) void load();
  }, [load, offline]);
  const making = state?.download?.status === 'making';
  useEffect(() => {
    if (!making || offline) return;
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [making, offline, load]);
  return { state, failed, offline, load };
}

function Unreachable({ offline, retry }: { offline: boolean; retry: () => void }) {
  const { w } = useApp();
  return <Padded><Banner icon="offline" tone="warning" message={w.t(offline ? 'leave.offline' : 'common.unreachable')} {...(offline ? {} : { action: { label: w.t('common.tryAgain'), onPress: retry } })} testID="leave-offline" /></Padded>;
}

/** Short points inside a card, with the space of a row above and below. */
function Lines({ lines }: { lines: string[] }) {
  return (
    <Padded>
      <View style={{ gap: space.sm, paddingVertical: parts.row.paddingBlock }}>
        {lines.map((l) => (
          <View key={l} style={{ flexDirection: 'row', gap: space.sm }}>
            <Text variant="body.primary" tone="secondary" accessible={false} aria-hidden>•</Text>
            <View style={{ flex: 1 }}><Text variant="body.primary">{l}</Text></View>
          </View>
        ))}
      </View>
    </Padded>
  );
}

export function Leave({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { state, failed, offline, load } = useLeaving();
  const [reason, setReason] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const days = L.waitDays;
  const lose = state?.lose;
  const reasons = L.reasons.ids.map((value) => ({ value, label: w.t(`leave.why.${value}` as WordKey) }));
  const go = async () => {
    setBusy(true);
    setProblem(null);
    const r = await withConfirm(() => session.api.post('/v1/me/leaving', { lang: w.lang, ...(reason ? { reason } : {}) }));
    setBusy(false);
    if (r.ok) return void session.ended();
    if (r.kind === 'signed-out') return void session.ended();
    setProblem(r.kind === 'offline' ? w.t('common.unreachable') : (r.message ?? w.t('common.somethingWrong')));
    void load();
  };
  return (
    <Page testID="leave">
      <Padded>
        <Text variant="body.primary">{w.t('leave.intro', { days })}</Text>
        <Text variant="body.primary" tone="secondary">{w.t('leave.back', { days })}</Text>
      </Padded>
      {state?.first.length ? (
        <Section title={w.t('leave.first')}>
          <Lines lines={state.first.map((f) => w.t(`leave.first.${f}` as WordKey))} />
        </Section>
      ) : null}
      {lose && (lose.usdMinor || lose.gifts) ? (
        <Section title={w.t('leave.lose')}>
          {lose.usdMinor ? <Row icon="wallet" title={w.t('leave.lose.money', { price: asPrice(formatMoney(lose.usdMinor, 'USD', w.lang as never)) })} detail={w.t('leave.lose.moneyHint')} onPress={() => nav.open('profile.getting-paid')} testID="leave-lose-money" /> : null}
          {lose.gifts ? <Row icon="rail-gift" title={w.t('leave.lose.gifts', { count: w.number(lose.gifts) })} detail={lose.refundable ? w.t('leave.lose.giftsBack', { count: w.number(lose.refundable) }) : w.t('leave.lose.giftsSend')} onPress={() => nav.open('profile.gifts')} testID="leave-lose-gifts" /> : null}
        </Section>
      ) : null}
      <Section title={w.t('leave.goes')}><Lines lines={[w.t('leave.goes.1'), w.t('leave.goes.2'), w.t('leave.goes.3')]} /></Section>
      <Section title={w.t('leave.stays')}>
        <Lines lines={[w.t('leave.stays.1'), w.t('leave.stays.2'), w.t('leave.stays.3', { years: L.keeps.moneyYears }), w.t('leave.stays.4', { years: L.keeps.safetyYears })]} />
      </Section>
      <Section>
        <Row icon="download" title={w.t('leave.dataFirst')} detail={w.t('leave.download.title')} onPress={() => nav.open('settings.my-data')} testID="leave-data" />
      </Section>
      {offline || failed ? <Unreachable offline={offline} retry={() => void load()} /> : !state ? <Padded><Skeleton shape="form" rows={2} /></Padded> : state.first.length ? null : (
        <>
          <Section flat title={w.t('leave.beforeGo')} hint={w.t('leave.whyHint')}>
            <Padded><Choice flush label={w.t('leave.why')} options={reasons} value={reason} onChange={setReason} testID="leave-why" /></Padded>
          </Section>
          <Section>
            <Check label={w.t('leave.sure', { days })} hint={w.t('leave.cancelled')} checked={sure} onChange={setSure} testID="leave-sure" />
          </Section>
          <Padded>
            {problem ? <Banner icon="text" tone="warning" message={problem} testID="leave-problem" /> : null}
            <Button variant="destructive" label={w.t('leave.go')} onPress={() => void go()} needs={[needTick(w, sure, { label: w.t('leave.sure', { days }), field: 'leave-sure' })]} loading={busy} testID="leave-go" />
          </Padded>
        </>
      )}
    </Page>
  );
}

export function MyData() {
  const { w, session, platform } = useApp();
  const { state, failed, offline, load } = useLeaving();
  const [busy, setBusy] = useState<number | 'ask' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const d = state?.download ?? null;
  const said = (r: { kind?: string; message?: string | null }) => (r.kind === 'offline' ? w.t('common.unreachable') : (r.message ?? w.t('common.somethingWrong')));
  const ask = async () => {
    setBusy('ask');
    setProblem(null);
    const r = await withConfirm(() => session.api.post('/v1/me/data', { lang: w.lang }));
    setBusy(null);
    if (!r.ok) setProblem(said(r));
    await load();
  };
  const save = async (n: number) => {
    setBusy(n);
    setProblem(null);
    const r = await withConfirm(() => session.api.post<{ path: string }>(`/v1/me/data/${d!.id}/link`, { part: n }));
    setBusy(null);
    if (!r.ok) return setProblem(said(r));
    if ((await saveFile({ url: `${platform.apiBase}${r.data.path}`, name: d!.parts[n]!.name })) === 'failed') setProblem(w.t('market.downloadFailed', { name: d!.parts[n]!.name }));
  };
  const list = (kind: Part['kind']) => {
    const mine = (d?.parts ?? []).map((p, n) => ({ ...p, n })).filter((p) => p.kind === kind);
    return mine.length ? (
      <Section title={w.t(kind === 'data' ? 'leave.download.data' : 'leave.download.videos')}>
        {mine.map((p) => <Row key={p.n} icon={kind === 'data' ? 'download' : 'video'} title={p.name} detail={w.size(p.bytes)} accessibilityLabel={w.t('leave.download.save', { name: p.name })} onPress={() => busy === null && void save(p.n)} testID={`data-part-${p.n}`} />)}
      </Section>
    ) : null;
  };
  return (
    <Page testID="my-data">
      <Padded>
        <Text variant="body.primary">{w.t('leave.download.intro')}</Text>
        <Text variant="body.primary" tone="secondary">{w.t('leave.download.never')}</Text>
      </Padded>
      {offline || failed ? <Unreachable offline={offline} retry={() => void load()} /> : !state ? <Padded><Skeleton shape="form" rows={2} /></Padded> : (
        <>
          {d ? <Padded><Banner icon={d.status === 'ready' ? 'check' : 'text'} tone={d.status === 'ready' ? 'success' : 'info'} message={d.status === 'ready' && d.until ? w.t('leave.download.ready', { date: w.date(d.until, { dateStyle: 'long' }) }) : w.t('leave.download.making')} testID={`data-${d.status}`} /></Padded> : null}
          {list('data')}
          {list('video')}
          <Padded>
            {problem ? <Banner icon="text" tone="warning" message={problem} testID="data-problem" /> : null}
            {d?.status === 'ready' && !d.again ? <Text variant="body.secondary" tone="secondary">{w.t('leave.download.again')}</Text> : null}
            {d && !d.again ? null : <Button label={w.t('leave.download.ask')} onPress={() => void ask()} loading={busy === 'ask'} testID="data-ask" />}
          </Padded>
        </>
      )}
    </Page>
  );
}
