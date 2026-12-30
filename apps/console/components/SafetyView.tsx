'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { safety } from '@yuhshi/registers';
import { call } from '../lib/api';
import { OUTCOME_LABEL, aboutWords } from '../lib/safety';
import { bringsWords, countWords, RuleSelect, SpaceBringsLine, type Brings, type SpaceBrings } from './RuleCounts';
import { SafetyWaiting } from './SafetyWords';

export interface QueueItem {
  id: string;
  queue: 'urgent' | 'standard';
  reason: string;
  subjectKind: string;
  subjectId: string | null;
  note: string | null;
  /** Reported from a video or a YuhShi (owner, 2026-12-11): where to look first. */
  from?: { kind: string; id: string } | null;
  reportedAt: string;
  overdue: boolean;
  person: { userId: string; displayName: string | null; username: string | null; earlierDecisions: number; counts?: Partial<Record<string, number>> } | null;
  /** What the public could read, when it was words. */
  words?: string | null;
}
export interface AppealItem {
  id: string;
  note: string | null;
  appealedAt: string;
  outcome: string;
  rule: string;
  reason: string | null;
  /** Waiting longer than the 48 hours people are promised. */
  overdue?: boolean;
  by: 'person' | 'reporter';
}

const reasonWords = (id: string | null) => (id ? (safety.reasons.find((r) => r.id === id)?.words.en ?? id) : 'found by YuhShi');
const outcomeOf = (id: string) => safety.outcomes.find((o) => o.id === id);

const guidelineWords = (id: string) => safety.guidelines.find((g) => g.id === id)?.words.en ?? id;

function when(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * YuhSafe review (W4.3): reports urgent first then oldest first, and appeals for a different reviewer.
 * Reviewers never see who reported or any real name; the rule is chosen from the register, never typed.
 */
export function SafetyView({ view, announce }: { view: 'reports' | 'appeals'; announce: (words: string) => void }) {
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [appeals, setAppeals] = useState<AppealItem[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    if (view === 'reports') {
      const r = await call<{ items: QueueItem[] }>('GET', '/internal/v1/safety/queue');
      if (r.ok) setItems(r.items);
      else setError(r.message);
    } else {
      const r = await call<{ items: AppealItem[] }>('GET', '/internal/v1/safety/appeals');
      if (r.ok) setAppeals(r.items);
      else setError(r.message);
    }
  }, [view]);

  useEffect(() => {
    void load();
  }, [load]);

  const list = view === 'reports' ? items : appeals;
  return (
    <div className="stack">
      <div className="intro">
        <h1>{view === 'reports' ? 'Reports to review' : 'Appeals to review'}</h1>
        <p className="muted">
          {view === 'reports'
            ? 'Urgent reports first (children, under 18, threats, self-harm), then the oldest. You never see who reported, and reports about you or from you go to someone else.'
            : 'Each appeal goes to a reviewer who did not make the decision. Look again with fresh eyes.'}
        </p>
      </div>
      {view === 'reports' ? <SafetyWaiting announce={announce} /> : null}
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : list === null ? (
        <p role="status" className="muted">
          Loading
        </p>
      ) : list.length === 0 ? (
        <div className="empty" data-part="card">
          <p>
            <strong>{view === 'reports' ? 'No reports waiting.' : 'No appeals waiting.'}</strong>
          </p>
          <button type="button" className="button secondary" onClick={() => void load()}>
            Check again
          </button>
        </div>
      ) : view === 'reports' ? (
        <ul className="cards" aria-label="Reports to review">
          {items!.map((it) => (
            <ReportCard key={it.id} item={it} onDone={(words) => { announce(words); void load(); }} />
          ))}
        </ul>
      ) : (
        <ul className="cards" aria-label="Appeals to review">
          {appeals!.map((a) => (
            <AppealCard key={a.id} item={a} onDone={(words) => { announce(words); void load(); }} />
          ))}
        </ul>
      )}
    </div>
  );
}

type Reported = { messages: { id: string; senderId: string; at: string; words: string; removed: boolean; attachment: string | null; reported: boolean }[]; earlier: { words: string; at: string }[] };

/** A reported YuhChat message with up to 5 on each side. Opened only by hand: every look is recorded. */
function ReportedMessage({ id, person }: { id: string; person: string | null }) {
  const [shown, setShown] = useState<Reported | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    const r = await call<Reported>('GET', `/internal/v1/chat/reported/${id}`);
    setBusy(false);
    if (r.ok) setShown(r);
    else setProblem(r.message);
  };
  if (!shown)
    return (
      <div className="stack-sm">
        <button type="button" className="button primary" disabled={busy} onClick={() => void open()} data-testid={`open-message-${id}`}>
          {busy ? 'Opening' : 'Open the message'}
        </button>
        <p className="muted small">Your look is recorded.</p>
        {problem ? <p className="error" role="alert">{problem}</p> : null}
      </div>
    );
  return (
    <div className="stack-sm" data-testid={`message-${id}`}>
      {shown.messages.map((m) => (
        <blockquote key={m.id} className="quote" {...(m.reported ? { 'aria-label': 'The reported message' } : {})}>
          <p className="muted small">
            {m.senderId === person ? 'The person reported' : 'The reporter'} · {when(m.at)}
            {m.reported ? <strong> · Reported</strong> : null}
          </p>
          <p dir="auto">{m.removed ? 'Message removed' : m.words || (m.attachment ? `Sent a ${m.attachment}` : 'No words')}</p>
        </blockquote>
      ))}
      {shown.earlier.length ? <p className="muted small">Before it was changed: {shown.earlier.map((e) => `“${e.words}” (${when(e.at)})`).join(' · ')}</p> : null}
    </div>
  );
}

/** What a reviewer can say. What follows from a violation is never theirs to choose (registers/violations.v1.json). */
const DECISIONS = [
  { id: 'no-breach', words: 'No rule was broken', hint: 'It stays. The reporter doesn’t see this person any more.', person: false },
  { id: 'violation', words: 'It breaks a rule', hint: 'It is taken away and counts. What follows comes from the count.', person: true },
  { id: 'content-removed', words: 'Take it away without counting', hint: 'Something explains it, but it can’t stay.', person: false },
  { id: 'reminder', words: 'Only remind them of the rule', hint: 'Nothing is taken away and nothing counts.', person: true },
  { id: 'removal', words: 'Ask to close the account', hint: 'It is paused now. A second person decides.', person: true },
];

function ReportCard({ item, onDone }: { item: QueueItem; onDone: (words: string) => void }) {
  const ids = { outcome: useId(), rule: useId() };
  const [outcome, setOutcome] = useState('');
  const [rule, setRule] = useState('');
  const [brings, setBrings] = useState<Record<string, Partial<Brings> & { itself?: boolean; space?: SpaceBrings }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // A YuhSpace itself: the count, the reminder and the closing are its own, never its founder's.
  const space = item.subjectKind === 'space';
  const choices = DECISIONS.filter((o) => (item.person || !o.person) && !(space && o.id === 'content-removed')).map((o) => (space && o.id === 'violation' ? { ...o, hint: 'It counts for the YuhSpace. Its founder is asked to change it.' } : space && o.id === 'removal' ? { ...o, words: 'Ask to close the YuhSpace' } : o));
  const counted = outcome === 'violation';

  // What each rule would bring this person: asked once the reviewer says that a rule was broken.
  useEffect(() => {
    if (!counted || brings) return;
    void call<{ brings: Record<string, Partial<Brings> & { itself?: boolean; space?: SpaceBrings }> }>('GET', `/internal/v1/safety/reports/${item.id}/brings`).then((r) => r.ok && setBrings(r.brings));
  }, [counted, brings, item.id]);

  const decide = async () => {
    if (!outcome || !rule) return setProblem(!outcome ? 'Choose what you found.' : 'Choose the Community Guidelines rule.');
    setBusy(true);
    setProblem('');
    const r = await call('POST', `/internal/v1/safety/reports/${item.id}/decide`, { outcome, rule });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onDone(`Decided: ${choices.find((x) => x.id === outcome)!.words}. The reporter${item.person ? ' and the person' : ''} will be told.`);
  };

  return (
    <li className="card review" data-part="card">
      <div className="stack-sm">
        <div className="title">
          <span className={`state ${item.queue === 'urgent' ? 'attention' : ''}`}>{item.queue === 'urgent' ? 'Urgent' : 'Standard'}</span>
          {item.overdue ? <span className="state attention">Past its time</span> : null}
          <span className="name">{reasonWords(item.reason)}</span>
        </div>
        <p className="muted small">
          {aboutWords(item)} · reported {when(item.reportedAt)}
        </p>
        {item.person ? (
          <p>
            <strong>{item.person.displayName ?? 'No display name'}</strong>
            {item.person.username ? <span className="muted" dir="ltr"> @{item.person.username.replace(/([._])/g, '$1\u200B')}</span> : null}
            <span className="muted small"> · {item.person.earlierDecisions ? `${item.person.earlierDecisions} earlier decision${item.person.earlierDecisions === 1 ? '' : 's'} in 12 months` : 'no earlier decisions'}</span>
          </p>
        ) : null}
        {item.note ? (
          <blockquote className="quote">
            <p className="muted small">Note from the reporter</p>
            <p>{item.note}</p>
          </blockquote>
        ) : null}
        {item.words ? (
          <blockquote className="quote">
            <p className="muted small">What was reported</p>
            <p dir="auto" className="break">{item.words}</p>
          </blockquote>
        ) : null}
        {item.subjectKind === 'message' && item.subjectId ? <ReportedMessage id={item.subjectId} person={item.person?.userId ?? null} /> : null}
      </div>
      <fieldset className="picker">
        <legend id={ids.outcome}>What you found</legend>
        {choices.map((o) => (
          <label key={o.id} className="check">
            <input type="radio" name={`outcome-${item.id}`} value={o.id} checked={outcome === o.id} onChange={() => setOutcome(o.id)} />
            <span>
              {o.words}
              <span className="muted small block">{o.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <RuleSelect id={ids.rule} value={rule} onChange={setRule} />
      {counted && rule && brings?.[rule] && !brings[rule]!.itself ? (
        <p className="message progress" role="status" data-testid={`brings-${item.id}`}>
          <strong>What follows:</strong> {bringsWords(brings[rule] as Brings)} <span className="muted small">{countWords(brings[rule] as Brings)}. The count decides, the same for everyone.</span>
        </p>
      ) : null}
      {counted && rule && brings?.[rule]?.space ? <SpaceBringsLine b={brings[rule]!.space!} id={item.id} /> : null}
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="row">
        <button type="button" className="button primary" disabled={busy} onClick={() => void decide()}>
          {busy ? 'Working' : 'Decide'}
        </button>
      </div>
    </li>
  );
}

function AppealCard({ item, onDone }: { item: AppealItem; onDone: (words: string) => void }) {
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const decide = async (outcome: 'upheld' | 'overturned') => {
    setBusy(outcome);
    setProblem('');
    const r = await call('POST', `/internal/v1/safety/appeals/${item.id}/decide`, { outcome });
    setBusy('');
    if (!r.ok) return setProblem(r.message);
    onDone(outcome === 'upheld' ? 'Decision kept. They will be told.' : 'Decision reversed. They will be told.');
  };
  return (
    <li className="card review" data-part="card">
      <div className="stack-sm">
        <div className="title">
          <span className="name">{OUTCOME_LABEL[item.outcome] ?? outcomeOf(item.outcome)?.id}</span>
          {item.overdue ? <span className="state attention">Past its time</span> : null}
          <span className="state">{item.by === 'person' ? 'Appealed by the person' : 'Appealed by the reporter'}</span>
        </div>
        <p className="muted small">
          Report: {reasonWords(item.reason)} · Rule: {guidelineWords(item.rule)} · appealed {when(item.appealedAt)}
        </p>
        {item.note ? (
          <blockquote className="quote">
            <p className="muted small">Why they appealed</p>
            <p>{item.note}</p>
          </blockquote>
        ) : null}
      </div>
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="row">
        <button type="button" className="button secondary" disabled={!!busy} onClick={() => void decide('upheld')}>
          {busy === 'upheld' ? 'Working' : 'Keep the decision'}
        </button>
        <button type="button" className="button primary" disabled={!!busy} onClick={() => void decide('overturned')}>
          {busy === 'overturned' ? 'Working' : 'Reverse it'}
        </button>
      </div>
    </li>
  );
}
