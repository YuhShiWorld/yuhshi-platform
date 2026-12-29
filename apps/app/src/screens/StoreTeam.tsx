/**
 * Apps for the people in a business (registers/store.v1.json team): the list an owner or admin keeps, and one app's sheet
 * where it is allowed or marked as not for work and the owner pays for places. It shows how many places are taken, never
 * by whom, and what they cost only to the owner; the checkout shows the whole price before anything is paid.
 */
import { useCallback, useEffect, useState } from 'react';
import { Keyboard, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { plainDigits } from '@yuhshi/registers/market';
import { store as S, teamItemId } from '@yuhshi/registers/store';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Choice, EmptyState, Row, Skeleton, Text, TextField } from '@yuhshi/ui';
import { orgToShow, type OrgLine } from '../business';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { AppIcon } from '../components/StoreParts';
import { useApp } from '../context';
import { isolate, useSay } from '../market';
import { buy } from '../pay';
import { appName, openApp, storeProblem, type TeamApp } from '../store';
import type { Navigate } from './Shell';
import { need, needWords } from '../needs';

type One = { item: TeamApp; role: string; plan: boolean };
type State = NonNullable<TeamApp['state']> | 'none';

/** YuhBusiness › Apps for the team. */
export function BusinessApps({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [org, setOrg] = useState<OrgLine | null>(null);
  const [all, setAll] = useState<{ items: TeamApp[]; plan: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const load = useCallback(async () => {
    const list = await session.api.get<{ orgs: OrgLine[] }>('/v1/orgs');
    if (!list.ok) return setProblem(storeProblem(w, list));
    // The business that is open, or else the first one this person can choose for.
    const may = list.data.orgs.filter((o) => !o.asked && o.role !== 'member');
    const id = orgToShow(may);
    setOrg(may.find((o) => o.id === id) ?? null);
    if (!id) return setAll({ items: [], plan: true });
    const r = await session.api.get<{ items: TeamApp[]; plan: boolean }>(`/v1/store/teams/${id}`);
    if (!r.ok) return setProblem(storeProblem(w, r));
    setProblem(null);
    setAll(r.data);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  const says = (a: TeamApp) => [w.t(`store.team.state.${a.state ?? 'none'}` as WordKey), a.free || a.state !== 'allowed' ? null : placesWords(w, a)].filter(Boolean).join(' · ');
  return (
    <Page testID="screen-business.apps">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          {org ? <Text variant="meta.footnote" tone="secondary">{isolate(org.name)}</Text> : null}
          <Text variant="body.secondary" tone="secondary">{w.t('store.team.intro')}</Text>
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="team-apps-problem" /> : null}
          {all && !all.plan ? <Banner tone="info" icon="wallet" message={w.t('store.team.needPlan')} action={{ label: w.t('store.team.seePlans'), onPress: () => nav.open('business.team') }} testID="team-apps-plan" /> : null}
          {!all && !problem ? <Skeleton shape="list" rows={3} /> : null}
        </View>
      </Padded>
      {all?.items.length ? (
        <Section hint={w.t('store.team.private')}>
          {all.items.map((a) => <Row key={a.id} leading={<AppIcon app={a} />} title={appName(a)} detail={says(a)} action onPress={() => setChosen(a.id)} testID={`team-app-${a.id}`} />)}
        </Section>
      ) : null}
      {all && !all.items.length ? <EmptyState kind="first-use" icon="market" title={w.t('store.team.none')} body={w.t('store.team.noneBody')} action={{ label: w.t('store.browse'), onPress: () => nav.open('discover.market') }} testID="team-apps-none" /> : null}
      {all?.items.length ? <Padded><View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="market" label={w.t('store.browse')} onPress={() => nav.open('discover.market')} testID="team-apps-browse" /></View></Padded> : null}
      {org && chosen ? <TeamAppSheet org={org} appId={chosen} nav={nav} page onClose={() => { setChosen(null); void load(); }} /> : null}
    </Page>
  );
}

const placesWords = (w: ReturnType<typeof useApp>['w'], a: TeamApp) => (a.places ? w.t('store.team.used', { used: w.number(a.used), n: w.number(a.places) }) : w.t('store.team.noPlaces'));

/** One app for one business: allowed, not for work or neither, and its places. */
export function TeamAppSheet({ org, appId, nav, page = false, onClose }: { org: { id: string; name: string }; appId: string; nav: Navigate; page?: boolean; onClose: () => void }) {
  const { w, session } = useApp();
  const cost = useSay();
  const [one, setOne] = useState<One | null>(null);
  const [note, setNote] = useState<{ words: string; good: boolean } | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState<string | null>(null);
  const path = `/v1/store/teams/${org.id}/apps/${appId}`;
  const load = useCallback(async () => {
    const r = await session.api.get<One>(path);
    if (r.ok) setOne(r.data);
    else setNote({ words: storeProblem(w, r)!, good: false });
  }, [path, session, w]);
  useEffect(() => void load(), [load]);
  const a = one?.item;
  const n = /^\d{1,4}$/.test(text) ? Number(text) : 0;
  const most = S.team.placesMax;
  const wrong = n > most ? w.t('store.team.placesMost', { n: w.number(most) }) : null;
  const day = (at: string) => w.date(at, { day: 'numeric', month: 'short', year: 'numeric' });
  const setState = async (to: State) => {
    if (busy || !one) return;
    setBusy(true);
    setNote(null);
    const r = await session.api.put<One>(path, { state: to === 'none' ? null : to });
    setBusy(false);
    if (r.ok) setOne(r.data);
    else setNote({ words: storeProblem(w, r)!, good: false });
  };
  const pay = async () => {
    // The keyboard goes first, so the checkout has the whole screen.
    Keyboard.dismiss();
    setNote(null);
    const how = await buy({ kind: 'app', id: teamItemId(appId, org.id, n, a!.next!) });
    if (how === 'closed') return;
    setText('');
    if (how === 'waiting') setNote({ words: w.t('store.team.waiting'), good: true });
    await load();
  };
  const back = async (line: string) => {
    setBusy(true);
    const r = await session.api.post(`/v1/store/teams/${org.id}/refund`, { line });
    setBusy(false);
    setSure(null);
    setNote({ words: r.ok ? w.t('store.team.back') : storeProblem(w, r)!, good: r.ok });
    await load();
  };
  const owner = one?.role === 'owner';
  return (
    <AppSheet open title={a ? appName(a) : w.t('store.team.choose')} onClose={onClose} testID="team-app-sheet">
      <View style={{ gap: space.md }}>
        <Text variant="meta.footnote" tone="secondary">{w.t('store.team.for', { business: isolate(org.name) })}</Text>
        {note ? <Banner tone={note.good ? 'success' : 'warning'} icon={note.good ? 'check' : 'failed'} message={note.words} testID="team-app-note" /> : null}
        {!a && !note ? <Skeleton shape="list" rows={3} /> : null}
        {a ? (
          <>
            {!one.plan ? <Banner tone="info" icon="wallet" message={w.t('store.team.needPlan')} action={{ label: w.t('store.team.seePlans'), onPress: () => { onClose(); nav.open('business.team'); } }} testID="team-app-plan" /> : null}
            <Choice flush order={{ fixed: 'scale' }} layout="list" label={w.t('store.team.choose')} value={(a.state ?? 'none') as State} onChange={(s) => void setState(s)} options={[
              { value: 'allowed', label: w.t('store.team.state.allowed'), hint: w.t('store.team.state.allowedHint') },
              { value: 'not-for-work', label: w.t('store.team.state.not-for-work'), hint: w.t('store.team.state.not-for-workHint') },
              { value: 'none', label: w.t('store.team.state.none') },
            ]} testID="team-app-state" />
            {a.state !== 'allowed' ? null : a.free ? <Text variant="body.secondary">{w.t('store.team.freeTeam')}</Text> : (
              <View style={{ gap: space.md }}>
                <Text variant="heading.card" testID="team-app-places">{placesWords(w, a)}</Text>
                <Text variant="body.secondary" tone="secondary">{w.t('store.team.private')}</Text>
                {!owner ? <Text variant="body.secondary">{w.t('store.team.ownerPays')}</Text> : a.price && one.plan ? (
                  <View style={{ gap: space.sm }}>
                    <TextField label={w.t('store.team.places')} hint={`${w.t(a.price.monthly ? 'store.team.eachMonth' : 'store.team.each', { price: cost(a.price.amount, a.price.currency) })}. ${w.t('store.team.placesHint')}`} value={text} onChangeText={(t) => setText(plainDigits(t).replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" inputMode="numeric" {...(wrong ? { error: wrong } : {})} testID="team-app-n" />
                    <Button fullWidth icon="add" label={w.t('store.team.pay')} needs={[needWords(w, n > 0 ? text : '', { label: w.t('store.team.places') }), n > 0 && need(wrong === null, wrong ?? '')]} onPress={() => void pay()} testID="team-app-pay" />
                  </View>
                ) : null}
              </View>
            )}
            {a.lines?.map((l) => (
              <Card key={l.id} testID={`team-line-${l.id}`}>
                <View style={{ gap: space.sm }}>
                  <Text variant="body.primary">{w.tn('store.team.placesN', l.places, { count: w.number(l.places) })}</Text>
                  <Text variant="body.secondary" tone="secondary">{l.until ? w.t(l.ended ? 'store.team.lineEnded' : 'store.team.lineUntil', { day: day(l.until) }) : w.t('store.team.lineOnce')}</Text>
                  {sure === l.id ? (
                    <View style={{ gap: space.sm }} accessibilityLiveRegion="polite">
                      <Text variant="body.primary">{w.t('store.team.askBackSure')}</Text>
                      <Button fullWidth variant="destructive" icon="undo" label={w.t('store.team.askBack')} loading={busy} onPress={() => void back(l.id)} testID="team-line-back-yes" />
                      <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setSure(null)} testID="team-line-back-no" />
                    </View>
                  ) : l.refundUntil ? (
                    <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="undo" label={w.t('store.team.askBack')} onPress={() => setSure(l.id)} testID="team-line-back" /></View>
                  ) : null}
                </View>
              </Card>
            ))}
            {page ? <Button fullWidth variant="secondary" label={w.t('store.seePage')} onPress={() => { onClose(); openApp(nav, a.id); }} testID="team-app-page" /> : null}
          </>
        ) : null}
      </View>
    </AppSheet>
  );
}
