/**
 * YuhDev (registers/yuhdev.v1.json): keys for YuhAPI, what this month used, and the money added before. The guides are
 * public, at yuhshi.com/developers. Money is only on the screen of whoever pays.
 */
import { online } from '../needs';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { ecosystemNames, ecosystemPrices } from '@yuhshi/contracts';
import { PUBLIC_ORIGIN } from '@yuhshi/registers/links';
import { devItemId, MILLI, yuhdev as R } from '@yuhshi/registers/yuhdev';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, EmptyState, Row, Segmented, Skeleton, Text, TextField } from '@yuhshi/ui';
import { usd } from '../ads';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { BarLine } from '../components/InsightsParts';
import { useApp } from '../context';
import { copyText } from '../copy-text';
import { openOutside } from '../outside';
import { buy } from '../pay';
import { useOwnMoney } from '../show-hide';
import { isolate } from '../text-breaks';
import { devProblem, type DevAccount, type DevKey, type Developers } from '../yuhdev';
import { centsOf } from './MarketSell';
import type { Navigate } from './Shell';

const RULES = ['server', 'gone', 'people', 'resale', 'honest'] as const;
const M = R.money;
type Sheet = { is: 'key' } | { is: 'end'; key: DevKey } | { is: 'money' } | { is: 'close' } | { is: 'open' };

export function DevelopersHome({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [d, setD] = useState<Developers | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [which, setWhich] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<Developers>('/v1/developers');
    setProblem(devProblem(w, r));
    if (r.ok) setD(r.data);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  if (!d)
    return (
      <Page testID="screen-dev.home">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="dev-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const a = d.accounts.find((x) => x.id === which) ?? d.accounts[0] ?? null;
  const put = (next: DevAccount) => setD({ ...d, accounts: d.accounts.map((x) => (x.id === next.id ? next : x)) });
  const opened = (next: Developers) => {
    setWhich(next.accounts.find((x) => !d.accounts.some((y) => y.id === x.id))?.id ?? null);
    setD(next);
    setSheet(null);
  };
  const more = (!d.own && d.accounts.length > 0) || (d.accounts.length > 0 && d.businesses.length > 0);
  return (
    <Page testID="screen-dev.home">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <Text variant="body.primary">{w.t('dev.what')}</Text>
          {problem ? <Banner tone="info" icon="offline" message={problem} testID="dev-problem" /> : null}
          {!d.ageChecked ? <EmptyState kind="first-use" icon="safety" title={w.t('partners.age')} body={w.t('dev.ageBody')} action={{ label: w.t('market.checkAge'), onPress: () => nav.open('settings.age-check') }} testID="dev-age" /> : null}
          {d.ageChecked && !a ? <Card testID="dev-start"><OpenForm d={d} onDone={opened} /></Card> : null}
          {d.accounts.length > 1 ? <Choice flush label={w.t('dev.whose')} value={a!.id} onChange={setWhich} options={d.accounts.map((x) => ({ value: x.id, label: x.name ? isolate(x.name) : w.t('dev.mine') }))} testID="dev-which" /> : null}
          {a ? <Account a={a} onKey={() => setSheet({ is: 'key' })} onMoney={() => setSheet({ is: 'money' })} onPro={() => void buy({ kind: 'dev', id: devItemId(a.id, 'pro') }).then(load)} /> : null}
        </View>
      </Padded>
      {a?.keys.length ? (
        <Section title={w.t('dev.keys')} hint={w.t('dev.keysHint')}>
          {a.keys.map((k) => <Row key={k.id} icon="lock" title={isolate(k.name)} detail={`${w.t(k.test ? 'dev.test' : 'dev.live')} · ${w.t('dev.endsIn', { last: isolate(k.last4) })} · ${k.usedOn ? w.t('dev.usedOn', { day: w.date(`${k.usedOn}T12:00:00.000Z`) }) : w.t('dev.neverUsed')}`} onPress={() => setSheet({ is: 'end', key: k })} testID={`dev-key-${k.id}`} />)}
        </Section>
      ) : null}
      <Section>
        <Row icon="learn" title={w.t('dev.guides')} detail={isolate('yuhshi.com/​developers')} action onPress={() => openOutside(`${PUBLIC_ORIGIN}/developers`, 'page')} testID="dev-guides" />
        <Row icon="link" title={w.t('continue.title')} detail={w.t('continueDev.title')} action onPress={() => nav.open('settings.developers')} testID="dev-continue" />
        {d.ageChecked ? <Row icon="yuh-store" title={w.t('dev.apps')} detail="YuhStore" action onPress={() => nav.open('discover.store-making')} testID="dev-apps" /> : null}
        {more ? <Row icon="add" title={w.t('dev.another')} action onPress={() => setSheet({ is: 'open' })} testID="dev-another" /> : null}
        {a?.role === 'owner' ? <Row icon="close" title={w.t('dev.close')} action onPress={() => setSheet({ is: 'close' })} testID="dev-close" /> : null}
      </Section>
      {a && sheet?.is === 'key' ? <KeySheet a={a} onClose={() => setSheet(null)} onMade={put} /> : null}
      {a && sheet?.is === 'end' ? <SureSheet title={w.t('dev.endKey')} words={w.t('dev.endKeyBody', { name: isolate(sheet.key.name) })} go={() => session.api.del<{ account: DevAccount }>(`/v1/developers/${a.id}/keys/${sheet.key.id}`)} onClose={() => setSheet(null)} onDone={(x) => { put(x.account); setSheet(null); }} testID="dev-end" /> : null}
      {a && sheet?.is === 'close' ? <SureSheet title={w.t('dev.close')} words={w.t('dev.closeBody')} go={() => session.api.del<Developers>(`/v1/developers/${a.id}`)} onClose={() => setSheet(null)} onDone={(x) => { setD(x); setSheet(null); }} testID="dev-closing" /> : null}
      {a?.money && sheet?.is === 'money' ? <MoneySheet a={a} onClose={() => setSheet(null)} onChanged={() => void load()} onBack={put} /> : null}
      <AppSheet open={sheet?.is === 'open'} title={w.t('dev.another')} onClose={() => setSheet(null)} testID="dev-open-sheet">{sheet?.is === 'open' ? <OpenForm d={d} onDone={opened} /> : null}</AppSheet>
    </Page>
  );
}

function OpenForm({ d, onDone }: { d: Developers; onDone: (d: Developers) => void }) {
  const { w, session, snap } = useApp();
  const whose = [...(d.own ? [] : [{ value: 'me', label: w.t('dev.mine') }]), ...d.businesses.map((o) => ({ value: o.id, label: isolate(o.name) }))];
  const [who, setWho] = useState<string | null>(whose.length === 1 ? whose[0]!.value : null);
  const [what, setWhat] = useState('');
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const go = async () => {
    setBusy(true);
    const r = await session.api.post<Developers>('/v1/developers', { what, rules, ...(who && who !== 'me' ? { orgId: who } : {}) });
    setBusy(false);
    if (!r.ok) return setProblem({ field: r.field, message: devProblem(w, r)! });
    onDone(r.data);
  };
  return (
    <View style={{ gap: space.md }}>
      <Text variant="heading.card" accessibilityRole="header">{w.t('dev.start')}</Text>
      {whose.length > 1 ? <View style={{ gap: space.sm }}><Text variant="label.control">{w.t('dev.whose')}</Text><Choice flush label={w.t('dev.whose')} value={who} onChange={setWho} options={whose} testID="dev-who" /></View> : null}
      <TextField label={w.t('dev.building')} hint={w.t('dev.buildingHint')} value={what} onChangeText={setWhat} multiline counter maxLength={300} {...(problem?.field === 'what' ? { error: problem.message } : {})} testID="dev-building" />
      <View style={{ gap: space.sm }}>
        <Text variant="label.control">{w.t('dev.rules')}</Text>
        {RULES.map((k) => <Text key={k} variant="body.secondary">{w.t(`dev.rule.${k}`)}</Text>)}
        <Check flush label={w.t('dev.rulesRead')} checked={rules} onChange={setRules} testID="dev-rules" />
      </View>
      {problem && problem.field !== 'what' ? <Banner tone="warning" icon="failed" message={problem.message} testID="dev-open-problem" /> : null}
      <Button fullWidth label={w.t('dev.open')} loading={busy} needs={[online(w, snap.connection === 'offline'), !who && { say: w.t('need.chooseOne'), field: 'dev-who' }, !what.trim() && { say: w.t('need.words'), field: 'dev-building' }, !rules && { say: w.t('need.rules'), field: 'dev-rules' }]} onPress={() => void go()} testID="dev-open" />
    </View>
  );
}

function Account({ a, onKey, onMoney, onPro }: { a: DevAccount; onKey: () => void; onMoney: () => void; onPro: () => void }) {
  const { w } = useApp();
  const own = useOwnMoney();
  const n = (x: number) => w.number(x);
  const line = (is: 'calls' | 'chars') => {
    const [used, most] = [a.used[is], a.included[is]];
    const name = w.t(is === 'calls' ? 'dev.calls' : 'dev.chars');
    const value = w.t('dev.of', { n: n(used), most: n(most) });
    return <BarLine name={name} value={value} share={Math.min(1, used / most)} label={`${name}: ${value}`} />;
  };
  const step = (milli: number, count: number, key: 'dev.priceCalls' | 'dev.priceChars') => w.t(key, { price: usd(w, Math.max(1, Math.round(milli / MILLI))), n: n(count) });
  return (
    <>
      {a.off ? <Banner tone="warning" icon="block" message={[w.t('dev.off'), w.t(`dev.reason.${a.off.reason}`), a.off.note ? isolate(a.off.note) : null].filter(Boolean).join(' ')} testID="dev-off" /> : null}
      {!a.keys.length && !a.off ? (
        <Card testID="dev-first">
          <View style={{ gap: space.sm }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('dev.firstKey')}</Text>
            <Text variant="body.primary">{w.t('dev.firstKeyBody')}</Text>
          </View>
        </Card>
      ) : null}
      {a.off ? null : <Button fullWidth icon="add" label={w.t('dev.makeKey')} needs={[a.keys.length >= R.keys.max && w.t('need.full', { n: w.number(R.keys.max) })]} onPress={onKey} testID="dev-make" />}
      <Card testID="dev-month">
        <View style={{ gap: space.md }}>
          <View style={{ gap: space.xxs }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('dev.month')}</Text>
            <Text variant="body.secondary" tone="secondary">{a.proUntil ? w.t('dev.proUntil', { plan: ecosystemNames.dev.pro, day: w.date(a.proUntil) }) : ecosystemNames.dev.free}</Text>
          </View>
          {line('calls')}
          {line('chars')}
          {a.left.calls || a.left.chars ? <Text variant="body.secondary" testID="dev-left">{w.t('dev.leftPaid', { calls: n(a.left.calls), chars: n(a.left.chars) })}</Text> : null}
        </View>
      </Card>
      {a.money ? (
        <Card testID="dev-money">
          <View style={{ gap: space.md }}>
            <View style={{ gap: space.xs }}>
              <Text variant="heading.card" accessibilityRole="header">{w.t('dev.more')}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Text variant="body.primary" style={{ flex: 1, minWidth: 0 }} testID="dev-money-left">{w.t('dev.moneyLeft', { sum: own.say(usd(w, a.money.leftCents)) })}</Text>
                {own.eye(w.t('dev.more'), 'dev-money-eye')}
              </View>
              <Text variant="body.secondary" tone="secondary">{`${step(a.prices.callsStepMilli, M.callsStep, 'dev.priceCalls')} ${step(a.prices.charsStepMilli, M.charsStep, 'dev.priceChars')} ${w.t('dev.never')}`}</Text>
            </View>
            {a.off ? null : <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="wallet" label={w.t('ads.addMoney')} onPress={onMoney} testID="dev-add" /></View>}
          </View>
        </Card>
      ) : null}
      {a.money && a.tier === 'free' && !a.off ? (
        <Card testID="dev-pro">
          <View style={{ gap: space.md }}>
            <View style={{ gap: space.xs }}>
              <Text variant="heading.card" accessibilityRole="header">{ecosystemNames.dev.pro}</Text>
              <Text variant="body.primary">{w.t('dev.proWhat', { price: usd(w, a.prices.proCents), calls: n(ecosystemPrices.dev.pro.apiCalls), minute: n(R.limits.perMinute.pro) })}</Text>
            </View>
            <View style={{ alignItems: 'flex-start' }}><Button size="sm" label={w.t('dev.getPro')} onPress={onPro} testID="dev-get-pro" /></View>
          </View>
        </Card>
      ) : null}
    </>
  );
}

function KeySheet({ a, onClose, onMade }: { a: DevAccount; onClose: () => void; onMade: (a: DevAccount) => void }) {
  const { w, session, snap } = useApp();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'test' | 'live'>('test');
  const [key, setKey] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const make = async () => {
    setBusy(true);
    const r = await session.api.post<{ key: string; account: DevAccount }>(`/v1/developers/${a.id}/keys`, { name, test: kind === 'test' });
    setBusy(false);
    if (!r.ok) return setProblem(devProblem(w, r));
    setKey(r.data.key);
    onMade(r.data.account);
  };
  const copy = async () => {
    setCopied(w.t((await copyText(key!)) ? 'dev.copied' : 'dev.cantCopy'));
  };
  const footer = key ? <Button fullWidth label={w.t('common.close')} onPress={onClose} testID="dev-key-done" /> : <Button fullWidth label={w.t('dev.makeKey')} loading={busy} needs={[online(w, snap.connection === 'offline'), name.trim().length < R.keys.nameMin && { say: w.t('need.nameMin', { n: w.number(R.keys.nameMin) }), field: 'dev-key-name' }]} onPress={() => void make()} testID="dev-key-make" />;
  return (
    <AppSheet open title={w.t(key ? 'dev.yourKey' : 'dev.makeKey')} onClose={onClose} footer={footer} testID="dev-key-sheet">
      {key ? (
        <View style={{ gap: space.md }}>
          <Banner tone="info" icon="lock" message={w.t('dev.once')} />
          {/* A field, so the whole key can be chosen and copied as it is on every device. */}
          <TextField label={isolate(name.trim())} value={key} onChangeText={() => undefined} multiline autoCapitalize="none" autoCorrect={false} secret="kept" testID="dev-key-shown" />
          <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('dev.copy')} onPress={() => void copy()} testID="dev-key-copy" /></View>
          <View accessibilityLiveRegion="polite">{copied ? <Text variant="body.secondary" testID="dev-key-copied">{copied}</Text> : null}</View>
        </View>
      ) : (
        <View style={{ gap: space.md }}>
          <TextField label={w.t('dev.keyName')} hint={w.t('dev.keyNameHint')} value={name} onChangeText={setName} maxLength={R.keys.nameMax} {...(problem ? { error: problem } : {})} testID="dev-key-name" />
          <Segmented label={w.t('dev.keyKind')} value={kind} onChange={setKind} options={[{ value: 'test', label: w.t('dev.test') }, { value: 'live', label: w.t('dev.live') }]} testID="dev-key-kind" />
          <Text variant="body.secondary" tone="secondary">{w.t(kind === 'test' ? 'dev.testHint' : 'dev.liveHint')}</Text>
        </View>
      )}
    </AppSheet>
  );
}

function SureSheet<T>({ title, words, go, onClose, onDone, testID }: { title: string; words: string; go: () => Promise<{ ok: true; data: T } | { ok: false; kind?: string; message?: string | null }>; onClose: () => void; onDone: (d: T) => void; testID: string }) {
  const { w, snap } = useApp();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const sure = async () => {
    setBusy(true);
    const r = await go();
    setBusy(false);
    if (r.ok) onDone(r.data);
    else setProblem(devProblem(w, r));
  };
  return (
    <AppSheet open title={title} onClose={onClose} testID={`${testID}-sheet`}>
      <View style={{ gap: space.md }}>
        <Text variant="body.primary">{words}</Text>
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID={`${testID}-problem`} /> : null}
        <Button fullWidth variant="destructive" label={title} loading={busy} needs={[online(w, snap.connection === 'offline')]} onPress={() => void sure()} testID={`${testID}-sure`} />
      </View>
    </AppSheet>
  );
}

function MoneySheet({ a, onClose, onChanged, onBack }: { a: DevAccount; onClose: () => void; onChanged: () => void; onBack: (a: DevAccount) => void }) {
  const { w, session } = useApp();
  const own = useOwnMoney();
  const [pick, setPick] = useState<string | null>(String(M.amounts[1]));
  const [other, setOther] = useState('');
  const [sure, setSure] = useState(false);
  const cents = pick === 'other' ? centsOf(other) : Number(pick);
  const wrong = pick === 'other' && other.trim() && (!cents || cents < M.addMin || cents > M.addMax) ? w.t('ads.amountRange', { low: usd(w, M.addMin), high: usd(w, M.addMax) }) : null;
  const money = a.money!;
  if (sure) return <SureSheet title={w.t('ads.backYes', { price: usd(w, money.backCents) })} words={w.t('dev.backSure')} go={() => session.api.post<{ account: DevAccount }>(`/v1/developers/${a.id}/money-back`)} onClose={onClose} onDone={(x) => { onBack(x.account); onClose(); }} testID="dev-back" />;
  return (
    <AppSheet open title={w.t('ads.addMoney')} onClose={onClose} footer={<Button fullWidth label={w.t('ads.addMoney')} needs={[(!cents && !wrong) && { say: w.t('need.amount'), field: pick === 'other' ? 'dev-amount-other' : 'dev-amount' }, wrong && { say: wrong, field: 'dev-amount-other' }]} onPress={() => { onClose(); void buy({ kind: 'dev', id: devItemId(a.id, cents!) }).then(onChanged); }} testID="dev-money-add" />} testID="dev-money-sheet">
      <View style={{ gap: space.md }}>
        <Text variant="body.primary">{w.t('dev.moneyLeft', { sum: own.say(usd(w, money.leftCents)) })}</Text>
        <Choice flush label={w.t('ads.howMuch')} layout="list" order={{ fixed: 'amounts' }} value={pick} onChange={setPick} options={[...M.amounts.map((c) => ({ value: String(c), label: usd(w, c) })), { value: 'other', label: w.t('ads.otherAmount') }]} testID="dev-amount" />
        {pick === 'other' ? <TextField label={w.t('ads.amountDollars')} value={other} onChangeText={setOther} keyboardType="decimal-pad" maxLength={8} {...(wrong ? { error: wrong } : { hint: w.t('ads.amountRange', { low: usd(w, M.addMin), high: usd(w, M.addMax) }) })} testID="dev-amount-other" /> : null}
        <Text variant="body.secondary" tone="secondary">{w.t('dev.moneyHow', { days: w.number(M.backDays) })}</Text>
        {money.backCents > 0 ? <Row icon="reply" action title={w.t('ads.back')} detail={own.say(usd(w, money.backCents))} onPress={() => setSure(true)} testID="dev-money-back" /> : null}
      </View>
    </AppSheet>
  );
}
