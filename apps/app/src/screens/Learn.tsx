/**
 * YuhLearn (registers/learn.v1.json): the lessons and courses everyone shares, what you have started, and what you
 * teach; one page per YuhLesson with its YuhSteps, chapters, questions and ratings; one page per YuhCourse. No streaks
 * and no public counts: only stars, from people who finished, once five have rated.
 */
import { PersonDoor } from '../components/PersonDoor';
import { BringButton } from '../components/BringHost';
import { CouldntLoad } from '../components/CouldntLoad';
import { ThingAlertsButton } from '../components/ThingAlerts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, Share, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { orderKind } from '@yuhshi/registers';
import { learn as L, lessonRules, stepAt, type Watched } from '@yuhshi/registers/learn';
import { video as VIDEO } from '@yuhshi/registers/video';
import { iconSize, parts, radius, space, touchTarget } from '@yuhshi/tokens';
import { Avatar, Banner, Button, Choice, Composer, EmptyState, Flag, Icon, Row, Skeleton, StarRating, Text, TextField, ThreadItem, threadHue, useSpacing, useTheme } from '@yuhshi/ui';
import { AdSlot } from '../components/AdSlot';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { AddToCart } from '../components/CartButton';
import { Padded, Page, Section } from '../components/Chrome';
import { languageName } from '../components/HopChoices';
import { KeepUpUndo, useKeepUpToggle } from '../components/KeepUp';
import { facts, LearnCard, LessonCard, Stars, stillPath, teacherName, usePrice } from '../components/LessonCard';
import { clock, LessonPlayer, type LessonPlayerHandle } from '../components/LessonPlayer';
import { LinkPreviewFor, linkWhileWriting } from '../components/LinkPreview';
import { ShopButton } from '../components/ShopButton';
import { LiveClasses, NextClasses } from '../components/LiveClasses';
import { SaveToSheet } from '../components/Lists';
import { ReportForm } from '../components/Report';
import { languageOptions } from '../lists';
import { cameBy, chosenCourse, chosenLesson, editCourse, editLesson, onLessonChange, openCourse, openLesson, saveProgress, sendWaiting, type CourseView, type LessonCardView, type LessonView, type Ratings } from '../learn-bus';
import { openTutoring } from '../tutoring';
import { openCertificates } from '../certificates';
import { openOrder } from '../market';
import { creatorShares } from '@yuhshi/contracts';
import { buy } from '../pay';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';

/** YuhLessons can be posted once the video register opens the format (registers/video.v1.json posting.formatsOpen). */
const canPost = () => (VIDEO as unknown as { posting: { formatsOpen: string[] } }).posting.formatsOpen.includes('lessons');
const ANY = '__any';
const AUTO = { dir: 'auto' } as object;
type View4 = 'lessons' | 'courses' | 'started' | 'teaching';
type Filters = { subject: string; level: string; language: string };
const NO_FILTER: Filters = { subject: ANY, level: 'any', language: ANY };
// Kept while YuhShi is open, so Back from a lesson returns to the same list.
let kept: { view: View4; filters: Filters } = { view: 'lessons', filters: NO_FILTER };

export function CourseCard({ c, nav }: { c: CourseView; nav: Navigate }) {
  const { w } = useApp();
  const price = usePrice();
  const details = facts([w.tn('learn.lessons', c.lessonCount), w.t(`learn.subject.${c.subject}` as WordKey), c.level === 'any' ? null : w.t(`learn.level.${c.level}` as WordKey), c.language ? languageName(c.language, w.lang) : null]);
  const note = c.youTeach ? w.t(`learn.status.${c.status}` as WordKey) : c.finished ? w.t('learn.finished') : c.joined ? w.t('learn.joined') : c.priceCents ? price(c.priceCents) : w.t('learn.free');
  return (
    <LearnCard
      picture={c.still ? stillPath(c.still) : null}
      corner={w.t('learn.minutes', { n: w.number(Math.round(c.seconds / 60)) })}
      progress={c.joined ? c.share : 0}
      title={c.title}
      by={c.youTeach ? null : c.teacher}
      details={details}
      rating={c.rating}
      note={<Text variant="meta.footnote" tone="secondary" style={{ fontWeight: '600' }}>{note}</Text>}
      label={[w.t('learn.course'), c.title, c.teacher ? teacherName(w, c.teacher) : null, details, note].filter(Boolean).join('. ')}
      onPress={() => openCourse(nav, c.id)}
      testID={`course-${c.id}`}
    />
  );
}

/** YuhLearn's home, under YuhHome's family chips. */
export function LearnHome({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [view, setView] = useState<View4>(kept.view);
  const [filters, setFilters] = useState<Filters>(kept.filters);
  const [filtering, setFiltering] = useState(false);
  const [lessons, setLessons] = useState<LessonCardView[] | null>(null);
  const [courses, setCourses] = useState<CourseView[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  kept = { view, filters };
  useEffect(() => {
    let live = true;
    setLessons(null);
    setCourses(null);
    setProblem(null);
    const q = new URLSearchParams({ ...(view === 'started' || view === 'teaching' ? { view } : {}), ...(view === 'lessons' || view === 'courses' ? { ...(filters.subject === ANY ? {} : { subject: filters.subject }), ...(filters.level === 'any' ? {} : { level: filters.level }), ...(filters.language === ANY ? {} : { language: filters.language }) } : {}) }).toString();
    const wantLessons = view !== 'courses';
    const wantCourses = view !== 'lessons';
    const plain = q === '';
    void (async () => {
      await sendWaiting(session);
      const [a, b] = await Promise.all([wantLessons ? session.api.get<{ lessons: LessonCardView[] }>(`/v1/learn/lessons${q && `?${q}`}`) : null, wantCourses ? session.api.get<{ courses: CourseView[] }>(`/v1/learn/courses${q && `?${q}`}`) : null]);
      if (!live) return;
      const bad = [a, b].find((r) => r && !r.ok);
      if (bad && !bad.ok) {
        setProblem(bad.kind === 'offline' ? w.t('learn.offline') : (bad.message ?? w.t('common.somethingWrong')));
        // With no connection, the last list seen stays readable.
        const last = view === 'started' || plain ? await session.kept<{ lessons: LessonCardView[]; courses: CourseView[] }>(`learn-${view}`) : null;
        if (!live) return;
        setLessons(last?.lessons ?? []);
        return setCourses(last?.courses ?? []);
      }
      const next = { lessons: a?.ok ? a.data.lessons : [], courses: b?.ok ? b.data.courses : [] };
      setLessons(next.lessons);
      setCourses(next.courses);
      if (view === 'started' || plain) void session.keep(`learn-${view}`, next);
    })();
    return () => { live = false; };
  }, [view, filters, round, session, w]);
  const set = (f: Partial<Filters>) => setFilters((old) => ({ ...old, ...f }));
  const chosen = facts([filters.subject === ANY ? null : w.t(`learn.subject.${filters.subject}` as WordKey), filters.level === 'any' ? null : w.t(`learn.level.${filters.level}` as WordKey), filters.language === ANY ? null : languageName(filters.language, w.lang)]);
  const browsing = view === 'lessons' || view === 'courses';
  const loading = lessons === null || courses === null;
  const empty = !loading && !lessons.length && !courses.length;
  return (
    <>
      <Padded>
        <Text variant="body.secondary" tone="secondary" style={{ fontWeight: '600' }}>{w.t('home.learnAbout')}</Text>
        <Choice<View4>
          label={w.t('learn.show')}
          value={view}
          onChange={setView}
          options={[
            { value: 'courses', label: w.t('learn.view.courses') },
            { value: 'started', label: w.t('learn.view.started') },
            { value: 'lessons', label: w.t('learn.view.lessons') },
            { value: 'teaching', label: w.t('learn.view.teaching') },
          ]}
          flush
          testID="learn-view"
        />
        {browsing ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button size="sm" variant="secondary" icon="filters" label={chosen || w.t('learn.filter')} accessibilityLabel={chosen ? w.t('learn.filterSaid', { chosen }) : w.t('learn.filter')} onPress={() => setFiltering(true)} testID="learn-filter" />
            {chosen ? <Button size="sm" variant="ghost" icon="close" label={w.t('learn.filterClear')} onPress={() => setFilters(NO_FILTER)} testID="learn-filter-clear" /> : null}
          </View>
        ) : null}
        {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => setRound((n) => n + 1) }} testID="learn-problem" /> : null}
        {view === 'teaching' ? (
          <>
            {snap.me && !snap.me.ageChecked ? <Banner tone="info" icon="safety" message={w.t('learn.ageFirst')} action={{ label: w.t('age.title'), onPress: () => nav.open('settings.age-check') }} testID="learn-age" /> : null}
            {canPost() ? (
              <Button fullWidth icon="add" label={w.t('learn.makeLesson')} onPress={() => nav.open('discover.post')} testID="learn-make-lesson" />
            ) : (
              <Banner tone="info" icon="learn" message={w.t('learn.postingSoon')} testID="learn-posting-soon" />
            )}
            <Button fullWidth variant="secondary" icon="learn" label={w.t('learn.makeCourse')} onPress={() => editCourse(nav, null)} testID="learn-make-course" />
            <Text variant="meta.footnote" tone="secondary">{w.t('learn.teachHint', { minutes: lessonRules.oneUnder / 60, step: lessonRules.stepMin / 60, count: lessonRules.courseMin })}</Text>
          </>
        ) : null}
        {browsing && !loading && !empty ? <AdSlot nav={nav} place="learn" topic={filters.subject === ANY ? null : filters.subject} /> : null}
        {loading ? <Skeleton shape="list" rows={4} /> : null}
      </Padded>
      <Section>
        <Row icon="friends" title={w.t('tutor.word')} detail={w.t('tutor.row')} onPress={() => openTutoring(nav, view === 'teaching' ? 'teach' : view === 'started' ? 'lessons' : 'find')} testID="learn-tutoring" />
      </Section>
      {view === 'started' ? <Padded><Row icon="learn" title={w.t('cert.title')} detail={w.t('cert.row')} onPress={() => openCertificates(nav)} testID="learn-certificates" /></Padded> : null}
      {browsing ? null : <NextClasses nav={nav} teaching={view === 'teaching'} />}
      {empty && !problem ? (
        <EmptyState
          kind="first-use"
          icon="learn"
          title={w.t(browsing ? (chosen ? 'learn.noneFiltered' : view === 'courses' ? 'learn.noCourses' : 'learn.noLessons') : view === 'started' ? 'learn.noneStarted' : 'learn.noneTeaching')}
          body={w.t(browsing ? (chosen ? 'learn.noneFilteredBody' : 'learn.noneBody') : view === 'started' ? 'learn.noneStartedBody' : 'learn.noneTeachingBody')}
          testID="learn-none"
        />
      ) : null}
      {courses?.length ? (
        <Padded>
          {browsing ? null : <Text variant="heading.card" accessibilityRole="header">{w.t('learn.view.courses')}</Text>}
          <View>{courses.map((c) => <CourseCard key={c.id} c={c} nav={nav} />)}</View>
        </Padded>
      ) : null}
      {lessons?.length ? (
        <Padded>
          {browsing ? null : <Text variant="heading.card" accessibilityRole="header">{w.t('learn.view.lessons')}</Text>}
          <View>{lessons.map((l) => <LessonCard key={l.id} id={l.id} lesson={l} nav={nav} />)}</View>
        </Padded>
      ) : null}
      <AppSheet open={filtering} title={w.t('learn.filter')} onClose={() => setFiltering(false)} testID="learn-filter-sheet">
        <View style={{ gap: space.md }}>
          <Choice first={[ANY]} label={w.t('learn.subject')} value={filters.subject} onChange={(subject) => set({ subject })} options={[{ value: ANY, label: w.t('learn.anySubject') }, ...L.subjects.map((s) => ({ value: s, label: w.t(`learn.subject.${s}` as WordKey) }))]} layout="menu" flush testID="learn-subject" />
          <Choice order={{ fixed: 'scale' }} label={w.t('learn.level')} value={filters.level} onChange={(level) => set({ level })} options={L.levels.map((v) => ({ value: v, label: w.t(v === 'any' ? 'learn.anyLevel' : (`learn.level.${v}` as WordKey)) }))} layout="menu" flush testID="learn-level" />
          <Choice first={[ANY]} label={w.t('events.about.language')} value={filters.language} onChange={(language) => set({ language })} options={[{ value: ANY, label: w.t('events.noLanguage') }, ...languageOptions(w.lang)]} layout="menu" search={{ label: w.t('events.languageSearch'), empty: (query) => w.t('country.noResults', { query }) }} flush testID="learn-language" />
          <Button fullWidth label={w.t('learn.showResults')} onPress={() => setFiltering(false)} testID="learn-filter-done" />
        </View>
      </AppSheet>
    </>
  );
}

/** A plain list of short lines with ticks: what you will learn. */
function Outcomes({ list }: { list: string[] }) {
  const { w } = useApp();
  const { colors } = useTheme();
  if (!list.length) return null;
  return (
    <Padded>
      <View style={{ gap: space.sm }} testID="learn-outcomes">
        <Text variant="heading.card" accessibilityRole="header">{w.t('learn.outcomes')}</Text>
        {list.map((o, k) => (
          <View key={k} style={{ flexDirection: 'row', gap: space.sm }}>
            <Icon name="check" size={iconSize.sm} color={colors.state.success.text} />
            <Text variant="body.primary" style={{ flex: 1 }} {...AUTO}>{o}</Text>
          </View>
        ))}
      </View>
    </Padded>
  );
}

async function copyAddress(link: string): Promise<boolean> {
  try {
    if (Platform.OS === 'web') await navigator.clipboard.writeText(link);
    else await Share.share({ message: link });
    return true;
  } catch {
    return false;
  }
}

export function LessonPage({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const [id, setId] = useState(chosenLesson);
  useEffect(() => onLessonChange(() => setId(chosenLesson())), []);
  const [l, setL] = useState<LessonView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [startAt, setStartAt] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'save' | 'questions' | 'ratings' | 'report'>(null);
  const [keeping, setKeeping] = useState(false);
  const keep = useKeepUpToggle();
  const player = useRef<LessonPlayerHandle | null>(null);
  const load = useCallback(async () => {
    if (!id) return setProblem(w.t('learn.gone'));
    setProblem(null);
    const r = await session.api.get<{ lesson: LessonView }>(`/v1/learn/lessons/${id}`);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('learn.offline') : (r.message ?? w.t('common.somethingWrong')));
    const v = r.data.lesson;
    // Carry on where the person stopped; a finished lesson starts again.
    const at = v.progress && !v.progress.finished && v.progress.at < v.seconds - 5 ? v.progress.at : 0;
    setStartAt(at);
    setStep(stepAt(v.stepList, at));
    setKeeping(v.keepingUp);
    setL(v);
  }, [id, session, w]);
  useEffect(() => {
    setL(null);
    void load();
  }, [load]);
  const watched = useCallback((at: number, spans: Watched) => {
    if (!id) return;
    void saveProgress(session, id, at, spans).then((s) => {
      if (!s) return;
      setL((v) => (v && v.id === id ? { ...v, progress: { at, finishedSteps: s.finishedSteps, finished: s.finished } } : v));
      if (s.coursesFinished.length) setNote(w.t('learn.courseFinished'));
      else if (s.finishedNow) setNote(w.t('learn.lessonFinished'));
    });
  }, [id, session, w]);
  if (!l)
    return (
      <Page testID="screen-learn.lesson">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="lesson-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const own = l.access === 'teacher';
  const done = new Set(l.progress?.finishedSteps ?? []);
  const next = l.courses.find((c) => c.next)?.next ?? null;
  const who = teacherName(w, l.teacher);
  const chapter = (at: number) => player.current?.seek(at);
  const meta = facts([l.language ? languageName(l.language, w.lang) : null, w.t(`learn.subject.${l.subject}` as WordKey), l.level === 'any' ? null : w.t(`learn.level.${l.level}` as WordKey), clock(l.seconds)]);
  return (
    <Page testID="screen-learn.lesson">
      {/* The video sits straight under the bar, edge to edge, like a wide video's page. */}
      <View style={{ gap: parts.page.stackGap, marginTop: -edge }}>
        <LessonPlayer lesson={l} startAt={startAt} next={Boolean(next)} onStep={setStep} onWatched={watched} onNext={() => next && openLesson(nav, next)} control={player} />
        <Padded>
          <Text variant="heading.section" accessibilityRole="header" {...AUTO} testID="lesson-title">{l.title ?? w.t('learn.untitled')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }}>
            <Text variant="body.secondary" tone="secondary">{meta}</Text>
            <Stars average={l.ratings.average} testID="lesson-average" />
          </View>
          {note ? <Banner tone="success" icon="check" message={note} {...(own ? {} : { action: { label: w.t('learn.rate'), onPress: () => setSheet('ratings') } })} testID="lesson-note" /> : null}
          {l.status ? <Banner tone="info" icon="pending" message={w.t(l.status === 'removed' ? 'learn.removedLine' : 'learn.checkingLine')} testID="lesson-status" /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
            <PersonDoor person={l.teacher}><Avatar name={who} size={parts.thread.avatar} hue={threadHue(l.teacher?.userId)} /></PersonDoor>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2 }}>
              <Text variant="body.primary" style={{ fontWeight: '600' }} testID="lesson-teacher">{who}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                {l.teacher?.username ? <Text variant="meta.footnote" tone="secondary" style={{ flexShrink: 1 }}>{isolate(`@${l.teacher.username}`)}</Text> : null}
                {l.teacher?.country ? <Flag code={l.teacher.country} size={iconSize.xs} /> : null}
              </View>
            </View>
            {own || !l.teacher ? null : <Button size="sm" selected={keeping} icon={keeping ? 'check' : 'add'} label={w.t(keeping ? 'video.rail.keeping' : 'video.rail.keepUp')} accessibilityLabel={w.t(keeping ? 'video.keepingUpName' : 'video.keepUpWith', { name: who })} onPress={() => keep.toggle(l.teacher!.userId, who, !keeping, setKeeping)} testID="lesson-keep-up" />}
          </View>
          <KeepUpUndo state={keep} testID="lesson-keep-undo" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {own ? <Button size="sm" variant="secondary" icon="edit" label={w.t('learn.editLesson')} onPress={() => editLesson(nav, l.id)} testID="lesson-edit" /> : null}
            {own ? <BringButton kind="lesson" id={l.id} title={l.title ?? ''} /> : null}
            {/* A lesson of a paid course is kept by having the course, so lists hold only lessons with their own link. */}
            {own || l.access !== 'free' ? null : <Button size="sm" variant="secondary" icon="rail-save" label={w.t('video.rail.save')} onPress={() => setSheet('save')} testID="lesson-save" />}
            <Button size="sm" variant="secondary" icon="link" label={w.t('links.copy')} onPress={() => void copyAddress(l.link).then((ok) => setNote(w.t(ok ? 'video.more.copied' : 'links.cantCopy')))} testID="lesson-link" />
          </View>
          {own && l.finishedBy ? <Text variant="meta.footnote" tone="secondary" testID="lesson-finished-by">{w.t('learn.finishedBy', { count: w.number(l.finishedBy) })}</Text> : null}
        </Padded>
      </View>
      {l.courses.length ? (
        <Section>
          {l.courses.map((c) => <Row key={c.id} icon="learn" title={c.title} detail={w.t('learn.partOf')} onPress={() => openCourse(nav, c.id)} testID={`lesson-course-${c.id}`} />)}
          {next ? <Row icon="play" title={w.t('learn.nextLesson')} onPress={() => openLesson(nav, next)} testID="lesson-next" /> : null}
        </Section>
      ) : null}
      {l.stepList.length > 1 ? (
        <Section title={w.t('learn.stepsTitle')}>
          {l.stepList.map((s, k) => (
            <Row
              key={k}
              leading={<View style={{ width: touchTarget.min - space.md, height: touchTarget.min - space.md, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: done.has(k) ? colors.connection.fill : k === step ? colors.brand.fill : colors.background.secondary }}>{done.has(k) ? <Icon name="check" size={iconSize.sm} color={colors.brand.onFill} /> : <Text variant="label.control" color={k === step ? colors.brand.onFill : colors.text.secondary}>{w.number(k + 1)}</Text>}</View>}
              title={s.title ?? w.t('learn.step', { n: k + 1 })}
              detail={facts([clock(s.to - s.from), done.has(k) ? w.t('learn.finished') : k === step ? w.t('learn.playingNow') : null])}
              onPress={() => player.current?.seek(s.from)}
              action
              testID={`lesson-step-${k + 1}`}
            />
          ))}
        </Section>
      ) : null}
      <Outcomes list={l.outcomes} />
      {l.about ? <Padded><Text variant="body.primary" {...AUTO} testID="lesson-about">{l.about}</Text></Padded> : null}
      {l.chapters.length ? (
        <Section title={w.t('learn.chapters')}>
          {l.chapters.map((c, k) => <Row key={k} icon="play" title={c.title} detail={clock(c.at)} onPress={() => chapter(c.at)} action testID={`lesson-chapter-${k + 1}`} />)}
        </Section>
      ) : null}
      <Section>
        <Row icon="rail-comments" title={w.t('learn.questions')} detail={w.t(own ? 'learn.questionsOwn' : 'learn.questionsHint')} onPress={() => setSheet('questions')} testID="lesson-questions" />
        <Row icon="mutual-yes" title={w.t('learn.ratings')} detail={w.t(l.ratings.average === null ? 'learn.ratingsNone' : 'learn.ratingsWho', { count: L.ratings.averageFrom })} onPress={() => setSheet('ratings')} testID="lesson-ratings" />
        {own ? null : <Row icon="report" title={w.t('learn.report')} onPress={() => setSheet('report')} danger testID="lesson-report" />}
      </Section>
      <SaveToSheet videoId={l.id} open={sheet === 'save'} onClose={() => setSheet(null)} onPhone={() => undefined} phoneOff testID="lesson-save-sheet" />
      {sheet === 'questions' ? <Questions l={l} step={step} own={own} onClose={() => setSheet(null)} /> : null}
      {sheet === 'ratings' ? <RatingSheet kind="lesson" id={l.id} onClose={() => setSheet(null)} onChange={(ratings) => setL((v) => (v ? { ...v, ratings } : v))} /> : null}
      <AppSheet open={sheet === 'report'} title={w.t('learn.report')} onClose={() => setSheet(null)} testID="lesson-report-sheet">
        <ReportForm nav={nav} about={{ from: { kind: 'post', id: l.id }, creator: l.teacher ? { userId: l.teacher.userId, username: l.teacher.username, name: who } : null }} onDone={() => setSheet(null)} onCancel={() => setSheet(null)} testID="lesson-report-form" />
      </AppSheet>
      {snap.connection === 'offline' ? <Padded><Text variant="meta.footnote" tone="secondary" testID="lesson-waiting">{w.t('learn.savedHere')}</Text></Padded> : null}
    </Page>
  );
}

type Question = { id: string; step: number; words: string; at: string; edited: boolean; by: { userId: string; name: string | null; username: string | null }; isYou: boolean; canEdit: boolean; answer: { words: string; at: string; by: { userId: string; name: string | null; username: string | null } } | null };

/** Questions on a lesson, drawn and written like every thread in YuhShi (rule 24): learners ask, the teacher answers. */
function Questions({ l, step, own, onClose }: { l: LessonView; step: number; own: boolean; onClose: () => void }) {
  const { w, session, snap } = useApp();
  const [list, setList] = useState<Question[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [words, setWords] = useState('');
  const [doing, setDoing] = useState<{ what: 'edit' | 'answer'; q: Question } | null>(null);
  const [busy, setBusy] = useState(false);
  const take = useCallback((r: { ok: true; data: { questions: Question[] } } | { ok: false; kind?: string; message?: string | null }) => {
    if (r.ok) {
      setList(r.data.questions);
      setProblem(null);
    } else setProblem(r.kind === 'offline' ? w.t('learn.offline') : (r.message ?? w.t('common.somethingWrong')));
    return r.ok;
  }, [w]);
  // Couldn't be read: said so with Try again, never "no questions yet".
  const [failed, setFailed] = useState(false);
  const read = useCallback(() => {
    setFailed(false);
    void session.api.get<{ questions: Question[] }>(`/v1/learn/lessons/${l.id}/questions`).then((r) => {
      if (r.ok) take(r);
      else setFailed(true);
    });
  }, [session, l.id, take]);
  useEffect(read, [read]);
  const send = async () => {
    const text = words.trim();
    if (!text || busy) return;
    setBusy(true);
    const r = doing?.what === 'edit' ? await session.api.put<{ questions: Question[] }>(`/v1/learn/questions/${doing.q.id}`, { words: text }) : doing ? await session.api.post<{ questions: Question[] }>(`/v1/learn/questions/${doing.q.id}/answer`, { words: text }) : await session.api.post<{ questions: Question[] }>(`/v1/learn/lessons/${l.id}/questions`, { words: text, step });
    setBusy(false);
    // Words that couldn't be sent stay in the box.
    if (take(r as never)) {
      setWords('');
      setDoing(null);
    }
  };
  const remove = async (q: Question) => void take((await session.api.del<{ questions: Question[] }>(`/v1/learn/questions/${q.id}`)) as never);
  const nameOf = (p: Question['by']) => (p.username ? `@${p.username}` : (p.name ?? w.t('video.someone')));
  const age = snap.me && !snap.me.ageChecked;
  const writes = !age && (!own || doing !== null);
  const action = (label: string, onPress: () => void, testID: string) => (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ minHeight: touchTarget.min, justifyContent: 'center', paddingEnd: space.md }} testID={testID}>
      <Text variant="meta.footnote" tone="secondary" style={{ fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
  return (
    <AppSheet
      open
      title={w.t('learn.questions')}
      onClose={onClose}
      testID="questions-sheet"
      footer={writes ? (
        <Composer
          label={w.t(doing?.what === 'answer' ? 'learn.answerAs' : 'learn.askAs', { name: snap.me?.displayName ?? '' })}
          hint={w.t('learn.questionsHint')}
          value={words}
          onChangeText={setWords}
          link={linkWhileWriting(words, 'questions-link-writing')}
          onSend={() => void send()}
          sendLabel={w.t(doing?.what === 'answer' ? 'learn.answer' : 'learn.ask')}
          replying={doing ? { lead: w.t(doing.what === 'answer' ? 'learn.answering' : 'learn.changing'), name: nameOf(doing.q.by), cancelLabel: w.t('common.cancel'), onCancel: () => { setDoing(null); setWords(''); } } : null}
          maxLength={doing?.what === 'answer' ? L.questions.answerMaxChars : L.questions.maxChars}
          canSend={Boolean(words.trim()) && !busy}
          note={problem}
          collapsible
          testID="questions-bar"
          sendTestID="questions-send"
        />
      ) : undefined}
    >
      <View style={{ gap: space.xs }}>
        {age ? <Banner tone="info" icon="safety" message={w.t('learn.ageFirst')} testID="questions-age" /> : null}
        {problem && !writes ? <Banner tone="info" icon="offline" message={problem} testID="questions-problem" /> : null}
        {list === null ? failed ? <CouldntLoad onRetry={read} testID="questions-no-load" /> : <Skeleton shape="list" rows={3} /> : null}
        {list && !list.length ? <Text variant="body.secondary" tone="secondary" testID="questions-none">{w.t(own ? 'learn.noQuestionsOwn' : 'learn.noQuestions')}</Text> : null}
        {(list ?? []).map((q) => {
          const hue = threadHue(q.by.userId);
          const answerHue = threadHue(q.answer?.by.userId);
          return (
            <View key={q.id} testID={`question-${q.id}`}>
              <ThreadItem
                avatar={<Avatar name={q.by.name ?? nameOf(q.by)} size={parts.thread.avatar} hue={hue} />}
                meta={<Text variant="meta.footnote" tone="secondary">{facts([nameOf(q.by), w.ago(q.at).short, l.stepList.length > 1 ? w.t('learn.step', { n: q.step + 1 }) : null, q.edited ? w.t('learn.edited') : null])}</Text>}
                lineBelow={q.answer ? hue : null}
                actions={
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                    {own ? action(w.t(q.answer ? 'learn.changeAnswer' : 'learn.answer'), () => { setDoing({ what: 'answer', q }); setWords(q.answer?.words ?? ''); }, `question-${q.id}-answer`) : null}
                    {q.canEdit ? action(w.t('learn.change'), () => { setDoing({ what: 'edit', q }); setWords(q.words); }, `question-${q.id}-edit`) : null}
                    {own || q.isYou ? action(w.t('learn.remove'), () => void remove(q), `question-${q.id}-remove`) : null}
                  </View>
                }
              >
                <Text variant="body.primary" {...AUTO}>{q.words}</Text>
                <LinkPreviewFor words={q.words} testID={`question-${q.id}-link`} />
              </ThreadItem>
              {q.answer ? (
                <ThreadItem reply elbow={answerHue} avatar={<Avatar name={q.answer.by.name ?? nameOf(q.answer.by)} size={parts.thread.replyAvatar} hue={answerHue} />} meta={<Text variant="meta.footnote" tone="secondary">{facts([nameOf(q.answer.by), w.t('learn.teacher'), w.ago(q.answer.at).short])}</Text>} testID={`question-${q.id}-answered`}>
                  <Text variant="body.primary" {...AUTO}>{q.answer.words}</Text>
                  <LinkPreviewFor words={q.answer.words} testID={`question-${q.id}-answer-link`} />
                </ThreadItem>
              ) : null}
            </View>
          );
        })}
      </View>
    </AppSheet>
  );
}

type Review = { userId: string; name: string | null; username: string | null; stars: number; words: string; at: string; editedAt: string | null; isYou: boolean };

/** Stars and words from people who finished; yours can be changed or taken away at any time. */
function RatingSheet({ kind, id, onClose, onChange }: { kind: 'lesson' | 'course'; id: string; onClose: () => void; onChange: (r: Ratings) => void }) {
  const { w, session } = useApp();
  const [data, setData] = useState<(Ratings & { canRate: boolean; reviews: Review[] }) | null>(null);
  const [stars, setStars] = useState<number | null>(null);
  const [words, setWords] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const said = (r: { kind?: string; message?: string | null }) => setProblem(r.kind === 'offline' ? w.t('learn.offline') : (r.message ?? w.t('common.somethingWrong')));
  const load = useCallback(async () => {
    const r = await session.api.get<Ratings & { canRate: boolean; reviews: Review[] }>(`/v1/learn/ratings?kind=${kind}&id=${id}`);
    if (!r.ok) return said(r);
    setData(r.data);
    setStars(r.data.yours?.stars ?? null);
    setWords(r.data.yours?.words ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, kind, id]);
  useEffect(() => void load(), [load]);
  const send = async () => {
    setBusy(true);
    setProblem(null);
    const r = await session.api.put<Ratings>('/v1/learn/ratings', { kind, id, stars, words });
    setBusy(false);
    if (!r.ok) return said(r);
    setSaved(true);
    onChange({ average: r.data.average, yours: r.data.yours });
    void load();
  };
  const remove = async () => {
    const r = await session.api.del(`/v1/learn/ratings?kind=${kind}&id=${id}`);
    if (!r.ok) return said(r);
    setSaved(false);
    onChange({ average: data?.average ?? null, yours: null });
    void load();
  };
  const scale = [1, 2, 3, 4, 5].map((n) => w.t(`learn.star.${n}` as WordKey)) as [string, string, string, string, string];
  return (
    <AppSheet open title={w.t('learn.ratings')} onClose={onClose} testID="ratings-sheet">
      <View style={{ gap: space.md }}>
        {problem ? <Banner tone="info" icon="offline" message={problem} testID="ratings-problem" /> : null}
        {!data && !problem ? <Skeleton shape="list" rows={2} /> : null}
        {data ? <Text variant="body.secondary" tone="secondary" testID="ratings-line">{data.average === null ? w.t('learn.ratingsNone', { count: L.ratings.averageFrom }) : w.t('learn.starsSaid', { n: w.number(data.average, { minimumFractionDigits: 1 }) })}</Text> : null}
        {data?.canRate ? (
          <View style={{ gap: space.md }}>
            <StarRating value={stars} onChange={(n) => { setStars(n); setSaved(false); }} words={scale} label={w.t('learn.yourRating')} testID="rate-stars" />
            <TextField label={w.t('learn.ratingWords')} hint={w.t('learn.ratingWordsHint')} value={words} onChangeText={(t) => { setWords(t); setSaved(false); }} multiline maxLength={L.ratings.wordsMaxChars} counter testID="rate-words" />
            <Button fullWidth label={w.t(data.yours ? 'learn.ratingChange' : 'learn.rate')} needs={[!stars && w.t('need.stars')]} loading={busy} onPress={() => void send()} testID="rate-send" />
            {saved ? <Banner tone="success" icon="check" message={w.t('learn.ratingSaved')} testID="rate-saved" /> : null}
            {data.yours ? <Button fullWidth variant="ghost" icon="delete" label={w.t('learn.ratingRemove')} onPress={() => void remove()} testID="rate-remove" /> : null}
          </View>
        ) : data ? <Text variant="body.secondary" tone="secondary" testID="ratings-finish-first">{w.t('learn.finishFirst')}</Text> : null}
        {data?.reviews.map((r) => (
          <ThreadItem key={r.userId} avatar={<PersonDoor person={r} name={r.name ?? r.username ?? ''}><Avatar name={r.name ?? r.username ?? ''} size={parts.thread.avatar} hue={threadHue(r.userId)} /></PersonDoor>} meta={<Text variant="meta.footnote" tone="secondary" accessibilityLabel={`${r.username ? `@${r.username}` : (r.name ?? '')}. ${w.t('learn.starsSaid', { n: w.number(r.stars) })}`}>{facts([r.username ? `@${r.username}` : (r.name ?? w.t('video.someone')), `★ ${w.number(r.stars)}`, w.ago(r.editedAt ?? r.at).short, r.editedAt ? w.t('learn.edited') : null])}</Text>} testID={`review-${r.userId}`}>
            <Text variant="body.primary" {...AUTO}>{r.words}</Text>
          </ThreadItem>
        ))}
      </View>
    </AppSheet>
  );
}

export function CoursePage({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const price = usePrice();
  const id = useMemo(chosenCourse, []);
  const [c, setC] = useState<CourseView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'ratings' | 'delete' | 'leave' | 'close' | 'report'>(null);
  const load = useCallback(async () => {
    if (!id) return setProblem(w.t('learn.gone'));
    const r = await session.api.get<{ course: CourseView }>(`/v1/learn/courses/${id}`);
    if (r.ok) {
      setC(r.data.course);
      setProblem(null);
    } else setProblem(r.kind === 'offline' ? w.t('learn.offline') : (r.message ?? w.t('common.somethingWrong')));
  }, [id, session, w]);
  useEffect(() => {
    // By the teacher's own link: said before the price is asked, so the teacher's part is right from the start.
    const by = id ? cameBy() : null;
    if (by) void session.api.post(`/v1/learn/courses/${id}/came`, { by }).then(() => load());
    else void load();
  }, [load, id, session]);
  // Paid, and still being confirmed: looked at again until it is theirs.
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!waiting || c?.joined) return;
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [waiting, c?.joined, load]);
  const pay = async () => {
    setBusy('buy');
    setNote(null);
    const how = await buy({ kind: 'course', id: id! });
    setBusy(null);
    setWaiting(how === 'waiting');
    if (how === 'paid') setNote(w.t('learn.boughtNote'));
    // Closed without paying: read again too, in case it was paid from YuhCart or another device meanwhile.
    await load();
  };
  const act = async (what: 'join' | 'leave' | 'open' | 'close') => {
    setBusy(what);
    setProblem(null);
    const r = await session.api.post<{ course: CourseView | null }>(`/v1/learn/courses/${id}/${what}`);
    setBusy(null);
    setSheet(null);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('learn.offline') : (r.message ?? w.t('common.somethingWrong')));
    if (!r.data.course) return nav.back();
    setC(r.data.course);
    if (what === 'open') setNote(w.t(r.data.course.status === 'review' ? 'learn.sentForReview' : 'learn.courseOpen'));
  };
  const remove = async () => {
    setBusy('delete');
    const r = await session.api.del(`/v1/learn/courses/${id}`);
    setBusy(null);
    setSheet(null);
    if (r.ok) return nav.back();
    setProblem(r.kind === 'offline' ? w.t('learn.offline') : (r.message ?? w.t('common.somethingWrong')));
  };
  if (!c)
    return (
      <Page testID="screen-learn.course">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="course-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const lessons = c.lessons ?? [];
  const who = teacherName(w, c.teacher);
  const meta = facts([w.tn('learn.lessons', c.lessonCount), w.t('learn.minutes', { n: w.number(Math.round(c.seconds / 60)) }), w.t(`learn.subject.${c.subject}` as WordKey), c.level === 'any' ? null : w.t(`learn.level.${c.level}` as WordKey), c.language ? languageName(c.language, w.lang) : null]);
  const preview = lessons.find((x) => x.preview && x.open);
  const inIt = c.joined || (!c.priceCents && c.status === 'open');
  const first = c.next ? (lessons.some((x) => x.progress) ? 'learn.carryOn' : 'learn.start') : null;
  return (
    <Page testID="screen-learn.course">
      <Padded>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' }}>
          <Text variant="label.control" tone="secondary">{w.t('learn.course')}</Text>
          {c.youTeach ? <Text variant="label.control" testID="course-status">{w.t(`learn.status.${c.status}` as WordKey)}</Text> : null}
        </View>
        <Text variant="heading.section" accessibilityRole="header" {...AUTO} testID="course-title">{c.title}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs }}>
          <Text variant="body.primary" style={{ flexShrink: 1 }}>{who}</Text>
          {c.teacher?.country ? <Flag code={c.teacher.country} size={iconSize.sm} /> : null}
        </View>
        {c.teacher ? <View style={{ flexDirection: 'row' }}><ShopButton userId={c.teacher.userId} nav={nav} /></View> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm }}>
          <Text variant="body.secondary" tone="secondary">{meta}</Text>
          <Stars average={c.ratings?.average ?? null} testID="course-average" />
        </View>
        {problem ? <Banner tone="info" icon="learn" message={problem} testID="course-problem" /> : null}
        {note ? <Banner tone="success" icon="check" message={note} testID="course-note" /> : null}
        {c.youTeach && c.status === 'refused' && c.reason ? <Banner tone="warning" icon="edit" message={w.t('learn.refusedBecause', { reason: c.reason })} testID="course-refused" /> : null}
        {c.youTeach && c.status === 'review' ? <Banner tone="info" icon="pending" message={w.t('learn.reviewLine')} testID="course-review" /> : null}
        {!c.youTeach ? (
          c.joined ? (
            <>
              {c.finished ? <Banner tone="success" icon="check" message={w.t('learn.courseFinished')} action={{ label: w.t('learn.rate'), onPress: () => setSheet('ratings') }} testID="course-finished" /> : null}
              {c.finished ? <Button fullWidth variant="secondary" icon="learn" label={w.t('cert.fromCourse')} onPress={() => openCertificates(nav, c.id)} testID="course-certificate" /> : null}
              {first ? <Button fullWidth icon="play" label={w.t(first)} onPress={() => openLesson(nav, c.next!)} testID="course-go" /> : null}
            </>
          ) : c.priceCents ? (
            <>
              <Text variant="heading.card" testID="course-price">{price(c.priceCents, c.youTeach)}</Text>
              {waiting ? <Banner tone="info" icon="pending" message={w.t('learn.payWaiting')} testID="course-pay-waiting" /> : (
                <>
                  <Button fullWidth icon="wallet" label={w.t('learn.buy')} loading={busy === 'buy'} onPress={() => void pay()} testID="course-buy" />
                  <AddToCart kind="course" id={c.id} title={c.title} fullWidth testID="course-cart" />
                </>
              )}
              <Text variant="meta.footnote" tone="secondary" testID="course-buy-hint">{w.t('learn.buyHint', { days: w.number(orderKind('file').reviewWindowDays) })}</Text>
              {preview ? <Button fullWidth variant="secondary" icon="play" label={w.t('learn.watchPreview')} onPress={() => openLesson(nav, preview.id)} testID="course-preview" /> : null}
            </>
          ) : (
            <>
              <Button fullWidth icon="learn" label={w.t('learn.join')} loading={busy === 'join'} onPress={() => void act('join')} testID="course-join" />
              <Text variant="meta.footnote" tone="secondary">{w.t('learn.joinHint')}</Text>
            </>
          )
        ) : (
          <View style={{ gap: space.sm }}>
            {c.status === 'open' || c.status === 'review' ? null : (
              <>
                <Button fullWidth icon="send" label={w.t(c.priceCents ? 'learn.sendForReview' : 'learn.openCourse')} loading={busy === 'open'} onPress={() => void act('open')} testID="course-open" />
                {c.priceCents ? <Text variant="meta.footnote" tone="secondary" testID="course-paid-note">{w.t('learn.paidNote')}</Text> : null}
              </>
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button size="sm" variant="secondary" icon="edit" label={w.t('learn.editCourse')} onPress={() => editCourse(nav, c)} testID="course-edit" />
              {c.status === 'open' ? <BringButton kind="course" id={c.id} title={c.title} /> : null}
              {c.status === 'open' ? <Button size="sm" variant="secondary" icon="lock" label={w.t('learn.closeCourse')} onPress={() => setSheet('close')} testID="course-close" /> : null}
              <Button size="sm" variant="secondary" icon="delete" label={w.t('learn.deleteCourse')} onPress={() => setSheet('delete')} testID="course-delete" />
            </View>
            {c.learners ? <Text variant="meta.footnote" tone="secondary" testID="course-learners">{w.t('learn.learners', { count: w.number(c.learners) })}</Text> : null}
          </View>
        )}
        {c.status === 'open' || c.joined ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{c.joined ? <ThingAlertsButton target="course" id={c.id} name={c.title} /> : null}<Button size="sm" variant="secondary" icon="link" label={w.t('links.copy')} onPress={() => void copyAddress(c.link).then((ok) => setNote(w.t(ok ? 'video.more.copied' : 'links.cantCopy')))} testID="course-link" /></View> : null}
        {c.youTeach && c.priceCents && c.status === 'open' ? <Text variant="meta.footnote" tone="secondary" testID="course-own-link">{w.t('learn.ownLink', { share: w.number(creatorShares.market.learnOwnLink, { style: 'percent' }), usual: w.number(creatorShares.market.learnThroughYuhshi, { style: 'percent' }), days: w.number(L.course.paid.ownLink.days) })}</Text> : null}
      </Padded>
      {/* In the course, its live classes come first; to everyone else they are one more thing it has. */}
      {c.joined || c.youTeach ? <LiveClasses course={c} /> : null}
      <Outcomes list={c.outcomes} />
      {c.about ? <Padded><Text variant="body.primary" {...AUTO} testID="course-about">{c.about}</Text></Padded> : null}
      {c.joined || c.youTeach ? null : <LiveClasses course={c} />}
      <Padded>
        <Text variant="heading.card" accessibilityRole="header">{w.t('learn.view.lessons')}</Text>
        {lessons.length ? <View>{lessons.map((x) => <LessonCard key={x.id} id={x.id} lesson={{ ...x, teacher: null }} nav={nav} preview={x.preview && Boolean(c.priceCents) && !inIt} locked={!x.open} />)}</View> : <Text variant="body.secondary" tone="secondary" testID="course-empty">{w.t('learn.courseEmpty')}</Text>}
      </Padded>
      <Section>
        <Row icon="mutual-yes" title={w.t('learn.ratings')} detail={w.t(c.ratings?.average == null ? 'learn.ratingsNone' : 'learn.ratingsWho', { count: L.ratings.averageFrom })} onPress={() => setSheet('ratings')} testID="course-ratings" />
        {c.orderId ? <Row icon="wallet" title={w.t('learn.yourOrder')} detail={w.t('learn.orderHint')} onPress={() => openOrder(nav, c.orderId!)} testID="course-order" /> : null}
        {c.joined && !c.bought ? <Row icon="leave" title={w.t('learn.leaveCourse')} onPress={() => setSheet('leave')} leaving action testID="course-leave" /> : null}
        {c.youTeach || !c.teacher ? null : <Row icon="report" title={w.t('learn.reportCourse')} onPress={() => (lessons.some((x) => x.open) ? setSheet('report') : nav.open('settings.safety.report'))} danger testID="course-report" />}
      </Section>
      {sheet === 'ratings' ? <RatingSheet kind="course" id={c.id} onClose={() => setSheet(null)} onChange={(ratings) => setC((v) => (v ? { ...v, ratings } : v))} /> : null}
      <AppSheet open={sheet === 'delete' || sheet === 'leave' || sheet === 'close'} title={w.t(sheet === 'leave' ? 'learn.leaveCourse' : sheet === 'close' ? 'learn.closeCourse' : 'learn.deleteCourse')} onClose={() => setSheet(null)} testID="course-sure">
        <View style={{ gap: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t(sheet === 'leave' ? 'learn.leaveSure' : sheet === 'close' ? 'learn.closeSure' : 'learn.deleteSure')}</Text>
          <Button fullWidth variant="destructive" label={w.t(sheet === 'leave' ? 'learn.leaveCourse' : sheet === 'close' ? 'learn.closeCourse' : 'learn.deleteCourse')} loading={busy !== null} onPress={() => void (sheet === 'leave' ? act('leave') : sheet === 'close' ? act('close') : remove())} testID="course-sure-yes" />
        </View>
      </AppSheet>
      <AppSheet open={sheet === 'report'} title={w.t('learn.reportCourse')} onClose={() => setSheet(null)} testID="course-report-sheet">
        {/* A course is reported through one of its lessons the reader can see, so the safety team opens the real video. */}
        <ReportForm nav={nav} about={lessons.some((x) => x.open) && c.teacher ? { from: { kind: 'post', id: lessons.find((x) => x.open)!.id }, creator: { userId: c.teacher.userId, username: c.teacher.username, name: who } } : undefined} onDone={() => setSheet(null)} onCancel={() => setSheet(null)} testID="course-report-form" />
      </AppSheet>
    </Page>
  );
}
