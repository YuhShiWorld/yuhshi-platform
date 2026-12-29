/**
 * What a teacher adds to a YuhLesson (its subject, what people will learn, chapters, and the YuhSteps' titles and
 * cuts), and making or changing a YuhShi Course. The video itself, its words, captions and who sees it are changed in Your
 * videos, like every video.
 */
import { needChoice, needWords } from '../needs';
import { BeingChanged } from '../components/BeingChanged';
import { CouldntLoad, useLoaded } from '../components/CouldntLoad';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { creatorShares } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { clockOf, learn as L, lessonRules, secondsFrom, stepProblem, stepsMost, type Step } from '@yuhshi/registers/learn';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, IconButton, Row, Skeleton, Text, TextField } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import { languageOptions } from '../lists';
import { chosenLesson, courseChanging, openCourse, type CourseView, type LessonCardView, type LessonView } from '../learn-bus';
import type { Navigate } from './Shell';

const NONE = '__none';
type Problem = { field?: string; message: string } | null;

/** Short lines, one field each, with the next one offered once the last has words. */
function OutcomesField({ value, onChange, error }: { value: string[]; onChange: (v: string[]) => void; error?: string }) {
  const { w } = useApp();
  const rows = value.length < L.outcomes.max && value[value.length - 1] !== '' ? [...value, ''] : value;
  return (
    <View style={{ gap: space.sm }}>
      {rows.map((o, k) => (
        <TextField key={k} label={w.t('learn.outcomeN', { n: k + 1 })} hint={k === 0 ? w.t('learn.outcomesHint') : undefined} value={o} onChangeText={(t) => onChange(rows.map((x, i) => (i === k ? t : x)))} maxLength={L.outcomes.maxChars} error={k === 0 ? error : undefined} testID={`outcome-${k + 1}`} />
      ))}
    </View>
  );
}

/** Whether people without YuhShi find it: off until the teacher turns it on (registers/learn.v1.json publicPages). */
function PublicField({ value, onChange, testID }: { value: boolean; onChange: (v: boolean) => void; testID: string }) {
  const { w } = useApp();
  return <Check label={w.t('learn.public')} hint={w.t('learn.publicHint')} checked={value} onChange={onChange} testID={testID} flush />;
}

export function LessonEdit({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const id = useMemo(chosenLesson, []);
  const [l, setL] = useState<LessonView | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [subject, setSubject] = useState('');
  const [teaches, setTeaches] = useState(NONE);
  const [level, setLevel] = useState('any');
  const [onSite, setOnSite] = useState(false);
  const [outcomes, setOutcomes] = useState<string[]>([]);
  const [chapters, setChapters] = useState<Array<{ title: string; at: string }>>([]);
  // The cuts as the teacher types them: where each YuhStep after the first starts.
  const [steps, setSteps] = useState<Array<{ title: string; from: string }>>([]);
  const [busy, setBusy] = useState(false);
  const said = useCallback((r: { kind?: string; message?: string | null; field?: string }): Problem => ({ field: r.field, message: r.kind === 'offline' ? w.t('learn.offline') : (r.message ?? w.t('common.somethingWrong')) }), [w]);
  useEffect(() => {
    if (!id) return setProblem({ message: w.t('learn.gone') });
    void session.api.get<{ lesson: LessonView }>(`/v1/learn/lessons/${id}`).then((r) => {
      if (!r.ok) return setProblem(said(r));
      const v = r.data.lesson;
      setL(v);
      setSubject(v.subject);
      setTeaches(v.teaches ?? NONE);
      setLevel(v.level);
      setOnSite(v.searchable === true);
      setOutcomes(v.outcomes);
      setChapters(v.chapters.map((c) => ({ title: c.title, at: clockOf(c.at) })));
      setSteps(v.stepList.map((s) => ({ title: s.title ?? '', from: clockOf(s.from) })));
    });
  }, [id, session, said, w]);
  if (!l)
    return (
      <Page testID="screen-learn.lesson-edit">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem.message} testID="lesson-edit-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const most = stepsMost(l.seconds);
  /** What was typed as YuhSteps, or null when a time can't be read. */
  const typed = (): Step[] | null => {
    const starts = steps.map((s, k) => (k === 0 ? 0 : secondsFrom(s.from)));
    if (starts.some((s) => s === null)) return null;
    // Unchanged cuts keep their exact place: the clock shows whole seconds.
    const exact = (starts as number[]).map((s) => l.stepList.find((x) => Math.floor(x.from) === s)?.from ?? s);
    return steps.map((s, k) => ({ title: s.title.trim() || null, from: exact[k]!, to: k + 1 < steps.length ? exact[k + 1]! : l.stepList[l.stepList.length - 1]!.to }));
  };
  const save = async () => {
    const next = typed();
    const bad = next ? stepProblem(next, l.seconds) : 'order';
    if (bad) return setProblem({ field: 'steps', message: w.t(bad === 'short' ? 'learn.stepShort' : 'learn.stepOrder', { minutes: lessonRules.stepMin / 60 }) });
    const list = chapters.filter((c) => c.title.trim() || c.at.trim()).map((c) => ({ title: c.title, at: secondsFrom(c.at) }));
    if (list.some((c) => c.at === null || !c.title.trim())) return setProblem({ field: 'chapters', message: w.t('learn.chapterTime') });
    setBusy(true);
    setProblem(null);
    const r = await session.api.put(`/v1/learn/lessons/${l.id}`, { subject, teaches: subject === 'languages' && teaches !== NONE ? teaches : null, level, outcomes, chapters: list, searchable: onSite, ...(l.stepList.length > 1 ? { steps: next } : {}) });
    setBusy(false);
    if (r.ok) return nav.back();
    setProblem(said(r));
  };
  const err = (f: string) => (problem?.field === f ? problem.message : undefined);
  return (
    <Page testID="screen-learn.lesson-edit" footer={<>{problem ? <Banner tone="warning" icon="failed" message={problem.message} testID="lesson-edit-problem" /> : null}<Button fullWidth label={w.t('learn.save')} loading={busy} onPress={() => void save()} testID="lesson-edit-save" /></>}>
      <Padded>
        <Text variant="heading.card" accessibilityRole="header" {...({ dir: 'auto' } as object)}>{l.title ?? w.t('learn.untitled')}</Text>
        <Choice label={w.t('learn.subject')} value={subject} onChange={setSubject} options={L.subjects.map((s) => ({ value: s, label: w.t(`learn.subject.${s}` as WordKey) }))} layout="menu" flush testID="lesson-subject" />
        {subject === 'languages' ? (
          <>
          <Choice first={[NONE]} label={w.t('learn.teaches')} value={teaches} onChange={setTeaches} options={[{ value: NONE, label: w.t('learn.teachesNone') }, ...languageOptions(w.lang)]} layout="menu" search={{ label: w.t('events.languageSearch'), empty: (query) => w.t('country.noResults', { query }) }} flush testID="lesson-teaches" />
          <Text variant="meta.footnote" tone="secondary">{w.t('learn.teachesHint')}</Text>
          </>
        ) : null}
        <Choice order={{ fixed: 'scale' }} label={w.t('learn.level')} value={level} onChange={setLevel} options={L.levels.map((v) => ({ value: v, label: w.t(`learn.level.${v}` as WordKey) }))} layout="menu" flush testID="lesson-level" />
      </Padded>
      <Padded>
        <Text variant="heading.card" accessibilityRole="header">{w.t('learn.outcomes')}</Text>
        <OutcomesField value={outcomes} onChange={setOutcomes} error={err('outcomes')} />
      </Padded>
      {l.stepList.length > 1 ? (
        <Padded>
          <Text variant="heading.card" accessibilityRole="header">{w.t('learn.stepsTitle')}</Text>
          <Text variant="body.secondary" tone="secondary">{w.t('learn.stepsHint', { minutes: lessonRules.stepMin / 60, length: clockOf(l.seconds) })}</Text>
          {steps.map((s, k) => (
            <View key={k} style={{ gap: space.sm }} testID={`edit-step-${k + 1}`}>
              <TextField label={w.t('learn.stepTitle', { n: k + 1 })} value={s.title} onChangeText={(title) => setSteps(steps.map((x, i) => (i === k ? { ...x, title } : x)))} maxLength={L.stepTitleMaxChars} testID={`edit-step-${k + 1}-title`} />
              {k ? <TextField label={w.t('learn.stepStarts', { n: k + 1 })} value={s.from} onChangeText={(from) => setSteps(steps.map((x, i) => (i === k ? { ...x, from } : x)))} error={k === 1 ? err('steps') : undefined} testID={`edit-step-${k + 1}-from`} /> : null}
            </View>
          ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {steps.length < most ? <Button size="sm" variant="secondary" icon="add" label={w.t('learn.stepAdd')} onPress={() => setSteps([...steps, { title: '', from: clockOf(Math.max(0, l.seconds - lessonRules.stepMin)) }])} testID="edit-step-add" /> : null}
            {steps.length > 2 ? <Button size="sm" variant="secondary" icon="delete" label={w.t('learn.stepRemove')} onPress={() => setSteps(steps.slice(0, -1))} testID="edit-step-remove" /> : null}
          </View>
        </Padded>
      ) : null}
      <Padded>
        <Text variant="heading.card" accessibilityRole="header">{w.t('learn.chapters')}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('learn.chaptersHint')}</Text>
        {chapters.map((c, k) => (
          <View key={k} style={{ gap: space.sm }} testID={`edit-chapter-${k + 1}`}>
            <TextField label={w.t('learn.chapterTitle', { n: k + 1 })} value={c.title} onChangeText={(title) => setChapters(chapters.map((x, i) => (i === k ? { ...x, title } : x)))} maxLength={L.chapters.titleMaxChars} testID={`edit-chapter-${k + 1}-title`} />
            <TextField label={w.t('learn.chapterStarts', { n: k + 1 })} value={c.at} onChangeText={(at) => setChapters(chapters.map((x, i) => (i === k ? { ...x, at } : x)))} testID={`edit-chapter-${k + 1}-at`} />
          </View>
        ))}
        {err('chapters') ? <Text variant="meta.footnote" tone="secondary">{err('chapters')}</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {chapters.length < L.chapters.max ? <Button size="sm" variant="secondary" icon="add" label={w.t('learn.chapterAdd')} onPress={() => setChapters([...chapters, { title: '', at: chapters.length ? '' : '0:00' }])} testID="edit-chapter-add" /> : null}
          {chapters.length ? <Button size="sm" variant="secondary" icon="delete" label={w.t('learn.chapterRemove')} onPress={() => setChapters(chapters.slice(0, -1))} testID="edit-chapter-remove" /> : null}
        </View>
      </Padded>
      {l.visibility === 'everyone' ? <Padded><PublicField value={onSite} onChange={setOnSite} testID="lesson-public" /></Padded> : null}
      <Section>
        <Row icon="video" title={w.t('learn.videoWords')} detail={w.t('learn.videoWordsHint')} onPress={() => nav.open('discover.mine')} testID="lesson-edit-video" />
      </Section>
    </Page>
  );
}

export function CourseEdit({ nav }: { nav: Navigate }) {
  return <BeingChanged what={courseChanging} path={(id) => `/v1/learn/courses/${id}`} pick={(d: { course: CourseView }) => d.course}>{(was) => <CourseForm nav={nav} was={was} />}</BeingChanged>;
}

function CourseForm({ nav, was }: { nav: Navigate; was: CourseView | null }) {
  const { w, session } = useApp();
  const [title, setTitle] = useState(was?.title ?? '');
  const [about, setAbout] = useState(was?.about ?? '');
  const [subject, setSubject] = useState<string | null>(was?.subject ?? null);
  const [level, setLevel] = useState(was?.level ?? 'any');
  const [language, setLanguage] = useState(was ? (was.language ?? NONE) : w.lang);
  const [outcomes, setOutcomes] = useState<string[]>(was?.outcomes ?? []);
  const [audience, setAudience] = useState<'everyone' | 'connected'>(was?.audience ?? 'everyone');
  const [onSite, setOnSite] = useState(was?.searchable === true);
  const [paid, setPaid] = useState<'free' | 'paid'>(was?.priceCents ? 'paid' : 'free');
  const [price, setPrice] = useState(was?.priceCents ? String(was.priceCents / 100) : '');
  const priceHint = w.t('learn.priceHint', { from: L.course.paid.minCents / 100, to: L.course.paid.maxCents / 100, share: w.number(creatorShares.market.learnThroughYuhshi, { style: 'percent' }) });
  const [chosen, setChosen] = useState<string[]>((was?.lessons ?? []).map((x) => x.id));
  const [preview, setPreview] = useState<string>(was?.previewId ?? NONE);
  const [taster, setTaster] = useState<string>(was?.tasterId ?? NONE);
  const { data: mine, failed, again } = useLoaded(useCallback(() => session.api.get<{ lessons: LessonCardView[] }>('/v1/learn/lessons?view=teaching'), [session]), (d) => d.lessons.filter((x) => x.status !== 'removed'));
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState(false);
  const nameOf = (id: string) => mine?.find((x) => x.id === id)?.title ?? was?.lessons?.find((x) => x.id === id)?.title ?? w.t('learn.untitled');
  const move = (k: number, by: 1 | -1) => {
    const next = [...chosen];
    [next[k], next[k + by]] = [next[k + by]!, next[k]!];
    setChosen(next);
  };
  const cents = paid === 'free' ? null : Math.round(Number(price.replace(',', '.')) * 100);
  const send = async () => {
    if (paid === 'paid' && (!price.trim() || !Number.isFinite(cents))) return setProblem({ field: 'priceCents', message: priceHint });
    setBusy(true);
    setProblem(null);
    const body = { title, about, subject, level, language: language === NONE ? null : language, outcomes, audience, searchable: onSite && audience === 'everyone', priceCents: cents, lessons: chosen, previewId: paid === 'paid' && preview !== NONE && chosen.includes(preview) ? preview : null, tasterId: paid === 'paid' && taster !== NONE && chosen.includes(taster) ? taster : null };
    const r = was ? await session.api.put<{ course: CourseView }>(`/v1/learn/courses/${was.id}`, body) : await session.api.post<{ course: CourseView }>('/v1/learn/courses', body);
    setBusy(false);
    if (!r.ok) return setProblem({ field: r.field, message: r.kind === 'offline' ? w.t('learn.offline') : (r.message ?? w.t('common.somethingWrong')) });
    nav.back();
    if (!was) openCourse(nav, r.data.course.id);
  };
  const err = (f: string) => (problem?.field === f ? problem.message : undefined);
  const others = (mine ?? []).filter((x) => !chosen.includes(x.id));
  return (
    <Page testID="screen-learn.course-edit" footer={<>{problem ? <Banner tone="warning" icon="failed" message={problem.message} testID="course-edit-problem" /> : null}<Button fullWidth label={w.t(was ? 'learn.save' : 'learn.saveDraft')} needs={[needWords(w, title, { label: w.t('events.field.title'), field: 'course-title-field' }, 3), needChoice(w, subject, { label: w.t('learn.subject'), field: 'lesson-subject' })]} loading={busy} onPress={() => void send()} testID="course-save" /></>}>
      <Padded>
        <Text variant="body.secondary" tone="secondary">{w.t('learn.courseIntro', { count: lessonRules.courseMin, minutes: lessonRules.courseLessonMin / 60 })}</Text>
        <TextField label={w.t('events.field.title')} value={title} onChangeText={setTitle} maxLength={L.course.titleMaxChars} counter error={err('title')} testID="course-title-field" />
        <TextField label={w.t('events.field.about')} value={about} onChangeText={setAbout} maxLength={L.course.aboutMaxChars} multiline counter error={err('about')} testID="course-about-field" />
        <Choice label={w.t('learn.subject')} value={subject} onChange={setSubject} options={L.subjects.map((s) => ({ value: s, label: w.t(`learn.subject.${s}` as WordKey) }))} layout="menu" flush testID="course-subject" />
        <Choice order={{ fixed: 'scale' }} label={w.t('learn.level')} value={level} onChange={setLevel} options={L.levels.map((v) => ({ value: v, label: w.t(`learn.level.${v}` as WordKey) }))} layout="menu" flush testID="course-level" />
        <Choice first={[NONE]} label={w.t('events.about.language')} value={language} onChange={setLanguage} options={[{ value: NONE, label: w.t('events.noLanguage') }, ...languageOptions(w.lang)]} layout="menu" search={{ label: w.t('events.languageSearch'), empty: (query) => w.t('country.noResults', { query }) }} flush testID="course-language" />
      </Padded>
      <Padded>
        <Text variant="heading.card" accessibilityRole="header">{w.t('learn.outcomes')}</Text>
        <OutcomesField value={outcomes} onChange={setOutcomes} error={err('outcomes')} />
      </Padded>
      <Section title={w.t('learn.inCourse')} hint={w.t('learn.inCourseHint')}>
        {chosen.map((id, k) => (
          <Row
            key={id}
            leading={<Text variant="body.primary" tone="secondary">{w.number(k + 1)}</Text>}
            title={nameOf(id)}
            trailing={
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {k ? <IconButton icon="collapse" accessibilityLabel={w.t('learn.moveUp', { title: nameOf(id) })} onPress={() => move(k, -1)} testID={`course-up-${k + 1}`} /> : null}
                {k < chosen.length - 1 ? <IconButton icon="expand" accessibilityLabel={w.t('learn.moveDown', { title: nameOf(id) })} onPress={() => move(k, 1)} testID={`course-down-${k + 1}`} /> : null}
                <IconButton icon="close" accessibilityLabel={w.t('learn.takeOut', { title: nameOf(id) })} onPress={() => setChosen(chosen.filter((x) => x !== id))} testID={`course-out-${k + 1}`} />
              </View>
            }
            testID={`course-lesson-${k + 1}`}
          />
        ))}
        {!chosen.length ? <Row icon="learn" title={w.t('learn.courseEmpty')} testID="course-none-chosen" /> : null}
      </Section>
      {failed ? <Padded><CouldntLoad onRetry={again} testID="course-lessons-problem" /></Padded> : mine === null ? <Padded><Skeleton shape="list" rows={3} /></Padded> : others.length ? (
        <Section title={w.t('learn.addLessons')}>
          {others.map((x) => {
            const short = x.seconds < lessonRules.courseLessonMin;
            return <Row key={x.id} icon="add" title={x.title ?? w.t('learn.untitled')} detail={short ? w.t('learn.tooShort', { length: clockOf(x.seconds), minutes: lessonRules.courseLessonMin / 60 }) : clockOf(x.seconds)} {...(short ? {} : { onPress: () => setChosen([...chosen, x.id]), action: true })} testID={`course-add-${x.id}`} />;
          })}
        </Section>
      ) : null}
      <Padded>
        <Choice order={{ fixed: 'scale' }} label={w.t('events.whoSees')} value={audience} onChange={setAudience} options={(['everyone', 'connected'] as const).map((v) => ({ value: v, label: w.t(`video.visibility.${v}` as WordKey) }))} flush testID="course-audience" />
        {audience === 'everyone' ? <PublicField value={onSite} onChange={setOnSite} testID="course-public" /> : null}
        <Choice order={{ fixed: 'pairs' }} label={w.t('learn.price')} value={paid} onChange={setPaid} options={[{ value: 'free', label: w.t('learn.free') }, { value: 'paid', label: w.t('learn.paid') }]} flush testID="course-paid" />
        {paid === 'paid' ? (
          <>
            <TextField label={w.t('learn.priceField')} hint={priceHint} value={price} onChangeText={setPrice} keyboardType="decimal-pad" error={err('priceCents')} testID="course-price-field" />
            {chosen.length ? <Choice first={[NONE]} label={w.t('learn.freePreview')} value={chosen.includes(preview) ? preview : NONE} onChange={setPreview} options={[{ value: NONE, label: w.t('learn.noPreview') }, ...chosen.map((id) => ({ value: id, label: nameOf(id) }))]} layout="menu" flush testID="course-preview-choice" /> : null}
            {chosen.length ? <Choice first={[NONE]} label={w.t('learn.taster')} value={chosen.includes(taster) ? taster : NONE} onChange={setTaster} options={[{ value: NONE, label: w.t('learn.tasterNone') }, ...chosen.map((id) => ({ value: id, label: nameOf(id) }))]} layout="menu" flush testID="course-taster" /> : null}
            {chosen.length ? <Text variant="meta.footnote" tone="secondary">{w.t('learn.tasterHint')}</Text> : null}
            <Text variant="meta.footnote" tone="secondary">{w.t('learn.paidNote')}</Text>
          </>
        ) : null}
      </Padded>
    </Page>
  );
}
