'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { safety } from '@yuhshi/registers';
import { call } from '../lib/api';
import { OUTCOME_LABEL, aboutWords } from '../lib/safety';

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
  person: { userId: string; displayName: string | null; username: string | null; earlierDecisions: number; nextStep?: string } | null;
}
export interface AppealItem {
  id: string;
  note: string | null;
  appealedAt: string;
  outcome: string;
  rule: string;
  reason: string;
  by: 'person' | 'reporter';
}

const reasonWords = (id: string) => safety.reasons.find((r) => r.id === id)?.words.en ?? id;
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

function ReportCard({ item, onDone }: { item: QueueItem; onDone: (words: string) => void }) {
  const ids = { outcome: useId(), rule: useId() };
  const [outcome, setOutcome] = useState('');
  const [rule, setRule] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const choices = safety.outcomes.filter((o) => o.affects !== 'person' || item.person);

  const decide = async () => {
    if (!outcome || !rule) return setProblem(!outcome ? 'Choose an outcome.' : 'Choose the Community Guidelines rule.');
    setBusy(true);
    setProblem('');
    const r = await call('POST', `/internal/v1/safety/reports/${item.id}/decide`, { outcome, rule });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onDone(`Decided: ${OUTCOME_LABEL[outcome]}. The reporter${item.person ? ' and the person' : ''} will be told.`);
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
        {item.subjectKind === 'message' && item.subjectId ? <ReportedMessage id={item.subjectId} person={item.person?.userId ?? null} /> : null}
      </div>
      {item.person?.nextStep ? (
        <p className="muted small" data-testid={`next-step-${item.id}`}>
          If a rule was broken, the next step is: <strong>{OUTCOME_LABEL[item.person.nextStep]}</strong>. You decide; a threat can start at any step.
        </p>
      ) : null}
      <fieldset className="picker">
        <legend id={ids.outcome}>Outcome</legend>
        {choices.map((o) => (
          <label key={o.id} className="check">
            <input type="radio" name={`outcome-${item.id}`} value={o.id} checked={outcome === o.id} onChange={() => setOutcome(o.id)} />
            <span>
              {OUTCOME_LABEL[o.id]}
              <span className="muted small block">They read: {(o.forPerson ?? o.forReporter).en}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor={ids.rule}>Community Guidelines rule</label>
        <select id={ids.rule} value={rule} onChange={(e) => setRule(e.target.value)}>
          <option value="">Choose a rule</option>
          {safety.guidelines.map((g) => (
            <option key={g.id} value={g.id}>
              {g.words.en}
            </option>
          ))}
        </select>
      </div>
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
