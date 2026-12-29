/**
 * Welcome Circle (registers/welcome-circle.v1.json; Master Blueprint 20): what it is, asking to volunteer (the rules, the
 * questions, a person's yes), and for a volunteer the new people who would like a welcome. No counts, no ranking.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { welcomeCircle as R } from '@yuhshi/registers/welcome-circle';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, Flag, Skeleton, Text, TextField } from '@yuhshi/ui';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { languageLabel } from '../lists';
import type { Navigate } from './Shell';
import { need, needTick } from '../needs';

type State = {
  state: 'none' | 'asked' | 'active' | 'paused' | 'declined' | 'stopped' | 'left'; held: boolean; reason: string | null; askAgainAt: string | null;
  ageCheck: boolean; needs: Array<'finished' | 'days' | 'reported'>; full: boolean; waiting: Array<{ id: string; country: string | null; languages: string[] }>;
};

export function WelcomeCircle({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [data, setData] = useState<State | null>(null);
  const [failed, setFailed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const offline = snap.connection === 'offline';
  const load = useCallback(async () => {
    setFailed(false);
    const r = await session.api.get<State>('/v1/welcome-circle');
    if (r.ok) setData(r.data);
    else if (r.kind === 'signed-out') void session.ended();
    else setFailed(true);
  }, [session]);
  useEffect(() => {
    if (!offline) void load();
  }, [load, offline]);
  const change = async (to: 'active' | 'paused' | 'left') => {
    setBusy(to);
    setProblem(null);
    const r = await session.api.put<State>('/v1/welcome-circle', { to });
    setBusy(null);
    setLeaving(false);
    if (r.ok) setData(r.data);
    else setProblem(w.t('common.somethingWrong'));
  };
  const welcome = async (id: string) => {
    setBusy(id);
    setProblem(null);
    const r = await session.api.post<State>(`/v1/welcome-circle/${id}/welcome`, {});
    setBusy(null);
    if (r.ok) return nav.open('world.yuhshi');
    setProblem(w.t(r.kind === 'refused' && r.code === 'notFound' ? 'welcome.taken' : 'common.somethingWrong'));
    void load();
  };
  const s = data?.state;
  const line = !data ? null : data.held ? 'welcome.held' : s === 'asked' ? 'welcome.asked' : s === 'paused' ? 'welcome.pausedNow' : s === 'declined' ? 'welcome.declined' : s === 'stopped' ? 'welcome.stopped' : null;
  const canAsk = data && ['none', 'left', 'declined', 'stopped'].includes(data.state) && !data.askAgainAt;
  const needs = data ? [...(data.ageCheck ? ['age' as const] : []), ...data.needs] : [];
  return (
    <Page testID="welcome-circle">
      <Padded><Text variant="body.primary">{w.t('welcome.intro')}</Text></Padded>
      {offline ? <Padded><Banner tone="info" icon="offline" message={w.t('welcome.offline')} testID="welcome-offline" /></Padded>
        : failed ? <Padded><Banner tone="warning" icon="failed" message={w.t('common.somethingWrong')} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="welcome-failed" /></Padded>
        : !data ? <Padded><Skeleton shape="list" rows={3} /></Padded> : null}
      {line ? <Padded><Banner tone="info" icon={data!.held || s === 'stopped' || s === 'declined' ? 'safety' : 'pending'} message={[w.t(line), data!.reason].filter(Boolean).join(' ')} testID={`welcome-${data!.held ? 'held' : s}`} /></Padded> : null}
      {data?.askAgainAt ? <Padded><Text variant="body.secondary" tone="secondary">{w.t('welcome.again', { date: w.date(data.askAgainAt, { dateStyle: 'long' }) })}</Text></Padded> : null}
      {problem ? <Padded><Banner tone="warning" icon="failed" message={problem} testID="welcome-problem" /></Padded> : null}
      {s === 'active' && !data!.held ? (
        <Section flat title={w.t('welcome.people')} hint={w.t('welcome.peopleHint')}>
          <Padded>
            <View style={{ gap: space.sm }}>
              {data!.full ? <Banner tone="info" icon="pending" message={w.t('welcome.full')} testID="welcome-full" /> : null}
              {data!.waiting.length ? data!.waiting.map((x) => (
                <Card key={x.id} testID={`welcome-new-${x.id}`}>
                  <View style={{ gap: space.sm }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                      {x.country ? <Flag code={x.country} size={24} /> : null}
                      <Text variant="heading.card" style={{ flexShrink: 1 }}>{w.t('welcome.from', { country: x.country ? w.country(x.country) : w.t('welcome.somewhere') })}</Text>
                    </View>
                    {x.languages.length ? <Text variant="body.secondary" tone="secondary">{w.t('welcome.speaks', { languages: new Intl.ListFormat(w.lang, { type: 'conjunction' }).format(x.languages.map((l) => languageLabel(l, w.lang))) })}</Text> : null}
                    <View style={{ flexDirection: 'row' }}><Button size="sm" variant="primary" label={w.t('welcome.hello')} needs={[need(!(data!.full), w.t('need.soon'))]} loading={busy === x.id} onPress={() => void welcome(x.id)} testID={`welcome-hello-${x.id}`} /></View>
                  </View>
                </Card>
              )) : <Text variant="body.secondary" tone="secondary" testID="welcome-nobody">{w.t('welcome.nobody')}</Text>}
            </View>
          </Padded>
        </Section>
      ) : null}
      <Section title={w.t('welcome.rules')}>
        <Padded>
          <View style={{ gap: space.sm, paddingVertical: space.md }}>
            {R.rules.map((r) => <Text key={r} variant="body.secondary">{w.t(`welcome.rule.${r}` as WordKey)}</Text>)}
          </View>
        </Padded>
      </Section>
      {canAsk ? (
        <Section title={w.t('welcome.join')} hint={w.t('welcome.joinHint')}>
          <Padded>
            <View style={{ paddingVertical: space.md }}>
            {needs.length ? (
              <View style={{ gap: space.sm }} testID="welcome-needs">
                {needs.map((n) => <Text key={n} variant="body.secondary">{w.t(`welcome.need.${n}`, { n: String(n === 'days' ? R.volunteer.needs.days : R.volunteer.needs.finished) })}</Text>)}
                {data!.ageCheck ? <View style={{ flexDirection: 'row' }}><Button size="sm" variant="secondary" label={w.t('age.title')} onPress={() => nav.open('settings.age-check')} /></View> : null}
              </View>
            ) : joining ? <Joining onDone={(d) => { setData(d); setJoining(false); }} />
              : <View style={{ flexDirection: 'row' }}><Button variant="primary" label={w.t('welcome.start')} onPress={() => setJoining(true)} testID="welcome-join" /></View>}
            </View>
          </Padded>
        </Section>
      ) : null}
      {s === 'active' || s === 'paused' || s === 'asked' ? (
        <Padded>
          <View style={{ gap: space.sm }}>
            {leaving ? <Text variant="body.primary">{w.t('welcome.leaveSure')}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {leaving ? <Button variant="destructive" size="sm" label={w.t('welcome.leave')} loading={busy === 'left'} onPress={() => void change('left')} testID="welcome-leave-yes" /> : null}
              {leaving ? <Button variant="secondary" size="sm" label={w.t('common.cancel')} onPress={() => setLeaving(false)} /> : null}
              {!leaving && s !== 'asked' ? <Button variant="secondary" size="sm" label={w.t(s === 'active' ? 'welcome.pause' : 'welcome.goOn')} loading={busy === 'paused' || busy === 'active'} onPress={() => void change(s === 'active' ? 'paused' : 'active')} testID="welcome-pause" /> : null}
              {!leaving ? <Button variant="ghost" size="sm" label={w.t('welcome.leave')} onPress={() => setLeaving(true)} testID="welcome-leave" /> : null}
            </View>
          </View>
        </Padded>
      ) : null}
    </Page>
  );
}

/** The questions about the rules, a few words for whoever decides, and Send. A different answer says which rule to read again. */
function Joining({ onDone }: { onDone: (d: State) => void }) {
  const { w, session } = useApp();
  const [answers, setAnswers] = useState<Record<string, 'yes' | 'no' | ''>>({});
  const [note, setNote] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const all = R.questions.every((q) => answers[q.id]);
  const send = async () => {
    setWrong(null);
    setProblem(null);
    setBusy(true);
    const r = await session.api.post<State>('/v1/welcome-circle/ask', { answers: Object.fromEntries(R.questions.map((q) => [q.id, answers[q.id] === 'yes'])), note });
    setBusy(false);
    if (r.ok) return onDone(r.data);
    const field = r.kind === 'refused' ? r.field : undefined;
    if (field && R.questions.some((q) => q.id === field)) setWrong(field);
    else setProblem(w.t('common.somethingWrong'));
  };
  return (
    <View style={{ gap: space.lg }} testID="welcome-joining">
      <Text variant="body.primary">{w.t('welcome.questions')}</Text>
      {R.questions.map((q) => (
        <View key={q.id} style={{ gap: space.xs }}>
          <Text variant="body.primary">{w.t(`welcome.q.${q.id}` as WordKey)}</Text>
          <Choice flush order={{ fixed: 'pairs' }} label={w.t(`welcome.q.${q.id}` as WordKey)} value={answers[q.id] ?? ''} onChange={(v) => { setAnswers((a) => ({ ...a, [q.id]: v as 'yes' | 'no' })); if (wrong === q.id) setWrong(null); }} options={[{ value: 'yes', label: w.t('welcome.yes') }, { value: 'no', label: w.t('welcome.no') }]} testID={`welcome-q-${q.id}`} />
          {wrong === q.id ? <Banner tone="warning" icon="safety" message={w.t(`welcome.why.${q.id}` as WordKey)} testID="welcome-wrong" /> : null}
        </View>
      ))}
      <TextField label={w.t('welcome.note')} hint={w.t('welcome.noteHint')} value={note} onChangeText={setNote} maxLength={R.volunteer.noteMax} multiline testID="welcome-note" />
      <Check flush label={w.t('welcome.agree')} checked={agreed} onChange={setAgreed} testID="welcome-agree" />
      {problem ? <Banner tone="warning" icon="failed" message={problem} /> : null}
      <Button variant="primary" label={w.t('welcome.send')} needs={[need(all, w.t('need.questions')), needTick(w, agreed, { label: w.t('welcome.agree'), field: 'welcome-agree' })]} loading={busy} onPress={() => void send()} testID="welcome-send" />
    </View>
  );
}
