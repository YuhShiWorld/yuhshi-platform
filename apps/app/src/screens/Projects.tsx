/** YuhWork › Projects (registers/talent.v1.json): paid pieces of work from businesses, for people who offer services; and one project, with what someone answers. Never how many others did. */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { talent as R } from '@yuhshi/registers/talent';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Choice, EmptyState, Row, Skeleton, Text, TextField } from '@yuhshi/ui';
import { dayWords, usd } from '../ads';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { answerState, chosenProject, languageWords, openProject, projectFacts, talentProblem, type MyAnswer, type Project, type ProjectPage } from '../talent';
import { isolate } from '../text-breaks';
import { kindWords, openWork } from '../work';
import type { Navigate } from './Shell';
import { ReportSheet } from './WorkService';
import { needOnline, needWords } from '../needs';

type Found = { items: Project[]; more: boolean; answers: MyAnswer[]; offers: boolean };

export function Projects({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [found, setFound] = useState<Found | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const load = useCallback(async (after?: string) => {
    const r = await session.api.get<Found>(`/v1/talent/projects${after ? `?after=${after}` : ''}`);
    setProblem(talentProblem(w, r));
    if (r.ok) setFound((f) => (after && f ? { ...r.data, items: [...f.items, ...r.data.items] } : r.data));
  }, [session, w]);
  useEffect(() => void load(), [load]);
  return (
    <Page testID="screen-discover.projects">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <Text variant="body.primary">{w.t('talent.what')}</Text>
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="projects-problem" /> : !found ? <Skeleton shape="list" rows={4} /> : null}
          {found && !found.offers ? <Banner tone="info" icon="services" message={w.t('talent.offerFirst')} action={{ label: w.t('work.offer'), onPress: () => nav.open('discover.work-offers') }} testID="projects-offer" /> : null}
          {found && !found.items.length ? <EmptyState kind="first-use" icon="services" title={w.t('talent.empty')} body={w.t('talent.emptyBody')} testID="projects-empty" /> : null}
          {found?.items.map((p) => (
            <Card key={p.id} testID={`project-card-${p.id}`}>
              <View style={{ gap: space.md }}>
                <View style={{ gap: space.xs }}>
                  <Text variant="body.secondary" tone="secondary">{isolate(p.business)}</Text>
                  <Text variant="heading.card" accessibilityRole="header" {...({ dir: 'auto', lang: p.lang } as object)}>{isolate(p.title)}</Text>
                  <Text variant="body.primary">{projectFacts(w, p)}</Text>
                  <Text variant="body.secondary" tone="secondary">{w.t('ins.closes', { day: dayWords(w, p.closesAt!.slice(0, 10)) })}</Text>
                </View>
                <View style={{ alignItems: 'flex-start' }}><Button size="sm" label={w.t('talent.see')} accessibilityLabel={`${w.t('talent.see')}: ${p.title}`} onPress={() => openProject(nav, p.id)} testID={`project-see-${p.id}`} /></View>
              </View>
            </Card>
          ))}
          {found?.more ? <Button fullWidth variant="secondary" label={w.t('work.more')} loading={adding} onPress={() => { setAdding(true); void load(found.items.at(-1)!.id).finally(() => setAdding(false)); }} testID="projects-more" /> : null}
        </View>
      </Padded>
      {found?.answers.length ? (
        <Section title={w.t('talent.yourAnswers')}>
          {found.answers.map((a) => <Row key={a.id} title={isolate(a.title)} detail={`${isolate(a.business)}\n${answerState(w, a.state)}`} onPress={() => (a.jobId ? openWork(nav, a.jobId) : openProject(nav, a.projectId))} testID={`project-mine-${a.projectId}`} />)}
        </Section>
      ) : null}
    </Page>
  );
}

/** What was typed, kept while the app is open, so a look at another screen loses nothing. */
const typed = new Map<string, string>();

export function ProjectOne({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const id = chosenProject();
  const [p, setProject] = useState<ProjectPage | null>(null);
  const [words, setWords] = useState(typed.get(id ?? '') ?? '');
  const [service, setService] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<'back' | 'report' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!id) return setProblem({ message: w.t('talent.cannot.closed') });
    const r = await session.api.get<{ project: ProjectPage }>(`/v1/talent/projects/${id}`);
    setProblem(r.ok ? null : { message: talentProblem(w, r)! });
    if (!r.ok) return;
    setProject(r.data.project);
    setService((s) => s ?? r.data.project.services[0]?.id ?? null);
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  if (!p) return <Page testID="screen-discover.project"><Padded>{problem ? <Banner tone="info" icon="offline" message={problem.message} action={id ? { label: w.t('common.tryAgain'), onPress: () => void load() } : { label: w.t('talent.projects'), onPress: () => nav.open('discover.projects') }} testID="project-one-problem" /> : <Skeleton shape="record" />}</Padded></Page>;
  const send = async () => {
    setBusy(true);
    const r = await session.api.post(`/v1/talent/projects/${p.id}/answer`, { service, words });
    setBusy(false);
    if (!r.ok) return setProblem({ field: r.field, message: talentProblem(w, r)! });
    typed.delete(p.id);
    setWords('');
    await load();
  };
  const back = async () => {
    setBusy(true);
    const r = await session.api.del(`/v1/talent/answers/${p.answer!.id}`);
    setBusy(false);
    setSheet(null);
    await load();
    if (!r.ok) setProblem({ message: talentProblem(w, r)! });
  };
  const facts: Array<readonly [string, string]> = [
    [w.t('talent.k.budget'), w.t('talent.budgetSays', { price: usd(w, p.budget) })],
    [w.t('talent.f.kind'), kindWords(w, p.category)],
    [w.t('talent.f.languages'), languageWords(w, p.languages)],
    [w.t('ins.f.people'), w.number(p.people)],
    [w.t('talent.k.when'), p.wantedDays === null ? w.t('talent.anyTime') : w.t('work.within', { n: w.number(p.wantedDays) })],
  ];
  const a = p.answer;
  return (
    <Page key={a?.state ?? 'before'} testID="screen-discover.project">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          <View style={{ gap: space.xs }}>
            <Text variant="body.secondary" tone="secondary">{isolate(p.business)}</Text>
            <Text variant="heading.section" accessibilityRole="header" {...({ dir: 'auto', lang: p.lang } as object)}>{isolate(p.title)}</Text>
            {p.closesAt && p.cannot !== 'closed' && a?.state !== 'closed' ? <Text variant="body.secondary" tone="secondary">{w.t('ins.closes', { day: dayWords(w, p.closesAt.slice(0, 10)) })}</Text> : null}
          </View>
          {note ? <Banner tone="success" icon="check" message={note} testID="project-one-note" /> : null}
          {a ? (
            <Card testID={`project-answer-${a.state}`}>
              <View style={{ gap: space.sm }}>
                <Text variant="heading.card" accessibilityRole="header">{answerState(w, a.state)}</Text>
                <Text variant="body.primary">{w.t(`talent.says.${a.state as 'sent' | 'asked' | 'no' | 'closed'}`)}</Text>
                {a.words ? <Text variant="body.secondary" tone="secondary" {...({ dir: 'auto' } as object)}>{isolate(a.words)}</Text> : null}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  {a.jobId ? <Button size="sm" label={w.t('talent.openWork')} onPress={() => openWork(nav, a.jobId!)} testID="project-open-work" /> : null}
                  {a.state === 'sent' ? <Button size="sm" variant="secondary" label={w.t('talent.takeBack')} onPress={() => setSheet('back')} testID="project-take-back" /> : null}
                </View>
              </View>
            </Card>
          ) : null}
          <Text variant="body.primary" {...({ dir: 'auto', lang: p.lang } as object)} testID="project-one-brief">{isolate(p.brief)}</Text>
          <Card testID="project-facts">
            <View style={{ gap: space.md }}>
              {facts.map(([k, v]) => (
                <View key={k} accessible accessibilityLabel={`${k}: ${v}`} style={{ gap: space.xxs }}>
                  <Text variant="label.control" tone="secondary">{k}</Text>
                  <Text variant="body.primary">{v}</Text>
                </View>
              ))}
            </View>
          </Card>
          {a ? null : p.cannot ? (
            <Banner tone="info" icon="text" message={w.t(`talent.cannot.${p.cannot}`)} {...(p.cannot === 'age' ? { action: { label: w.t('market.checkAge'), onPress: () => nav.open('settings.age-check') } } : p.cannot === 'service' ? { action: { label: w.t('work.offer'), onPress: () => nav.open('discover.work-offers') } } : {})} testID="project-cannot" />
          ) : (
            <View style={{ gap: space.lg }}>
              <Text variant="heading.section" accessibilityRole="header">{w.t('talent.answer')}</Text>
              <View style={{ gap: space.sm }}>
                <Text variant="label.control" aria-hidden>{w.t('talent.which')}</Text>
                <Choice flush label={w.t('talent.which')} layout={p.services.length > 4 ? 'menu' : 'full'} value={service} onChange={setService} options={p.services.map((s) => ({ value: s.id, label: isolate(s.title) }))} testID="project-service" />
                {problem?.field === 'service' ? <Banner tone="warning" icon="failed" message={problem.message} testID="project-problem-service" /> : null}
              </View>
              <TextField label={w.t('talent.f.words')} hint={w.t('talent.f.wordsHint')} value={words} onChangeText={(v) => { typed.set(p.id, v); setWords(v); if (problem) setProblem(null); }} multiline counter maxLength={R.answer.wordsMax} {...(problem?.field === 'words' ? { error: problem.message } : {})} testID="project-words" />
              {problem && !['words', 'service'].includes(problem.field ?? '') ? <Banner tone="warning" icon="failed" message={problem.message} testID="project-one-problem" /> : null}
              <View style={{ gap: space.sm }}>
                <Button fullWidth icon="send" label={w.t('talent.send')} loading={busy} needs={[needWords(w, words, { label: w.t('talent.f.words'), field: 'project-words' }, R.answer.wordsMin), needOnline(w, snap.connection)]} onPress={() => void send()} testID="project-answer-send" />
                <Text variant="meta.footnote" tone="secondary">{w.t('talent.sendNote')}</Text>
              </View>
            </View>
          )}
        </View>
      </Padded>
      <Section><Row danger action icon="report" title={w.t('talent.report')} onPress={() => setSheet('report')} testID="project-report" /></Section>
      <AppSheet open={sheet === 'back'} title={w.t('talent.takeBack')} onClose={() => setSheet(null)} testID="project-back-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('talent.takeBackSure')}</Text>
          <Button fullWidth variant="destructive" label={w.t('talent.takeBack')} loading={busy} onPress={() => void back()} testID="project-back-yes" />
          <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setSheet(null)} testID="project-back-no" />
        </View>
      </AppSheet>
      <ReportSheet open={sheet === 'report'} title={w.t('talent.report')} onClose={() => setSheet(null)} onSend={(reason) => {
        setSheet(null);
        void session.api.post(`/v1/talent/projects/${p.id}/report`, { reason }).then((r) => (r.ok ? setNote(w.t('sur.reported')) : setProblem({ message: talentProblem(w, r)! })));
      }} />
    </Page>
  );
}
