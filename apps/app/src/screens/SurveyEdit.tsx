/** Writing a survey (registers/insights.v1.json survey): what it is for, the questions, who answers and what they are paid, with the cost worked out as you type; then its check, its payment and it opens. */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey, Words } from '@yuhshi/i18n';
import { insights as R, minutesFor, payPerHour, surveyFee, surveyFeePercent, surveyPay, type Question, type QuestionKind, type SurveyKind } from '@yuhshi/registers/insights';
import { parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, IconButton, Row, Skeleton, Text, TextField, useTheme } from '@yuhshi/ui';
import { usd } from '../ads';
import type { ApiResult } from '../api';
import { AppSheet } from '../components/AppSheet';
import { PictureImage } from '../components/Still';
import { pickPreviewPicture } from '../market-upload';
import { Padded, Page } from '../components/Chrome';
import { useApp } from '../context';
import { chosenSurvey, insightsOrg, insightsProblem, keepSurvey, openInsights, openResults, type InsightsHome, type SurveyDraft } from '../insights';
import { languageOptions, placeOptions } from '../lists';
import { buy } from '../pay';
import { isolate } from '../text-breaks';
import { Many } from './AdEdit';
import { centsOf, plain } from '../money-field';
import type { Navigate } from './Shell';
import { needOnline } from '../needs';

const S = R.survey;
type Fields = { address: string; title: string; purpose: string; lang: string; countries: string[]; questions: Question[]; minutes: number; hour: string; people: string; openDays: number; registered: string };
const EMPTY: Question = { ask: '', kind: 'one', options: ['', ''], skip: false };
const TASK: Question = { ask: '', kind: 'task', options: [], skip: false };
const fresh = (w: Words): Fields => ({ address: '', title: '', purpose: '', lang: w.lang, countries: [], questions: [{ ...EMPTY }], minutes: 1, hour: plain(w, payPerHour.recommended), people: '100', openDays: 14, registered: '' });
const chosen = (k: QuestionKind) => k === 'one' || k === 'several';
const from = (w: Words, s: SurveyDraft): Fields => ({ address: s.address ?? '', title: s.title, purpose: s.purpose, lang: s.lang, countries: s.countries, questions: s.questions.length ? s.questions.map((q) => (chosen(q.kind) ? { ...q, options: [...q.options, ...['', ''].slice(Math.min(2, q.options.length))] } : q)) : [{ ...(s.kind === 'test' ? TASK : EMPTY) }], minutes: s.minutes, hour: plain(w, s.hourCents), people: String(s.people), openDays: s.openDays, registered: s.registered });

export function SurveyEdit({ nav, kind = 'survey' }: { nav: Navigate; /** A user test: the same page, with something to try and tasks. */ kind?: SurveyKind }) {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const test = kind === 'test';
  const screen = test ? 'screen-business.test' : 'screen-insights.edit';
  const org = insightsOrg();
  const [s, setSurvey] = useState<SurveyDraft | null>(null);
  const [low, setLow] = useState<{ may: boolean } | null>(null);
  const [loading, setLoading] = useState(chosenSurvey() !== null);
  const [f, setF] = useState<Fields>(() => (test ? { ...fresh(w), questions: [{ ...TASK }] } : fresh(w)));
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [sure, setSure] = useState(false);
  const took = (r: ApiResult<{ survey: SurveyDraft }>): SurveyDraft | null => {
    if (!r.ok) return setProblem({ field: r.field, message: insightsProblem(w, r)! }), null;
    setProblem(null);
    setSurvey(r.data.survey);
    keepSurvey(r.data.survey.id);
    return r.data.survey;
  };
  const load = async (fill: boolean) => {
    const r = await session.api.get<{ survey: SurveyDraft }>(`/v1/surveys/${chosenSurvey()}/edit`);
    setLoading(false);
    const x = took(r);
    if (x && fill) setF(from(w, x));
    return x;
  };
  useEffect(() => {
    if (!org) return setLoading(false);
    void session.api.get<InsightsHome>(`/v1/insights?org=${org}`).then((r) => r.ok && setLow({ may: r.data.kind === 'nonprofit' || r.data.kind === 'education' }));
    if (chosenSurvey()) void load(true);
    // Once, for the survey that was opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);
  if (loading || !org || (chosenSurvey() && !s)) return <Page testID={screen}><Padded>{loading ? <Skeleton shape="record" /> : <Banner tone="info" icon="offline" message={problem?.message ?? w.t('ins.gone')} action={{ label: 'YuhInsights', onPress: () => openInsights(nav, null) }} testID="survey-gone" />}</Padded></Page>;
  // Once it is open nothing in it can change: this page only leads to its answers.
  if (s && (s.state === 'open' || s.state === 'closed'))
    return (
      <Page testID={screen}>
        <Padded>
          <Card testID="survey-state">
            <View style={{ gap: space.sm }}>
              <Text variant="heading.card" accessibilityRole="header">{isolate(s.title)}</Text>
              <Text variant="body.primary">{`${w.t(`ins.state.${s.state}`)}. ${w.t(test ? 'tst.opened' : 'ins.opened')}`}</Text>
              <View style={{ alignItems: 'flex-start' }}><Button label={w.t('ins.seeResults')} onPress={() => openResults(nav, s.id)} testID="survey-results" /></View>
            </View>
          </Card>
        </Padded>
      </Page>
    );
  const set = (x: Partial<Fields>) => {
    setSaved(false);
    setF((o) => ({ ...o, ...x }));
  };
  const err = (k: string) => (problem?.field === k ? { error: problem.message } : {});
  const hour = centsOf(f.hour);
  const people = Number(f.people.replace(/[^\d]/g, ''));
  const least = minutesFor(f.questions);
  const minutes = Math.max(f.minutes, least);
  const percent = surveyFeePercent(s?.lowFee ?? false);
  const pay = hour === null ? 0 : surveyPay(hour, minutes);
  const each = pay + surveyFee(pay, percent);
  const save = async (): Promise<SurveyDraft | null> => {
    if (hour === null) return setProblem({ field: 'hourCents', message: w.t('market.notAPrice') }), null;
    const body = { ...(test ? { kind, address: f.address } : {}), title: f.title, purpose: f.purpose, lang: f.lang, countries: f.countries, questions: f.questions.map((q) => ({ ...q, options: chosen(q.kind) ? q.options.filter((o) => o.trim()) : [] })), minutes, hourCents: hour, people, openDays: f.openDays, registered: f.registered };
    return took(s ? await session.api.put<{ survey: SurveyDraft }>(`/v1/surveys/${s.id}`, body) : await session.api.post<{ survey: SurveyDraft }>('/v1/surveys', { org, ...body }));
  };
  const run = (what: string, go: () => Promise<unknown>) => {
    setBusy(what);
    void go().finally(() => setBusy(null));
  };
  const addPicture = async () => {
    const mine = await save();
    const p = mine && (await pickPreviewPicture());
    if (!mine || !p) return;
    if (typeof p === 'string') return setProblem({ field: 'pictures', message: w.t(p === 'small' ? 'market.pictureSmall' : 'market.pictureUnreadable') });
    took(await session.api.post<{ survey: SurveyDraft }>(`/v1/surveys/${mine.id}/pictures`, p));
  };
  const question = (i: number, x: Partial<Question>) => set({ questions: f.questions.map((q, n) => (n === i ? { ...q, ...x } : q)) });
  const move = (i: number, by: number) => {
    const q = [...f.questions];
    q.splice(i + by, 0, ...q.splice(i, 1));
    set({ questions: q });
  };
  const label = (k: WordKey) => <Text variant="label.control" aria-hidden>{w.t(k)}</Text>;
  const offline = snap.connection === 'offline';
  const known = ['title', 'purpose', 'hourCents', 'people', 'questions', ...(test ? ['address', 'pictures', 'try'] : [])];
  const state = s?.state ?? null;
  return (
    <Page key={state ?? 'new'} testID={screen}>
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          {s && state ? (
            <Card testID="survey-state">
              <View style={{ gap: space.sm }}>
                <Text variant="heading.card" accessibilityRole="header">{w.t(`ins.state.${state}` as WordKey)}</Text>
                <Text variant="body.primary">{state === 'declined' ? w.t(`ins.reason.${s.reason ?? 'unclear'}` as WordKey) : w.t(`ins.stSays.${state}` as WordKey)}</Text>
                {s.note ? <Banner tone="warning" icon="text" message={isolate(s.note)} testID="survey-note" /> : null}
                {state === 'ready' ? <View style={{ alignItems: 'flex-start' }}><Button needs={[needOnline(w, offline ? 'offline' : 'online')]} label={w.t('ins.payOpen', { price: usd(w, s.totalCents) })} onPress={() => void buy({ kind: 'survey', id: s.id }).then(async () => {
                  const x = await load(false);
                  if (x?.state === 'open') openResults(nav, x.id);
                })} testID="survey-pay" /></View> : null}
              </View>
            </Card>
          ) : null}
          <TextField label={w.t('ins.f.title')} hint={w.t('ins.f.titleHint')} value={f.title} onChangeText={(title) => set({ title })} maxLength={S.titleMax} counter {...err('title')} testID="survey-title" />
          <TextField label={w.t('ins.f.purpose')} hint={w.t('ins.f.purposeHint')} value={f.purpose} onChangeText={(purpose) => set({ purpose })} multiline counter maxLength={S.purposeMax} {...err('purpose')} testID="survey-purpose" />
          <View style={{ gap: space.sm }}>
            {label('ins.f.lang')}
            <Choice flush label={w.t('ins.f.lang')} layout="menu" value={f.lang} onChange={(lang) => set({ lang })} first={[w.lang]} options={languageOptions(w.lang)} search={{ label: w.t('ins.f.lang'), empty: (query) => w.t('country.noResults', { query }) }} testID="survey-lang" />
          </View>
          {test ? (
            <>
              <Text variant="heading.section" accessibilityRole="header">{w.t('tst.tryTitle')}</Text>
              <Text variant="body.secondary" tone="secondary">{w.t('tst.tryHint')}</Text>
              {problem?.field === 'try' || problem?.field === 'pictures' ? <Banner tone="warning" icon="failed" message={problem.message} testID="survey-problem-try" /> : null}
              <TextField label={w.t('tst.f.address')} hint={w.t('tst.f.addressHint')} value={f.address} onChangeText={(address) => set({ address })} keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={R.test.addressMax} {...err('address')} testID="survey-address" />
              {s?.pictures.length ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                  {s.pictures.map((p, i) => (
                    <View key={p.id} style={{ minWidth: parts.talent.thumb, maxWidth: parts.talent.thumb * 1.5, gap: space.xs }}>
                      <View accessible accessibilityRole="image" accessibilityLabel={w.t('work.example', { n: w.number(i + 1), total: w.number(s.pictures.length) })} style={{ aspectRatio: p.width / p.height, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.background.secondary }}><PictureImage path={`/v1/surveys/${s.id}/pictures/${p.id}?w=320`} /></View>
                      {p.status === 'shown' ? null : <Text variant="meta.footnote" tone="secondary">{w.t('thumbnail.checking')}</Text>}
                      <Button size="sm" variant="secondary" label={w.t('common.remove')} accessibilityLabel={w.t('market.removePicture', { n: w.number(i + 1) })} disabled={busy !== null} onPress={() => run('drop', async () => void took(await session.api.del<{ survey: SurveyDraft }>(`/v1/surveys/${s.id}/pictures/${p.id}`)))} testID={`survey-picture-${i}-remove`} />
                    </View>
                  ))}
                </View>
              ) : null}
              {(s?.pictures.length ?? 0) < R.test.picturesMax ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="photo" label={w.t('market.addPicture')} loading={busy === 'picture'} needs={[needOnline(w, offline ? 'offline' : 'online')]} disabled={busy !== null} onPress={() => run('picture', addPicture)} testID="survey-add-picture" /></View> : null}
            </>
          ) : null}
          <Text variant="heading.section" accessibilityRole="header">{w.t(test ? 'tst.steps' : 'ins.questions')}</Text>
          {problem?.field === 'questions' ? <Banner tone="warning" icon="failed" message={problem.message} testID="survey-problem-questions" /> : null}
          {f.questions.map((q, i) => (
            <Card key={i} testID={`survey-q-${i}`}>
              <View style={{ gap: space.md }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.xs }}>
                  <Text variant="heading.card" accessibilityRole="header">{w.t(test ? 'tst.stepN' : 'ins.questionN', { n: w.number(i + 1) })}</Text>
                  {f.questions.length > 1 ? (
                    <View style={{ flexDirection: 'row' }}>
                      {i ? <IconButton icon="collapse" accessibilityLabel={w.t('ins.moveUp', { n: w.number(i + 1) })} onPress={() => move(i, -1)} testID={`survey-q-${i}-up`} /> : null}
                      {i < f.questions.length - 1 ? <IconButton icon="expand" accessibilityLabel={w.t('ins.moveDown', { n: w.number(i + 1) })} onPress={() => move(i, 1)} testID={`survey-q-${i}-down`} /> : null}
                      <IconButton icon="delete" accessibilityLabel={w.t('ins.removeQ', { n: w.number(i + 1) })} onPress={() => set({ questions: f.questions.filter((_, n) => n !== i) })} testID={`survey-q-${i}-delete`} />
                    </View>
                  ) : null}
                </View>
                <TextField label={w.t(q.kind === 'task' ? 'tst.f.task' : 'ins.f.ask')} {...(q.kind === 'task' ? { hint: w.t('tst.f.taskHint') } : {})} value={q.ask} onChangeText={(ask) => question(i, { ask })} maxLength={S.askMax} multiline testID={`survey-q-${i}-ask`} />
                <View style={{ gap: space.sm }}>
                  {label('ins.f.kind')}
                  <Choice<QuestionKind> flush label={w.t('ins.f.kind')} layout="menu" value={q.kind} onChange={(kind) => question(i, { kind, options: chosen(kind) && !q.options.length ? ['', ''] : q.options })} options={[...(test ? [{ value: 'task' as const, label: w.t('tst.kindTask') }] : []), ...(S.kinds as Array<Exclude<QuestionKind, 'task'>>).map((k) => ({ value: k, label: w.t(`ins.kind.${k}`) }))]} testID={`survey-q-${i}-kind`} />
                </View>
                {chosen(q.kind) ? (
                  <View style={{ gap: space.sm }}>
                    {q.options.map((o, n) => <TextField key={n} label={w.t('ins.optionN', { n: w.number(n + 1) })} value={o} onChangeText={(v) => question(i, { options: q.options.map((x, k) => (k === n ? v : x)) })} maxLength={S.optionMax} testID={`survey-q-${i}-option-${n}`} />)}
                    {q.options.length < S.optionsMax ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="add" label={w.t('ins.addOption')} onPress={() => question(i, { options: [...q.options, ''] })} testID={`survey-q-${i}-more`} /></View> : null}
                  </View>
                ) : q.kind === 'task' ? <Text variant="meta.footnote" tone="secondary">{w.t('tst.taskSaid')}</Text> : <Text variant="meta.footnote" tone="secondary">{w.t(q.kind === 'scale' ? 'ins.scaleHint' : 'ins.wordsHint', { n: w.number(q.kind === 'scale' ? S.scale : S.wordsMax) })}</Text>}
                <Check flush label={w.t('ins.maySkip')} checked={q.skip} onChange={(skip) => question(i, { skip })} testID={`survey-q-${i}-skip`} />
              </View>
            </Card>
          ))}
          {f.questions.length < S.questionsMax ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{test && f.questions.filter((q) => q.kind === 'task').length < R.test.tasksMax ? <Button size="sm" variant="secondary" icon="add" label={w.t('tst.addTask')} onPress={() => set({ questions: [...f.questions, { ...TASK }] })} testID="survey-add-task" /> : null}<Button size="sm" variant="secondary" icon="add" label={w.t('ins.addQuestion')} onPress={() => set({ questions: [...f.questions, { ...EMPTY }] })} testID="survey-add" /></View> : null}
          <Text variant="heading.section" accessibilityRole="header">{w.t('ins.whoTitle')}</Text>
          <Many label={w.t('ins.f.where')} all={w.t('camp.everyCountry')} value={f.countries} onChange={(countries) => set({ countries })} options={placeOptions(w, w.lang)} search={w.t('country.search')} testID="survey-countries" />
          <TextField label={w.t('ins.f.people')} hint={w.t('ins.f.peopleHint', { low: w.number(S.people.min), high: w.number(S.people.max) })} value={f.people} onChangeText={(p) => set({ people: p })} keyboardType="number-pad" maxLength={4} {...err('people')} testID="survey-people" />
          <View style={{ gap: space.sm }}>
            {label('ins.f.minutes')}
            <Choice flush label={w.t('ins.f.minutes')} layout="menu" order={{ fixed: 'amounts' }} value={String(minutes)} onChange={(v) => set({ minutes: Number(v) })} options={Array.from({ length: Math.max(1, S.minutesMax - least + 1) }, (_, i) => least + i).map((n) => ({ value: String(n), label: w.tn('ins.minutesN', n, { count: w.number(n) }) }))} testID="survey-minutes" />
            <Text variant="meta.footnote" tone="secondary">{w.t('ins.f.minutesHint')}</Text>
          </View>
          <TextField label={w.t('ins.f.hour')} hint={w.t('ins.f.hourHint', { low: usd(w, payPerHour.minimum), good: usd(w, payPerHour.recommended) })} value={f.hour} onChangeText={(h) => set({ hour: h })} keyboardType="decimal-pad" maxLength={6} {...err('hourCents')} testID="survey-hour" />
          <View style={{ gap: space.sm }}>
            {label('ins.f.open')}
            <Choice flush label={w.t('ins.f.open')} layout="menu" order={{ fixed: 'amounts' }} value={String(f.openDays)} onChange={(v) => set({ openDays: Number(v) })} options={S.openDays.map((n) => ({ value: String(n), label: w.tn('camp.days', n, { count: w.number(n) }) }))} testID="survey-open" />
          </View>
          {low?.may && !s?.lowFee ? <TextField label={w.t('ins.f.registered')} hint={w.t('ins.f.registeredHint', { low: w.number(surveyFeePercent(true)), high: w.number(surveyFeePercent(false)) })} value={f.registered} onChangeText={(registered) => set({ registered })} maxLength={200} testID="survey-registered" /> : null}
          {hour !== null && people > 0 ? (
            <Card testID="survey-cost">
              <View style={{ gap: space.xs }}>
                {([[w.t('ins.cost.each'), usd(w, pay)], [w.t('ins.cost.fee', { n: w.number(percent) }), usd(w, each - pay)], [w.tn('ins.cost.all', people, { count: w.number(people) }), usd(w, each * people)]] as const).map(([k, v], i) => (
                  <View key={i} accessible accessibilityLabel={`${k}: ${v}`} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
                    <Text variant="body.primary" tone="secondary">{k}</Text>
                    <Text variant="body.primary" style={{ fontWeight: '700' }}>{v}</Text>
                  </View>
                ))}
                <Text variant="meta.footnote" tone="secondary">{w.t('ins.cost.when')}</Text>
              </View>
            </Card>
          ) : null}
          {problem && !known.includes(problem.field ?? '') ? <Banner tone="warning" icon="failed" message={problem.message} testID="survey-problem" /> : saved ? <Banner tone="success" icon="check" message={w.t('camp.saved')} testID="survey-saved" /> : null}
          <View style={{ gap: space.sm }}>
            {state === 'team' ? null : <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="send" variant={state === 'ready' ? 'secondary' : 'primary'} label={w.t('ins.send')} loading={busy === 'send'} onPress={() => run('send', async () => {
              const x = await save();
              if (x) took(await session.api.post<{ survey: SurveyDraft }>(`/v1/surveys/${x.id}/send`, {}));
            })} testID="survey-send" />}
            <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth variant="secondary" label={w.t(state === 'team' ? 'camp.saveAgain' : 'camp.saveDraft')} loading={busy === 'save'} onPress={() => run('save', async () => setSaved((await save()) !== null))} testID="survey-save" />
            <Text variant="meta.footnote" tone="secondary">{w.t(test ? 'tst.never' : 'ins.never')}</Text>
          </View>
          {s ? <Row icon="delete" danger action title={w.t(test ? 'tst.delete' : 'ins.deleteSurvey')} onPress={() => setSure(true)} testID="survey-delete" /> : null}
        </View>
      </Padded>
      <AppSheet open={sure} title={w.t(test ? 'tst.delete' : 'ins.deleteSurvey')} onClose={() => setSure(false)} testID="survey-delete-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('ins.deleteSurveySure')}</Text>
          <Button fullWidth variant="destructive" label={w.t(test ? 'tst.delete' : 'ins.deleteSurvey')} loading={busy === 'delete'} onPress={() => run('delete', async () => {
            const r = await session.api.del(`/v1/surveys/${s!.id}`);
            setSure(false);
            if (r.ok) nav.back();
            else setProblem({ message: insightsProblem(w, r)! });
          })} testID="survey-delete-yes" />
          <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setSure(false)} testID="survey-delete-no" />
        </View>
      </AppSheet>
    </Page>
  );
}
