/** One project of a business and the people who answered it, in the order they did. Asking someone for a quote goes on in YuhWork. */
import { needChoice } from '../needs';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, EmptyState, Row, Skeleton, Text } from '@yuhshi/ui';
import { dayWords, usd } from '../ads';
import { PortfolioButton } from '../components/PortfolioParts';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { PersonLine } from '../components/WorkParts';
import { useApp } from '../context';
import { answerState, chosenProject, editProject, projectFacts, projectState, talentProblem, type GivenAnswer, type TeamProject } from '../talent';
import { isolate } from '../text-breaks';
import { openService, openWork, personName } from '../work';
import type { Navigate } from './Shell';
import { ReportSheet } from './WorkService';

export function TalentAnswers({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const id = chosenProject();
  const [data, setData] = useState<{ project: TeamProject; answers: GivenAnswer[] } | null>(null);
  const [problem, setProblem] = useState<{ message: string; age?: boolean } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'close' | null>(null);
  const [passing, setPassing] = useState<GivenAnswer | null>(null);
  const [reporting, setReporting] = useState<GivenAnswer | null>(null);
  const load = useCallback(async () => {
    if (!id) return setProblem({ message: w.t('ins.gone') });
    const r = await session.api.get<{ project: TeamProject; answers: GivenAnswer[] }>(`/v1/talent/projects/${id}/answers`);
    setProblem(r.ok ? null : { message: talentProblem(w, r)! });
    if (r.ok) setData(r.data);
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  if (!data) return <Page testID="screen-business.answers"><Padded>{problem ? <Banner tone="info" icon="offline" message={problem.message} action={id ? { label: w.t('common.tryAgain'), onPress: () => void load() } : { label: w.t('talent.title'), onPress: () => nav.open('business.talent') }} testID="answers-problem" /> : <Skeleton shape="record" />}</Padded></Page>;
  const { project: p, answers } = data;
  const ask = async (a: GivenAnswer) => {
    setBusy(a.id);
    const r = await session.api.post<{ jobId: string }>(`/v1/talent/answers/${a.id}/ask`, {});
    setBusy(null);
    if (!r.ok) return setProblem({ message: talentProblem(w, r)!, age: r.code === 'ageCheckNeeded' });
    openWork(nav, r.data.jobId);
  };
  const act = async (path: string, done: string | null) => {
    setBusy('act');
    const r = await session.api.post(path, {});
    setBusy(null);
    setSheet(null);
    setPassing(null);
    await load();
    setNote(r.ok ? done : null);
    if (!r.ok) setProblem({ message: talentProblem(w, r)! });
  };
  const live = p.state === 'open' || p.state === 'closed';
  return (
    <Page testID="screen-business.answers">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          <View style={{ gap: space.xxs }}>
            <Text variant="heading.section" accessibilityRole="header" {...({ dir: 'auto', lang: p.lang } as object)}>{isolate(p.title || w.t('ins.untitled'))}</Text>
            <Text variant="body.primary" testID="answers-state">{p.state === 'open' && p.closesAt ? w.t('ins.closes', { day: dayWords(w, p.closesAt.slice(0, 10)) }) : projectState(w, p)}</Text>
            <Text variant="body.secondary" tone="secondary">{projectFacts(w, p)}</Text>
          </View>
          {problem ? <Banner tone="warning" icon="failed" message={problem.message} {...(problem.age ? { action: { label: w.t('market.checkAge'), onPress: () => nav.open('settings.age-check') } } : {})} testID="answers-problem" /> : note ? <Banner tone="success" icon="check" message={note} testID="answers-note" /> : null}
          {!live ? <View style={{ alignItems: 'flex-start' }}><Button label={w.t('talent.openEdit')} onPress={() => editProject(nav, p.orgId, p.id)} testID="answers-edit" /></View> : !answers.length ? <EmptyState kind="first-use" icon="services" title={w.t('talent.noAnswers')} body={w.t(p.state === 'open' ? 'talent.noAnswersBody' : 'talent.noAnswersEnd')} testID="answers-empty" /> : null}
          {answers.map((a) => {
            const name = personName(w, a.person);
            return (
              <Card key={a.id} testID={`answer-${a.id}`}>
                <View style={{ gap: space.md }}>
                  <PersonLine person={a.person} detail={[a.isNew ? w.t('work.new') : null, a.person?.country ? w.country(a.person.country) : null].filter(Boolean).join(' · ')} />
                  <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{isolate(a.words)}</Text>
                  {a.service ? <Text variant="body.secondary" tone="secondary">{[w.t('talent.with', { service: isolate(a.service) }), a.from ? w.t('talent.from', { price: usd(w, a.from) }) : null].filter(Boolean).join(' · ')}</Text> : null}
                  {a.state === 'sent' ? null : <Text variant="body.primary" style={{ fontWeight: '700' }}>{w.t(`talent.you.${a.state as 'asked' | 'no' | 'closed'}`)}</Text>}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    {a.state === 'sent' ? <Button size="sm" label={w.t('work.askQuote')} accessibilityLabel={w.t('work.askQuoteFrom', { name })} loading={busy === a.id} needs={[needChoice(w, a.serviceId)]} onPress={() => void ask(a)} testID={`answer-ask-${a.id}`} /> : null}
                    {a.jobId ? <Button size="sm" label={w.t('talent.openWork')} accessibilityLabel={`${w.t('talent.openWork')}: ${name}`} onPress={() => openWork(nav, a.jobId!)} testID={`answer-work-${a.id}`} /> : null}
                    {a.serviceId ? <Button size="sm" variant="secondary" label={w.t('talent.seeService')} accessibilityLabel={`${w.t('talent.seeService')}: ${name}`} onPress={() => openService(nav, a.serviceId!)} testID={`answer-service-${a.id}`} /> : null}
                    {a.person ? <PortfolioButton userId={a.person.userId} nav={nav} /> : null}
                    {a.state === 'sent' ? <Button size="sm" variant="ghost" label={w.t('talent.no')} accessibilityLabel={`${w.t('talent.no')}: ${name}`} onPress={() => setPassing(a)} testID={`answer-no-${a.id}`} /> : null}
                    <Button size="sm" variant="ghost" icon="report" label={w.t('talent.reportIt')} accessibilityLabel={w.t('talent.reportAnswer', { name })} onPress={() => setReporting(a)} testID={`answer-report-${a.id}`} />
                  </View>
                </View>
              </Card>
            );
          })}
          {answers.length ? <Text variant="meta.footnote" tone="secondary">{w.t('talent.order')}</Text> : null}
        </View>
      </Padded>
      {p.state === 'open' ? <Section><Row action icon="close" title={w.t('talent.close')} onPress={() => setSheet('close')} testID="answers-close" /></Section> : null}
      <AppSheet open={sheet === 'close'} title={w.t('talent.close')} onClose={() => setSheet(null)} testID="answers-close-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('talent.closeSure')}</Text>
          <Button fullWidth variant="destructive" label={w.t('talent.close')} loading={busy === 'act'} onPress={() => void act(`/v1/talent/projects/${p.id}/close`, null)} testID="answers-close-yes" />
          <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setSheet(null)} testID="answers-close-no" />
        </View>
      </AppSheet>
      <AppSheet open={passing !== null} title={w.t('talent.no')} onClose={() => setPassing(null)} testID="answer-no-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('talent.noSure', { name: personName(w, passing?.person) })}</Text>
          <Button fullWidth label={w.t('talent.noYes')} loading={busy === 'act'} onPress={() => void act(`/v1/talent/answers/${passing!.id}/no`, w.t('talent.noDone'))} testID="answer-no-yes" />
          <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setPassing(null)} testID="answer-no-cancel" />
        </View>
      </AppSheet>
      <ReportSheet open={reporting !== null} title={w.t('talent.reportAnswer', { name: personName(w, reporting?.person) })} onClose={() => setReporting(null)} onSend={(reason) => {
        const a = reporting!;
        setReporting(null);
        void session.api.post(`/v1/talent/answers/${a.id}/report`, { reason }).then((r) => (r.ok ? setNote(w.t('sur.reported')) : setProblem({ message: talentProblem(w, r)! })));
      }} />
    </Page>
  );
}
