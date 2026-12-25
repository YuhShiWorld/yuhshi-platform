/**
 * YuhWallet, Paying (registers/billing.v1.json renewals): what runs for a paid time and whether it renews by itself, and
 * the ways to pay someone kept. Each line says the day, the price and the card. Stopping is one tap and works at once;
 * starting shows the whole promise first. Only its owner sees it.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { formatMoney } from '@yuhshi/registers';
import { billing as B } from '@yuhshi/registers/billing';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Choice, Row, Skeleton, Text } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { withConfirm } from '../components/Confirm';
import { useApp } from '../context';
import type { PayWay } from '../pay';
import { asPrice } from '../price-words';
import { isolate } from '../text-breaks';
import { monthWords, wayWords } from '../way-words';

type Way = PayWay & { over: boolean };
type Renewal = { kind: string; id: string; title: string; period: 'monthly' | 'yearly'; endsAt: string; on: boolean; wayId: string | null; problem: 'declined' | 'gone' | null; amountMinor?: number; currency?: string; chargeAt?: string; going: boolean };
type Data = { ways: Way[]; renewals: Renewal[] };

/** "A, B and C" in the reader's language. */
function listWords(lang: string, items: string[]): string {
  try {
    return new Intl.ListFormat(lang, { type: 'conjunction' }).format(items);
  } catch {
    return items.join(', ');
  }
}

export function Paying() {
  const { w, session } = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [starting, setStarting] = useState<Renewal | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Way | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const says = useCallback((r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('paying.offline') : (r.message ?? w.t('common.somethingWrong'))), [w]);
  const load = useCallback(async () => {
    const r = await session.api.get<Data>('/v1/me/paying');
    if (r.ok) setData(r.data);
    setProblem(says(r));
  }, [session, says]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!data)
    return (
      <Page testID="screen-profile.paying">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="paying-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );

  const price = (r: Renewal) => (r.amountMinor === undefined ? '' : asPrice(formatMoney(r.amountMinor, r.currency ?? 'USD', w.lang as never)));
  const usable = data.ways.filter((x) => !x.over);
  const change = async (what: string, run: () => Promise<{ ok: true; data: Data } | { ok: false; kind?: string; code?: string; message?: string | null }>, words: string | null) => {
    setBusy(what);
    setDone(null);
    const r = await run();
    setBusy(null);
    if (!r.ok && r.code === 'confirmNeeded') return;
    setStarting(null);
    setRemoving(null);
    if (r.ok) setData(r.data);
    setProblem(says(r));
    if (r.ok) setDone(words);
  };
  const status = (r: Renewal): string => {
    const date = w.date(r.endsAt);
    if (r.going) return w.t('paying.going', { price: price(r) });
    if (r.problem) return w.t(r.problem === 'gone' ? 'paying.goneNote' : 'paying.failed', { date });
    const way = data.ways.find((x) => x.id === r.wayId);
    return r.on && r.chargeAt ? w.t('paying.on', { day: w.date(r.chargeAt), price: price(r), way: way ? wayWords(w, way) : w.t('paying.kept') }) : w.t('paying.off', { date });
  };
  const start = (r: Renewal) => {
    setChosen(usable[0]?.id ?? null);
    setStarting(r);
  };
  const firstDay = (r: Renewal) => w.date(new Date(Math.max(new Date(r.endsAt).getTime() - B.renewals.chargeDaysBefore[0]! * 86_400_000, Date.now())).toISOString());
  const stops = removing ? data.renewals.filter((r) => r.on && r.wayId === removing.id) : [];

  return (
    <Page testID="screen-profile.paying">
      {problem || done ? (
        <Padded>
          <View style={{ paddingTop: space.md }}>{problem ? <Banner tone="warning" icon="failed" message={problem} testID="paying-problem" /> : <Banner tone="success" icon="check" message={done!} testID="paying-done" />}</View>
        </Padded>
      ) : null}
      <Padded>
          <View style={{ gap: space.md, paddingTop: space.lg }}>
            <Text variant="heading.card" accessibilityRole="header">{w.t('paying.renewsTitle')}</Text>
            {data.renewals.length ? null : <Text variant="body.secondary" tone="secondary" testID="paying-none">{w.t('paying.none')}</Text>}
            {data.renewals.map((r) => (
              <Card key={`${r.kind}:${r.id}`} testID={`paying-${r.kind}-${r.id}`}>
                <View style={{ gap: space.sm }}>
                  <Text variant="body.primary" style={{ fontWeight: '700' }}>{r.title}</Text>
                  <Text variant="body.secondary" testID={`paying-status-${r.id}`}>{status(r)}</Text>
                  {r.going ? null : r.on ? (
                    <View style={{ alignItems: 'flex-start' }}>
                      <Button size="sm" variant="secondary" label={w.t('paying.stop')} loading={busy === r.id} onPress={() => void change(r.id, () => session.api.put<Data>('/v1/me/paying/renewals', { kind: r.kind, id: r.id, on: false }), w.t('paying.stopped', { title: isolate(r.title), date: w.date(r.endsAt) }))} testID={`paying-stop-${r.id}`} />
                    </View>
                  ) : r.problem === 'gone' || r.amountMinor === undefined ? null : usable.length ? (
                    <View style={{ alignItems: 'flex-start' }}>
                      <Button size="sm" variant="secondary" label={w.t('paying.start')} onPress={() => start(r)} testID={`paying-start-${r.id}`} />
                    </View>
                  ) : (
                    <Text variant="meta.footnote" tone="secondary">{w.t('paying.needWay')}</Text>
                  )}
                </View>
              </Card>
            ))}
          </View>
      </Padded>
      <Section title={w.t('paying.waysTitle')} hint={w.t('paying.waysNote')}>
        {data.ways.length ? (
          data.ways.map((x) => (
            <Row key={x.id} icon={x.over ? 'failed' : 'pay-card'} title={wayWords(w, x)} {...(x.expires ? { detail: w.t(x.over ? 'paying.over' : 'paying.expires', { date: monthWords(w, x.expires) }) } : {})} action accessibilityLabel={w.t('paying.remove', { way: wayWords(w, x) })} onPress={() => setRemoving(x)} testID={`paying-way-${x.id}`} />
          ))
        ) : (
          <Padded>
            <View style={{ paddingVertical: space.md }}>
              <Text variant="body.secondary" tone="secondary" testID="paying-no-ways">{w.t('paying.noWays')}</Text>
            </View>
          </Padded>
        )}
      </Section>

      <AppSheet
        open={starting !== null}
        title={starting ? w.t('paying.startTitle', { title: isolate(starting.title) }) : ''}
        onClose={() => setStarting(null)}
        footer={
          <View style={{ gap: space.sm }}>
            <Button fullWidth label={w.t('paying.start')} loading={busy === 'start'} onPress={() => starting && chosen && void change('start', () => withConfirm(() => session.api.put<Data>('/v1/me/paying/renewals', { kind: starting.kind, id: starting.id, on: true, wayId: chosen, lang: w.lang })), w.t('paying.started'))} testID="paying-start-yes" />
            <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => setStarting(null)} testID="paying-start-no" />
          </View>
        }
        testID="paying-start-sheet"
      >
        {starting ? (
          <View style={{ gap: space.md }}>
            <Text variant="body.primary">{w.t(starting.period === 'yearly' ? 'paying.startYear' : 'paying.startMonth', { price: price(starting), day: firstDay(starting), n: w.number(B.renewals.tellDaysBefore[starting.period]) })}</Text>
            {usable.length > 1 ? (
              <Choice order={{ fixed: 'dates' }} flush label={w.t('paying.with')} value={chosen} onChange={(v) => v && setChosen(v)} options={usable.map((x) => ({ value: x.id, label: wayWords(w, x) }))} testID="paying-start-way" />
            ) : usable[0] ? (
              <Text variant="body.secondary" tone="secondary">{`${w.t('paying.with')}: ${wayWords(w, usable[0])}`}</Text>
            ) : null}
          </View>
        ) : null}
      </AppSheet>
      <AppSheet
        open={removing !== null}
        title={w.t('paying.removeTitle')}
        onClose={() => setRemoving(null)}
        footer={
          <View style={{ gap: space.sm }}>
            <Button fullWidth variant="destructive" label={w.t('paying.removeYes')} loading={busy === 'remove'} onPress={() => removing && void change('remove', () => session.api.del<Data>(`/v1/me/paying/ways/${removing.id}`), null)} testID="paying-remove-yes" />
            <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => setRemoving(null)} testID="paying-remove-no" />
          </View>
        }
        testID="paying-remove-sheet"
      >
        {removing ? (
          <View style={{ gap: space.md }}>
            <Text variant="body.primary">{w.t('paying.removeSure', { way: wayWords(w, removing) })}</Text>
            {stops.length ? <Text variant="body.primary" testID="paying-remove-stops">{w.t('paying.removeStops', { list: listWords(w.lang, stops.map((r) => isolate(r.title))) })}</Text> : null}
          </View>
        ) : null}
      </AppSheet>
    </Page>
  );
}
