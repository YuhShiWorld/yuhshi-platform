/**
 * YuhAds home's two parts for one ad over several formats (registers/ads.v1.json bring) and for a second person on a big
 * daily amount (second). The ad is one line of numbers with one amount; its formats are one tap away, each with its own
 * answer from the checks.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { ads as R } from '@yuhshi/registers/ads';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Choice, Row, Skeleton, Text, TextField } from '@yuhshi/ui';
import { adProblem, openAd, stateKey, usd, type AdState, type AdView, type Campaign } from '../ads';
import type { SecondPerson } from '../bring';
import { openTeam } from '../business';
import { useApp } from '../context';
import { isolate } from '../text-breaks';
import { centsOf } from '../screens/MarketSell';
import type { Navigate } from '../screens/Shell';
import { AppSheet } from './AppSheet';
import { Padded, Section } from './Chrome';

/** What one ad's formats say together: what needs its maker first, then the best news. */
const together = (all: readonly AdView[]): AdState => (['fix', 'declined', 'running', 'team', 'checking', 'draft', 'ended'] as const).find((s) => all.some((a) => a.state === s)) ?? 'ended';

export function BringCampaign({ c, ads, today, nav, orgId, onSettings, onChanged }: { c: Campaign; ads: AdView[]; today: string; nav: Navigate; orgId: string; onSettings: () => void; onChanged: () => void }) {
  const { w, session } = useApp();
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [days, setDays] = useState(String(R.bring.days[0]));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const views = ads.reduce((n, a) => n + a.results.views, 0);
  const clicks = ads.reduce((n, a) => n + a.results.clicks, 0);
  const all = together(ads);
  // A date that has come, or a pause, says more than the state of its first format.
  const lead = ads.find((a) => a.state === all);
  const add = async () => {
    setBusy(true);
    const r = await session.api.post(`/v1/ads/bring/${c.id}/days`, { days: Number(days) });
    setBusy(false);
    setProblem(adProblem(w, r));
    if (r.ok) { setMore(false); onChanged(); }
  };
  return (
    <View testID={`ads-bring-${c.id}`}>
      <Padded>
        <View style={{ gap: space.sm, paddingVertical: space.md }}>
          <View style={{ gap: space.xxs }}>
            <Text variant="heading.card" accessibilityRole="header" {...({ dir: 'auto' } as object)}>{isolate(c.name)}</Text>
            <Text variant="meta.footnote" tone="secondary">{[c.paused ? w.t('ads.state.paused') : lead ? w.t(stateKey(lead, today)) : null, w.t('ads.aDay', { price: usd(w, c.dailyCents ?? 0) }), w.tn('bring.nFormats', ads.length, { count: w.number(ads.length) })].filter(Boolean).join(' · ')}</Text>
            <Text variant="meta.footnote" tone="secondary">{`${w.tn('ads.views', views, { count: w.number(views) })} · ${w.tn('ads.taps', clicks, { count: w.number(clicks) })}`}</Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button size="sm" variant="secondary" icon="time-capsule" label={w.t('bring.moreDays')} onPress={() => { setProblem(null); setMore(true); }} testID={`ads-bring-days-${c.id}`} />
            <Button size="sm" variant="ghost" icon="settings" label={w.t('ads.campaignSettings')} onPress={onSettings} testID={`ads-campaign-edit-${c.id}`} />
          </View>
        </View>
      </Padded>
      <Section>
        {open ? ads.map((a) => <Row key={a.id} title={w.t(`ads.format.${a.format}`)} detail={`${w.t(stateKey(a, today))} · ${w.tn('ads.taps', a.results.clicks, { count: w.number(a.results.clicks) })}`} onPress={() => openAd(nav, orgId, a.id)} testID={`ad-row-${a.id}`} />) : null}
        <Row action icon={open ? 'collapse' : 'expand'} title={w.t(open ? 'bring.formatsHide' : 'bring.formatsShow')} onPress={() => setOpen(!open)} testID={`ads-bring-formats-${c.id}`} />
      </Section>
      <AppSheet open={more} title={w.t('bring.moreDays')} onClose={() => setMore(false)} footer={<Button fullWidth label={w.t('bring.addDays')} loading={busy} onPress={() => void add()} testID="ads-bring-days-add" />} testID="ads-bring-days">
        <View style={{ gap: space.md }}>
          <Choice flush label={w.t('bring.howLong')} layout="list" order={{ fixed: 'amounts' }} value={days} onChange={setDays} options={R.bring.days.map((d) => ({ value: String(d), label: w.tn('bring.nDays', d, { count: w.number(d) }) }))} testID="ads-bring-days-choice" />
          <Text variant="body.secondary" tone="secondary">{w.t('bring.moreDaysCost', { price: usd(w, (c.dailyCents ?? 0) * Number(days)) })}</Text>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ads-bring-days-problem" /> : null}
        </View>
      </AppSheet>
    </View>
  );
}

/** A second person for a big daily amount: the owner's choice, off at the start. `at` asks again after a change. */
export function SecondPart({ orgId, at, nav }: { orgId: string; at: unknown; nav: Navigate }) {
  const { w, session } = useApp();
  const [s, setS] = useState<SecondPerson | null>(null);
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState<'off' | 'on'>('off');
  const [from, setFrom] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const r = await session.api.get<{ second: SecondPerson }>(`/v1/ads/second?org=${orgId}`);
    setFailed(!r.ok);
    if (r.ok) setS(r.data.second);
  }, [session, orgId]);
  useEffect(() => void load(), [load, at]);
  const say = async (what: string, go: () => ReturnType<typeof session.api.post<{ second: SecondPerson }>>) => {
    setBusy(what);
    const r = await go();
    setBusy(null);
    setProblem(adProblem(w, r));
    if (r.ok) setS(r.data.second);
    else if (what !== 'save') void load();
    return r.ok;
  };
  if (!s) return failed ? <Section><Row action icon="friends" title={w.t('second.title')} detail={w.t('common.tryAgain')} onPress={() => void load()} testID="ads-second-failed" /></Section> : <Skeleton shape="list" rows={1} />;
  const cents = centsOf(from);
  const range = w.t('ads.amountRange', { low: usd(w, R.second.fromMin), high: usd(w, R.second.fromMax) });
  const wrong = on === 'on' && !!from.trim() && (cents === null || cents < R.second.fromMin || cents > R.second.fromMax);
  const answer = (yes: boolean) => void say(yes ? 'yes' : 'no', () => session.api.post<{ second: SecondPerson }>('/v1/ads/second/answer', { org: orgId, yes, cents: s.ask!.cents }));
  const show = () => { setOn(s.fromCents === null ? 'off' : 'on'); setFrom(s.fromCents === null ? '' : String(s.fromCents / 100)); setProblem(null); setOpen(true); };
  return (
    <>
      {s.ask || s.over ? (
        <Padded>
          <View style={{ gap: space.sm }} testID="ads-second-now">
            <Banner tone="info" icon="friends" message={s.ask ? s.ask.mine ? w.t('second.asked', { limit: usd(w, s.limitCents!) }) : w.t(s.ask.by ? 'second.asks' : 'second.asksSomeone', { name: isolate(s.ask.by ?? ''), price: usd(w, s.ask.cents), limit: usd(w, s.limitCents!) }) : w.t('second.over', { total: usd(w, s.totalCents), limit: usd(w, s.limitCents!) })} testID="ads-second-banner" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {s.ask?.mayAnswer ? <Button size="sm" label={w.t('second.yes', { price: usd(w, s.ask.cents) })} loading={busy === 'yes'} onPress={() => answer(true)} testID="ads-second-yes" /> : null}
              {s.ask ? <Button size="sm" variant="secondary" label={w.t(s.ask.mine ? 'second.takeBack' : 'second.no')} loading={busy === 'no'} onPress={() => answer(false)} testID="ads-second-no" />
                : s.others ? <Button size="sm" label={w.t('second.ask')} loading={busy === 'ask'} onPress={() => void say('ask', () => session.api.post<{ second: SecondPerson }>('/v1/ads/second/ask', { org: orgId }))} testID="ads-second-ask" />
                  : <Button size="sm" variant="secondary" label={w.t('second.team')} onPress={() => openTeam(nav, orgId)} testID="ads-second-team" />}
            </View>
            {s.ask && !s.ask.mine && !s.ask.mayAnswer ? <Text variant="body.secondary" tone="secondary">{w.t('second.notYou')}</Text> : null}
            {problem && !open ? <Banner tone="warning" icon="failed" message={problem} testID="ads-second-problem" /> : null}
          </View>
        </Padded>
      ) : null}
      <Section>
        {s.mayChoose ? <Row action icon="friends" title={w.t('second.title')} detail={s.fromCents === null ? w.t('second.off') : w.t('second.from', { price: usd(w, s.fromCents) })} onPress={show} testID="ads-second" />
          : s.fromCents !== null ? <Row icon="friends" title={w.t('second.title')} detail={w.t('second.from', { price: usd(w, s.fromCents) })} testID="ads-second" /> : null}
      </Section>
      <AppSheet open={open} title={w.t('second.title')} onClose={() => setOpen(false)} testID="ads-second-sheet"
        footer={!s.others && on === 'on' ? <Button fullWidth label={w.t('second.team')} onPress={() => { setOpen(false); openTeam(nav, orgId); }} testID="ads-second-team-open" />
          : <Button fullWidth label={w.t('second.save')} loading={busy === 'save'} needs={[(on === 'on' && (!cents || wrong)) && { say: w.t('need.amount'), field: 'ads-second-amount' }]} onPress={() => void say('save', () => session.api.put<{ second: SecondPerson }>('/v1/ads/second', { org: orgId, fromCents: on === 'on' ? cents : null })).then((ok) => ok && setOpen(false))} testID="ads-second-save" />}>
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('second.how')}</Text>
          <Choice<'off' | 'on'> flush label={w.t('second.title')} layout="list" order={{ fixed: 'pairs' }} value={on} onChange={setOn} options={[{ value: 'off', label: w.t('second.offChoice') }, { value: 'on', label: w.t('second.onChoice') }]} testID="ads-second-choice" />
          {on === 'on' ? s.others ? <TextField label={w.t('second.amount')} value={from} onChangeText={setFrom} keyboardType="decimal-pad" maxLength={8} {...(wrong ? { error: range } : { hint: range })} testID="ads-second-amount" /> : <Banner tone="info" icon="friends" message={w.t('second.noOthers')} testID="ads-second-nobody" /> : null}
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="ads-second-said" /> : null}
        </View>
      </AppSheet>
    </>
  );
}
