/**
 * YuhWallet, Getting paid (registers/billing.v1.json payouts): what is ready to send, who they are, where their money
 * goes, and what was sent. One thing to do at a time: what is missing is named, and the button does that. What a payout
 * costs and brings is always shown before it is sent. Only its owner sees any of it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform as RNPlatform, View } from 'react-native';
import { formatMoney } from '@yuhshi/registers';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Choice, Row, Skeleton, Text, TextField } from '@yuhshi/ui';
import type { ApiResult } from '../api';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { withConfirm } from '../components/Confirm';
import { useApp } from '../context';
import { asPrice } from '../price-words';
import { useOwnMoney } from '../show-hide';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';

type Need = 'age' | 'name' | 'email' | 'phone';
type Sent = { id: string; status: 'looking' | 'sending' | 'sent' | 'failed' | 'stopped'; why: 'details' | null; sendMinor: number; sendCurrency: string; usdMinor: number; feeMinor: number; place: string | null; last4: string | null; at: string };
type Data = {
  test: boolean; open: boolean; setUp: 'page' | 'form' | null; needs: Need[]; realName: string | null; identity: 'none' | 'checking' | 'passed' | 'no-match' | 'failed'; identityHere: boolean;
  payee: { place: string | null; kind: 'bank' | 'mobile' | null; last4: string | null; ready: boolean; problem: boolean; from: string | null } | null;
  ready: { usdMinor: number; salesMinor: number; pointsMinor: number; giftsMinor?: number; localMinor: number; currency: string };
  bankLooksMinor?: number; minimumMinor: number; held: 'recovered' | 'paused' | null; going: boolean; waits?: 'rate' | 'ask';
  quote?: { free: boolean; freeFromMinor: number; look: boolean; feeMinor: number; sendMinor: number; sendCurrency: string };
  payouts: Sent[];
};
type Place = { id: string; name: string; kind: 'bank' | 'mobile'; branches: boolean };
const NEEDS: Record<Need, 'settings.age-check' | 'profile.names' | 'settings.security'> = { age: 'settings.age-check', name: 'profile.names', email: 'settings.security', phone: 'settings.security' };

export function GettingPaid({ nav }: { nav: Navigate }) {
  const { w, session, platform } = useApp();
  const own = useOwnMoney();
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'where' | 'send' | null>(null);
  // One number for one payout, however often the button is tapped or the connection breaks.
  const key = useRef('');
  const says = useCallback((r: ApiResult<unknown>) => (r.ok ? null : r.kind === 'offline' ? w.t('payouts.offline') : (r.message ?? w.t('common.somethingWrong'))), [w]);
  const load = useCallback(async () => {
    const r = await session.api.get<Data>('/v1/me/getting-paid');
    if (r.ok) setData(r.data);
    setProblem(says(r));
  }, [session, says]);
  useEffect(() => {
    void load();
  }, [load]);
  // Back from the partner's page: what was done there shows at once.
  useEffect(() => {
    const s = AppState.addEventListener('change', (now) => now === 'active' && void load());
    return () => s.remove();
  }, [load]);
  // The partner's answer, and money that has gone, show by themselves while they look.
  const checking = data?.identity === 'checking';
  const moving = checking || !!data?.going;
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(() => void load(), 10_000);
    return () => clearInterval(t);
  }, [moving, load]);
  if (!data)
    return (
      <Page testID="screen-profile.getting-paid">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="payouts-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );

  const shown = (minor: number, currency = 'USD') => asPrice(formatMoney(minor, currency, w.lang as never));
  const placed = (p: { place: string | null; last4: string | null }) => (p.place && p.last4 ? w.t('payouts.place', { place: isolate(p.place), last4: isolate(p.last4) }) : w.t('payouts.wherePartner'));
  const openPage = async (what: 'identity' | 'page') => {
    setBusy(what);
    setDone(null);
    const r = await withConfirm(() => session.api.post<{ next: string }>(`/v1/me/getting-paid/${what}`, {}));
    setBusy(null);
    if (!r.ok) return r.code === 'confirmNeeded' ? undefined : setProblem(says(r));
    setProblem(null);
    if (RNPlatform.OS === 'web') platform.location.open(r.data.next);
    else await Linking.openURL(r.data.next).catch(() => setProblem(w.t('payouts.pageFailed')));
    void load();
  };
  const send = async () => {
    setBusy('send');
    const r = await withConfirm(() => session.api.post<Data>('/v1/me/getting-paid/payouts', { key: key.current, sendMinor: data.quote!.sendMinor, lang: w.lang }));
    setBusy(null);
    if (!r.ok && r.code === 'confirmNeeded') return;
    // No answer: the same number is used when they try again, so it can't be sent twice.
    if (r.ok) {
      setData(r.data);
      setSheet(null);
    } else if (r.kind !== 'offline') {
      setSheet(null);
      await load();
    }
    setProblem(says(r));
  };
  const remove = async () => {
    setBusy('remove');
    const r = await session.api.del<Data>('/v1/me/getting-paid/details');
    setBusy(null);
    setSheet(null);
    if (r.ok) setData(r.data);
    setProblem(says(r));
    if (r.ok) setDone(w.t('payouts.removed'));
  };

  const { payee, ready, quote } = data;
  const from = ([['payouts.ofSales', ready.salesMinor], ['payouts.ofGifts', ready.giftsMinor ?? 0], ['payouts.ofPoints', ready.pointsMinor]] as const).flatMap(([k, n]) => (n ? [w.t(k, { price: own.say(shown(n)) })] : []));
  const page = data.setUp === 'page';
  const steps = data.open && !data.needs.length && (page || data.identityHere);
  const known = data.identity === 'passed';
  /** Why the money can't be sent this moment; the first that is true is the one to say. */
  const wait = data.going
    ? w.t('payouts.going')
    : data.held
      ? w.t(data.held === 'paused' ? 'payouts.paused' : 'payouts.recovered')
      : ready.usdMinor === 0
        ? w.t('payouts.nothingYet')
        : ready.usdMinor < data.minimumMinor
          ? w.t('payouts.minimum', { price: shown(data.minimumMinor) })
          : payee?.ready && payee.from
            ? w.t('payouts.from', { time: w.date(payee.from, { dateStyle: 'medium', timeStyle: 'short' }) })
            : data.waits
              ? w.t(data.waits === 'rate' ? 'payouts.noRate' : 'payouts.noAnswer')
              : null;

  return (
    <Page testID="screen-profile.getting-paid">
      <Padded>
        <View style={{ gap: space.md, paddingVertical: space.lg }}>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="payouts-problem" /> : done ? <Banner tone="success" icon="check" message={done} testID="payouts-done" /> : null}
          <Card testID="payouts-ready">
            <View style={{ gap: space.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <View style={{ flex: 1, minWidth: 0, gap: space.sm }}>
                  <Text variant="body.secondary" tone="secondary">{w.t('payouts.ready')}</Text>
                  <Text variant="heading.section" {...own.aloud} testID="payouts-amount">{own.say(shown(ready.usdMinor))}</Text>
                </View>
                {own.eye(w.t('payouts.ready'), 'payouts-eye')}
              </View>
              {!own.hidden && ready.currency !== 'USD' && ready.usdMinor ? <Text variant="body.secondary" tone="secondary" testID="payouts-local">{w.t('payouts.about', { price: shown(ready.localMinor, ready.currency) })}</Text> : null}
              {from.length > 1 ? <Text variant="meta.footnote" tone="secondary" testID="payouts-of">{from.join(' · ')}</Text> : null}
              {data.bankLooksMinor ? <Text variant="body.secondary" testID="payouts-bank">{w.t('payouts.bankLooks', { price: own.say(shown(data.bankLooksMinor)) })}</Text> : null}
              {wait ? <Text variant="body.secondary" accessibilityLiveRegion="polite" testID="payouts-wait">{wait}</Text> : null}
              {quote && !wait ? (
                <Button
                  fullWidth
                  label={own.hidden ? w.t('payouts.sendFirst') : w.t('payouts.send', { price: shown(quote.sendMinor, quote.sendCurrency) })}
                  onPress={() => {
                    key.current = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(8, '0')}`;
                    setDone(null);
                    setSheet('send');
                  }}
                  testID="payouts-send"
                />
              ) : null}
              {data.test ? <Text variant="meta.footnote" tone="secondary">{w.t('payouts.test')}</Text> : null}
            </View>
          </Card>
          {!data.open ? <Banner tone="info" icon="pending" message={w.t('payouts.notOpen')} testID="payouts-closed" /> : !page && !data.identityHere && !known ? <Banner tone="info" icon="pending" message={w.t('payouts.noIdentity')} testID="payouts-no-identity" /> : null}
        </View>
      </Padded>
      {data.open && data.needs.length ? (
        <Section title={w.t('payouts.steps')}>
          {data.needs.map((n) => (
            <Row key={n} icon="safety" title={w.t(`payouts.need.${n}`)} onPress={() => nav.open(NEEDS[n])} testID={`payouts-need-${n}`} />
          ))}
        </Section>
      ) : null}
      {steps ? (
        <Section>
          {page ? null : (
            <Row
              icon={known ? 'check' : checking ? 'pending' : data.identity === 'none' ? 'profile' : 'failed'}
              title={w.t('payouts.who')}
              detail={w.t(known ? 'payouts.whoDone' : checking ? 'payouts.whoChecking' : data.identity === 'no-match' ? 'payouts.whoNo' : data.identity === 'failed' ? 'payouts.whoFailed' : 'payouts.whoHint')}
              {...(known ? {} : { onPress: () => void (busy ? undefined : openPage('identity')) })}
              testID="payouts-who"
            />
          )}
          {data.identity === 'no-match' ? <Row icon="profile" title={w.t('names.realName')} detail={isolate(data.realName ?? '')} onPress={() => nav.open('profile.names')} testID="payouts-real-name" /> : null}
          {page || known ? (
            <Row
              icon={payee?.problem ? 'failed' : payee?.ready ? 'check' : 'wallet'}
              title={w.t('payouts.where')}
              detail={payee?.problem ? w.t('payouts.whereProblem') : payee?.ready ? placed(payee) : page ? w.t(payee ? 'payouts.whereOpen' : 'payouts.wherePage') : w.t('payouts.whereHint', { name: isolate(data.realName ?? '') })}
              {...(data.going ? {} : { onPress: () => (page && !payee ? void (busy ? undefined : openPage('page')) : setSheet('where')) })}
              testID="payouts-where"
            />
          ) : null}
        </Section>
      ) : null}
      {data.payouts.length ? (
        <Section title={w.t('payouts.history')}>
          {data.payouts.map((p) => (
            <Row
              key={p.id}
              icon={p.status === 'sent' ? 'check' : p.status === 'looking' || p.status === 'sending' ? 'on-its-way' : 'failed'}
              title={own.say(shown(p.sendMinor, p.sendCurrency))}
              detail={[w.t(`payouts.status.${p.status}`), placed(p), w.date(p.at)].join(' · ')}
              testID={`payouts-sent-${p.id}`}
            />
          ))}
        </Section>
      ) : null}

      <AppSheet
        open={sheet === 'send' && !!quote}
        title={quote ? w.t('payouts.send', { price: shown(quote.sendMinor, quote.sendCurrency) }) : ''}
        onClose={() => setSheet(null)}
        footer={
          <View style={{ gap: space.sm }}>
            <Button fullWidth label={w.t('payouts.sendFirst')} loading={busy === 'send'} onPress={() => void send()} testID="payouts-send-yes" />
            <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => setSheet(null)} testID="payouts-send-no" />
          </View>
        }
        testID="payouts-send-sheet"
      >
        {quote && payee ? (
          <View style={{ gap: space.md }}>
            <Text variant="body.primary">{w.t('payouts.sendSure', { price: shown(quote.sendMinor, quote.sendCurrency), place: placed(payee) })}</Text>
            <Text variant="body.secondary" tone="secondary" testID="payouts-fee">
              {quote.feeMinor === 0 ? w.t('payouts.sendNoFee') : quote.free ? w.t('payouts.sendFree', { price: shown(quote.freeFromMinor) }) : w.t('payouts.sendFee', { fee: shown(quote.feeMinor), total: shown(ready.usdMinor), price: shown(quote.freeFromMinor) })}
            </Text>
            {quote.look ? <Text variant="body.secondary" tone="secondary">{w.t('payouts.sendLook')}</Text> : null}
            {problem ? <Banner tone="warning" icon="failed" message={problem} testID="payouts-send-problem" /> : null}
          </View>
        ) : null}
      </AppSheet>
      {page ? (
        <AppSheet
          open={sheet === 'where'}
          title={w.t('payouts.where')}
          onClose={() => setSheet(null)}
          footer={
            <View style={{ gap: space.sm }}>
              <Button fullWidth label={w.t('payouts.change')} loading={busy === 'page'} onPress={() => void openPage('page').then(() => setSheet(null))} testID="payouts-page" />
              <Button fullWidth variant="destructive" label={w.t('payouts.remove')} loading={busy === 'remove'} onPress={() => void remove()} testID="payouts-remove" />
            </View>
          }
          testID="payouts-where-sheet"
        >
          <Text variant="body.primary">{payee?.ready ? w.t('payouts.wherePage') : w.t('payouts.whereOpen')}</Text>
        </AppSheet>
      ) : (
        <Where
          open={sheet === 'where'}
          name={data.realName ?? ''}
          has={!!payee}
          busy={busy === 'remove'}
          onRemove={() => void remove()}
          onClose={() => setSheet(null)}
          onSaved={(d) => {
            setData(d);
            setSheet(null);
            setProblem(null);
            setDone(w.t('payouts.saved'));
          }}
        />
      )}
    </Page>
  );
}

/** The bank or mobile money, and its number. The number is typed fresh every time: YuhShi doesn't have it to show. */
function Where({ open, name, has, busy, onRemove, onClose, onSaved }: { open: boolean; name: string; has: boolean; busy: boolean; onRemove: () => void; onClose: () => void; onSaved: (d: Data) => void }) {
  const { w, session } = useApp();
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [branches, setBranches] = useState<Array<{ id: string; name: string }> | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const [branch, setBranch] = useState<string | null>(null);
  const [account, setAccount] = useState('');
  const [problem, setProblem] = useState<{ words: string; field?: string | undefined } | null>(null);
  const [saving, setSaving] = useState(false);
  const fails = useCallback((r: ApiResult<unknown>) => (r.ok ? null : { words: r.kind === 'offline' ? w.t('payouts.offline') : (r.message ?? w.t('common.somethingWrong')), field: r.field ?? undefined }), [w]);
  const load = useCallback(async () => {
    const r = await session.api.get<{ places: Place[] }>('/v1/me/getting-paid/places');
    if (r.ok) setPlaces(r.data.places);
    setProblem(fails(r));
  }, [session, fails]);
  useEffect(() => {
    if (open && !places) void load();
    if (!open) setAccount('');
  }, [open, places, load]);
  const chosen = places?.find((p) => p.id === place) ?? null;
  const withBranch = chosen?.branches ? chosen.id : null;
  useEffect(() => {
    setBranch(null);
    setBranches(null);
    if (!withBranch) return;
    let on = true;
    void session.api.get<{ branches: Array<{ id: string; name: string }> }>(`/v1/me/getting-paid/places?place=${encodeURIComponent(withBranch)}`).then((r) => {
      if (!on) return;
      if (r.ok) setBranches(r.data.branches);
      setProblem(fails(r));
    });
    return () => {
      on = false;
    };
  }, [withBranch, session, fails]);
  const save = async () => {
    setSaving(true);
    const r = await withConfirm(() => session.api.put<Data>('/v1/me/getting-paid/details', { place, ...(branch ? { branch } : {}), account }));
    setSaving(false);
    if (r.ok) return onSaved(r.data);
    if (r.code !== 'confirmNeeded') setProblem(fails(r));
  };
  const search = (label: string) => ({ label, empty: (query: string) => w.t('payouts.placeNone', { query }) });
  return (
    <AppSheet
      open={open}
      title={w.t('payouts.whereTitle')}
      onClose={onClose}
      footer={
        <View style={{ gap: space.sm }}>
          <Button fullWidth label={w.t('payouts.save')} needs={[!chosen && { say: w.t('need.bank'), field: 'payouts-place' }, Boolean(chosen?.branches && !branch) && { say: w.t('need.branch'), field: 'payouts-branch' }, !account.trim() && { say: w.t('need.account'), field: 'payouts-account' }]} loading={saving} onPress={() => void save()} testID="payouts-save" />
          {has ? <Button fullWidth variant="destructive" label={w.t('payouts.remove')} loading={busy} onPress={onRemove} testID="payouts-remove" /> : null}
        </View>
      }
      testID="payouts-where-sheet"
    >
      <View style={{ gap: space.lg }}>
        <Text variant="body.secondary" tone="secondary">{w.t('payouts.whereNote', { name: isolate(name) })}</Text>
        {problem && problem.field !== 'account' ? <Banner tone="warning" icon="failed" message={problem.words} {...(places ? {} : { action: { label: w.t('common.tryAgain'), onPress: () => void load() } })} testID="payouts-where-problem" /> : null}
        {places ? (
          <>
            {place ? <Text variant="body.secondary">{w.t('payouts.placeLabel')}</Text> : null}
            <Choice flush layout="menu" label={w.t('payouts.placeLabel')} value={place} onChange={setPlace} options={places.map((p) => ({ value: p.id, label: p.name }))} search={search(w.t('payouts.placeSearch'))} jumpLabel={w.t('menu.jump')} testID="payouts-place" />
            {branches?.length ? <Choice flush layout="menu" label={w.t('payouts.branchLabel')} value={branch} onChange={setBranch} options={branches.map((b) => ({ value: b.id, label: b.name }))} search={search(w.t('payouts.branchSearch'))} jumpLabel={w.t('menu.jump')} testID="payouts-branch" /> : withBranch && !branches && !problem ? <Skeleton shape="record" /> : null}
            {chosen ? (
              <TextField
                label={w.t(chosen.kind === 'mobile' ? 'payouts.phoneLabel' : 'payouts.accountLabel')}
                value={account}
                onChangeText={(t) => {
                  setAccount(t);
                  setProblem(null);
                }}
                {...(problem?.field === 'account' ? { error: problem.words } : {})}
                {...(chosen.kind === 'mobile' ? { keyboardType: 'phone-pad' as const } : { autoCapitalize: 'characters' as const })}
                autoComplete="off"
                autoCorrect={false}
                secret="typed"
                maxLength={40}
                testID="payouts-account"
              />
            ) : null}
          </>
        ) : problem ? null : (
          <Skeleton shape="record" />
        )}
      </View>
    </AppSheet>
  );
}
