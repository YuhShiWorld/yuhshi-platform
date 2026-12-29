/** Ask for a quote: what is needed, when, and a budget if there is one. Free, and only the person asked sees it. */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { work as W } from '@yuhshi/registers/work';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Choice, Skeleton, Text, TextField } from '@yuhshi/ui';
import { Padded, Page } from '../components/Chrome';
import { PersonLine } from '../components/WorkParts';
import { useApp } from '../context';
import { isolate } from '../market';
import { chosenService, openWork, personName, underName, workProblem, type WorkService } from '../work';
import { centsOf } from '../money-field';
import type { Navigate } from './Shell';
import { needOnline, needWords } from '../needs';

/** What was typed stays while the person looks at the service again. */
const kept = new Map<string, { brief: string; days: string; budget: string }>();

export function WorkAsk({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const id = chosenService();
  const was = kept.get(id ?? '');
  const [s, setService] = useState<WorkService | null>(null);
  const [brief, setBrief] = useState(was?.brief ?? '');
  const [days, setDays] = useState(was?.days ?? 'any');
  const [budget, setBudget] = useState(was?.budget ?? '');
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string; age?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  if (id) kept.set(id, { brief, days, budget });
  useEffect(() => {
    if (!id) return setProblem({ message: w.t('work.gone') });
    void session.api.get<{ service: WorkService }>(`/v1/work/services/${id}`).then((r) => (r.ok ? setService(r.data.service) : setProblem({ message: workProblem(w, r)! })));
  }, [id, session, w]);
  const send = async () => {
    const cents = budget.trim() ? centsOf(budget) : null;
    if (budget.trim() && cents === null) return setProblem({ field: 'budget', message: w.t('market.notAPrice') });
    setBusy(true);
    const r = await session.api.post<{ jobId: string }>(`/v1/work/services/${id}/ask`, { brief, wantedDays: days === 'any' ? null : Number(days), budget: cents });
    setBusy(false);
    if (!r.ok) return setProblem({ field: r.field, message: workProblem(w, r)!, age: r.code === 'ageCheckNeeded' });
    kept.delete(id!);
    openWork(nav, r.data.jobId);
  };
  if (!s) return <Page testID="screen-discover.work-ask"><Padded>{problem ? <Banner tone="info" icon="offline" message={problem.message} action={{ label: w.t('work.find'), onPress: () => nav.open('discover.work') }} testID="work-ask-gone" /> : <Skeleton shape="record" />}</Padded></Page>;
  const err = (f: string) => (problem?.field === f ? problem.message : undefined);
  return (
    <Page testID="screen-discover.work-ask">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          <View style={{ gap: space.sm }}>
            <PersonLine person={s.person} detail={underName(w, s)} />
            <Text variant="heading.card" {...({ dir: 'auto' } as object)}>{isolate(s.title)}</Text>
          </View>
          <TextField label={w.t('work.brief')} hint={w.t('work.briefHint')} value={brief} onChangeText={setBrief} multiline counter maxLength={W.ask.briefMax} error={err('brief')} testID="work-ask-brief" />
          <View style={{ gap: space.xs }}>
            <Text variant="label.control" aria-hidden>{w.t('work.when')}</Text>
            <Choice flush order={{ fixed: 'amounts' }} label={w.t('work.when')} value={days} onChange={setDays} options={[{ value: 'any', label: w.t('work.whenAny') }, ...W.ask.wantedDays.map((d) => ({ value: String(d), label: w.t('work.within', { n: w.number(d) }) }))]} layout="menu" testID="work-ask-when" />
          </View>
          <TextField label={w.t('work.budget')} hint={w.t('work.budgetHint')} value={budget} onChangeText={setBudget} keyboardType="decimal-pad" maxLength={10} error={err('budget')} testID="work-ask-budget" />
          {problem && !['brief', 'budget'].includes(problem.field ?? '') ? <Banner tone="warning" icon="failed" message={problem.message} {...(problem.age ? { action: { label: w.t('market.checkAge'), onPress: () => nav.open('settings.age-check') } } : {})} testID="work-ask-problem" /> : null}
          <View style={{ gap: space.sm }}>
            <Button fullWidth icon="send" label={w.t('work.askSend')} needs={[needWords(w, brief, { label: w.t('work.brief'), field: 'work-ask-brief' }, W.ask.briefMin), needOnline(w, snap.connection)]} loading={busy} onPress={() => void send()} testID="work-ask-send" />
            <Text variant="meta.footnote" tone="secondary">{`${w.t('work.askNote', { name: personName(w, s.person) })} ${w.t('work.askFiles')}`}</Text>
          </View>
        </View>
      </Padded>
    </Page>
  );
}
