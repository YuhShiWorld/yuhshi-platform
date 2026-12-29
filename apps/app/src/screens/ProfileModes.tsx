/**
 * Settings › Profile and availability (registers/profile-modes.v1.json; owner, 2026-12-29): who sees the profile, being
 * available, unavailable or hidden and for how long, the same hours every week, who still comes through, and who sees
 * each part. What others see now stands first. Every change applies at once; one that surprises says so before it does.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { PARTS, profileModes as R, REASONS, type AwayLength, type PartFor, type ProfileMode, type ProfilePart, type ProfileReason, type ProfileState } from '@yuhshi/registers/profile-modes';
import { WEEKDAYS, type Weekday } from '@yuhshi/registers/push';
import { space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, Check, Choice, Row, Skeleton, Text, threadHue, type IconName, type Need } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { CouldntLoad } from '../components/CouldntLoad';
import { PeoplePick } from '../components/PeoplePick';
import { FromTo, useHours } from '../components/QuietWeek';
import { momentOf, WhenFields, type When } from '../components/WhenFields';
import type { ChatPerson } from '../chat';
import { useApp } from '../context';
import { openPerson } from '../person';
import { untilWords, type MyMode } from '../profile-mode';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';
import { need, needOnline } from '../needs';

const day = (lang: string, d: Weekday) => new Intl.DateTimeFormat(lang, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 5 + WEEKDAYS.indexOf(d))));
type Change = Partial<Pick<ProfileMode, 'private' | 'state' | 'reason' | 'week' | 'reach'>> & { length?: AwayLength; day?: string | null; parts?: Partial<ProfileMode['parts']> };

export function ProfileModes({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const { says } = useHours();
  const offline = snap.connection === 'offline';
  const [data, setData] = useState<MyMode | null>(null);
  const [failed, setFailed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // What is being chosen before it applies: private or public, or a state with its length and reason.
  const [who, setWho] = useState<'public' | 'private' | null>(null);
  const [state, setState] = useState<ProfileState | null>(null);
  const [length, setLength] = useState<AwayLength | null>(null);
  const [when, setWhen] = useState<When>({ day: null, time: null });
  const [reason, setReason] = useState<ProfileReason | 'none'>('none');
  const [picking, setPicking] = useState<ChatPerson[] | null>(null);
  const [answering, setAnswering] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await session.api.get<MyMode>('/v1/me/profile-mode');
    setFailed(!r.ok);
    if (r.ok) setData(r.data);
  }, [session]);
  useEffect(() => void load(), [load, snap.connection]);

  const save = async (change: Change, done?: string) => {
    setBusy(true);
    setProblem(null);
    setSaid(null);
    const r = await session.api.put<MyMode>('/v1/me/profile-mode', change);
    setBusy(false);
    if (!r.ok) {
      setProblem(r.kind === 'offline' ? w.t('need.online') : (r.message ?? w.t('common.somethingWrong')));
      return false;
    }
    setData(r.data);
    setWho(null);
    setState(null);
    setLength(null);
    setReason('none');
    if (done) setSaid(done);
    return true;
  };
  if (!data) return <Page testID="screen-settings.profile-mode"><Padded>{failed ? <CouldntLoad onRetry={() => void load()} testID="pmode-failed" /> : <Skeleton shape="list" rows={5} />}</Padded></Page>;

  const m = data.mode;
  const chosen = state ?? m.state;
  const audience = who ?? (m.private ? 'private' : 'public');
  const changed = (who !== null && (who === 'private') !== m.private) || (state !== null && state !== m.state) || (chosen !== 'here' && (length !== null || reason !== 'none'));
  const until = length === 'day' ? momentOf(when) : null;
  const needs: Need[] = [
    need(!(chosen !== 'here' && (state !== null || reason !== 'none') && state !== m.state && !length), w.t('pmode.need.length'), 'pmode-length', w.t('pmode.length')),
    need(!(length === 'day' && !until), w.t('pmode.need.day'), 'pmode-day'),
    needOnline(w, offline ? 'offline' : 'online'),
  ];
  // Only what someone could not expect; said before it is done, and asks for a yes.
  const goingPrivate = who === 'private' && !m.private;
  const goingPublic = who === 'public' && m.private;
  const hiding = state === 'hidden' && m.state !== 'hidden';
  const known = [goingPrivate && w.t('pmode.warn.private'), goingPublic && w.t('pmode.warn.public'), hiding && w.t('pmode.warn.hidden')].filter(Boolean).join(' ');
  if (known) needs.push({ ok: false, level: 'attention', words: known });
  const apply = () => {
    const change: Change = {};
    if (who !== null) change.private = who === 'private';
    if (state !== null || length !== null || reason !== 'none') {
      if (chosen === 'here') change.state = 'here';
      else if (length) Object.assign(change, { state: chosen, length, ...(length === 'day' ? { day: until } : {}), reason: chosen === 'away' && reason !== 'none' ? reason : null });
      else change.reason = reason === 'none' ? null : reason;
    }
    void save(change, w.t('pmode.saved'));
  };
  const lines: [string, string][] = [
    ['pmode-now-who', w.t(m.private ? 'pmode.now.private' : 'pmode.now.public')],
    ['pmode-now-state', data.state === 'here' ? w.t('pmode.now.here') : [m.until && m.state === data.state ? w.t(`pmode.now.${data.state}Until` as WordKey, { when: untilWords(w, m.until) }) : w.t(`pmode.now.${data.state}` as WordKey), m.reason && data.state === 'away' ? `${w.t(`pmode.reason.${m.reason}` as WordKey)}.` : null].filter(Boolean).join(' ')],
  ];
  const answer = async (p: ChatPerson, yes: boolean) => {
    setAnswering(p.userId);
    const r = await session.api.post<MyMode>(`/v1/me/keep-asks/${p.userId}`, { yes });
    setAnswering(null);
    if (r.ok) setData(r.data);
    else setProblem(r.kind === 'offline' ? w.t('need.online') : (r.message ?? w.t('common.somethingWrong')));
  };
  const nameOf = (p: ChatPerson) => p.displayName ?? `@${p.username}`;
  const openPick = async () => {
    const [a, b] = [await session.api.get<{ keepingUpWith: ChatPerson[] }>('/v1/me/keep-up?all=1'), await session.api.get<{ people: ChatPerson[] }>('/v1/chat/people')];
    if (!a.ok) return setProblem(w.t('need.online'));
    const all = new Map([...a.data.keepingUpWith, ...(b.ok ? b.data.people : []), ...data.reach].map((p) => [p.userId, p]));
    setPicking([...all.values()]);
  };
  const week = m.week;
  return (
    <Page testID="screen-settings.profile-mode">
      <Padded>
        <View accessibilityLiveRegion="polite" style={{ gap: space.sm }}>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="pmode-problem" /> : null}
          {said ? <Banner tone="success" icon="check" message={said} testID="pmode-saved" /> : null}
        </View>
      </Padded>
      <Section title={w.t('pmode.now.title')}>
        <Padded>
          <View style={{ gap: space.xs, paddingVertical: space.md }} testID="pmode-now">
            {lines.map(([id, x]) => <Text key={id} variant="body.primary" testID={id}>{x}</Text>)}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingTop: space.xs }}>
              {data.state !== 'here' && m.state !== 'here' ? <Button size="sm" label={w.t('pmode.back')} loading={busy} needs={[needOnline(w, offline ? 'offline' : 'online')]} onPress={() => void save({ state: 'here' }, w.t('pmode.backNow'))} testID="pmode-back" /> : null}
              <Button size="sm" variant="secondary" icon="profile" label={w.t('pmode.see')} onPress={() => openPerson({ userId: snap.me?.userId })} testID="pmode-see" />
            </View>
          </View>
        </Padded>
      </Section>
      {data.asks.length ? (
        <Section title={w.t('pmode.asks')} hint={w.t('pmode.asksHint')}>
          {data.asks.map(({ person: p }) => (
            <Row
              key={p.userId}
              leading={<Avatar name={nameOf(p)} size={40} hue={threadHue(p.userId)} />}
              title={nameOf(p)}
              {...(p.country ? { detail: w.country(p.country) } : {})}
              action
              onPress={() => openPerson(p)}
              trailing={
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button size="sm" label={w.t('person.yes')} accessibilityLabel={w.t('pmode.yesTo', { name: nameOf(p) })} loading={answering === p.userId} needs={[needOnline(w, offline ? 'offline' : 'online')]} onPress={() => void answer(p, true)} testID={`pmode-yes-${p.userId}`} />
                  <Button size="sm" variant="secondary" label={w.t('person.no')} accessibilityLabel={w.t('pmode.noTo', { name: nameOf(p) })} needs={[needOnline(w, offline ? 'offline' : 'online')]} onPress={() => void answer(p, false)} testID={`pmode-no-${p.userId}`} />
                </View>
              }
              testID={`pmode-ask-${p.userId}`}
            />
          ))}
        </Section>
      ) : null}
      <Section title={w.t('pmode.who')}>
        <Padded>
          <View style={{ gap: space.lg, paddingVertical: space.md }}>
            <Choice flush layout="list" order={{ fixed: 'scale' }} label={w.t('pmode.who')} options={(['public', 'private'] as const).map((v) => ({ value: v, label: w.t(`pmode.${v}`), hint: w.t(`pmode.${v}Hint`) }))} value={audience} onChange={(v) => { setWho(v); setSaid(null); }} testID="pmode-who" />
            <View style={{ gap: space.sm }}>
              <Text variant="heading.card" accessibilityRole="header">{w.t('pmode.state')}</Text>
              <Choice flush layout="list" order={{ fixed: 'scale' }} label={w.t('pmode.state')} options={(['here', 'away', 'hidden'] as const).map((v) => ({ value: v, label: w.t(`pmode.${v}`), hint: w.t(`pmode.${v}Hint`) }))} value={chosen} onChange={(v) => { setState(v); setSaid(null); if (v === 'here') { setLength(null); setReason('none'); } }} testID="pmode-state" />
            </View>
            {state === 'hidden' && m.state !== 'hidden' ? <GoesOn /> : null}
            {chosen !== 'here' && (state !== null || length !== null) ? (
              <Labelled words={w.t('pmode.length')}>
                <Choice flush layout="menu" order={{ fixed: 'scale' }} label={w.t('pmode.length')} options={R.lengths.map((l) => ({ value: l.id as AwayLength, label: w.t(`pmode.length.${l.id}` as WordKey) }))} value={length} onChange={setLength} testID="pmode-length" />
              </Labelled>
            ) : null}
            {length === 'day' ? <View testID="pmode-day"><WhenFields value={when} onChange={setWhen} aheadDays={R.farthestDays - 1} /></View> : null}
            {chosen === 'away' && (state !== null || length !== null) ? (
              <Labelled words={w.t('pmode.reason')} hint={w.t('pmode.reasonHint')}>
                <Choice flush layout="menu" first={['none']} label={w.t('pmode.reason')} options={[{ value: 'none' as const, label: w.t('pmode.reason.none') }, ...REASONS.map((x) => ({ value: x, label: w.t(`pmode.reason.${x}` as WordKey) }))]} value={reason} onChange={setReason} testID="pmode-reason" />
              </Labelled>
            ) : null}
            {chosen !== 'here' && m.state === chosen && state === null && length === null ? <Button size="sm" variant="ghost" label={w.t('pmode.changeLength')} onPress={() => { setState(chosen); setLength('1h'); }} testID="pmode-change" /> : null}
            {changed || state !== null ? <Button fullWidth label={w.t('pmode.apply')} loading={busy} needs={needs} onPress={apply} testID="pmode-apply" /> : null}
          </View>
        </Padded>
      </Section>
      <Section title={w.t('pmode.reach')} hint={w.t('pmode.reachHint', { n: w.number(R.reach.max) })}>
        {data.reach.map((p) => <Row key={p.userId} leading={<Avatar name={nameOf(p)} size={40} hue={threadHue(p.userId)} />} title={nameOf(p)} onPress={() => openPerson(p)} testID={`pmode-reach-${p.userId}`} />)}
        <Row icon="friends" title={w.t(data.reach.length ? 'pmode.reachChange' : 'pmode.reachChoose')} onPress={() => void openPick()} testID="pmode-reach" />
      </Section>
      <Section title={w.t('pmode.week')} hint={w.t('pmode.weekHint')}>
        <Check label={w.t('pmode.weekOn')} {...(week ? { hint: says(week) } : {})} checked={!!week} onChange={(on) => void save({ week: on ? { from: 22, to: 7, days: [...WEEKDAYS] } : null })} testID="pmode-week" />
        {week ? (
          <Padded>
            <FromTo value={week} onChange={(s) => void save({ week: { ...week, ...s } })} testID="pmode-hours" />
            {WEEKDAYS.map((d) => <Check key={d} flush label={day(w.lang, d)} checked={week.days.includes(d)} onChange={(on) => {
              const days = WEEKDAYS.filter((x) => (x === d ? on : week.days.includes(x)));
              // The last day stays: without any day it is switched off above.
              if (days.length) void save({ week: { ...week, days } });
            }} testID={`pmode-day-${d}`} />)}
          </Padded>
        ) : null}
      </Section>
      <Section title={w.t('pmode.parts')} hint={w.t('pmode.partsHint')}>
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            {PARTS.map((p: ProfilePart) => (
              <Labelled key={p} words={w.t(`pmode.part.${p}` as WordKey)}>
                <Choice flush layout="menu" order={{ fixed: 'scale' }} label={w.t(`pmode.part.${p}` as WordKey)} options={(R.partOptions as PartFor[]).map((v) => ({ value: v, label: w.t(`pmode.for.${v}` as WordKey) }))} value={m.parts[p]} onChange={(v) => void save({ parts: { [p]: v } })} testID={`pmode-part-${p}`} />
              </Labelled>
            ))}
            <Text variant="body.secondary" tone="secondary">{w.t('pmode.partsMore')}</Text>
          </View>
        </Padded>
      </Section>
      <Section>
        <Row icon="notifications" title={w.t('pmode.quiet')} detail={w.t('pmode.quietHint')} onPress={() => nav.open('settings.notifications')} testID="pmode-quiet" />
        <Row icon="safety" title={w.t('pmode.safety')} detail={w.t('pmode.safetyHint')} onPress={() => nav.open('settings.safety')} testID="pmode-safety" />
      </Section>
      <AppSheet open={picking !== null} title={w.t('pmode.reach')} onClose={() => setPicking(null)} testID="pmode-pick">
        {picking ? picking.length ? (
          <View style={{ gap: space.md }}>
            <PeoplePick people={picking as never} chosen={m.reach} most={R.reach.max} onPick={(p) => void save({ reach: m.reach.includes(p.userId) ? m.reach.filter((x) => x !== p.userId) : [...m.reach, p.userId] })} testID="pmode-people" />
            <Button fullWidth label={w.t('pmode.done')} onPress={() => setPicking(null)} testID="pmode-pick-done" />
          </View>
        ) : <Text variant="body.primary" testID="pmode-pick-none">{w.t('pmode.reachNobody')}</Text> : null}
      </AppSheet>
    </Page>
  );
}
type Going = { kind: 'work' | 'order' | 'lesson' | 'event' | 'explore' | 'class'; id: string; title: string | null; with: string | null; at: string | null };
const GOING_ICON: Record<Going['kind'], IconName> = { work: 'services', order: 'market', lesson: 'yuh-tutor', event: 'events', explore: 'yuh-explore', class: 'yuh-courses' };
/** Before hiding: what other people are in, by name. If it can't be read, the general words before the change still say it. */
function GoesOn() {
  const { w, session } = useApp();
  const [going, setGoing] = useState<{ items: Going[]; more: boolean } | null>(null);
  useEffect(() => {
    let on = true;
    void session.api.get<{ items: Going[]; more: boolean }>('/v1/me/profile-mode/goes-on').then((r) => on && r.ok && setGoing(r.data));
    return () => void (on = false);
  }, [session]);
  if (!going?.items.length) return null;
  return (
    <View style={{ gap: space.xs }} testID="pmode-goes-on">
      <Text variant="label.control" accessibilityRole="header">{w.t('pmode.goesOn')}</Text>
      {going.items.map((g) => {
        const what = w.t(`pmode.goes.${g.kind}` as WordKey, { name: g.with ?? w.t('pmode.goes.someone') });
        return <Row key={g.id} flush icon={GOING_ICON[g.kind]} title={g.title ? isolate(g.title) : what} detail={[g.title ? what : null, g.at ? untilWords(w, g.at) : null].filter(Boolean).join(' · ')} testID={`pmode-going-${g.id}`} />;
      })}
      {going.more ? <Text variant="body.secondary" tone="secondary">{w.t('pmode.goesOnMore')}</Text> : null}
      <Text variant="body.secondary" tone="secondary">{w.t('pmode.goesOnHint')}</Text>
    </View>
  );
}
function Labelled({ words, hint, children }: { words: string; hint?: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="label.control" aria-hidden>{words}</Text>
      {children}
      {hint ? <Text variant="meta.footnote" tone="secondary">{hint}</Text> : null}
    </View>
  );
}
