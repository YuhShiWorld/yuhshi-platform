/** Writing a project (registers/talent.v1.json): what is needed, the kind of work, for how many people and what is set aside; then a person at YuhShi checks it and it opens. */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { talent as R } from '@yuhshi/registers/talent';
import { work as W } from '@yuhshi/registers/work';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Choice, Row, Skeleton, Text, TextField } from '@yuhshi/ui';
import type { ApiResult } from '../api';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page } from '../components/Chrome';
import { useApp } from '../context';
import { languageOptions } from '../lists';
import { chosenProject, keepProject, openAnswers, openTalent, projectState, talentOrg, talentProblem, type TeamProject } from '../talent';
import { isolate } from '../text-breaks';
import { kindWords } from '../work';
import { Many } from './AdEdit';
import { centsOf, plain } from '../money-field';
import type { Navigate } from './Shell';
import { needOnline } from '../needs';

const P = R.project;
type Fields = { title: string; brief: string; lang: string; category: string; languages: string[]; people: string; budget: string; wanted: string; openDays: number };

export function TalentEdit({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const org = talentOrg();
  const [p, setProject] = useState<TeamProject | null>(null);
  const [loading, setLoading] = useState(chosenProject() !== null);
  const [f, setF] = useState<Fields>({ title: '', brief: '', lang: w.lang, category: W.categories[0]!.id, languages: [], people: '1', budget: '', wanted: 'any', openDays: P.openStart });
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string; age?: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    const id = chosenProject();
    if (!id || !org) return setLoading(false);
    void session.api.get<{ project: TeamProject }>(`/v1/talent/projects/${id}/answers`).then((r) => {
      setLoading(false);
      if (!r.ok) return setProblem({ message: talentProblem(w, r)! });
      const x = r.data.project;
      setProject(x);
      setF({ title: x.title, brief: x.brief, lang: x.lang, category: x.category, languages: x.languages, people: String(x.people), budget: plain(w, x.budget), wanted: x.wantedDays === null ? 'any' : String(x.wantedDays), openDays: x.openDays });
    });
    // Once, for the project that was opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);
  if (loading || !org || (chosenProject() && !p)) return <Page testID="screen-business.project"><Padded>{loading ? <Skeleton shape="record" /> : <Banner tone="info" icon="offline" message={problem?.message ?? w.t('ins.gone')} action={{ label: w.t('talent.title'), onPress: () => openTalent(nav, org) }} testID="project-gone" />}</Padded></Page>;
  if (p && (p.state === 'open' || p.state === 'closed'))
    return (
      <Page testID="screen-business.project">
        <Padded>
          <Card testID="project-state">
            <View style={{ gap: space.sm }}>
              <Text variant="heading.card" accessibilityRole="header">{isolate(p.title)}</Text>
              <Text variant="body.primary">{`${projectState(w, p)}. ${w.t('talent.opened')}`}</Text>
              <View style={{ alignItems: 'flex-start' }}><Button label={w.t('talent.seeAnswers')} onPress={() => openAnswers(nav, p.id)} testID="project-answers" /></View>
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
  const took = (r: ApiResult<{ project: TeamProject }>): TeamProject | null => {
    if (!r.ok) return setProblem({ field: r.field, message: talentProblem(w, r)!, age: r.code === 'ageCheckNeeded' }), null;
    setProblem(null);
    setProject(r.data.project);
    keepProject(r.data.project.id);
    return r.data.project;
  };
  const save = async (): Promise<TeamProject | null> => {
    const budget = centsOf(f.budget);
    if (budget === null) return setProblem({ field: 'budget', message: w.t('market.notAPrice') }), null;
    const body = { title: f.title, brief: f.brief, lang: f.lang, category: f.category, languages: f.languages, people: Number(f.people.replace(/[^\d]/g, '')), budget, wantedDays: f.wanted === 'any' ? null : Number(f.wanted), openDays: f.openDays };
    return took(p ? await session.api.put<{ project: TeamProject }>(`/v1/talent/projects/${p.id}`, body) : await session.api.post<{ project: TeamProject }>('/v1/talent/projects', { org, ...body }));
  };
  const run = (what: string, go: () => Promise<unknown>) => {
    setBusy(what);
    void go().finally(() => setBusy(null));
  };
  const label = (k: WordKey) => <Text variant="label.control" aria-hidden>{w.t(k)}</Text>;
  const offline = snap.connection === 'offline';
  const known = ['title', 'brief', 'people', 'budget'];
  const state = p?.state ?? null;
  return (
    <Page key={state ?? 'new'} testID="screen-business.project">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          {p && state ? (
            <Card testID="project-state">
              <View style={{ gap: space.xs }}>
                <Text variant="heading.card" accessibilityRole="header">{projectState(w, p)}</Text>
                <Text variant="body.primary">{w.t((state === 'declined' ? `talent.reason.${p.reason ?? 'unclear'}` : `ins.stSays.${state}`) as WordKey)}</Text>
                {p.note ? <Banner tone="warning" icon="text" message={isolate(p.note)} testID="project-note" /> : null}
              </View>
            </Card>
          ) : null}
          <TextField label={w.t('ins.f.title')} hint={w.t('talent.f.titleHint')} value={f.title} onChangeText={(title) => set({ title })} maxLength={P.titleMax} counter {...err('title')} testID="project-title" />
          <TextField label={w.t('talent.f.brief')} hint={w.t('talent.f.briefHint')} value={f.brief} onChangeText={(brief) => set({ brief })} multiline counter maxLength={P.briefMax} {...err('brief')} testID="project-brief" />
          <View style={{ gap: space.sm }}>
            {label('talent.f.lang')}
            <Choice flush label={w.t('talent.f.lang')} layout="menu" value={f.lang} onChange={(lang) => set({ lang })} first={[w.lang]} options={languageOptions(w.lang)} search={{ label: w.t('talent.f.lang'), empty: (query) => w.t('country.noResults', { query }) }} testID="project-lang" />
          </View>
          <View style={{ gap: space.sm }}>
            {label('talent.f.kind')}
            <Choice flush label={w.t('talent.f.kind')} layout="menu" value={f.category} onChange={(category) => set({ category })} options={W.categories.map((c) => ({ value: c.id, label: kindWords(w, c.id) }))} testID="project-kind" />
          </View>
          <Many label={w.t('talent.f.languages')} all={w.t('camp.anyLanguage')} value={f.languages} onChange={(languages) => set({ languages: languages.slice(0, P.maxLanguages) })} options={languageOptions(w.lang).map((o) => ({ value: o.value, label: o.label }))} search={w.t('talent.f.languages')} testID="project-languages" />
          <TextField label={w.t('ins.f.people')} hint={w.t('ins.f.peopleHint', { low: w.number(P.people.min), high: w.number(P.people.max) })} value={f.people} onChangeText={(people) => set({ people })} keyboardType="number-pad" maxLength={2} {...err('people')} testID="project-people" />
          <TextField label={w.t('talent.f.budget')} hint={w.t('talent.f.budgetHint')} value={f.budget} onChangeText={(budget) => set({ budget })} keyboardType="decimal-pad" maxLength={8} {...err('budget')} testID="project-budget" />
          <View style={{ gap: space.sm }}>
            {label('work.when')}
            <Choice flush label={w.t('work.when')} layout="menu" order={{ fixed: 'amounts' }} value={f.wanted} onChange={(wanted) => set({ wanted })} options={[{ value: 'any', label: w.t('work.whenAny') }, ...W.ask.wantedDays.map((d) => ({ value: String(d), label: w.t('work.within', { n: w.number(d) }) }))]} testID="project-when" />
          </View>
          <View style={{ gap: space.sm }}>
            {label('talent.f.open')}
            <Choice flush label={w.t('talent.f.open')} layout="menu" order={{ fixed: 'amounts' }} value={String(f.openDays)} onChange={(v) => set({ openDays: Number(v) })} options={P.openDays.map((n) => ({ value: String(n), label: w.tn('camp.days', n, { count: w.number(n) }) }))} testID="project-open" />
          </View>
          {problem && !known.includes(problem.field ?? '') ? <Banner tone="warning" icon="failed" message={problem.message} {...(problem.age ? { action: { label: w.t('market.checkAge'), onPress: () => nav.open('settings.age-check') } } : {})} testID="project-problem" /> : saved ? <Banner tone="success" icon="check" message={w.t('camp.saved')} testID="project-saved" /> : null}
          <View style={{ gap: space.sm }}>
            {state === 'team' ? null : <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="send" label={w.t('ins.send')} loading={busy === 'send'} onPress={() => run('send', async () => {
              const x = await save();
              if (x) took(await session.api.post<{ project: TeamProject }>(`/v1/talent/projects/${x.id}/send`, {}));
            })} testID="project-send" />}
            <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth variant="secondary" label={w.t(state === 'team' ? 'camp.saveAgain' : 'camp.saveDraft')} loading={busy === 'save'} onPress={() => run('save', async () => setSaved((await save()) !== null))} testID="project-save" />
            <Text variant="meta.footnote" tone="secondary">{w.t('talent.never')}</Text>
          </View>
          {p ? <Row icon="delete" danger action title={w.t('talent.delete')} onPress={() => setSure(true)} testID="project-delete" /> : null}
        </View>
      </Padded>
      <AppSheet open={sure} title={w.t('talent.delete')} onClose={() => setSure(false)} testID="project-delete-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('talent.deleteSure')}</Text>
          <Button fullWidth variant="destructive" label={w.t('talent.delete')} loading={busy === 'delete'} onPress={() => run('delete', async () => {
            const r = await session.api.del(`/v1/talent/projects/${p!.id}`);
            setSure(false);
            if (r.ok) nav.back();
            else setProblem({ message: talentProblem(w, r)! });
          })} testID="project-delete-yes" />
          <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={() => setSure(false)} testID="project-delete-no" />
        </View>
      </AppSheet>
    </Page>
  );
}
