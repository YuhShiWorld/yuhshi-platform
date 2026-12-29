/**
 * YuhSurvey for the people who answer (registers/insights.v1.json taking): the surveys they can choose, everything about
 * one before they start, the questions, and what happened with their answers and their pay.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { insights as R, answerFor, taskAnswers, type Answer, type Question } from '@yuhshi/registers/insights';
import { borderWidth, parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, EmptyState, Row, Skeleton, Text, TextField, useSpacing, useTheme } from '@yuhshi/ui';
import { dayWords, usd } from '../ads';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { PictureImage } from '../components/Still';
import { useApp } from '../context';
import { answeredSurvey, insightsProblem, openSurvey, type SurveyCard, type SurveyPage, type SurveyTake } from '../insights';
import { languageLabel } from '../lists';
import { openOutside } from '../outside';
import { breakable, isolate } from '../text-breaks';
import type { Navigate } from './Shell';
import { ReportSheet } from './WorkService';
import { needOnline, needWords } from '../needs';

const T = R.taking;
/** What a user test says in words of its own. */
const TEST_WHY: ReadonlyArray<NonNullable<SurveyPage['cannot']>> = ['closed', 'full', 'own', 'country', 'language'];

export function SurveyHome({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [open, setOpen] = useState<SurveyCard[] | null>(null);
  const [mine, setMine] = useState<SurveyTake[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([session.api.get<{ items: SurveyCard[] }>('/v1/surveys'), session.api.get<{ items: SurveyTake[] }>('/v1/surveys/mine')]);
    setProblem(insightsProblem(w, a) ?? insightsProblem(w, b));
    if (a.ok) setOpen(a.data.items);
    if (b.ok) setMine(b.data.items);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  const ready = open && mine;
  return (
    <Page testID="screen-survey.home">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <Text variant="body.primary">{w.t('sur.what')}</Text>
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="surveys-problem" /> : !ready ? <Skeleton shape="list" rows={4} /> : null}
          {ready && !open.length ? <EmptyState kind="first-use" icon="text" title={w.t('sur.empty')} body={w.t('sur.emptyBody')} testID="surveys-empty" /> : null}
          {open?.map((s) => (
            <Card key={s.id} testID={`survey-card-${s.id}`}>
              <View style={{ gap: space.md }}>
                <View style={{ gap: space.xs }}>
                  <Text variant="body.secondary" tone="secondary">{isolate(s.business)}</Text>
                  <Text variant="heading.card" accessibilityRole="header" {...({ dir: 'auto', lang: s.lang } as object)}>{isolate(s.title)}</Text>
                  <Text variant="body.primary" testID="survey-facts">{[w.t('sur.youGet', { price: usd(w, s.payCents) }), w.tn('ins.minutesN', s.minutes, { count: w.number(s.minutes) }), howMany(w, s)].join(' · ')}</Text>
                  <Text variant="body.secondary" tone="secondary">{w.t('ins.closes', { day: dayWords(w, s.closesAt.slice(0, 10)) })}</Text>
                </View>
                <View style={{ alignItems: 'flex-start' }}><Button size="sm" label={w.t(s.kind === 'test' ? 'tst.see' : 'sur.see')} accessibilityLabel={`${w.t(s.kind === 'test' ? 'tst.see' : 'sur.see')}: ${s.title}`} onPress={() => openSurvey(nav, s.id)} testID={`survey-see-${s.id}`} /></View>
              </View>
            </Card>
          ))}
        </View>
      </Padded>
      {mine?.length ? (
        <Section title={w.t('sur.yours')}>
          {mine.map((t) => <Row key={t.id} title={isolate(t.title)} detail={`${isolate(t.business)} · ${usd(w, t.payCents)}\n${w.t(`sur.is.${t.state}` as WordKey)}`} onPress={() => openSurvey(nav, t.surveyId)} testID={`survey-mine-${t.surveyId}`} />)}
          <Row icon="wallet" title={w.t('payouts.title')} detail={w.t('sur.paidWhere')} onPress={() => nav.open('profile.getting-paid')} testID="surveys-paid" />
        </Section>
      ) : null}
    </Page>
  );
}

/** "2 tasks, 3 questions". */
const howMany = (w: ReturnType<typeof useApp>['w'], s: SurveyCard) => [s.tasks ? w.tn('tst.tasksN', s.tasks, { count: w.number(s.tasks) }) : null, s.questions ? w.tn('sur.questionsN', s.questions, { count: w.number(s.questions) }) : null].filter(Boolean).join(', ');

/** What a user test tries: a page that opens outside YuhShi through YuhCheck, and pictures. */
function ToTry({ id, it }: { id: string; it: NonNullable<SurveyPage['try']> }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { compact } = useSpacing();
  const [big, setBig] = useState<string | null>(null);
  return (
    <Card testID="survey-try">
      <View style={{ gap: space.md }}>
        <Text variant="heading.card" accessibilityRole="header">{w.t('tst.try')}</Text>
        {it.address ? (
          <>
            <Text variant="body.primary">{w.t('tst.pageHow')}</Text>
            <View style={{ alignItems: 'flex-start' }}><Button icon="link" label={w.t('tst.openPage')} onPress={() => openOutside(it.address!, 'person')} testID="survey-open-page" /></View>
            <Text variant="body.secondary" tone="secondary">{w.t('tst.neverType')}</Text>
          </>
        ) : null}
        {it.pictures.length && !compact ? <Text variant="body.secondary" tone="secondary">{w.t('tst.tapPicture')}</Text> : null}
        {it.pictures.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            {it.pictures.map((p, i) => (
              <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={w.t(big === p.id ? 'tst.smaller' : 'tst.bigger', { n: w.number(i + 1) })} aria-expanded={big === p.id} onPress={() => setBig(big === p.id ? null : p.id)} testID={`survey-picture-${i}-size`} style={{ flexGrow: 1, flexBasis: compact || big === p.id ? '100%' : parts.talent.picture, maxWidth: big === p.id ? undefined : parts.talent.pictureMax, aspectRatio: p.width / p.height, borderRadius: radius.lg, overflow: 'hidden', borderWidth: borderWidth.hairline, borderColor: colors.border.subtle, backgroundColor: colors.background.secondary }}>
                <PictureImage path={`/v1/surveys/${id}/pictures/${p.id}?w=1280`} testID={`survey-picture-${i}`} />
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
    </Card>
  );
}

/** Facts said as pairs, before anyone starts. */
function Pairs({ all }: { all: ReadonlyArray<readonly [string, string]> }) {
  const { colors } = useTheme();
  return (
    <Card testID="survey-pairs">
      {all.map(([k, v], i) => (
        <View key={k} accessible accessibilityLabel={`${k}: ${v}`} style={{ gap: space.xxs, paddingVertical: space.sm, borderTopWidth: i ? borderWidth.hairline : 0, borderColor: colors.border.subtle }}>
          <Text variant="label.control" tone="secondary">{k}</Text>
          <Text variant="body.primary">{v}</Text>
        </View>
      ))}
    </Card>
  );
}

/** One question to answer. */
function Ask({ question: q, n, of, steps, lang, value, error, onChange }: { question: Question; n: number; of: number; /** Tasks among them: they are steps, not questions. */ steps: boolean; lang: string; value: Answer; error: string | null; onChange: (a: Answer) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const own = { dir: 'auto', lang } as object;
  const P = parts.insights.point;
  return (
    <Card testID={`ask-${n}`}>
      <View style={{ gap: space.md }}>
        <View style={{ gap: space.xxs }}>
          <Text variant="meta.footnote" tone="secondary">{`${w.t(steps ? 'tst.stepOf' : 'sur.questionOf', { n: w.number(n + 1), of: w.number(of) })}${q.skip ? ` · ${w.t('sur.optional')}` : ''}`}</Text>
          <Text variant="heading.card" accessibilityRole="header" {...own}>{isolate(q.ask)}</Text>
        </View>
        {error ? <Banner tone="warning" icon="failed" message={error} testID={`ask-${n}-problem`} /> : null}
        {/* The asker's own order: it is often from less to more. */}
        {q.kind === 'task' ? <Choice flush label={w.t('tst.managed')} layout="full" order={{ fixed: 'scale' }} value={typeof value === 'number' ? String(value) : null} onChange={(v) => onChange(Number(v))} options={taskAnswers.map((a, i) => ({ value: String(i), label: w.t(`tst.a.${a}`) }))} testID={`ask-${n}-task`} />
          : q.kind === 'one' ? <Choice flush label={q.ask} layout="full" order={{ fixed: 'scale' }} value={typeof value === 'number' ? String(value) : null} onChange={(v) => onChange(Number(v))} options={q.options.map((o, i) => ({ value: String(i), label: isolate(o) }))} testID={`ask-${n}-one`} />
          : q.kind === 'several' ? <View><Text variant="meta.footnote" tone="secondary">{w.t('sur.several')}</Text>{q.options.map((o, i) => <Check key={i} flush label={isolate(o)} checked={Array.isArray(value) && value.includes(i)} onChange={(on) => onChange([...(Array.isArray(value) ? value.filter((x) => x !== i) : []), ...(on ? [i] : [])])} testID={`ask-${n}-several-${i}`} />)}</View>
          : q.kind === 'scale' ? (
            <View style={{ gap: space.sm }}>
              <View accessibilityRole="radiogroup" accessibilityLabel={q.ask} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {Array.from({ length: R.survey.scale }, (_, i) => i + 1).map((i) => {
                  const on = value === i;
                  return (
                    <Pressable key={i} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={w.t('sur.pointOf', { n: w.number(i), of: w.number(R.survey.scale) })} onPress={() => onChange(i)} testID={`ask-${n}-scale-${i}`} style={({ pressed }) => ({ minWidth: P, minHeight: P, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', borderWidth: parts.ads.pickLine, borderColor: on ? colors.brand.fill : colors.border.control, backgroundColor: on ? colors.brand.fill : pressed ? colors.background.secondary : colors.background.card })}>
                      <Text variant="body.primary" color={on ? colors.brand.onFill : colors.text.primary} style={{ fontWeight: '700' }}>{w.number(i)}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text variant="meta.footnote" tone="secondary">{w.t('sur.scaleHint', { high: w.number(R.survey.scale) })}</Text>
            </View>
          ) : <TextField label={w.t('sur.yourWords')} hint={w.t('sur.wordsHint')} value={typeof value === 'string' ? value : ''} onChangeText={(v) => onChange(v)} multiline counter maxLength={R.survey.wordsMax} testID={`ask-${n}-words`} />}
        {q.skip && value !== null && value !== '' && !(Array.isArray(value) && !value.length) ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" label={w.t('sur.clear')} onPress={() => onChange(null)} testID={`ask-${n}-clear`} /></View> : null}
      </View>
    </Card>
  );
}

/** What was typed, kept while the app is open, so a look at another screen loses nothing. */
const typed = new Map<string, Answer[]>();

export function SurveyOne({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const id = answeredSurvey();
  const [s, setSurvey] = useState<SurveyPage | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [agree, setAgree] = useState(false);
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'stop' | 'delete' | 'appeal' | 'report' | null>(null);
  const [why, setWhy] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const key = useRef('');
  const load = useCallback(async () => {
    if (!id) return setProblem({ message: w.t('sur.gone') });
    const r = await session.api.get<{ survey: SurveyPage }>(`/v1/surveys/${id}`);
    setProblem(r.ok ? null : { message: insightsProblem(w, r)! });
    if (!r.ok) return;
    setSurvey(r.data.survey);
    const t = r.data.survey.take;
    if (t?.state === 'started' && r.data.survey.ask) {
      key.current = t.id;
      setAnswers(typed.get(t.id) ?? r.data.survey.ask.map(() => null));
    }
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  if (!s) return <Page testID="screen-survey.one"><Padded>{problem ? <Banner tone="info" icon="offline" message={problem.message} action={id ? { label: w.t('common.tryAgain'), onPress: () => void load() } : { label: 'YuhSurvey', onPress: () => nav.open('survey.home') }} testID="survey-one-problem" /> : <Skeleton shape="record" />}</Padded></Page>;
  const t = s.take;
  const offline = snap.connection === 'offline';
  const start = async () => {
    if (!agree) return setProblem({ field: 'agree', message: w.t('sur.agreeFirst') });
    setBusy('start');
    const r = await session.api.post<{ take: SurveyTake; ask: Question[] }>(`/v1/surveys/${s.id}/start`, { agree: true });
    setBusy(null);
    if (!r.ok) return setProblem({ message: insightsProblem(w, r)! });
    await load();
  };
  const put = (i: number, a: Answer) => {
    const next = answers.map((x, n) => (n === i ? a : x));
    typed.set(key.current, next);
    setAnswers(next);
    if (problem?.field === `q${i}`) setProblem(null);
  };
  const send = async () => {
    const miss = s.ask!.findIndex((q, i) => answerFor(q, answers[i]) === undefined);
    if (miss >= 0) return setProblem({ field: `q${miss}`, message: w.t(s.tasks ? 'tst.needs' : 'sur.needs', { n: w.number(miss + 1) }) });
    setBusy('send');
    const r = await session.api.post(`/v1/surveys/takes/${t!.id}/send`, { answers });
    setBusy(null);
    if (!r.ok) return setProblem({ field: (r as { field?: string }).field, message: insightsProblem(w, r)! });
    typed.delete(t!.id);
    await load();
  };
  const gone = async () => {
    setBusy('gone');
    const r = await session.api.del(`/v1/surveys/takes/${t!.id}`);
    setBusy(null);
    setSheet(null);
    if (!r.ok) return setProblem({ message: insightsProblem(w, r)! });
    typed.delete(t!.id);
    if (t!.state === 'paid') return void (await load());
    nav.back();
  };
  const appeal = async () => {
    setBusy('appeal');
    const r = await session.api.post(`/v1/surveys/takes/${t!.id}/appeal`, { words: why });
    setBusy(null);
    if (!r.ok) return setProblem({ field: 'words', message: insightsProblem(w, r)! });
    setSheet(null);
    await load();
  };
  const asking = t?.state === 'started' && s.ask;
  const done = asking ? s.ask!.filter((q, i) => { const a = answerFor(q, answers[i]); return a !== undefined && a !== null; }).length : 0;
  return (
    <Page key={t?.state ?? 'before'} testID="screen-survey.one">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          <View style={{ gap: space.xs }}>
            <Text variant="body.secondary" tone="secondary">{isolate(s.business)}</Text>
            <Text variant="heading.section" accessibilityRole="header" {...({ dir: 'auto', lang: s.lang } as object)}>{isolate(s.title)}</Text>
          </View>
          {note ? <Banner tone="success" icon="check" message={note} testID="survey-one-note" /> : null}
          {asking ? (
            <>
              <Text variant="body.secondary" tone="secondary" testID="survey-until">{w.t('sur.until', { time: w.date(t.until, { hour: 'numeric', minute: '2-digit' }) })}</Text>
              {s.try && (s.try.address || s.try.pictures.length) ? <ToTry id={s.id} it={s.try} /> : null}
              {s.ask!.map((q, i) => <Ask steps={s.tasks > 0} key={i} question={q} n={i} of={s.ask!.length} lang={s.lang} value={answers[i] ?? null} error={problem?.field === `q${i}` ? problem.message : null} onChange={(a) => put(i, a)} />)}
              <Text variant="body.secondary" tone="secondary" aria-live="polite">{w.t('sur.progress', { n: w.number(done), of: w.number(s.ask!.length) })}</Text>
              {problem ? <Banner tone="warning" icon="failed" message={problem.message} testID="survey-one-problem" /> : null}
              <View style={{ gap: space.sm }}>
                <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="send" label={w.t('sur.send')} loading={busy === 'send'} onPress={() => void send()} testID="survey-one-send" />
                <Button fullWidth variant="ghost" label={w.t('sur.stop')} onPress={() => setSheet('stop')} testID="survey-one-stop" />
              </View>
            </>
          ) : t ? (
            <Card testID={`survey-now-${t.state}`}>
              <View style={{ gap: space.sm }}>
                <Text variant="heading.card" accessibilityRole="header">{w.t(`sur.is.${t.state}` as WordKey)}</Text>
                <Text variant="body.primary">{w.t(`sur.says.${t.state}` as WordKey, { price: usd(w, t.payCents), day: dayWords(w, (t.state === 'refused' ? t.appealBy : t.paysBy ?? t.sentAt ?? t.until)!.slice(0, 10)) })}</Text>
                {t.reason && ['refused', 'appealed', 'final'].includes(t.state) ? <Text variant="body.primary" testID="survey-reason">{w.t(`sur.refuse.${t.reason}` as WordKey)}</Text> : null}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  {t.state === 'refused' ? <Button size="sm" label={w.t('sur.appeal')} onPress={() => { setProblem(null); setSheet('appeal'); }} testID="survey-appeal" /> : null}
                  {t.state === 'paid' ? <Button size="sm" label={w.t('payouts.title')} onPress={() => nav.open('profile.getting-paid')} testID="survey-get-paid" /> : null}
                </View>
              </View>
            </Card>
          ) : (
            <>
              <Text variant="body.primary" {...({ dir: 'auto', lang: s.lang } as object)} testID="survey-one-purpose">{isolate(s.purpose)}</Text>
              <Pairs all={[
                [w.t('sur.f.who'), isolate(s.business)],
                ...(s.kind === 'test' ? [[w.t('tst.try'), [s.site ? w.t('tst.pageOn', { site: isolate(breakable(s.site)) }) : null, s.pictures ? w.tn('tst.picturesN', s.pictures, { count: w.number(s.pictures) }) : null].filter(Boolean).join('\n')] as const] : []),
                [w.t('sur.f.time'), `${w.tn('ins.minutesN', s.minutes, { count: w.number(s.minutes) })}, ${howMany(w, s)}, ${languageLabel(s.lang, w.lang)}`],
                [w.t('sur.f.pay'), w.t('sur.payHow', { price: usd(w, s.payCents), n: w.number(T.looksDays) })],
                [w.t('sur.f.kept'), w.t(s.words ? 'sur.keptWords' : 'sur.kept', { n: w.number(R.results.keptDays) })],
                [w.t('sur.f.stop'), w.t('sur.stopHow')],
              ]} />
              {s.cannot ? (
                <Banner tone="info" icon="text" message={w.t(`${s.kind === 'test' && TEST_WHY.includes(s.cannot) ? 'tst' : 'sur'}.cannot.${s.cannot}` as WordKey, { n: w.number(s.cannot === 'new' ? T.newMemberDays : T.perDay), lang: languageLabel(s.lang, w.lang) })} {...(s.cannot === 'age' ? { action: { label: w.t('market.checkAge'), onPress: () => nav.open('settings.age-check') } } : {})} testID="survey-cannot" />
              ) : (
                <View style={{ gap: space.sm }}>
                  <Check flush label={w.t('sur.agree')} checked={agree} onChange={(v) => { setAgree(v); setProblem(null); }} {...(problem?.field === 'agree' ? { error: problem.message } : {})} testID="survey-agree" />
                  {problem && problem.field !== 'agree' ? <Banner tone="warning" icon="failed" message={problem.message} testID="survey-one-problem" /> : null}
                  <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth label={w.t('sur.start')} loading={busy === 'start'} onPress={() => void start()} testID="survey-start" />
                </View>
              )}
            </>
          )}
        </View>
      </Padded>
      {asking ? null : (
        <Section>
          {t?.kept && t.state !== 'started' ? <Row danger action icon="delete" title={w.t('sur.delete')} detail={w.t(t.state === 'paid' ? 'sur.deletePaid' : 'sur.deleteNotPaid')} onPress={() => setSheet('delete')} testID="survey-forget" /> : null}
          <Row danger action icon="report" title={w.t(s.kind === 'test' ? 'tst.report' : 'sur.report')} onPress={() => setSheet('report')} testID="survey-report" />
        </Section>
      )}
      <AppSheet open={sheet === 'stop' || sheet === 'delete'} title={w.t(sheet === 'delete' ? 'sur.delete' : 'sur.stop')} onClose={() => setSheet(null)} testID="survey-gone-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t(sheet === 'stop' ? 'sur.stopSure' : t?.state === 'paid' ? 'sur.deletePaid' : 'sur.deleteNotPaid')}</Text>
          <Button fullWidth variant="destructive" label={w.t(sheet === 'delete' ? 'sur.delete' : 'sur.stop')} loading={busy === 'gone'} onPress={() => void gone()} testID="survey-gone-yes" />
          <Button fullWidth variant="secondary" label={w.t(sheet === 'delete' ? 'common.cancel' : 'sur.goOn')} onPress={() => setSheet(null)} testID="survey-gone-no" />
        </View>
      </AppSheet>
      <AppSheet open={sheet === 'appeal'} title={w.t('sur.appeal')} onClose={() => setSheet(null)} testID="survey-appeal-sheet" footer={<Button fullWidth label={w.t('sur.appealSend')} loading={busy === 'appeal'} needs={[needWords(w, why, { label: w.t('sur.appealWhy'), field: 'survey-appeal-words' }, T.appealMin)]} onPress={() => void appeal()} testID="survey-appeal-send" />}>
        <TextField label={w.t('sur.appealWhy')} hint={w.t('sur.appealHint')} value={why} onChangeText={setWhy} multiline counter maxLength={T.appealMax} {...(problem?.field === 'words' ? { error: problem.message } : {})} testID="survey-appeal-words" />
      </AppSheet>
      <ReportSheet open={sheet === 'report'} title={w.t(s.kind === 'test' ? 'tst.report' : 'sur.report')} onClose={() => setSheet(null)} onSend={(reason) => {
        setSheet(null);
        void session.api.post(`/v1/surveys/${s.id}/report`, { reason }).then((r) => (r.ok ? setNote(w.t('sur.reported')) : setProblem({ message: insightsProblem(w, r)! })));
      }} />
    </Page>
  );
}
