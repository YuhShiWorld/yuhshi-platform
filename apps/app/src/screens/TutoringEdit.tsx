/** What someone teaches one-to-one, and when they are free each week, in their own time zone (registers/tutoring.v1.json). */
import { needChoice, needOnline, needWords } from '../needs';
import { useEffect, useState, type ComponentProps } from 'react';
import { View } from 'react-native';
import { creatorShares } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { learn as L } from '@yuhshi/registers/learn';
import { minuteOf, tutoring as T, weekProblem, type FreeRange, type TutorAudience } from '@yuhshi/registers/tutoring';
import { control, space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Row, Skeleton, Text, TextField } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { BeingChanged } from '../components/BeingChanged';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { languageOptions } from '../lists';
import { offerChanging, openTutoring, tutorProblem, type OfferPage, type OfferView, type WeekView } from '../tutoring';
import type { Navigate } from './Shell';

const NONE = '__none';

/** A choice with its name above it, as a text field has: folded, a choice shows only what was chosen, and "English" alone says little in a form. */
function Named<T extends string>(p: ComponentProps<typeof Choice<T>>) {
  return (
    <View style={{ gap: space.xs }}>
      <Text variant={control.label} aria-hidden>{p.label}</Text>
      <Choice {...p} />
    </View>
  );
}

export function OfferEdit({ nav }: { nav: Navigate }) {
  return <BeingChanged what={offerChanging} path={(id) => `/v1/tutoring/offers/${id}`} pick={(d: OfferPage) => d.offer}>{(was) => <OfferForm nav={nav} was={was} />}</BeingChanged>;
}

function OfferForm({ nav, was }: { nav: Navigate; was: OfferView | null }) {
  const { w, session, snap } = useApp();
  const [title, setTitle] = useState(was?.title ?? '');
  const [about, setAbout] = useState(was?.about ?? '');
  const [subject, setSubject] = useState<string | null>(was?.subject ?? null);
  const [level, setLevel] = useState(was?.level ?? 'any');
  const [teaches, setTeaches] = useState(was?.teaches ?? NONE);
  const [speaks, setSpeaks] = useState<string[]>(was?.speaks ?? [w.lang]);
  const [minutes, setMinutes] = useState(String(was?.minutes ?? T.defaultMinutes));
  const [paid, setPaid] = useState<'free' | 'paid'>(was?.priceCents ? 'paid' : 'free');
  const [price, setPrice] = useState(was?.priceCents ? String(was.priceCents / 100) : '');
  const [firstFree, setFirstFree] = useState(was?.firstFree ?? false);
  const [audience, setAudience] = useState<TutorAudience>(was?.audience ?? (T.defaultAudience as TutorAudience));
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const search = { label: w.t('events.languageSearch'), empty: (query: string) => w.t('country.noResults', { query }) };
  const priceHint = w.t('explore.priceHint', { from: T.paid.minCents / 100, to: T.paid.maxCents / 100, share: w.number(creatorShares.market.learnThroughYuhshi, { style: 'percent' }) });
  const slots = speaks.length < T.speaksMax ? [...speaks, NONE] : speaks;
  const save = async () => {
    const cents = paid === 'free' ? null : Math.round(Number(price.replace(',', '.')) * 100);
    if (cents !== null && (!price.trim() || !Number.isFinite(cents))) return setProblem({ field: 'priceCents', message: priceHint });
    setBusy(true);
    setProblem(null);
    const body = { title, about, subject, level, teaches: subject === 'languages' && teaches !== NONE ? teaches : null, speaks, minutes: Number(minutes), priceCents: cents, firstFree, audience };
    const r = was ? await session.api.put<OfferPage>(`/v1/tutoring/offers/${was.id}`, body) : await session.api.post<OfferPage>('/v1/tutoring/offers', body);
    if (!r.ok) {
      setBusy(false);
      return setProblem({ field: r.field, message: tutorProblem(w, r)! });
    }
    // The first time: what comes next is saying when they are free, or nobody finds them.
    const hours = was ? null : await session.api.get<{ week: WeekView | null }>('/v1/tutoring/week');
    setBusy(false);
    nav.back();
    if (hours?.ok && !hours.data.week?.week.length) nav.open('learn.tutor-week');
  };
  const err = (f: string) => (problem?.field === f ? problem.message : undefined);
  return (
    <Page testID="screen-learn.tutor-edit" footer={<>{problem ? <Banner tone="warning" icon="failed" message={problem.message} testID="teach-problem" /> : null}<Button fullWidth label={w.t('learn.save')} needs={[needWords(w, title, { label: w.t('tutor.field.title'), field: 'teach-title' }, T.words.titleMin), needChoice(w, subject, { label: w.t('learn.subject'), field: 'teach-subject' }), needChoice(w, speaks.length, { label: w.t('tutor.speaks'), field: 'teach-speaks-1' })]} loading={busy} onPress={() => void save()} testID="teach-save" /></>}>
      <Padded>
        <View style={{ gap: space.md }}>
          {snap.me && !snap.me.ageChecked ? <Banner tone="info" icon="safety" message={w.t('learn.ageFirst')} action={{ label: w.t('age.title'), onPress: () => nav.open('settings.age-check') }} testID="teach-age" /> : null}
          <TextField label={w.t('tutor.field.title')} hint={w.t('tutor.field.titleHint')} value={title} onChangeText={setTitle} maxLength={T.words.titleMax} counter error={err('title')} testID="teach-title" />
          <TextField label={w.t('events.field.about')} hint={w.t('tutor.field.aboutHint')} value={about} onChangeText={setAbout} maxLength={T.words.aboutMax} multiline counter error={err('about')} testID="teach-about" />
          <Named label={w.t('learn.subject')} value={subject} onChange={setSubject} options={L.subjects.map((s) => ({ value: s, label: w.t(`learn.subject.${s}` as WordKey) }))} layout="menu" flush testID="teach-subject" />
          {subject === 'languages' ? <Named first={[NONE]} label={w.t('tutor.teaches')} value={teaches} onChange={setTeaches} options={[{ value: NONE, label: w.t('tutor.several') }, ...languageOptions(w.lang)]} layout="menu" search={search} flush testID="teach-teaches" /> : null}
          <Named order={{ fixed: 'scale' }} label={w.t('learn.level')} value={level} onChange={setLevel} options={L.levels.map((v) => ({ value: v, label: w.t(`learn.level.${v}` as WordKey) }))} layout="menu" flush testID="teach-level" />
          {slots.map((s, k) => (
            <Named key={k} first={[NONE]} label={k ? w.t('tutor.speaksAlso') : w.t('tutor.speaks')} value={s} onChange={(v) => setSpeaks(v === NONE ? speaks.filter((_, i) => i !== k) : [...speaks.slice(0, k), v, ...speaks.slice(k + 1)])} options={[...(k || speaks.length > 1 ? [{ value: NONE, label: w.t('tutor.noOther') }] : []), ...languageOptions(w.lang, speaks.filter((x) => x !== s))]} layout="menu" search={search} flush testID={`teach-speaks-${k + 1}`} />
          ))}
          <Named order={{ fixed: 'amounts' }} label={w.t('tutor.field.minutes')} value={minutes} onChange={setMinutes} options={T.minutes.map((m) => ({ value: String(m), label: w.t('events.minutes', { n: w.number(m) }) }))} layout="menu" flush testID="teach-minutes" />
          <Named order={{ fixed: 'pairs' }} label={w.t('tutor.field.price')} value={paid} onChange={setPaid} options={[{ value: 'free', label: w.t('learn.free') }, { value: 'paid', label: w.t('learn.paid') }]} flush testID="teach-paid" />
          {paid === 'paid' ? (
            <>
              <TextField label={w.t('tutor.field.priceField')} hint={priceHint} value={price} onChangeText={setPrice} keyboardType="decimal-pad" error={err('priceCents')} testID="teach-price" />
              <Check label={w.t('tutor.field.firstFree')} hint={w.t('tutor.field.firstFreeHint')} checked={firstFree} onChange={setFirstFree} testID="teach-first-free" />
            </>
          ) : null}
          <Named order={{ fixed: 'scale' }} label={w.t('events.whoSees')} value={audience} onChange={setAudience} options={(T.audiences as TutorAudience[]).map((a) => ({ value: a, label: w.t(`events.audience.${a}` as WordKey), hint: w.t(a === 'public' ? 'tutor.publicHint' : 'events.audience.keep-upsHint') }))} flush testID="teach-audience" />
          <Text variant="meta.footnote" tone="secondary">{w.t(was ? 'tutor.changeNote' : 'tutor.rules')}</Text>
        </View>
      </Padded>
    </Page>
  );
}

/** Monday first, Sunday last. */
const DAYS = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAYS = [1, 2, 3, 4, 5];
const zoneHere = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const HALVES = Array.from({ length: (24 * 60) / T.week.stepMinutes + 1 }, (_, i) => `${String(Math.floor((i * T.week.stepMinutes) / 60)).padStart(2, '0')}:${String((i * T.week.stepMinutes) % 60).padStart(2, '0')}`);

export function TutorWeek({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [was, setWas] = useState<WeekView | null | undefined>(undefined);
  const [zone, setZone] = useState(zoneHere);
  const [week, setWeek] = useState<FreeRange[]>([]);
  const [paused, setPaused] = useState(false);
  const [day, setDay] = useState<number | null>(null);
  const [draft, setDraft] = useState<FreeRange[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    void session.api.get<{ week: WeekView | null }>('/v1/tutoring/week').then((r) => {
      if (!live) return;
      setProblem(tutorProblem(w, r));
      if (!r.ok) return;
      setWas(r.data.week);
      if (!r.data.week) return;
      setZone(r.data.week.zone);
      setWeek(r.data.week.week);
      setPaused(r.data.week.paused);
    });
    return () => { live = false; };
  }, [session, w, round]);
  const clock = (t: string) => w.date(new Date(2026, 0, 1, Math.floor(minuteOf(t) / 60) % 24, minuteOf(t) % 60), { hour: 'numeric', minute: '2-digit' });
  const dayName = (d: number) => w.date(new Date(2026, 1, 1 + d), { weekday: 'long' }); // 1 February 2026 is a Sunday
  const on = (d: number, from = week) => from.filter((r) => r.day === d).sort((a, b) => minuteOf(a.from) - minuteOf(b.from));
  const open = (d: number) => {
    setDraft(on(d));
    setDay(d);
  };
  const wrong = weekProblem(draft);
  /** The next free hour after the last one of the day, or nine o'clock. */
  const more = (): FreeRange | null => {
    const last = draft.length ? Math.max(...draft.map((r) => minuteOf(r.to))) : 540;
    return last + 60 > 1440 || draft.length >= T.week.rangesPerDay ? null : { day: day!, from: HALVES[last / T.week.stepMinutes]!, to: HALVES[Math.min(last + (draft.length ? 60 : 180), 1440) / T.week.stepMinutes]! };
  };
  const put = (k: number, r: Partial<FreeRange>) => setDraft(draft.map((x, i) => (i === k ? { ...x, ...r } : x)));
  const keep = (days: number[]) => {
    setWeek([...week.filter((r) => !days.includes(r.day)), ...days.flatMap((d) => draft.map((r) => ({ ...r, day: d })))]);
    setDay(null);
  };
  const save = async () => {
    setBusy(true);
    const r = await session.api.put('/v1/tutoring/week', { zone, week, paused });
    setBusy(false);
    setProblem(tutorProblem(w, r));
    if (r.ok) nav.back();
  };
  const nice = (z: string) => z.replace(/_/g, ' ');
  if (was === undefined)
    return (
      <Page testID="screen-learn.tutor-week">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => setRound((n) => n + 1) }} testID="week-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  return (
    <Page testID="screen-learn.tutor-week" footer={<>{problem ? <Banner tone="warning" icon="failed" message={problem} testID="week-problem" /> : null}<Button fullWidth label={w.t('learn.save')} loading={busy} needs={[needOnline(w, snap.connection)]} onPress={() => void save()} testID="week-save" /></>}>
      <Padded>
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('tutor.weekLead')}</Text>
          <Text variant="body.secondary" tone="secondary" testID="week-zone">{w.t('tutor.weekZone', { zone: nice(zone) })}</Text>
          {zone !== zoneHere() ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('tutor.useZone', { zone: nice(zoneHere()) })} onPress={() => setZone(zoneHere())} testID="week-zone-here" /></View> : null}
        </View>
      </Padded>
      <Section>
        {DAYS.map((d) => <Row key={d} title={dayName(d)} detail={on(d).map((r) => w.t('tutor.fromTo', { from: clock(r.from), to: clock(r.to) })).join(' · ') || w.t('tutor.notFree')} onPress={() => open(d)} testID={`week-day-${d}`} />)}
      </Section>
      <Padded>
        <Check label={w.t('tutor.break')} hint={w.t('tutor.breakHint')} checked={paused} onChange={setPaused} testID="week-paused" />
        <Text variant="meta.footnote" tone="secondary">{w.t('tutor.weekNote', { hours: w.number(T.times.aheadHours), days: w.number(T.times.aheadDays) })}</Text>
        <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="events" label={w.t('tutor.seeLessons')} onPress={() => openTutoring(nav, 'teach')} testID="week-lessons" /></View>
      </Padded>
      <AppSheet open={day !== null} title={day === null ? '' : dayName(day)} onClose={() => setDay(null)} testID="week-sheet">
        <View style={{ gap: space.md }}>
          {draft.map((r, k) => (
            <View key={k} style={{ gap: space.sm }} testID={`week-range-${k + 1}`}>
              <Named order={{ fixed: 'dates' }} label={w.t('tutor.from')} value={r.from} onChange={(from) => put(k, { from, ...(minuteOf(r.to) <= minuteOf(from) ? { to: HALVES[Math.min(minuteOf(from) + 60, 1440) / T.week.stepMinutes]! } : {}) })} options={HALVES.slice(0, -1).map((t) => ({ value: t, label: clock(t) }))} layout="menu" flush testID={`week-from-${k + 1}`} />
              <Named order={{ fixed: 'dates' }} label={w.t('tutor.to')} value={r.to} onChange={(to) => put(k, { to })} options={HALVES.filter((t) => minuteOf(t) > minuteOf(r.from)).map((t) => ({ value: t, label: clock(t) }))} layout="menu" flush testID={`week-to-${k + 1}`} />
              <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="delete" label={w.t('common.remove')} accessibilityLabel={w.t('tutor.removeTime', { from: clock(r.from), to: clock(r.to) })} onPress={() => setDraft(draft.filter((_, i) => i !== k))} testID={`week-remove-${k + 1}`} /></View>
            </View>
          ))}
          {draft.length ? null : <Text variant="body.primary">{w.t('tutor.notFreeDay')}</Text>}
          {more() ? <Button fullWidth variant="secondary" icon="add" label={w.t('tutor.addTime')} onPress={() => setDraft([...draft, more()!])} testID="week-add" /> : null}
          {wrong ? <Banner tone="warning" icon="failed" message={w.t(wrong === 'overlap' ? 'tutor.overlap' : 'tutor.tooShort', { minutes: w.number(Math.min(...T.minutes)) })} testID="week-wrong" /> : null}
          <Button fullWidth label={w.t('tutor.done')} disabled={Boolean(wrong)} onPress={() => keep([day!])} testID="week-done" />
          {day !== null && WEEKDAYS.includes(day) ? <Button fullWidth variant="secondary" label={w.t('tutor.everyWeekday')} disabled={Boolean(wrong)} onPress={() => keep(WEEKDAYS)} testID="week-weekdays" /> : null}
        </View>
      </AppSheet>
    </Page>
  );
}
