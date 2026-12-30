/**
 * Live classes in a YuhShi Course (registers/learn.v1.json classes): the coming times on the course's page, Join when the
 * teacher has opened the room, and planning them for the teacher. Every time is in the reader's own time zone; only
 * people in the course come in. No counts.
 */
import { DontMiss } from './DontMiss';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { events as E } from '@yuhshi/registers/events';
import { everyWeek, learn as L } from '@yuhshi/registers/learn';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Choice, Row, Text, TextField } from '@yuhshi/ui';
import { HeldRoom } from '../calls/held';
import { useApp } from '../context';
import { openCourse, type CourseView, type Teacher } from '../learn-bus';
import type { Navigate } from '../screens/Shell';
import { AppSheet } from './AppSheet';
import { Padded, Section } from './Chrome';
import { facts, teacherName } from './LessonCard';
import { momentOf, whenFrom, WhenFields, zoneName, type When } from './WhenFields';
import { needChoice, needWords } from '../needs';

const C = L.classes;
const AUTO = { dir: 'auto' } as object;
export type ClassView = { id: string; title: string; about: string | null; minutes: number; startsAt: string; live: boolean; canOpen: boolean; cancelled: boolean; removed: boolean };
type Next = ClassView & { course: { id: string; title: string }; youTeach: boolean; teacher: Teacher | null };
type Answer = { classes: ClassView[]; inCourse: boolean; reminds: boolean };
/** "Sat 27 Dec, 19:00", on this device's own clock. */
const whenSaid = (w: ReturnType<typeof useApp>['w'], at: string) => w.date(at, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** A course's classes, looked at again every half minute: a room opens on its own. */
export function useLiveClasses(id: string | null, joined: boolean) {
  const { session, snap } = useApp();
  const [data, setData] = useState<Answer | null>(null);
  const online = snap.connection !== 'offline';
  const load = useCallback(async () => {
    if (!id) return;
    const r = await session.api.get<Answer>(`/v1/learn/courses/${id}/classes`);
    if (r.ok) setData(r.data);
  }, [id, session]);
  useEffect(() => {
    if (!online) return;
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
    // Joining or leaving the course changes what may be opened.
  }, [load, online, joined]);
  return { data, setData, load };
}

type SheetName = null | 'class' | 'plan' | 'cancel';
export function LiveClasses({ course }: { course: CourseView }) {
  const { w, session } = useApp();
  const { data, setData, load } = useLiveClasses(course.id, Boolean(course.joined));
  const own = course.youTeach;
  const [sheet, setSheet] = useState<SheetName>(null);
  const [about, setAbout] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; words: string } | null>(null);
  const [room, setRoom] = useState<ClassView | null>(null);
  // Planning: the words, the length, when, and for how many weeks.
  const [title, setTitle] = useState('');
  const [more, setMore] = useState('');
  const [minutes, setMinutes] = useState(String(C.defaultMinutes));
  const [when, setWhen] = useState<When>({ day: null, time: null });
  const [weeks, setWeeks] = useState('1');
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null);
  const words = (r: { kind?: string; message?: string | null }) => (r.kind === 'offline' ? w.t('learn.offline') : (r.message ?? w.t('common.somethingWrong')));
  const list = data?.classes ?? [];
  const mayPlan = own && (course.status === 'open' || course.status === 'closed');
  if (!data || (!list.length && !mayPlan && !room && !said)) return null;
  const k = list.find((x) => x.id === about) ?? null;
  const open = (x: ClassView, which: SheetName = 'class') => {
    setAbout(x.id);
    setSaid(null);
    setSheet(which);
  };
  const enter = async (x: ClassView) => {
    setBusy(`enter-${x.id}`);
    setSaid(null);
    const r = await session.api.post(`/v1/learn/classes/${x.id}/${own ? 'start' : 'enter'}`);
    setBusy(null);
    setSheet(null);
    if (!r.ok) return setSaid({ ok: false, words: words(r) });
    setRoom(x);
  };
  const plan = (x: ClassView | null) => {
    setAbout(x?.id ?? null);
    setTitle(x?.title ?? '');
    setMore(x?.about ?? '');
    setMinutes(String(x?.minutes ?? C.defaultMinutes));
    setWhen(whenFrom(x?.startsAt ?? null));
    setWeeks('1');
    setProblem(null);
    setSaid(null);
    setSheet('plan');
  };
  const save = async () => {
    const first = momentOf(when);
    if (!first) return setProblem({ field: 'startsAt', message: w.t('events.chooseWhen') });
    setBusy('save');
    setProblem(null);
    const body = { title, about: more, minutes: Number(minutes) };
    const r = about ? await session.api.put<Answer>(`/v1/learn/classes/${about}`, { ...body, startsAt: first }) : await session.api.post<Answer>(`/v1/learn/courses/${course.id}/classes`, { ...body, startsAt: everyWeek(first, Number(weeks), new Date()) });
    setBusy(null);
    if (!r.ok) return setProblem({ field: r.field, message: words(r) });
    setData(r.data);
    setSheet(null);
  };
  const cancel = async () => {
    setBusy('cancel');
    const r = await session.api.post<Answer>(`/v1/learn/classes/${about}/cancel`);
    setBusy(null);
    setSheet(null);
    if (!r.ok) return setSaid({ ok: false, words: words(r) });
    setData(r.data);
  };
  // The one that is on, or that the teacher can open now: the main thing to do.
  const now = data.inCourse ? list.find((x) => !x.cancelled && !x.removed && (x.live || x.canOpen)) : undefined;
  const nowWords = (x: ClassView) => w.t(!own ? 'explore.join' : x.live ? 'explore.backIn' : 'explore.openRoom');
  const stateOf = (x: ClassView) => (x.cancelled ? w.t('learn.class.cancelled') : x.removed ? w.t('learn.class.removed') : x.live ? w.t('events.liveNow') : null);
  const err = (f: string) => (problem?.field === f ? problem.message : undefined);
  return (
    <>
      {said || now ? (
        <Padded>
          {said ? <Banner tone={said.ok ? 'success' : 'info'} icon={said.ok ? 'check' : 'live'} message={said.words} testID="class-said" /> : null}
          {now ? <Button fullWidth icon="live" label={nowWords(now)} accessibilityLabel={`${nowWords(now)}. ${now.title}`} loading={busy === `enter-${now.id}`} onPress={() => void enter(now)} testID={`class-now-${now.id}`} /> : null}
        </Padded>
      ) : null}
      <Section title={w.t('learn.class.title')} hint={list.length ? w.t('explore.timesZone', { zone: zoneName() }) : mayPlan ? w.t('learn.class.none') : undefined}>
        {list.map((x) => (
          <Row key={x.id} icon={x.cancelled || x.removed ? 'close' : x.live ? 'live' : 'events'} title={x.title} detail={facts([stateOf(x), whenSaid(w, x.startsAt), w.t('learn.minutes', { n: w.number(x.minutes) })])} onPress={() => open(x)} testID={`class-${x.id}`} />
        ))}
        {mayPlan ? <Row icon="add" title={w.t('learn.class.plan')} onPress={() => plan(null)} action testID="class-plan" /> : null}
      </Section>
      {data.inCourse && !own && data.reminds && list.some((x) => !x.cancelled) ? <Padded><Text variant="meta.footnote" tone="secondary" testID="class-reminds">{w.t('learn.class.reminds')}</Text></Padded> : null}

      <AppSheet open={sheet === 'class' && Boolean(k)} title={w.t('learn.class.one')} onClose={() => setSheet(null)} testID="class-sheet">
        {k ? (
          <View style={{ gap: space.md }}>
            <View style={{ gap: space.xs }}>
              <Text variant="heading.card" accessibilityRole="header" {...AUTO} testID="class-title">{k.title}</Text>
              <Text variant="body.secondary" tone="secondary" testID="class-when">{facts([stateOf(k), whenSaid(w, k.startsAt), w.t('learn.minutes', { n: w.number(k.minutes) })])}</Text>
            </View>
            {k.about ? <Text variant="body.primary" {...AUTO} testID="class-about">{k.about}</Text> : null}
            {k.cancelled || k.removed ? null : !data.inCourse ? (
              <Text variant="body.primary" testID="class-join-first">{w.t(course.priceCents ? 'learn.class.buyFirst' : 'learn.class.joinFirst')}</Text>
            ) : k.live || k.canOpen ? (
              <Button fullWidth icon="live" label={nowWords(k)} loading={busy === `enter-${k.id}`} onPress={() => void enter(k)} testID="class-enter" />
            ) : (
              <Text variant="body.primary">{own ? w.t('explore.opensAt', { minutes: w.number(E.hostOpensMinutesBefore) }) : w.t('learn.class.opensSoon')}</Text>
            )}
            {(own || data.inCourse) && !k.cancelled && !k.removed && !k.live ? <DontMiss thing={{ kind: 'class', subject: k.id, starts: k.startsAt }} /> : null}
            {own && !k.cancelled && !k.live ? (
              <>
                <Button fullWidth variant="secondary" icon="edit" label={w.t('learn.class.change')} onPress={() => plan(k)} testID="class-change" />
                <Button fullWidth variant="destructive" icon="close" label={w.t('learn.class.cancel')} onPress={() => setSheet('cancel')} testID="class-cancel" />
              </>
            ) : null}
            {own || k.cancelled ? null : <Text variant="body.secondary" tone="secondary" testID="class-how">{w.t('learn.class.how')}</Text>}
          </View>
        ) : null}
      </AppSheet>
      <AppSheet open={sheet === 'plan'} title={w.t(about ? 'learn.class.change' : 'learn.class.plan')} onClose={() => setSheet(null)} testID="class-plan-sheet">
        <View style={{ gap: space.md }}>
          <TextField label={w.t('events.field.title')} value={title} onChangeText={setTitle} maxLength={C.titleMaxChars} counter error={err('title')} testID="class-field-title" />
          <TextField label={w.t('events.field.about')} value={more} onChangeText={setMore} maxLength={C.aboutMaxChars} multiline counter error={err('about')} testID="class-field-about" />
          <Choice order={{ fixed: 'amounts' }} label={w.t('events.field.length')} value={minutes} onChange={setMinutes} options={C.minutes.map((m) => ({ value: String(m), label: w.t('events.minutes', { n: w.number(m) }) }))} layout="menu" flush testID="class-minutes" />
          <WhenFields value={when} onChange={setWhen} aheadDays={C.aheadDays} error={err('startsAt')} />
          {about ? <Text variant="body.secondary" tone="secondary">{w.t('learn.class.changeNote')}</Text> : (
            <Choice order={{ fixed: 'amounts' }} label={w.t('learn.class.weekly')} value={weeks} onChange={setWeeks} options={Array.from({ length: C.weeksMax }, (_, i) => ({ value: String(i + 1), label: i ? w.t('learn.class.weeks', { n: w.number(i + 1) }) : w.t('learn.class.once') }))} layout="menu" flush testID="class-weeks" />
          )}
          {about ? null : <Text variant="body.secondary" tone="secondary" testID="class-plan-note">{w.t('learn.class.planNote', { count: w.number(C.roomMax) })}</Text>}
          {problem && !['title', 'about', 'startsAt'].includes(problem.field ?? '') ? <Banner tone="warning" icon="failed" message={problem.message} testID="class-problem" /> : null}
          <Button fullWidth label={w.t(about ? 'learn.save' : 'learn.class.planYes')} loading={busy === 'save'} needs={[needWords(w, title, { label: w.t('events.field.title'), field: 'class-field-title' }, 3), needChoice(w, when.day, { label: w.t('events.field.day'), field: 'when-day' }), needChoice(w, when.time, { label: w.t('events.field.time'), field: 'when-time' })]} onPress={() => void save()} testID="class-save" />
        </View>
      </AppSheet>
      <AppSheet open={sheet === 'cancel' && Boolean(k)} title={w.t('learn.class.cancel')} onClose={() => setSheet(null)} testID="class-cancel-sheet">
        <View style={{ gap: space.md }}>
          {k ? (
            <View>
              <Text variant="body.primary" style={{ fontWeight: '600' }} {...AUTO}>{k.title}</Text>
              <Text variant="body.primary">{whenSaid(w, k.startsAt)}</Text>
            </View>
          ) : null}
          <Text variant="body.secondary" tone="secondary">{w.t('learn.class.cancelSure')}</Text>
          <Button fullWidth variant="destructive" icon="close" label={w.t('learn.class.cancel')} loading={busy === 'cancel'} onPress={() => void cancel()} testID="class-cancel-yes" />
        </View>
      </AppSheet>
      {room ? (
        // The app holds the room (rule "floating-player"): it goes on in the small player on any screen.
        <HeldRoom
          eventId={room.id}
          title={room.title}
          base={`/v1/learn/classes/${room.id}`}
          kind="room"
          onDone={(how) => {
            setRoom(null);
            const key = ({ left: null, ended: 'learn.class.over', report: 'now.reported', block: 'now.blocked', removed: 'learn.class.removed' } satisfies Record<typeof how, WordKey | null>)[how];
            setSaid(key ? { ok: how !== 'removed', words: w.t(key) } : null);
            void load();
          }}
        />
      ) : null}
    </>
  );
}

/** Your next live class in each YuhShi Course you learn or teach, on YuhLearn's own page. Nothing when there is none. */
export function NextClasses({ nav, teaching }: { nav: Navigate; teaching: boolean }) {
  const { w, session, snap } = useApp();
  const [list, setList] = useState<Next[]>([]);
  const online = snap.connection !== 'offline';
  useEffect(() => {
    let live = true;
    void session.api.get<{ classes: Next[] }>('/v1/learn/classes').then(async (r) => {
      // With no connection, when the next class is stays readable.
      const got = r.ok ? r.data.classes : ((await session.kept<Next[]>('learn-classes')) ?? []);
      if (r.ok) void session.keep('learn-classes', got);
      if (live) setList(got.filter((k) => new Date(k.startsAt).getTime() + (k.minutes + E.graceMinutesAfter) * 60_000 > Date.now()));
    });
    return () => { live = false; };
  }, [session, online]);
  const mine = list.filter((k) => k.youTeach === teaching);
  if (!mine.length) return null;
  return (
    <Section title={w.t('learn.class.next')}>
      {mine.map((k) => <Row key={k.id} icon={k.live ? 'live' : 'events'} title={k.title} detail={facts([k.live ? w.t('events.liveNow') : whenSaid(w, k.startsAt), k.course.title, teaching ? null : teacherName(w, k.teacher)])} onPress={() => openCourse(nav, k.course.id)} testID={`next-class-${k.id}`} />)}
    </Section>
  );
}
