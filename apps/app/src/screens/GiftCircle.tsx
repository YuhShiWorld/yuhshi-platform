/**
 * One Gift Circle (registers/gift-circles.v1.json): the gift, who it is for and why, who is in, and putting in a part with
 * YuhPoints or in the one checkout. How full it is shows in words and quarters; who gave how much shows nowhere.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { circleSaleId } from '@yuhshi/registers/gift-circles';
import { gift as giftById } from '@yuhshi/registers/gifts';
import { formatMoney } from '@yuhshi/registers';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Choice, Row, Skeleton, Text } from '@yuhshi/ui';
import type { ApiResult } from '../api';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { GiftRing } from '../components/GiftRing';
import { PeoplePick } from '../components/PeoplePick';
import { useApp } from '../context';
import { chosenCircle, circleProblem, nameLine, nameOf, progressWords, reasonWords, type CircleView, type Person } from '../gift-circles';
import { buy } from '../pay';
import { asPrice } from '../price-words';
import { breakable, isolate } from '../text-breaks';
import type { Navigate } from './Shell';
import { need, needChoice } from '../needs';

type Sure = 'back' | 'leave' | 'end';
export function GiftCircle({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const id = chosenCircle();
  const [c, setCircle] = useState<CircleView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [n, setN] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [sure, setSure] = useState<Sure | null>(null);
  const [friends, setFriends] = useState<Person[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [ask, setAsk] = useState<string[]>([]);
  const load = useCallback(async () => {
    if (!id) return setProblem(w.t('circle.gone'));
    const r = await session.api.get<{ circle: CircleView }>(`/v1/gift-circles/${id}`);
    if (r.ok) setCircle(r.data.circle);
    setProblem(r.ok ? null : r.kind === 'offline' ? w.t('circle.offline') : w.t('circle.gone'));
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  if (!c)
    return (
      <Page testID="screen-profile.gift-circle">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('circle.title'), onPress: () => nav.open('profile.gift-circles') }} testID="circle-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const open = c.state === 'open';
  const chosen = c.choices.find((x) => String(x.n) === n) ?? c.choices[0] ?? null;
  const money = (minor: number) => asPrice(formatMoney(minor, c.currency, w.lang as never));
  const run = async (what: string, call: () => Promise<ApiResult<{ circle?: CircleView; needsConfirm?: boolean; points?: number }>>, words: string | null) => {
    setBusy(what);
    setDone(null);
    const r = await call();
    setBusy(null);
    setProblem(circleProblem(w, r));
    if (!r.ok) return void load().then(() => setProblem(circleProblem(w, r)));
    if (r.data.needsConfirm) return setConfirm(r.data.points ?? 0);
    setConfirm(null);
    setSure(null);
    if (r.data.circle) {
      setCircle(r.data.circle);
      setN(null);
      setDone(r.data.circle.state === 'given' && what === 'put' ? w.t('circle.givenNow', { name: nameOf(w, c.receiver) }) : words);
    }
  };
  const put = (yes = false) => void run('put', () => session.api.post(`/v1/gift-circles/${c.id}/put`, { parts: chosen!.n, ...(yes ? { confirm: true } : {}) }), w.t('circle.putDone'));
  const pay = async () => {
    const how = await buy({ kind: 'gift', id: circleSaleId(c.id, chosen!.n) });
    if (how === 'closed') return void load();
    await load();
    setN(null);
    setDone(w.t(how === 'paid' ? 'circle.putDone' : 'giftShop.paidSoon'));
  };
  const act = (did: Sure) => void run(did, async () => {
    const r = await session.api.post<{ circle?: CircleView }>(`/v1/gift-circles/${c.id}`, { did });
    if (r.ok && did === 'leave') nav.back();
    return r;
  }, w.t(did === 'back' ? 'circle.backDone' : 'circle.endDone'));
  const more = () => {
    setAsk([]);
    setAsking(true);
    if (!friends) void session.api.get<{ friends: Person[] }>('/v1/gift-circles/people').then((r) => (r.ok ? setFriends(r.data.friends) : setProblem(circleProblem(w, r))));
  };
  const known = new Set([...(c.people ?? []), ...(c.asked ?? [])].map((p) => p.userId));
  const left = (friends ?? []).filter((p) => !known.has(p.userId) && p.userId !== c.receiver?.userId);
  const short = !!chosen && c.balance < chosen.points;

  return (
    <Page testID="screen-profile.gift-circle">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.lg }}>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="circle-problem" /> : done ? <Banner tone="success" icon="check" message={done} testID="circle-done" /> : null}
          <View style={{ alignItems: 'center', gap: space.sm }}>
            <GiftRing gift={c.gift} progress={c.state === 'given' ? 'full' : c.progress} />
            <Text variant="heading.section" align="center" accessibilityRole="header">{w.t('circle.giftFor', { gift: isolate(giftById(c.gift).name), name: nameOf(w, c.receiver) })}</Text>
            <Text variant="body.primary" align="center">{reasonWords(w, c.reason)}</Text>
            <Text variant="body.secondary" tone="secondary" align="center" testID="circle-state">{open ? [progressWords(w, c.progress), w.t('circle.until', { date: w.date(c.endsAt, { day: 'numeric', month: 'short' }) })].join(' · ') : c.state === 'given' ? w.t('circle.wasGiven') : w.t('circle.wasEnded')}</Text>
          </View>
          {open && !c.joined && !c.yours ? <Text variant="body.primary" testID="circle-asks">{w.t('circle.asksYou', { name: nameOf(w, c.starter) })}</Text> : null}
          {open && chosen ? (
            <View style={{ gap: space.md }}>
              <Choice flush order={{ fixed: 'amounts' }} layout="list" label={w.t('circle.yourPart')} value={String(chosen.n)} onChange={(v) => { setN(v); setConfirm(null); }} options={c.choices.map((x) => ({ value: String(x.n), label: w.tn('circle.partsN', x.n, { count: w.number(x.n) }), hint: [w.tn('circle.points', x.points, { count: w.number(x.points) }), ...(x.amountMinor === null ? [] : [money(x.amountMinor)])].join(' · ') }))} testID="circle-put-parts" />
              <View style={{ gap: space.sm }}>
                <Button fullWidth icon="rail-gift" label={confirm !== null ? w.t('circle.putSure', { points: w.number(confirm) }) : w.t('circle.putPoints', { points: w.number(chosen.points) })} needs={[need(!(short), w.t('need.points'))]} loading={busy === 'put'} onPress={() => put(confirm !== null)} testID="circle-put" />
                {short ? <Text variant="meta.footnote" tone="secondary" align="center" testID="circle-short">{w.t('gifts.youHave', { points: w.number(c.balance) })}</Text> : null}
                {chosen.amountMinor === null ? <Text variant="meta.footnote" tone="secondary" align="center" testID="circle-points-only">{w.t('circle.pointsOnly')}</Text> : <Button fullWidth variant="secondary" icon="lock" label={w.t('circle.putMoney', { price: money(chosen.amountMinor) })} onPress={() => void pay()} testID="circle-pay" />}
              </View>
              <Text variant="meta.footnote" tone="secondary">{w.t('circle.rule')}</Text>
            </View>
          ) : open ? <Text variant="body.secondary" tone="secondary" align="center" testID="circle-no-more">{w.t('circle.noMore')}</Text> : null}
        </View>
      </Padded>
      {c.mine ? (
        <Section title={w.t('circle.yours')} hint={w.t('circle.onlyYou')}>
          <Row icon="rail-gift" title={w.tn('circle.partsN', c.mine, { count: w.number(c.mine) })} {...(open ? { detail: w.t('circle.takeBack'), action: true, onPress: () => setSure('back') } : {})} testID="circle-mine" />
        </Section>
      ) : null}
      <Section title={w.t('circle.people')}>
        {c.people.map((p) => <Row key={p.userId} icon="friends" title={nameLine(w, p)} {...(p.displayName && p.username ? { detail: isolate(breakable(`@${p.username}`)) } : {})} testID={`circle-in-${p.userId}`} />)}
        {(c.asked ?? []).map((p) => <Row key={p.userId} icon="pending" title={nameLine(w, p)} detail={w.t('circle.wasAsked')} testID={`circle-asked-${p.userId}`} />)}
        {open && c.yours && (c.mayAsk ?? 0) > 0 ? <Row icon="add" title={w.t('circle.askMore')} action onPress={more} testID="circle-more" /> : null}
      </Section>
      {open ? (
        <Section>
          {c.yours ? <Row danger action icon="close" title={w.t('circle.end')} onPress={() => setSure('end')} testID="circle-end" /> : <Row danger action icon="close" title={w.t(c.joined ? 'circle.leave' : 'circle.no')} onPress={() => (c.mine ? setSure('leave') : act('leave'))} testID="circle-leave" />}
        </Section>
      ) : null}
      <AppSheet
        open={sure !== null}
        title={w.t(sure === 'end' ? 'circle.end' : sure === 'leave' ? 'circle.leave' : 'circle.takeBack')}
        onClose={() => setSure(null)}
        footer={
          <View style={{ gap: space.sm }}>
            <Button fullWidth variant="destructive" label={w.t(sure === 'end' ? 'circle.end' : sure === 'leave' ? 'circle.leave' : 'circle.takeBack')} loading={busy === sure && busy !== null} onPress={() => sure && act(sure)} testID="circle-sure" />
            <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => setSure(null)} testID="circle-unsure" />
          </View>
        }
        testID="circle-sure-sheet"
      >
        <Text variant="body.primary">{w.t(sure === 'end' ? 'circle.endSure' : 'circle.backSure')}</Text>
      </AppSheet>
      <AppSheet open={asking} title={w.t('circle.askWho')} onClose={() => setAsking(false)} footer={left.length ? <Button fullWidth label={w.t('circle.askThem')} needs={[needChoice(w, ask.length)]} loading={busy === 'ask'} onPress={() => void run('ask', () => session.api.post(`/v1/gift-circles/${c.id}/ask`, { ids: ask }), w.t('circle.askedNow')).then(() => setAsking(false))} testID="circle-ask-send" /> : undefined} testID="circle-ask-sheet">
        {!friends ? <Skeleton shape="list" /> : left.length ? (
          <PeoplePick people={left} chosen={ask} most={c.mayAsk ?? 0} onPick={(p) => setAsk((a) => (a.includes(p.userId) ? a.filter((x) => x !== p.userId) : [...a, p.userId]))} testID="circle-ask" />
        ) : <Text variant="body.primary" testID="circle-no-friends">{w.t('circle.allAsked')}</Text>}
      </AppSheet>
    </Page>
  );
}
