/**
 * The team of a business (registers/business.v1.json): who is in it, its seats and its YuhOrg plan. Everyone says yes
 * themselves; a member sees who else is there and never what the plan costs. Prices come from the server, and no plan is
 * pushed: both buttons look the same, nothing counts down and nothing is ticked beforehand.
 */
import { PersonDoor } from '../components/PersonDoor';
import { useCallback, useEffect, useState } from 'react';
import { Keyboard, Linking, View } from 'react-native';
import { ecosystemNames, liveRules, planNames } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { contacts, formatMoney } from '@yuhshi/registers';
import { orgSeatsId, seatRange, type OrgPeriod } from '@yuhshi/registers/business';
import { iconSize, space } from '@yuhshi/tokens';
import { CopyLine, Avatar, Banner, Button, Card, Choice, Icon, Row, Segmented, Skeleton, Text, TextField, threadHue, useTheme } from '@yuhshi/ui';
import { chooseOrg, orgPersonName, orgProblem, type Org, type OrgMember, type OrgPerson, type OrgPlanItem } from '../business';
import type { ApiResult } from '../api';
import { AppSheet } from '../components/AppSheet';
import { CameThrough } from '../components/CameThrough';
import { Padded, Page, Section } from '../components/Chrome';
import { withConfirm } from '../components/Confirm';
import { useCopyOf } from '../components/CopySecret';
import { useApp } from '../context';
import { buy } from '../pay';
import { asPrice } from '../price-words';
import { breakable, isolate } from '../text-breaks';
import { useOrg } from './Business';
import type { Navigate } from './Shell';
import { need, needChange } from '../needs';

type Plans = { items: OrgPlanItem[]; currency: string };
type Sheet = { kind: 'ask' | 'seats' | 'leave' | 'close' } | { kind: 'person' | 'out' | 'hand'; person: OrgMember } | null;
const ENTERPRISE = contacts.contacts.find((c) => c.id === 'enterprise')!.address;

export function BusinessTeam({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const copyOf = useCopyOf();
  const { orgs, org, setOrg, problem, setProblem, load } = useOrg();
  const [plans, setPlans] = useState<Plans | null>(null);
  const [period, setPeriod] = useState<OrgPeriod>('monthly');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [busy, setBusy] = useState(false);
  const owner = org?.role === 'owner';
  const id = org?.id;
  const loadPlans = useCallback(async () => {
    if (!owner || !id) return setPlans(null);
    const r = await session.api.get<Plans>(`/v1/orgs/${id}/plans`);
    if (r.ok) setPlans(r.data);
    else setProblem(orgProblem(w, r));
  }, [owner, id, session, setProblem, w]);
  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  if (!orgs || !org)
    return (
      <Page testID="screen-business.team">
        <Padded>
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="team-problem" /> : orgs ? (
            <View style={{ gap: space.md, paddingTop: space.md, alignItems: 'flex-start' }}>
              <Text variant="body.primary">{w.t('biz.none')}</Text>
              <Button size="sm" label="YuhBusiness" onPress={() => nav.open('business.home')} testID="team-home" />
            </View>
          ) : <Skeleton shape="record" />}
        </Padded>
      </Page>
    );

  const act = async (run: () => Promise<ApiResult<Org>>) => {
    setBusy(true);
    const r = await run();
    setBusy(false);
    if (!r.ok && r.code === 'confirmNeeded') return;
    setSheet(null);
    setProblem(orgProblem(w, r));
    if (r.ok) setOrg(r.data);
    void loadPlans();
  };
  const gone = async (run: () => Promise<ApiResult<unknown>>) => {
    setBusy(true);
    const r = await run();
    setBusy(false);
    if (!r.ok) return r.code === 'confirmNeeded' ? undefined : (setSheet(null), setProblem(orgProblem(w, r)));
    chooseOrg(null);
    nav.back();
  };
  const pay = async (item: string) => {
    setSheet(null);
    await buy({ kind: 'org', id: item });
    await load();
    void loadPlans();
  };
  const plan = org.plan;
  const canAsk = org.role !== 'member' && plan !== null && org.used < Math.min(plan.seats, org.seatsNext);
  const mayTouch = (p: OrgMember) => p.role !== 'owner' && (owner || (org.role === 'admin' && p.role === 'member'));
  const shown = plans?.items.filter((i) => i.period === period) ?? [];

  return (
    <Page testID="screen-business.team">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          <Card testID="team-now">
            <View style={{ gap: space.xs }}>
              <Text variant="meta.footnote" tone="secondary">{isolate(org.name)}</Text>
              <Text variant="heading.section">{plan ? planNames.org[plan.tier] : w.t('biz.noPlan')}</Text>
              <Text variant="body.secondary" tone="secondary" testID="team-status">
                {!plan ? w.t(owner ? 'biz.planNeeded' : 'biz.memberNoPlan') : owner && plan.endsAt ? w.t('biz.paidUntil', { date: w.date(plan.endsAt) }) : w.t('biz.memberSeat')}
              </Text>
              {plan && owner ? <Text variant="body.secondary" tone="secondary" testID="team-seats">{w.t('biz.seatsUsed', { used: w.number(org.used), n: w.number(plan.seats) })}</Text> : null}
              {plan?.laterSeats && plan.laterFrom ? <Text variant="body.secondary" tone="secondary" testID="team-later">{w.tn('biz.laterSeats', plan.laterSeats, { count: w.number(plan.laterSeats), date: w.date(plan.laterFrom) })}</Text> : plan && owner && org.seatsNext < plan.seats ? <Text variant="body.secondary" tone="secondary" testID="team-next">{w.tn('biz.nextSeats', org.seatsNext, { count: w.number(org.seatsNext) })}</Text> : null}
              {owner ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingTop: space.xs }}>
                  <Button size="sm" variant="secondary" label={w.t('biz.changeSeats')} onPress={() => setSheet({ kind: 'seats' })} testID="team-change-seats" />
                  {plan ? <Button size="sm" variant="secondary" label={w.t('paying.title')} onPress={() => nav.open('profile.paying')} testID="team-paying" /> : null}
                </View>
              ) : null}
            </View>
          </Card>
          {owner ? <CameThrough org={org.id} /> : null}
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="team-problem" /> : null}
        </View>
      </Padded>

      <Section title={w.t('biz.people')} hint={w.t('biz.peopleHint')}>
        {org.people.map((p) => (
          <Row
            key={p.userId}
            leading={<PersonDoor person={p} inside><Avatar name={p.displayName ?? p.username ?? '?'} hue={threadHue(p.userId)} /></PersonDoor>}
            title={orgPersonName(w, p)}
            detail={p.state === 'invited' ? w.t('plans.asked') : w.t(`biz.role.${p.role}` as WordKey)}
            {...(mayTouch(p) ? { action: true, onPress: () => setSheet({ kind: p.state === 'invited' ? 'out' : 'person', person: p }), accessibilityHint: w.t('biz.personHint') } : {})}
            testID={`team-person-${p.userId}`}
          />
        ))}
        {canAsk ? <Row icon="add" title={w.t('plans.ask')} action onPress={() => setSheet({ kind: 'ask' })} testID="team-ask" /> : null}
      </Section>

      {owner ? (
        <Padded>
          <View style={{ gap: space.md }}>
            <Text variant="heading.section" accessibilityRole="header">{w.t(plan ? 'biz.plansKeep' : 'biz.plansTitle')}</Text>
            <Segmented label={w.t('plans.period')} showLabel={false} value={period} onChange={setPeriod} options={[{ value: 'monthly', label: w.t('plans.monthly') }, { value: 'yearly', label: w.t('plans.yearly') }]} testID="team-period" />
            {plans ? shown.map((i) => <PlanCard key={i.id} item={i} currency={plans.currency} seats={org.seatsNext} now={plan?.tier === i.tier && plan.period === i.period} onGet={() => void pay(i.id)} onSeats={() => setSheet({ kind: 'seats' })} />) : <Skeleton shape="record" />}
            <Card testID="team-enterprise">
              <View style={{ gap: space.sm }}>
                <Text variant="heading.card" accessibilityRole="header">{planNames.org.enterprise}</Text>
                <Text variant="body.secondary">{w.t('biz.enterprise')}</Text>
                <View style={{ alignItems: 'flex-start' }}>
                  <Button size="sm" variant="secondary" label={w.t('biz.write')} accessibilityLabel={`${w.t('biz.write')}: ${ENTERPRISE}`} onPress={() => void Linking.openURL(`mailto:${ENTERPRISE}`).catch(() => undefined)} testID="team-write" />
                </View>
                <CopyLine copy={copyOf(ENTERPRISE, ENTERPRISE, 'team-copy')}><Text variant="meta.footnote" tone="secondary" selectable>{isolate(ENTERPRISE)}</Text></CopyLine>
              </View>
            </Card>
          </View>
        </Padded>
      ) : null}
      <Section>
        {owner ? <Row icon="delete" danger action title={w.t('biz.close')} onPress={() => setSheet({ kind: 'close' })} testID="team-close" /> : <Row icon="leave" leaving action title={w.t('biz.leave', { business: isolate(org.name) })} onPress={() => setSheet({ kind: 'leave' })} testID="team-leave" />}
      </Section>

      <AskSheet open={sheet?.kind === 'ask'} taken={new Set(org.people.map((p) => p.userId))} onClose={() => setSheet(null)} onAsk={(p) => void act(() => session.api.post<Org>(`/v1/orgs/${org.id}/people`, { userId: p.userId }))} />
      {sheet?.kind === 'seats' ? <SeatsSheet org={org} busy={busy} onClose={() => setSheet(null)} onSet={(n) => void act(() => session.api.put<Org>(`/v1/orgs/${org.id}/seats`, { seats: n }))} onAdd={(n) => void pay(orgSeatsId(org.id, n))} /> : null}
      <AppSheet open={sheet?.kind === 'person'} title={sheet?.kind === 'person' ? orgPersonName(w, sheet.person) : ''} onClose={() => setSheet(null)} testID="team-person">
        {sheet?.kind === 'person' ? (
          <View style={{ gap: space.sm }}>
            {owner ? <Choice flush label={w.t('biz.roleLabel')} layout="list" order={{ fixed: 'scale' }} value={sheet.person.role} onChange={(role) => void act(() => session.api.put<Org>(`/v1/orgs/${org.id}/people/${sheet.person.userId}`, { role }))} options={(['member', 'admin'] as const).map((r) => ({ value: r, label: w.t(`biz.role.${r}`), hint: w.t(`biz.roleHint.${r}`) }))} testID="team-role" /> : null}
            {owner ? <Row icon="profile" action title={w.t('biz.handOver')} onPress={() => setSheet({ kind: 'hand', person: sheet.person })} testID="team-hand" /> : null}
            <Row icon="leave" danger action title={w.t('biz.takeOut')} onPress={() => setSheet({ kind: 'out', person: sheet.person })} testID="team-out" />
          </View>
        ) : null}
      </AppSheet>
      <Sure
        open={sheet?.kind === 'out' || sheet?.kind === 'hand' || sheet?.kind === 'leave' || sheet?.kind === 'close'}
        busy={busy}
        words={sureWords(w, sheet, org)}
        onClose={() => setSheet(null)}
        onYes={() => {
          if (sheet?.kind === 'out') void act(() => session.api.del<Org>(`/v1/orgs/${org.id}/people/${sheet.person.userId}`));
          else if (sheet?.kind === 'hand') void act(() => withConfirm(() => session.api.put<Org>(`/v1/orgs/${org.id}/people/${sheet.person.userId}`, { role: 'owner' })));
          else if (sheet?.kind === 'leave') void gone(() => session.api.del(`/v1/orgs/${org.id}/people/me`));
          else if (sheet?.kind === 'close') void gone(() => withConfirm(() => session.api.del(`/v1/orgs/${org.id}`)));
        }}
      />
    </Page>
  );
}

type SureWords = { title: string; body: string; yes: string };
function sureWords(w: ReturnType<typeof useApp>['w'], sheet: Sheet, org: Org): SureWords | null {
  const business = isolate(org.name);
  switch (sheet?.kind) {
    case 'out': {
      const name = orgPersonName(w, sheet.person);
      return sheet.person.state === 'invited' ? { title: w.t('plans.takeBack', { name }), body: w.t('biz.takeBackSure'), yes: w.t('plans.takeBackYes') } : { title: w.t('plans.takeOut', { name }), body: w.t('biz.takeOutSure', { name }), yes: w.t('biz.takeOut') };
    }
    case 'hand': return { title: w.t('biz.handOver'), body: w.t('biz.handSure', { name: orgPersonName(w, sheet.person), business }), yes: w.t('biz.handOver') };
    case 'leave': return { title: w.t('biz.leave', { business }), body: w.t('biz.leaveSure'), yes: w.t('biz.leaveYes') };
    case 'close': return { title: w.t('biz.close'), body: w.t('biz.closeSure', { business }), yes: w.t('biz.close') };
    default: return null;
  }
}

/** Each of these is asked once more, in plain words. */
function Sure({ open, busy, words, onYes, onClose }: { open: boolean; busy: boolean; words: SureWords | null; onYes: () => void; onClose: () => void }) {
  const { w } = useApp();
  return (
    <AppSheet
      open={open}
      title={words?.title ?? ''}
      onClose={onClose}
      footer={
        <View style={{ gap: space.sm }}>
          <Button fullWidth variant="destructive" loading={busy} label={words?.yes ?? ''} onPress={onYes} testID="team-sure" />
          <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={onClose} testID="team-unsure" />
        </View>
      }
      testID="team-sure-sheet"
    >
      <Text variant="body.primary">{words?.body ?? ''}</Text>
    </AppSheet>
  );
}

function PlanCard({ item, currency, seats, now, onGet, onSeats }: { item: OrgPlanItem; currency: string; seats: number; now: boolean; onGet: () => void; onSeats: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const price = (minor: number) => asPrice(formatMoney(minor, currency, w.lang as never));
  const per = item.period === 'yearly' ? 'plans.aYear' : 'plans.aMonth';
  const name = planNames.org[item.tier];
  const fits = seats >= item.min && seats <= item.max;
  const lines = [
    item.tier === 'team' ? w.t('biz.f.teamSize', { min: w.number(item.min), max: w.number(item.max) }) : w.t('biz.f.anySize'),
    w.t('biz.f.max', { plan: planNames.pass.max }),
    w.t('biz.f.pub', { hours: w.number(liveRules.orgHoursPerSeat) }),
    ...(item.tier === 'business' ? [w.t('biz.f.trends', { name: ecosystemNames.insights.trends })] : []),
  ];
  return (
    <Card testID={`team-plan-${item.tier}`}>
      <View style={{ gap: space.md }}>
        <View style={{ gap: space.xxs }}>
          <Text variant="heading.card" accessibilityRole="header">{name}</Text>
          <Text variant="body.primary">{w.t('biz.eachSeat', { price: w.t(per, { price: price(item.seatMinor) }) })}</Text>
          {fits && item.fullMinor !== undefined ? <Text variant="body.secondary" tone="secondary" testID={`team-total-${item.tier}`}>{w.tn('biz.total', seats, { count: w.number(seats), price: w.t(per, { price: price(item.fullMinor) }) })}</Text> : null}
        </View>
        <View style={{ gap: space.sm }}>
          {lines.map((line) => (
            <View key={line} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
              <Icon name="check" size={iconSize.sm} color={colors.brand.text} />
              <Text variant="body.secondary" style={{ flex: 1 }}>{line}</Text>
            </View>
          ))}
        </View>
        {item.note ? <Text variant="body.secondary" tone="secondary" testID={`team-note-${item.tier}`}>{item.note}</Text> : null}
        <View style={{ alignItems: 'flex-start' }}>
          {!item.note ? <Button size="sm" label={now ? w.t(item.period === 'yearly' ? 'plans.addYear' : 'plans.addMonth') : w.t('plans.get', { plan: name })} onPress={onGet} testID={`team-get-${item.tier}`} /> : !fits ? <Button size="sm" variant="secondary" label={w.t('biz.changeSeats')} onPress={onSeats} testID={`team-fit-${item.tier}`} /> : null}
        </View>
      </View>
    </Card>
  );
}

/** How many seats: more while a plan runs are paid for the days that are left; fewer start with the next payment. */
function SeatsSheet({ org, busy, onClose, onSet, onAdd }: { org: Org; busy: boolean; onClose: () => void; onSet: (n: number) => void; onAdd: (n: number) => void }) {
  const { w } = useApp();
  const [text, setText] = useState(String(org.plan && org.seatsNext >= org.plan.seats ? org.plan.seats : org.seatsNext));
  const n = /^\d{1,4}$/.test(text) ? Number(text) : 0;
  const range = org.plan ? seatRange(org.plan.tier) : { min: 1, max: seatRange('business').max };
  const least = Math.max(range.min, org.used);
  const wrong = n < least ? (org.used > range.min ? w.t('biz.seatsLeast', { n: w.number(org.used) }) : w.t('biz.seatsFrom', { n: w.number(least) })) : n > range.max ? w.t('biz.seatsMost', { n: w.number(range.max) }) : null;
  const more = org.plan ? n - org.plan.seats : 0;
  const same = n === (org.plan && org.seatsNext >= org.plan.seats ? org.plan.seats : org.seatsNext);
  return (
    <AppSheet
      open
      title={w.t('biz.changeSeats')}
      onClose={onClose}
      footer={<Button fullWidth loading={busy} needs={[need(wrong === null, wrong ?? ''), wrong === null && needChange(w, !same)]} label={more > 0 ? w.tn('biz.addSeats', more, { count: w.number(more) }) : w.t('biz.save')} onPress={() => {
        // The keyboard goes first, so what opens next has the whole screen.
        Keyboard.dismiss();
        if (more > 0) onAdd(more);
        else onSet(n);
      }} testID="team-seats-save" />}
      testID="team-seats-sheet"
    >
      <View style={{ gap: space.md }}>
        <TextField label={w.t('biz.seats')} value={text} onChangeText={(t) => setText(t.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" inputMode="numeric" hint={w.t(!org.plan ? 'biz.seatsHow' : more > 0 ? 'biz.seatsMore' : 'biz.seatsHowRunning')} {...(wrong && text ? { error: wrong } : {})} testID="team-seats-n" />
        {org.plan && more < 0 && !wrong ? <Text variant="body.secondary" testID="team-seats-fewer">{w.t('biz.seatsFewer', { date: w.date(org.plan.endsAt!) })}</Text> : null}
      </View>
    </AppSheet>
  );
}

/** People who keep up with this person too (the same people YuhGo can ring). */
function AskSheet({ open, taken, onClose, onAsk }: { open: boolean; taken: ReadonlySet<string>; onClose: () => void; onAsk: (p: OrgPerson) => void }) {
  const { w, session } = useApp();
  const [people, setPeople] = useState<OrgPerson[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setPeople(null);
    setProblem(null);
    void session.api.get<{ people: OrgPerson[] }>('/v1/go/people').then((r) => (r.ok ? setPeople(r.data.people) : setProblem(orgProblem(w, r))));
  }, [open, session, w]);
  const left = people?.filter((p) => !taken.has(p.userId));
  return (
    <AppSheet open={open} title={w.t('plans.askTitle')} onClose={onClose} testID="team-ask-sheet">
      <View style={{ gap: space.md }}>
        <Text variant="body.secondary" tone="secondary">{w.t('biz.askBody')}</Text>
        {problem ? <Banner tone="info" icon="offline" message={problem} testID="team-ask-problem" /> : !left ? <Skeleton shape="list" /> : left.length ? (
          <View>
            {left.map((p) => (
              <Row key={p.userId} leading={<PersonDoor person={p} inside><Avatar name={p.displayName ?? p.username ?? '?'} hue={threadHue(p.userId)} /></PersonDoor>} title={orgPersonName(w, p)} {...(p.username ? { detail: isolate(`@${breakable(p.username)}`) } : {})} action onPress={() => onAsk(p)} testID={`team-ask-${p.userId}`} />
            ))}
          </View>
        ) : <Text variant="body.primary" testID="team-ask-none">{w.t('plans.askNone')}</Text>}
      </View>
    </AppSheet>
  );
}
