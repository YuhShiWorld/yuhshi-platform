/**
 * One piece of work between two people (L18): the quote and its stages, each with what may happen next and nothing else;
 * what was asked; the files; and their messages, written in the one docked bar (rule 24). Anything that sends money back
 * or closes the work is asked about once more first. The money itself is the one checkout's (session M5): the
 * buyer accepts and pays a stage there, in their own money; the seller's side stays in the dollars they quoted in.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { work as W, workFileTypes } from '@yuhshi/registers/work';
import { isPayKind, type PayKind } from '@yuhshi/registers/billing';
import { market as M } from '@yuhshi/registers/market';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Composer, IconButton, Row, Skeleton, Text, TextField, useInputKind, useSpacing } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { DayField, dayHere } from '../components/DayField';
import { Padded, Page, Section } from '../components/Chrome';
import { Picker } from '../components/Picker';
import { FileLine, NoteView, PersonLine } from '../components/WorkParts';
import { useShopWords } from '../components/ShopWords';
import { useApp } from '../context';
import { isolate, money, openOrder, useSay } from '../market';
import { pickItemFile, sendInPieces } from '../market-upload';
import { buy } from '../pay';
import { chosenJob, kindWords, roundsLeftWords, roundsWords, shortPersonName, stageState, stateOf, workProblem, type WorkJob as Job, type WorkStage } from '../work';
import { useWritingBar } from '../typing';
import type { Navigate } from './Shell';
import { ReportSheet } from './WorkService';
import { need, needChoice, needOnline, needWords } from '../needs';

type Asking = { what: 'cancel' | 'cancel-ask' | 'changes' | 'date' | 'deliver' | 'stop'; stage: WorkStage | null };
/** The one checkout takes a stage of YuhWork once it knows the kind (registers/billing.v1.json kinds). Until then the quote says so. */
const PAYS = isPayKind('work');

export function WorkJobPage({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const cost = useSay();
  const id = chosenJob();
  const [j, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ words: string; good: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [share, setShare] = useState<number | null>(null);
  const [reporting, setReporting] = useState(false);
  const load = useCallback(async () => {
    if (!id) return setError(w.t('work.jobGone'));
    const r = await session.api.get<{ job: Job }>(`/v1/work/jobs/${id}`);
    if (r.ok) {
      setJob(r.data.job);
      setError(null);
    } else setError(workProblem(w, r));
  }, [id, session, w]);
  useEffect(() => void load(), [load]);
  // What the other person does shows by itself while the work is open on the screen.
  useEffect(() => {
    if (!j || j.state === 'done' || j.state === 'closed') return;
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [j?.state, load]);
  // Asked again only when something was written or handed over, not each time the page looks for news.
  const words = useShopWords(j ? `/v1/work/jobs/${j.id}` : null, j ? `${j.quoteNote ?? ''}|${j.notes.length}|${j.stages.map((s) => `${s.what}${s.deliveries.map((d) => `${d.id}${d.changes ?? ''}`).join()}`).join()}` : '');
  const act = async (what: string, path: string, body: Record<string, unknown> = {}): Promise<string | null> => {
    setBusy(what);
    setNote(null);
    const r = await session.api.post<{ job: Job }>(path, body);
    setBusy(null);
    if (!r.ok) return workProblem(w, r);
    setJob(r.data.job);
    setAsking(null);
    return null;
  };
  const tap = (what: string, path: string, body?: Record<string, unknown>) => void act(what, path, body).then((p) => p && setNote({ words: p, good: false }));
  const pay = async (s: WorkStage) => {
    const how = await buy({ kind: 'work' as PayKind, id: s.id });
    if (how === 'closed') return;
    setNote({ words: w.t(how === 'paid' ? 'work.paid' : 'work.payWaiting'), good: true });
    await load();
  };
  const addFile = async () => {
    const f = await pickItemFile(workFileTypes);
    if (!f || !j) return;
    if (f.size > M.files.maxBytes) return setNote({ words: w.t('work.fileTooBig', { size: w.size(M.files.maxBytes) }), good: false });
    setShare(0);
    const r = await sendInPieces<{ job: Job }>(session.api, `/v1/work/jobs/${j.id}`, f, {}, setShare);
    setShare(null);
    if (r.ok) setJob(r.data.job);
    else setNote({ words: workProblem(w, r)!, good: false });
  };
  const takeOut = (fid: string) => void session.api.del<{ job: Job }>(`/v1/work/jobs/${j!.id}/files/${fid}`).then((r) => (r.ok ? setJob(r.data.job) : setNote({ words: workProblem(w, r)!, good: false })));

  if (!j) return <Page testID="screen-discover.work-job"><Padded>{error ? <Banner tone="info" icon="offline" message={error} action={id ? { label: w.t('common.tryAgain'), onPress: () => void load() } : { label: w.t('work.yours'), onPress: () => nav.open('discover.work-mine') }} testID="work-job-problem" /> : <Skeleton shape="record" />}</Padded></Page>;
  const buyer = j.role === 'buyer';
  const shown = (cents: number) => (buyer ? cost(cents, j.currency) : money(w, cents, j.currency));
  const offline = snap.connection === 'offline';
  const open = j.state !== 'done' && j.state !== 'closed';
  const last = [...j.stages].reverse().find((s) => s.step) ?? null;
  const day = (at: string) => w.date(at, { day: 'numeric', month: 'short' });
  const bad = (words: string) => setNote({ words, good: false });
  const many = j.stages.length > 1;
  const between = j.state === 'agreed' && last && (last.step === 'received' || last.step === 'paid-out') && last.n < j.stages.length;

  const actions = (s: WorkStage): ReactNode => {
    const at = `/v1/work/stages/${s.id}`;
    const say = (what: Asking['what']) => () => setAsking({ what, stage: s });
    const working = s.step === 'accepted' || s.step === 'in-progress';
    if (!s.step) {
      if (!s.payable) return null;
      if (!PAYS) return <Banner tone="info" icon="wallet" message={w.t('work.paySoon')} testID="work-pay-soon" />;
      return (
        <>
          <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="wallet" label={w.t(s.n === 1 ? 'work.acceptPay' : 'work.payStage', { price: shown(s.amount) })} onPress={() => void pay(s)} testID="work-pay" />
          <Text variant="meta.footnote" tone="secondary">{w.t('work.paySafe')}</Text>
        </>
      );
    }
    if (working)
      return (
        <>
          {s.late ? <Banner tone="warning" icon="timer" message={w.t('work.wasDue', { day: day(s.dueAt!) })} testID="work-late" /> : s.dueAt ? <Text variant="body.secondary" testID="work-due">{w.t('work.due', { day: day(s.dueAt) })}</Text> : null}
          {s.newDueAt ? (
            <View style={{ gap: space.sm }} testID="work-new-date">
              <Text variant="body.primary">{w.t('work.newDateAsked', { day: day(s.newDueAt) })}</Text>
              {buyer ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button size="sm" label={w.t('work.agree')} loading={busy === 'date'} onPress={() => tap('date', `${at}/date`, { agree: true })} testID="work-date-yes" />
                  <Button size="sm" variant="secondary" label={w.t('work.keepDate')} onPress={() => tap('date-no', `${at}/date`, { agree: false })} testID="work-date-no" />
                </View>
              ) : null}
            </View>
          ) : null}
          {s.cancelAsked ? (
            <View style={{ gap: space.sm }} testID="work-cancel-asked">
              <Text variant="body.primary">{buyer ? w.t('work.cancelWaits') : w.t('work.cancelTold', { why: isolate(s.cancelAsked) })}</Text>
              {buyer ? null : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button size="sm" variant="secondary" label={w.t('work.agreeStop')} onPress={say('cancel')} testID="work-cancel-agree" />
                  <Button size="sm" label={w.t('work.carryOn')} loading={busy === 'carry'} onPress={() => tap('carry', `${at}/cancel`, { agree: false })} testID="work-cancel-carry" />
                </View>
              )}
            </View>
          ) : null}
          {buyer ? (
            s.cancelAsked && s.step === 'in-progress' && !s.late ? null : <Button fullWidth variant="secondary" icon="undo" label={w.t(s.late || s.step === 'accepted' ? 'work.cancelFull' : 'work.cancelAsk')} onPress={say(s.late || s.step === 'accepted' ? 'cancel' : 'cancel-ask')} testID="work-cancel" />
          ) : (
            <>
              {s.step === 'accepted' ? <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="play" label={w.t('work.start')} loading={busy === 'start'} onPress={() => tap('start', `${at}/start`)} testID="work-start" /> : <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="send" label={w.t('work.deliver')} onPress={say('deliver')} testID="work-deliver" />}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {s.newDueAt ? null : <Button size="sm" variant="secondary" icon="timer" label={w.t('work.newDate')} onPress={say('date')} testID="work-date" />}
                {s.cancelAsked ? null : <Button size="sm" variant="secondary" icon="undo" label={w.t('work.cancelSeller')} onPress={say('cancel')} testID="work-cancel" />}
              </View>
            </>
          )}
        </>
      );
    if (s.step === 'delivered')
      return (
        <>
          <Text variant="body.secondary" tone="secondary" testID="work-look-by">{w.t(buyer ? 'work.lookBy' : 'work.lookingBy', { day: day(s.reviewUntil!) })}</Text>
          {buyer ? (
            <>
              <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="check" label={w.t('work.received')} accessibilityHint={w.t('work.receivedHint')} loading={busy === 'received'} onPress={() => tap('received', `${at}/received`)} testID="work-received" />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {s.revisionsLeft > 0 ? <Button size="sm" variant="secondary" icon="edit" label={w.t('work.changes')} onPress={say('changes')} testID="work-changes" /> : null}
                <Button size="sm" variant="secondary" icon="report" label={w.t('work.problem')} onPress={() => openOrder(nav, s.orderId!)} testID="work-problem" />
              </View>
              <Text variant="meta.footnote" tone="secondary">{roundsLeftWords(w, s.revisionsLeft)}</Text>
            </>
          ) : null}
        </>
      );
    if (s.step === 'in-dispute')
      return (
        <>
          <Button fullWidth variant="secondary" icon="report" label={w.t('work.seeOrder')} onPress={() => openOrder(nav, s.orderId!)} testID="work-see-order" />
          {buyer ? null : <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth icon="send" label={w.t('work.deliverAgain')} onPress={say('deliver')} testID="work-deliver" />}
        </>
      );
    return null;
  };

  return (
    <Page testID="screen-discover.work-job" footer={j.closedToWords ? undefined : <TalkBar job={j} onSent={setJob} />}>
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.sm }}>
          <PersonLine person={j.other} detail={`${kindWords(w, j.category)}${j.other?.country ? ` · ${w.country(j.other.country)}` : ''}`} />
          <View style={{ gap: space.xxs }}>
            <Text variant="heading.section" accessibilityRole="header" {...({ dir: 'auto' } as object)}>{isolate(j.title)}</Text>
            <Text variant="body.primary" accessibilityLiveRegion="polite" testID="work-state">{stateOf(w, { ...j, step: last?.step ?? null, late: Boolean(last?.late) })}</Text>
          </View>
          {note ? <Banner tone={note.good ? 'success' : 'warning'} icon={note.good ? 'check' : 'failed'} message={note.words} testID="work-job-note" /> : null}
          {!buyer && j.state === 'asked' ? <Button fullWidth icon="edit" label={w.t('work.sendQuote')} onPress={() => nav.open('discover.work-quote')} testID="work-quote-go" /> : null}
        </View>
      </Padded>
      {j.stages.length ? (
        <Padded>
          <View style={{ gap: space.md }} testID="work-stages">
            <View style={{ gap: space.xxs }}>
              <Text variant="heading.card" accessibilityRole="header">{w.t(j.state === 'quoted' ? 'work.quote' : many ? 'work.stages' : 'work.quote')}</Text>
              {j.quoteUntil ? <Text variant="body.secondary" tone="secondary" testID="work-quote-until">{w.t('work.quoteUntil', { day: day(j.quoteUntil) })}</Text> : null}
              {j.quoteNote ? <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{isolate(words.say(`${j.id}-quote`, 'note', j.quoteNote))}</Text> : null}
              {words.line(`${j.id}-quote`)}
              {words.has([`${j.id}-quote`, ...j.stages.map((s) => s.id)]) ? <Text variant="body.secondary" tone="secondary" testID="work-original">{w.t('work.originalCounts')}</Text> : null}
            </View>
            {j.stages.map((s) => (
              <Card key={s.id} testID={`work-stage-${s.n}`}>
                <View style={{ gap: space.md }}>
                  <View style={{ gap: space.xxs }}>
                    {many ? <Text variant="meta.footnote" tone="secondary">{`${w.t('work.stage', { n: w.number(s.n) })}${j.state === 'agreed' || s.step ? ` · ${stageState(w, s, j.role)}` : ''}`}</Text> : null}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md, justifyContent: 'space-between' }}>
                      <Text variant="heading.card" style={{ flexShrink: 1 }} {...({ dir: 'auto' } as object)}>{isolate(words.say(s.id, 'title', s.title))}</Text>
                      <Text variant="heading.card" testID={`work-price-${s.n}`}>{shown(s.amount)}</Text>
                    </View>
                    {s.what ? <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{isolate(words.say(s.id, 'what', s.what))}</Text> : null}
                    {words.line(s.id)}
                    <Text variant="body.secondary" tone="secondary">{[w.tn('work.days', s.days), roundsWords(w, s.revisions), s.youGet !== undefined ? w.t('work.youGet', { price: money(w, s.youGet, j.currency) }) : null].filter(Boolean).join(' · ')}</Text>
                  </View>
                  {s.deliveries.map((d) => (
                    <View key={d.id} style={{ gap: space.sm }} testID={`work-delivery-${s.n}-${d.n}`}>
                      <Text variant="label.control">{`${w.t('work.delivery', { n: w.number(d.n) })} · ${w.ago(d.at).short}`}</Text>
                      {d.words ? <Text variant="body.primary" {...({ dir: 'auto' } as object)}>{isolate(words.say(d.id, 'words', d.words))}</Text> : null}
                      {words.line(d.id)}
                      {d.files.map((f) => <FileLine key={f.id} jobId={j.id} file={f} onProblem={bad} />)}
                      {d.changes ? <Text variant="body.secondary" tone="secondary" {...({ dir: 'auto' } as object)}>{w.t('work.changesAsked', { words: isolate(words.say(`${d.id}-changes`, 'changes', d.changes)) })}</Text> : null}
                      {words.line(`${d.id}-changes`)}
                    </View>
                  ))}
                  {open ? actions(s) : null}
                </View>
              </Card>
            ))}
            {many ? <Text variant="body.primary" style={{ fontWeight: '700' }} testID="work-total">{w.t('work.total', { price: shown(j.stages.reduce((n, s) => n + s.amount, 0)) })}</Text> : null}
            {buyer && many && open ? <Text variant="body.secondary" tone="secondary">{w.t('work.payLater')}</Text> : null}
            {!buyer && j.state === 'quoted' ? <Button fullWidth variant="secondary" icon="edit" label={w.t('work.changeQuote')} onPress={() => nav.open('discover.work-quote')} testID="work-quote-change" /> : null}
          </View>
        </Padded>
      ) : null}
      <Section title={w.t('work.asked')}>
        <Row title={isolate(words.say(j.id, 'brief', j.brief))} detail={[j.wantedDays ? w.t('work.wanted', { n: w.number(j.wantedDays) }) : null, j.budget ? w.t('work.budgetIs', { price: money(w, j.budget, j.currency) }) : null, w.ago(j.at).short].filter(Boolean).join(' · ')} testID="work-brief" />
      </Section>
      {words.has([j.id]) ? <Padded>{words.line(j.id)}</Padded> : null}
      {j.briefFiles.length || (buyer && open) ? (
        <Padded>
          <View style={{ gap: space.sm }} testID="work-brief-files">
            {j.briefFiles.map((f) => <FileLine key={f.id} jobId={j.id} file={f} onProblem={bad} />)}
            {buyer && open && j.briefFiles.length < W.delivery.maxFiles ? <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth variant="secondary" icon="add" label={share === null ? w.t('work.addFile') : w.t('work.sending', { percent: w.number(share, { style: 'percent' }) })} loading={share !== null} onPress={() => void addFile()} testID="work-add-file" /> : null}
          </View>
        </Padded>
      ) : null}
      <Padded>
        <View style={{ gap: space.md }} testID="work-talk">
          <Text variant="heading.card" accessibilityRole="header">{w.t('work.talk')}</Text>
          {j.notes.map((n) => <NoteView key={n.id} note={n} other={j.other} words={words} />)}
          {j.notes.some((n) => !n.event) ? null : <Text variant="body.secondary" tone="secondary">{w.t('work.talkNone')}</Text>}
          {j.closedToWords ? <Text variant="body.secondary" tone="secondary" testID="work-talk-closed">{w.t('work.talkClosed')}</Text> : null}
        </View>
      </Padded>
      <Section>
        {open && (j.state !== 'agreed' || between) ? <Row action icon="close" title={w.t(between ? 'work.stopRest' : buyer && j.state === 'quoted' ? 'work.sayNo' : 'work.declineAsk')} onPress={() => setAsking({ what: 'stop', stage: null })} testID="work-stop" /> : null}
        <Row danger action icon="report" title={w.t('work.reportWork')} onPress={() => setReporting(true)} testID="work-report" />
      </Section>
      {words.sheet((id) => written(j, id))}
      <ActSheet asking={asking} job={j} busy={busy} share={share} onClose={() => setAsking(null)} onAct={act} onFile={() => void addFile()} onTakeOut={takeOut} />
      <ReportSheet open={reporting} title={w.t('work.reportWork')} onClose={() => setReporting(false)} onSend={(reason) => void session.api.post(`/v1/work/jobs/${j.id}/report`, { reason }).then((r) => { setReporting(false); setNote(r.ok ? { words: w.t('work.reported'), good: true } : { words: workProblem(w, r)!, good: false }); })} />
    </Page>
  );
}

/** What was written, for the sheet that rates its translation. */
function written(j: Job, id: string): string {
  if (id === j.id) return j.brief;
  if (id === `${j.id}-quote`) return j.quoteNote ?? '';
  const stage = j.stages.find((s) => s.id === id);
  const handed = j.stages.flatMap((s) => s.deliveries).find((d) => id.startsWith(d.id));
  return stage?.what ?? (handed ? (id === handed.id ? handed.words : (handed.changes ?? '')) : (j.notes.find((n) => n.id === id)?.words ?? ''));
}

/** One question before something that sends money back, closes work, or needs a few words. */
function ActSheet({ asking, job, busy, share, onClose, onAct, onFile, onTakeOut }: { asking: Asking | null; job: Job; busy: string | null; share: number | null; onClose: () => void; onAct: (what: string, path: string, body?: Record<string, unknown>) => Promise<string | null>; onFile: () => void; onTakeOut: (id: string) => void }) {
  const { w } = useApp();
  const [words, setWords] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const key = asking ? `${asking.what}-${asking.stage?.id}` : null;
  useEffect(() => {
    if (!key) return;
    setWords('');
    setProblem(null);
  }, [key]);
  const what = asking?.what ?? 'stop';
  const at = `/v1/work/stages/${asking?.stage?.id}`;
  const buyer = job.role === 'buyer';
  const go = (path: string, body: Record<string, unknown> = {}) => void onAct(what, path, body).then(setProblem);
  const title = { stop: job.stages.some((s) => s.step) ? 'work.stopRest' : buyer && job.state === 'quoted' ? 'work.sayNo' : 'work.declineAsk', cancel: buyer ? 'work.cancelFull' : 'work.cancelSeller', 'cancel-ask': 'work.cancelAsk', changes: 'work.changes', date: 'work.newDate', deliver: 'work.deliver' } as const;
  // The server counts in days from today.
  const days = what === 'date' && words ? Math.round((Date.parse(words) - Date.parse(dayHere())) / 86_400_000) : 0;
  return (
    <AppSheet open={asking !== null} title={w.t(title[what])} onClose={onClose} testID="work-act">
      <View style={{ gap: space.md }}>
        {what === 'stop' || what === 'cancel' ? (
          <>
            <Text variant="body.primary">{w.t(what === 'cancel' ? 'work.cancelSure' : job.stages.some((s) => s.step) ? 'work.stopSure' : 'work.declineSure')}</Text>
            {problem ? <Banner tone="warning" icon="failed" message={problem} testID="work-act-problem" /> : null}
            <Button fullWidth variant="destructive" label={w.t('work.yesStop')} loading={busy === what} onPress={() => (what === 'cancel' ? go(`${at}/cancel`, buyer ? {} : { agree: true }) : go(`/v1/work/jobs/${job.id}/stop`))} testID="work-act-yes" />
            <Button fullWidth variant="secondary" label={w.t('common.cancel')} onPress={onClose} testID="work-act-no" />
          </>
        ) : what === 'date' ? (
          <>
            <DayField fields={[{ label: w.t('work.newDateDay'), value: words || null, onChange: setWords, min: dayHere(1), max: dayHere(W.quote.daysMax), error: problem ?? undefined, testID: 'work-act-day' }]} />
            <Button fullWidth label={w.t('work.newDateGo')} needs={[needChoice(w, words, { field: 'work-act-day', label: w.t('work.newDateDay') })]} loading={busy === what} onPress={() => go(`${at}/date`, { days })} testID="work-act-yes" />
          </>
        ) : what === 'deliver' ? (
          <>
            <Text variant="label.control">{w.t('work.deliverFiles')}</Text>
            {job.drafts.map((f) => <FileLine key={f.id} jobId={job.id} file={f} onRemove={() => onTakeOut(f.id)} onProblem={setProblem} />)}
            {job.drafts.length < W.delivery.maxFiles ? <Button fullWidth variant="secondary" icon="add" label={share === null ? w.t('work.addFile') : w.t('work.sending', { percent: w.number(share, { style: 'percent' }) })} loading={share !== null} onPress={onFile} testID="work-deliver-file" /> : null}
            <TextField label={w.t('work.deliverWords')} hint={w.t('work.deliverHint')} value={words} onChangeText={setWords} multiline counter maxLength={W.delivery.wordsMax} error={problem ?? undefined} testID="work-act-words" />
            <Button fullWidth icon="send" label={w.t('work.deliverGo')} disabled={share !== null} needs={[need(job.drafts.length > 0 || words.trim().length >= 20, w.t('need.deliver'))]} loading={busy === what} onPress={() => go(`${at}/deliver`, { words })} testID="work-act-yes" />
          </>
        ) : (
          <>
            <TextField label={w.t(what === 'changes' ? 'work.changesWords' : 'work.cancelWhy')} hint={what === 'changes' ? roundsLeftWords(w, asking?.stage?.revisionsLeft ?? 0) : w.t('work.cancelAskHint')} value={words} onChangeText={setWords} multiline counter maxLength={what === 'changes' ? W.delivery.changesMax : 500} error={problem ?? undefined} testID="work-act-words" />
            <Button fullWidth icon="send" label={w.t('work.askSend')} needs={[needWords(w, words, { label: w.t(what === 'changes' ? 'work.changesWords' : 'work.cancelWhy'), field: 'work-act-words' }, 5)]} loading={busy === what} onPress={() => go(what === 'changes' ? `${at}/changes` : `${at}/cancel`, { words })} testID="work-act-yes" />
          </>
        )}
      </View>
    </AppSheet>
  );
}

/** The docked bar for their messages (rule 24). Unsent words stay when it is refused, to be changed. */
function TalkBar({ job, onSent }: { job: Job; onSent: (j: Job) => void }) {
  const { w, session } = useApp();
  const [words, setWords] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [emoji, setEmoji] = useState(false);
  const touch = !useInputKind().buttons;
  useWritingBar();
  const send = async () => {
    const said = words.trim();
    if (!said) return;
    setEmoji(false);
    setWords('');
    setNote(null);
    const r = await session.api.post<{ job: Job }>(`/v1/work/jobs/${job.id}/words`, { words: said });
    if (r.ok) return onSent(r.data.job);
    setWords((now) => now || said);
    setNote(workProblem(w, r));
  };
  // The lifted bar reaches one step past its room on both sides; where the page's own edge is smaller than that (very
  // large text), this keeps it inside the screen.
  const { edge } = useSpacing();
  return (
    <View style={{ paddingHorizontal: Math.max(0, space.md - edge) }}>
    <Composer
      draftLabel={w.t('composer.draft')}
      foldedLabel={w.t('composer.folded')}
      label={w.t('work.write', { name: shortPersonName(w, job.other) })}
      hint={w.t('work.writeHint')}
      value={words}
      onChangeText={setWords}
      onSend={() => void send()}
      sendLabel={w.t('video.send')}
      maxLength={W.talk.wordsMax}
      note={note}
      tools={<IconButton icon={emoji && touch ? 'keyboard' : 'add'} accessibilityLabel={emoji && touch ? w.t('composer.backToTyping') : w.t('comments.emoji')} selected={emoji && !touch} onPress={() => setEmoji((x) => !x)} testID="work-talk-emoji" />}
      panel={emoji ? <Picker onEmoji={(e) => setWords((x) => x + e)} testID="work-talk-emojis" /> : null}
      onPanelClose={() => setEmoji(false)}
      panelCloseLabel={w.t('composer.backToTyping')}
      testID="work-talk-bar"
      sendTestID="work-talk-send"
    />
    </View>
  );
}
