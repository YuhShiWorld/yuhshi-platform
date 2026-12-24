/** Your work: what others do for you, and what you do for others. The newest change first, finished work last. */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Banner, EmptyState, Row, Segmented, Skeleton } from '@yuhshi/ui';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { isolate } from '../market';
import { openWork, personName, stateOf, workProblem, type WorkRow } from '../work';
import type { Navigate } from './Shell';

const kept: { as: 'buyer' | 'seller' } = { as: 'buyer' };

export function WorkMine({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [as, setAs] = useState(kept.as);
  const [rows, setRows] = useState<WorkRow[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  kept.as = as;
  const load = useCallback(async () => {
    const r = await session.api.get<{ jobs: WorkRow[] }>(`/v1/work/jobs?as=${as}`);
    if (!r.ok) return setProblem(workProblem(w, r));
    setProblem(null);
    setRows(r.data.jobs);
  }, [as, session, w]);
  useEffect(() => void load(), [load]);
  return (
    <Page testID="screen-discover.work-mine">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <Segmented label={w.t('work.yours')} value={as} onChange={(v) => { setRows(null); setAs(v); }} options={[{ value: 'buyer', label: w.t('work.forMe') }, { value: 'seller', label: w.t('work.iDo') }]} testID="work-as" />
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="work-mine-problem" /> : !rows ? <Skeleton shape="list" rows={4} /> : null}
          {rows && !rows.length ? <EmptyState kind="first-use" icon="services" title={w.t('work.mineNone')} body={w.t(as === 'buyer' ? 'work.mineNoneMe' : 'work.mineNoneDo')} action={as === 'buyer' ? { label: w.t('work.find'), onPress: () => nav.open('discover.work') } : { label: w.t('work.offer'), onPress: () => nav.open('discover.work-offers') }} testID="work-mine-none" /> : null}
        </View>
      </Padded>
      {rows?.length ? (
        <Section>
          {rows.map((j) => (
            <Row key={j.id} icon={j.state === 'done' ? 'check' : j.state === 'closed' ? 'close' : j.step === 'in-dispute' ? 'report' : j.late ? 'timer' : 'services'} title={isolate(j.title)} detail={`${j.isNew ? `${w.t('work.new')} · ` : ''}${stateOf(w, j)} · ${personName(w, j.other)} · ${w.ago(j.movedAt).short}`} onPress={() => openWork(nav, j.id)} testID={`work-job-${j.id}`} />
          ))}
        </Section>
      ) : null}
    </Page>
  );
}
