/**
 * Bring it to people (registers/ads.v1.json bring; owner, 2026-12-25): one button on what someone made, one sheet, one ad
 * in every format that fits, with one amount a day. It says what it may cost and where it shows before anything is made,
 * and nothing is made until they send it. Mounted once in the shell.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, View } from 'react-native';
import { adMoneyId, ads as R, shapesOf, type AdPlace } from '@yuhshi/registers/ads';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Choice, Row, Skeleton, Text, TextField } from '@yuhshi/ui';
import { adProblem, openAds, usd } from '../ads';
import { bringToPeople, onBring, type Bring, type BringAsk, type BringPlan, type SecondPerson } from '../bring';
import type { OrgLine } from '../business';
import { useApp } from '../context';
import { buy } from '../pay';
import { pickEveryShape } from '../pick-picture';
import { isolate } from '../text-breaks';
import { centsOf } from '../screens/MarketSell';
import type { Navigate } from '../screens/Shell';
import { AppSheet } from './AppSheet';

/** The button itself, the same on everything someone made. */
export function BringButton({ kind, id, title, onBefore }: BringAsk & { /** Closes the sheet it stands in first. */ onBefore?: () => void }) {
  const { w } = useApp();
  return <Button size="sm" variant="secondary" icon="yuh-ads" label={w.t('bring.button')} onPress={() => { onBefore?.(); bringToPeople({ kind, id, title }); }} testID="bring" />;
}

const PHOTO_SHAPES = shapesOf('photo');
type Said = { field?: string | undefined; message: string } | null;

export function BringHost({ nav }: { nav: Navigate }) {
  const [ask, setAsk] = useState<BringAsk | null>(null);
  useEffect(() => onBring(setAsk), []);
  return ask ? <BringSheet key={`${ask.kind}:${ask.id}`} ask={ask} nav={nav} onClose={() => setAsk(null)} /> : null;
}

/** A question above its answers; the answers say it to a screen reader themselves. */
const Asked = ({ words, children }: { words: string; children: ReactNode }) => <View style={{ gap: space.sm }}><Text variant="label.control" aria-hidden>{words}</Text>{children}</View>;

function BringSheet({ ask, nav, onClose }: { ask: BringAsk; nav: Navigate; onClose: () => void }) {
  const { w, session, country } = useApp();
  const [orgs, setOrgs] = useState<OrgLine[] | null>(null);
  const [org, setOrg] = useState<string | null>(null);
  const [plan, setPlan] = useState<BringPlan | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [other, setOther] = useState('');
  const [days, setDays] = useState(String(R.bring.days[0]));
  const [where, setWhere] = useState<'everywhere' | 'mine'>('everywhere');
  const [photo, setPhoto] = useState<Record<string, string> | null>(null);
  const [headline, setHeadline] = useState('');
  const [words, setWords] = useState('');
  const [said, setSaid] = useState<Said>(null);
  const [busy, setBusy] = useState<'photo' | 'send' | null>(null);
  const [done, setDone] = useState<{ bring: Bring; second: SecondPerson } | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => void (live.current = false); }, []);

  const load = useCallback(async (which: string | null) => {
    setFailed(null);
    let id = which;
    if (!id) {
      const r = await session.api.get<{ orgs: OrgLine[] }>('/v1/orgs');
      if (!live.current) return;
      if (!r.ok) return setFailed(adProblem(w, r));
      const may = r.data.orgs.filter((o) => !o.asked && o.role !== 'member');
      setOrgs(may);
      id = may[0]?.id ?? null;
      if (!id) return;
      setOrg(id);
    }
    setPlan(null);
    const p = await session.api.get<BringPlan>(`/v1/ads/bring?org=${id}&kind=${ask.kind}&id=${encodeURIComponent(ask.id)}`);
    if (!live.current) return;
    if (!p.ok) return setFailed(adProblem(w, p));
    setPlan(p.data);
    setAmount((a) => (a && (a === 'other' || p.data.amounts.includes(Number(a))) ? a : String(p.data.amounts[0])));
    setHeadline((h) => h || p.data.headline);
  }, [session, w, ask]);
  useEffect(() => void load(null), [load]);

  const cents = amount === 'other' ? centsOf(other) : Number(amount) || null;
  const range = plan ? w.t('ads.amountRange', { low: usd(w, plan.leastDaily), high: usd(w, plan.mostDaily) }) : '';
  const wrong = plan && amount === 'other' && other.trim() && (cents === null || cents < plan.leastDaily || cents > plan.mostDaily) ? range : null;
  const err = (k: string) => (said?.field === k ? { error: said.message } : {});
  const areaNames = (all: readonly AdPlace[]) => new Intl.ListFormat(w.lang, { type: 'conjunction' }).format(all.map((p) => w.t(`ads.place.${p}`)));

  const choose = async () => {
    setBusy('photo');
    setSaid(null);
    const got = await pickEveryShape(PHOTO_SHAPES, () => setSaid({ field: 'photo', message: w.t('comments.filesBlocked') }));
    if (!live.current) return;
    setBusy(null);
    if (got && 'wrong' in got) return setSaid({ field: 'photo', message: w.t('turn.photoWrongType') });
    if (got) setPhoto(got as Record<string, string>);
  };
  const send = async () => {
    if (!org || !cents || wrong) return setSaid({ field: 'dailyCents', message: range });
    setBusy('send');
    setSaid(null);
    const made = await session.api.post<{ bring: Bring }>('/v1/ads/bring', { org, thing: { kind: ask.kind, id: ask.id }, dailyCents: cents, days: Number(days), where, lang: w.lang, ...(photo ? { photo: true, headline, words } : {}) });
    if (!made.ok) {
      if (live.current) { setBusy(null); setSaid({ field: made.field, message: adProblem(w, made)! }); }
      return;
    }
    const { bring } = made.data;
    // Whatever stops it on the way, nothing half made is left behind, and what they wrote stays here.
    const stop = async (message: string, field?: string) => {
      await session.api.del(`/v1/ads/bring/${bring.id}`);
      if (live.current) { setBusy(null); setSaid({ field, message }); }
    };
    for (const f of bring.formats) for (const shape of f.shapes) {
      const data = photo?.[shape];
      if (!data) return stop(w.t('turn.photoWrongType'), 'photo');
      const r = await session.api.post<{ status: string }>(`/v1/ads/${f.id}/picture`, { data, shape });
      if (!r.ok) return stop(adProblem(w, r)!, 'photo');
      if (r.data.status === 'refused') return stop(w.t('bring.photoRefused'), 'photo');
    }
    const sent = await session.api.post<{ bring: Bring; second: SecondPerson }>(`/v1/ads/bring/${bring.id}/send`, {});
    if (!sent.ok) return stop(adProblem(w, sent)!, sent.field === 'picture' ? 'photo' : undefined);
    if (live.current) { setBusy(null); setDone(sent.data); }
  };
  const toAds = () => { onClose(); openAds(nav, org!); };
  const noMoney = plan !== null && plan.leftCents < (done?.bring.dailyCents ?? 1);
  const addMoney = () => { onClose(); void buy({ kind: 'ads', id: adMoneyId(org!, Math.min(R.money.addMax, Math.max(R.money.addMin, done!.bring.dailyCents * Number(days)))) }); };

  const footer = done ? (
    <View style={{ gap: space.sm }}>
      {noMoney ? <Button fullWidth label={w.t('ads.addMoney')} onPress={addMoney} testID="bring-money" /> : null}
      <Button fullWidth variant={noMoney ? 'secondary' : 'primary'} label={w.t('bring.openAds')} onPress={toAds} testID="bring-open" />
    </View>
  ) : plan?.going ? <Button fullWidth label={w.t('bring.openAds')} onPress={toAds} testID="bring-open" />
    : plan ? <Button fullWidth label={w.t('bring.send')} loading={busy === 'send'} needs={[(!cents && !wrong) && { say: w.t('need.amount'), field: amount === 'other' ? 'bring-amount-own' : 'bring-amount' }, wrong && { say: wrong, field: 'bring-amount-own' }, (!!photo && !headline.trim()) && { say: w.t('need.headline'), field: 'bring-headline' }, (!!photo && !words.trim()) && { say: w.t('need.words'), field: 'bring-words' }]} disabled={busy !== null} onPress={() => void send()} testID="bring-send" />
      : orgs && !orgs.length ? <Button fullWidth label={w.t('biz.make')} onPress={() => { onClose(); nav.open('business.home'); }} testID="bring-business-make" /> : undefined;

  return (
    <AppSheet open title={w.t('bring.button')} onClose={onClose} footer={footer} testID="bring-sheet">
      {failed ? <Banner tone="info" icon="offline" message={failed} action={{ label: w.t('common.tryAgain'), onPress: () => void load(org) }} testID="bring-failed" />
        : orgs && !orgs.length ? <Text variant="body.primary" testID="bring-no-business">{w.t('bring.noBusiness')}</Text>
          : !plan ? <Skeleton shape="list" rows={3} />
            : done ? (
              <View style={{ gap: space.md }} accessibilityLiveRegion="polite" testID="bring-done">
                <Text variant="heading.card" accessibilityRole="header">{w.t(done.bring.state === 'running' ? 'bring.doneRunning' : done.bring.state === 'fix' ? 'bring.doneFix' : 'bring.done')}</Text>
                <Text variant="body.primary">{w.t(done.bring.state === 'running' ? 'bring.doneRunningBody' : done.bring.state === 'fix' ? 'bring.doneFixBody' : 'bring.doneBody', { hours: w.number(R.teamHours) })}</Text>
                {noMoney ? <Banner tone="info" icon="wallet" message={w.t('bring.needMoney')} testID="bring-need-money" /> : null}
                {done.second.over ? <Banner tone="info" icon="friends" message={w.t('second.over', { total: usd(w, done.second.totalCents), limit: usd(w, done.second.limitCents!) })} testID="bring-second" /> : null}
              </View>
            ) : plan.going ? (
              <View style={{ gap: space.md }} testID="bring-going">
                <Text variant="body.primary">{w.t('bring.going')}</Text>
                <Text variant="body.secondary" tone="secondary">{[w.t(`ads.state.${plan.going.paused ? 'paused' : plan.going.state}`), w.t('ads.aDay', { price: usd(w, plan.going.dailyCents) }), w.tn('ads.taps', plan.going.results.clicks, { count: w.number(plan.going.results.clicks) })].join(' · ')}</Text>
              </View>
            ) : (
              <View style={{ gap: space.lg }}>
                <View style={{ gap: space.xs }}>
                  <Text variant="heading.card" accessibilityRole="header" {...({ dir: 'auto' } as object)} testID="bring-thing">{isolate(plan.title || ask.title)}</Text>
                  <Text variant="body.secondary" tone="secondary">{w.t('bring.lead')}</Text>
                </View>
                {said && !['dailyCents', 'photo', 'headline', 'words'].includes(said.field ?? '') ? <Banner tone="warning" icon="failed" message={said.message} testID="bring-problem" /> : null}
                {orgs && orgs.length > 1 ? <Asked words={w.t('bring.business')}><Choice flush label={w.t('bring.business')} value={org!} onChange={(o) => { setOrg(o); void load(o); }} options={orgs.map((o) => ({ value: o.id, label: isolate(o.name) }))} testID="bring-org" /></Asked> : null}
                <Asked words={w.t('bring.perDay')}>
                  <Choice flush label={w.t('bring.perDay')} order={{ fixed: 'amounts' }} value={amount} onChange={(a) => { setAmount(a); setSaid(null); }} options={[...plan.amounts.map((c) => ({ value: String(c), label: usd(w, c) })), { value: 'other', label: w.t('ads.otherAmount') }]} testID="bring-amount" />
                  {amount === 'other' ? <TextField label={w.t('ads.amountDollars')} value={other} onChangeText={setOther} keyboardType="decimal-pad" maxLength={8} {...(wrong ? { error: wrong } : { hint: range })} {...err('dailyCents')} testID="bring-amount-own" /> : null}
                </Asked>
                <Asked words={w.t('bring.howLong')}><Choice flush label={w.t('bring.howLong')} order={{ fixed: 'amounts' }} value={days} onChange={setDays} options={R.bring.days.map((d) => ({ value: String(d), label: w.tn('bring.nDays', d, { count: w.number(d) }) }))} testID="bring-days" /></Asked>
                {country ? <Asked words={w.t('bring.where')}><Choice flush label={w.t('bring.where')} order={{ fixed: 'scale' }} value={where} onChange={setWhere} options={[{ value: 'everywhere', label: w.t('bring.everywhere') }, { value: 'mine', label: w.t('bring.mine', { country: w.country(country) }) }]} testID="bring-where" /></Asked> : null}
                <View style={{ gap: space.sm }} testID="bring-areas">
                  <Text variant="label.control" accessibilityRole="header">{w.t('bring.showsIn')}</Text>
                  {(photo ? [...plan.own.areas, ...plan.photo.areas] : plan.own.areas).map((p) => (
                    <View key={p} accessible style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
                      <Text variant="body.primary">{w.t(`ads.place.${p}`)}</Text>
                      <Text variant="body.secondary" tone="secondary">{plan.areas[p] ? w.t('bring.areaDay', { n: w.number(plan.areas[p]!) }) : w.t('bring.areaEarly')}</Text>
                    </View>
                  ))}
                  <Text variant="meta.footnote" tone="secondary">{w.t('bring.areaHow')}</Text>
                </View>
                {plan.photo.areas.length ? photo ? (
                  <View style={{ gap: space.md }} testID="bring-photo-part">
                    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.md }}>
                      <Image source={{ uri: `data:image/jpeg;base64,${photo['1:1']}` }} accessibilityLabel={w.t('bring.photo')} style={{ width: space.giant, height: space.giant, borderRadius: parts.card.radius }} />
                      <Button size="sm" variant="secondary" icon="photo" label={w.t('ads.changePicture')} loading={busy === 'photo'} onPress={() => void choose()} testID="bring-photo" />
                      <Button size="sm" variant="ghost" icon="close" label={w.t('bring.noPhoto')} onPress={() => { setPhoto(null); setSaid(null); }} testID="bring-photo-out" />
                    </View>
                    <TextField label={w.t('ads.f.headline')} value={headline} onChangeText={setHeadline} maxLength={40} counter {...err('headline')} testID="bring-headline" />
                    <TextField label={w.t('ads.f.words')} value={words} onChangeText={setWords} maxLength={R.bring.wordsMax} counter multiline numberOfLines={2} {...err('words')} testID="bring-words" />
                  </View>
                ) : (
                  <Row icon="photo" action title={w.t('bring.addPhoto')} detail={w.t('bring.addPhotoHint', { areas: areaNames(plan.photo.areas) })} onPress={() => void choose()} testID="bring-photo" />
                ) : null}
                {said?.field === 'photo' ? <Banner tone="warning" icon="failed" message={said.message} testID="bring-photo-problem" /> : null}
                <Card testID="bring-cost">
                  <View style={{ gap: space.xs }}>
                    <Text variant="heading.card">{w.t('bring.total', { price: usd(w, (cents ?? 0) * Number(days)) })}</Text>
                    <Text variant="body.secondary" tone="secondary">{w.t('bring.tap', { low: usd(w, plan.tap.low), high: usd(w, plan.tap.high) })}</Text>
                  </View>
                </Card>
              </View>
            )}
    </AppSheet>
  );
}
