/** YuhBusiness › Talent and testing (registers/talent.v1.json, insights.v1.json test): the projects people can answer, and the user tests, of one business. */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, Card, EmptyState, Row, Skeleton, Text } from '@yuhshi/ui';
import { dayWords } from '../ads';
import type { OrgLine } from '../business';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { editTest, openResults, type SurveyState } from '../insights';
import { editProject, openAnswers, talentOrg, talentProblem, type TalentHome } from '../talent';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';

export function Talent({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [data, setData] = useState<TalentHome | null>(null);
  const [none, setNone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    let id = talentOrg();
    if (!id) {
      const list = await session.api.get<{ orgs: OrgLine[] }>('/v1/orgs');
      if (!list.ok) return setProblem(talentProblem(w, list));
      id = list.data.orgs.find((o) => !o.asked && o.role !== 'member')?.id ?? null;
    }
    if (!id) return setNone(true);
    const r = await session.api.get<TalentHome>(`/v1/talent?org=${id}`);
    setProblem(talentProblem(w, r));
    if (r.ok) setData(r.data);
  }, [session, w]);
  useEffect(() => void load(), [load]);
  if (!data)
    return (
      <Page testID="screen-business.talent">
        <Padded>
          {none ? <EmptyState kind="first-use" icon="services" title={w.t('talent.title')} body={w.t('talent.noBusiness')} action={{ label: w.t('biz.make'), onPress: () => nav.open('business.home') }} testID="talent-none" /> : problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="talent-problem" /> : <Skeleton shape="record" />}
        </Padded>
      </Page>
    );
  /** How far it is; an open one says until when. */
  const now = (state: SurveyState, at: string | null) => (state === 'open' && at ? w.t('ins.closes', { day: dayWords(w, at.slice(0, 10)) }) : w.t(`ins.state.${state}`));
  return (
    <Page testID="screen-business.talent">
      <Padded>
        <View style={{ gap: parts.business.gap, paddingTop: space.md }}>
          <Text variant="body.secondary" tone="secondary" testID="talent-business">{isolate(data.name)}</Text>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="talent-problem" /> : null}
          <Card testID="talent-find">
            <View style={{ gap: space.md }}>
              <Text variant="heading.section" accessibilityRole="header">{w.t('talent.find')}</Text>
              <Text variant="body.primary">{w.t('talent.findBody')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Button label={w.t('talent.post')} onPress={() => editProject(nav, data.orgId, null)} testID="talent-post" />
                <Button variant="secondary" label={w.t('talent.look')} onPress={() => nav.open('discover.work')} testID="talent-look" />
              </View>
            </View>
          </Card>
        </View>
      </Padded>
      {data.projects.length ? (
        <Section title={w.t('talent.yours')}>
          {data.projects.map((p) => <Row key={p.id} title={isolate(p.title || w.t('ins.untitled'))} detail={`${p.isNew ? `${w.t('talent.newAnswers')} · ` : ''}${now(p.state, p.closesAt)}`} onPress={() => (p.state === 'open' || p.state === 'closed' ? openAnswers(nav, p.id) : editProject(nav, data.orgId, p.id))} testID={`talent-project-${p.id}`} />)}
        </Section>
      ) : null}
      <Padded>
        <Card testID="talent-tests">
          <View style={{ gap: space.md }}>
            <Text variant="heading.section" accessibilityRole="header">{w.t('tst.title')}</Text>
            <Text variant="body.primary">{w.t('tst.body')}</Text>
            <View style={{ alignItems: 'flex-start' }}><Button label={w.t('tst.make')} onPress={() => editTest(nav, data.orgId, null)} testID="talent-make-test" /></View>
          </View>
        </Card>
      </Padded>
      {data.tests.length ? (
        <Section title={w.t('tst.yours')}>
          {data.tests.map((t) => <Row key={t.id} title={isolate(t.title || w.t('ins.untitled'))} detail={now(t.state, t.closesAt)} onPress={() => (t.state === 'open' || t.state === 'closed' ? openResults(nav, t.id) : editTest(nav, data.orgId, t.id))} testID={`talent-test-${t.id}`} />)}
        </Section>
      ) : null}
    </Page>
  );
}
