/** The seller's quote: one stage for small work, up to five for bigger work, each with a price, days and rounds of changes. */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { quoteProblem, work as W } from '@yuhshi/registers/work';
import { plainDigits } from '@yuhshi/registers/market';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Skeleton, Text, TextField } from '@yuhshi/ui';
import { Padded, Page } from '../components/Chrome';
import { useApp } from '../context';
import { isolate, money } from '../market';
import { chosenJob, workProblem, type WorkJob, type WorkSeller } from '../work';
import { centsOf, plain } from '../money-field';
import type { Navigate } from './Shell';
import { need, needOnline } from '../needs';

const Q = W.quote;
type Draft = { key: number; title: string; what: string; price: string; days: string; rounds: string };
const whole = (t: string) => (/^\s*\d{1,3}\s*$/.test(plainDigits(t)) ? Number(plainDigits(t)) : NaN);

export function WorkQuote({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const id = chosenJob();
  const next = useRef(1);
  const empty = (): Draft => ({ key: next.current++, title: '', what: '', price: '', days: '', rounds: '1' });
  const [j, setJob] = useState<WorkJob | null>(null);
  const [keeps, setKeeps] = useState<{ percent: number; ready: boolean } | null>(null);
  const [stages, setStages] = useState<Draft[]>(() => [empty()]);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!id) return setProblem({ message: w.t('work.jobGone') });
    void Promise.all([session.api.get<{ job: WorkJob }>(`/v1/work/jobs/${id}`), session.api.get<{ seller: WorkSeller }>('/v1/work/offers')]).then(([a, b]) => {
      if (!a.ok) return setProblem({ message: workProblem(w, a)! });
      setJob(a.data.job);
      if (b.ok) setKeeps({ percent: b.data.seller.keepsPercent, ready: b.data.seller.approved && b.data.seller.paused === null });
      // Changing a quote starts from what was sent.
      if (a.data.job.stages.length) setStages(a.data.job.stages.map((s) => ({ key: next.current++, title: a.data.job.stages.length > 1 ? s.title : '', what: s.what, price: plain(w, s.amount), days: w.number(s.days), rounds: w.number(s.revisions) })));
      setNote(a.data.job.quoteNote ?? '');
    });
  }, [id, session]);
  const set = (key: number, over: Partial<Draft>) => setStages((x) => x.map((s) => (s.key === key ? { ...s, ...over } : s)));
  const read = () => stages.map((s) => ({ title: s.title.trim(), what: s.what.trim(), amount: centsOf(s.price) ?? NaN, days: whole(s.days), revisions: whole(s.rounds) }));
  const total = read().reduce((n, s) => n + (Number.isFinite(s.amount) ? s.amount : 0), 0);
  const send = async () => {
    const body = read();
    const p = quoteProblem(body);
    // Numbers are caught here, beside their field; the server says the rest in its own words.
    if (p && (Number.isNaN(body[p.stage]?.amount) || p.why === 'number')) return setProblem({ field: `stages.${p.stage}.${p.field}`, message: w.t(p.field === 'amount' ? 'market.notAPrice' : 'work.q.notNumber') });
    setBusy(true);
    const r = await session.api.post(`/v1/work/jobs/${id}/quote`, { stages: body, note });
    setBusy(false);
    if (!r.ok) return setProblem({ field: r.field, message: workProblem(w, r)! });
    nav.back();
  };
  if (!j) return <Page testID="screen-discover.work-quote"><Padded>{problem ? <Banner tone="info" icon="offline" message={problem.message} testID="work-quote-problem" /> : <Skeleton shape="record" />}</Padded></Page>;
  const err = (f: string) => (problem?.field === f ? problem.message : undefined);
  const many = stages.length > 1;
  return (
    <Page testID="screen-discover.work-quote">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          <View style={{ gap: space.sm }}>
            <Text variant="heading.section" accessibilityRole="header" {...({ dir: 'auto' } as object)}>{isolate(j.title)}</Text>
            <Text variant="body.primary" {...({ dir: 'auto' } as object)} testID="work-quote-brief">{isolate(j.brief)}</Text>
            <Text variant="body.secondary" tone="secondary">{[j.wantedDays ? w.t('work.wanted', { n: w.number(j.wantedDays) }) : null, j.budget ? w.t('work.budgetIs', { price: money(w, j.budget, j.currency) }) : null].filter(Boolean).join(' · ')}</Text>
          </View>
          {keeps && !keeps.ready ? <Banner tone="info" icon="safety" message={w.t('work.checksFirst')} action={{ label: w.t('work.offers'), onPress: () => nav.open('discover.work-offers') }} testID="work-quote-checks" /> : null}
          <Text variant="body.secondary" tone="secondary">{w.t('work.quoteIntro')}</Text>
          {stages.map((s, i) => {
            const cents = centsOf(s.price);
            return (
              <Card key={s.key} testID={`work-q-${i}`}>
                <View style={{ gap: space.md }}>
                  {many ? (
                    <>
                      <Text variant="heading.card" accessibilityRole="header">{w.t('work.stage', { n: w.number(i + 1) })}</Text>
                      <TextField label={w.t('work.q.name')} value={s.title} onChangeText={(t) => set(s.key, { title: t })} maxLength={Q.stageTitleMax} error={err(`stages.${i}.title`)} testID={`work-q-${i}-title`} />
                    </>
                  ) : null}
                  <TextField label={w.t('work.q.what')} value={s.what} onChangeText={(t) => set(s.key, { what: t })} multiline counter maxLength={Q.stageWhatMax} error={err(`stages.${i}.what`)} testID={`work-q-${i}-what`} />
                  <TextField label={w.t('work.q.price')} value={s.price} onChangeText={(t) => set(s.key, { price: t })} keyboardType="decimal-pad" maxLength={8} hint={cents && keeps ? w.t('work.q.gets', { price: money(w, Math.floor((cents * keeps.percent) / 100), Q.currency), percent: w.number(keeps.percent / 100, { style: 'percent' }) }) : undefined} error={err(`stages.${i}.amount`)} testID={`work-q-${i}-price`} />
                  <TextField label={w.t('work.q.days')} value={s.days} onChangeText={(t) => set(s.key, { days: t })} keyboardType="number-pad" maxLength={2} error={err(`stages.${i}.days`)} testID={`work-q-${i}-days`} />
                  <TextField label={w.t('work.q.rounds')} value={s.rounds} onChangeText={(t) => set(s.key, { rounds: t })} keyboardType="number-pad" maxLength={2} error={err(`stages.${i}.revisions`)} testID={`work-q-${i}-rounds`} />
                  {many ? <Button size="sm" variant="secondary" icon="delete" label={w.t('work.q.remove', { n: w.number(i + 1) })} onPress={() => setStages((x) => x.filter((y) => y.key !== s.key))} testID={`work-q-${i}-remove`} /> : null}
                </View>
              </Card>
            );
          })}
          {stages.length < Q.maxStages ? <Button fullWidth variant="secondary" icon="add" label={w.t('work.q.add')} onPress={() => setStages((x) => [...x, empty()])} testID="work-q-add" /> : null}
          <TextField label={w.t('work.q.note')} value={note} onChangeText={setNote} multiline counter maxLength={Q.noteMax} error={err('note')} testID="work-q-note" />
          {many && total ? <Text variant="body.primary" style={{ fontWeight: '700' }} testID="work-q-total">{w.t('work.total', { price: money(w, total, Q.currency) })}</Text> : null}
          {problem && !/^(stages\.\d|note)/.test(problem.field ?? '') ? <Banner tone="warning" icon="failed" message={problem.message} testID="work-quote-problem" /> : null}
          <View style={{ gap: space.sm }}>
            <Button fullWidth icon="send" label={w.t('work.q.send')} needs={[needOnline(w, snap.connection), need(keeps?.ready !== false, w.t('work.checksFirst'))]} loading={busy} onPress={() => void send()} testID="work-q-send" />
            <Text variant="meta.footnote" tone="secondary">{w.t('work.q.valid')}</Text>
          </View>
        </View>
      </Padded>
    </Page>
  );
}
